"""Migrations: moved from test_cooperative_races.py."""

import pytest
from django.db import connection
from django.db.migrations.executor import MigrationExecutor

from oilmill.models import Member
from oilmill.tests.cooperative_helpers import TODAY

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
