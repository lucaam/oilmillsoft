"""Migration 0146: the tablet and forklift accounts that still have the old default preferences get the
queue's pushes; any other list stays; the reverse restores the old default."""

import pytest
from django.db import connection
from django.db.migrations.executor import MigrationExecutor

BEFORE = [("oilmill", "0145_app_yield_warning_bounds")]

AFTER = [("oilmill", "0146_push_prefs_existing_accounts")]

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
        executor.migrate(BEFORE)
        old = executor.loader.project_state(BEFORE).apps
        User, UserProfile = old.get_model("auth", "User"), old.get_model("oilmill", "UserProfile")
        for username, (role, before, _after) in ACCOUNTS.items():
            UserProfile.objects.create(user=User.objects.create(username=username), role=role, notification_preferences=before)

        executor = MigrationExecutor(connection)
        executor.migrate(AFTER)
        assert _preferences(executor.loader.project_state(AFTER).apps) == {name: after for name, (_r, _b, after) in ACCOUNTS.items()}

        executor = MigrationExecutor(connection)
        executor.migrate(BEFORE)
        restored = _preferences(executor.loader.project_state(BEFORE).apps)
        assert restored["m0146-tablet-default"] == OLD_TABLET
        assert restored["m0146-forklift-default"] == OLD_FORKLIFT
        # the lists the migration did not touch are the same as before it
        for username in ("m0146-tablet-chosen", "m0146-tablet-all-off", "m0146-forklift-has-queue", "m0146-office", "m0146-viewer"):
            assert restored[username] == ACCOUNTS[username][1]
    finally:
        executor = MigrationExecutor(connection)
        executor.migrate(leaf)  # the rest of the suite runs on the latest schema
