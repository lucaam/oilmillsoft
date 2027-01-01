"""Migrations: moved from test_purchases_races.py."""

import pytest
from django.db import connection
from django.db.migrations.executor import MigrationExecutor

from oilmill.models import Campaign, Customer
from oilmill.tests.own_account_helpers import NOW, TODAY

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
