"""Migrations: moved from test_own_account_edits_bulk_sales.py."""

import importlib

import pytest
from django.db import connection
from django.db.migrations.executor import MigrationExecutor

from oilmill.models import Payment, PaymentAllocation
from oilmill.services import credits
from oilmill.tests.own_account_helpers import office, setup
from oilmill.tests.test_own_account_edits_bulk_sales import _payment, _sold

pytestmark = pytest.mark.django_db


@pytest.fixture(autouse=True)
def _setup(monkeypatch):
    setup(monkeypatch)


MIGRATION_0130 = "0130_whp_fix_payment_allocation_bulk_sale"


def _migrate(target):
    MigrationExecutor(connection).migrate([("oilmill", target)])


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
            _migrate(previous)
        PaymentAllocation.objects.all().delete()
        _migrate(previous)
        with connection.cursor() as cursor:
            columns = {column.name for column in connection.introspection.get_table_description(cursor, "oilmill_paymentallocation")}
        assert "bulk_sale_id" not in columns
        _migrate(leaf)
        assert Payment.objects.filter(pk=payment.pk).exists()
    finally:
        _migrate(leaf)
