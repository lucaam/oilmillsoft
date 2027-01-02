"""The push endpoints (/api/v1/notifications/push/ and its test push), the allowlist of the push
services, the VAPID keys and their system check. No push service is reached."""

import base64
import io
import json
import os
import secrets
import subprocess
import sys
import textwrap
import time

import pytest
from cryptography.hazmat.primitives import hashes
from cryptography.hazmat.primitives.asymmetric import ec
from cryptography.hazmat.primitives.asymmetric.utils import encode_dss_signature
from django.conf import settings as django_settings
from django.core.cache import cache
from django.core.management import call_command
from py_vapid import Vapid

from oilmill import checks, notification_prefs, push_notifications
from oilmill.models import PushSubscription, UserProfile
from oilmill.permissions import CAPABILITIES, PushRoles
from oilmill.tests import push_helpers
from oilmill.tests.factories import PUSH_AUTH, PUSH_P256DH, AdminPolicyFactory, PushSubscriptionFactory, UserFactory
from oilmill.tests.push_helpers import FCM, TEST_URL, URL, login, send, subscription_body

pytestmark = pytest.mark.django_db

R = UserProfile
ROLES = [R.ROLE_SUPERUSER, R.ROLE_ADMIN, R.ROLE_OFFICE, R.ROLE_TABLET, R.ROLE_FORKLIFT, R.ROLE_VIEWER]
PUSH_ROLES = [R.ROLE_SUPERUSER, R.ROLE_ADMIN, R.ROLE_OFFICE, R.ROLE_TABLET, R.ROLE_FORKLIFT]
OPERATIONS = ["weighing.created", "queue.created", "queue.updated"]
OFF = {"public_key": "", "enabled": False, "push_events": []}


@pytest.fixture
def push(monkeypatch):
    return push_helpers.install(monkeypatch)


@pytest.fixture
def unconfigured(monkeypatch):
    return push_helpers.install(monkeypatch, configured=False)


# --- the allowlist ----------------------------------------------------------------------------


ALLOWED = [
    FCM,
    "https://fcm.googleapis.com:443/fcm/send/abc",
    "https://updates.push.services.mozilla.com/wpush/v2/gAAAA",
    "https://eu-west.push.services.mozilla.com/wpush/v2/gAAAA",
    "https://web.push.apple.com/QGuQyavXutnMH",
    "https://api.push.apple.com/3/device/abc",
    "https://wns2-db5p.notify.windows.com/w/?token=BQYAAAB",
    "HTTPS://FCM.GOOGLEAPIS.COM/fcm/send/upper",
]
NOT_ALLOWED = [
    "http://fcm.googleapis.com/fcm/send/abc",  # http without DEBUG
    "http://10.0.0.1/push",
    "https://10.0.0.1/push",
    "https://127.1/push",  # an IPv4 in short form
    "https://2130706433/push",  # an IPv4 as one number
    "https://0x7f000001/push",
    "https://[::1]/push",
    "https://[fe80::1]/push",
    "https://[::ffff:10.0.0.1]/push",
    "https://fcm.googleapis.com:8443/fcm/send/abc",
    "https://fcm.googleapis.com:80/fcm/send/abc",
    "https://evil.example/push",
    "https://fcm.googleapis.com.evil.tld/push",  # the allowed host as a prefix
    "https://evilfcm.googleapis.com/push",  # fcm.googleapis.com has no "*.": no subdomain
    "https://sub.fcm.googleapis.com/push",
    "https://push.apple.com/x",  # "*.push.apple.com" is its subdomains only
    "https://evilpush.apple.com/x",
    "https://notify.windows.com.evil.tld/x",
    "https://fcm.googleapis.com@evil.example/push",  # credentials in the URL
    "https://user:pass@fcm.googleapis.com/push",
    "ftp://fcm.googleapis.com/push",
    "javascript://fcm.googleapis.com/%0aalert(1)",
]
INVALID = ["", "not a url", "https:///push", "fcm.googleapis.com/fcm/send/abc", "https://fcm.googleapis.com:99999/x",
           "https://fcm.googleapis.com/a b", "https://fcm.googleapis.com/a\nb", "https://fcm.googleapis.com/" + "a" * 2048,
           None, 42, ["https://fcm.googleapis.com/x"]]


@pytest.mark.parametrize("endpoint", ALLOWED)
def test_the_push_services_of_the_allowlist_are_accepted(endpoint):
    push_notifications.check_subscription(endpoint, PUSH_P256DH, PUSH_AUTH)


@pytest.mark.parametrize("endpoint", NOT_ALLOWED)
def test_any_other_endpoint_is_not_allowed(endpoint):
    with pytest.raises(push_notifications.PushError) as refused:
        push_notifications.check_subscription(endpoint, PUSH_P256DH, PUSH_AUTH)
    assert (refused.value.status, refused.value.code) == (400, "push_endpoint_not_allowed")


@pytest.mark.parametrize("endpoint", INVALID, ids=repr)
def test_a_malformed_endpoint_is_invalid(endpoint):
    with pytest.raises(push_notifications.PushError) as refused:
        push_notifications.check_subscription(endpoint, PUSH_P256DH, PUSH_AUTH)
    assert refused.value.code == "push_subscription_invalid"


def _b64(raw):
    return base64.urlsafe_b64encode(raw).rstrip(b"=").decode()


@pytest.mark.parametrize(("p256dh", "auth"), [
    ("k", PUSH_AUTH),
    (PUSH_P256DH, "a"),
    (_b64(b"\x04" + bytes(63)), PUSH_AUTH),  # 64 bytes
    (_b64(b"\x02" + bytes(64)), PUSH_AUTH),  # not an uncompressed point
    (_b64(b"\x04" + bytes(64)).replace("A", "+", 1), PUSH_AUTH),  # standard base64, not base64url
    (PUSH_P256DH, _b64(bytes(15))),
    (PUSH_P256DH, _b64(bytes(17))),
    (PUSH_P256DH, "!!!!!!!!!!!!!!!!!!!!!!"),
    (None, PUSH_AUTH),
    (PUSH_P256DH, 16),
])
def test_the_keys_are_a_p256_point_and_a_16_byte_secret_in_base64url(p256dh, auth):
    with pytest.raises(push_notifications.PushError) as refused:
        push_notifications.check_subscription(FCM, p256dh, auth)
    assert refused.value.code == "push_subscription_invalid"


def test_padded_keys_are_accepted():
    push_notifications.check_subscription(FCM, PUSH_P256DH + "=", PUSH_AUTH + "==")


def test_http_only_with_debug_for_the_fake_receiver_of_the_e2e(settings):
    settings.PUSH_ALLOWED_HOSTS = ["push-receiver"]
    with pytest.raises(push_notifications.PushError):
        push_notifications.check_subscription("http://push-receiver:8090/push/1", PUSH_P256DH, PUSH_AUTH)
    settings.DEBUG = True
    push_notifications.check_subscription("http://push-receiver:8090/push/1", PUSH_P256DH, PUSH_AUTH)
    push_notifications.check_subscription("http://push-receiver/push/1", PUSH_P256DH, PUSH_AUTH)
    # the rest still holds: the allowlist, no IP, https on 443
    for endpoint in ("http://other-host/push", "http://10.0.0.1/push", "https://push-receiver:8443/push"):
        with pytest.raises(push_notifications.PushError):
            push_notifications.check_subscription(endpoint, PUSH_P256DH, PUSH_AUTH)


def test_the_allowlist_is_configurable(settings):
    settings.PUSH_ALLOWED_HOSTS = ["push.frantoio.test", "*.relay.test"]
    push_notifications.check_subscription("https://push.frantoio.test/x", PUSH_P256DH, PUSH_AUTH)
    push_notifications.check_subscription("https://a.relay.test/x", PUSH_P256DH, PUSH_AUTH)
    for endpoint in (FCM, "https://relay.test/x", "https://sub.push.frantoio.test/x"):
        with pytest.raises(push_notifications.PushError):
            push_notifications.check_subscription(endpoint, PUSH_P256DH, PUSH_AUTH)


# --- GET: whether push is on -------------------------------------------------------------------


def test_the_push_roles_are_the_capability_of_the_frontend_mirror():
    """``notifications.push`` in apps/web-ui/src/capabilities.js: the same roles, one source for
    the views (PushRoles) and the recipients."""
    assert CAPABILITIES["notifications.push"] == tuple(PUSH_ROLES)
    assert PushRoles.roles is CAPABILITIES["notifications.push"]



@pytest.mark.parametrize("role", ROLES)
def test_enabled_by_role_with_the_keys(client, push, role):
    """With the office's pushes off (the policy's default) every push role gets the operational
    events; the viewer nothing."""
    response = login(client, role).get(URL)
    assert response.status_code == 200
    if role == R.ROLE_VIEWER:
        assert response.json() == OFF
    else:
        assert response.json() == {"public_key": push_helpers.VAPID_PUBLIC, "enabled": True, "push_events": OPERATIONS}


@pytest.mark.parametrize("role", ROLES)
def test_the_office_events_are_listed_only_for_the_staff_with_the_policy_on(client, push, role):
    AdminPolicyFactory(push_staff_events=True)
    body = login(client, role).get(URL).json()
    if role == R.ROLE_VIEWER:
        assert body == OFF
    elif role in (R.ROLE_TABLET, R.ROLE_FORKLIFT):
        assert body["push_events"] == OPERATIONS
    else:
        assert body["push_events"] == OPERATIONS + notification_prefs.STAFF_TYPES


def test_the_events_do_not_depend_on_the_preferences(client, push):
    """push_events tells the app which notifications of the socket the push brings: the
    preferences filter both alike, so they are not applied here."""
    office = login(client, R.ROLE_OFFICE)
    UserProfile.objects.filter(user=office.user).update(notification_preferences=[])
    assert office.get(URL).json()["push_events"] == OPERATIONS


def test_every_listed_event_can_really_be_pushed():
    for event in push_notifications.PUSHED_OPERATIONS:
        payload = {"event": event, "id": 1, "queue_number": 3, "customer_number": "T1", "status": "queued",
                   "previous_status": "registered"}
        assert push_notifications.operations_message(payload) is not None, event
    for event in notification_prefs.STAFF_TYPES:
        assert push_notifications.staff_push_text({"event": event, "count": 1})[0], event


@pytest.mark.parametrize("missing", ["OILMILL_VAPID_PUBLIC_KEY", "OILMILL_VAPID_PRIVATE_KEY"])
def test_disabled_without_both_keys(client, push, monkeypatch, missing):
    AdminPolicyFactory(push_staff_events=True)
    monkeypatch.delenv(missing)
    assert login(client, R.ROLE_OFFICE).get(URL).json() == OFF


def test_the_outbound_switch_turns_push_off(client, push, settings):
    """OILMILL_OUTBOUND_MESSAGES_ENABLED=false (a restored copy, a test stack): no key for the
    browsers, no test push, no event pushed."""
    settings.OUTBOUND_MESSAGES_ENABLED = False
    AdminPolicyFactory(push_staff_events=True)
    assert login(type(client)(), R.ROLE_OFFICE).get(URL).json() == OFF
    tablet = login(client, R.ROLE_TABLET)
    PushSubscriptionFactory(user=tablet.user)
    UserProfile.objects.filter(user=tablet.user).update(notification_preferences=["weighing.created"])
    assert tablet.get(URL).json() == OFF
    response = send(tablet, "post", TEST_URL)
    assert (response.status_code, response.json()["code"]) == (409, "push_not_configured")
    assert push_notifications.send_push_event({"event": "weighing.created", "id": 1}) == 0
    assert push.calls == []


def _production(snippet, **env):
    """``snippet`` in a new process with the production settings (config.settings read the
    switch at start); its last printed line, as JSON."""
    environment = {
        **os.environ, "DJANGO_SETTINGS_MODULE": "config.settings", "OILMILL_DEBUG": "false",
        "OILMILL_SECRET_KEY": secrets.token_urlsafe(50), "OILMILL_ALLOWED_HOSTS": "frantoio.example.it",
        "OILMILL_VAPID_PUBLIC_KEY": "vapid-public", "OILMILL_VAPID_PRIVATE_KEY": "vapid-private", **env,
    }
    code = "import django\ndjango.setup()\n" + textwrap.dedent(snippet)
    result = subprocess.run([sys.executable, "-c", code], cwd=django_settings.BASE_DIR, env=environment,  # noqa: S603
                            capture_output=True, text=True, timeout=120)
    assert result.returncode == 0, result.stderr
    return json.loads(result.stdout.strip().splitlines()[-1])


def test_the_outbound_switch_of_the_settings_turns_enabled_off():
    probe = """
        import json
        from oilmill import push_notifications
        push_notifications.user_role = lambda user: "tablet"  # no database in this process
        print(json.dumps(push_notifications.push_state(None)))
    """
    assert _production(probe) == {"public_key": "vapid-public", "enabled": True, "push_events": OPERATIONS}
    assert _production(probe, OILMILL_OUTBOUND_MESSAGES_ENABLED="false") == OFF


def test_anonymous_is_refused(client, push):
    for method, url in (("get", URL), ("post", URL), ("delete", URL), ("post", TEST_URL)):
        response = send(client, method, url, {})
        assert response.status_code in (401, 403)
        assert response.json()["code"] == "not_authenticated"


# --- POST: the subscription ---------------------------------------------------------------------


@pytest.mark.parametrize("role", PUSH_ROLES)
def test_a_push_role_subscribes(client, push, role):
    office = login(client, role)
    response = send(office, "post", URL, subscription_body())
    assert (response.status_code, response.json()) == (200, {"subscribed": True})
    row = PushSubscription.objects.get()
    assert (row.user_id, row.endpoint, row.p256dh, row.auth) == (office.user.id, FCM, PUSH_P256DH, PUSH_AUTH)


def test_the_viewer_cannot_subscribe(client, push):
    response = send(login(client, R.ROLE_VIEWER), "post", URL, subscription_body())
    assert response.status_code == 403
    assert response.json()["code"] == "permission_denied"
    assert not PushSubscription.objects.exists()


NEW_P256DH = _b64(b"\x04" + bytes(range(65, 129)))
NEW_AUTH = _b64(bytes(range(16, 32)))


def test_the_shared_tablet_s_row_passes_to_the_next_user_with_the_same_keys(client, push):
    first = UserFactory(role=R.ROLE_TABLET)
    PushSubscriptionFactory(user=first, endpoint=FCM)
    second = login(client, R.ROLE_TABLET)
    assert send(second, "post", URL, subscription_body()).status_code == 200
    row = PushSubscription.objects.get()
    assert (row.user_id, row.p256dh, row.auth) == (second.user.id, PUSH_P256DH, PUSH_AUTH)


@pytest.mark.parametrize("keys", [{"auth": NEW_AUTH}, {"p256dh": NEW_P256DH}, {"p256dh": NEW_P256DH, "auth": NEW_AUTH}])
def test_another_user_s_row_with_other_keys_is_a_conflict(client, push, keys):
    """Only the endpoint is no proof of the device: someone who read it cannot take the row."""
    first = UserFactory(role=R.ROLE_TABLET)
    original = PushSubscriptionFactory(user=first, endpoint=FCM)
    second = login(client, R.ROLE_TABLET)
    response = send(second, "post", URL, subscription_body(**keys))
    assert response.status_code == 409
    assert response.json() == {"detail": response.json()["detail"], "code": "push_subscription_conflict"}
    row = PushSubscription.objects.get()
    assert (row.pk, row.user_id, row.p256dh, row.auth, row.updated_at) == (
        original.pk, first.id, PUSH_P256DH, PUSH_AUTH, original.updated_at,
    )


def test_the_same_user_with_new_keys_updates_its_row(client, push):
    """A browser that subscribed again (a new key pair for the same endpoint)."""
    tablet = login(client, R.ROLE_TABLET)
    original = PushSubscriptionFactory(user=tablet.user, endpoint=FCM)
    assert send(tablet, "post", URL, subscription_body(p256dh=NEW_P256DH, auth=NEW_AUTH)).status_code == 200
    row = PushSubscription.objects.get()
    assert (row.pk, row.user_id, row.p256dh, row.auth) == (original.pk, tablet.user.id, NEW_P256DH, NEW_AUTH)


def test_the_subscription_at_the_top_level_is_accepted(client, push):
    office = login(client, R.ROLE_OFFICE)
    assert send(office, "post", URL, subscription_body()["subscription"]).status_code == 200
    assert PushSubscription.objects.filter(user=office.user, endpoint=FCM).exists()


@pytest.mark.parametrize(("body", "code"), [
    (subscription_body("http://10.0.0.1/push"), "push_endpoint_not_allowed"),
    (subscription_body("https://evil.example/push"), "push_endpoint_not_allowed"),
    (subscription_body("https://fcm.googleapis.com:8443/push"), "push_endpoint_not_allowed"),
    (subscription_body(p256dh="k"), "push_subscription_invalid"),
    (subscription_body(auth="a"), "push_subscription_invalid"),
    ({"subscription": {"endpoint": FCM}}, "push_subscription_invalid"),
    ({"subscription": {"endpoint": FCM, "keys": "p256dh"}}, "push_subscription_invalid"),
    ({"subscription": "https://fcm.googleapis.com/x"}, "push_subscription_invalid"),
    ({}, "push_subscription_invalid"),
    ([FCM], "push_subscription_invalid"),
])
def test_a_refused_subscription_is_400_with_its_code(client, push, body, code):
    response = send(login(client, R.ROLE_OFFICE), "post", URL, body)
    assert response.status_code == 400
    assert response.json() == {"detail": response.json()["detail"], "code": code}
    assert response.json()["detail"]
    assert not PushSubscription.objects.exists()


# --- DELETE -------------------------------------------------------------------------------------


@pytest.mark.parametrize("role", ROLES)
def test_every_role_removes_only_its_own_row(client, push, role):
    me = login(client, role)
    mine = PushSubscriptionFactory(user=me.user)
    other = PushSubscriptionFactory()
    assert send(me, "delete", URL, {"endpoint": other.endpoint}).status_code == 204
    assert send(me, "delete", URL, {"endpoint": mine.endpoint}).status_code == 204
    assert list(PushSubscription.objects.values_list("id", flat=True)) == [other.id]
    assert send(me, "delete", URL, {}).status_code == 204


# --- the test push --------------------------------------------------------------------------------


def test_the_test_push_reaches_only_the_callers_devices(client, push):
    office = login(client, R.ROLE_OFFICE)
    phone = PushSubscriptionFactory(user=office.user)
    tablet = PushSubscriptionFactory(user=office.user)
    PushSubscriptionFactory()  # a colleague's
    response = send(office, "post", TEST_URL)
    assert (response.status_code, response.json()) == (200, {"sent": 2, "failed": 0})
    assert push.endpoints() == sorted([phone.endpoint, tablet.endpoint])
    for message in push.messages():
        assert message == {"title": "Notifica di prova", "body": "Le notifiche di OilMill funzionano su questo dispositivo.",
                           "tag": "push.test", "data": {"event": "push.test"}}
    for _endpoint, _message, kwargs in push.calls:
        assert (kwargs["timeout"], kwargs["ttl"], kwargs["headers"]) == (5, 3600, {"Urgency": "normal", "Topic": "push_test"})


def test_the_endpoint_limits_the_test_to_this_device(client, push):
    forklift = login(client, R.ROLE_FORKLIFT)
    here = PushSubscriptionFactory(user=forklift.user)
    PushSubscriptionFactory(user=forklift.user)
    assert send(forklift, "post", TEST_URL, {"endpoint": here.endpoint}).json() == {"sent": 1, "failed": 0}
    assert push.endpoints() == [here.endpoint]


def test_the_test_counts_the_failures_and_drops_a_gone_device(client, push):
    office = login(client, R.ROLE_OFFICE)
    gone = PushSubscriptionFactory(user=office.user)
    broken = PushSubscriptionFactory(user=office.user)
    PushSubscriptionFactory(user=office.user)
    push.answers[gone.endpoint] = push_helpers.refused(410)
    push.answers[broken.endpoint] = push_helpers.refused(500)
    assert send(office, "post", TEST_URL).json() == {"sent": 1, "failed": 2}
    assert not PushSubscription.objects.filter(pk=gone.pk).exists()
    assert PushSubscription.objects.filter(pk=broken.pk).exists()


def test_the_test_without_the_keys_is_409(client, unconfigured):
    office = login(client, R.ROLE_OFFICE)
    PushSubscriptionFactory(user=office.user)
    response = send(office, "post", TEST_URL)
    assert (response.status_code, response.json()["code"]) == (409, "push_not_configured")
    assert unconfigured.calls == []


def test_the_test_without_a_subscription_is_404(client, push):
    office = login(client, R.ROLE_OFFICE)
    other = PushSubscriptionFactory()  # someone else's device
    for body in (None, {"endpoint": other.endpoint}, {"endpoint": "https://fcm.googleapis.com/fcm/send/unknown"}):
        response = send(office, "post", TEST_URL, body)
        assert (response.status_code, response.json()["code"]) == (404, "push_no_subscription")
    assert push.calls == []


def test_the_test_with_a_malformed_endpoint_is_400(client, push):
    office = login(client, R.ROLE_OFFICE)
    PushSubscriptionFactory(user=office.user)
    response = send(office, "post", TEST_URL, {"endpoint": 42})
    assert (response.status_code, response.json()["code"]) == (400, "push_subscription_invalid")
    assert push.calls == []


def test_the_viewer_gets_no_test_push(client, push):
    viewer = login(client, R.ROLE_VIEWER)
    PushSubscriptionFactory(user=viewer.user)  # a row from before
    response = send(viewer, "post", TEST_URL)
    assert (response.status_code, response.json()["code"]) == (403, "permission_denied")
    assert push.calls == []


def test_the_test_push_is_throttled_per_user(client, push, monkeypatch):
    from oilmill.throttling import PushTestRateThrottle

    cache.clear()
    monkeypatch.setattr(PushTestRateThrottle, "rate", "2/min", raising=False)
    office = login(client, R.ROLE_OFFICE)
    PushSubscriptionFactory(user=office.user)
    statuses = [send(office, "post", TEST_URL).status_code for _ in range(3)]
    assert statuses == [200, 200, 429]
    throttled = send(office, "post", TEST_URL)
    assert throttled.json()["code"] == "throttled"
    assert len(push.calls) == 2
    # another user has its own budget
    colleague = login(type(client)(), R.ROLE_OFFICE)
    PushSubscriptionFactory(user=colleague.user)
    assert send(colleague, "post", TEST_URL).status_code == 200
    cache.clear()


def test_the_throttle_scope_is_configured():
    from django.conf import settings

    from config import settings as production

    assert production.REST_FRAMEWORK["DEFAULT_THROTTLE_RATES"]["push_test"] == "6/min"
    assert "push_test" in settings.REST_FRAMEWORK["DEFAULT_THROTTLE_RATES"]


# --- the refusals: status and whole body ----------------------------------------------------------

NOT_AUTHENTICATED = {"detail": "Non sono state immesse le credenziali di autenticazione.", "code": "not_authenticated"}
PERMISSION_DENIED = {"detail": "Permessi insufficienti per questa operazione.", "code": "permission_denied"}
INVALID = {"detail": "Sottoscrizione push non valida.", "code": "push_subscription_invalid"}


def _raw(client, method, url, body, content_type="application/json"):
    return getattr(client, method)(url, body, content_type=content_type)


@pytest.mark.parametrize(("role", "method", "url", "body", "expected"), [
    (None, "get", URL, None, (403, NOT_AUTHENTICATED)),
    (None, "post", URL, {}, (403, NOT_AUTHENTICATED)),
    (None, "delete", URL, {}, (403, NOT_AUTHENTICATED)),
    (None, "post", TEST_URL, {}, (403, NOT_AUTHENTICATED)),
    (R.ROLE_VIEWER, "post", URL, subscription_body(), (403, PERMISSION_DENIED)),
    (R.ROLE_VIEWER, "post", TEST_URL, None, (403, PERMISSION_DENIED)),
    (R.ROLE_OFFICE, "post", URL, {}, (400, INVALID)),
    (R.ROLE_OFFICE, "post", URL, [FCM], (400, INVALID)),
    (R.ROLE_OFFICE, "post", URL, subscription_body("https://evil.example/push"),
     (400, {"detail": "Il servizio push di questo browser non è tra quelli ammessi.", "code": "push_endpoint_not_allowed"})),
    (R.ROLE_OFFICE, "post", TEST_URL, None,
     (404, {"detail": "Nessun dispositivo con le notifiche attive.", "code": "push_no_subscription"})),
    (R.ROLE_OFFICE, "post", TEST_URL, {"endpoint": 42}, (400, INVALID)),
    (R.ROLE_OFFICE, "put", URL, {}, (405, {"detail": 'Metodo "PUT" non consentito', "code": "method_not_allowed"})),
    (R.ROLE_OFFICE, "get", TEST_URL, None, (405, {"detail": 'Metodo "GET" non consentito', "code": "method_not_allowed"})),
])
def test_every_refusal_answers_its_status_and_body(client, push, role, method, url, body, expected):
    caller = login(client, role) if role else client
    response = send(caller, method, url, body)
    assert (response.status_code, response.json()) == expected
    assert not PushSubscription.objects.exists()
    assert push.calls == []


def test_a_malformed_or_foreign_body_answers_the_parser_s_refusal(client, push):
    office = login(client, R.ROLE_OFFICE)
    malformed = _raw(office, "post", URL, "{not json")
    assert (malformed.status_code, malformed.json()) == (400, {
        "detail": "JSON parse error - Expecting property name enclosed in double quotes: line 1 column 2 (char 1)",
        "code": "parse_error",
    })
    foreign = _raw(office, "post", URL, "x", content_type="text/plain")
    assert (foreign.status_code, foreign.json()) == (415, {"detail": 'Tipo di media "text/plain"non supportato.',
                                                           "code": "unsupported_media_type"})
    assert not PushSubscription.objects.exists()


def test_the_conflict_answers_its_status_and_body(client, push):
    PushSubscriptionFactory(user=UserFactory(role=R.ROLE_TABLET), endpoint=FCM)
    response = send(login(client, R.ROLE_TABLET), "post", URL, subscription_body(auth=NEW_AUTH))
    assert (response.status_code, response.json()) == (
        409, {"detail": "Questo dispositivo è già registrato da un altro utente.", "code": "push_subscription_conflict"},
    )


def test_the_unconfigured_test_push_answers_its_status_and_body(client, unconfigured):
    office = login(client, R.ROLE_OFFICE)
    PushSubscriptionFactory(user=office.user)
    response = send(office, "post", TEST_URL)
    assert (response.status_code, response.json()) == (
        409, {"detail": "Le notifiche push non sono configurate su questo server.", "code": "push_not_configured"},
    )


def test_the_throttled_test_push_answers_its_status_body_and_wait(client, push, monkeypatch, clean_cache):
    from oilmill.throttling import PushTestRateThrottle

    monkeypatch.setattr(PushTestRateThrottle, "rate", "1/min", raising=False)
    monkeypatch.setattr(PushTestRateThrottle, "timer", staticmethod(lambda: 1_000_000.0))  # the wait is exactly 60 s
    office = login(client, R.ROLE_OFFICE)
    PushSubscriptionFactory(user=office.user)
    assert send(office, "post", TEST_URL).status_code == 200
    response = send(office, "post", TEST_URL)
    assert (response.status_code, response.json()) == (429, {"detail": "Troppe richieste: riprova tra 60 secondi.",
                                                              "code": "throttled"})
    assert response["Retry-After"] == "60"


# --- the VAPID keys -----------------------------------------------------------------------------


def _generated():
    out, err = io.StringIO(), io.StringIO()
    call_command("generate_vapid_keys", stdout=out, stderr=err)
    lines = dict(line.split("=", 1) for line in out.getvalue().splitlines())
    assert set(lines) == {"OILMILL_VAPID_PUBLIC_KEY", "OILMILL_VAPID_PRIVATE_KEY"}
    return lines["OILMILL_VAPID_PUBLIC_KEY"], lines["OILMILL_VAPID_PRIVATE_KEY"]


def _unb64(value):
    return base64.urlsafe_b64decode(value + "=" * (-len(value) % 4))


def test_generate_vapid_keys_prints_a_pair_pywebpush_signs_with():
    public, private = _generated()
    for value in (public, private):
        assert "=" not in value and all(char.isalnum() or char in "-_" for char in value)
    raw_public = _unb64(public)
    assert len(raw_public) == 65 and raw_public[0] == 0x04
    assert len(_unb64(private)) == 32

    # what pywebpush does with OILMILL_VAPID_PRIVATE_KEY: Vapid.from_string, then sign
    vapid = Vapid.from_string(private_key=private)
    headers = vapid.sign({"aud": "https://fcm.googleapis.com", "sub": "mailto:info@frantoio.test", "exp": int(time.time()) + 3600})
    scheme, params = headers["Authorization"].split(" ", 1)
    fields = dict(part.split("=", 1) for part in params.split(","))
    assert scheme == "vapid" and fields["k"] == public  # the key the browsers subscribe with

    # the JWT verifies with the printed public key
    head, claims, signature = fields["t"].split(".")
    raw = _unb64(signature)
    der = encode_dss_signature(int.from_bytes(raw[:32], "big"), int.from_bytes(raw[32:], "big"))
    key = ec.EllipticCurvePublicKey.from_encoded_point(ec.SECP256R1(), raw_public)
    key.verify(der, f"{head}.{claims}".encode(), ec.ECDSA(hashes.SHA256()))
    assert json.loads(_unb64(claims))["aud"] == "https://fcm.googleapis.com"


def test_generate_vapid_keys_gives_a_new_pair_each_time():
    assert _generated() != _generated()


def test_the_generated_keys_turn_push_on(client, monkeypatch):
    public, private = _generated()
    monkeypatch.setenv("OILMILL_VAPID_PUBLIC_KEY", public)
    monkeypatch.setenv("OILMILL_VAPID_PRIVATE_KEY", private)
    assert login(client, R.ROLE_TABLET).get(URL).json() == {"public_key": public, "enabled": True, "push_events": OPERATIONS}


# --- the system check ---------------------------------------------------------------------------


def _warnings(monkeypatch, **env):
    for name in ("OILMILL_VAPID_PUBLIC_KEY", "OILMILL_VAPID_PRIVATE_KEY", "OILMILL_VAPID_SUBJECT"):
        monkeypatch.delenv(name, raising=False)
    for name, value in env.items():
        monkeypatch.setenv(name, value)
    return sorted(warning.id for warning in checks.vapid_configuration(None))


def test_the_check_warns_about_one_key_only_or_an_example_subject(monkeypatch):
    real = "mailto:info@frantoio.test"
    assert _warnings(monkeypatch) == []  # push off: nothing to say
    assert _warnings(monkeypatch, OILMILL_VAPID_PUBLIC_KEY="pub", OILMILL_VAPID_PRIVATE_KEY="priv", OILMILL_VAPID_SUBJECT=real) == []
    assert _warnings(monkeypatch, OILMILL_VAPID_PUBLIC_KEY="pub", OILMILL_VAPID_SUBJECT=real) == ["oilmill.W001"]
    assert _warnings(monkeypatch, OILMILL_VAPID_PRIVATE_KEY="priv", OILMILL_VAPID_SUBJECT=real) == ["oilmill.W001"]
    both = {"OILMILL_VAPID_PUBLIC_KEY": "pub", "OILMILL_VAPID_PRIVATE_KEY": "priv"}
    assert _warnings(monkeypatch, **both) == ["oilmill.W002"]  # the default subject is example.com
    assert _warnings(monkeypatch, **both, OILMILL_VAPID_SUBJECT="mailto:admin@Example.IT") == ["oilmill.W002"]
    assert _warnings(monkeypatch, **both, OILMILL_VAPID_SUBJECT="https://frantoio.example.com") == ["oilmill.W002"]


@pytest.mark.parametrize(("subject", "warned"), [
    ("mailto:admin@example.it", True),
    ("mailto:admin@EXAMPLE.COM", True),
    ("mailto:admin@mail.example.org?subject=push", True),
    ("https://example.net", True),
    ("https://push.example.com/contact", True),
    ("mailto:info@myexample.com", False),  # a real domain that merely contains the word
    ("mailto:example.com@frantoio.test", False),  # the domain is what follows the "@"
    ("mailto:info@example.net.frantoio.test", False),
    ("https://frantoio.test/example.com", False),
    ("https://notexample.it", False),
])
def test_the_example_subject_is_judged_by_its_domain(monkeypatch, subject, warned):
    both = {"OILMILL_VAPID_PUBLIC_KEY": "pub", "OILMILL_VAPID_PRIVATE_KEY": "priv"}
    assert _warnings(monkeypatch, **both, OILMILL_VAPID_SUBJECT=subject) == (["oilmill.W002"] if warned else [])


@pytest.mark.parametrize(("base_url", "trusted", "expected"), [
    ("https://frantoio.test", [], "https://frantoio.test"),
    ("https://Frantoio.Test/portale/", [], "https://frantoio.test"),  # the origin only, never a path
    ("https://frantoio.test:443", [], "https://frantoio.test"),
    ("https://frantoio.test:8443", [], "https://frantoio.test:8443"),
    ("", ["http://localhost:5176", "https://frantoio.test"], "https://frantoio.test"),  # the first https origin
    ("http://frantoio.lan", ["http://frantoio.lan"], "mailto:admin@example.com"),  # plain http is no contact
    ("", [], "mailto:admin@example.com"),
])
def test_without_a_subject_the_contact_is_the_site_s_https_origin(monkeypatch, settings, base_url, trusted, expected):
    monkeypatch.delenv("OILMILL_VAPID_SUBJECT", raising=False)
    settings.PUBLIC_BASE_URL, settings.CSRF_TRUSTED_ORIGINS = base_url, trusted
    assert push_notifications.vapid_subject() == expected
    assert push_notifications._vapid()[1] == expected


def test_a_subject_set_by_hand_wins_over_the_site(monkeypatch, settings):
    settings.PUBLIC_BASE_URL = "https://frantoio.test"
    monkeypatch.setenv("OILMILL_VAPID_SUBJECT", "mailto:info@frantoio.test")
    assert push_notifications.vapid_subject() == "mailto:info@frantoio.test"


def test_the_check_takes_the_site_as_a_real_contact_and_refuses_a_subject_without_its_scheme(monkeypatch, settings):
    both = {"OILMILL_VAPID_PUBLIC_KEY": "pub", "OILMILL_VAPID_PRIVATE_KEY": "priv"}
    settings.PUBLIC_BASE_URL = "https://frantoio.test"
    assert _warnings(monkeypatch, **both) == []  # no OILMILL_VAPID_SUBJECT: the site is the contact
    assert _warnings(monkeypatch, **both, OILMILL_VAPID_SUBJECT="info@frantoio.test") == ["oilmill.W003"]
    assert _warnings(monkeypatch, **both, OILMILL_VAPID_SUBJECT="http://frantoio.test") == ["oilmill.W003"]
    settings.PUBLIC_BASE_URL = ""
    assert _warnings(monkeypatch, **both) == ["oilmill.W002"]  # no site either: the example address


def test_the_check_is_silent_while_the_outbound_switch_is_off(monkeypatch, settings):
    settings.OUTBOUND_MESSAGES_ENABLED = False  # the switch dropped the private key: push off on purpose
    assert _warnings(monkeypatch, OILMILL_VAPID_PUBLIC_KEY="pub") == []


def test_the_check_runs_with_manage_py_check(monkeypatch):
    monkeypatch.setenv("OILMILL_VAPID_PUBLIC_KEY", "pub")
    monkeypatch.delenv("OILMILL_VAPID_PRIVATE_KEY", raising=False)
    monkeypatch.setenv("OILMILL_VAPID_SUBJECT", "mailto:info@frantoio.test")
    err = io.StringIO()
    call_command("check", stdout=io.StringIO(), stderr=err)
    assert "oilmill.W001" in err.getvalue()
