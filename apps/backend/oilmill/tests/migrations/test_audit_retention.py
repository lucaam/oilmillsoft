"""Migrations: moved from test_audit_retention.py."""

import pytest
from django.db import connection
from django.db.migrations.executor import MigrationExecutor

pytestmark = pytest.mark.django_db

SCHEMA = [("oilmill", "0137_audit_retention_class")]

DATA = [("oilmill", "0138_audit_retention_data")]

ORIGIN = [("oilmill", "0134_app_brand_colors")]


def _migrate(targets):
    MigrationExecutor(connection).migrate(targets)
    return MigrationExecutor(connection).loader.project_state(targets).apps


@pytest.mark.django_db(transaction=True)
def test_the_data_migration_brings_30_days_to_400_and_classifies_the_existing_events():
    leaf = MigrationExecutor(connection).loader.graph.leaf_nodes("oilmill")
    try:
        apps = _migrate(SCHEMA)
        config_model, event_model = apps.get_model("oilmill", "AppConfiguration"), apps.get_model("oilmill", "AuditEvent")
        config_model.objects.all().delete()
        config_model.objects.create(audit_history_days=30)
        move = event_model.objects.create(event_type="queue.updated", payload={})
        confirmation = event_model.objects.create(event_type="sian.confirmed", payload={})

        apps = _migrate(DATA)
        assert apps.get_model("oilmill", "AppConfiguration").objects.get().audit_history_days == 400
        classes = dict(apps.get_model("oilmill", "AuditEvent").objects.values_list("id", "retention_class"))
        assert (classes[move.pk], classes[confirmation.pk]) == ("technical", "regulatory")

        apps = _migrate(ORIGIN)  # reversible down to the schema before
        assert apps.get_model("oilmill", "AppConfiguration").objects.get().audit_history_days == 400
    finally:
        _migrate(leaf)


@pytest.mark.django_db(transaction=True)
def test_a_retention_chosen_by_the_owner_is_left_as_it_is():
    leaf = MigrationExecutor(connection).loader.graph.leaf_nodes("oilmill")
    try:
        apps = _migrate(SCHEMA)
        config_model = apps.get_model("oilmill", "AppConfiguration")
        config_model.objects.all().delete()
        config_model.objects.create(audit_history_days=90)
        apps = _migrate(DATA)
        assert apps.get_model("oilmill", "AppConfiguration").objects.get().audit_history_days == 90
    finally:
        _migrate(leaf)
