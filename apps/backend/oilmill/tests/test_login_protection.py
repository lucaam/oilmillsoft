"""Brute-force protection of the password login (security review A1)."""

import json

import pytest
from django.core.cache import cache
from django.test import override_settings

from oilmill.models import AppConfiguration, UserProfile
from oilmill.tests.factories import UserFactory
from oilmill.throttling import LoginRateThrottle

pytestmark = pytest.mark.django_db
LOGIN_URL = "/api/v1/auth/login/"
PASSWORD = "Password123!"


@pytest.fixture(autouse=True)
def _clean_cache():
    cache.clear()
    yield
    cache.clear()


def _login(client, username, password, **extra):
    return client.post(LOGIN_URL, json.dumps({"username": username, "password": password}), content_type="application/json", **extra)


def test_an_open_session_is_still_throttled_on_login(client, monkeypatch):
    # AnonRateThrottle skipped authenticated requests: the shared tablet could brute-force.
    monkeypatch.setattr(LoginRateThrottle, "rate", "3/min", raising=False)
    victim = UserFactory(role=UserProfile.ROLE_ADMIN)
    client.force_login(UserFactory(role=UserProfile.ROLE_TABLET))

    statuses = [_login(client, victim.username, f"guess-{n}").status_code for n in range(4)]

    assert statuses == [401, 401, 401, 429]


def test_rotating_x_forwarded_for_does_not_reset_the_limit(client, monkeypatch):
    monkeypatch.setattr(LoginRateThrottle, "rate", "3/min", raising=False)
    victim = UserFactory(role=UserProfile.ROLE_ADMIN)

    statuses = [
        _login(client, victim.username, f"guess-{n}", HTTP_X_FORWARDED_FOR=f"10.0.0.{n}").status_code for n in range(4)
    ]

    assert statuses == [401, 401, 401, 429]


@override_settings(LOGIN_MAX_FAILURES=3)
def test_wrong_passwords_lock_the_username_whatever_the_client_ip(client):
    victim = UserFactory(role=UserProfile.ROLE_ADMIN)
    bystander = UserFactory(role=UserProfile.ROLE_OFFICE)

    for n in range(3):
        assert _login(client, victim.username, f"guess-{n}", REMOTE_ADDR=f"10.0.1.{n}").status_code == 401

    assert _login(client, victim.username, PASSWORD, REMOTE_ADDR="10.0.2.1").status_code == 429  # even the right one
    assert _login(client, bystander.username, PASSWORD).status_code == 200  # other accounts unaffected


@override_settings(LOGIN_MAX_FAILURES=3)
def test_a_successful_login_clears_the_failures(client):
    user = UserFactory(role=UserProfile.ROLE_OFFICE)
    for n in range(2):
        assert _login(client, user.username, f"typo-{n}").status_code == 401
    assert _login(client, user.username, PASSWORD).status_code == 200
    for n in range(2):
        assert _login(client, user.username, f"typo-{n}").status_code == 401
    assert _login(client, user.username, PASSWORD).status_code == 200


@pytest.fixture
def sso_only():
    config = AppConfiguration.get_current()
    config.oidc_enabled = True
    config.oidc_allow_local_login = False
    config.save()
    with override_settings(OIDC_ENABLED=True):
        yield


def test_sso_only_answers_the_same_for_right_and_wrong_passwords(client, sso_only):
    # The policy was checked after authenticate(): 403 meant "right password", 401 "wrong".
    office = UserFactory(role=UserProfile.ROLE_OFFICE)
    root = UserFactory(role=UserProfile.ROLE_SUPERUSER)

    assert _login(client, office.username, "wrong").status_code == 403
    assert _login(client, office.username, PASSWORD).status_code == 403
    assert _login(client, "nobody", "wrong").status_code == 403
    assert _login(client, root.username, PASSWORD).status_code == 200  # break-glass


def _staff(django_user_model, username, role):
    user = django_user_model.objects.create_user(username, f"{username}@example.com", PASSWORD, is_staff=True)
    UserProfile.objects.filter(user=user).update(role=role)
    if role == UserProfile.ROLE_SUPERUSER:
        django_user_model.objects.filter(pk=user.pk).update(is_superuser=True)
    return user


def _admin_login(client, username, password):
    return client.post("/admin/login/", {"username": username, "password": password, "next": "/admin/"})


def test_the_django_admin_login_is_throttled(client, django_user_model, monkeypatch):
    monkeypatch.setattr(LoginRateThrottle, "rate", "2/min", raising=False)
    _staff(django_user_model, "boss", UserProfile.ROLE_SUPERUSER)

    statuses = [_admin_login(client, "boss", f"guess-{n}").status_code for n in range(3)]

    assert statuses == [200, 200, 429]  # 200 = form re-rendered with the error


@override_settings(LOGIN_MAX_FAILURES=2)
def test_admin_and_api_logins_share_the_failure_counter(client, django_user_model):
    _staff(django_user_model, "boss", UserProfile.ROLE_SUPERUSER)
    assert _admin_login(client, "boss", "guess-1").status_code == 200
    assert _login(client, "boss", "guess-2").status_code == 401
    assert _admin_login(client, "boss", PASSWORD).status_code == 429


def test_the_django_admin_login_still_works(client, django_user_model):
    _staff(django_user_model, "boss", UserProfile.ROLE_SUPERUSER)
    response = _admin_login(client, "boss", PASSWORD)
    assert response.status_code == 302
    assert client.get("/admin/").status_code == 200


def test_the_django_admin_login_applies_the_sso_only_policy(client, django_user_model, sso_only):
    _staff(django_user_model, "manager", UserProfile.ROLE_ADMIN)
    _staff(django_user_model, "boss", UserProfile.ROLE_SUPERUSER)

    refused = _admin_login(client, "manager", PASSWORD)
    assert refused.status_code == 200 and "SSO" in refused.content.decode()
    assert client.get("/admin/").status_code == 302  # not logged in: redirected to the login
    assert _admin_login(client, "boss", PASSWORD).status_code == 302


UNREACHABLE_REDIS = {
    "default": {
        "BACKEND": "oilmill.cache.FailOpenRedisCache",
        "LOCATION": "redis://127.0.0.1:1/0",
        "OPTIONS": {"socket_connect_timeout": 0.2, "socket_timeout": 0.2},
    }
}


def test_the_cache_fails_open_when_redis_is_down():
    from oilmill.cache import FailOpenRedisCache

    broken = FailOpenRedisCache(UNREACHABLE_REDIS["default"]["LOCATION"], UNREACHABLE_REDIS["default"])
    assert broken.get("key", "default") == "default"
    assert broken.set("key", 1, 10) is None
    assert broken.add("key", 1, 10) is False
    assert broken.incr("key") == 0
    assert broken.delete("key") is False


def test_login_keeps_working_when_redis_is_down(client):
    # CLAUDE.md: an unreachable Redis must never cause a 500.
    user = UserFactory(role=UserProfile.ROLE_OFFICE)
    with override_settings(CACHES=UNREACHABLE_REDIS):
        assert _login(client, user.username, "wrong").status_code == 401
        assert _login(client, user.username, PASSWORD).status_code == 200
