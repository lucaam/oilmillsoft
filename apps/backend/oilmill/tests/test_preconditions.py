"""WP1: ``version`` and the ``If-Match`` preconditions of customers, weighings and litres."""

import json
from datetime import timedelta
from decimal import Decimal

import pytest
from django.utils import timezone

from oilmill.models import AuditEvent, Customer, MillingBatch, QueueTicket, UserProfile, Weighing
from oilmill.preconditions import InvalidPrecondition, parse_if_match
from oilmill.services import analytics
from oilmill.services import customers as customers_service
from oilmill.services import queue as queue_service
from oilmill.services import weighings as lifecycle
from oilmill.tests.factories import (
    CustomerFactory,
    MillingBatchFactory,
    QueueTicketFactory,
    UserFactory,
    WeighingFactory,
)

pytestmark = pytest.mark.django_db


def _send(client, method, url, body=None, if_match=None):
    headers = {"If-Match": if_match} if if_match is not None else {}
    return getattr(client, method)(url, json.dumps(body or {}), content_type="application/json", headers=headers)


def _login(client, role):
    user = UserFactory(role=role)
    client.force_login(user)
    return user


@pytest.fixture
def office(client):
    _login(client, UserProfile.ROLE_OFFICE)
    return client


@pytest.fixture
def admin(client):
    _login(client, UserProfile.ROLE_ADMIN)
    return client


@pytest.fixture
def tablet(client):
    _login(client, UserProfile.ROLE_TABLET)
    return client


# --- the header --------------------------------------------------------------------------------


@pytest.mark.parametrize("value, version", [('"7"', 7), ('W/"7"', 7), ("7", 7), (" 12 ", 12), (None, None), ("", None), ("*", None)])
def test_if_match_accepts_the_version_in_its_usual_forms(value, version):
    assert parse_if_match(value) == version


@pytest.mark.parametrize("value", ['"abc"', "7, 8", '"-1"', "W/", '"7.5"'])
def test_if_match_that_is_not_a_version_is_refused(value):
    with pytest.raises(InvalidPrecondition):
        parse_if_match(value)


def test_an_invalid_if_match_is_a_400(office):
    customer = CustomerFactory()
    response = _send(office, "patch", f"/api/v1/customers/{customer.id}/", {"city": "Gravina"}, if_match="abc")
    assert response.status_code == 400
    assert response.json() == {"detail": 'If-Match non valido: atteso il numero di versione, ad esempio "7".',
                               "code": "invalid_precondition"}
    customer.refresh_from_db()
    assert customer.city == "Bari"


# --- customers ----------------------------------------------------------------------------------


def test_a_stale_customer_edit_is_a_412_without_write_or_audit(office):
    customer = CustomerFactory()
    customers_service.update(customer.pk, {"city": "Altamura"}, actor=None)  # another office PC: version 2
    events = AuditEvent.objects.count()

    response = _send(office, "patch", f"/api/v1/customers/{customer.id}/", {"mobile": "3330001111"}, if_match='"1"')

    assert response.status_code == 412
    assert response.json() == {"detail": response.json()["detail"], "code": "version_mismatch", "current_version": 2}
    customer.refresh_from_db()
    assert (customer.mobile, customer.version) == ("", 2)
    assert AuditEvent.objects.count() == events


def test_the_right_version_saves_and_answers_the_next_one(office):
    customer = CustomerFactory()
    response = _send(office, "patch", f"/api/v1/customers/{customer.id}/", {"mobile": "3330001111"}, if_match='"1"')

    assert response.status_code == 200, response.content
    assert response.json()["version"] == 2 and response.headers["ETag"] == '"2"'
    customer.refresh_from_db()
    assert (customer.mobile, customer.version) == ("3330001111", 2)
    # one audit event per edit, by the service with the explicit actor (the signal only broadcasts)
    events = AuditEvent.objects.filter(target_type="customer", target_id=str(customer.pk))
    assert [event.event_type for event in events] == ["customer.updated"]
    event = events.get()
    assert event.payload == {"customer_id": customer.id, "customer_number": customer.customer_number, "fields": ["mobile"], "version": 2}
    assert event.actor is not None and event.actor.profile.role == UserProfile.ROLE_OFFICE
    assert "3330001111" not in json.dumps(event.payload)


def test_without_if_match_the_edit_works_as_before(office):
    customer = CustomerFactory()
    customers_service.update(customer.pk, {"city": "Altamura"}, actor=None)
    response = _send(office, "patch", f"/api/v1/customers/{customer.id}/", {"mobile": "3330001111"})
    assert response.status_code == 200 and response.json()["version"] == 3


def test_an_edit_that_changes_nothing_keeps_the_version(office):
    customer = CustomerFactory(city="Bari")
    response = _send(office, "patch", f"/api/v1/customers/{customer.id}/", {"city": "Bari"}, if_match='"1"')
    assert response.status_code == 200 and response.json()["version"] == 1
    assert not AuditEvent.objects.filter(event_type="customer.updated").exists()


def test_the_version_is_read_only_and_in_the_etag(office):
    customer = CustomerFactory()
    detail = office.get(f"/api/v1/customers/{customer.id}/")
    assert detail.json()["version"] == 1 and detail.headers["ETag"] == '"1"'

    response = _send(office, "patch", f"/api/v1/customers/{customer.id}/", {"version": 99, "city": "Gravina"})
    assert response.status_code == 200
    customer.refresh_from_db()
    assert customer.version == 2  # the client never picks it


def test_a_new_customer_starts_at_version_one(office):
    response = _send(office, "post", "/api/v1/customers/", {
        "first_name": "Anna", "last_name": "Verdi", "street_name": "Roma", "street_number": "3", "version": 50,
    })
    assert response.status_code == 201, response.content
    assert response.json()["version"] == 1 and response.headers["ETag"] == '"1"'
    customer = Customer.objects.get(pk=response.json()["id"])
    assert customer.customer_number  # allocated by the service


def test_the_creation_is_audited_once_with_the_actor_passed_by_the_service():
    office = UserFactory(role=UserProfile.ROLE_OFFICE)
    customer = customers_service.create(
        {"first_name": "Anna", "last_name": "Verdi", "street_name": "Roma", "street_number": "3"}, actor=office,
    )  # no request: the actor can only come from the argument
    events = AuditEvent.objects.filter(target_type="customer", target_id=str(customer.pk))
    assert [event.event_type for event in events] == ["customer.created"]
    event = events.get()
    assert (event.actor, event.actor_type) == (office, AuditEvent.ACTOR_USER)
    assert event.payload == {"customer_id": customer.id, "customer_number": customer.customer_number, "version": 1}
    assert "Verdi" not in json.dumps(event.payload)


def test_the_version_is_read_only_in_the_admin_and_admin_edits_are_audited(client):
    from django.contrib import admin as django_admin

    superuser = UserFactory(role=UserProfile.ROLE_SUPERUSER, is_staff=True, is_superuser=True)
    client.force_login(superuser)
    customer = CustomerFactory()
    page = client.get(f"/admin/oilmill/customer/{customer.pk}/change/")
    assert page.status_code == 200
    assert 'name="version"' not in page.content.decode()  # shown, not an input

    for model in (Customer, Weighing, MillingBatch):
        model_admin = django_admin.site._registry[model]
        request = type("Request", (), {"user": superuser})()
        assert "version" in model_admin.get_readonly_fields(request, None) or not model_admin.has_change_permission(request)

    form = django_admin.site._registry[Customer].get_form(request, customer)(instance=customer)
    assert "version" not in form.fields
    model_admin = django_admin.site._registry[Customer]
    changed = type("Form", (), {"changed_data": ["city"]})()
    customer.city = "Gravina"
    model_admin.save_model(type("Request", (), {"user": superuser})(), customer, changed, True)
    event = AuditEvent.objects.get(event_type="customer.updated", target_id=str(customer.pk))
    assert event.actor == superuser and event.payload["fields"] == ["city"] and event.payload["version"] == 2


@pytest.mark.django_db(transaction=True)
def test_concurrent_saves_of_stale_copies_never_share_a_version():
    """Two copies of one row loaded before either save (no lock): the database increments,
    so the saves get 2 and 3, never 2 twice."""
    import threading

    from django.db import connection, transaction

    customer = CustomerFactory()
    copies = [Customer.objects.get(pk=customer.pk), Customer.objects.get(pk=customer.pk)]
    first_saved = threading.Event()
    results = {}

    def save_first():
        try:
            with transaction.atomic():
                copies[0].city = "Altamura"
                copies[0].save(update_fields=["city"])
                results["first"] = copies[0].version
                first_saved.set()
                # the second save waits on this row lock until we commit
                connection.cursor().execute("SELECT pg_sleep(0.3)")
        finally:
            connection.close()

    thread = threading.Thread(target=save_first)
    thread.start()
    assert first_saved.wait(timeout=10)
    copies[1].mobile = "3330001111"
    copies[1].save(update_fields=["mobile"])  # in memory still version 1
    thread.join(timeout=10)

    assert {results["first"], copies[1].version} == {2, 3}
    assert Customer.objects.get(pk=customer.pk).version == 3


@pytest.mark.parametrize("role", [UserProfile.ROLE_TABLET, UserProfile.ROLE_FORKLIFT, UserProfile.ROLE_VIEWER])
def test_only_the_office_edits_customers(client, role):
    _login(client, role)
    customer = CustomerFactory()
    assert _send(client, "patch", f"/api/v1/customers/{customer.id}/", {"city": "Gravina"}, if_match='"1"').status_code == 403
    assert _send(client, "post", "/api/v1/customers/", {"first_name": "A", "last_name": "B", "address": "x"}).status_code == 403
    customer.refresh_from_db()
    assert customer.version == 1


def test_anonymous_clients_cannot_write(client):
    customer = CustomerFactory()
    assert _send(client, "patch", f"/api/v1/customers/{customer.id}/", {"city": "Gravina"}).status_code == 403


def test_a_customer_validation_error_is_still_a_400(office):
    customer = CustomerFactory()
    response = _send(office, "patch", f"/api/v1/customers/{customer.id}/", {"tax_code": "XYZ"}, if_match='"1"')
    assert response.status_code == 400 and "tax_code" in response.json()


# --- weighings ------------------------------------------------------------------------------------


def test_a_stale_price_edit_is_a_412(admin):
    weighing = WeighingFactory(applied_price_per_kg=Decimal("0.1500"))
    lifecycle.edit(weighing.pk, {"applied_price_per_kg": Decimal("0.1600")}, actor=UserFactory(role=UserProfile.ROLE_ADMIN))
    response = _send(admin, "patch", f"/api/v1/weighings/{weighing.id}/", {"applied_price_per_kg": "0.2000"}, if_match='"1"')

    assert response.status_code == 412 and response.json()["current_version"] == 2
    weighing.refresh_from_db()
    assert weighing.applied_price_per_kg == Decimal("0.1600")

    ok = _send(admin, "patch", f"/api/v1/weighings/{weighing.id}/", {"applied_price_per_kg": "0.2000"}, if_match='"2"')
    assert ok.status_code == 200 and ok.json()["version"] == 3 and ok.headers["ETag"] == '"3"'


def test_assigning_a_customer_checks_the_version_after_the_state(office):
    weighing = WeighingFactory(customer=None, is_validated=False)
    customer = CustomerFactory()
    url = f"/api/v1/weighings/{weighing.id}/assign-customer/"

    stale = _send(office, "post", url, {"customer_id": customer.id}, if_match='"5"')
    assert stale.status_code == 412 and stale.json()["code"] == "version_mismatch"
    weighing.refresh_from_db()
    assert weighing.customer_id is None

    ok = _send(office, "post", url, {"customer_id": customer.id}, if_match='"1"')
    assert ok.status_code == 200 and ok.json()["version"] == 2

    lifecycle.validate(weighing.pk, actor=None)
    validated = _send(office, "post", url, {"customer_id": CustomerFactory().id}, if_match='"1"')
    assert validated.status_code == 409 and validated.json()["code"] == "weighing_validated"  # the reason first


def test_a_refused_quick_creation_leaves_no_customer_behind(office):
    weighing = WeighingFactory(customer=None, is_validated=False)
    response = _send(office, "post", f"/api/v1/weighings/{weighing.id}/assign-customer/",
                     {"create_customer": {"first_name": "Rosa", "last_name": "Neri", "quick_create": True}}, if_match='"9"')
    assert response.status_code == 412
    assert not Customer.objects.filter(last_name="Neri").exists()


def test_assigning_a_weighing_in_a_partita_is_a_409(office):
    customer = CustomerFactory()
    weighing = WeighingFactory(customer=customer, is_validated=False, source="manual")
    ticket = QueueTicketFactory(customer=customer, weighings=[weighing])
    response = _send(office, "post", f"/api/v1/weighings/{weighing.id}/assign-customer/", {"customer_id": CustomerFactory().id})
    assert response.status_code == 409
    assert response.json()["code"] == "weighing_in_partita" and response.json()["queue_ticket_id"] == ticket.id


def test_validating_checks_the_version_unless_already_validated(office):
    weighing = WeighingFactory(is_validated=False)
    url = f"/api/v1/weighings/{weighing.id}/validate/"

    stale = _send(office, "post", url, if_match='"3"')
    assert stale.status_code == 412
    weighing.refresh_from_db()
    assert not weighing.is_validated

    ok = _send(office, "post", url, if_match='"1"')
    assert ok.status_code == 200 and ok.json()["already_applied"] is False and ok.json()["is_validated"]
    version = ok.json()["version"]
    assert version >= 2

    again = _send(office, "post", url, if_match='"1"')  # a second device, or a replay with the old version
    assert again.status_code == 200 and again.json()["already_applied"] is True
    weighing.refresh_from_db()
    assert weighing.version == version  # nothing written
    assert AuditEvent.objects.filter(event_type="weighing.validated", target_id=str(weighing.id)).count() == 1


def test_a_manual_weighing_starts_at_version_one_with_its_price(office):
    customer = CustomerFactory()
    response = _send(office, "post", "/api/v1/weighings/manual/", {
        "customer_id": customer.id, "occurred_at": timezone.now().isoformat(), "gross_kg": "400",
    })
    assert response.status_code == 201, response.content
    body = response.json()
    assert body["version"] == 1 and response.headers["ETag"] == '"1"'
    assert Weighing.objects.get(pk=body["id"]).applied_price_per_kg is not None


def test_the_weighing_detail_has_its_etag(office):
    weighing = WeighingFactory()
    response = office.get(f"/api/v1/weighings/{weighing.id}/")
    assert response.headers["ETag"] == f'"{weighing.version}"' and response.json()["version"] == weighing.version


# --- litres ----------------------------------------------------------------------------------------


def test_a_stale_oil_recording_is_a_412_and_the_right_one_saves(tablet):
    batch = MillingBatchFactory(ticket=QueueTicketFactory(status=QueueTicket.STATUS_MILLING, olives_kg=Decimal("300.00")))
    queue_service.record_oil(batch.id, actor=None, oil_liters=Decimal("40.00"))  # the other tablet: version 2
    events = AuditEvent.objects.count()
    url = f"/api/v1/milling-batches/{batch.id}/"

    stale = _send(tablet, "patch", url, {"oil_liters": "52.40"}, if_match='"1"')
    assert stale.status_code == 412 and stale.json()["current_version"] == 2
    batch.refresh_from_db()
    assert batch.oil_liters == Decimal("40.00")
    assert AuditEvent.objects.count() == events

    ok = _send(tablet, "patch", url, {"oil_liters": "52.40"}, if_match='W/"2"')
    assert ok.status_code == 200 and ok.json()["version"] == 3 and ok.headers["ETag"] == '"3"'
    assert tablet.get(url).headers["ETag"] == '"3"'


def test_oil_on_a_partita_not_milled_yet_is_not_editable(tablet):
    batch = MillingBatchFactory(ticket=QueueTicketFactory(status=QueueTicket.STATUS_QUEUED))
    response = _send(tablet, "patch", f"/api/v1/milling-batches/{batch.id}/", {"oil_liters": "10.00"}, if_match='"1"')
    assert response.status_code == 409 and response.json()["code"] == "not_editable"


@pytest.mark.parametrize("role", [UserProfile.ROLE_FORKLIFT, UserProfile.ROLE_VIEWER])
def test_only_queue_operators_record_oil(client, role):
    _login(client, role)
    batch = MillingBatchFactory()
    assert _send(client, "patch", f"/api/v1/milling-batches/{batch.id}/", {"oil_liters": "10.00"}).status_code == 403


# --- the version grows on every write ----------------------------------------------------------------


def test_the_version_grows_in_every_weighing_write():
    admin = UserFactory(role=UserProfile.ROLE_ADMIN)
    customer = CustomerFactory()
    weighing = WeighingFactory(customer=None, is_validated=False, applied_price_per_kg=Decimal("0.1000"))
    assert weighing.version == 1

    lifecycle.edit(weighing.pk, {"tare_kg": Decimal("12.000")}, actor=admin)
    assert Weighing.objects.get(pk=weighing.pk).version == 2
    lifecycle.assign_customer(weighing.pk, customer, actor=admin, expected_version=2)
    assert Weighing.objects.get(pk=weighing.pk).version == 3
    lifecycle.validate(weighing.pk, actor=admin, expected_version=3)
    assert Weighing.objects.get(pk=weighing.pk).version == 4
    lifecycle.invalidate(weighing.pk, actor=admin)
    assert Weighing.objects.get(pk=weighing.pk).version == 5
    lifecycle.validate(weighing.pk, actor=admin)
    today = timezone.localdate()
    analytics.reprice(customer.id, Decimal("0.2500"), today - timedelta(days=1), today + timedelta(days=1), actor=admin)
    weighing = Weighing.objects.get(pk=weighing.pk)
    assert weighing.version == 7 and weighing.applied_price_per_kg == Decimal("0.2500")


def test_the_version_grows_when_the_oil_is_recorded_or_the_milling_moves():
    ticket = QueueTicketFactory(status=QueueTicket.STATUS_QUEUED, olives_kg=Decimal("300.00"))
    queue_service.transition(ticket.id, QueueTicket.STATUS_MILLING, actor=None)
    batch = MillingBatch.objects.get(ticket=ticket)
    assert batch.version == 1
    queue_service.record_oil(batch.id, actor=None, oil_kg=Decimal("40.00"), expected_version=1)
    assert MillingBatch.objects.get(pk=batch.pk).version == 2
    queue_service.transition(ticket.id, QueueTicket.STATUS_COMPLETED, actor=None)
    assert MillingBatch.objects.get(pk=batch.pk).version == 3


def test_leaving_a_partita_gives_the_deliveries_a_new_version():
    customer = CustomerFactory()
    weighings = [WeighingFactory(customer=customer) for _ in range(2)]
    ticket, _event = queue_service.enqueue_weighings(customer, weighings, actor=None)
    versions = {w.pk: w.version for w in Weighing.objects.filter(pk__in=[w.pk for w in weighings])}
    assert set(versions.values()) == {2}  # joining the partita was a save

    queue_service.remove(ticket.id, actor=None)

    for weighing in Weighing.objects.filter(pk__in=versions):
        assert weighing.queue_ticket_id is None
        assert weighing.version == versions[weighing.pk] + 1
