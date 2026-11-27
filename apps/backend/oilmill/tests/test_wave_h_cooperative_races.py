"""WH-C under concurrency and across its migrations (docs/specs/parere-ondata-h.md §2,
docs/specs/amministrazione-sian-pacchetti.md §1.4): two advances of a member at once never pass the ratio
together; a plan approved while its member is paid, or gets an advance, never deadlocks and its balance
counts what was advanced; a contribution validated while its member exits is refused; migrations 0121-0122
go back to 0120 (refused while their data exists) and forward; an allocation pays exactly one target."""

from datetime import timedelta
from decimal import Decimal

import pytest
from django.db import IntegrityError, connection, transaction
from django.db.migrations.executor import MigrationExecutor

from oilmill.models import (
    Campaign,
    EInvoiceSeries,
    Member,
    MemberSettlement,
    OliveIntake,
    RegulatoryThreshold,
    SupplierPaymentAllocation,
    Weighing,
)
from oilmill.services import cooperative, cooperative_settlement, credits, weighings
from oilmill.services.purchases import PurchaseError
from oilmill.services.weighings import LifecycleError
from oilmill.tests.factories import SupplierPaymentAllocationFactory
from oilmill.tests.lock_helpers import interleave
from oilmill.tests.whc_helpers import (
    NOW,
    TODAY,
    admin,
    advance,
    contribution,
    member,
    office,
    plan,
    setup,
    third_party_weighing,
)
from oilmill.tests.whp_helpers import policy

D = Decimal
REFUSALS = (PurchaseError, LifecycleError, credits.CreditError)


@pytest.fixture
def cooperative_on(monkeypatch):
    setup(monkeypatch)
    policy(member_invoice_mode="member_issues")  # a transactional test has no e-invoice series but AS


@pytest.mark.django_db(transaction=True)
def test_two_advances_of_a_member_at_once_never_pass_the_ratio_together(monkeypatch, cooperative_on):
    joined = member()
    contribution(joined, "2000.000")
    plan()  # 2,800.00: 0.80 → 2,240.00
    user = admin()
    first = ("first", lambda: advance(joined, "1200.00", actor=user), [(credits, "lock_customer")])
    second = ("second", lambda: advance(joined, "1200.00", actor=user), [(credits, "lock_customer")])
    result = interleave(monkeypatch, first, second, refusals=REFUSALS)
    assert result["errors"] == [] and result["overlap"] == "follower_waiting"
    assert result["outcomes"] == {"first": "ok", "second": "confirmation_required"}
    assert MemberSettlement.objects.filter(kind="advance", voided_at__isnull=True).count() == 1


@pytest.mark.django_db(transaction=True)
@pytest.mark.parametrize("first", ["approval", "payment"])
def test_a_plan_approved_while_its_member_is_paid_never_deadlocks(monkeypatch, cooperative_on, first):
    joined, other = member(), member()
    contribution(joined, "2000.000")
    contribution(other, "1000.000")
    created = plan()
    settlement = advance(joined, "1000.00")
    user = admin()
    approval = ("approval", lambda: cooperative_settlement.approve_plan(created.id, {}, actor=user), [(credits, "lock_customer")])
    payment = ("payment", lambda: cooperative_settlement.pay_settlement(
        settlement.id, {"method": "bank_transfer", "amount": "1000.00"}, actor=user), [(credits, "lock_customer")])
    leader, follower = (approval, payment) if first == "approval" else (payment, approval)
    result = interleave(monkeypatch, leader, follower, refusals=REFUSALS)
    # code review B5: the two met at the member's customer (the same first lock): the follower waited there
    assert result["errors"] == [] and result["overlap"] == "follower_waiting"
    assert result["outcomes"] == {"approval": "ok", "payment": "ok"}
    balances = {row.member_id: row.amount for row in MemberSettlement.objects.filter(kind="balance")}
    assert balances == {joined.id: D("1800.00"), other.id: D("1400.00")}
    assert cooperative_settlement.member_payable(MemberSettlement.objects.get(pk=settlement.id))["state"] == "settled"


@pytest.mark.django_db(transaction=True)
@pytest.mark.parametrize(("first", "advanced"), [("approval", "settlement_approved_immutable"), ("advance", "ok")])
def test_an_advance_while_the_plan_is_approved_is_refused_or_counted(monkeypatch, cooperative_on, first, advanced):
    joined = member()
    contribution(joined, "2000.000")
    created = plan()
    user = admin()
    approval = ("approval", lambda: cooperative_settlement.approve_plan(created.id, {}, actor=user), [(credits, "lock_customer")])
    late = ("advance", lambda: advance(joined, "500.00", actor=user), [(credits, "lock_customer")])
    leader, follower = (approval, late) if first == "approval" else (late, approval)
    result = interleave(monkeypatch, leader, follower, refusals=REFUSALS)
    assert result["errors"] == [] and result["overlap"] == "follower_waiting"
    assert result["outcomes"] == {"approval": "ok", "advance": advanced}
    balance = MemberSettlement.objects.get(kind="balance")
    assert balance.amount == (D("2300.00") if advanced == "ok" else D("2800.00"))


@pytest.mark.django_db(transaction=True)
@pytest.mark.parametrize("first", ["validation", "exit"])
def test_a_contribution_validated_while_its_member_exits_is_refused(monkeypatch, cooperative_on, first):
    joined = member()
    weighing = third_party_weighing(joined.customer, when=NOW - timedelta(minutes=30))
    # chosen as a contribution: whoever reads the member first, the validation checks it again under the
    # customer's lock (without a choice an exit committed first simply leaves a service)
    cooperative.set_weighing_delivery(weighing.id, {"mode": "contribution"}, actor=office())
    user = admin()
    validation = ("validation", lambda: weighings.validate(weighing.pk, actor=office()),
                  [(weighings, "_locked")] if first == "validation" else [(credits, "lock_customer")])
    leaving = ("exit", lambda: cooperative.exit_member(joined.id, {"status": "withdrawn", "exit_cause": "Recesso",
                                                                   "exit_resolution": "Delibera n. 5"}, actor=user),
               [(credits, "lock_customer")])
    leader, follower = (validation, leaving) if first == "validation" else (leaving, validation)
    result = interleave(monkeypatch, leader, follower, refusals=REFUSALS)
    assert result["errors"] == []
    assert result["outcomes"] == {"validation": "member_not_active", "exit": "ok"}
    weighing.refresh_from_db()
    assert not weighing.is_validated and not OliveIntake.objects.filter(weighing_id=weighing.id).exists()
    assert Member.objects.get(pk=joined.id).status == "withdrawn"


# --- schema ---------------------------------------------------------------------------------------------


@pytest.mark.django_db
def test_an_allocation_pays_exactly_one_target_a_members_settlement_included(monkeypatch):
    setup(monkeypatch)
    joined = member()
    contribution(joined, "1000.000")
    plan()
    settlement = advance(joined, "100.00")
    allocation = SupplierPaymentAllocationFactory()
    payment = allocation.payment
    with pytest.raises(IntegrityError), transaction.atomic():
        SupplierPaymentAllocation.objects.create(payment=payment, intake=allocation.intake, member_settlement=settlement,
                                                 amount=D("1.00"))
    SupplierPaymentAllocation.objects.create(payment=payment, member_settlement=settlement, amount=D("1.00"))
    with pytest.raises(IntegrityError), transaction.atomic():
        SupplierPaymentAllocation.objects.create(payment=payment, member_settlement=settlement, amount=D("1.00"))
    with pytest.raises(IntegrityError), transaction.atomic():
        MemberSettlement.objects.create(member=joined, campaign=Campaign.current(), kind="advance", amount=D("0"),
                                        basis="flat", due_on=TODAY)
    with pytest.raises(IntegrityError), transaction.atomic():
        MemberSettlement.objects.create(member=joined, campaign=Campaign.current(), kind="balance", amount=D("-1"), due_on=TODAY)
    assert Weighing._meta.get_field("member_delivery").default == ""


@pytest.mark.django_db
def test_the_seed_of_0122_the_series_as_and_the_withholding_from_2027(monkeypatch):
    setup(monkeypatch)
    series = EInvoiceSeries.objects.get(code="AS")
    assert (series.self_invoice, series.document_types, series.is_active) == (True, ["TD01"], True)
    row = RegulatoryThreshold.objects.get(code="COOP_RISTORNO_WITHHOLDING_PERCENT", valid_from="2027-01-01")
    assert (row.value, row.unit, str(row.valid_from)) == (D("12.5000"), "PERCENT", "2027-01-01")
    # 0124 (domain review A-3): DL 63/2002 art. 6 c. 2 from 2021 to 2026, verified
    earlier = RegulatoryThreshold.objects.get(code="COOP_RISTORNO_WITHHOLDING_PERCENT", valid_from="2021-01-01")
    assert (earlier.value, str(earlier.valid_to), earlier.source_title) == (D("12.5000"), "2026-12-31",
                                                                           "DL 63/2002 art. 6 c. 2 (verificato)")


BEFORE_WHC = "0120_whb_booking_requested_preferences"
WHC_TABLES = {"oilmill_member", "oilmill_membersharemovement", "oilmill_membercommitment", "oilmill_settlementplan",
              "oilmill_settlementpool", "oilmill_settlementline", "oilmill_membersettlement", "oilmill_ristorno",
              "oilmill_ristornoallocation"}
WHC_COLUMNS = {"oilmill_weighing": {"member_delivery"}, "oilmill_supplierpaymentallocation": {"member_settlement_id"},
               "oilmill_einvoiceline": {"member_allocation_id"}}


def _migrate(target):
    MigrationExecutor(connection).migrate([("oilmill", target)])
    return MigrationExecutor(connection).loader.project_state([("oilmill", target)]).apps


def _leaf():
    return MigrationExecutor(connection).loader.graph.leaf_nodes("oilmill")[0][1]


def _columns(table):
    with connection.cursor() as cursor:
        return {column.name for column in connection.introspection.get_table_description(cursor, table)}


@pytest.mark.django_db(transaction=True)
def test_the_whc_migrations_go_back_to_0120_and_forward():
    leaf = _leaf()
    graph = MigrationExecutor(connection).loader.graph
    # the chain stays linear: WH-E's schema follows WH-C's last migration
    assert ("oilmill", "0124_whc_fix_seed_withholding") in graph.node_map[("oilmill", "0125_whe_labels_schema")].parents
    assert ("oilmill", "0122_whc_seed_member_series_withholding") in graph.node_map[("oilmill", "0123_whc_fix_schema")].parents
    try:
        apps = _migrate(BEFORE_WHC)
        assert not set(connection.introspection.table_names()) & WHC_TABLES
        for table, columns in WHC_COLUMNS.items():
            assert not _columns(table) & columns, table
        assert not apps.get_model("oilmill", "EInvoiceSeries").objects.filter(code="AS").exists()
        customer = apps.get_model("oilmill", "Customer").objects.create(customer_number="M0121", full_name="Socio storico")
        apps = _migrate("0122_whc_seed_member_series_withholding")
        assert set(connection.introspection.table_names()) >= WHC_TABLES
        assert apps.get_model("oilmill", "EInvoiceSeries").objects.filter(code="AS").exists()
        apps.get_model("oilmill", "Member").objects.create(customer_id=customer.pk, number=1, admission_date=TODAY,
                                                         admission_resolution="Delibera n. 1")
        with pytest.raises(RuntimeError, match="1 soci"):
            _migrate(BEFORE_WHC)
        apps.get_model("oilmill", "Member").objects.all().delete()
        _migrate(BEFORE_WHC)
        for table, columns in WHC_COLUMNS.items():
            assert not _columns(table) & columns, table
        _migrate(leaf)
        for table, columns in WHC_COLUMNS.items():
            assert _columns(table) >= columns, table
    finally:
        _migrate(leaf)
    assert Member.objects.count() == 0
