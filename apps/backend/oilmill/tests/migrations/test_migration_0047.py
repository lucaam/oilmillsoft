"""Migrations: moved from test_migration_0047.py."""

import importlib

import pytest
from django.db import connection
from django.db.migrations.executor import MigrationExecutor

from oilmill.device_auth import issue_device_token
from oilmill.models import UserProfile
from oilmill.tests.factories import UserFactory

pytestmark = pytest.mark.django_db

migration = importlib.import_module("oilmill.migrations.0047_default_notification_preferences")


def _historical_apps():
    # historical models (as a migration gets them), of the schema the test database has: the
    # 0047 state still names columns that later migrations dropped (oidc_subject, 0057), and
    # the function reads only the role and the preferences
    executor = MigrationExecutor(connection)
    return executor.loader.project_state(executor.loader.graph.leaf_nodes("oilmill")).apps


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
