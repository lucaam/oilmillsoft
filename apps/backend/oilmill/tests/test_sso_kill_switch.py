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
]
LOGIN_STEPS = OIDC_ENDPOINTS[:5]


@pytest.fixture
def config_with_sso():
    config = AppConfiguration.get_current()
    config.oidc_enabled = True
    config.oidc_provider_url = "https://idp.example.com/realms/oilmill"
    config.oidc_client_id = "oilmill"
    config.oidc_client_secret = "secret"
    config.save()
    return config


@pytest.mark.parametrize("logged_in", [False, True], ids=["anonymous", "superuser"])
@pytest.mark.parametrize("method,url", OIDC_ENDPOINTS)
def test_oidc_endpoints_are_hidden_when_sso_is_off(client, settings, config_with_sso, method, url, logged_in):
    settings.OIDC_ENABLED = False
    if logged_in:
        client.force_login(UserFactory(role=UserProfile.ROLE_SUPERUSER))
    assert getattr(client, method)(url).status_code == 404


@pytest.mark.parametrize("method,url", LOGIN_STEPS)
def test_the_login_steps_are_hidden_while_sso_is_off_in_the_settings(client, settings, config_with_sso, method, url):
    settings.OIDC_ENABLED = True
    AppConfiguration.objects.update(oidc_enabled=False)
    assert getattr(client, method)(url).status_code == 404


def test_auth_state_reports_sso_off_even_if_configured(client, settings, config_with_sso):
    settings.OIDC_ENABLED = False
    assert client.get("/api/v1/auth/state/").json()["oidc_enabled"] is False
    client.force_login(UserFactory(role=UserProfile.ROLE_SUPERUSER))
    assert client.get("/api/v1/auth/state/").json()["user"]["sso_available"] is False


def test_the_role_sync_task_its_schedule_and_its_endpoint_are_gone(client, settings, config_with_sso):
    # roles are refreshed at every login (services.sso); the old task rewrote them from a
    # username-derived "sub" and could reactivate accounts and grant superuser (audit S7)
    import config.settings as base_settings
    from oilmill import tasks

    assert not hasattr(tasks, "sync_oidc_groups")
    assert not any("oidc" in entry["task"] for entry in base_settings.CELERY_BEAT_SCHEDULE.values())
    settings.OIDC_ENABLED = True
    client.force_login(UserFactory(role=UserProfile.ROLE_SUPERUSER))
    assert client.post("/api/v1/app-settings/sync/").status_code == 404
