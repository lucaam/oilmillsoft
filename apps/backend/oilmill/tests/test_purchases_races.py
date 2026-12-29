"""The own account under concurrency and across its migration (the lock order of
docs/specs/amministrazione-sian-pacchetti.md §1.4): the first two intakes of a supplier's day recorded
at once give one daily A1; an intake recorded while its supplier is paid, a customer's oil bought while
the customer pays, a bulk sale while an own milling loads the same tank never deadlock
(tests/lock_helpers.py); migration 0114 goes back to 0112 (refused while its data exists) and forward;
``supplier_payment_allocation_target`` is "exactly one target"."""

from decimal import Decimal

import pytest
from django.db import IntegrityError, connection, transaction
from django.db.migrations.executor import MigrationExecutor

from oilmill.models import (
    Campaign,
    Customer,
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


BEFORE_WHP = "0112_h0_seed_thresholds_references"
WHP_TABLES = {"oilmill_purchasecontract", "oilmill_purchasecontractprice", "oilmill_oilpurchase", "oilmill_bulkoilsale",
              "oilmill_bulkoilsaleline", "oilmill_purchasedocument", "oilmill_purchasedocumentlink"}
WHP_COLUMNS = {
    "oilmill_oliveintake": {"contract_id", "price_mode", "oil_kg", "analysis_id", "amount_fixed_on", "price_lines", "warnings",
                            "acknowledged", "confirmation_reason", "sian_key"},
    "oilmill_supplierpaymentallocation": {"oil_purchase_id"},
    "oilmill_millingbatch": {"own_codes"},
    "oilmill_einvoiceline": {"bulk_sale_line_id", "olive_intake_id", "oil_purchase_id"},
}


def _migrate(target):
    MigrationExecutor(connection).migrate([("oilmill", target)])
    return MigrationExecutor(connection).loader.project_state([("oilmill", target)]).apps


def _leaf():
    return MigrationExecutor(connection).loader.graph.leaf_nodes("oilmill")[0][1]


def _columns(table):
    with connection.cursor() as cursor:
        return {column.name for column in connection.introspection.get_table_description(cursor, table)}


@pytest.mark.django_db(transaction=True)
def test_the_whp_migration_goes_back_to_0112_and_forward():
    leaf = _leaf()
    try:
        apps = _migrate(BEFORE_WHP)
        assert not set(connection.introspection.table_names()) & WHP_TABLES
        for table, columns in WHP_COLUMNS.items():
            assert not _columns(table) & columns, table
        customer = apps.get_model("oilmill", "Customer").objects.create(customer_number="M0114", full_name="Fornitore storico")
        apps = _migrate("0114_whp_schema")
        assert set(connection.introspection.table_names()) >= WHP_TABLES
        campaign, _created = apps.get_model("oilmill", "Campaign").objects.get_or_create(
            label="2026/27", defaults={"start_date": TODAY.replace(month=7, day=1), "end_date": TODAY.replace(year=2027, month=6, day=30)})
        contract = apps.get_model("oilmill", "PurchaseContract").objects.create(
            counterparty_id=customer.pk, campaign_id=campaign.pk, year=2026, number=1, subject="olives", start_date=TODAY,
            end_date=TODAY.replace(year=2027), price_mode="per_kg_olives")
        with pytest.raises(RuntimeError, match="1 contratti di acquisto"):
            _migrate(BEFORE_WHP)
        apps.get_model("oilmill", "PurchaseContract").objects.filter(pk=contract.pk).delete()
        apps = _migrate(BEFORE_WHP)
        for table, columns in WHP_COLUMNS.items():
            assert not _columns(table) & columns, table
        _migrate(leaf)
        for table, columns in WHP_COLUMNS.items():
            assert _columns(table) >= columns, table
        assert Customer.objects.filter(customer_number="M0114").exists()
    finally:
        _migrate(leaf)
    assert Campaign.objects.exists() and NOW.year == 2026
