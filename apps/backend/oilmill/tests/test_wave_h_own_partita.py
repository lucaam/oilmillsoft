"""Wave H, H0-1 (docs/specs/parere-ondata-h.md §0, §1.4): the own partite (conto proprio, no customer).
Delivery and molenda, charges, credits, the portal, the receipt with its PIN, the notices and the
customer's fascicolo exist for the third-party partite only: on an own one every endpoint answers 409
``own_partita_not_supported {ticket_id}``, the hooks of the queue do nothing (no fascicolo guard, no
credit at the pickup, no T0A/T0B, no milling charges) and the reads that name the customer give null.
The third-party partite are unchanged: the rest of the suite."""

import json
from decimal import Decimal

import pytest
from django.core.cache import cache

from oilmill.models import (
    AdminPolicy,
    AuditEvent,
    CustomerNotification,
    MillingBatch,
    PartitaCredit,
    PublicLink,
    QueueTicket,
    SianOperation,
    TankMovement,
)
from oilmill.services import compliance, credits, notices, pins, pomace, pricing
from oilmill.services import queue as queue_service
from oilmill.services.partita import OwnPartitaNotSupported, is_third_party, require_third_party
from oilmill.tests.factories import (
    AdminPolicyFactory,
    CustomerFactory,
    FiscalDocumentFactory,
    MillingBatchFactory,
    NotificationTemplateFactory,
    OliveIntakeFactory,
    OwnQueueTicketFactory,
    OwnWeighingFactory,
    PartitaChargeFactory,
    QueueTicketFactory,
    StorageTankFactory,
    UserFactory,
    WeighingFactory,
)

D = Decimal
CODE = "own_partita_not_supported"


@pytest.fixture(autouse=True)
def _clean_cache():
    cache.clear()  # the throttle buckets of the public pages
    yield
    cache.clear()


@pytest.fixture
def office(client):
    client.force_login(UserFactory(role="office"))
    return client


@pytest.fixture
def admin(client):
    client.force_login(UserFactory(role="admin"))
    return client


def _json(client, method, url, body=None, **extra):
    return getattr(client, method)(url, json.dumps(body or {}), content_type="application/json", **extra)


def _refused(response, ticket):
    assert response.status_code == 409, response.content
    body = response.json()
    assert (body["code"], body["ticket_id"]) == (CODE, ticket.pk), body
    return body


def _own(status=QueueTicket.STATUS_COMPLETED, **batch):
    """An own partita of one own weighing, with its milling (oil 300.00 kg) unless still queued."""
    weighing = OwnWeighingFactory(net_kg=D("2000.000"))
    ticket = OwnQueueTicketFactory(status=status, weighings=[weighing], olives_kg=D("2000.00"))
    if status not in (QueueTicket.STATUS_QUEUED, QueueTicket.STATUS_REGISTERED, QueueTicket.STATUS_ACCEPTED):
        from django.utils import timezone

        fields = {"oil_kg": D("300.00"), "oil_liters": D("327.51"), "oil_density_kg_per_l": D("0.9160")}
        if status != QueueTicket.STATUS_MILLING:
            fields["completed_at"] = timezone.now()
        MillingBatchFactory(ticket=ticket, **{**fields, **batch})
    return ticket, weighing


def test_the_guard_and_its_error():
    third, own = QueueTicket(account="third_party"), QueueTicket(pk=7, account="own")
    assert is_third_party(third) and not is_third_party(own)
    assert require_third_party(third) is third and require_third_party(None) is None
    with pytest.raises(OwnPartitaNotSupported) as refused:
        require_third_party(own)
    assert refused.value.status_code == 409
    assert refused.value.as_dict() == {"detail": refused.value.default_detail, "code": CODE, "ticket_id": 7}


# --- delivery and molenda -----------------------------------------------------------------------


@pytest.mark.django_db
def test_an_own_partita_has_no_delivery(office):
    ticket, _weighing = _own()
    base = f"/api/v1/queue-tickets/{ticket.pk}/delivery"
    _refused(office.get(f"{base}/preview/"), ticket)
    _refused(_json(office, "post", f"{base}/", {"payment_mode": "cash"}), ticket)
    _refused(office.get(f"{base}/"), ticket)
    _refused(_json(office, "post", f"{base}/undo/"), ticket)
    # the same refusal through an idempotent replay
    key = "6f1c8c1e-4f0a-4b39-9b1f-1a2b3c4d5e6f"
    first = _json(office, "post", f"{base}/", {"payment_mode": "cash"}, HTTP_IDEMPOTENCY_KEY=key)
    again = _json(office, "post", f"{base}/", {"payment_mode": "cash"}, HTTP_IDEMPOTENCY_KEY=key)
    assert (first.status_code, again.status_code, again.json()["code"]) == (409, 409, CODE)
    assert not TankMovement.objects.filter(ticket=ticket).exists()
    # a third-party partita still answers as before
    third = QueueTicketFactory(status=QueueTicket.STATUS_COMPLETED)
    assert office.get(f"/api/v1/queue-tickets/{third.pk}/delivery/").json()["code"] == "no_delivery"


# --- charges ------------------------------------------------------------------------------------


@pytest.mark.django_db
def test_an_own_partita_has_no_charges(office, client):
    ticket, _weighing = _own()
    charge = PartitaChargeFactory(ticket=ticket)  # written behind the service's back: still refused
    base = f"/api/v1/queue-tickets/{ticket.pk}/charges"
    _refused(office.get(f"{base}/"), ticket)
    _refused(_json(office, "post", f"{base}/", {"item_id": 1, "quantity": "1"}), ticket)
    _refused(_json(office, "post", f"{base}/close/"), ticket)
    _refused(office.delete(f"{base}/{charge.pk}/"), ticket)
    client.force_login(UserFactory(role="admin"))
    _refused(_json(client, "post", f"{base}/reopen/"), ticket)
    with pytest.raises(OwnPartitaNotSupported):
        pricing.close(ticket.pk, None)
    # the revenue never counts the own partite
    from django.utils import timezone

    day = timezone.localdate()
    assert ticket.customer_id not in pricing.revenue_partita_lines(day, day)
    third = QueueTicketFactory(status=QueueTicket.STATUS_COMPLETED)
    assert office.get(f"/api/v1/queue-tickets/{third.pk}/charges/").status_code == 200


# --- credits ------------------------------------------------------------------------------------


@pytest.mark.django_db
def test_an_own_partita_owes_nothing(office):
    ticket, _weighing = _own()
    _refused(office.get(f"/api/v1/credits/pickup-check/{ticket.pk}/"), ticket)
    document = FiscalDocumentFactory()
    _refused(_json(office, "post", f"/api/v1/fiscal-documents/{document.pk}/credits/", {"ticket_id": ticket.pk,
                                                                                          "amount": "10.00"}), ticket)
    created = _json(office, "post", "/api/v1/fiscal-documents/", {
        "kind": "commercial", "number": "0001-0099", "issued_on": document.issued_on.isoformat(), "amount": "10.00",
        "credits": [{"ticket_id": ticket.pk, "amount": "10.00"}]})
    _refused(created, ticket)
    # the hooks of the queue do nothing for it
    assert credits.on_collected(ticket, actor=None) is None
    assert credits.on_pickup_undone(ticket, actor=None) is None
    assert credits.on_amount_changed(ticket, actor=None) is None
    assert credits.pickup_warnings(ticket, user=UserFactory(role="tablet")) == []
    assert not PartitaCredit.objects.filter(ticket=ticket).exists()


# --- portal and receipt -------------------------------------------------------------------------


@pytest.mark.django_db
def test_the_portal_and_the_receipt_pin_are_the_customers(client):
    ticket, weighing = _own()
    link = PublicLink.for_weighing(weighing)
    pins.issue_pin(link)
    key = pins.portal_key(PublicLink.objects.get(pk=link.pk))
    pin = _json(client, "post", f"/api/v1/public/links/{link.token}/pin/", {"pin": "123456"})
    _refused(pin, ticket)
    assert PublicLink.objects.get(pk=link.pk).unlock_failures == 0  # never an attempt counted
    portal = client.get(f"/api/v1/public/links/{link.token}/portal/", HTTP_X_PORTAL_KEY=key)
    _refused(portal, ticket)
    assert portal["Cache-Control"] == "no-store"
    _refused(client.get(f"/api/v1/public/links/{link.token}/portal/receipt/", HTTP_X_PORTAL_KEY=key), ticket)
    # an own weighing not yet in a partita is the mill's too
    loose = OwnWeighingFactory()
    loose_link = PublicLink.for_weighing(loose)
    refused = _json(client, "post", f"/api/v1/public/links/{loose_link.token}/pin/", {"pin": "123456"})
    assert (refused.status_code, refused.json()["code"], refused.json()["ticket_id"]) == (409, CODE, None)

    client.force_login(UserFactory(role="office"))
    customer_copy = _json(client, "post", f"/api/v1/weighings/{weighing.pk}/receipt/", {"copy": "customer"})
    _refused(customer_copy, ticket)
    mill_copy = _json(client, "post", f"/api/v1/weighings/{weighing.pk}/receipt/", {"copy": "mill"})
    assert mill_copy.status_code == 200 and mill_copy["Content-Type"] == "application/pdf"
    assert "X-Receipt-Pin" not in mill_copy


# --- notices ------------------------------------------------------------------------------------


@pytest.mark.django_db
def test_an_own_partita_has_no_customer_to_notify(office, client):
    ticket, _weighing = _own()
    _refused(_json(office, "post", "/api/v1/notifications/customer/", {"ticket_id": ticket.pk, "channels": ["email"]}), ticket)
    queued, _w = _own(status=QueueTicket.STATUS_QUEUED)  # whatever its state
    _refused(_json(office, "post", "/api/v1/notifications/customer/", {"ticket_id": queued.pk, "channels": ["email"]}), queued)
    _refused(office.get("/api/v1/customer-notifications/", {"ticket_id": ticket.pk}), ticket)
    assert ticket.pk not in set(notices.bulk_candidates().values_list("pk", flat=True))
    third = QueueTicketFactory(status=QueueTicket.STATUS_COMPLETED)
    assert third.pk in set(notices.bulk_candidates().values_list("pk", flat=True))
    summary = _json(office, "post", "/api/v1/notifications/oil-ready/bulk/", {"channels": ["email"]}).json()
    assert summary["tickets"] == 1  # the third-party partita only
    assert not CustomerNotification.objects.filter(ticket=ticket).exists()
    client.force_login(UserFactory(role="admin"))
    template = NotificationTemplateFactory()
    _refused(_json(client, "post", f"/api/v1/notification-templates/{template.pk}/preview/", {"ticket_id": ticket.pk}), ticket)


# --- the customer's fascicolo, the destination, the pomace, the e-invoices ------------------------


@pytest.mark.django_db
def test_the_fascicolo_guard_and_the_corrections_skip_an_own_partita(monkeypatch):
    AdminPolicyFactory(self_use_policy=AdminPolicy.SELF_USE_BLOCK)
    ticket, _weighing = _own(status=QueueTicket.STATUS_QUEUED)

    def never(*args, **kwargs):
        raise AssertionError("an own partita has no customer to evaluate")

    monkeypatch.setattr(compliance, "evaluate", never)
    assert compliance.guard_milling_start(ticket, actor=None) == []
    assert compliance._threshold_crossing(ticket, None, D("1"), D("2")) == {"crosses": False, "data": {}}


@pytest.mark.django_db
def test_the_third_party_destinations_the_pomace_choice_and_the_invoices_refuse_an_own_partita(office, client):
    ticket, _weighing = _own()
    batch = MillingBatch.objects.get(ticket=ticket)
    tank = StorageTankFactory()
    _refused(_json(office, "put", f"/api/v1/milling-batches/{batch.pk}/destination/", {"sian_mode": "t0b", "tank_id": tank.pk}),
             ticket)
    _refused(_json(office, "patch", f"/api/v1/pomace/partite/{ticket.pk}/", {"customer_keeps_pomace": True}), ticket)
    AdminPolicyFactory(pomace_ownership_default="customer")
    QueueTicket.objects.filter(pk=ticket.pk).update(customer_keeps_pomace=True)
    ticket.refresh_from_db()
    assert pomace.customer_keeps(ticket) is False and pomace.owner_of(ticket) is None  # the mill's, always
    assert office.get(f"/api/v1/pomace/partite/{ticket.pk}/").json()["customer"] is None
    _refused(_json(office, "post", "/api/v1/einvoices/", {"source": "partita", "ticket_ids": [ticket.pk]}), ticket)
    _refused(_json(office, "post", "/api/v1/einvoices/", {"source": "self_invoice", "ticket_ids": [ticket.pk]}), ticket)


# --- the own partita through the queue ----------------------------------------------------------


@pytest.mark.django_db
def test_an_own_partita_moves_through_the_queue_without_the_third_party_hooks(office):
    weighing = OwnWeighingFactory(net_kg=D("2000.000"))
    ticket = OwnQueueTicketFactory(status=QueueTicket.STATUS_QUEUED, weighings=[weighing], olives_kg=D("2000.00"))
    url = f"/api/v1/queue-tickets/{ticket.pk}/set-status/"
    # WH-P: the oil of an own milling goes into a tank of the mill (``destination`` own)
    storage = StorageTankFactory(capacity_liters=D("5000.00"))
    refused = _json(office, "post", url, {"status": "milling"})
    assert refused.status_code == 200
    refused = _json(office, "post", url, {"status": "completed", "oil_kg": "300.00"})
    assert (refused.status_code, refused.json()["code"]) == (400, "tank_required")
    for body in ({"status": "completed", "oil_kg": "300.00", "destination": "own", "tank_id": storage.pk}, {"status": "collected"}):
        response = _json(office, "post", url, body)
        assert response.status_code == 200, (body, response.content)
        assert "open_balance" not in {warning.get("code") for warning in response.json().get("warnings", [])}
    ticket.refresh_from_db()
    batch = MillingBatch.objects.get(ticket=ticket)
    assert (ticket.status, ticket.account, batch.oil_kg, batch.sian_mode) == ("collected", "own", D("300.00"), "own")
    # no T0A/T0B (its B3), no movement of a customer (the mill's load), no credit
    assert set(SianOperation.objects.filter(ticket=ticket).values_list("code__code", flat=True)) == {"B3"}
    assert list(TankMovement.objects.filter(ticket=ticket).values_list("kind", "owner_id")) == [("own_milling_load", None)]
    assert not PartitaCredit.objects.filter(ticket=ticket).exists()
    events = AuditEvent.objects.filter(event_type="queue.status_changed", payload__ticket_id=ticket.pk)
    assert events.count() == 3 and all(event.payload["customer_number"] is None for event in events)
    # back to completed (the pickup undone: no credit to cancel)
    assert _json(office, "post", url, {"status": "completed"}).status_code == 200
    assert QueueTicket.objects.get(pk=ticket.pk).status == "completed"
    assert office.get("/api/v1/operations/insights/").status_code == 200
    assert office.get("/api/v1/public-queue/").status_code == 200


@pytest.mark.django_db
def test_the_advance_and_the_removal_of_an_own_partita(office):
    ticket, weighing = _own(status=QueueTicket.STATUS_QUEUED)
    # the olives of the mill (WH-P): the undo of the removal brings back only a weighing with its live intake
    OliveIntakeFactory(weighing=weighing)
    response = _json(office, "post", "/api/v1/queue-tickets/advance-queue/")
    assert response.status_code == 200, response.content
    assert ticket.pk in response.json()["started_ids"] and response.json()["started_customers"] == [None]
    _json(office, "post", f"/api/v1/queue-tickets/{ticket.pk}/set-status/", {"status": "queued"})
    event = queue_service.remove(ticket.pk, actor=UserFactory(role="office"))
    assert (event.payload["customer_number"], event.payload["account"]) == (None, "own")
    assert not QueueTicket.objects.filter(pk=ticket.pk).exists()
    assert queue_service.undo(event.pk, actor=UserFactory(role="office")) == "Ticket rimosso ripristinato."
    ticket = QueueTicket.objects.get(pk=ticket.pk)
    assert (ticket.account, ticket.customer_id, list(ticket.weighings.values_list("pk", flat=True))) == (
        "own", None, [weighing.pk])
    # a third-party removal keeps its payload of before (no account) and restores the customer
    customer = CustomerFactory()
    third = QueueTicketFactory(customer=customer, weighings=[WeighingFactory(customer=customer)])
    event = queue_service.remove(third.pk, actor=UserFactory(role="office"))
    assert "account" not in event.payload
    queue_service.undo(event.pk, actor=UserFactory(role="office"))
    assert QueueTicket.objects.get(pk=third.pk).customer_id == third.customer_id
