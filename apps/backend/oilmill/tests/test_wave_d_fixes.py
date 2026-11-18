"""Wave D integration fixes (Phase 2): the charges of a partita (F3) are never dropped with
the partita nor left stale, ``has_charges`` on the queue."""

import json
from decimal import Decimal

import pytest
from django.db import connection
from django.test.utils import CaptureQueriesContext
from django.utils import timezone

from oilmill.models import AuditEvent, PartitaCharge, PriceListItem, QueueTicket, UserProfile, Weighing
from oilmill.services import pricing
from oilmill.services.partita import PartitaError, attach_weighings, create_partita
from oilmill.tests.factories import (
    CustomerFactory,
    CustomerNotificationFactory,
    PriceListFactory,
    PriceListItemFactory,
    QueueTicketFactory,
    UserFactory,
    WeighingFactory,
)

pytestmark = pytest.mark.django_db


def _as(client, role=UserProfile.ROLE_ADMIN):
    user = UserFactory(role=role)
    client.force_login(user)
    return user


def _post(client, url, payload=None):
    return client.post(url, json.dumps(payload or {}), content_type="application/json")


def _patch(client, url, payload):
    return client.patch(url, json.dumps(payload), content_type="application/json")


@pytest.fixture
def tin():
    """A list in force with milling at 12 €/q.le and a 5 L tin at 4 €."""
    price_list = PriceListFactory(valid_from=timezone.localdate().replace(day=1))
    PriceListItemFactory(price_list=price_list, code="MOL", unit=PriceListItem.UNIT_QUINTAL,
                         price_member=Decimal("12"), price_non_member=Decimal("12"))
    return PriceListItemFactory(price_list=price_list, kind=PriceListItem.KIND_CONTAINER, code="LAT5",
                                unit=PriceListItem.UNIT_PIECE, price_member=Decimal("4"), price_non_member=Decimal("4"))


def _weighing(customer, kg="150.000", **fields):
    return WeighingFactory(customer=customer, net_kg=Decimal(kg), applied_price_per_kg=Decimal("0.1200"),
                           occurred_at=timezone.now(), **fields)


def _milled_back_in_the_queue(tin, *weighings, line=True):
    """A partita that went to milling (a tin added there) and back to the queue without oil."""
    ticket = create_partita(weighings[0].customer, list(weighings), status=QueueTicket.STATUS_MILLING)
    if line:
        pricing.add_line(ticket.id, tin.id, "1", actor=None)
    QueueTicket.objects.filter(pk=ticket.pk).update(status=QueueTicket.STATUS_QUEUED)
    return ticket


def _closed_in_the_queue(tin, *weighings):
    """A queued partita with closed charges: a state the queue no longer allows (milling ->
    queued is refused while they are closed), still guarded everywhere."""
    ticket = create_partita(weighings[0].customer, list(weighings), status=QueueTicket.STATUS_COMPLETED)
    pricing.close(ticket.id, None)
    QueueTicket.objects.filter(pk=ticket.pk).update(status=QueueTicket.STATUS_QUEUED)
    return ticket


# --- item 2: a partita left empty keeps its charges --------------------------------------------


@pytest.mark.parametrize("operation", ["invalidate", "delete"])
def test_the_last_weighing_of_a_partita_with_lines_does_not_leave_it(client, tin, operation):
    _as(client)
    weighing = _weighing(CustomerFactory())
    ticket = _milled_back_in_the_queue(tin, weighing)

    if operation == "invalidate":
        response = _post(client, f"/api/v1/weighings/{weighing.id}/invalidate/")
    else:
        response = client.delete(f"/api/v1/weighings/{weighing.id}/")

    assert response.status_code == 409
    assert (response.json()["code"], response.json()["queue_ticket_id"]) == ("partita_has_charges", ticket.id)
    assert QueueTicket.objects.filter(pk=ticket.pk).exists()
    assert PartitaCharge.objects.filter(ticket=ticket).count() == 1
    weighing.refresh_from_db()
    assert (weighing.queue_ticket_id, weighing.is_validated) == (ticket.id, True)  # nothing half done
    assert not AuditEvent.objects.filter(event_type__in=["queue.removed", "weighing.invalidated", "weighing.deleted"]).exists()


def test_once_the_lines_are_deleted_the_last_weighing_leaves_and_the_partita_goes(client, tin):
    _as(client)
    weighing = _weighing(CustomerFactory())
    ticket = _milled_back_in_the_queue(tin, weighing)
    line = PartitaCharge.objects.get(ticket=ticket)
    assert client.delete(f"/api/v1/queue-tickets/{ticket.id}/charges/{line.id}/").status_code == 200

    assert _post(client, f"/api/v1/weighings/{weighing.id}/invalidate/").status_code == 200
    assert not QueueTicket.objects.filter(pk=ticket.pk).exists()


def test_a_weighing_that_is_not_the_last_leaves_and_the_lines_stay(client, tin):
    _as(client)
    customer = CustomerFactory()
    first, second = _weighing(customer), _weighing(customer, "50.000")
    ticket = _milled_back_in_the_queue(tin, first, second)

    assert client.delete(f"/api/v1/weighings/{second.id}/").status_code == 204
    ticket.refresh_from_db()
    assert ticket.olives_kg == Decimal("150.00")
    assert PartitaCharge.objects.filter(ticket=ticket).count() == 1


def test_the_last_weighing_of_a_partita_with_notices_does_not_leave_it(client, tin):
    _as(client)
    weighing = _weighing(CustomerFactory())
    ticket = _milled_back_in_the_queue(tin, weighing, line=False)
    CustomerNotificationFactory(ticket=ticket)

    response = client.delete(f"/api/v1/weighings/{weighing.id}/")
    assert (response.status_code, response.json()["code"]) == (409, "partita_has_notices")
    assert ticket.notifications.count() == 1
    assert Weighing.objects.filter(pk=weighing.pk).exists()


def test_closed_charges_refuse_the_last_weighing_too(client, tin):
    _as(client)
    weighing = _weighing(CustomerFactory())
    ticket = _closed_in_the_queue(tin, weighing)

    response = client.delete(f"/api/v1/weighings/{weighing.id}/")
    assert (response.status_code, response.json()["code"]) == (409, "charges_closed")
    assert PartitaCharge.objects.filter(ticket=ticket, is_automatic=True).exists()


# --- item 3 and review A: closed charges never go stale ------------------------------------------


def test_a_milling_with_closed_charges_does_not_go_back_to_the_queue(client, tin):
    _as(client, UserProfile.ROLE_TABLET)
    weighing = _weighing(CustomerFactory())
    ticket = create_partita(weighing.customer, [weighing], status=QueueTicket.STATUS_QUEUED)
    started = _post(client, f"/api/v1/queue-tickets/{ticket.id}/set-status/", {"status": "milling"})
    assert started.status_code == 200
    pricing.close(ticket.id, None)

    back = _post(client, f"/api/v1/queue-tickets/{ticket.id}/set-status/", {"status": "queued"})
    assert (back.status_code, back.json()["code"]) == (409, "charges_closed")
    undo = _post(client, "/api/v1/queue-tickets/undo/", {"event_id": started.json()["event_id"]})
    assert (undo.status_code, undo.json()["code"]) == (409, "charges_closed")
    ticket.refresh_from_db()
    assert ticket.status == QueueTicket.STATUS_MILLING

    pricing.reopen(ticket.id, None)  # an administrator reopens: then it goes back
    assert _post(client, f"/api/v1/queue-tickets/{ticket.id}/set-status/", {"status": "queued"}).status_code == 200


def test_no_weighing_joins_a_partita_with_closed_charges(tin):
    customer = CustomerFactory()
    ticket = _closed_in_the_queue(tin, _weighing(customer))
    with pytest.raises(PartitaError) as error:
        attach_weighings(ticket, [_weighing(customer, "40.000")])
    assert (error.value.status, error.value.code, error.value.queue_ticket_id) == (409, "charges_closed", ticket.id)
    assert ticket.weighings.count() == 1


@pytest.mark.parametrize("payload", [{"net_kg": "140.000"}, {"tare_kg": "5.000"}])
def test_no_weight_edit_on_a_partita_with_closed_charges(client, tin, payload):
    _as(client)
    weighing = _weighing(CustomerFactory(), gross_kg=Decimal("161.000"), tare_kg=Decimal("11.000"))
    ticket = _closed_in_the_queue(tin, weighing)

    response = _patch(client, f"/api/v1/weighings/{weighing.id}/", payload)
    assert (response.status_code, response.json()["code"], response.json()["queue_ticket_id"]) == (409, "charges_closed", ticket.id)
    weighing.refresh_from_db()
    assert (weighing.net_kg, weighing.tare_kg) == (Decimal("150.000"), Decimal("11.000"))


def test_the_price_of_a_weighing_changes_with_open_charges_never_with_closed_ones(client, tin):
    """Review A: 150 kg at 0.12 €/kg with a 20 € minimum closes at 18.00 + 2.00; a price edit
    would change the revenue but not the closed charges."""
    _as(client)
    mill = tin.price_list.items.get(code="MOL")
    mill.minimum_amount = Decimal("20.00")
    mill.save()
    weighing = _weighing(CustomerFactory())
    ticket = create_partita(weighing.customer, [weighing], status=QueueTicket.STATUS_COMPLETED)

    assert _patch(client, f"/api/v1/weighings/{weighing.id}/", {"applied_price_per_kg": "0.1300"}).status_code == 200
    assert pricing.summary(QueueTicket.objects.get(pk=ticket.pk))["total"] == "20.00"  # 19.50 + 0.50, computed
    closed = pricing.close(ticket.id, None)

    response = _patch(client, f"/api/v1/weighings/{weighing.id}/", {"applied_price_per_kg": "0.1500"})
    assert (response.status_code, response.json()["code"]) == (409, "charges_closed")
    weighing.refresh_from_db()
    assert weighing.applied_price_per_kg == Decimal("0.1300")
    assert pricing.summary(QueueTicket.objects.get(pk=ticket.pk))["total"] == closed["total"] == "20.00"
    # a field the charges do not use still changes
    assert _patch(client, f"/api/v1/weighings/{weighing.id}/", {"movement_type": 2}).status_code == 200


def test_no_customer_change_on_a_weighing_of_a_partita_with_closed_charges(client, tin):
    _as(client, UserProfile.ROLE_OFFICE)
    customer = CustomerFactory()
    weighing = _weighing(customer, is_validated=False, source="manual")
    ticket = _closed_in_the_queue(tin, weighing)

    response = _post(client, f"/api/v1/weighings/{weighing.id}/assign-customer/", {"customer_id": CustomerFactory().id})
    assert (response.status_code, response.json()["code"], response.json()["queue_ticket_id"]) == (409, "charges_closed", ticket.id)
    # the PATCH refuses any customer change of a weighing in a partita already (400, a field error)
    patched = _patch(client, f"/api/v1/weighings/{weighing.id}/", {"customer_id": CustomerFactory().id})
    assert patched.status_code == 400 and "customer_id" in patched.json()
    weighing.refresh_from_db()
    assert weighing.customer_id == customer.id


def test_no_kilos_edit_on_a_manual_partita_with_closed_charges(client):
    _as(client)
    ticket = QueueTicketFactory(status=QueueTicket.STATUS_QUEUED, olives_kg=Decimal("100.00"), charges_closed_at=timezone.now())
    response = _patch(client, f"/api/v1/queue-tickets/{ticket.id}/", {"olives_kg": "120.00"})
    assert (response.status_code, response.json()["code"]) == (409, "charges_closed")
    ticket.refresh_from_db()
    assert ticket.olives_kg == Decimal("100.00")


# --- item 4: has_charges on the queue, without a query per ticket ---------------------------------


def _queue_list(client):
    with CaptureQueriesContext(connection) as queries:
        response = client.get("/api/v1/queue-tickets/?scope=active")
    assert response.status_code == 200
    return len(queries), {row["id"]: row["has_charges"] for row in response.json()}


def test_has_charges_tells_lines_or_closed_charges_without_a_query_per_ticket(client, tin):
    _as(client, UserProfile.ROLE_TABLET)  # a boolean, no amount: every queue operator reads it
    customer, other = CustomerFactory(), CustomerFactory()
    plain = create_partita(customer, [_weighing(customer)], status=QueueTicket.STATUS_COMPLETED)
    lined = create_partita(other, [_weighing(other)], status=QueueTicket.STATUS_COMPLETED)
    pricing.add_line(lined.id, tin.id, "1", actor=None)
    before, flags = _queue_list(client)
    assert flags == {plain.id: False, lined.id: True}

    for _ in range(6):  # more partite, with lines, closed, and plain
        customer = CustomerFactory()
        ticket = create_partita(customer, [_weighing(customer)], status=QueueTicket.STATUS_COMPLETED)
        pricing.add_line(ticket.id, tin.id, "1", actor=None)
        pricing.close(ticket.id, None)
        customer = CustomerFactory()
        create_partita(customer, [_weighing(customer)], status=QueueTicket.STATUS_QUEUED)
    closed_without_lines = QueueTicketFactory(status=QueueTicket.STATUS_COMPLETED, charges_closed_at=timezone.now())
    after, flags = _queue_list(client)

    assert after == before
    assert len(flags) == 15
    assert flags[closed_without_lines.id] is True
    closed = set(QueueTicket.objects.filter(charges_closed_at__isnull=False).values_list("id", flat=True))
    lined_ids = set(PartitaCharge.objects.values_list("ticket_id", flat=True))
    assert {ticket_id for ticket_id, value in flags.items() if value} == closed | lined_ids


def test_has_charges_on_a_single_ticket(client, tin):
    _as(client, UserProfile.ROLE_OFFICE)
    customer = CustomerFactory()
    ticket = create_partita(customer, [_weighing(customer)], status=QueueTicket.STATUS_COMPLETED)
    assert client.get(f"/api/v1/queue-tickets/{ticket.id}/").json()["has_charges"] is False
    pricing.add_line(ticket.id, tin.id, "1", actor=None)
    assert client.get(f"/api/v1/queue-tickets/{ticket.id}/").json()["has_charges"] is True
    # outside the viewset's queryset (an update answers with the locked row) it is still right
    assert _patch(client, f"/api/v1/queue-tickets/{ticket.id}/", {"milling_due_date": None}).json()["has_charges"] is True
