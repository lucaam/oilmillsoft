"""SSO on authlib (services.sso) against a fake provider: no network (sso_fake_provider)."""

import json
import logging
import time
from datetime import timedelta
from io import StringIO
from urllib.parse import parse_qs, urlsplit

import pytest
import requests
from django.contrib.auth import get_user_model
from django.core.cache import cache
from django.core.management import call_command
from django.core.management.base import CommandError
from django.db import connection
from django.db.migrations.executor import MigrationExecutor
from django.test import Client, override_settings
from django.utils import timezone
from joserfc.jwk import OctKey

from oilmill.models import AppConfiguration, AuditEvent, SSOIdentity, UserProfile
from oilmill.services import sso
from oilmill.tests import sso_fake_provider as fake
from oilmill.tests.factories import UserFactory

pytestmark = pytest.mark.django_db
User = get_user_model()

LOGIN = "/api/v1/auth/oidc/login/"
CALLBACK = "/api/v1/auth/oidc/callback/"
PENDING = "/api/v1/auth/oidc/pending-link/"
CONFIRM = "/api/v1/auth/oidc/confirm-link/"
REJECT = "/api/v1/auth/oidc/reject-link/"
DISCOVER = "/api/v1/auth/oidc/discover/"
PASSWORD = "Password123!"  # UserFactory's
ROLE_MAP = {
    "superuser": ["oilmill-superuser"],
    "admin": ["oilmill-admin"],
    "office": ["oilmill-office"],
    "tablet": ["oilmill-tablet"],
    "forklift": ["oilmill-forklift"],
    "viewer": ["oilmill-viewer"],
}
AUDIT_KEYS = {"issuer", "identity_id", "role", "previous_role", "user_created", "linked", "outcome", "role_kept", "reason"}


def _configure(issuer=fake.ISSUER, **fields):
    config = AppConfiguration.get_current()
    config.oidc_enabled = True
    config.oidc_provider_url = issuer
    config.oidc_client_id = fake.CLIENT_ID
    config.oidc_client_secret = fake.CLIENT_SECRET
    config.oidc_callback_url = ""
    config.oidc_scopes = "openid email profile groups"
    config.oidc_group_attribute = "groups"
    config.oidc_role_map = ROLE_MAP
    config.oidc_default_role = ""
    config.oidc_auto_create_users = True
    config.oidc_allow_local_login = True
    for name, value in fields.items():
        setattr(config, name, value)
    config.save()
    return config


@pytest.fixture(autouse=True)
def _clean_cache():
    cache.clear()  # discovery and JWKS are cached
    yield
    cache.clear()


@pytest.fixture
def provider(monkeypatch, settings):
    settings.OIDC_ENABLED = True
    settings.OIDC_BACKCHANNEL_URL = ""
    idp = fake.FakeProvider()
    idp.install(monkeypatch)
    _configure()
    return idp


def start(client):
    response = client.get(LOGIN)
    assert response.status_code == 302, response.content
    return response["Location"]


def sso_login(client, provider, **identity):
    code, state = provider.authorize(start(client), **identity)
    return client.get(CALLBACK, {"code": code, "state": state})


def username_of(client):
    data = client.get("/api/v1/auth/state/").json()
    return data["user"]["username"] if data["authenticated"] else None


def assert_refused(response, code):
    assert response.status_code == 302
    assert response["Location"] == f"/?sso_error={code}"
    assert code in sso.MESSAGES


def confirm(client, password):
    return client.post(CONFIRM, json.dumps({"password": password}), content_type="application/json")


def assert_no_personal_data(*names):
    for event in AuditEvent.objects.filter(event_type__startswith="sso."):
        assert set(event.payload) <= AUDIT_KEYS | {"changed"}, event.payload
        text = json.dumps(event.payload)
        for name in names:
            assert name not in text, (name, event.event_type)


# ── happy path ──────────────────────────────────────────────────────────────────────────


def test_a_new_person_gets_an_account_with_the_groups_role_and_is_logged_in(client, provider):
    response = sso_login(
        client, provider, sub="mario-1", email="mario@example.test", groups=["oilmill-office"],
        preferred_username="mario.rossi", name="Mario Rossi",
    )

    assert response.status_code == 302 and response["Location"] == "/"
    user = User.objects.get(username="mario.rossi")
    assert (user.email, user.first_name, user.last_name) == ("mario@example.test", "Mario", "Rossi")
    assert not user.has_usable_password()  # SSO only, no password to guess
    assert (user.is_staff, user.is_superuser) == (False, False)
    assert UserProfile.objects.get(user=user).role == UserProfile.ROLE_OFFICE
    identity = SSOIdentity.objects.get(user=user)
    assert (identity.issuer, identity.subject) == (fake.ISSUER, "mario-1")
    assert identity.last_login_at is not None
    assert username_of(client) == "mario.rossi"
    event = AuditEvent.objects.get(event_type="sso.login")
    assert event.actor == user and event.target_id == str(user.pk)
    assert event.payload == {
        "issuer": fake.ISSUER, "identity_id": identity.pk, "role": "office", "previous_role": "viewer",
        "user_created": True, "linked": False, "outcome": "ok",
    }
    assert_no_personal_data("mario", "Mario", "Rossi", "mario-1")


def test_the_authorization_request_has_state_nonce_and_a_pkce_s256_challenge(client, provider):
    first = parse_qs(urlsplit(start(client)).query)
    second = parse_qs(urlsplit(start(client)).query)

    for query in (first, second):
        assert query["response_type"] == ["code"]
        assert query["client_id"] == [fake.CLIENT_ID]
        assert query["redirect_uri"] == ["http://testserver/api/v1/auth/oidc/callback/"]
        assert query["scope"][0].split() == ["openid", "email", "profile", "groups"]
        assert query["code_challenge_method"] == ["S256"]
        assert len(query["state"][0]) >= 20 and len(query["nonce"][0]) >= 20
    for name in ("state", "nonce", "code_challenge"):
        assert first[name] != second[name]


def test_the_code_is_exchanged_with_the_pkce_verifier(client, provider):
    assert sso_login(client, provider)["Location"] == "/"  # the fake refuses a wrong verifier
    [(_, _, body)] = provider.token_requests()
    assert "code_verifier" in parse_qs(body)
    assert "client_secret" not in parse_qs(body)  # HTTP Basic, not in the form


def test_openid_is_always_requested(client, provider):
    _configure(oidc_scopes="email groups")
    assert "openid" in parse_qs(urlsplit(start(client)).query)["scope"][0].split()


def test_the_role_follows_the_groups_at_every_login(provider):
    assert sso_login(Client(), provider, sub="p-1", groups=["oilmill-office"])["Location"] == "/"
    accounts = User.objects.count()

    browser = Client()
    assert sso_login(browser, provider, sub="p-1", groups=["oilmill-tablet"])["Location"] == "/"

    assert User.objects.count() == accounts  # the same account
    profile = UserProfile.objects.get(user__sso_identities__subject="p-1")
    assert profile.role == UserProfile.ROLE_TABLET
    login = AuditEvent.objects.filter(event_type="sso.login").order_by("id").last()
    assert (login.payload["previous_role"], login.payload["role"], login.payload["user_created"]) == ("office", "tablet", False)


def test_the_page_after_login_is_a_path_of_the_app(client, provider):
    _configure(oidc_login_redirect_url="/queue")
    assert sso_login(client, provider)["Location"] == "/queue"
    AppConfiguration.objects.update(oidc_login_redirect_url="https://evil.example/")  # written behind the API's back
    assert sso_login(Client(), provider, sub="p-2", email="anna@example.test")["Location"] == "/"


def test_username_clashes_get_a_suffix_and_never_reuse_the_account(client, provider):
    local = UserFactory(username="mario", email="someone-else@example.test")

    sso_login(client, provider, sub="p-3", preferred_username="mario", email="mario@example.test")

    assert username_of(client) == "mario-2"
    assert not SSOIdentity.objects.filter(user=local).exists()


# ── state, nonce and the ID token ───────────────────────────────────────────────────────


def test_a_callback_without_state_is_refused_before_any_token_request(client, provider):
    code, _ = provider.authorize(start(client))
    assert_refused(client.get(CALLBACK, {"code": code}), "state_invalid")
    assert provider.token_requests() == []
    assert username_of(client) is None


def test_a_callback_with_a_state_this_browser_never_got_is_refused(client, provider):
    code, _ = provider.authorize(start(client))
    assert_refused(client.get(CALLBACK, {"code": code, "state": "forged-state"}), "state_invalid")
    assert provider.token_requests() == []


def test_a_state_is_spent_by_its_first_callback(client, provider):
    code, state = provider.authorize(start(client))
    assert client.get(CALLBACK, {"code": code, "state": state})["Location"] == "/"

    assert_refused(client.get(CALLBACK, {"code": code, "state": state}), "state_invalid")
    assert len(provider.token_requests()) == 1


def test_login_csrf_a_login_started_in_another_browser_is_refused(provider):
    attacker, victim = Client(), Client()
    code, state = provider.authorize(start(attacker), sub="attacker")

    assert_refused(victim.get(CALLBACK, {"code": code, "state": state}), "state_invalid")
    assert username_of(victim) is None
    assert provider.token_requests() == []


def test_an_expired_state_is_refused_before_any_token_request(client, provider, monkeypatch):
    code, state = provider.authorize(start(client))
    later = time.time() + sso.STATE_TTL_SECONDS + 1
    monkeypatch.setattr(sso.time, "time", lambda: later)

    assert_refused(client.get(CALLBACK, {"code": code, "state": state}), "state_invalid")

    assert provider.token_requests() == []
    assert not [key for key in client.session.keys() if key.startswith("_state_")]  # spent


def test_a_cancelled_login_spends_the_state(client, provider):
    _, state = provider.authorize(start(client))
    assert_refused(client.get(CALLBACK, {"error": "access_denied", "state": state}), "provider_error")
    assert not [key for key in client.session.keys() if key.startswith("_state_")]


@pytest.mark.parametrize(
    "override",
    [
        pytest.param({"nonce": "another-nonce"}, id="bad-nonce"),
        pytest.param({"nonce": None}, id="no-nonce"),
        pytest.param({"aud": "another-client"}, id="wrong-aud"),
        pytest.param({"aud": ["another-client"], "azp": fake.CLIENT_ID}, id="aud-confusion"),
        pytest.param({"iss": "https://evil.example.test/realms/oilmill"}, id="wrong-iss"),
        pytest.param({"exp": int(time.time()) - 3600, "iat": int(time.time()) - 7200}, id="expired"),
        pytest.param({"iat": int(time.time()) + 3600}, id="issued-in-the-future"),
        pytest.param({"sub": None}, id="no-sub"),
    ],
)
def test_an_id_token_failing_a_check_is_refused(client, provider, override):
    provider.claim_overrides = override
    assert_refused(sso_login(client, provider), "token_invalid")
    assert username_of(client) is None
    assert not SSOIdentity.objects.exists() and not User.objects.filter(email="mario@example.test").exists()


def test_an_id_token_signed_with_another_key_is_refused(client, provider):
    provider.signing_key = fake.FORGERY_KEY  # same kid, different key
    assert_refused(sso_login(client, provider), "token_invalid")


def test_an_hmac_token_is_refused_by_the_algorithm_allow_list(client, provider, monkeypatch):
    # the worst case: the provider advertises HS256 and its JWKS holds the matching oct key,
    # so the token's signature itself is valid; only the allow-list stands in the way
    hmac_key = OctKey.import_key(fake.CLIENT_SECRET, parameters={"kid": "hmac-key"})
    provider.extra_keys = [hmac_key.as_dict(private=True)]
    provider.algorithms = ["RS256", "HS256"]
    provider.signing_key = hmac_key
    provider.id_token_header = {"alg": "HS256"}
    warnings = []
    monkeypatch.setattr(sso.logger, "warning", lambda message, *args: warnings.append(message % args))

    assert_refused(sso_login(client, provider), "token_invalid")
    assert warnings == ["SSO ID token refused (UnsupportedAlgorithmError)"]

    # control: with HS256 in the allow-list the very same kind of token is accepted
    monkeypatch.setattr(sso, "ASYMMETRIC_ALGORITHMS", (*sso.ASYMMETRIC_ALGORITHMS, "HS256"))
    cache.clear()  # the discovery cached the filtered algorithms
    assert sso_login(Client(), provider)["Location"] == "/"


def test_a_token_response_without_an_id_token_is_refused(client, provider):
    provider.token_overrides = {"id_token": None}
    assert_refused(sso_login(client, provider), "token_invalid")
    assert username_of(client) is None


def test_the_refusals_are_audited_without_personal_data(client, provider):
    provider.claim_overrides = {"aud": "another-client"}
    sso_login(client, provider, email="anna@example.test", name="Anna Verdi")

    refusal = AuditEvent.objects.get(event_type="sso.refused")
    assert refusal.payload == {"issuer": fake.ISSUER, "reason": "token_invalid", "outcome": "refused"}
    assert refusal.actor is None and refusal.actor_type == AuditEvent.ACTOR_ANONYMOUS
    assert_no_personal_data("anna", "Anna", "Verdi")


# ── provider errors: a code for the client, the details for the log ─────────────────────


def test_an_unreachable_provider_is_reported_without_details(client, provider):
    provider.failures["/.well-known/openid-configuration"] = requests.ConnectionError("SECRET-DETAIL")
    response = client.get(LOGIN)
    assert response["Location"] == "/?sso_error=provider_unreachable"
    assert "SECRET" not in response.content.decode()


def test_a_failing_token_endpoint_is_reported_without_details(client, provider):
    provider.failures["/token"] = (500, b"<html>Traceback: SECRET-DETAIL</html>")
    response = sso_login(client, provider)
    assert response.status_code == 302 and response["Location"].startswith("/?sso_error=")
    assert "SECRET" not in response["Location"] + response.content.decode()
    assert response["Location"].split("=")[1] in sso.MESSAGES


def test_a_refused_code_is_reported_without_details(client, provider):
    location = start(client)
    _, state = provider.authorize(location)
    assert_refused(client.get(CALLBACK, {"code": "not-issued", "state": state}), "provider_error")


def test_a_discovery_document_for_another_issuer_is_refused(client, provider, monkeypatch):
    monkeypatch.setattr(provider, "discovery", lambda: {**fake.FakeProvider.discovery(provider), "issuer": "https://evil.example.test"})
    assert client.get(LOGIN)["Location"] == "/?sso_error=not_configured"


def test_an_incomplete_configuration_never_reaches_the_provider(client, provider):
    _configure(oidc_client_secret="")
    assert client.get(LOGIN)["Location"] == "/?sso_error=not_configured"
    assert provider.requests == []


@pytest.fixture
def sso_log(caplog):
    caplog.set_level(logging.INFO, logger="oilmill.services.sso")
    return caplog


def test_the_error_named_by_the_callback_cannot_forge_a_log_line(client, provider, sso_log):
    _, state = provider.authorize(start(client))
    forged = "access_denied\n2026-12-30 10:00:00 ERROR oilmill forged"
    assert_refused(client.get(CALLBACK, {"error": forged, "state": state}), "provider_error")
    messages = [record.getMessage() for record in sso_log.records]
    assert any("access_denied" in message for message in messages)
    assert not any("\n" in message for message in messages)


def test_the_error_named_by_the_token_endpoint_cannot_forge_a_log_line(client, provider, sso_log):
    provider.failures["/token"] = (400, {"error": "invalid_grant\n2026-12-30 10:00:00 ERROR oilmill forged"})
    assert_refused(sso_login(client, provider), "provider_error")
    messages = [record.getMessage() for record in sso_log.records]
    assert any("invalid_grant" in message for message in messages)
    assert not any("\n" in message for message in messages)


@pytest.mark.parametrize(
    "provider_url",
    [
        pytest.param(f"{fake.ISSUER}?next=/admin", id="query"),
        pytest.param(f"{fake.ISSUER}/admin#", id="fragment"),
        pytest.param(f"{fake.ISSUER}/x\n2026-12-30 ERROR forged", id="line-break"),
    ],
)
def test_discovery_goes_only_to_an_issuer_without_query_fragment_or_control_characters(client, provider, provider_url, sso_log):
    client.force_login(UserFactory(role=UserProfile.ROLE_SUPERUSER))
    response = client.post(DISCOVER, json.dumps({"provider_url": provider_url}), content_type="application/json")
    assert (response.status_code, response.json()["code"]) == (400, "not_configured")
    assert provider.requests == []
    assert not any("\n" in record.getMessage() for record in sso_log.records)


def test_discovery_never_follows_a_redirect(client, settings, monkeypatch):
    """Without the fake provider, which answers Session.send: requests' own redirect handling runs."""
    settings.OIDC_ENABLED, settings.OIDC_BACKCHANNEL_URL = True, ""
    _configure()
    discovery_url = f"{fake.ISSUER}/.well-known/openid-configuration"
    sent = []

    def adapter_send(adapter, request, **kwargs):
        sent.append(request.url)
        response = requests.Response()
        response.url, response.request, response._content = request.url, request, b""
        response.status_code = 302 if request.url == discovery_url else 404
        response.headers["Location"] = "https://internal.example.test/metadata"
        return response

    monkeypatch.setattr(requests.adapters.HTTPAdapter, "send", adapter_send)
    client.force_login(UserFactory(role=UserProfile.ROLE_SUPERUSER))
    response = client.post(DISCOVER, json.dumps({"provider_url": fake.ISSUER}), content_type="application/json")
    assert (response.status_code, response.json()["code"]) == (400, "not_configured")
    assert sent == [discovery_url]


def test_a_discovery_that_is_not_json_is_a_provider_error(client, settings, monkeypatch):
    """requests' JSONDecodeError is also a RequestException: the order of the handlers decides the code."""
    settings.OIDC_ENABLED, settings.OIDC_BACKCHANNEL_URL = True, ""
    _configure()

    def adapter_send(adapter, request, **kwargs):
        response = requests.Response()
        response.url, response.request, response._content = request.url, request, b"<html>not json</html>"
        response.status_code = 200
        return response

    monkeypatch.setattr(requests.adapters.HTTPAdapter, "send", adapter_send)
    client.force_login(UserFactory(role=UserProfile.ROLE_SUPERUSER))
    response = client.post(DISCOVER, json.dumps({"provider_url": fake.ISSUER}), content_type="application/json")
    assert (response.status_code, response.json()["code"]) == (400, "provider_error")


# ── userinfo and the back-channel ───────────────────────────────────────────────────────


def test_userinfo_fills_the_groups_the_id_token_lacks(client, provider):
    provider.omit_from_id_token = {"groups"}
    assert sso_login(client, provider, groups=["oilmill-tablet"])["Location"] == "/"
    assert UserProfile.objects.get(user__username=username_of(client)).role == UserProfile.ROLE_TABLET


def test_userinfo_of_another_subject_is_refused(client, provider):
    provider.omit_from_id_token = {"groups"}
    provider.userinfo_overrides = {"sub": "somebody-else"}
    assert_refused(sso_login(client, provider), "token_invalid")


def test_userinfo_never_overrides_the_id_token(client, provider):
    provider.userinfo_overrides = {"groups": ["oilmill-superuser"]}
    provider.omit_from_id_token = {"email"}  # userinfo is asked for the email only
    sso_login(client, provider, groups=["oilmill-viewer"])
    assert UserProfile.objects.get(user__username=username_of(client)).role == UserProfile.ROLE_VIEWER


def test_the_backchannel_carries_the_backends_calls_and_iss_stays_public(client, settings, monkeypatch):
    settings.OIDC_ENABLED = True
    settings.DEBUG = True  # development only
    settings.OIDC_BACKCHANNEL_URL = "http://sso:5556/dex"
    idp = fake.FakeProvider("http://localhost:5556/dex", backchannel_base="http://sso:5556/dex")
    idp.install(monkeypatch)
    _configure(issuer="http://localhost:5556/dex")

    location = start(client)
    assert location.startswith("http://localhost:5556/dex/auth?")  # the browser's address
    code, state = idp.authorize(location)
    assert client.get(CALLBACK, {"code": code, "state": state})["Location"] == "/"
    assert {url for _, url, _ in idp.requests} >= {
        "http://sso:5556/dex/.well-known/openid-configuration", "http://sso:5556/dex/token", "http://sso:5556/dex/keys",
    }
    assert SSOIdentity.objects.get().issuer == "http://localhost:5556/dex"

    idp.claim_overrides = {"iss": "http://sso:5556/dex"}  # the internal address is not the issuer
    assert_refused(sso_login(Client(), idp, sub="p-9"), "token_invalid")


def test_the_backchannel_is_refused_with_debug_off(client, provider, settings, monkeypatch):
    settings.DEBUG = False
    settings.OIDC_BACKCHANNEL_URL = "http://idp-internal.example.test/realms/oilmill"
    errors = []
    monkeypatch.setattr(sso.logger, "error", lambda message, *args: errors.append(message % args))

    assert sso_login(client, provider)["Location"] == "/"

    assert provider.requests and all(url.startswith(fake.ISSUER) for _, url, _ in provider.requests)
    assert any("OILMILL_OIDC_BACKCHANNEL_URL" in error for error in errors)


@pytest.mark.parametrize(
    "issuer,allowed",
    [
        ("http://sso.lan.example/dex", False),
        ("http://127.0.0.1:5556/dex", True),  # loopback
        ("http://localhost:5556/dex", True),
        ("https://sso.lan.example/dex", True),
    ],
)
def test_with_debug_off_the_provider_must_be_https(client, settings, monkeypatch, issuer, allowed):
    settings.OIDC_ENABLED, settings.DEBUG, settings.OIDC_ALLOW_INSECURE_ISSUER = True, False, False
    idp = fake.FakeProvider(issuer)
    idp.install(monkeypatch)
    _configure(issuer=issuer)

    location = client.get(LOGIN)["Location"]

    if allowed:
        assert location.startswith(f"{issuer}/auth?")
    else:
        assert location == "/?sso_error=insecure_provider"
        assert idp.requests == []  # not even the discovery went out in clear


def test_a_plain_http_provider_needs_the_explicit_opt_in(client, settings, monkeypatch):
    settings.OIDC_ENABLED, settings.DEBUG, settings.OIDC_ALLOW_INSECURE_ISSUER = True, False, True
    idp = fake.FakeProvider("http://sso.lan.example/dex")
    idp.install(monkeypatch)
    _configure(issuer="http://sso.lan.example/dex")
    assert sso_login(client, idp)["Location"] == "/"


def test_an_https_provider_advertising_http_endpoints_is_refused(client, provider, monkeypatch):
    discovery = {**fake.FakeProvider.discovery(provider), "token_endpoint": "http://idp.example.test/realms/oilmill/token"}
    monkeypatch.setattr(provider, "discovery", lambda: discovery)
    assert client.get(LOGIN)["Location"] == "/?sso_error=insecure_provider"


# ── accounts: disabled, unmapped, existing ──────────────────────────────────────────────


def test_a_disabled_account_is_never_reactivated_or_logged_in(client, provider):
    user = UserFactory(role=UserProfile.ROLE_OFFICE)
    SSOIdentity.objects.create(user=user, issuer=fake.ISSUER, subject="p-4")
    User.objects.filter(pk=user.pk).update(is_active=False)

    assert_refused(sso_login(client, provider, sub="p-4", groups=["oilmill-admin"]), "account_disabled")

    user.refresh_from_db()
    assert user.is_active is False
    assert UserProfile.objects.get(user=user).role == UserProfile.ROLE_OFFICE  # the groups were not applied
    assert username_of(client) is None
    assert AuditEvent.objects.get(event_type="sso.refused").target_id == str(user.pk)


def test_a_disabled_account_is_named_only_after_its_password(client, provider):
    disabled = UserFactory(email="mario@example.test")
    User.objects.filter(pk=disabled.pk).update(is_active=False)
    accounts = User.objects.count()

    # the callback answers exactly as for an active account: the link page
    assert sso_login(client, provider, email="mario@example.test")["Location"] == "/confirm-oidc-link"
    assert client.get(PENDING).json() == {"pending": True}
    wrong = confirm(client, "not-the-password")
    assert (wrong.status_code, wrong.json()["code"]) == (400, "wrong_password")

    right = confirm(client, PASSWORD)  # proved: now the person may learn it
    assert (right.status_code, right.json()["code"]) == (400, "account_disabled")

    assert username_of(client) is None
    assert User.objects.get(pk=disabled.pk).is_active is False
    assert not SSOIdentity.objects.exists() and User.objects.count() == accounts
    assert client.get(PENDING).json() == {"pending": False}


def test_a_person_in_no_mapped_group_is_refused_and_no_account_is_created(client, provider):
    accounts = User.objects.count()
    assert_refused(sso_login(client, provider, groups=["somewhere-else"]), "no_role")
    assert_refused(sso_login(Client(), provider, sub="p-5", groups=None), "no_role")  # no groups claim at all
    assert User.objects.count() == accounts
    assert not SSOIdentity.objects.exists()


def test_the_default_role_applies_to_people_in_no_mapped_group(client, provider):
    _configure(oidc_default_role=UserProfile.ROLE_VIEWER)
    assert sso_login(client, provider, groups=["somewhere-else"])["Location"] == "/"
    assert UserProfile.objects.get(user__username=username_of(client)).role == UserProfile.ROLE_VIEWER


def test_a_linked_person_removed_from_the_groups_is_refused(client, provider):
    sso_login(Client(), provider, sub="p-6", groups=["oilmill-office"])
    assert_refused(sso_login(client, provider, sub="p-6", groups=[]), "no_role")


def test_new_accounts_can_be_switched_off(client, provider):
    _configure(oidc_auto_create_users=False)
    assert_refused(sso_login(client, provider), "not_provisioned")
    assert not SSOIdentity.objects.exists()


def test_superuser_only_through_a_group_mapped_to_it(provider):
    browser = Client()
    sso_login(browser, provider, sub="boss", email="boss@example.test", groups=["oilmill-superuser", "oilmill-office"])
    boss = User.objects.get(username=username_of(browser))
    assert (UserProfile.objects.get(user=boss).role, boss.is_superuser, boss.is_staff) == ("superuser", True, True)

    _configure(oidc_default_role=UserProfile.ROLE_VIEWER)
    other = Client()
    sso_login(other, provider, sub="other", email="other@example.test", groups=["superuser", "admin", "Administrators"])  # not mapped
    user = User.objects.get(username=username_of(other))
    assert (UserProfile.objects.get(user=user).role, user.is_superuser, user.is_staff) == ("viewer", False, False)


def test_the_most_privileged_mapped_group_wins_and_names_ignore_case():
    config = AppConfiguration(oidc_role_map=ROLE_MAP, oidc_default_role="")
    assert sso.role_for_groups(["oilmill-tablet", "OILMILL-OFFICE"], config) == "office"
    assert sso.role_for_groups(["oilmill-forklift", "oilmill-viewer"], config) == "forklift"
    assert sso.role_for_groups([" oilmill-admin "], config) == "admin"
    assert sso.role_for_groups(["oilmill"], config) is None  # names match exactly
    config.oidc_default_role = "admin"  # not an allowed default (the API refuses it too)
    assert sso.role_for_groups(["nothing"], config) is None
    assert sso.groups_from_claims({"groups": "oilmill-office"}, "groups") == ["oilmill-office"]
    assert sso.groups_from_claims({"groups": {"oilmill-office": True}}, "groups") == []
    assert sso.groups_from_claims({"roles": ["a", 3, ""]}, "roles") == ["a"]


def test_the_last_active_superuser_is_never_demoted_by_the_groups(client, provider):
    boss = UserFactory(role=UserProfile.ROLE_SUPERUSER)
    User.objects.filter(pk=boss.pk).update(is_superuser=True, is_staff=True)
    SSOIdentity.objects.create(user=boss, issuer=fake.ISSUER, subject="boss")

    sso_login(client, provider, sub="boss", groups=["oilmill-office"])

    assert UserProfile.objects.get(user=boss).role == UserProfile.ROLE_SUPERUSER
    assert AuditEvent.objects.get(event_type="sso.login").payload["role_kept"] == "last_superuser"

    UserFactory(role=UserProfile.ROLE_SUPERUSER)  # another superuser: the groups win again
    sso_login(Client(), provider, sub="boss", groups=["oilmill-office"])
    assert UserProfile.objects.get(user=boss).role == UserProfile.ROLE_OFFICE
    assert User.objects.get(pk=boss.pk).is_superuser is False


# ── existing accounts: never taken over by an email ─────────────────────────────────────


def test_a_verified_email_of_an_existing_account_needs_its_password(client, provider):
    local = UserFactory(username="boss", email="Boss@Example.test", role=UserProfile.ROLE_ADMIN)

    response = sso_login(client, provider, sub="p-7", email="boss@example.test", groups=["oilmill-office"])

    assert response["Location"] == "/confirm-oidc-link"
    assert username_of(client) is None
    assert not SSOIdentity.objects.exists()
    pending = client.get(PENDING)
    assert pending.json() == {"pending": True}  # neither the username nor the email
    assert "boss" not in pending.content.decode().lower()

    wrong = confirm(client, "not-the-password")
    assert (wrong.status_code, wrong.json()["code"]) == (400, "wrong_password")
    assert username_of(client) is None

    right = confirm(client, PASSWORD)
    assert right.status_code == 200, right.content
    assert right.json()["user"]["username"] == "boss"
    assert username_of(client) == "boss"
    identity = SSOIdentity.objects.get(user=local)
    assert (identity.issuer, identity.subject) == (fake.ISSUER, "p-7")
    assert UserProfile.objects.get(user=local).role == UserProfile.ROLE_OFFICE  # the groups' role
    link = AuditEvent.objects.get(event_type="sso.link")
    assert link.actor == local and link.payload == {"issuer": fake.ISSUER, "identity_id": identity.pk, "outcome": "ok"}
    assert AuditEvent.objects.get(event_type="sso.login").payload["linked"] is True
    assert AuditEvent.objects.get(event_type="sso.refused").payload["reason"] == "wrong_password"
    assert client.get(PENDING).json() == {"pending": False}
    assert_no_personal_data("boss", "Boss")

    # later logins go straight in, through the identity
    assert sso_login(Client(), provider, sub="p-7", email="boss@example.test")["Location"] == "/"


@pytest.mark.parametrize("email_verified", [False, None, "false"], ids=["false", "missing", "string-false"])
def test_an_unverified_email_is_ignored_whoever_has_it(provider, email_verified):
    # the same answer with and without an account behind the address: nothing to enumerate,
    # and the existing account is never reached (a separate account without the email)
    local = UserFactory(email="boss@example.test", role=UserProfile.ROLE_ADMIN)
    outcomes = {}
    for email in ("boss@example.test", "nobody@example.test"):
        browser = Client()
        response = sso_login(browser, provider, sub=f"intruder-{email}", email=email, email_verified=email_verified,
                             preferred_username=f"intruder.{email.split('@')[0]}")
        outcomes[email] = (response["Location"], browser.get(PENDING).json())
        created = User.objects.get(username=username_of(browser))
        assert created.pk != local.pk and created.email == ""  # never stored either

    assert outcomes["boss@example.test"] == outcomes["nobody@example.test"] == ("/", {"pending": False})
    assert not SSOIdentity.objects.filter(user=local).exists()
    assert User.objects.filter(email__iexact="boss@example.test").count() == 1


def test_an_unverified_email_gets_the_same_refusal_with_new_accounts_off(provider):
    _configure(oidc_auto_create_users=False)
    UserFactory(email="boss@example.test")
    for email in ("boss@example.test", "nobody@example.test"):
        assert_refused(sso_login(Client(), provider, email=email, email_verified=False), "not_provisioned")


def test_an_unverified_email_is_not_stored_on_a_new_account(client, provider):
    sso_login(client, provider, email="new@example.test", email_verified=False, preferred_username="newbie")
    assert User.objects.get(username="newbie").email == ""


def test_the_link_is_dropped_after_too_many_wrong_passwords(client, provider):
    UserFactory(email="boss@example.test")
    sso_login(client, provider, email="boss@example.test")

    codes = [confirm(client, f"guess-{n}").json()["code"] for n in range(sso.MAX_LINK_ATTEMPTS)]

    assert codes == ["wrong_password"] * (sso.MAX_LINK_ATTEMPTS - 1) + ["too_many_attempts"]
    assert client.get(PENDING).json() == {"pending": False}
    assert confirm(client, PASSWORD).json()["code"] == "link_expired"
    assert not SSOIdentity.objects.exists()


def test_link_attempts_are_counted_in_the_cache_not_in_the_session(client, provider):
    UserFactory(email="boss@example.test")
    sso_login(client, provider, email="boss@example.test")
    stale = dict(client.session[sso.PENDING_LINK_SESSION_KEY])

    for n in range(sso.MAX_LINK_ATTEMPTS - 1):
        assert confirm(client, f"guess-{n}").json()["code"] == "wrong_password"
    # a parallel request saving the session it read before: the count is not reset
    session = client.session
    session[sso.PENDING_LINK_SESSION_KEY] = stale
    session.save()

    assert confirm(client, "last-guess").json()["code"] == "too_many_attempts"
    assert cache.get(sso._link_attempts_key(stale)) == sso.MAX_LINK_ATTEMPTS


def test_attempts_taken_by_parallel_requests_leave_no_password_check(client, provider, monkeypatch):
    UserFactory(email="boss@example.test")
    sso_login(client, provider, email="boss@example.test")
    key = sso._link_attempts_key(client.session[sso.PENDING_LINK_SESSION_KEY])
    cache.set(key, sso.MAX_LINK_ATTEMPTS, sso.PENDING_LINK_TTL_SECONDS)  # all spent meanwhile
    checks = []
    monkeypatch.setattr(User, "check_password", lambda self, raw: checks.append(raw) or True)

    response = confirm(client, PASSWORD)

    assert (response.status_code, response.json()["code"]) == (429, "too_many_attempts")
    assert checks == [] and not SSOIdentity.objects.exists()


def test_the_link_steps_need_the_csrf_token(provider):
    # anonymous POSTs: DRF would check CSRF only for a logged-in session
    UserFactory(email="boss@example.test")
    browser = Client(enforce_csrf_checks=True)
    browser.get("/api/v1/auth/state/")  # the csrftoken cookie, as the UI gets it
    sso_login(browser, provider, email="boss@example.test")
    payload = json.dumps({"password": PASSWORD})

    assert browser.post(CONFIRM, payload, content_type="application/json").status_code == 403
    assert browser.post(REJECT).status_code == 403
    assert browser.get(PENDING).json() == {"pending": True}  # untouched, no attempt spent
    assert username_of(browser) is None

    token = browser.cookies["csrftoken"].value
    linked = browser.post(CONFIRM, payload, content_type="application/json", HTTP_X_CSRFTOKEN=token)
    assert linked.status_code == 200, linked.content
    assert SSOIdentity.objects.filter(user__email="boss@example.test").exists()


def test_rejecting_the_link_works_with_the_csrf_token(provider):
    UserFactory(email="boss@example.test")
    browser = Client(enforce_csrf_checks=True)
    browser.get("/api/v1/auth/state/")
    sso_login(browser, provider, email="boss@example.test")
    response = browser.post(REJECT, HTTP_X_CSRFTOKEN=browser.cookies["csrftoken"].value)
    assert response.json() == {"status": "cancelled"}
    assert browser.get(PENDING).json() == {"pending": False}


def test_an_sso_session_ends_at_a_fixed_time_whatever_the_activity(client, provider, settings, monkeypatch):
    settings.SSO_SESSION_HOURS = 12
    logged_in_at = timezone.now()
    sso_login(client, provider)
    ends = client.session.get_expiry_date()
    assert abs((ends - (logged_in_at + timedelta(hours=12))).total_seconds()) < 60
    assert isinstance(client.session["_session_expiry"], str)  # a date: seconds would slide

    real_now = timezone.now
    monkeypatch.setattr(timezone, "now", lambda: real_now() + timedelta(hours=11))
    assert username_of(client) is not None  # used at 11 h (sessions are saved at every request)...
    assert client.session.get_expiry_date() == ends  # ...without moving the end

    monkeypatch.setattr(timezone, "now", lambda: real_now() + timedelta(hours=12, minutes=1))
    assert username_of(client) is None  # the provider has to be asked again


def test_the_password_login_keeps_its_own_session_length(client):
    user = UserFactory(role=UserProfile.ROLE_OFFICE)
    client.post("/api/v1/auth/login/", json.dumps({"username": user.username, "password": PASSWORD}), content_type="application/json")
    assert "_session_expiry" not in client.session


@override_settings(LOGIN_MAX_FAILURES=3)
def test_link_passwords_share_the_logins_failure_budget(client, provider):
    local = UserFactory(email="boss@example.test")
    login = Client()
    for n in range(3):
        login.post("/api/v1/auth/login/", json.dumps({"username": local.username, "password": f"x{n}"}), content_type="application/json")
    sso_login(client, provider, email="boss@example.test")

    response = confirm(client, PASSWORD)

    assert (response.status_code, response.json()["code"]) == (429, "too_many_attempts")
    assert not SSOIdentity.objects.exists()


def test_an_account_without_a_password_is_never_offered_for_linking(client, provider):
    ghost = UserFactory(email="ghost@example.test")
    ghost.set_unusable_password()
    ghost.save()
    assert_refused(sso_login(client, provider, email="ghost@example.test"), "email_in_use")


def test_the_pending_link_expires(client, provider, monkeypatch):
    UserFactory(email="boss@example.test")
    sso_login(client, provider, email="boss@example.test")
    later = time.time() + sso.PENDING_LINK_TTL_SECONDS + 1
    monkeypatch.setattr(sso.time, "time", lambda: later)

    assert client.get(PENDING).json() == {"pending": False}
    assert confirm(client, PASSWORD).json()["code"] == "link_expired"


def test_rejecting_the_link_drops_it_and_creates_nothing(client, provider):
    UserFactory(email="boss@example.test")
    accounts = User.objects.count()
    sso_login(client, provider, email="boss@example.test")

    assert client.post(REJECT).json() == {"status": "cancelled"}

    assert client.get(PENDING).json() == {"pending": False}
    assert User.objects.count() == accounts and username_of(client) is None


# ── administration ──────────────────────────────────────────────────────────────────────


def test_discovery_is_for_superusers_and_suggests_the_settings(client, provider):
    payload = json.dumps({"provider_url": f"{fake.ISSUER}/.well-known/openid-configuration"})
    client.force_login(UserFactory(role=UserProfile.ROLE_ADMIN))
    assert client.post(DISCOVER, payload, content_type="application/json").status_code == 403

    client.force_login(UserFactory(role=UserProfile.ROLE_SUPERUSER))
    data = client.post(DISCOVER, payload, content_type="application/json").json()
    assert data["suggested"] == {
        "oidc_provider_url": fake.ISSUER,
        "oidc_callback_url": "http://testserver/api/v1/auth/oidc/callback/",
        "oidc_group_attribute": "groups",
        "oidc_scopes": "openid email profile groups",
    }

    provider.failures["/.well-known/openid-configuration"] = requests.ConnectionError("SECRET-DETAIL")
    failed = client.post(DISCOVER, payload, content_type="application/json")
    assert (failed.status_code, failed.json()["code"]) == (400, "provider_unreachable")
    assert "SECRET" not in failed.content.decode()


def test_logout_is_local_and_asks_the_provider_nothing(client, provider):
    sso_login(client, provider)
    calls = len(provider.requests)
    response = client.post("/api/v1/auth/logout/")
    assert response.json() == {"status": "ok"}
    assert username_of(client) is None
    assert len(provider.requests) == calls


def test_the_auth_state_offers_sso_when_it_is_active(client, provider):
    assert client.get("/api/v1/auth/state/").json()["oidc_enabled"] is True
    AppConfiguration.objects.update(oidc_enabled=False)
    assert client.get("/api/v1/auth/state/").json()["oidc_enabled"] is False


def test_sso_settings_are_for_superusers_and_validated(client, provider):
    def patch(payload):
        return client.patch("/api/v1/app-settings/", json.dumps(payload), content_type="application/json")

    client.force_login(UserFactory(role=UserProfile.ROLE_ADMIN))
    for field, value in (("oidc_allow_local_login", False), ("oidc_default_role", "viewer"), ("oidc_auto_create_users", False)):
        assert patch({field: value}).status_code == 403, field

    client.force_login(UserFactory(role=UserProfile.ROLE_SUPERUSER))
    # debug off: a plain http provider needs the opt-in (a single-label host is fine)
    assert patch({"oidc_provider_url": "http://sso:5556/dex"}).status_code == 400
    with override_settings(OIDC_ALLOW_INSECURE_ISSUER=True):
        assert patch({"oidc_provider_url": "http://sso:5556/dex", "oidc_callback_url": "http://web-ui:5176/api/v1/auth/oidc/callback/"}).status_code == 200
    assert patch({"oidc_default_role": "admin"}).status_code == 400
    assert patch({"oidc_default_role": "superuser"}).status_code == 400
    assert patch({"oidc_role_map": {"owner": ["x"]}}).status_code == 400
    assert patch({"oidc_role_map": {"office": [""]}}).status_code == 400
    assert patch({"oidc_login_redirect_url": "https://evil.example/"}).status_code == 400
    assert patch({"oidc_login_redirect_url": "//evil.example/"}).status_code == 400
    assert patch({"oidc_scopes": "email profile"}).status_code == 400
    assert patch({"oidc_provider_url": "javascript:alert(1)"}).status_code == 400
    refused = patch({"oidc_provider_url": f"{fake.ISSUER}?kc_idp_hint=google"})
    assert refused.status_code == 400 and "oidc_provider_url" in refused.json()
    assert patch({"oidc_role_map": {"office": "oilmill-office"}, "oidc_default_role": "tablet"}).status_code == 200
    config = AppConfiguration.get_current()
    assert (config.oidc_role_map, config.oidc_default_role) == ({"office": ["oilmill-office"]}, "tablet")
    data = client.get("/api/v1/app-settings/").json()
    assert "oidc_client_secret" not in data and data["oidc_client_secret_is_set"] is True
    assert data["sso_managed_by_env"] is False


def test_the_public_settings_say_nothing_about_the_provider(client, provider):
    data = client.get("/api/v1/app-settings/").json()
    assert data["oidc_enabled"] is True
    assert not [name for name in data if name.startswith("oidc_") and name != "oidc_enabled"]


def test_the_sso_redirects_are_rate_limited(client, provider, monkeypatch):
    from oilmill.throttling import SSORateThrottle

    monkeypatch.setattr(SSORateThrottle, "rate", "2/min", raising=False)
    statuses = [client.get(CALLBACK, {"state": "x", "code": "y"}).status_code for _ in range(3)]
    assert statuses == [302, 302, 429]


def test_seed_e2e_unlinks_the_accounts_of_the_sso_link_tests():
    from oilmill_dev.seeding import seed_e2e

    seed_e2e(password=PASSWORD)
    link = User.objects.get(username="e2e.link")
    SSOIdentity.objects.create(user=link, issuer=fake.ISSUER, subject="linked-by-a-test")
    seed_e2e(password=PASSWORD)
    assert not SSOIdentity.objects.filter(user=link).exists()


def test_deleting_an_identity_in_the_django_admin_is_audited(client):
    root = User.objects.create_superuser("root", "root@example.com", PASSWORD)
    user = UserFactory()
    identity = SSOIdentity.objects.create(user=user, issuer=fake.ISSUER, subject="p-8")
    client.force_login(root)

    response = client.post(f"/admin/oilmill/ssoidentity/{identity.pk}/delete/", {"post": "yes"})

    assert response.status_code == 302
    assert not SSOIdentity.objects.exists()
    event = AuditEvent.objects.get(event_type="sso.unlinked")
    assert (event.actor, event.target_id, event.payload) == (root, str(user.pk), {"issuer": fake.ISSUER, "identity_id": identity.pk})


def test_an_identity_is_unique_per_issuer_and_subject():
    from django.db import IntegrityError, transaction

    SSOIdentity.objects.create(user=UserFactory(), issuer=fake.ISSUER, subject="same")
    SSOIdentity.objects.create(user=UserFactory(), issuer="https://other.example.test", subject="same")
    with pytest.raises(IntegrityError), transaction.atomic():
        SSOIdentity.objects.create(user=UserFactory(), issuer=fake.ISSUER, subject="same")


# ── configure_sso ───────────────────────────────────────────────────────────────────────

SSO_ENV = {
    "OILMILL_OIDC_ISSUER": "https://sso.example.test/dex/",
    "OILMILL_OIDC_CLIENT_ID": "oilmill",
    "OILMILL_OIDC_CLIENT_SECRET": "a-real-secret-value",
    "OILMILL_OIDC_CALLBACK_URL": "http://frantoio.lan:8080/api/v1/auth/oidc/callback/",  # our own address may be http
    "OILMILL_OIDC_ROLE_MAP": json.dumps({"office": ["oilmill-office"], "tablet": "oilmill-tablet"}),
    "OILMILL_OIDC_DEFAULT_ROLE": "viewer",
    "OILMILL_OIDC_ALLOW_LOCAL_LOGIN": "false",
}
ALL_SSO_VARIABLES = (
    "OILMILL_OIDC_ISSUER", "OILMILL_OIDC_CLIENT_ID", "OILMILL_OIDC_CLIENT_SECRET", "OILMILL_OIDC_CALLBACK_URL",
    "OILMILL_OIDC_SCOPES", "OILMILL_OIDC_GROUPS_CLAIM", "OILMILL_OIDC_ROLE_MAP", "OILMILL_OIDC_DEFAULT_ROLE",
    "OILMILL_OIDC_ALLOW_LOCAL_LOGIN", "OILMILL_OIDC_AUTO_CREATE_USERS", "OILMILL_OIDC_LOGIN_REDIRECT_URL",
)


@pytest.fixture
def sso_env(monkeypatch):
    for name in ALL_SSO_VARIABLES:
        monkeypatch.delenv(name, raising=False)

    def apply(**overrides):
        for name, value in {**SSO_ENV, **overrides}.items():
            if value is None:
                monkeypatch.delenv(name, raising=False)
            else:
                monkeypatch.setenv(name, value)

    return apply


def _configure_sso(*args):
    out = StringIO()
    call_command("configure_sso", *args, stdout=out, stderr=out)
    return out.getvalue()


OIDC_FIELDS = (
    "oidc_enabled", "oidc_provider_url", "oidc_client_id", "oidc_client_secret", "oidc_callback_url", "oidc_scopes",
    "oidc_group_attribute", "oidc_role_map", "oidc_default_role", "oidc_allow_local_login", "oidc_auto_create_users",
    "oidc_login_redirect_url", "updated_at",
)


def _oidc_settings():
    return AppConfiguration.objects.values(*OIDC_FIELDS).get(pk=AppConfiguration.get_current().pk)


def test_configure_sso_does_nothing_without_the_variables(sso_env):
    before = AppConfiguration.get_current()

    assert "not set" in _configure_sso()

    after = AppConfiguration.get_current()
    assert (after.oidc_enabled, after.oidc_provider_url, after.updated_at) == (before.oidc_enabled, before.oidc_provider_url, before.updated_at)
    assert not AuditEvent.objects.filter(event_type="sso.configured").exists()


def test_configure_sso_writes_the_settings_once(sso_env):
    sso_env()

    assert "SSO configured" in _configure_sso()

    config = AppConfiguration.get_current()
    assert config.oidc_enabled is True
    assert config.oidc_provider_url == "https://sso.example.test/dex"  # trailing slash dropped
    assert (config.oidc_client_id, config.oidc_client_secret) == ("oilmill", "a-real-secret-value")
    assert config.oidc_callback_url == "http://frantoio.lan:8080/api/v1/auth/oidc/callback/"
    assert config.oidc_role_map == {"office": ["oilmill-office"], "tablet": ["oilmill-tablet"]}
    assert (config.oidc_default_role, config.oidc_allow_local_login, config.oidc_auto_create_users) == ("viewer", False, True)
    assert (config.oidc_scopes, config.oidc_group_attribute, config.oidc_login_redirect_url) == (sso.DEFAULT_SCOPES, "groups", "/")
    event = AuditEvent.objects.get(event_type="sso.configured")
    assert event.actor_type == AuditEvent.ACTOR_SYSTEM and "oidc_client_secret" in event.payload["changed"]
    assert "a-real-secret-value" not in json.dumps(event.payload)

    stamp = config.updated_at
    assert "unchanged" in _configure_sso()  # idempotent
    assert AppConfiguration.get_current().updated_at == stamp
    assert AuditEvent.objects.filter(event_type="sso.configured").count() == 1

    sso_env(OILMILL_OIDC_DEFAULT_ROLE=None)  # an unset optional variable takes its default
    _configure_sso()
    assert AppConfiguration.get_current().oidc_default_role == ""
    assert AuditEvent.objects.get(event_type="sso.configured", payload__changed=["oidc_default_role"])


def test_configure_sso_reports_other_variables_set_without_the_issuer(sso_env, monkeypatch):
    monkeypatch.setenv("OILMILL_OIDC_CLIENT_ID", "oilmill")
    assert "without OILMILL_OIDC_ISSUER" in _configure_sso()
    assert AppConfiguration.get_current().oidc_enabled is False


@pytest.mark.parametrize(
    "overrides",
    [
        pytest.param({"OILMILL_OIDC_CLIENT_SECRET": None}, id="no-secret"),
        pytest.param({"OILMILL_OIDC_ROLE_MAP": "{not json"}, id="role-map-not-json"),
        pytest.param({"OILMILL_OIDC_ROLE_MAP": json.dumps({"owner": ["x"]})}, id="unknown-role"),
        pytest.param({"OILMILL_OIDC_DEFAULT_ROLE": "admin"}, id="admin-default-role"),
        pytest.param({"OILMILL_OIDC_ALLOW_LOCAL_LOGIN": "maybe"}, id="not-a-boolean"),
        pytest.param({"OILMILL_OIDC_ISSUER": "ftp://sso/dex"}, id="not-http"),
        pytest.param({"OILMILL_OIDC_ISSUER": "http://sso.lan.example/dex"}, id="plain-http-with-debug-off"),
        pytest.param({"OILMILL_OIDC_ISSUER": f"{fake.ISSUER}?kc_idp_hint=google"}, id="issuer-with-query"),
        pytest.param({"OILMILL_OIDC_LOGIN_REDIRECT_URL": "https://evil.example/"}, id="open-redirect"),
        pytest.param({"OILMILL_OIDC_SCOPES": "email"}, id="no-openid"),
    ],
)
def test_a_bad_variable_is_reported_and_changes_nothing_but_the_start_goes_on(sso_env, overrides):
    sso_env()
    _configure_sso()  # a working configuration first
    before = _oidc_settings()
    sso_env(**overrides)

    output = _configure_sso()  # no exception: the backend's start command goes on

    assert "SSO CONFIGURATION ERROR" in output and "NOT changed" in output
    assert _oidc_settings() == before
    with pytest.raises(CommandError):
        _configure_sso("--strict")
    assert _oidc_settings() == before


def test_a_bad_variable_on_a_fresh_installation_leaves_sso_off(sso_env):
    sso_env(OILMILL_OIDC_ROLE_MAP="{not json")
    assert "SSO CONFIGURATION ERROR" in _configure_sso()
    assert AppConfiguration.get_current().oidc_enabled is False


def test_configure_sso_refuses_the_dev_secret_with_debug_off(sso_env, settings):
    sso_env(OILMILL_OIDC_CLIENT_SECRET="oilmill-dev-secret")
    settings.DEBUG = False
    assert "public development secret" in _configure_sso()
    assert AppConfiguration.get_current().oidc_client_secret == ""
    settings.DEBUG = True
    _configure_sso()
    assert AppConfiguration.get_current().oidc_client_secret == "oilmill-dev-secret"


def test_configure_sso_reports_a_backchannel_with_debug_off(sso_env, settings):
    sso_env()
    settings.DEBUG, settings.OIDC_BACKCHANNEL_URL = False, "http://sso:5556/dex"
    output = _configure_sso()
    assert "OILMILL_OIDC_BACKCHANNEL_URL is for development only" in output
    assert AppConfiguration.get_current().oidc_enabled is True  # the rest is applied


def test_the_admin_page_knows_when_the_environment_manages_sso(client, sso_env):
    sso_env()
    client.force_login(UserFactory(role=UserProfile.ROLE_SUPERUSER))
    assert client.get("/api/v1/app-settings/").json()["sso_managed_by_env"] is True


# ── migration 0057 ──────────────────────────────────────────────────────────────────────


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
