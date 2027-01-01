"""Migrations: moved from test_schema_own_account_cooperative_retail.py."""

from datetime import date

import pytest
from django.db import connection
from django.db.migrations.executor import MigrationExecutor

from oilmill.models import AdminPolicy, QueueTicket, SianOperationCode
from oilmill.services import thresholds
from oilmill.tests.test_schema_own_account_cooperative_retail import (
    WAVE_H_CODES,
    WAVE_H_POLICY_DEFAULTS,
    D,
)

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


def _migrate(target):
    MigrationExecutor(connection).migrate([("oilmill", target)])
    return MigrationExecutor(connection).loader.project_state([("oilmill", target)]).apps


def _leaf():
    return MigrationExecutor(connection).loader.graph.leaf_nodes("oilmill")[0][1]


def _columns(table):
    with connection.cursor() as cursor:
        return {column.name for column in connection.introspection.get_table_description(cursor, table)}


@pytest.mark.django_db(transaction=True)
def test_the_wave_h_migrations_go_back_to_0109_and_forward_with_their_seeds():
    leaf = _leaf()
    try:
        apps = _migrate(BEFORE_WAVE_H)
        assert not set(connection.introspection.table_names()) & WAVE_H_TABLES
        for table, columns in WAVE_H_COLUMNS.items():
            assert not _columns(table) & columns, table
        assert not apps.get_model("oilmill", "SianOperationCode").objects.filter(code__in=["A1", "B3", "S1"]).exists()
        customer = apps.get_model("oilmill", "Customer").objects.create(customer_number="M0110", full_name="Cliente storico")
        campaign, _ = apps.get_model("oilmill", "Campaign").objects.get_or_create(
            label="2026/27", defaults={"start_date": date(2026, 7, 1), "end_date": date(2027, 6, 30)})
        old = apps.get_model("oilmill", "QueueTicket").objects.create(customer_id=customer.pk, campaign_id=campaign.pk,
                                                                     queue_number=110, position=110, status="queued")
        apps.get_model("oilmill", "AdminPolicy").objects.update_or_create(pk=1, defaults={"sian_four_eyes": True})

        apps = _migrate("0110_h0_schema")  # schema only
        assert apps.get_model("oilmill", "QueueTicket").objects.get(pk=old.pk).account == "third_party"
        policy = apps.get_model("oilmill", "AdminPolicy").objects.get(pk=1)
        assert (policy.sian_four_eyes, policy.own_milling_codes, policy.cooperative_mode, policy.retail_void_roles) == (
            True, "b3", "off", "admins")
        assert not apps.get_model("oilmill", "SianOperationCode").objects.filter(code="A1").exists()
        own = apps.get_model("oilmill", "QueueTicket").objects.create(customer_id=None, account="own", campaign_id=campaign.pk,
                                                                     queue_number=111, position=111, status="queued")
        with pytest.raises(RuntimeError, match="partite conto proprio"):
            _migrate(BEFORE_WAVE_H)
        apps.get_model("oilmill", "QueueTicket").objects.filter(pk=own.pk).delete()

        apps = _migrate("0111_h0_seed_own_account_codes")
        Code = apps.get_model("oilmill", "SianOperationCode")
        assert set(Code.objects.filter(code__in=WAVE_H_CODES).values_list("code", flat=True)) == WAVE_H_CODES
        apps.get_model("oilmill", "SianOperation").objects.create(
            code_id=Code.objects.get(code="A1").pk, source_key="intake:110", operation_date=date(2026, 11, 26),
            campaign_id=campaign.pk, due_date=date(2026, 12, 2), customer_id=customer.pk, is_third_party=False,
            olives_kg=D("1250.00"))
        apps = _migrate("0110_h0_schema")  # the reverse keeps the code in use
        assert list(apps.get_model("oilmill", "SianOperationCode").objects.filter(
            code__in=WAVE_H_CODES).values_list("code", flat=True)) == ["A1"]
        apps = _migrate("0111_h0_seed_own_account_codes")  # forward again: A1 left alone
        assert apps.get_model("oilmill", "SianOperationCode").objects.filter(code__in=WAVE_H_CODES).count() == len(WAVE_H_CODES)

        apps = _migrate("0112_h0_seed_thresholds_references")
        Threshold = apps.get_model("oilmill", "RegulatoryThreshold")
        assert Threshold.objects.filter(code__in=thresholds.WAVE_H_CODES).count() == 6
        assert apps.get_model("oilmill", "TaxLegalReference").objects.filter(concept="coop_ristorni_deduction").count() == 2
        apps = _migrate("0111_h0_seed_own_account_codes")
        assert not apps.get_model("oilmill", "RegulatoryThreshold").objects.filter(code__in=thresholds.WAVE_H_CODES).exists()
        assert not apps.get_model("oilmill", "TaxLegalReference").objects.filter(concept="coop_ristorni_deduction").exists()

        apps.get_model("oilmill", "SianOperation").objects.filter(source_key="intake:110").delete()
        apps = _migrate(BEFORE_WAVE_H)  # all the way back: the third-party partita keeps its customer
        assert not set(connection.introspection.table_names()) & WAVE_H_TABLES
        for table, columns in WAVE_H_COLUMNS.items():
            assert not _columns(table) & columns, table
        assert apps.get_model("oilmill", "QueueTicket").objects.get(pk=old.pk).customer_id == customer.pk
        assert not apps.get_model("oilmill", "SianOperationCode").objects.filter(code__in=WAVE_H_CODES).exists()

        _migrate(leaf)
        assert set(connection.introspection.table_names()) >= WAVE_H_TABLES
        for table, columns in WAVE_H_COLUMNS.items():
            assert _columns(table) >= columns, table
        assert QueueTicket.objects.get(pk=old.pk).account == "third_party"
        policy = AdminPolicy.objects.get(pk=1)
        assert policy.sian_four_eyes is True  # the existing row kept its values and took the defaults
        for section, defaults in WAVE_H_POLICY_DEFAULTS.items():
            assert {field: getattr(policy, field) for field in defaults} == defaults, section
        assert SianOperationCode.objects.filter(code__in=WAVE_H_CODES).count() == len(WAVE_H_CODES)
    finally:
        _migrate(leaf)  # the rest of the suite runs on the latest schema
