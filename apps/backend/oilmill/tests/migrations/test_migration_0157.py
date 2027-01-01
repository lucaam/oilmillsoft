"""Migration 0157: the general switch of the web push. The existing policy row gets it on (the
database default, no data migration) and keeps its other values; the reverse drops the column."""

import pytest
from django.db import connection
from django.db.migrations.executor import MigrationExecutor

BEFORE = [("oilmill", "0156_audit_queue_partita_number")]

AFTER = [("oilmill", "0157_admin_policy_push_enabled")]


def _columns():
    with connection.cursor() as cursor:
        return {column.name for column in connection.introspection.get_table_description(cursor, "oilmill_adminpolicy")}


@pytest.mark.django_db(transaction=True)
def test_the_existing_row_gets_the_switch_on_and_the_migration_goes_back():
    executor = MigrationExecutor(connection)
    leaf = executor.loader.graph.leaf_nodes("oilmill")
    try:
        executor.migrate(BEFORE)
        assert "push_enabled" not in _columns()
        old = executor.loader.project_state(BEFORE).apps
        old.get_model("oilmill", "AdminPolicy").objects.update_or_create(
            pk=1, defaults={"push_staff_events": True, "staff_digest_enabled": False},
        )

        executor = MigrationExecutor(connection)
        executor.migrate(AFTER)
        policy = executor.loader.project_state(AFTER).apps.get_model("oilmill", "AdminPolicy").objects.get(pk=1)
        assert (policy.push_enabled, policy.push_staff_events, policy.staff_digest_enabled) == (True, True, False)
        with connection.cursor() as cursor:  # the database default, for a row inserted by SQL
            cursor.execute("SELECT column_default FROM information_schema.columns "
                           "WHERE table_name = 'oilmill_adminpolicy' AND column_name = 'push_enabled'")
            assert cursor.fetchone()[0] == "true"

        executor = MigrationExecutor(connection)
        executor.migrate(BEFORE)
        assert "push_enabled" not in _columns()
        restored = executor.loader.project_state(BEFORE).apps.get_model("oilmill", "AdminPolicy").objects.get(pk=1)
        assert (restored.push_staff_events, restored.staff_digest_enabled) == (True, False)
    finally:
        executor = MigrationExecutor(connection)
        executor.migrate(leaf)  # the rest of the suite runs on the latest schema
