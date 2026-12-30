"""Credits of the partite (WP-PAG+ADM-5, docs/specs/amministrazione-sian-pacchetti.md §5.3, §5.6:
ADM5-P01 with payments AC-20…AC-30 and AC-45; the pickup undone without a delivery)."""

import threading
from datetime import date, timedelta

import pytest
from django.db import connection
from django.test.utils import CaptureQueriesContext
from django.utils import timezone

from oilmill.models import (
    AdminPolicy,
    AuditEvent,
    OilSettlement,
    PartitaCredit,
    Payment,
    PaymentAllocation,
    QueueTicket,
)
from oilmill.services import credits, pricing
from oilmill.services import queue as queue_service
from oilmill.services.credits import CreditError
from oilmill.tests.credit_helpers import (
    D,
    R,
    allocation,
    collected_partita,
    commercial,
    completed_partita,
    login,
    patch,
    pay,
    post,
    residual,
)
from oilmill.tests.factories import (
    AdminPolicyFactory,
    CustomerFactory,
    FiscalDocumentCreditFactory,
    FiscalDocumentFactory,
    OilSettlementFactory,
    PartitaCreditFactory,
    PaymentAllocationFactory,
    PaymentFactory,
    UserFactory,
)

pytestmark = pytest.mark.django_db
Q = QueueTicket


@pytest.fixture
def office(client):
    return login(client, R.ROLE_OFFICE)


@pytest.fixture
def admin(client):
    return login(client, R.ROLE_ADMIN)


def _status(client, ticket, status):
    return post(client, f"/api/v1/queue-tickets/{ticket.id}/set-status/", {"status": status})


def _delivered(ticket, amount, actor=None):
    settlement = OilSettlementFactory(ticket=ticket, amount_total=D(amount), amount_due_cash=D(amount))
    return credits.on_delivered(settlement, actor=actor)


# --- AC-20…AC-22: birth of the credit ------------------------------------------------------------


def test_ac20_a_delivery_opens_the_credit_of_its_cash_amount(office):
    ticket = completed_partita()
    ticket.status = Q.STATUS_COLLECTED
    ticket.save(update_fields=["status"])
    credit = _delivered(ticket, "27.00", actor=office.user)
    assert (str(credit.amount_due), credit.status, credit.is_provisional) == ("27.00", "open", False)
    event = AuditEvent.objects.get(event_type="credit.opened")
    assert event.actor == office.user and event.payload["amount_due"] == "27.00"


def test_ac20_a_delivery_with_nothing_due_opens_no_credit():
    ticket = completed_partita()
    assert _delivered(ticket, "0.00") is None
    assert not PartitaCredit.objects.exists()


def test_ac21_the_pickup_credit_is_the_charges_total_with_the_rounding_per_line():
    ticket, credit = collected_partita()
    assert pricing.summary(ticket)["total"] == "228.52"
    assert (str(credit.amount_due), credit.is_provisional, credit.status) == ("228.52", True, "open")


def test_ac22_the_tablet_pickup_makes_a_provisional_credit_the_delivery_updates(client):
    tablet = login(client, R.ROLE_TABLET)
    ticket = completed_partita()
    response = _status(tablet, ticket, "collected")
    assert response.status_code == 200
    assert response.json()["warnings"] == [{"code": "open_balance", "severity": "warning"}]  # no amount for the tablet
    credit = PartitaCredit.objects.get(ticket=ticket)
    assert (str(credit.amount_due), credit.is_provisional) == ("228.52", True)

    credit = _delivered(ticket, "200.00", actor=tablet.user)
    assert (str(credit.amount_due), credit.is_provisional) == ("200.00", False)
    event = AuditEvent.objects.get(event_type="credit.amount_changed")
    assert (event.payload["before"], event.payload["after"], event.payload["cause"]) == ("228.52", "200.00", "delivered")


def test_the_charges_closed_or_reopened_update_a_provisional_credit(admin):
    ticket, credit = collected_partita()
    ticket.weighings.update(applied_price_per_kg=D("0.2000"))  # e.g. a price corrected before closing
    pricing.close(ticket, admin.user)
    credit.refresh_from_db()
    assert str(credit.amount_due) == "304.69"  # 200.00 + 104.69
    pricing.reopen(ticket, admin.user)
    credit.refresh_from_db()
    assert str(credit.amount_due) == "304.69" and credit.is_provisional


# --- the pickup undone without a delivery (foundation item) --------------------------------------


def test_a_pickup_undone_cancels_the_provisional_credit_and_a_new_pickup_reopens_it(office):
    ticket, credit = collected_partita()
    response = _status(office, ticket, "completed")
    assert response.status_code == 200
    credit.refresh_from_db()
    assert credit.status == "cancelled"
    event = AuditEvent.objects.get(event_type="credit.cancelled")
    assert (event.payload["cause"], event.actor) == ("pickup_undone", office.user)
    assert credits.summaries([ticket.customer_id]) == {}

    assert _status(office, ticket, "collected").status_code == 200
    credit.refresh_from_db()
    assert (credit.status, str(credit.amount_due)) == ("open", "228.52")
    assert PartitaCredit.objects.filter(ticket=ticket).count() == 1


def test_a_pickup_with_payments_is_not_undone(office):
    ticket, credit = collected_partita()
    assert pay(office, ticket.customer, "100.00").status_code == 201
    refused = _status(office, ticket, "completed")
    assert refused.status_code == 409
    assert (refused.json()["code"], refused.json()["allocated"]) == ("credit_has_payments", "100.00")
    ticket.refresh_from_db()
    credit.refresh_from_db()
    assert (ticket.status, credit.status) == ("collected", "open")


def test_the_queue_undo_of_a_pickup_cancels_the_credit_too(office):
    ticket = completed_partita()
    moved = _status(office, ticket, "collected")
    undone = post(office, "/api/v1/queue-tickets/undo/", {"event_id": moved.json()["event_id"]})
    assert undone.status_code == 200
    assert PartitaCredit.objects.get(ticket=ticket).status == "cancelled"


def test_a_delivered_partita_is_left_to_the_delivery_undo():
    ticket, credit = collected_partita()
    OilSettlementFactory(ticket=ticket, amount_due_cash=D("228.52"))
    assert credits.on_pickup_undone(ticket, actor=None) is None
    credit.refresh_from_db()
    assert credit.status == "open"


def test_the_pickup_undone_is_the_queue_s_explicit_call_not_a_save_signal(office):
    """Only queue.transition cancels the provisional credit (set-status, the undo): a save of the
    ticket elsewhere (a reset, a data fix) leaves the credit alone."""
    ticket, credit = collected_partita()
    Q.objects.filter(pk=ticket.pk).update(status=Q.STATUS_COLLECTED)
    ticket.status = Q.STATUS_COMPLETED
    ticket.save(update_fields=["status"])
    credit.refresh_from_db()
    assert credit.status == "open" and not AuditEvent.objects.filter(event_type="credit.cancelled").exists()
    Q.objects.filter(pk=ticket.pk).update(status=Q.STATUS_COLLECTED)
    queue_service.transition(ticket.id, Q.STATUS_COMPLETED, actor=office.user)
    credit.refresh_from_db()
    assert credit.status == "cancelled"
    assert AuditEvent.objects.get(event_type="credit.cancelled").actor == office.user


# --- AC-23…AC-26: payments and allocations ---------------------------------------------------------


def test_ac23_partial_payments_until_settled(office):
    ticket, credit = collected_partita()
    assert pay(office, ticket.customer, "100.00").status_code == 201
    assert residual(credit) == "128.52"
    assert pay(office, ticket.customer, "128.52", method="pos").status_code == 201
    credit.refresh_from_db()
    assert credit.status == "settled" and credit.settled_at is not None and residual(credit) == "0.00"
    recorded = AuditEvent.objects.filter(event_type="payment.recorded")
    allocated = AuditEvent.objects.filter(event_type="payment.allocated")
    assert recorded.count() == allocated.count() == 2
    assert {event.actor for event in [*recorded, *allocated]} == {office.user}
    assert [event.payload["amount"] for event in allocated.order_by("id")] == ["100.00", "128.52"]


def test_ac24_an_allocation_beyond_the_residual_is_refused(office):
    ticket, credit = collected_partita()
    response = pay(office, ticket.customer, "300.00", allocations=allocation(credit, "228.53"), method="pos")
    assert response.status_code == 400
    assert (response.json()["code"], response.json()["residual"]) == ("allocation_exceeds_residual", "228.52")


def test_an_allocation_to_a_credit_no_longer_open_is_a_409(office):
    ticket, credit = collected_partita()
    PartitaCredit.objects.filter(pk=credit.pk).update(status=PartitaCredit.STATUS_CANCELLED)
    response = pay(office, ticket.customer, "10.00", allocations=allocation(credit, "10.00"), method="pos")
    assert (response.status_code, response.json()["code"], response.json()["credit_id"]) == (409, "credit_not_open", credit.id)
    assert not Payment.objects.filter(customer=ticket.customer).exists()


def test_ac24_what_exceeds_the_credits_stays_as_an_advance(office):
    ticket, credit = collected_partita()
    body = pay(office, ticket.customer, "300.00", method="pos").json()
    assert (body["allocated"], body["unallocated"]) == ("228.52", "71.48")
    account = office.get(f"/api/v1/customers/{ticket.customer_id}/account/").json()
    assert account["totals"]["advances"] == "71.48" and account["totals"]["residual"] == "0.00"


def test_ac24_an_advance_before_the_delivery_is_allocated_automatically(office):
    customer = CustomerFactory()
    advance = pay(office, customer, "50.00", method="pos").json()
    assert advance["unallocated"] == "50.00"
    _ticket, credit = collected_partita(customer)
    assert residual(credit) == "228.52"
    response = post(office, f"/api/v1/payments/{advance['id']}/allocations/", {"auto": True})
    assert response.status_code == 201
    assert response.json()["unallocated"] == "0.00"
    assert residual(credit) == "178.52"
    again = post(office, f"/api/v1/payments/{advance['id']}/allocations/", {"auto": True})
    assert (again.status_code, again.json()["code"]) == (409, "payment_fully_allocated")


def test_an_advance_is_allocated_to_the_credit_its_delivery_opens(office):
    customer = CustomerFactory()
    advance = pay(office, customer, "50.00", method="pos").json()
    later = pay(office, customer, "300.00", method="pos").json()
    ticket = completed_partita(customer)
    delivered = post(office, f"/api/v1/queue-tickets/{ticket.id}/delivery/", {"payment_mode": "cash"})
    assert delivered.status_code == 201, delivered.content
    credit = PartitaCredit.objects.get(ticket=ticket)
    assert (residual(credit), credit.status) == ("0.00", PartitaCredit.STATUS_SETTLED)
    # the oldest advance first, the second one for what is left of the 228.52
    shares = dict(PaymentAllocation.objects.filter(credit=credit).values_list("payment_id", "amount"))
    assert shares == {advance["id"]: D("50.00"), later["id"]: D("178.52")}
    events = AuditEvent.objects.filter(event_type="payment.allocated", payload__cause="advance").order_by("id")
    assert [(event.actor, event.payload["payment_id"], event.payload["amount"]) for event in events] == [
        (office.user, advance["id"], "50.00"), (office.user, later["id"], "178.52")]
    assert office.get(f"/api/v1/payments/{later['id']}/").json()["unallocated"] == "121.48"


def test_an_advance_is_not_allocated_to_the_provisional_credit_of_a_pickup(office):
    customer = CustomerFactory()
    advance = pay(office, customer, "50.00", method="pos").json()
    _ticket, credit = collected_partita(customer)
    assert residual(credit) == "228.52"
    assert office.get(f"/api/v1/payments/{advance['id']}/").json()["unallocated"] == "50.00"


def test_a_manual_allocation_and_its_undo(office):
    customer = CustomerFactory()
    advance = pay(office, customer, "50.00", method="pos").json()
    _ticket, credit = collected_partita(customer)
    created = post(office, f"/api/v1/payments/{advance['id']}/allocations/", {"credit_id": credit.id, "amount": "20.00"})
    assert created.status_code == 201
    (allocation_id,) = created.json()["allocation_ids"]
    assert residual(credit) == "208.52"
    undone = office.delete(f"/api/v1/payments/{advance['id']}/allocations/{allocation_id}/")
    assert undone.status_code == 200 and undone.json()["unallocated"] == "50.00"
    assert residual(credit) == "228.52"
    assert AuditEvent.objects.filter(event_type="payment.unallocated", payload__cause="manual").count() == 1


@pytest.mark.django_db(transaction=True)
def test_ac25_two_concurrent_allocations_only_one_wins():
    customer = CustomerFactory()
    credit = PartitaCreditFactory(ticket__customer=customer, amount_due=D("228.52"))
    payments = [PaymentFactory(customer=customer, amount=D("200.00"), method="pos") for _ in range(2)]
    actor = UserFactory(role=R.ROLE_OFFICE)
    barrier = threading.Barrier(2)
    outcomes = []

    def run(payment):
        try:
            barrier.wait(timeout=5)
            credits.allocate(payment.id, {"credit_id": credit.id, "amount": "200.00"}, actor=actor)
            outcomes.append("ok")
        except CreditError as exc:
            outcomes.append(exc.code)
        finally:
            connection.close()

    threads = [threading.Thread(target=run, args=(payment,)) for payment in payments]
    for thread in threads:
        thread.start()
    for thread in threads:
        thread.join(timeout=20)
    assert sorted(outcomes) == ["allocation_exceeds_residual", "ok"]
    assert PaymentAllocation.objects.filter(credit=credit).count() == 1
    assert residual(credit) == "28.52"


def test_ac26_a_void_releases_the_allocations(client):
    office = login(client, R.ROLE_OFFICE)
    ticket, credit = collected_partita()
    payment = pay(office, ticket.customer, "228.52", method="pos").json()
    credit.refresh_from_db()
    assert credit.status == "settled"

    refused = post(office, f"/api/v1/payments/{payment['id']}/void/", {"void_kind": "entry_error", "reason": "Importo sbagliato"})
    assert refused.status_code == 403
    admin = login(client, R.ROLE_ADMIN)
    assert post(admin, f"/api/v1/payments/{payment['id']}/void/", {"void_kind": "entry_error", "reason": ""}).json()["code"] == "reason_required"
    voided = post(admin, f"/api/v1/payments/{payment['id']}/void/", {"void_kind": "entry_error", "reason": "Importo sbagliato"})
    assert voided.status_code == 200 and voided.json()["voided_at"] is not None
    credit.refresh_from_db()
    assert (credit.status, residual(credit)) == ("open", "228.52")
    event = AuditEvent.objects.get(event_type="payment.voided")
    assert event.actor == admin.user and event.payload["credit_ids"] == [credit.id]
    again = post(admin, f"/api/v1/payments/{payment['id']}/void/", {"void_kind": "entry_error", "reason": "Importo sbagliato"})
    assert (again.status_code, again.json()["code"]) == (409, "payment_voided")
    assert admin.delete(f"/api/v1/payments/{payment['id']}/").status_code == 405


# --- AC-27: due dates --------------------------------------------------------------------------------


def test_ac27_b2b_due_date_from_the_invoice(office):
    customer = CustomerFactory(vat_number="01234567890")
    _ticket, credit = collected_partita(customer)
    invoice = FiscalDocumentFactory(kind="invoice", number="FT 7", issued_on=date(2026, 11, 12), amount=D("228.52"),
                                    customer=customer)
    linked = post(office, f"/api/v1/fiscal-documents/{invoice.id}/credits/", {"credit_id": credit.id, "amount": "228.52"})
    assert linked.status_code == 201
    credit.refresh_from_db()
    assert (credit.due_date, credit.terms_days, credit.terms_basis) == (date(2026, 12, 12), 30, "b2b")
    assert not PartitaCredit.objects.overdue(date(2026, 12, 12)).filter(pk=credit.pk).exists()
    assert PartitaCredit.objects.overdue(date(2026, 12, 13)).filter(pk=credit.pk).exists()


def test_the_link_of_a_voided_document_is_never_removed(office):
    from oilmill.models import FiscalDocument, FiscalDocumentCredit

    customer = CustomerFactory(vat_number="01234567890")
    _ticket, credit = collected_partita(customer)
    invoice = FiscalDocumentFactory(kind="invoice", number="FT 8", issued_on=date(2026, 11, 12), amount=D("228.52"),
                                    customer=customer)
    link_id = post(office, f"/api/v1/fiscal-documents/{invoice.id}/credits/", {"credit_id": credit.id, "amount": "228.52"}).json()["link_id"]
    FiscalDocument.objects.filter(pk=invoice.pk).update(voided_at=timezone.now(), void_reason="Fattura emessa per errore")
    refused = office.delete(f"/api/v1/fiscal-documents/{invoice.id}/credits/{link_id}/")
    assert (refused.status_code, refused.json().get("code")) == (409, "document_voided")
    assert FiscalDocumentCredit.objects.filter(pk=link_id).exists()
    assert not AuditEvent.objects.filter(event_type="fiscal_document.unlinked").exists()


def test_ac27_a_private_customer_pays_at_the_pickup():
    _ticket, credit = collected_partita(CustomerFactory())
    assert (credit.due_date, credit.terms_days, credit.terms_basis) == (timezone.localdate(), 0, "private")


def test_ac27_a_member_pays_at_the_end_of_the_campaign():
    ticket, credit = collected_partita(CustomerFactory(is_member=True))
    assert (credit.due_date, credit.terms_basis) == (ticket.campaign.end_date, "member")
    assert credit.due_date.month == 6 and credit.due_date.day == 30


def test_ac27_b2b_beyond_60_days_needs_the_written_agreement(office):
    customer = CustomerFactory(vat_number="01234567890")
    url = f"/api/v1/customers/{customer.id}/payment-terms/"
    refused = patch(office, url, {"payment_terms_days": 90})
    assert (refused.status_code, refused.json()["code"]) == (400, "terms_agreement_required")
    customer.refresh_from_db()
    assert customer.payment_terms_days is None
    agreed = patch(office, url, {"payment_terms_days": 90, "payment_terms_agreement": "Contratto del 2026-09-01"})
    assert agreed.status_code == 200 and agreed.json()["payment_terms_days"] == 90
    _ticket, credit = collected_partita(customer)
    assert (credit.terms_days, credit.terms_basis) == (90, "agreement")
    event = AuditEvent.objects.get(event_type="customer.payment_terms_changed")
    assert event.after == {"payment_terms_days": 90, "has_agreement": True, "vat_regime": "unknown"}
    assert "Contratto" not in str(event.payload) + str(event.after)


def test_an_agreed_due_date_needs_the_admins_and_a_note(client):
    _ticket, credit = collected_partita()
    office = login(client, R.ROLE_OFFICE)
    url = f"/api/v1/credits/{credit.id}/"
    assert office.get(url).json()["residual"] == "228.52"
    later = (timezone.localdate() + timedelta(days=20)).isoformat()
    assert patch(office, url, {"due_date": later, "agreement_note": "Dilazione"}).status_code == 403
    admin = login(client, R.ROLE_ADMIN)
    assert patch(admin, url, {"due_date": later}).json()["code"] == "agreement_note_required"
    response = patch(admin, url, {"due_date": later, "agreement_note": "Dilazione concordata"})
    assert response.status_code == 200
    assert (response.json()["due_date"], response.json()["terms_basis"]) == (later, "agreement")
    assert AuditEvent.objects.filter(event_type="credit.due_date_changed", actor=admin.user).exists()


# --- AC-28, AC-29: delivery undone, amount lowered ---------------------------------------------------


def test_ac28_a_delivery_with_payments_is_not_undone(office):
    ticket = completed_partita()
    credit = _delivered(ticket, "100.00")
    PaymentAllocationFactory(credit=credit, amount=D("10.00"))
    with pytest.raises(CreditError) as refused:
        credits.on_delivery_undone(ticket, actor=office.user)
    assert (refused.value.status, refused.value.code) == (409, "credit_has_payments")
    credit.refresh_from_db()
    assert credit.status == "open"


def test_ac28_a_delivery_without_payments_cancels_the_credit(office):
    ticket = completed_partita()
    credit = _delivered(ticket, "100.00")
    credits.on_delivery_undone(ticket, actor=office.user)
    credit.refresh_from_db()
    assert credit.status == "cancelled"
    assert AuditEvent.objects.get(event_type="credit.cancelled").payload["cause"] == "delivery_undone"


def test_ac29_an_amount_lowered_under_the_payments_gives_the_excess_back(office):
    ticket, credit = collected_partita()
    payment = pay(office, ticket.customer, "200.00", method="pos").json()
    OilSettlement.objects.create(ticket=ticket, payment_mode="cash", amount_total=D("150.00"), amount_due_cash=D("150.00"))
    credits.on_delivered(OilSettlement.objects.get(ticket=ticket), actor=office.user)
    credit.refresh_from_db()
    assert (str(credit.amount_due), credit.status) == ("150.00", "settled")
    body = office.get(f"/api/v1/payments/{payment['id']}/").json()
    assert (body["allocated"], body["unallocated"]) == ("150.00", "50.00")
    event = AuditEvent.objects.get(event_type="payment.unallocated")
    assert (event.payload["amount"], event.payload["cause"]) == ("50.00", "amount_changed")


# --- AC-30: the statement by campaign ----------------------------------------------------------------


def test_ac30_the_statement_of_a_campaign_shows_only_its_credits(office):
    customer = CustomerFactory()
    current = PartitaCreditFactory(ticket__customer=customer, amount_due=D("100.00"))
    old = PartitaCreditFactory(ticket__customer=customer, amount_due=D("40.00"))
    previous = type(current.campaign).for_date(current.campaign.start_date - timedelta(days=1))
    old.campaign = previous
    old.save(update_fields=["campaign"])

    body = office.get(f"/api/v1/customers/{customer.id}/account/?campaign={current.campaign_id}").json()
    assert [credit["id"] for credit in body["credits"]] == [current.id]
    assert body["totals"] == {"charged": "100.00", "paid": "0.00", "residual": "100.00", "overdue": "0.00", "advances": "0.00"}
    every = office.get(f"/api/v1/customers/{customer.id}/account/").json()
    assert every["totals"]["residual"] == "140.00"
    assert {campaign["id"] for campaign in every["campaigns"]} == {current.campaign_id, previous.id}


# --- AC-45: pickup with an open balance -------------------------------------------------------------


def test_ac45_the_office_sees_the_residual_the_tablet_does_not(client):
    office = login(client, R.ROLE_OFFICE)
    response = _status(office, completed_partita(), "collected")
    assert response.status_code == 200
    assert response.json()["warnings"] == [{"code": "open_balance", "severity": "warning", "residual": "228.52"}]


def test_ac45_block_tablet_refuses_the_tablet_without_amounts(client):
    AdminPolicyFactory(pickup_open_balance_policy=AdminPolicy.PICKUP_BLOCK_TABLET)
    tablet = login(client, R.ROLE_TABLET)
    ticket = completed_partita()
    refused = _status(tablet, ticket, "collected")
    assert refused.status_code == 409
    assert set(refused.json()) == {"detail", "code", "ticket_id"} and refused.json()["code"] == "open_balance"
    ticket.refresh_from_db()
    assert ticket.status == "completed" and not PartitaCredit.objects.exists()
    office = login(client, R.ROLE_OFFICE)
    assert _status(office, ticket, "collected").status_code == 200  # the office decides


def test_ac45_nothing_due_no_warning(client):
    office = login(client, R.ROLE_OFFICE)
    response = _status(office, completed_partita(price="0.0000"), "collected")
    assert response.status_code == 200 and "warnings" not in response.json()


def test_the_pickup_check_before_the_move(office):
    customer = CustomerFactory()
    PartitaCreditFactory(ticket__customer=customer, amount_due=D("40.00"))
    ticket = completed_partita(customer)
    body = office.get(f"/api/v1/credits/pickup-check/{ticket.id}/").json()
    assert body == {"ticket_id": ticket.id, "customer_id": customer.id, "partita_amount": "228.52", "partita_estimated": True,
                    "other_residual": "40.00", "advances": "0.00", "residual": "268.52"}
    PaymentFactory(customer=customer, amount=D("100.00"), method="pos")  # an advance, not allocated
    body = office.get(f"/api/v1/credits/pickup-check/{ticket.id}/").json()
    assert (body["advances"], body["residual"]) == ("100.00", "168.52")


def test_advances_cover_the_pickup_also_under_block_tablet(client):
    AdminPolicyFactory(pickup_open_balance_policy=AdminPolicy.PICKUP_BLOCK_TABLET)
    tablet = login(client, R.ROLE_TABLET)
    ticket = completed_partita()
    PaymentFactory(customer=ticket.customer, amount=D("228.52"), method="pos")  # paid at the olives' delivery
    response = _status(tablet, ticket, "collected")
    assert response.status_code == 200 and "warnings" not in response.json()
    ticket.refresh_from_db()
    assert ticket.status == "collected"


def test_charges_closed_after_an_undone_pickup_owe_nothing(client):
    AdminPolicyFactory(oil_edit_lock=AdminPolicy.OIL_LOCK_DELIVERY)  # the oil reopened below (A4 locks it by default)
    admin = login(client, R.ROLE_ADMIN)
    ticket, credit = collected_partita()
    assert _status(admin, ticket, "completed").status_code == 200
    pricing.close(ticket, admin.user)
    credit.refresh_from_db()
    assert credit.status == "cancelled"
    pricing.reopen(ticket, admin.user)
    credit.refresh_from_db()
    assert credit.status == "cancelled" and credits.summaries([ticket.customer_id]) == {}
    assert _status(admin, ticket, "milling").status_code == 200  # nothing in the way of the oil's reopening


def test_the_automatic_allocation_skips_a_credit_cancelled_meanwhile(office):
    customer = CustomerFactory()
    cancelled = PartitaCreditFactory(ticket__customer=customer, amount_due=D("50.00"), status="cancelled")
    open_credit = PartitaCreditFactory(ticket__customer=customer, amount_due=D("30.00"))
    body = pay(office, customer, "40.00", method="pos").json()
    assert [allocation["credit_id"] for allocation in body["allocations"]] == [open_credit.id]
    assert residual(cancelled) == "50.00" and body["unallocated"] == "10.00"


# --- the credits list ---------------------------------------------------------------------------------


def test_the_credits_list_by_customer_with_filters(office):
    late = CustomerFactory(customer_number="F2PAG01")
    credit = PartitaCreditFactory(ticket__customer=late, amount_due=D("228.52"), due_date=timezone.localdate() - timedelta(days=4))
    fine = CustomerFactory(customer_number="F2PAG02")
    PartitaCreditFactory(ticket__customer=fine, amount_due=D("55.00"), due_date=timezone.localdate() + timedelta(days=4))
    PaymentFactory(customer=fine, amount=D("10.00"))  # an advance without a document

    body = office.get("/api/v1/credits/").json()
    assert [row["customer"]["customer_number"] for row in body["results"]] == ["F2PAG01", "F2PAG02"]
    first = body["results"][0]
    assert (first["residual"], first["overdue_days"], first["state"], first["open_partite"]) == ("228.52", 4, "overdue", 1)
    assert first["open_credits"] == [{"id": credit.id, "customer_id": late.id, "ticket_id": credit.ticket_id,
                                      "queue_number": credit.ticket.queue_number, "residual": "228.52",
                                      "due_date": credit.due_date.isoformat(), "overdue_days": 4}]
    assert body["totals"] == {"residual": "283.52", "overdue": "228.52", "customers_overdue": 1}
    assert body["results"][1]["advances"] == "10.00"
    assert {"code": "PAYMENT_WITHOUT_DOCUMENT", "count": 1} in body["results"][1]["warnings"]

    overdue = office.get("/api/v1/credits/?status=overdue").json()
    assert [row["customer"]["id"] for row in overdue["results"]] == [late.id]
    not_overdue = office.get("/api/v1/credits/?status=not_overdue").json()
    assert [row["customer"]["id"] for row in not_overdue["results"]] == [fine.id]
    assert office.get("/api/v1/credits/?no_document=1").json()["count"] == 1
    assert office.get("/api/v1/credits/?q=PAG02").json()["results"][0]["customer"]["id"] == fine.id
    assert office.get("/api/v1/credits/?min_residual=100.00").json()["count"] == 1
    assert office.get("/api/v1/credits/?status=nope").json()["code"] == "invalid_parameter"

    export = office.get("/api/v1/credits/export.csv")
    assert export.status_code == 200 and export["Content-Type"].startswith("text/csv")
    text = export.content.decode("utf-8-sig")
    assert "F2PAG01" in text and "228,52" in text
    assert AuditEvent.objects.get(event_type="credits.exported").payload == {"rows": 2, "status": "with_residual", "campaign": None}


def test_the_credits_list_has_the_standard_pagination_and_totals_of_every_page(office):
    for amount in ("10.00", "20.00", "30.00"):
        PartitaCreditFactory(amount_due=D(amount), due_date=timezone.localdate() + timedelta(days=4))
    body = office.get("/api/v1/credits/", {"page": 2, "page_size": 2}).json()
    assert sorted(body) == ["count", "next", "previous", "results", "totals", "vat_included"]
    assert (body["count"], len(body["results"]), body["next"]) == (3, 1, None)
    assert body["previous"] == "http://testserver/api/v1/credits/?page_size=2"
    assert body["totals"] == {"residual": "60.00", "overdue": "0.00", "customers_overdue": 0}


def test_the_credits_list_costs_the_same_queries_with_1_and_20_customers(office):
    def queries():
        with CaptureQueriesContext(connection) as captured:
            assert office.get("/api/v1/credits/").status_code == 200
        return len(captured)

    PartitaCreditFactory()
    one = queries()
    for _ in range(19):
        credit = PartitaCreditFactory()
        PaymentAllocationFactory(credit=credit, amount=D("5.00"))
        FiscalDocumentCreditFactory(credit=credit, amount=D("5.00"))
    assert queries() == one


def test_summaries_give_state_residual_and_days():
    customer = CustomerFactory()
    PartitaCreditFactory(ticket__customer=customer, amount_due=D("100.00"), due_date=timezone.localdate() - timedelta(days=3))
    PartitaCreditFactory(ticket__customer=customer, amount_due=D("27.00"), due_date=timezone.localdate() + timedelta(days=3))
    settled = CustomerFactory()
    PartitaCreditFactory(ticket__customer=settled, amount_due=D("10.00"), status="settled")
    assert credits.summaries([customer.id, settled.id]) == {
        customer.id: {"state": "overdue", "residual": "127.00", "overdue_days": 3},
    }


def test_a_payment_with_a_document_of_the_customer_in_the_account(office):
    ticket, _credit = collected_partita()
    created = pay(office, ticket.customer, "27.00", fiscal_document=commercial(number="0001-0001"))
    body = office.get(f"/api/v1/customers/{ticket.customer_id}/account/").json()
    (payment,) = body["payments"]
    assert payment["id"] == created.json()["id"]
    assert payment["fiscal_document"]["number"] == "0001-0001" and payment["allocations"][0]["ticket_id"] == ticket.id
    (credit,) = body["credits"]
    assert credit["documents"][0]["number"] == "0001-0001" and credit["documents"][0]["amount"] == "27.00"
    assert Payment.objects.get().recorded_by_username == office.user.username
    assert body["terms"]["kind"] == "unknown" and body["terms"]["b2b"] is False


def test_the_pickup_queue_seam_still_works_without_a_charge_total():
    # a partita picked up with nothing to pay opens no credit and no warning
    ticket = completed_partita(price="0.0000")
    queue_service.transition(ticket.id, Q.STATUS_COLLECTED, actor=None)
    assert not PartitaCredit.objects.filter(ticket=ticket).exists()
