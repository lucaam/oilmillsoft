"""WP1: preconditions and stable conflict codes of the queue (offline replays)."""

import json
from datetime import timedelta
from decimal import Decimal

import pytest
from django.utils import timezone

from oilmill.models import AppConfiguration, AuditEvent, MillingBatch, QueueTicket, UserProfile, Weighing
from oilmill.services import queue as queue_service
from oilmill.tests.factories import (
    CustomerFactory,
    CustomerNotificationFactory,
    MillingBatchFactory,
    QueueTicketFactory,
    UserFactory,
    WeighingFactory,
)

pytestmark = pytest.mark.django_db
Q = QueueTicket


@pytest.fixture
def tablet(client):
    client.force_login(UserFactory(role=UserProfile.ROLE_TABLET))
    return client


def _capacity(value):
    config = AppConfiguration.get_current()
    config.milling_capacity = value
    config.save()


def _post(client, url, body=None):
    return client.post(url, json.dumps(body or {}), content_type="application/json")


def _status(client, ticket, status, **extra):
    return _post(client, f"/api/v1/queue-tickets/{ticket.id}/set-status/", {"status": status, **extra})


def _iso(moment):
    return timezone.localtime(moment).isoformat()


# --- expect_status ---------------------------------------------------------------------------------


def test_a_move_from_a_state_that_changed_is_a_stale_status(tablet):
    ticket = QueueTicketFactory(status=Q.STATUS_QUEUED)
    queue_service.transition(ticket.id, Q.STATUS_MILLING, actor=None)  # the other tablet
    ticket.refresh_from_db()

    response = _status(tablet, ticket, "completed", expect_status="queued")

    assert response.status_code == 409
    body = response.json()
    assert body["code"] == "stale_status" and body["current_status"] == "milling"
    assert body["updated_at"] == _iso(ticket.updated_at)
    ticket.refresh_from_db()
    assert ticket.status == Q.STATUS_MILLING


def test_the_same_move_from_two_tablets_is_already_applied_without_writing(tablet):
    ticket = QueueTicketFactory(status=Q.STATUS_QUEUED)
    queue_service.transition(ticket.id, Q.STATUS_MILLING, actor=None)
    batch = MillingBatch.objects.get(ticket=ticket)
    events = AuditEvent.objects.count()

    response = _status(tablet, ticket, "milling", expect_status="queued")

    assert response.status_code == 200
    assert response.json() == {"status": "milling", "ticket_id": ticket.id, "event_id": None, "already_applied": True}
    assert AuditEvent.objects.count() == events
    assert MillingBatch.objects.get(ticket=ticket).version == batch.version


def test_expect_status_matching_moves_as_before(tablet):
    ticket = QueueTicketFactory(status=Q.STATUS_QUEUED)
    response = _status(tablet, ticket, "milling", expect_status="queued")
    assert response.status_code == 200 and response.json()["already_applied"] is False
    assert AuditEvent.objects.get(pk=response.json()["event_id"]).undoable


def test_an_invalid_expect_status_is_a_400(tablet):
    ticket = QueueTicketFactory(status=Q.STATUS_QUEUED)
    response = _status(tablet, ticket, "milling", expect_status="flying")
    assert response.status_code == 400 and response.json()["code"] == "invalid_expect_status"
    assert _status(tablet, ticket, "nowhere").json()["code"] == "invalid_status"


def test_a_completion_replayed_with_the_same_oil_is_already_applied(tablet):
    ticket = QueueTicketFactory(status=Q.STATUS_MILLING, olives_kg=Decimal("300.00"))
    MillingBatchFactory(ticket=ticket)
    queue_service.transition(ticket.id, Q.STATUS_COMPLETED, actor=None, oil_liters=Decimal("50.00"))

    same = _status(tablet, ticket, "completed", expect_status="milling", oil_liters="50.0")
    assert same.status_code == 200 and same.json()["already_applied"] is True


def test_a_completion_replayed_with_another_oil_is_a_conflict(tablet):
    ticket = QueueTicketFactory(status=Q.STATUS_MILLING, olives_kg=Decimal("300.00"))
    batch = MillingBatchFactory(ticket=ticket)
    queue_service.transition(ticket.id, Q.STATUS_COMPLETED, actor=None, oil_liters=Decimal("50.00"))
    batch.refresh_from_db()

    other = _status(tablet, ticket, "completed", expect_status="milling", oil_liters="52.40")

    assert other.status_code == 409
    assert other.json()["code"] == "has_oil"
    assert (other.json()["batch_id"], other.json()["batch_version"], other.json()["current_status"]) == (batch.id, batch.version, "completed")
    batch.refresh_from_db()
    assert batch.oil_liters == Decimal("50.00")  # the server's oil is kept


def test_a_completion_with_oil_replayed_on_one_completed_without_oil_is_stale(tablet):
    ticket = QueueTicketFactory(status=Q.STATUS_MILLING, olives_kg=Decimal("300.00"))
    batch = MillingBatchFactory(ticket=ticket)
    queue_service.transition(ticket.id, Q.STATUS_COMPLETED, actor=None)

    response = _status(tablet, ticket, "completed", expect_status="milling", oil_kg="45.00")

    assert response.status_code == 409
    assert response.json()["code"] == "stale_status" and response.json()["batch_id"] == batch.id


def test_the_undo_keeps_its_message_and_never_counts_as_applied(tablet):
    ticket = QueueTicketFactory(status=Q.STATUS_QUEUED)
    moved = _status(tablet, ticket, "milling").json()["event_id"]
    queue_service.transition(ticket.id, Q.STATUS_COMPLETED, actor=None)

    response = _post(tablet, "/api/v1/queue-tickets/undo/", {"event_id": moved})

    assert response.status_code == 409
    assert response.json()["code"] == "stale_status"
    assert response.json()["detail"] == "Il ticket è cambiato dopo questa operazione: annullamento non applicabile."


# --- occurred_at --------------------------------------------------------------------------------------


def test_occurred_at_is_the_start_and_the_end_of_the_milling(tablet):
    _capacity(2)
    ticket = QueueTicketFactory(status=Q.STATUS_QUEUED, olives_kg=Decimal("300.00"))
    started = timezone.now() - timedelta(hours=3)
    ended = timezone.now() - timedelta(hours=1)

    first = _status(tablet, ticket, "milling", expect_status="queued", occurred_at=_iso(started))
    second = _status(tablet, ticket, "completed", expect_status="milling", occurred_at=_iso(ended), oil_liters="40.00")

    assert first.status_code == second.status_code == 200, second.content
    batch = MillingBatch.objects.get(ticket=ticket)
    assert (batch.started_at, batch.completed_at) == (started, ended)
    event = AuditEvent.objects.get(pk=second.json()["event_id"])
    assert event.payload["occurred_at"] == _iso(ended)


def test_without_occurred_at_the_move_happens_now(tablet):
    ticket = QueueTicketFactory(status=Q.STATUS_QUEUED)
    before = timezone.now()
    response = _status(tablet, ticket, "milling")
    assert response.status_code == 200
    assert MillingBatch.objects.get(ticket=ticket).started_at >= before
    assert AuditEvent.objects.get(pk=response.json()["event_id"]).payload["occurred_at"] is None


@pytest.mark.parametrize("delta", [timedelta(hours=-13), timedelta(minutes=3)])
def test_occurred_at_outside_the_window_is_a_400(tablet, delta):
    ticket = QueueTicketFactory(status=Q.STATUS_QUEUED)
    response = _status(tablet, ticket, "milling", occurred_at=_iso(timezone.now() + delta))
    assert response.status_code == 400 and response.json()["code"] == "occurred_at_out_of_range"
    ticket.refresh_from_db()
    assert ticket.status == Q.STATUS_QUEUED


@pytest.mark.parametrize("value", ["2026-11-12T10:03:12", "ieri", "2026-13-40T10:00:00+01:00", 1731402192])
def test_occurred_at_must_be_an_iso_date_time_with_offset(tablet, value):
    ticket = QueueTicketFactory(status=Q.STATUS_QUEUED)
    response = _status(tablet, ticket, "milling", occurred_at=value)
    assert response.status_code == 400 and response.json()["code"] == "occurred_at_invalid"


def test_an_end_before_the_start_is_a_400(tablet):
    ticket = QueueTicketFactory(status=Q.STATUS_MILLING)
    MillingBatchFactory(ticket=ticket, started_at=timezone.now() - timedelta(hours=1))
    response = _status(tablet, ticket, "completed", occurred_at=_iso(timezone.now() - timedelta(hours=2)))
    assert response.status_code == 400 and response.json()["code"] == "occurred_at_before_start"
    ticket.refresh_from_db()
    assert ticket.status == Q.STATUS_MILLING


def test_a_start_sent_slightly_ahead_never_makes_a_completion_end_before_it(tablet):
    ticket = QueueTicketFactory(status=Q.STATUS_MILLING)
    ahead = timezone.now() + timedelta(seconds=90)
    MillingBatchFactory(ticket=ticket, started_at=ahead)  # a tablet whose clock runs ahead
    assert _status(tablet, ticket, "completed").status_code == 200
    batch = MillingBatch.objects.get(ticket=ticket)
    assert batch.completed_at >= batch.started_at


# --- already_enqueued -----------------------------------------------------------------------------------


def test_enqueuing_deliveries_already_in_a_partita_answers_that_partita(tablet):
    customer = CustomerFactory()
    WeighingFactory(customer=customer)
    first = _post(tablet, "/api/v1/queue-tickets/enqueue-weighings/", {"customer_id": customer.id}).json()

    second = _post(tablet, "/api/v1/queue-tickets/enqueue-weighings/", {"customer_id": customer.id})

    assert second.status_code == 409
    assert second.json()["code"] == "already_enqueued"
    assert (second.json()["queue_ticket_id"], second.json()["queue_number"]) == (first["id"], first["queue_number"])
    assert QueueTicket.objects.filter(customer=customer).count() == 1


def test_the_race_with_another_device_is_already_enqueued_too(tablet, monkeypatch):
    """The view saw free deliveries, then another device enqueued them before the lock."""
    customer = CustomerFactory()
    weighing = WeighingFactory(customer=customer)
    stale = list(queue_service.free_weighings(customer))
    other, _event = queue_service.enqueue_weighings(customer, [weighing], actor=None)
    monkeypatch.setattr(queue_service, "free_weighings", lambda customer, group=None: stale)

    response = _post(tablet, "/api/v1/queue-tickets/enqueue-weighings/", {"customer_id": customer.id})

    assert response.status_code == 409
    assert response.json()["code"] == "already_enqueued" and response.json()["queue_ticket_id"] == other.id


def test_nothing_to_enqueue_stays_a_400(tablet):
    customer = CustomerFactory()
    WeighingFactory(customer=customer, is_validated=False)
    response = _post(tablet, "/api/v1/queue-tickets/enqueue-weighings/", {"customer_id": customer.id})
    assert response.status_code == 400 and response.json()["code"] == "nothing_to_enqueue"

    milled = CustomerFactory()  # deliveries in a partita already milling: a stale request, not "already queued"
    weighing = WeighingFactory(customer=milled)
    QueueTicketFactory(customer=milled, status=Q.STATUS_MILLING, weighings=[weighing])
    response = _post(tablet, "/api/v1/queue-tickets/enqueue-weighings/", {"customer_id": milled.id})
    assert response.status_code == 400 and response.json()["code"] == "nothing_to_enqueue"


def test_already_enqueued_follows_the_provenance_group(tablet):
    customer = CustomerFactory()
    organic = WeighingFactory(customer=customer, is_organic=True)
    WeighingFactory(customer=customer)
    queue_service.enqueue_weighings(customer, [organic], actor=None)

    conventional = _post(tablet, "/api/v1/queue-tickets/enqueue-weighings/", {"customer_id": customer.id, "is_organic": False})
    assert conventional.status_code == 201  # the other group is still free
    again = _post(tablet, "/api/v1/queue-tickets/enqueue-weighings/", {"customer_id": customer.id, "is_organic": True})
    assert again.status_code == 409 and again.json()["queue_ticket_id"] == Weighing.objects.get(pk=organic.pk).queue_ticket_id


@pytest.mark.parametrize("body, code", [({}, "customer_required"), ({"customer_id": "abc"}, "customer_required")])
def test_enqueue_validation_errors_have_codes(tablet, body, code):
    response = _post(tablet, "/api/v1/queue-tickets/enqueue-weighings/", body)
    assert response.status_code == 400 and response.json()["code"] == code
    assert _post(tablet, "/api/v1/queue-tickets/enqueue-customer/", {"customer_id": 999999}).json()["code"] == "not_found"


# --- the codes of the queue errors -------------------------------------------------------------------------


def test_capacity_full(tablet):
    _capacity(1)
    QueueTicketFactory(status=Q.STATUS_MILLING)
    ticket = QueueTicketFactory(status=Q.STATUS_QUEUED)
    response = _status(tablet, ticket, "milling", expect_status="queued")
    assert response.status_code == 409
    assert response.json()["code"] == "capacity_full" and response.json()["milling_capacity"] == 1


def test_transition_not_allowed(tablet):
    ticket = QueueTicketFactory(status=Q.STATUS_QUEUED)
    response = _status(tablet, ticket, "collected")
    assert response.status_code == 409
    assert response.json()["code"] == "transition_not_allowed" and response.json()["current_status"] == "queued"


def test_has_oil_when_putting_back_a_milling_with_oil(tablet):
    ticket = QueueTicketFactory(status=Q.STATUS_MILLING, olives_kg=Decimal("300.00"))
    batch = MillingBatchFactory(ticket=ticket)
    queue_service.record_oil(batch.id, actor=None, oil_liters=Decimal("10.00"))
    response = _status(tablet, ticket, "queued")
    assert response.status_code == 409 and response.json()["code"] == "has_oil"


def test_not_removable_and_not_found(tablet):
    milling = QueueTicketFactory(status=Q.STATUS_MILLING)
    assert _post(tablet, f"/api/v1/queue-tickets/{milling.id}/remove/").json()["code"] == "not_removable"
    notified = CustomerNotificationFactory(ticket=QueueTicketFactory(status=Q.STATUS_QUEUED)).ticket
    assert _post(tablet, f"/api/v1/queue-tickets/{notified.id}/remove/").json()["code"] == "not_removable"
    with pytest.raises(queue_service.QueueError) as missing:
        queue_service.remove(999999, actor=None)
    assert (missing.value.status, missing.value.code) == (404, "not_found")


def test_undo_codes(tablet):
    ticket = QueueTicketFactory(status=Q.STATUS_QUEUED)
    event_id = _status(tablet, ticket, "milling").json()["event_id"]
    assert _post(tablet, "/api/v1/queue-tickets/undo/", {"event_id": event_id}).status_code == 200
    again = _post(tablet, "/api/v1/queue-tickets/undo/", {"event_id": event_id})
    assert again.status_code == 409 and again.json()["code"] == "already_undone"

    advanced = _post(tablet, "/api/v1/queue-tickets/advance-queue/").json()["event_id"]
    refused = _post(tablet, "/api/v1/queue-tickets/undo/", {"event_id": advanced})
    assert refused.status_code == 400 and refused.json()["code"] == "not_undoable"
    missing = _post(tablet, "/api/v1/queue-tickets/undo/", {"event_id": 999999})
    assert missing.status_code == 404 and missing.json()["code"] == "not_found"


def test_already_advanced(tablet):
    ticket = QueueTicketFactory(status=Q.STATUS_MILLING)
    response = _post(tablet, "/api/v1/queue-tickets/advance-queue/", {"expected_completed_id": ticket.id + 1000})
    assert response.status_code == 409 and response.json()["code"] == "already_advanced"


def test_every_queue_error_has_a_code_and_a_detail():
    error = queue_service.QueueError("Ticket non trovato.", 404, code="not_found")
    assert error.as_dict() == {"detail": "Ticket non trovato.", "code": "not_found"}
    assert queue_service.QueueError("x").as_dict()["code"] == "conflict"


# --- transitions -------------------------------------------------------------------------------------------


def test_the_transitions_come_from_the_service(tablet):
    response = tablet.get("/api/v1/queue-tickets/transitions/")
    assert response.status_code == 200
    assert response.json() == {
        "transitions": {status: list(moves) for status, moves in queue_service.TRANSITIONS.items()},
        "removable": list(queue_service.REMOVABLE),
    }
    assert response.json()["transitions"]["queued"] == ["milling"]


@pytest.mark.parametrize("role", [UserProfile.ROLE_VIEWER, UserProfile.ROLE_FORKLIFT, None])
def test_the_transitions_are_for_the_queue_operators(client, role):
    if role is not None:
        client.force_login(UserFactory(role=role))
    assert client.get("/api/v1/queue-tickets/transitions/").status_code == 403


@pytest.mark.parametrize("role", [UserProfile.ROLE_VIEWER, UserProfile.ROLE_FORKLIFT])
def test_the_queue_writes_are_for_the_queue_operators(client, role):
    client.force_login(UserFactory(role=role))
    ticket = QueueTicketFactory(status=Q.STATUS_QUEUED)
    customer = CustomerFactory()
    assert _status(client, ticket, "milling", expect_status="queued").status_code == 403
    assert _post(client, "/api/v1/queue-tickets/enqueue-weighings/", {"customer_id": customer.id}).status_code == 403
    assert _post(client, "/api/v1/queue-tickets/enqueue-customer/", {"customer_id": customer.id}).status_code == 403
    ticket.refresh_from_db()
    assert ticket.status == Q.STATUS_QUEUED


# --- the period of the weighings ---------------------------------------------------------------------------


def test_the_weighings_filter_by_period(client):
    client.force_login(UserFactory(role=UserProfile.ROLE_OFFICE))
    now = timezone.now()
    old = WeighingFactory(occurred_at=now - timedelta(days=10))
    inside = WeighingFactory(occurred_at=now - timedelta(days=2))
    edge = WeighingFactory(occurred_at=now - timedelta(days=1))

    after, before = _iso(now - timedelta(days=3)), _iso(edge.occurred_at)
    response = client.get("/api/v1/weighings/", {"occurred_after": after, "occurred_before": before, "page_size": 100})

    assert response.status_code == 200
    ids = {row["id"] for row in response.json()["results"]}
    assert inside.id in ids and old.id not in ids
    assert edge.id not in ids  # occurred_before excludes its bound
    assert client.get("/api/v1/weighings/", {"occurred_after": "yesterday"}).status_code == 400
    assert Weighing.objects.count() == 3
