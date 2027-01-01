"""WP1: ``Idempotency-Key`` on the writes the offline outbox replays (oilmill.idempotency)."""

import json
import threading
import time
import uuid
from datetime import timedelta
from decimal import Decimal

import pytest
from django.db import connection
from django.test import Client
from django.utils import timezone
from rest_framework import serializers
from rest_framework.exceptions import Throttled
from rest_framework.parsers import JSONParser
from rest_framework.permissions import IsAuthenticated
from rest_framework.request import Request
from rest_framework.response import Response
from rest_framework.test import APIRequestFactory, force_authenticate
from rest_framework.views import APIView

from oilmill import idempotency
from oilmill.models import AuditEvent, Customer, IdempotencyKey, MillingBatch, QueueTicket, UserProfile
from oilmill.services import customers as customers_service
from oilmill.services import queue as queue_service
from oilmill.tasks import purge_idempotency_keys
from oilmill.tests.factories import (
    CustomerFactory,
    MillingBatchFactory,
    QueueTicketFactory,
    UserFactory,
    WeighingFactory,
)

pytestmark = pytest.mark.django_db

PERSONAL = {
    "first_name": "Giuseppina",
    "last_name": "Abbracciavento",
    "tax_code": "BBRGPP80A41A662X",
    "phone": "0805551234",
    "mobile": "3331234567",
    "email": "giuseppina@example.com",
    "street_type": "Via",
    "street_name": "Gabriele D'Annunzio",
    "street_number": "17",
    "city": "Altamura",
}


def _key():
    return str(uuid.uuid4())


def _send(client, method, url, body=None, key=None, **headers):
    if key is not None:
        headers["Idempotency-Key"] = key
    payload = json.dumps(body if body is not None else {})
    return getattr(client, method)(url, payload, content_type="application/json", headers=headers)


def _login(client, role):
    user = UserFactory(role=role)
    client.force_login(user)
    return user


@pytest.fixture
def office(client):
    _login(client, UserProfile.ROLE_OFFICE)
    return client


@pytest.fixture
def tablet(client):
    _login(client, UserProfile.ROLE_TABLET)
    return client


# --- one mutation per key ---------------------------------------------------------------------


def test_the_same_key_twice_creates_one_customer_and_replays_the_projection(office):
    key = _key()
    first = _send(office, "post", "/api/v1/customers/", PERSONAL, key=key)
    second = _send(office, "post", "/api/v1/customers/", PERSONAL, key=key)

    assert first.status_code == second.status_code == 201
    assert "Idempotent-Replayed" not in first.headers
    assert second.headers["Idempotent-Replayed"] == "true"
    assert Customer.objects.filter(last_name="Abbracciavento").count() == 1
    customer = Customer.objects.get(last_name="Abbracciavento")
    assert second.json() == {"id": customer.id, "customer_number": customer.customer_number, "version": 1}
    assert first.headers["ETag"] == second.headers["ETag"] == '"1"'
    assert AuditEvent.objects.filter(event_type="customer.created").count() == 1


def test_a_replayed_queue_move_is_applied_once(tablet):
    ticket = QueueTicketFactory(status=QueueTicket.STATUS_QUEUED)
    key = _key()
    url = f"/api/v1/queue-tickets/{ticket.id}/set-status/"
    first = _send(tablet, "post", url, {"status": "milling", "expect_status": "queued"}, key=key)
    second = _send(tablet, "post", url, {"status": "milling", "expect_status": "queued"}, key=key)

    assert first.status_code == second.status_code == 200
    assert second.json() == first.json()  # the queue's body is stored whole: ids and states
    assert first.json()["already_applied"] is False and first.json()["event_id"] is not None
    assert second.headers["Idempotent-Replayed"] == "true"
    assert AuditEvent.objects.filter(event_type="queue.status_changed", target_id=str(ticket.id)).count() == 1
    assert MillingBatch.objects.filter(ticket=ticket).count() == 1


def test_a_replay_publishes_nothing(tablet, monkeypatch, django_capture_on_commit_callbacks):
    from oilmill import signals

    sent = []
    monkeypatch.setattr(signals, "_publish", lambda group, payload: sent.append(payload["event"]))
    monkeypatch.setattr(signals, "queue_push_event", lambda payload: None)
    ticket = QueueTicketFactory(status=QueueTicket.STATUS_QUEUED)
    key = _key()
    url = f"/api/v1/queue-tickets/{ticket.id}/set-status/"
    with django_capture_on_commit_callbacks(execute=True):
        _send(tablet, "post", url, {"status": "milling"}, key=key)
    assert sent == ["queue.updated"]
    sent.clear()
    with django_capture_on_commit_callbacks(execute=True):
        assert _send(tablet, "post", url, {"status": "milling"}, key=key).headers["Idempotent-Replayed"] == "true"
    assert sent == []


def test_a_stored_refusal_is_replayed_too(tablet):
    url = "/api/v1/queue-tickets/999999/set-status/"
    key = _key()
    first = _send(tablet, "post", url, {"status": "milling"}, key=key)
    second = _send(tablet, "post", url, {"status": "milling"}, key=key)
    assert first.status_code == second.status_code == 404
    assert second.headers["Idempotent-Replayed"] == "true"
    assert IdempotencyKey.objects.get(key=key).response_status == 404


def test_the_same_key_with_another_request_is_a_422(office):
    key = _key()
    assert _send(office, "post", "/api/v1/customers/", PERSONAL, key=key).status_code == 201
    other = _send(office, "post", "/api/v1/customers/", {**PERSONAL, "last_name": "Altro"}, key=key)

    assert other.status_code == 422
    assert other.json()["code"] == "idempotency_key_reused"
    assert not Customer.objects.filter(last_name="Altro").exists()


def test_the_same_key_with_another_precondition_is_a_422(office):
    customer = CustomerFactory()
    key = _key()
    url = f"/api/v1/customers/{customer.id}/"
    assert _send(office, "patch", url, {"city": "Gravina"}, key=key, **{"If-Match": '"1"'}).status_code == 200
    again = _send(office, "patch", url, {"city": "Gravina"}, key=key, **{"If-Match": '"2"'})
    assert again.status_code == 422 and again.json()["code"] == "idempotency_key_reused"


def test_a_key_belongs_to_its_user(client):
    key = _key()
    _login(client, UserProfile.ROLE_OFFICE)
    assert _send(client, "post", "/api/v1/customers/", PERSONAL, key=key).status_code == 201
    other = Client()
    _login(other, UserProfile.ROLE_OFFICE)
    second = _send(other, "post", "/api/v1/customers/", PERSONAL, key=key)

    assert second.status_code == 201 and "Idempotent-Replayed" not in second.headers
    assert Customer.objects.filter(last_name="Abbracciavento").count() == 2
    assert IdempotencyKey.objects.filter(key=key).count() == 2


def test_without_the_header_nothing_changes(office):
    assert _send(office, "post", "/api/v1/customers/", PERSONAL).status_code == 201
    assert _send(office, "post", "/api/v1/customers/", PERSONAL).status_code == 201
    assert Customer.objects.filter(last_name="Abbracciavento").count() == 2
    assert not IdempotencyKey.objects.exists()


@pytest.mark.parametrize("value", ["not-a-uuid", "6ba7b810-9dad-11d1-80b4-00c04fd430c8", "12345"])
def test_a_key_that_is_not_a_uuid_v4_is_a_400(office, value):
    response = _send(office, "post", "/api/v1/customers/", PERSONAL, key=value)
    assert response.status_code == 400
    assert response.json() == {"detail": "Idempotency-Key non valida: serve un UUID v4.", "code": "idempotency_key_invalid"}
    assert not Customer.objects.filter(last_name="Abbracciavento").exists()
    assert not IdempotencyKey.objects.exists()


def test_a_chain_of_decorated_actions_stores_one_key(office):
    """partial_update calls update, both decorated: the guard runs the inner one plainly."""
    customer = CustomerFactory()
    key = _key()
    response = _send(office, "patch", f"/api/v1/customers/{customer.id}/", {"city": "Gravina"}, key=key)
    assert response.status_code == 200, response.content
    assert IdempotencyKey.objects.filter(key=key).count() == 1
    customer.refresh_from_db()
    assert customer.city == "Gravina" and customer.version == 2


# --- what is not stored -------------------------------------------------------------------------


def test_a_403_from_the_view_is_not_stored(client):
    _login(client, UserProfile.ROLE_FORKLIFT)
    weighing = WeighingFactory(is_validated=False)
    key = _key()
    refused = _send(client, "patch", f"/api/v1/weighings/{weighing.id}/", {"applied_price_per_kg": "0.5000"}, key=key)
    assert refused.status_code == 403
    assert not IdempotencyKey.objects.exists()


def test_a_403_of_the_permissions_never_reaches_the_key(client):
    _login(client, UserProfile.ROLE_VIEWER)
    ticket = QueueTicketFactory()
    response = _send(client, "post", f"/api/v1/queue-tickets/{ticket.id}/set-status/", {"status": "milling"}, key=_key())
    assert response.status_code == 403
    assert not IdempotencyKey.objects.exists()


def test_a_429_rolls_back_and_the_same_key_runs_again(office, monkeypatch):
    original = customers_service.create

    def throttled(*args, **kwargs):
        original(*args, **kwargs)  # the write happens, then the request is refused
        raise Throttled(wait=5)

    monkeypatch.setattr(customers_service, "create", throttled)
    key = _key()
    refused = _send(office, "post", "/api/v1/customers/", PERSONAL, key=key)
    assert refused.status_code == 429
    assert not IdempotencyKey.objects.exists()
    assert not Customer.objects.filter(last_name="Abbracciavento").exists()  # rolled back with the key

    monkeypatch.setattr(customers_service, "create", original)
    retried = _send(office, "post", "/api/v1/customers/", PERSONAL, key=key)
    assert retried.status_code == 201 and "Idempotent-Replayed" not in retried.headers
    assert Customer.objects.filter(last_name="Abbracciavento").count() == 1


def test_a_500_rolls_back_and_is_not_stored(monkeypatch):
    client = Client(raise_request_exception=False)
    _login(client, UserProfile.ROLE_TABLET)
    ticket = QueueTicketFactory(status=QueueTicket.STATUS_QUEUED)

    def broken(*args, **kwargs):
        raise RuntimeError("database gone")

    monkeypatch.setattr(queue_service, "transition", broken)
    response = _send(client, "post", f"/api/v1/queue-tickets/{ticket.id}/set-status/", {"status": "milling"}, key=_key())
    assert response.status_code == 500
    assert not IdempotencyKey.objects.exists()


def test_a_503_returned_by_the_view_rolls_back_and_is_not_stored(tablet, monkeypatch):
    ticket = QueueTicketFactory(status=QueueTicket.STATUS_QUEUED)
    original = queue_service.transition

    def unavailable(*args, **kwargs):
        original(*args, **kwargs)  # the move happens, then the view answers 503 (a returned response)
        raise queue_service.QueueError("Servizio non disponibile.", 503, code="unavailable")

    monkeypatch.setattr(queue_service, "transition", unavailable)
    response = _send(tablet, "post", f"/api/v1/queue-tickets/{ticket.id}/set-status/", {"status": "milling"}, key=_key())
    assert response.status_code == 503
    assert not IdempotencyKey.objects.exists()
    ticket.refresh_from_db()
    assert ticket.status == QueueTicket.STATUS_QUEUED  # rolled back with the key
    assert not MillingBatch.objects.filter(ticket=ticket).exists()


# --- X-Outbox-User --------------------------------------------------------------------------------


def test_an_outbox_operation_of_another_user_is_refused_before_any_write(client):
    """Another tab logged in as someone else: the item queued for the previous user must not
    go out with the new session."""
    current = _login(client, UserProfile.ROLE_TABLET)
    previous = UserFactory(role=UserProfile.ROLE_TABLET)
    ticket = QueueTicketFactory(status=QueueTicket.STATUS_QUEUED)
    events = AuditEvent.objects.count()
    key = _key()

    for headers in ({"X-Outbox-User": str(previous.id)}, {"X-Outbox-User": "not-an-id"}):
        response = _send(client, "post", f"/api/v1/queue-tickets/{ticket.id}/set-status/", {"status": "milling"}, key=key, **headers)
        assert response.status_code == 409
        assert response.json()["code"] == "outbox_user_mismatch"

    assert not IdempotencyKey.objects.exists()  # never stored: the right user may still send it
    ticket.refresh_from_db()
    assert ticket.status == QueueTicket.STATUS_QUEUED and not MillingBatch.objects.filter(ticket=ticket).exists()
    assert AuditEvent.objects.count() == events
    assert current.id != previous.id


def test_the_outbox_user_check_also_guards_writes_without_a_key(office):
    other = UserFactory(role=UserProfile.ROLE_OFFICE)
    response = _send(office, "post", "/api/v1/customers/", PERSONAL, **{"X-Outbox-User": str(other.id)})
    assert response.status_code == 409 and response.json()["code"] == "outbox_user_mismatch"
    assert not Customer.objects.filter(last_name="Abbracciavento").exists()


def test_an_outbox_operation_of_the_session_user_goes_through(client):
    user = _login(client, UserProfile.ROLE_TABLET)
    ticket = QueueTicketFactory(status=QueueTicket.STATUS_QUEUED)
    key = _key()
    response = _send(client, "post", f"/api/v1/queue-tickets/{ticket.id}/set-status/", {"status": "milling"}, key=key,
                     **{"X-Outbox-User": str(user.id)})
    assert response.status_code == 200, response.content
    assert IdempotencyKey.objects.get(key=key).response_status == 200
    ticket.refresh_from_db()
    assert ticket.status == QueueTicket.STATUS_MILLING


def test_an_expired_session_with_the_header_is_still_the_usual_403(client):
    ticket = QueueTicketFactory(status=QueueTicket.STATUS_QUEUED)
    response = _send(client, "post", f"/api/v1/queue-tickets/{ticket.id}/set-status/", {"status": "milling"},
                     key=_key(), **{"X-Outbox-User": "1"})
    assert response.status_code == 403  # the client pauses the outbox and asks for the login


def test_the_outbox_user_header_is_allowed_cross_origin():
    from django.conf import settings

    assert "x-outbox-user" in settings.CORS_ALLOW_HEADERS


def test_a_key_without_an_outcome_is_a_retryable_503_never_stored(client):
    """Defensive path (key and outcome are written in one transaction): a key found without
    its outcome answers 503 with Retry-After, not a 409 the client would show as a conflict."""
    user = _login(client, UserProfile.ROLE_TABLET)
    ticket = QueueTicketFactory(status=QueueTicket.STATUS_QUEUED)
    key = _key()
    IdempotencyKey.objects.create(user=user, key=key, method="POST", path="/x/", fingerprint="0" * 64)

    response = _send(client, "post", f"/api/v1/queue-tickets/{ticket.id}/set-status/", {"status": "milling"}, key=key)

    assert response.status_code == 503
    assert response.json()["code"] == "idempotency_in_progress"
    assert response.headers["Retry-After"] == str(idempotency.IN_PROGRESS_RETRY_AFTER)
    record = IdempotencyKey.objects.get(key=key)
    assert (record.response_status, record.response_body) == (None, None)  # nothing stored
    ticket.refresh_from_db()
    assert ticket.status == QueueTicket.STATUS_QUEUED  # nothing done


def test_a_412_is_stored(office):
    customer = CustomerFactory()
    key = _key()
    url = f"/api/v1/customers/{customer.id}/"
    first = _send(office, "patch", url, {"city": "Gravina"}, key=key, **{"If-Match": '"9"'})
    second = _send(office, "patch", url, {"city": "Gravina"}, key=key, **{"If-Match": '"9"'})
    assert first.status_code == second.status_code == 412
    assert second.json() == {"detail": first.json()["detail"], "code": "version_mismatch", "current_version": 1}


class _Accepted(APIView):
    """A decorated action answering 202 (accepted, queued: F8's notices)."""

    permission_classes = [IsAuthenticated]
    calls = 0

    @idempotency.idempotent()
    def post(self, request):
        type(self).calls += 1
        return Response({"queued": type(self).calls}, status=202)


def test_a_202_is_stored_and_replayed():
    _Accepted.calls = 0
    user = UserFactory(role=UserProfile.ROLE_OFFICE)
    key = _key()

    def accept():
        request = APIRequestFactory().post("/api/v1/accepted/", {"ticket_id": 1}, format="json", HTTP_IDEMPOTENCY_KEY=key)
        force_authenticate(request, user=user)
        return _Accepted.as_view()(request)

    first, second = accept(), accept()
    assert (first.status_code, second.status_code) == (202, 202)
    assert second["Idempotent-Replayed"] == "true" and not first.has_header("Idempotent-Replayed")
    assert first.data == second.data == {"queued": 1}
    assert _Accepted.calls == 1  # accepted once: the retry queues nothing
    assert IdempotencyKey.objects.get(user=user).response_status == 202


# --- no personal data in what is stored -----------------------------------------------------------


def _stored_text(key):
    return json.dumps(IdempotencyKey.objects.get(key=key).response_body)


def test_the_stored_customer_is_a_projection_without_personal_data(office):
    key = _key()
    assert _send(office, "post", "/api/v1/customers/", PERSONAL, key=key).status_code == 201
    stored = IdempotencyKey.objects.get(key=key).response_body
    assert set(stored) == set(idempotency.CUSTOMER_PROJECTION) == {"id", "customer_number", "version"}
    text = _stored_text(key)
    for value in PERSONAL.values():
        if len(value) > 3:
            assert value not in text


class _LanguageSerializer(serializers.Serializer):
    language = serializers.ChoiceField(choices=["it", "en"])


# DRF's message in the active language: '"X" is not a valid choice.' / '"X" non è una scelta valida.'
_CHOICE_ERROR = str(serializers.ChoiceField.default_error_messages["invalid_choice"]).format(input="Giuseppina Abbracciavento")


def _drf_request(body):
    return Request(APIRequestFactory().post("/api/v1/x/", body, format="json"), parsers=[JSONParser()])


def _choice_error_stored():
    """A ChoiceField error quotes the value it refused; what would be stored of it."""
    request = _drf_request({"language": "Giuseppina Abbracciavento"})
    serializer = _LanguageSerializer(data=request.data)
    assert not serializer.is_valid()
    assert serializer.errors["language"] == [_CHOICE_ERROR]  # the echo: the value is quoted in the message
    return idempotency.project(serializer.errors, 400, None, request)


def test_a_stored_validation_error_never_echoes_the_request():
    stored = _choice_error_stored()
    assert stored == {"language": [idempotency.SCRUBBED]}
    assert "Abbracciavento" not in json.dumps(stored)


def test_without_the_scrubbing_the_echo_would_be_stored(monkeypatch):
    """The test above fails when the scrubbing is off: it is what removes the value."""
    monkeypatch.setattr(idempotency, "_request_strings", lambda data: set())
    assert _choice_error_stored() == {"language": [_CHOICE_ERROR]}


def test_an_endpoint_error_quoting_the_request_is_scrubbed_when_stored(office):
    """End to end: the manual weighing's customer_id error quotes the pk it was given."""
    key = _key()
    response = _send(office, "post", "/api/v1/weighings/manual/",
                     {"customer_id": "987654", "occurred_at": timezone.now().isoformat(), "gross_kg": "400"}, key=key)
    assert response.status_code == 400
    assert "987654" in json.dumps(response.json())  # the client gets the full message once
    stored = IdempotencyKey.objects.get(key=key).response_body
    assert stored == {"customer_id": [idempotency.SCRUBBED]}


def test_the_stored_weighing_keeps_only_ids_weights_and_states(client):
    _login(client, UserProfile.ROLE_OFFICE)
    weighing = WeighingFactory(customer=None, is_validated=False)
    key = _key()
    response = _send(client, "post", f"/api/v1/weighings/{weighing.id}/assign-customer/",
                     {"create_customer": {**PERSONAL, "quick_create": True}}, key=key)
    assert response.status_code == 200, response.content
    stored = IdempotencyKey.objects.get(key=key).response_body
    assert set(stored) == {"id", "version", "customer_id", "is_validated", "gross_kg", "tare_kg", "net_kg", "box_count",
                           "occurred_at", "queue_ticket_id", "warnings", "public_link_reissued"}
    assert stored["customer_id"] == Customer.objects.get(last_name="Abbracciavento").id
    text = _stored_text(key)
    for value in PERSONAL.values():
        if len(value) > 3:
            assert value not in text


def test_the_stored_batch_keeps_only_its_oil(tablet):
    batch = MillingBatchFactory(ticket=QueueTicketFactory(status=QueueTicket.STATUS_MILLING, olives_kg=Decimal("300.00")))
    key = _key()
    response = _send(tablet, "patch", f"/api/v1/milling-batches/{batch.id}/", {"oil_liters": "45.50", "notes": "Giuseppina"}, key=key)
    assert response.status_code == 200, response.content
    stored = IdempotencyKey.objects.get(key=key).response_body
    assert set(stored) == {"id", "version", "oil_liters", "oil_kg", "oil_yield_l_per_kg"}
    assert stored["oil_liters"] == "45.50" and stored["version"] == 2


def test_the_stored_enqueue_has_ids_numbers_and_kg_only(tablet):
    customer = CustomerFactory(**{k: v for k, v in PERSONAL.items() if k not in ("tax_code",)})
    WeighingFactory(customer=customer)
    key = _key()
    assert _send(tablet, "post", "/api/v1/queue-tickets/enqueue-weighings/", {"customer_id": customer.id}, key=key).status_code == 201
    stored = IdempotencyKey.objects.get(key=key).response_body
    assert set(stored) == {"id", "queue_ticket_id", "queue_number", "status", "olives_kg", "weighing_ids", "event_id", "attached"}


# --- concurrency ------------------------------------------------------------------------------------


@pytest.mark.django_db(transaction=True)
def test_two_concurrent_requests_with_the_same_key_make_one_mutation(monkeypatch):
    user = UserFactory(role=UserProfile.ROLE_TABLET)
    customer = CustomerFactory()
    key = _key()
    original = queue_service.enqueue_manual
    entered = threading.Event()
    saw_waiter = threading.Event()

    def slow_enqueue(*args, **kwargs):
        """The first request holds its key row uncommitted until the second waits on it."""
        result = original(*args, **kwargs)
        if not entered.is_set():
            entered.set()
            deadline = time.monotonic() + 20
            with connection.cursor() as cursor:
                cursor.execute("SELECT pg_backend_pid()")
                own = cursor.fetchone()[0]
                while time.monotonic() < deadline:
                    # inside a transaction pg_stat_activity is a snapshot taken once: refresh it
                    cursor.execute("SELECT pg_stat_clear_snapshot()")
                    cursor.execute(
                        "SELECT count(*) FROM pg_stat_activity WHERE pid <> %s AND wait_event_type = 'Lock' "
                        "AND datname = current_database() AND query ILIKE %s", [own, "%oilmill_idempotencykey%"],
                    )
                    if cursor.fetchone()[0]:
                        saw_waiter.set()
                        break
                    time.sleep(0.02)
        return result

    monkeypatch.setattr(queue_service, "enqueue_manual", slow_enqueue)
    responses = {}

    def send(name):
        try:
            client = Client()
            client.force_login(user)
            responses[name] = _send(client, "post", "/api/v1/queue-tickets/enqueue-customer/",
                                    {"customer_id": customer.id, "olives_kg": "300"}, key=key)
        finally:
            connection.close()  # every thread has its own connection

    first = threading.Thread(target=send, args=("first",))
    first.start()
    assert entered.wait(timeout=20)
    second = threading.Thread(target=send, args=("second",))
    second.start()
    first.join(timeout=30)
    second.join(timeout=30)

    assert saw_waiter.is_set()  # the second request really waited for the first one's commit
    assert responses["first"].status_code == responses["second"].status_code == 201
    assert responses["second"].headers["Idempotent-Replayed"] == "true"
    assert responses["second"].json()["id"] == responses["first"].json()["id"]
    assert QueueTicket.objects.filter(customer=customer).count() == 1
    assert IdempotencyKey.objects.filter(key=key).count() == 1


# --- purge and audit -----------------------------------------------------------------------------


def test_the_purge_drops_the_keys_older_than_the_ttl(settings):
    settings.IDEMPOTENCY_TTL_HOURS = 72
    user = UserFactory(role=UserProfile.ROLE_OFFICE)
    old = IdempotencyKey.objects.create(user=user, key=uuid.uuid4(), method="POST", path="/x/", fingerprint="0" * 64)
    recent = IdempotencyKey.objects.create(user=user, key=uuid.uuid4(), method="POST", path="/x/", fingerprint="0" * 64)
    IdempotencyKey.objects.filter(pk=old.pk).update(created_at=timezone.now() - timedelta(hours=73))
    IdempotencyKey.objects.filter(pk=recent.pk).update(created_at=timezone.now() - timedelta(hours=71))

    assert purge_idempotency_keys() == 1
    assert list(IdempotencyKey.objects.values_list("pk", flat=True)) == [recent.pk]


def test_the_purge_is_scheduled_daily():
    from django.conf import settings as django_settings

    from config import settings as base

    assert base.CELERY_BEAT_SCHEDULE["purge-idempotency-keys"]["task"] == "oilmill.tasks.purge_idempotency_keys"
    assert django_settings.IDEMPOTENCY_TTL_HOURS > 48  # longer than the outbox keeps an operation


def test_the_audit_tells_an_operation_replayed_by_the_outbox(tablet):
    ticket = QueueTicketFactory(status=QueueTicket.STATUS_QUEUED)
    key = _key()
    response = _send(tablet, "post", f"/api/v1/queue-tickets/{ticket.id}/set-status/", {"status": "milling"}, key=key,
                     **{"X-Client-Queued-At": "2026-11-12T10:03:12+01:00"})
    event = AuditEvent.objects.get(pk=response.json()["event_id"])
    assert event.payload["client"] == {"queued_at": "2026-11-12T10:03:12+01:00", "op": key}


def test_the_audit_keeps_no_free_text_from_the_client_headers(tablet):
    ticket = QueueTicketFactory(status=QueueTicket.STATUS_QUEUED)
    response = _send(tablet, "post", f"/api/v1/queue-tickets/{ticket.id}/set-status/", {"status": "milling"},
                     **{"X-Client-Queued-At": "Mario Rossi"})
    event = AuditEvent.objects.get(pk=response.json()["event_id"])
    assert "client" not in event.payload

    # without the headers: no "client" either
    response = _send(tablet, "post", f"/api/v1/queue-tickets/{ticket.id}/set-status/", {"status": "completed"})
    assert response.status_code == 200, response.content
    assert "client" not in AuditEvent.objects.get(pk=response.json()["event_id"]).payload
