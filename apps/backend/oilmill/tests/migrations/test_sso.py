"""Migrations: moved from test_sso.py."""

import pytest
from django.core.cache import cache
from django.db import connection
from django.db.migrations.executor import MigrationExecutor

from oilmill.models import AppConfiguration, SSOIdentity
from oilmill.tests import sso_fake_provider as fake
from oilmill.tests.factories import UserFactory

pytestmark = pytest.mark.django_db


@pytest.fixture(autouse=True)
def _clean_cache():
    cache.clear()  # discovery and JWKS are cached
    yield
    cache.clear()


def _columns(table):
    with connection.cursor() as cursor:
        return {column.name for column in connection.introspection.get_table_description(cursor, table)}


@pytest.mark.django_db(transaction=True)
def test_migration_0057_goes_back_and_forward():
    leaf = MigrationExecutor(connection).loader.graph.leaf_nodes("oilmill")[0]
    SSOIdentity.objects.create(user=UserFactory(), issuer=fake.ISSUER, subject="p-10")
    try:
        executor = MigrationExecutor(connection)
        executor.migrate([("oilmill", "0056_seed_notification_templates")])
        assert "oilmill_ssoidentity" not in connection.introspection.table_names()
        assert "oidc_subject" in _columns("oilmill_userprofile")
        assert {"oidc_sync_endpoint", "oidc_sync_auth_token", "oidc_existing_user_policy"} <= _columns("oilmill_appconfiguration")
        assert "oidc_default_role" not in _columns("oilmill_appconfiguration")
        old_apps = executor.loader.project_state([("oilmill", "0056_seed_notification_templates")]).apps
        old_config = old_apps.get_model("oilmill", "AppConfiguration").objects.create()
        assert (old_config.oidc_existing_user_policy, old_config.oidc_sync_endpoint) == ("link_confirm", "")

        MigrationExecutor(connection).migrate([leaf])
        assert "oilmill_ssoidentity" in connection.introspection.table_names()
        assert "oidc_subject" not in _columns("oilmill_userprofile")
        assert "oidc_default_role" in _columns("oilmill_appconfiguration")
        assert not {"oidc_sync_endpoint", "oidc_sync_auth_token", "oidc_existing_user_policy"} & _columns("oilmill_appconfiguration")
        assert AppConfiguration.objects.get(pk=old_config.pk).oidc_default_role == ""  # db_default
    finally:
        MigrationExecutor(connection).migrate([leaf])
