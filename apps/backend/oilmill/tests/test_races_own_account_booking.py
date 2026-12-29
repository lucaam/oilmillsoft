"""The races of the wave H fix round (tests/lock_helpers.py ``interleave``; the lock order of
docs/specs/amministrazione-sian-pacchetti.md §1.4): the undo of a removal against a check-in of the
same booking (a deadlock before ``on_partita_restored`` took the booking with ``skip_locked``), a
check-in against an enqueue of the same customer, a supplier payment against the void of its intake,
an own partita created or extended against its removal from the queue, an incoming payment allocated
to a bulk sale against the sale's void, two public requests of one contact at its limit of three
active bookings."""

from decimal import Decimal

import pytest
from django.db import OperationalError

from oilmill.models import (
    Booking,
    BulkOilSale,
    OliveIntake,
    PaymentAllocation,
    QueueTicket,
    SupplierPaymentAllocation,
    Weighing,
)
from oilmill.services import booking as booking_service
from oilmill.services import bulk_oil, credits, purchases
from oilmill.services import queue as queue_service
from oilmill.services.purchases import PurchaseError
from oilmill.tests.factories import CustomerFactory, UserFactory, WeighingFactory
from oilmill.tests.lock_helpers import interleave
from oilmill.tests.own_account_helpers import buyer as whp_buyer
from oilmill.tests.own_account_helpers import intake_of, office, own_partita, own_weighing, setup, supplier, tank
from oilmill.tests.test_booking import ANON, _body, _calendar, _enable, _held, _start

D = Decimal
B = Booking
REFUSALS = (PurchaseError, credits.CreditError, queue_service.QueueError, booking_service.BookingError)


def _deadlocks(result):
    return [error for _name, error in result["errors"] if isinstance(error, OperationalError) and "deadlock" in str(error)]


# --- 4. the undo of a removal against a check-in of the booking ----------------------------------------


def _removed_partita_of_a_checked_in_booking():
    """A booking checked in whose partita (one validated weighing) was removed from the queue:
    ``(booking, removal event, ticket id)``."""
    _enable()
    customer = CustomerFactory()
    WeighingFactory(customer=customer)
    user = UserFactory(role="office")
    booking, _token = _held(_calendar(), _start(), 300, user, customer_id=customer.id)
    _booking, ticket, _warnings = booking_service.check_in(booking.id, actor=user)
    event = queue_service.remove(ticket.id, actor=user)
    assert Booking.objects.get(pk=booking.id).status == B.STATUS_CHECKED_IN
    return booking, event, ticket.id


@pytest.mark.django_db(transaction=True)
def test_the_undo_of_a_removal_and_a_check_in_of_its_booking_never_deadlock(monkeypatch):
    booking, event, ticket_id = _removed_partita_of_a_checked_in_booking()
    user = UserFactory(role="office")
    # the undo holds the capacity, the weighing and the restored partita (total_kg), then takes the booking;
    # the check-in holds the slot and the booking, then enqueues the customer's weighing
    undo = ("undo", lambda: queue_service.undo(event.id, actor=user), [(queue_service, "total_kg")])
    check_in = ("check_in", lambda: booking_service.check_in(booking.id, actor=user), [(booking_service, "lock_booking")])
    result = interleave(monkeypatch, undo, check_in, refusals=REFUSALS)
    assert not _deadlocks(result), result
    assert result["errors"] == [] and result["outcomes"] == {"undo": "ok", "check_in": "ok"}, result
    assert result["overlap"] == "both_locked", result
    booking.refresh_from_db()
    ticket = QueueTicket.objects.get(pk=ticket_id)  # restored, and the check-in linked it (already_enqueued)
    assert booking.status == B.STATUS_CONVERTED and ticket.booking_id == booking.id


# --- 11. a check-in against an enqueue of the same customer -----------------------------------------


@pytest.mark.django_db(transaction=True)
@pytest.mark.parametrize("first", ["check_in", "enqueue"])
def test_a_check_in_and_an_enqueue_of_the_same_customer_never_deadlock(monkeypatch, first):
    _enable()
    customer = CustomerFactory()
    WeighingFactory(customer=customer)
    user = UserFactory(role="office")
    booking, _token = _held(_calendar(), _start(), 300, user, customer_id=customer.id)
    check_in = ("check_in", lambda: booking_service.check_in(booking.id, actor=user), [(booking_service, "lock_booking")])
    enqueue = ("enqueue", lambda: queue_service.enqueue_request(customer, actor=user), [(queue_service, "create_partita")])
    leader, follower = (check_in, enqueue) if first == "check_in" else (enqueue, check_in)
    result = interleave(monkeypatch, leader, follower, refusals=REFUSALS)
    assert result["errors"] == [], result
    assert result["overlap"] == "both_locked", result  # the booking and the weighing: held at once
    assert result["outcomes"]["check_in"] == "ok" and result["outcomes"]["enqueue"] in ("ok", "already_enqueued")
    booking.refresh_from_db()
    ticket = QueueTicket.objects.get(customer=customer)  # one partita, the booking's
    assert booking.status == B.STATUS_CONVERTED and ticket.booking_id == booking.id


# --- 11. a supplier payment against the void of its intake ---------------------------------------------


def _approved_intake(seller):
    purchases.create_contract({"counterparty_id": seller.id, "subject": "olives", "price_mode": "per_kg_olives",
                               "start_date": "2026-09-01", "end_date": "2027-08-31", "signed_on": "2026-08-30",
                               "prices": [{"unit_price": "0.8000"}]}, actor=UserFactory(role="admin"))
    intake = intake_of(own_weighing(seller, "1000.000"))
    purchases.price_intake(intake.id, {}, actor=office())
    return purchases.approve_intake(intake.id, actor=UserFactory(role="admin"))


@pytest.mark.django_db(transaction=True)
@pytest.mark.parametrize("first", ["payment", "void"])
def test_a_supplier_payment_and_the_void_of_its_intake_never_deadlock(monkeypatch, first):
    setup(monkeypatch)
    seller = supplier()
    intake = _approved_intake(seller)
    user = office()
    payment = ("payment", lambda: purchases.record_supplier_payment(
        {"supplier_id": seller.id, "amount": "800.00", "method": "bank_transfer",
         "allocations": [{"intake_id": intake.id, "amount": "800.00"}]}, actor=user), [(credits, "lock_customer")])
    void = ("void", lambda: purchases.void_intake(intake.id, {"reason": "Olive restituite al fornitore"}, actor=user),
            [(credits, "lock_customer")])
    leader, follower = (payment, void) if first == "payment" else (void, payment)
    result = interleave(monkeypatch, leader, follower, refusals=REFUSALS)
    assert result["errors"] == [], result
    assert result["overlap"] == "follower_waiting", result  # the supplier first, for both
    voided = OliveIntake.objects.get(pk=intake.id).voided_at is not None
    paid = SupplierPaymentAllocation.objects.filter(intake=intake).exists()
    # an approved intake is voided only after revoking its approval: the void is refused either way
    refusal = "intake_paid" if first == "payment" else "intake_approved"
    assert result["outcomes"] == {"payment": "ok", "void": refusal} and paid and not voided


# --- 11. an own partita created or extended against its removal ---------------------------------------


@pytest.mark.django_db(transaction=True)
def test_an_own_partita_extended_while_it_is_removed(monkeypatch):
    setup(monkeypatch)
    seller = supplier()
    ticket = own_partita([own_weighing(seller, "600.000")])
    later = own_weighing(seller, "400.000")
    user = office()
    # the removal holds the capacity, the partita's weighing and the partita (its booking's hook comes after)
    remove = ("remove", lambda: queue_service.remove(ticket.id, actor=user), [(booking_service, "on_partita_removed")])
    extend = ("extend", lambda: purchases.attach_to_own_partita(ticket.id, {"weighing_ids": [later.id]}, actor=user),
              [(purchases, "_own_weighings")])
    result = interleave(monkeypatch, remove, extend, refusals=REFUSALS)
    assert result["errors"] == [], result
    assert result["overlap"] == "both_locked", result
    assert result["outcomes"] == {"remove": "ok", "extend": "not_found"}
    assert not QueueTicket.objects.filter(pk=ticket.id).exists() and Weighing.objects.get(pk=later.pk).queue_ticket_id is None


@pytest.mark.django_db(transaction=True)
def test_an_own_partita_created_with_the_weighings_of_one_being_removed(monkeypatch):
    setup(monkeypatch)
    weighing = own_weighing(supplier(), "600.000")
    ticket = own_partita([weighing])
    user = office()
    remove = ("remove", lambda: queue_service.remove(ticket.id, actor=user), [(booking_service, "on_partita_removed")])
    create = ("create", lambda: purchases.create_own_partita({"weighing_ids": [weighing.id]}, actor=user),
              [(purchases, "_own_weighings")])
    result = interleave(monkeypatch, remove, create, refusals=REFUSALS)
    assert result["errors"] == [], result
    assert result["overlap"] == "follower_waiting", result  # the weighing, held by the removal
    assert result["outcomes"] == {"remove": "ok", "create": "ok"}
    assert QueueTicket.objects.get(account=QueueTicket.ACCOUNT_OWN).weighings.get() == weighing


# --- 7. an incoming payment allocated to a bulk sale against the sale's void -----------------------------


def _sold_and_paid():
    p1 = tank()
    bulk_oil.record_oil_purchase({"supplier_id": supplier().id, "tank_id": p1.id, "kg": "1000.00", "category": "evo"},
                                 actor=office())
    buyer = whp_buyer()
    sale, _warnings = bulk_oil.record_bulk_sale({"buyer_id": buyer.id, "lines": [
        {"tank_id": p1.id, "kg": "100.00", "unit_price": "8.0000", "vat_rate": "4.00"}]}, actor=office())
    payment, _warnings = credits.record_payment({"customer_id": buyer.id, "amount": "832.00", "method": "bank_transfer",
                                                 "auto_allocate": False, "document_pending_reason": "Fattura a fine mese"},
                                                actor=office())
    return sale, payment


@pytest.mark.django_db(transaction=True)
@pytest.mark.parametrize("first", ["allocate", "void"])
def test_an_allocation_to_a_bulk_sale_and_its_void_never_deadlock(monkeypatch, first):
    setup(monkeypatch)
    sale, payment = _sold_and_paid()
    user = office()
    allocate = ("allocate", lambda: credits.allocate(payment.id, {"bulk_sale_id": sale.id, "amount": "832.00"}, actor=user),
                [(credits, "lock_customer")])
    void = ("void", lambda: bulk_oil.void_bulk_sale(sale.id, {"reason": "Vendita registrata per errore"}, actor=user),
            [(credits, "lock_customer")])
    leader, follower = (allocate, void) if first == "allocate" else (void, allocate)
    result = interleave(monkeypatch, leader, follower, refusals=REFUSALS)
    assert result["errors"] == [], result
    assert result["overlap"] == "follower_waiting", result  # the buyer first, for both
    voided = BulkOilSale.objects.get(pk=sale.id).voided_at is not None
    allocated = PaymentAllocation.objects.filter(bulk_sale=sale).exists()
    if first == "allocate":
        assert result["outcomes"] == {"allocate": "ok", "void": "sale_paid"} and allocated and not voided
    else:
        assert result["outcomes"] == {"void": "ok", "allocate": "sale_voided"} and voided and not allocated


# --- 10. two public requests of one contact at its limit ----------------------------------------------


@pytest.mark.django_db(transaction=True)
def test_two_requests_of_one_contact_never_pass_its_limit_of_three_active_bookings(monkeypatch):
    _enable(confirmation="manual")
    calendar = _calendar()
    for hour in (8, 9):
        booking_service.request_public(_body(calendar, _start(hour=hour), estimated_kg="100"), actor=ANON)

    def ask(hour):
        return lambda: booking_service.request_public(_body(calendar, _start(hour=hour), estimated_kg="100"), actor=ANON)

    # two slots: before the fix the count, outside every lock, let both through (four active bookings)
    points = [(booking_service, "_materialize_and_lock")]
    result = interleave(monkeypatch, ("first", ask(10), points), ("second", ask(11), points), refusals=REFUSALS)
    assert result["errors"] == [], result
    assert sorted(result["outcomes"].values()) == ["ok", "throttled"], result
    assert result["overlap"] == "follower_waiting", result  # at the contact's lock, before its slot
    assert Booking.objects.filter(status=B.STATUS_PENDING).count() == 3
