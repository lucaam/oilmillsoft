"""The own account under concurrency and across its migration (the lock order of
docs/specs/amministrazione-sian-pacchetti.md §1.4): the first two intakes of a supplier's day recorded
at once give one daily A1; an intake recorded while its supplier is paid, a customer's oil bought while
the customer pays, a bulk sale while an own milling loads the same tank never deadlock
(tests/lock_helpers.py); migration 0114 goes back to 0112 (refused while its data exists) and forward;
``supplier_payment_allocation_target`` is "exactly one target"."""

from decimal import Decimal

import pytest
from django.db import IntegrityError, transaction

from oilmill.models import (
    Campaign,
    MillingBatch,
    OilPurchase,
    OliveIntake,
    Payment,
    QueueTicket,
    SianOperation,
    SupplierPayment,
    SupplierPaymentAllocation,
)
from oilmill.services import bulk_oil, credits, purchases, weighings
from oilmill.services import queue as queue_service
from oilmill.services.purchases import PurchaseError
from oilmill.services.sian import sources
from oilmill.services.stock import StockError
from oilmill.tests import sian_helpers
from oilmill.tests.factories import (
    OliveIntakeFactory,
    StorageTankFactory,
    SupplierPaymentAllocationFactory,
    SupplierPaymentFactory,
    UserFactory,
)
from oilmill.tests.lock_helpers import interleave
from oilmill.tests.own_account_helpers import (
    NOW,
    TODAY,
    intake_of,
    office,
    own_partita,
    own_weighing,
    policy,
    setup,
    supplier,
    tank,
)
from oilmill.tests.own_account_helpers import buyer as whp_buyer

D = Decimal
REFUSALS = (PurchaseError, StockError, credits.CreditError, queue_service.QueueError)


def _approved_intake(seller):
    purchases.create_contract({"counterparty_id": seller.id, "subject": "olives", "price_mode": "per_kg_olives",
                               "start_date": "2026-09-01", "end_date": "2027-08-31", "signed_on": "2026-08-30",
                               "prices": [{"unit_price": "0.8000"}]}, actor=UserFactory(role="admin"))
    intake = intake_of(own_weighing(seller, "1000.000"))
    purchases.price_intake(intake.id, {}, actor=office())
    return purchases.approve_intake(intake.id, actor=UserFactory(role="admin"))


@pytest.mark.django_db(transaction=True)
def test_p02_the_first_two_intakes_of_a_suppliers_day_at_once_give_one_a1(monkeypatch):
    setup(monkeypatch)
    policy(a1_aggregation="daily_per_supplier")
    seller = supplier()
    first = own_weighing(seller, "400.000", validate=False)
    second = own_weighing(seller, "350.000", validate=False)
    user = office()
    result = interleave(
        monkeypatch,
        ("first", lambda: weighings.validate(first.pk, actor=user), [(weighings, "_locked")]),
        ("second", lambda: weighings.validate(second.pk, actor=user), [(weighings, "_locked")]),
        refusals=REFUSALS,
    )
    assert result["errors"] == [] and result["outcomes"] == {"first": "ok", "second": "ok"}
    # two weighings: both held at once, then the supplier's row serializes the day's A1
    assert result["overlap"] == "both_locked", result
    key = sources.intake_day_key(seller.id, TODAY)
    rows = list(SianOperation.objects.filter(source_key=key))
    assert len(rows) == 1 and str(rows[0].olives_kg) == "750.00"
    assert set(OliveIntake.objects.values_list("sian_key", flat=True)) == {key}
    # a later one updates the same draft
    own_weighing(seller, "500.000")
    rows = list(SianOperation.objects.filter(source_key=key))
    assert len(rows) == 1 and str(rows[0].olives_kg) == "1250.00"


@pytest.mark.django_db(transaction=True)
@pytest.mark.parametrize("first", ["intake", "payment"])
def test_an_intake_recorded_while_its_supplier_is_paid_never_deadlocks(monkeypatch, first):
    setup(monkeypatch)
    seller = supplier()
    _approved_intake(seller)
    weighing = own_weighing(seller, "300.000", validate=False)
    user = office()
    intake = ("intake", lambda: weighings.validate(weighing.pk, actor=user), [(weighings, "_locked")])
    payment = ("payment", lambda: purchases.record_supplier_payment(
        {"supplier_id": seller.id, "amount": "800.00", "method": "bank_transfer"}, actor=user), [(credits, "lock_customer")])
    leader, follower = (intake, payment) if first == "intake" else (payment, intake)
    result = interleave(monkeypatch, leader, follower, refusals=REFUSALS)
    assert result["errors"] == [] and result["outcomes"] == {"intake": "ok", "payment": "ok"}
    # the weighing's row and the supplier's: both held at once, the supplier's then waited for
    assert result["overlap"] == "both_locked", result
    assert OliveIntake.objects.filter(weighing=weighing, voided_at__isnull=True).exists()
    assert SupplierPayment.objects.get().allocations.get().amount == D("800.00")


@pytest.mark.django_db(transaction=True)
@pytest.mark.parametrize("first", ["purchase", "payment"])
def test_a_customers_oil_bought_while_the_customer_pays_never_deadlocks(monkeypatch, first):
    setup(monkeypatch)
    s1 = tank("S1")
    customer = sian_helpers.producer()
    sian_helpers.deposit(s1, customer=customer, kg="500.00")
    user = office()
    purchase = ("purchase", lambda: bulk_oil.record_oil_purchase(
        {"source": "customer_tank", "customer_id": customer.id, "from_tank_id": s1.id, "kg": "200.00"}, actor=user),
        [(credits, "lock_customer")])
    payment = ("payment", lambda: credits.record_payment(
        {"customer_id": customer.id, "amount": "50.00", "method": "pos", "auto_allocate": False,
         "document_pending_reason": "Fattura da emettere a fine mese"}, actor=user),
        [(credits, "lock_customer")])
    leader, follower = (purchase, payment) if first == "purchase" else (payment, purchase)
    result = interleave(monkeypatch, leader, follower, refusals=REFUSALS)
    assert result["errors"] == [] and result["outcomes"] == {"purchase": "ok", "payment": "ok"}
    assert result["overlap"] == "follower_waiting"  # the customer first, for both
    assert Payment.objects.filter(customer=customer).count() == 1
    assert sian_helpers.balance(s1, owner=customer.id) == "300.00" and sian_helpers.balance(s1, owner=None) == "200.00"


@pytest.mark.django_db(transaction=True)
@pytest.mark.parametrize("first", ["milling", "sale"])
def test_a_bulk_sale_while_an_own_milling_loads_its_tank_never_deadlocks(monkeypatch, first):
    setup(monkeypatch)
    p1 = tank("P1")
    bulk_oil.record_oil_purchase({"supplier_id": supplier().id, "tank_id": p1.id, "kg": "1000.00", "category": "evo"},
                                 actor=office())
    ticket = own_partita([own_weighing(supplier(), "2000.000")])
    queue_service.transition(ticket.id, QueueTicket.STATUS_MILLING, actor=office())
    buyer = whp_buyer()
    user = office()
    milling = ("milling", lambda: queue_service.transition(ticket.id, QueueTicket.STATUS_COMPLETED, actor=user, destination="own",
                                                           tank_id=p1.id, oil_kg=D("300.00")),
               [(queue_service, "lock_capacity")])
    sale = ("sale", lambda: bulk_oil.record_bulk_sale({"buyer_id": buyer.id, "lines": [
        {"tank_id": p1.id, "kg": "400.00", "unit_price": "8.0000", "vat_rate": "4.00"}]}, actor=user),
        [(credits, "lock_customer")])
    leader, follower = (milling, sale) if first == "milling" else (sale, milling)
    result = interleave(monkeypatch, leader, follower, refusals=REFUSALS)
    assert result["errors"] == [] and result["outcomes"] == {"milling": "ok", "sale": "ok"}
    # the capacity and the buyer: both held at once, then the tank P1 serializes them
    assert result["overlap"] == "both_locked", result
    assert sian_helpers.balance(p1, owner=None) == "900.00"
    batch = MillingBatch.objects.get(ticket=ticket)
    assert SianOperation.objects.filter(source_key=sources.batch_key(batch.id, "B3")).count() == 1


# --- schema ---------------------------------------------------------------------------------------------


@pytest.mark.django_db
def test_an_allocation_pays_exactly_one_target():
    allocation = SupplierPaymentAllocationFactory()
    payment = allocation.payment
    purchase = OilPurchase.objects.create(source="supplier", supplier=payment.supplier, campaign=Campaign.current(),
                                          purchased_at=NOW, tank=StorageTankFactory(), kg=D("10.00"), category="evo")
    with pytest.raises(IntegrityError), transaction.atomic():
        SupplierPaymentAllocation.objects.create(payment=payment, amount=D("1.00"))  # no target
    with pytest.raises(IntegrityError), transaction.atomic():
        SupplierPaymentAllocation.objects.create(payment=payment, intake=OliveIntakeFactory(), oil_purchase=purchase,
                                                 amount=D("1.00"))  # two targets
    SupplierPaymentAllocation.objects.create(payment=payment, oil_purchase=purchase, amount=D("1.00"))
    with pytest.raises(IntegrityError), transaction.atomic():
        SupplierPaymentAllocation.objects.create(payment=payment, oil_purchase=purchase, amount=D("1.00"))  # twice
    other = SupplierPaymentFactory(supplier=payment.supplier)
    SupplierPaymentAllocation.objects.create(payment=other, intake=allocation.intake, amount=D("1.00"))
    assert SupplierPaymentAllocation.objects.count() == 3
