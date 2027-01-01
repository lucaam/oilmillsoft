"""Migration 0058: ``version`` on customers, weighings and millings, and the idempotency keys.
Schema only: ``db_default`` gives the existing rows version 1, and it goes back to 0057."""

import pytest
from django.db import connection
from django.db.migrations.executor import MigrationExecutor
from django.utils import timezone

BEFORE = [("oilmill", "0057_sso_identity")]

AFTER = [("oilmill", "0058_versions_and_idempotency")]


def _tables():
    return set(connection.introspection.table_names())


def _columns(table):
    with connection.cursor() as cursor:
        return {column.name for column in connection.introspection.get_table_description(cursor, table)}


@pytest.mark.django_db(transaction=True)
def test_existing_rows_get_version_one_and_the_migration_goes_back():
    executor = MigrationExecutor(connection)
    leaf = executor.loader.graph.leaf_nodes("oilmill")
    try:
        executor.migrate(BEFORE)
        assert "version" not in _columns("oilmill_customer")
        assert "oilmill_idempotencykey" not in _tables()
        old = executor.loader.project_state(BEFORE).apps
        customer = old.get_model("oilmill", "Customer").objects.create(customer_number="M0058", full_name="Cliente storico")
        weighing = old.get_model("oilmill", "Weighing").objects.create(
            customer_id=customer.pk, source="legacy", occurred_at=timezone.now(), net_kg="100.000", raw={},
        )

        executor = MigrationExecutor(connection)
        executor.migrate(AFTER)
        new = executor.loader.project_state(AFTER).apps
        assert new.get_model("oilmill", "Customer").objects.get(pk=customer.pk).version == 1
        assert new.get_model("oilmill", "Weighing").objects.get(pk=weighing.pk).version == 1
        assert {"version"} <= _columns("oilmill_millingbatch")
        assert "oilmill_idempotencykey" in _tables()
    finally:
        executor = MigrationExecutor(connection)
        executor.migrate(leaf)  # the rest of the suite runs on the latest schema
