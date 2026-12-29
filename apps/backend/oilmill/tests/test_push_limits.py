"""The limits of the push subscriptions: one form of an endpoint, at most 10 rows per user, the
throttle of the POST, the test push to the 5 most recent devices, the time limits of the delivery
tasks. No push service is reached."""

import threading
from datetime import timedelta

import pytest
from celery.exceptions import SoftTimeLimitExceeded
from django.core.cache import cache
from django.db import connection
from django.utils import timezone

from oilmill import push_notifications
from oilmill.models import PushSubscription, UserProfile
from oilmill.tests import push_helpers
from oilmill.tests.factories import PushSubscriptionFactory, UserFactory
from oilmill.tests.push_helpers import FCM, TEST_URL, URL, login, send, subscription_body

pytestmark = pytest.mark.django_db

R = UserProfile


@pytest.fixture
def push(monkeypatch):
    return push_helpers.install(monkeypatch)


def _device(n):
    return f"https://fcm.googleapis.com/fcm/send/limits-{n}"


# --- one form of an endpoint ----------------------------------------------------------------------


@pytest.mark.parametrize(("sent", "stored"), [
    (FCM, FCM),
    ("https://FCM.GoogleAPIs.com/fcm/send/abc123", FCM),
    ("HTTPS://fcm.googleapis.com:443/fcm/send/abc123", FCM),
    ("https://fcm.googleapis.com/fcm/send/abc123#fragment", FCM),
    # the path and the query are the push service's: never touched
    ("https://fcm.googleapis.com/fcm/send/ABC123", "https://fcm.googleapis.com/fcm/send/ABC123"),
    ("https://wns2-db5p.notify.windows.com/w/?token=BQ%2BYAA&x=1", "https://wns2-db5p.notify.windows.com/w/?token=BQ%2BYAA&x=1"),
    ("https://fcm.googleapis.com:8443/x", "https://fcm.googleapis.com:8443/x"),  # normalized, then refused
    ("http://push-receiver:80/push/1", "http://push-receiver/push/1"),
    ("https://user:pass@FCM.googleapis.com/x", "https://user:pass@fcm.googleapis.com/x"),  # kept, then refused
])
def test_the_normal_form_of_an_endpoint(sent, stored):
    assert push_notifications.normalize_endpoint(sent) == stored


@pytest.mark.parametrize("endpoint", ["https://fcm.googleapis.com/a\nb", "https://fcm.googleapis.com/a\tb", "not a url", "", None, 42,
                                      "https://fcm.googleapis.com:99999/x", "https://" + "a" * 2048])
def test_what_is_no_url_is_invalid_before_and_after_the_normal_form(endpoint):
    with pytest.raises(push_notifications.PushError) as refused:
        push_notifications.normalize_endpoint(endpoint)
    assert refused.value.code == "push_subscription_invalid"


def test_the_variants_of_an_endpoint_are_one_row(client, push):
    tablet = login(client, R.ROLE_TABLET)
    for variant in ("https://FCM.googleapis.com:443/fcm/send/abc123#a", FCM, "HTTPS://fcm.googleapis.com/fcm/send/abc123#b"):
        assert send(tablet, "post", URL, subscription_body(variant)).status_code == 200
    assert list(PushSubscription.objects.values_list("endpoint", flat=True)) == [FCM]
    # a variant names the same row for the test push and for the removal
    assert send(tablet, "post", TEST_URL, {"endpoint": "https://fcm.googleapis.com:443/fcm/send/abc123"}).json() == {"sent": 1, "failed": 0}
    assert push.endpoints() == [FCM]
    assert send(tablet, "delete", URL, {"endpoint": "https://FCM.googleapis.com/fcm/send/abc123#c"}).status_code == 204
    assert not PushSubscription.objects.exists()


def test_a_refused_variant_stays_refused(client, push):
    office = login(client, R.ROLE_OFFICE)
    for endpoint in ("https://fcm.googleapis.com:8443/x", "https://user:pass@fcm.googleapis.com/x", "https://fcm.googleapis.com.evil.tld:443/x"):
        response = send(office, "post", URL, subscription_body(endpoint))
        assert (response.status_code, response.json()["code"]) == (400, "push_endpoint_not_allowed"), endpoint
    assert not PushSubscription.objects.exists()


# --- at most 10 per user ------------------------------------------------------------------------


def test_beyond_ten_subscriptions_the_least_recent_go(client, push):
    office = login(client, R.ROLE_OFFICE)
    other = PushSubscriptionFactory()  # a colleague's device is never counted nor removed
    for n in range(15):
        assert send(office, "post", URL, subscription_body(_device(n))).status_code == 200
    kept = PushSubscription.objects.filter(user=office.user)
    assert kept.count() == 10
    assert sorted(kept.values_list("endpoint", flat=True)) == sorted(_device(n) for n in range(5, 15))
    assert PushSubscription.objects.filter(pk=other.pk).exists()


def test_a_device_subscribing_again_is_the_most_recent(client, push):
    office = login(client, R.ROLE_OFFICE)
    for n in range(10):
        send(office, "post", URL, subscription_body(_device(n)))
    send(office, "post", URL, subscription_body(_device(0)))  # the first device, at the next login
    send(office, "post", URL, subscription_body(_device(10)))
    endpoints = set(PushSubscription.objects.filter(user=office.user).values_list("endpoint", flat=True))
    assert _device(0) in endpoints and _device(1) not in endpoints and len(endpoints) == 10


@pytest.mark.django_db(transaction=True)
def test_concurrent_subscriptions_of_one_user_never_exceed_ten():
    """Each request counts the rows under the user's lock: without it two requests would both
    see nine rows plus their own and keep eleven."""
    user = UserFactory(role=R.ROLE_OFFICE)
    for n in range(8):
        PushSubscriptionFactory(user=user, endpoint=_device(n))
    barrier, errors = threading.Barrier(4), []

    def subscribe(n):
        try:
            barrier.wait(timeout=10)
            push_notifications.subscribe(user, subscription_body(_device(100 + n)))
        except Exception as error:  # reported below: a thread cannot fail the test by itself
            errors.append(error)
        finally:
            connection.close()

    threads = [threading.Thread(target=subscribe, args=(n,)) for n in range(4)]
    for thread in threads:
        thread.start()
    for thread in threads:
        thread.join(timeout=30)
    assert errors == []
    endpoints = set(PushSubscription.objects.filter(user=user).values_list("endpoint", flat=True))
    assert len(endpoints) == 10
    assert {_device(100 + n) for n in range(4)} <= endpoints  # the new ones replaced the oldest


# --- the throttle of the POST -----------------------------------------------------------------------


def test_the_subscriptions_are_throttled_per_user(client, push, monkeypatch):
    from oilmill.throttling import PushSubscribeRateThrottle

    cache.clear()
    monkeypatch.setattr(PushSubscribeRateThrottle, "rate", "2/min", raising=False)
    office = login(client, R.ROLE_OFFICE)
    statuses = [send(office, "post", URL, subscription_body(_device(n))).status_code for n in range(3)]
    assert statuses == [200, 200, 429]
    assert send(office, "post", URL, subscription_body(_device(3))).json()["code"] == "throttled"
    assert PushSubscription.objects.filter(user=office.user).count() == 2
    # the reads and the removals are not counted
    assert send(office, "get", URL).status_code == 200
    assert send(office, "delete", URL, {"endpoint": _device(0)}).status_code == 204
    # another user has its own budget
    assert send(login(type(client)(), R.ROLE_OFFICE), "post", URL, subscription_body(_device(9))).status_code == 200
    cache.clear()


def test_the_subscribe_scope_is_configured():
    from config import settings as production

    assert production.REST_FRAMEWORK["DEFAULT_THROTTLE_RATES"]["push_subscribe"] == "30/hour"


# --- the test push: the 5 most recent devices ---------------------------------------------------------


def test_the_test_push_reaches_the_five_most_recent_devices(client, push):
    office = login(client, R.ROLE_OFFICE)
    now = timezone.now()
    devices = [PushSubscriptionFactory(user=office.user, endpoint=_device(n)) for n in range(7)]
    for age, device in enumerate(devices):  # device 0 the most recent, device 6 the oldest
        PushSubscription.objects.filter(pk=device.pk).update(updated_at=now - timedelta(hours=age))
    assert send(office, "post", TEST_URL).json() == {"sent": 5, "failed": 0}
    assert push.endpoints() == sorted(_device(n) for n in range(5))
    # a device named in the body is reached even when it is not among them
    push.calls.clear()
    assert send(office, "post", TEST_URL, {"endpoint": _device(6)}).json() == {"sent": 1, "failed": 0}
    assert push.endpoints() == [_device(6)]


# --- the time limits of the delivery tasks ------------------------------------------------------------


def test_the_delivery_tasks_have_time_limits():
    for task in (push_notifications.deliver_push_event, push_notifications.deliver_staff_push):
        assert (task.soft_time_limit, task.time_limit) == (60, 90), task.name


def test_the_soft_time_limit_stops_the_delivery(push, caplog):
    """The soft limit is an Exception: it must not be taken for a failed push service and let the
    loop go on until the hard limit kills the worker's child."""
    first = push_helpers.subscribed("first", R.ROLE_TABLET, ["weighing.created"])
    push_helpers.subscribed("second", R.ROLE_TABLET, ["weighing.created"])
    push.answers[push_helpers.subscription_of(first).endpoint] = SoftTimeLimitExceeded()
    push_notifications.deliver_push_event({"event": "weighing.created", "id": 1, "customer_number": "T1"})
    assert push_helpers.names(push) == ["first"]  # the second never contacted
    assert "stopped at the time limit" in caplog.text
    assert PushSubscription.objects.count() == 2  # nothing deleted
