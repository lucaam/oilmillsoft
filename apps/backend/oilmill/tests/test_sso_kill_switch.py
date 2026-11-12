import json

import pytest

from oilmill.models import AppConfiguration, UserProfile
from oilmill.tests.factories import UserFactory

pytestmark = pytest.mark.django_db

OIDC_ENDPOINTS = [
    ("get", "/api/v1/auth/oidc/login/"),
    ("get", "/api/v1/auth/oidc/callback/"),
    ("get", "/api/v1/auth/oidc/pending-link/"),
    ("post", "/api/v1/auth/oidc/confirm-link/"),
    ("post", "/api/v1/auth/oidc/reject-link/"),
    ("post", "/api/v1/auth/oidc/discover/"),
    ("post", "/api/v1/app-settings/sync/"),
]


@pytest.fixture
def config_with_sso():
    config = AppConfiguration.get_current()
    config.oidc_enabled = True
    config.oidc_provider_url = "https://idp.example.com/.well-known/openid-configuration"
    config.save()
    return config


@pytest.mark.parametrize("method,url", OIDC_ENDPOINTS)
def test_oidc_endpoints_are_hidden_when_sso_is_off(client, settings, config_with_sso, method, url):
    settings.OIDC_ENABLED = False
    client.force_login(UserFactory(role=UserProfile.ROLE_SUPERUSER))
    assert getattr(client, method)(url).status_code == 404


def test_auth_state_reports_sso_off_even_if_configured(client, settings, config_with_sso):
    settings.OIDC_ENABLED = False
    assert client.get("/api/v1/auth/state/").json()["oidc_enabled"] is False
    client.force_login(UserFactory(role=UserProfile.ROLE_SUPERUSER))
    assert client.get("/api/v1/auth/state/").json()["user"]["sso_available"] is False


def test_role_sync_can_be_triggered_only_by_superusers(client, settings, config_with_sso, monkeypatch):
    settings.OIDC_ENABLED = True

    class FakeResult:
        id = "task-1"

    monkeypatch.setattr("oilmill.views.oidc_views.sync_oidc_groups.delay", lambda: FakeResult())
    client.force_login(UserFactory(role=UserProfile.ROLE_OFFICE))
    assert client.post("/api/v1/app-settings/sync/").status_code == 403
    client.force_login(UserFactory(role=UserProfile.ROLE_SUPERUSER))
    response = client.post("/api/v1/app-settings/sync/")
    assert response.status_code == 200
    assert json.loads(response.content)["status"] == "scheduled"


def test_sync_task_does_nothing_when_sso_is_off(settings):
    from oilmill.tasks import sync_oidc_groups

    settings.OIDC_ENABLED = False
    assert sync_oidc_groups() == {"status": "disabled"}


def test_beat_schedule_has_no_role_sync_when_sso_is_off():
    import config.settings as base_settings

    assert base_settings.OIDC_ENABLED is False  # default for this installation
    assert "sync-oidc-groups" not in base_settings.CELERY_BEAT_SCHEDULE
