"""The migrations of the own account, the cooperative and the retail (0110-0133), back and forward with
their seeds and the refusals of the way back while their data exist."""

import importlib
from datetime import date
from decimal import Decimal

import pytest
from django.db import connection
from django.db.migrations.executor import MigrationExecutor

from oilmill.models import (
    AdminPolicy,
    Campaign,
    Customer,
    Member,
    Payment,
    PaymentAllocation,
    QueueTicket,
    RetailSale,
    SianOperationCode,
)
from oilmill.services import credits, thresholds
from oilmill.tests import retail_helpers as h
from oilmill.tests.migrations.helpers import leaf_migration, migrate, table_columns
from oilmill.tests.own_account_helpers import NOW, TODAY, office, setup
from oilmill.tests.retail_helpers import line
from oilmill.tests.test_own_account_edits_bulk_sales import _payment, _sold
from oilmill.tests.test_schema_own_account_cooperative_retail import WAVE_H_CODES, WAVE_H_POLICY_DEFAULTS

D = Decimal
BEFORE_WAVE_H = "0109_wgf_fix_nature_references"
WAVE_H_TABLES = {
    "oilmill_oliveintake", "oilmill_supplierpayment", "oilmill_supplierpaymentallocation", "oilmill_productarticle",
    "oilmill_finishedgoodsmovement",
}
WAVE_H_COLUMNS = {
    "oilmill_queueticket": {"account"},
    "oilmill_weighing": {"account", "trader_acquired_at"},
    "oilmill_customer": {"is_olive_trader"},
    "oilmill_storagetank": {"reserved_for"},
    "oilmill_sianoperation": {"principal_customer_id"},
    "oilmill_pricelistitem": {"product_article_id"},
    "oilmill_adminpolicy": {"own_milling_pooling", "cooperative_mode", "booking_enabled", "tmc_default_months",
                            "retail_void_roles", "plant_ingest_enabled", "supplier_payment_void_roles"},
}


@pytest.mark.django_db(transaction=True)
def test_the_own_account_cooperative_retail_migrations_go_back_to_0109_and_forward_with_their_seeds():
    leaf = leaf_migration()
    try:
        apps = migrate(BEFORE_WAVE_H)
        assert not set(connection.introspection.table_names()) & WAVE_H_TABLES
        for table, columns in WAVE_H_COLUMNS.items():
            assert not table_columns(table) & columns, table
        assert not apps.get_model("oilmill", "SianOperationCode").objects.filter(code__in=["A1", "B3", "S1"]).exists()
        customer = apps.get_model("oilmill", "Customer").objects.create(customer_number="M0110", full_name="Cliente storico")
        campaign, _ = apps.get_model("oilmill", "Campaign").objects.get_or_create(
            label="2026/27", defaults={"start_date": date(2026, 7, 1), "end_date": date(2027, 6, 30)})
        old = apps.get_model("oilmill", "QueueTicket").objects.create(customer_id=customer.pk, campaign_id=campaign.pk,
                                                                     queue_number=110, position=110, status="queued")
        apps.get_model("oilmill", "AdminPolicy").objects.update_or_create(pk=1, defaults={"sian_four_eyes": True})

        apps = migrate("0110_h0_schema")  # schema only
        assert apps.get_model("oilmill", "QueueTicket").objects.get(pk=old.pk).account == "third_party"
        policy = apps.get_model("oilmill", "AdminPolicy").objects.get(pk=1)
        assert (policy.sian_four_eyes, policy.own_milling_codes, policy.cooperative_mode, policy.retail_void_roles) == (
            True, "b3", "off", "admins")
        assert not apps.get_model("oilmill", "SianOperationCode").objects.filter(code="A1").exists()
        own = apps.get_model("oilmill", "QueueTicket").objects.create(customer_id=None, account="own", campaign_id=campaign.pk,
                                                                     queue_number=111, position=111, status="queued")
        with pytest.raises(RuntimeError, match="partite conto proprio"):
            migrate(BEFORE_WAVE_H)
        apps.get_model("oilmill", "QueueTicket").objects.filter(pk=own.pk).delete()

        apps = migrate("0111_h0_seed_own_account_codes")
        Code = apps.get_model("oilmill", "SianOperationCode")
        assert set(Code.objects.filter(code__in=WAVE_H_CODES).values_list("code", flat=True)) == WAVE_H_CODES
        apps.get_model("oilmill", "SianOperation").objects.create(
            code_id=Code.objects.get(code="A1").pk, source_key="intake:110", operation_date=date(2026, 11, 26),
            campaign_id=campaign.pk, due_date=date(2026, 12, 2), customer_id=customer.pk, is_third_party=False,
            olives_kg=D("1250.00"))
        apps = migrate("0110_h0_schema")  # the reverse keeps the code in use
        assert list(apps.get_model("oilmill", "SianOperationCode").objects.filter(
            code__in=WAVE_H_CODES).values_list("code", flat=True)) == ["A1"]
        apps = migrate("0111_h0_seed_own_account_codes")  # forward again: A1 left alone
        assert apps.get_model("oilmill", "SianOperationCode").objects.filter(code__in=WAVE_H_CODES).count() == len(WAVE_H_CODES)

        apps = migrate("0112_h0_seed_thresholds_references")
        Threshold = apps.get_model("oilmill", "RegulatoryThreshold")
        assert Threshold.objects.filter(code__in=thresholds.WAVE_H_CODES).count() == 6
        assert apps.get_model("oilmill", "TaxLegalReference").objects.filter(concept="coop_ristorni_deduction").count() == 2
        apps = migrate("0111_h0_seed_own_account_codes")
        assert not apps.get_model("oilmill", "RegulatoryThreshold").objects.filter(code__in=thresholds.WAVE_H_CODES).exists()
        assert not apps.get_model("oilmill", "TaxLegalReference").objects.filter(concept="coop_ristorni_deduction").exists()

        apps.get_model("oilmill", "SianOperation").objects.filter(source_key="intake:110").delete()
        apps = migrate(BEFORE_WAVE_H)  # all the way back: the third-party partita keeps its customer
        assert not set(connection.introspection.table_names()) & WAVE_H_TABLES
        for table, columns in WAVE_H_COLUMNS.items():
            assert not table_columns(table) & columns, table
        assert apps.get_model("oilmill", "QueueTicket").objects.get(pk=old.pk).customer_id == customer.pk
        assert not apps.get_model("oilmill", "SianOperationCode").objects.filter(code__in=WAVE_H_CODES).exists()

        migrate(leaf)
        assert set(connection.introspection.table_names()) >= WAVE_H_TABLES
        for table, columns in WAVE_H_COLUMNS.items():
            assert table_columns(table) >= columns, table
        assert QueueTicket.objects.get(pk=old.pk).account == "third_party"
        policy = AdminPolicy.objects.get(pk=1)
        assert policy.sian_four_eyes is True  # the existing row kept its values and took the defaults
        for section, defaults in WAVE_H_POLICY_DEFAULTS.items():
            assert {field: getattr(policy, field) for field in defaults} == defaults, section
        assert SianOperationCode.objects.filter(code__in=WAVE_H_CODES).count() == len(WAVE_H_CODES)
    finally:
        migrate(leaf)  # the rest of the suite runs on the latest schema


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


@pytest.mark.django_db(transaction=True)
def test_the_purchases_migration_goes_back_to_0112_and_forward():
    leaf = leaf_migration()
    try:
        apps = migrate(BEFORE_WHP)
        assert not set(connection.introspection.table_names()) & WHP_TABLES
        for table, columns in WHP_COLUMNS.items():
            assert not table_columns(table) & columns, table
        customer = apps.get_model("oilmill", "Customer").objects.create(customer_number="M0114", full_name="Fornitore storico")
        apps = migrate("0114_whp_schema")
        assert set(connection.introspection.table_names()) >= WHP_TABLES
        campaign, _created = apps.get_model("oilmill", "Campaign").objects.get_or_create(
            label="2026/27", defaults={"start_date": TODAY.replace(month=7, day=1), "end_date": TODAY.replace(year=2027, month=6, day=30)})
        contract = apps.get_model("oilmill", "PurchaseContract").objects.create(
            counterparty_id=customer.pk, campaign_id=campaign.pk, year=2026, number=1, subject="olives", start_date=TODAY,
            end_date=TODAY.replace(year=2027), price_mode="per_kg_olives")
        with pytest.raises(RuntimeError, match="1 contratti di acquisto"):
            migrate(BEFORE_WHP)
        apps.get_model("oilmill", "PurchaseContract").objects.filter(pk=contract.pk).delete()
        apps = migrate(BEFORE_WHP)
        for table, columns in WHP_COLUMNS.items():
            assert not table_columns(table) & columns, table
        migrate(leaf)
        for table, columns in WHP_COLUMNS.items():
            assert table_columns(table) >= columns, table
        assert Customer.objects.filter(customer_number="M0114").exists()
    finally:
        migrate(leaf)
    assert Campaign.objects.exists() and NOW.year == 2026


BEFORE_WHC = "0120_whb_booking_requested_preferences"
WHC_TABLES = {"oilmill_member", "oilmill_membersharemovement", "oilmill_membercommitment", "oilmill_settlementplan",
              "oilmill_settlementpool", "oilmill_settlementline", "oilmill_membersettlement", "oilmill_ristorno",
              "oilmill_ristornoallocation"}
WHC_COLUMNS = {"oilmill_weighing": {"member_delivery"}, "oilmill_supplierpaymentallocation": {"member_settlement_id"},
               "oilmill_einvoiceline": {"member_allocation_id"}}


@pytest.mark.django_db(transaction=True)
def test_the_cooperative_migrations_go_back_to_0120_and_forward():
    leaf = leaf_migration()
    graph = MigrationExecutor(connection).loader.graph
    # the chain stays linear: WH-E's schema follows WH-C's last migration
    assert ("oilmill", "0124_whc_fix_seed_withholding") in graph.node_map[("oilmill", "0125_whe_labels_schema")].parents
    assert ("oilmill", "0122_whc_seed_member_series_withholding") in graph.node_map[("oilmill", "0123_whc_fix_schema")].parents
    try:
        apps = migrate(BEFORE_WHC)
        assert not set(connection.introspection.table_names()) & WHC_TABLES
        for table, columns in WHC_COLUMNS.items():
            assert not table_columns(table) & columns, table
        assert not apps.get_model("oilmill", "EInvoiceSeries").objects.filter(code="AS").exists()
        customer = apps.get_model("oilmill", "Customer").objects.create(customer_number="M0121", full_name="Socio storico")
        apps = migrate("0122_whc_seed_member_series_withholding")
        assert set(connection.introspection.table_names()) >= WHC_TABLES
        assert apps.get_model("oilmill", "EInvoiceSeries").objects.filter(code="AS").exists()
        apps.get_model("oilmill", "Member").objects.create(customer_id=customer.pk, number=1, admission_date=TODAY,
                                                         admission_resolution="Delibera n. 1")
        with pytest.raises(RuntimeError, match="1 soci"):
            migrate(BEFORE_WHC)
        apps.get_model("oilmill", "Member").objects.all().delete()
        migrate(BEFORE_WHC)
        for table, columns in WHC_COLUMNS.items():
            assert not table_columns(table) & columns, table
        migrate(leaf)
        for table, columns in WHC_COLUMNS.items():
            assert table_columns(table) >= columns, table
    finally:
        migrate(leaf)
    assert Member.objects.count() == 0


@pytest.mark.django_db(transaction=True)
def test_the_retail_migration_goes_back_and_forward_and_refuses_with_counter_sales():
    leaf = MigrationExecutor(connection).loader.graph.leaf_nodes("oilmill")[0][1]
    try:
        h.reseed()
        run, _fmt, article, _item = h.counter(units=5, kg="3.44")
        h.draft([line(run, article, 1)])
        with pytest.raises(RuntimeError, match="1 vendite al banco"):
            migrate("0126_whe_backfill_lot_cold_flags")
        RetailSale.objects.all().delete()
        apps = migrate("0126_whe_backfill_lot_cold_flags")
        assert "oilmill_retailsale" not in set(connection.introspection.table_names())
        assert not hasattr(apps.get_model("oilmill", "FinishedGoodsMovement"), "retail_sale")
        migrate(leaf)
        assert {"oilmill_retailsale", "oilmill_rtdailyclose", "oilmill_retailreturn"} <= set(connection.introspection.table_names())
    finally:
        migrate(leaf)


@pytest.fixture
def own_account_setup(monkeypatch):
    setup(monkeypatch)


MIGRATION_0130 = "0130_whp_fix_payment_allocation_bulk_sale"


@pytest.mark.usefixtures("own_account_setup")
@pytest.mark.django_db(transaction=True)
def test_migration_0130_goes_back_only_without_allocations_to_a_bulk_sale(monkeypatch):
    leaf = MigrationExecutor(connection).loader.graph.leaf_nodes("oilmill")[0][1]
    previous = importlib.import_module(f"oilmill.migrations.{MIGRATION_0130}").Migration.dependencies[0][1]
    try:
        setup(monkeypatch)
        sale, buyer = _sold("100.00")
        payment = _payment(buyer, "100.00")
        credits.allocate(payment.id, {"bulk_sale_id": sale.id, "amount": "100.00"}, actor=office())
        with pytest.raises(RuntimeError, match="1 imputazioni"):
            migrate(previous)
        PaymentAllocation.objects.all().delete()
        migrate(previous)
        with connection.cursor() as cursor:
            columns = {column.name for column in connection.introspection.get_table_description(cursor, "oilmill_paymentallocation")}
        assert "bulk_sale_id" not in columns
        migrate(leaf)
        assert Payment.objects.filter(pk=payment.pk).exists()
    finally:
        migrate(leaf)


RESEED = "0133_hfd_reseed_codes_references"


@pytest.mark.usefixtures("own_account_setup")
@pytest.mark.django_db(transaction=True)
def test_the_bulk_sale_policy_and_codes_migrations_go_back_and_forward():
    reseed = importlib.import_module(f"oilmill.migrations.{RESEED}")
    executor = MigrationExecutor(connection)
    leaf = executor.loader.graph.leaf_nodes("oilmill")
    try:
        # back to before the fix, a policy with "confirm" and the codes of 0111
        executor.migrate([("oilmill", "0130_whp_fix_payment_allocation_bulk_sale")])
        apps = executor.loader.project_state([("oilmill", "0130_whp_fix_payment_allocation_bulk_sale")]).apps
        apps.get_model("oilmill", "AdminPolicy").objects.update_or_create(pk=1, defaults={"bulk_sale_unclassified": "confirm"})
        own = importlib.import_module("oilmill.migrations.0111_h0_seed_own_account_codes")
        own.seed_codes(apps, None)
        code = apps.get_model("oilmill", "SianOperationCode")
        assert code.objects.get(code="S1", valid_from="2014-01-01").unit == "kg"
        # forward: the policy blocks, the codes take the units and the words of the guide
        executor = MigrationExecutor(connection)
        executor.migrate([("oilmill", RESEED)])
        apps = executor.loader.project_state([("oilmill", RESEED)]).apps
        assert apps.get_model("oilmill", "AdminPolicy").objects.get(pk=1).bulk_sale_unclassified == "block"
        code = apps.get_model("oilmill", "SianOperationCode")
        s1 = code.objects.get(code="S1", valid_from="2014-01-01")
        assert (s1.unit, s1.description) == ("kg_or_l", reseed.CODES["S1"][0])
        assert code.objects.get(code="A16", valid_from="2014-01-01").description == "Cambio origine/qualifica olive"
        # a code a superuser verified is left alone
        code.objects.filter(code="S2", valid_from="2014-01-01").update(verified=True, unit="kg", description="Verificato")
        reseed.reseed(apps, None)
        assert code.objects.get(code="S2", valid_from="2014-01-01").description == "Verificato"
        code.objects.filter(code="S2", valid_from="2014-01-01").update(verified=False)
        reseed.reseed(apps, None)
        # back: the units and the words of 0111 come back, the 4 characters of the unit fit again
        executor = MigrationExecutor(connection)
        executor.migrate([("oilmill", "0130_whp_fix_payment_allocation_bulk_sale")])
        apps = executor.loader.project_state([("oilmill", "0130_whp_fix_payment_allocation_bulk_sale")]).apps
        code = apps.get_model("oilmill", "SianOperationCode")
        s1 = code.objects.get(code="S1", valid_from="2014-01-01")
        assert (s1.unit, s1.description) == ("kg", "Vendita di olio sfuso a ditta italiana")
        reference = apps.get_model("oilmill", "TaxLegalReference").objects.filter(concept="agri_exemption", valid_from="2027-01-01").first()
        assert reference is None or (reference.verified, reference.source_url) == (False, "")
    finally:
        executor = MigrationExecutor(connection)
        executor.migrate(leaf)
    assert [value for value, _label in AdminPolicy._meta.get_field("bulk_sale_unclassified").choices] == ["block"]
