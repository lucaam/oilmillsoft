"""The migrations of the accounts, the settings and the audit, back and forward: the notification
preferences (0047, 0146), the SSO identities (0057), the brand colours (0134), the audit retention
(0137-0138), the switch of the web push (0157)."""

import importlib

import pytest
from django.core.cache import cache
from django.db import connection
from django.db.migrations.executor import MigrationExecutor

from oilmill.device_auth import issue_device_token
from oilmill.models import AppConfiguration, SSOIdentity, UserProfile
from oilmill.tests import sso_fake_provider as fake
from oilmill.tests.factories import UserFactory
from oilmill.tests.migrations.helpers import leaf_migration, migrate, table_columns
from oilmill.tests.test_brand_colors import FIELDS

migration = importlib.import_module("oilmill.migrations.0047_default_notification_preferences")


def _historical_apps():
    # historical models (as a migration gets them), of the schema the test database has: the
    # 0047 state still names columns that later migrations dropped (oidc_subject, 0057), and
    # the function reads only the role and the preferences
    executor = MigrationExecutor(connection)
    return executor.loader.project_state(executor.loader.graph.leaf_nodes("oilmill")).apps


@pytest.mark.django_db
def test_empty_preferences_get_the_role_defaults_chosen_ones_and_devices_stay():
    empty = UserFactory(role=UserProfile.ROLE_OFFICE)
    UserProfile.objects.filter(user=empty).update(notification_preferences=[])
    chosen = UserFactory(role=UserProfile.ROLE_OFFICE)
    UserProfile.objects.filter(user=chosen).update(notification_preferences=["queue.updated"])
    device = issue_device_token("scale", "s" * 32, allowed_sources=["scale_device"]).user
    UserProfile.objects.filter(user=device).update(notification_preferences=[])

    migration.fill_empty_preferences(_historical_apps(), None)

    assert UserProfile.objects.get(user=empty).notification_preferences == migration.DEFAULTS["office"]
    assert UserProfile.objects.get(user=chosen).notification_preferences == ["queue.updated"]
    assert UserProfile.objects.get(user=device).notification_preferences == []


@pytest.fixture
def clean_cache():
    cache.clear()  # discovery and JWKS are cached
    yield
    cache.clear()


@pytest.mark.usefixtures("clean_cache")
@pytest.mark.django_db(transaction=True)
def test_migration_0057_goes_back_and_forward():
    leaf = MigrationExecutor(connection).loader.graph.leaf_nodes("oilmill")[0]
    SSOIdentity.objects.create(user=UserFactory(), issuer=fake.ISSUER, subject="p-10")
    try:
        executor = MigrationExecutor(connection)
        executor.migrate([("oilmill", "0056_seed_notification_templates")])
        assert "oilmill_ssoidentity" not in connection.introspection.table_names()
        assert "oidc_subject" in table_columns("oilmill_userprofile")
        assert {"oidc_sync_endpoint", "oidc_sync_auth_token", "oidc_existing_user_policy"} <= table_columns("oilmill_appconfiguration")
        assert "oidc_default_role" not in table_columns("oilmill_appconfiguration")
        old_apps = executor.loader.project_state([("oilmill", "0056_seed_notification_templates")]).apps
        old_config = old_apps.get_model("oilmill", "AppConfiguration").objects.create()
        assert (old_config.oidc_existing_user_policy, old_config.oidc_sync_endpoint) == ("link_confirm", "")

        MigrationExecutor(connection).migrate([leaf])
        assert "oilmill_ssoidentity" in connection.introspection.table_names()
        assert "oidc_subject" not in table_columns("oilmill_userprofile")
        assert "oidc_default_role" in table_columns("oilmill_appconfiguration")
        assert not {"oidc_sync_endpoint", "oidc_sync_auth_token", "oidc_existing_user_policy"} & table_columns("oilmill_appconfiguration")
        assert AppConfiguration.objects.get(pk=old_config.pk).oidc_default_role == ""  # db_default
    finally:
        MigrationExecutor(connection).migrate([leaf])


@pytest.mark.django_db(transaction=True)
def test_0134_goes_back_to_0133_and_gives_the_existing_row_empty_colours():
    executor = MigrationExecutor(connection)
    leaf = executor.loader.graph.leaf_nodes("oilmill")
    try:
        executor.migrate([("oilmill", "0133_hfd_reseed_codes_references")])
        assert not set(FIELDS) & table_columns("oilmill_appconfiguration")
        old = executor.loader.project_state([("oilmill", "0133_hfd_reseed_codes_references")]).apps
        row = old.get_model("oilmill", "AppConfiguration").objects.create(mill_name="Frantoio storico")

        executor = MigrationExecutor(connection)
        executor.migrate([("oilmill", "0134_app_brand_colors")])
        assert set(FIELDS) <= table_columns("oilmill_appconfiguration")
        new = executor.loader.project_state([("oilmill", "0134_app_brand_colors")]).apps
        migrated = new.get_model("oilmill", "AppConfiguration").objects.get(pk=row.pk)
        assert {field: getattr(migrated, field) for field in FIELDS} == dict.fromkeys(FIELDS, "")
    finally:
        executor = MigrationExecutor(connection)
        executor.migrate(leaf)  # the rest of the suite runs on the latest schema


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


PUSH_PREFERENCES_BEFORE = [("oilmill", "0145_app_yield_warning_bounds")]
PUSH_PREFERENCES_AFTER = [("oilmill", "0146_push_prefs_existing_accounts")]
OLD_TABLET = ["customer.created", "weighing.created", "weighing.updated"]
OLD_FORKLIFT = ["weighing.created", "weighing.updated"]
QUEUE = ["queue.created", "queue.updated"]
ACCOUNTS = {
    # username: (role, preferences before, preferences after 0146)
    "m0146-tablet-default": ("tablet", OLD_TABLET, OLD_TABLET + QUEUE),
    "m0146-forklift-default": ("forklift", list(reversed(OLD_FORKLIFT)), OLD_FORKLIFT + QUEUE),
    "m0146-tablet-chosen": ("tablet", ["weighing.created"], ["weighing.created"]),
    "m0146-tablet-all-off": ("tablet", [], []),
    "m0146-forklift-has-queue": ("forklift", OLD_FORKLIFT + ["queue.updated"], OLD_FORKLIFT + ["queue.updated"]),
    "m0146-office": ("office", OLD_FORKLIFT, OLD_FORKLIFT),
    "m0146-viewer": ("viewer", [], []),
}


def _preferences(apps):
    profiles = apps.get_model("oilmill", "UserProfile").objects.filter(user__username__in=ACCOUNTS)
    return {profile.user.username: profile.notification_preferences for profile in profiles.select_related("user")}


@pytest.mark.django_db(transaction=True)
def test_only_the_untouched_old_defaults_get_the_queue_and_the_migration_goes_back():
    executor = MigrationExecutor(connection)
    leaf = executor.loader.graph.leaf_nodes("oilmill")
    try:
        executor.migrate(PUSH_PREFERENCES_BEFORE)
        old = executor.loader.project_state(PUSH_PREFERENCES_BEFORE).apps
        User, UserProfile = old.get_model("auth", "User"), old.get_model("oilmill", "UserProfile")
        for username, (role, before, _after) in ACCOUNTS.items():
            UserProfile.objects.create(user=User.objects.create(username=username), role=role, notification_preferences=before)

        executor = MigrationExecutor(connection)
        executor.migrate(PUSH_PREFERENCES_AFTER)
        assert _preferences(executor.loader.project_state(PUSH_PREFERENCES_AFTER).apps) == {name: after for name, (_r, _b, after) in ACCOUNTS.items()}

        executor = MigrationExecutor(connection)
        executor.migrate(PUSH_PREFERENCES_BEFORE)
        restored = _preferences(executor.loader.project_state(PUSH_PREFERENCES_BEFORE).apps)
        assert restored["m0146-tablet-default"] == OLD_TABLET
        assert restored["m0146-forklift-default"] == OLD_FORKLIFT
        # the lists the migration did not touch are the same as before it
        for username in ("m0146-tablet-chosen", "m0146-tablet-all-off", "m0146-forklift-has-queue", "m0146-office", "m0146-viewer"):
            assert restored[username] == ACCOUNTS[username][1]
    finally:
        executor = MigrationExecutor(connection)
        executor.migrate(leaf)  # the rest of the suite runs on the latest schema


PUSH_SWITCH_BEFORE = [("oilmill", "0156_audit_queue_partita_number")]
PUSH_SWITCH_AFTER = [("oilmill", "0157_admin_policy_push_enabled")]


@pytest.mark.django_db(transaction=True)
def test_the_existing_row_gets_the_switch_on_and_the_migration_goes_back():
    executor = MigrationExecutor(connection)
    leaf = executor.loader.graph.leaf_nodes("oilmill")
    try:
        executor.migrate(PUSH_SWITCH_BEFORE)
        assert "push_enabled" not in table_columns("oilmill_adminpolicy")
        old = executor.loader.project_state(PUSH_SWITCH_BEFORE).apps
        old.get_model("oilmill", "AdminPolicy").objects.update_or_create(
            pk=1, defaults={"push_staff_events": True, "staff_digest_enabled": False},
        )

        executor = MigrationExecutor(connection)
        executor.migrate(PUSH_SWITCH_AFTER)
        policy = executor.loader.project_state(PUSH_SWITCH_AFTER).apps.get_model("oilmill", "AdminPolicy").objects.get(pk=1)
        assert (policy.push_enabled, policy.push_staff_events, policy.staff_digest_enabled) == (True, True, False)
        with connection.cursor() as cursor:  # the database default, for a row inserted by SQL
            cursor.execute("SELECT column_default FROM information_schema.columns "
                           "WHERE table_name = 'oilmill_adminpolicy' AND column_name = 'push_enabled'")
            assert cursor.fetchone()[0] == "true"

        executor = MigrationExecutor(connection)
        executor.migrate(PUSH_SWITCH_BEFORE)
        assert "push_enabled" not in table_columns("oilmill_adminpolicy")
        restored = executor.loader.project_state(PUSH_SWITCH_BEFORE).apps.get_model("oilmill", "AdminPolicy").objects.get(pk=1)
        assert (restored.push_staff_events, restored.staff_digest_enabled) == (True, False)
    finally:
        executor = MigrationExecutor(connection)
        executor.migrate(leaf)  # the rest of the suite runs on the latest schema
