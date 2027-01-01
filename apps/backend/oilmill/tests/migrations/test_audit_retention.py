"""Migrations: moved from test_audit_retention.py."""

import pytest

from oilmill.tests.migrations.helpers import leaf_migration, migrate

pytestmark = pytest.mark.django_db
SCHEMA = "0137_audit_retention_class"
DATA = "0138_audit_retention_data"
ORIGIN = "0134_app_brand_colors"


@pytest.mark.django_db(transaction=True)
def test_the_data_migration_brings_30_days_to_400_and_classifies_the_existing_events():
    leaf = leaf_migration()
    try:
        apps = migrate(SCHEMA)
        config_model, event_model = apps.get_model("oilmill", "AppConfiguration"), apps.get_model("oilmill", "AuditEvent")
        config_model.objects.all().delete()
        config_model.objects.create(audit_history_days=30)
        move = event_model.objects.create(event_type="queue.updated", payload={})
        confirmation = event_model.objects.create(event_type="sian.confirmed", payload={})

        apps = migrate(DATA)
        assert apps.get_model("oilmill", "AppConfiguration").objects.get().audit_history_days == 400
        classes = dict(apps.get_model("oilmill", "AuditEvent").objects.values_list("id", "retention_class"))
        assert (classes[move.pk], classes[confirmation.pk]) == ("technical", "regulatory")

        apps = migrate(ORIGIN)  # reversible down to the schema before
        assert apps.get_model("oilmill", "AppConfiguration").objects.get().audit_history_days == 400
    finally:
        migrate(leaf)


@pytest.mark.django_db(transaction=True)
def test_a_retention_chosen_by_the_owner_is_left_as_it_is():
    leaf = leaf_migration()
    try:
        apps = migrate(SCHEMA)
        config_model = apps.get_model("oilmill", "AppConfiguration")
        config_model.objects.all().delete()
        config_model.objects.create(audit_history_days=90)
        apps = migrate(DATA)
        assert apps.get_model("oilmill", "AppConfiguration").objects.get().audit_history_days == 90
    finally:
        migrate(leaf)
