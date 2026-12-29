"""Brute-force protection of the password login (security review A1)."""

import json
from io import StringIO

import pytest
from django.core.cache import cache
from django.core.management import call_command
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


@override_settings(LOGIN_MAX_FAILURES=3, LOGIN_MAX_FAILURES_TOTAL=5)
def test_distributed_guessing_locks_the_username_from_any_ip(client):
    victim = UserFactory(role=UserProfile.ROLE_ADMIN)
    bystander = UserFactory(role=UserProfile.ROLE_OFFICE)

    for n in range(5):
        assert _login(client, victim.username, f"guess-{n}", REMOTE_ADDR=f"10.0.1.{n}").status_code == 401

    assert _login(client, victim.username, PASSWORD, REMOTE_ADDR="10.0.2.1").status_code == 429  # even the right one
    assert _login(client, bystander.username, PASSWORD).status_code == 200  # other accounts unaffected

    call_command("unlock_login", victim.username, stdout=StringIO())
    assert _login(client, victim.username, PASSWORD, REMOTE_ADDR="10.0.2.1").status_code == 200


@override_settings(LOGIN_MAX_FAILURES=3, LOGIN_MAX_FAILURES_TOTAL=50)
def test_one_attacker_ip_cannot_lock_the_real_user_out(client):
    # Security review: 10 wrong passwords every 15 minutes kept any account locked forever.
    victim = UserFactory(role=UserProfile.ROLE_ADMIN)
    for n in range(5):
        _login(client, victim.username, f"guess-{n}", REMOTE_ADDR="10.6.6.6")
    assert _login(client, victim.username, PASSWORD, REMOTE_ADDR="10.6.6.6").status_code == 429
    assert _login(client, victim.username, PASSWORD, REMOTE_ADDR="10.0.0.20").status_code == 200  # the real user


@override_settings(LOGIN_MAX_FAILURES=3)
def test_unicode_and_case_variants_share_the_failure_budget(client, django_user_model):
    # The admin form normalises usernames (NFKC): "𝐛𝐨𝐬𝐬" logged in as "boss" with a fresh budget.
    _staff(django_user_model, "boss", UserProfile.ROLE_SUPERUSER)
    for variant in ("boss", "BOSS", "ｂｏｓｓ"):
        _login(client, variant, "guess")
    assert _admin_login(client, "𝐛𝐨𝐬𝐬", PASSWORD).status_code == 429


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
    assert _login(client, root.username, "wrong").status_code == 403  # superuser names do not leak either
    assert _login(client, root.username, PASSWORD).status_code == 200  # break-glass


def test_createsuperuser_accounts_keep_the_break_glass_login(client, django_user_model, sso_only):
    # README: the first account is made with createsuperuser, whose profile role is "viewer".
    django_user_model.objects.create_superuser("rescue", "rescue@example.com", PASSWORD)
    assert _login(client, "rescue", PASSWORD).status_code == 200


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
    wrong = _admin_login(client, "manager", "wrong-password")
    wrong_superuser = _admin_login(client, "boss", "wrong-password")
    for page in (refused, wrong, wrong_superuser):  # same answer: no password or name oracle
        assert page.status_code == 200 and "solo tramite SSO" in page.content.decode()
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
    assert broken.add("key", 1, 10) is None  # unknown: a slot is not granted without the cache that counts it
    assert broken.incr("key") == 0
    assert broken.delete("key") is False


def test_the_address_lookup_has_no_slot_when_redis_is_down():
    from oilmill.views.reference import _nominatim_slot

    with override_settings(CACHES=UNREACHABLE_REDIS):
        assert _nominatim_slot() is None


def test_login_keeps_working_when_redis_is_down(client):
    # CLAUDE.md: an unreachable Redis must never cause a 500.
    user = UserFactory(role=UserProfile.ROLE_OFFICE)
    with override_settings(CACHES=UNREACHABLE_REDIS):
        assert _login(client, user.username, "wrong").status_code == 401
        assert _login(client, user.username, PASSWORD).status_code == 200


@override_settings(LOGIN_MAX_FAILURES=3, LOGIN_MAX_FAILURES_TOTAL=50)
def test_refused_attempts_do_not_extend_the_lock(client):
    # D19 review: every refused attempt was counted (and extended the TTL): one request every
    # few minutes kept an account locked for ever.
    from oilmill.throttling import failures

    user = UserFactory(role=UserProfile.ROLE_OFFICE)
    for n in range(3):
        _login(client, user.username, f"guess-{n}")
    for _ in range(5):
        assert _login(client, user.username, PASSWORD).status_code == 429
    assert failures(user.username, "127.0.0.1") == (3, 3)  # the refusals were not counted


def test_refusing_a_non_superuser_still_spends_a_password_hash(client, sso_only, monkeypatch):
    calls = []
    monkeypatch.setattr("oilmill.views.auth.spend_password_check_time", lambda password: calls.append(password))
    office = UserFactory(role=UserProfile.ROLE_OFFICE)
    assert _login(client, office.username, "a-guess").status_code == 403
    assert calls == ["a-guess"]


@override_settings(LOGIN_MAX_FAILURES=1, LOGIN_MAX_FAILURES_TOTAL=50)
def test_every_refused_login_has_its_code(client):
    user = UserFactory(role=UserProfile.ROLE_OFFICE)
    missing = _login(client, "", "")
    wrong = _login(client, user.username, "sbagliata")
    locked = _login(client, user.username, "sbagliata")
    assert [(r.status_code, r.json()["code"]) for r in (missing, wrong, locked)] == [
        (400, "credentials_required"), (401, "invalid_credentials"), (429, "too_many_attempts")]


def test_the_sso_only_refusal_has_its_code(client, sso_only):
    response = _login(client, UserFactory(role=UserProfile.ROLE_OFFICE).username, PASSWORD)
    assert (response.status_code, response.json()["code"]) == (403, "sso_only")


def test_the_login_and_the_first_user_take_json_only(client):
    from urllib.parse import urlencode

    from django.contrib.auth import get_user_model

    # a form of another site logs the browser in only if the login reads urlencoded or multipart bodies
    user = UserFactory(role=UserProfile.ROLE_OFFICE)
    user.set_password(PASSWORD)
    user.save()
    credentials = {"username": user.username, "password": PASSWORD}
    for body, content_type in ((urlencode(credentials), "application/x-www-form-urlencoded"),
                               (credentials, None)):  # the test client's default: multipart
        kwargs = {"content_type": content_type} if content_type else {}
        refused = client.post(LOGIN_URL, body, **kwargs)
        assert (refused.status_code, refused.json()["code"]) == (415, "unsupported_media_type")
        assert client.get("/api/v1/auth/state/").json()["authenticated"] is False
    assert _login(client, user.username, PASSWORD).status_code == 200

    get_user_model().objects.all().delete()
    first = {"setup_code": "0000-0000-0000", "username": "titolare", "password": "Frantoio-2026!"}
    refused = client.post("/api/v1/auth/bootstrap-first-user/", urlencode(first),
                          content_type="application/x-www-form-urlencoded")
    assert (refused.status_code, refused.json()["code"]) == (415, "unsupported_media_type")
    assert not get_user_model().objects.exists()
