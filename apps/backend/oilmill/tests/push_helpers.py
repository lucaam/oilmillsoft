"""The push service, mocked: every ``pywebpush.webpush`` call is recorded and nothing leaves the test."""

import json

import pywebpush

from oilmill.models import PushSubscription, UserProfile
from oilmill.tests.factories import PUSH_AUTH, PUSH_P256DH, PushSubscriptionFactory, UserFactory

VAPID_PUBLIC = "BPublicKeyOfTheTests"
VAPID_PRIVATE = "private-key-of-the-tests"
URL = "/api/v1/notifications/push/"
TEST_URL = "/api/v1/notifications/push/test/"
FCM = "https://fcm.googleapis.com/fcm/send/abc123"


class FakePushService:
    """``calls``: ``(endpoint, message, kwargs)`` of every push, ``sent`` the same without the
    options; ``answers[endpoint]``: the exception that endpoint raises."""

    def __init__(self):
        self.calls = []
        self.sent = []
        self.answers = {}

    def __call__(self, subscription_info, data, **kwargs):
        endpoint = subscription_info["endpoint"]
        self.calls.append((endpoint, json.loads(data), kwargs))
        self.sent.append((endpoint, json.loads(data)))
        if endpoint in self.answers:
            raise self.answers[endpoint]

    def endpoints(self):
        return sorted(endpoint for endpoint, _message, _kwargs in self.calls)

    def messages(self):
        return [message for _endpoint, message, _kwargs in self.calls]


def install(monkeypatch, *, configured=True) -> FakePushService:
    """The fake push service, with both VAPID keys set (or none)."""
    service = FakePushService()
    monkeypatch.setattr(pywebpush, "webpush", service)
    for name, value in (("OILMILL_VAPID_PUBLIC_KEY", VAPID_PUBLIC), ("OILMILL_VAPID_PRIVATE_KEY", VAPID_PRIVATE)):
        if configured:
            monkeypatch.setenv(name, value)
        else:
            monkeypatch.delenv(name, raising=False)
    monkeypatch.delenv("OILMILL_VAPID_SUBJECT", raising=False)
    return service


def refused(status):
    """The ``WebPushException`` of a push service answering ``status``."""

    class Answer:
        status_code = status

    return pywebpush.WebPushException(f"push refused: {status}", response=Answer())


def subscribed(name, role, preferences=None, *, active=True, profile_active=True):
    """A user ``name`` in ``role`` with one subscription, whose endpoint ends with ``/name``."""
    user = UserFactory(username=name, role=role)
    if preferences is not None:
        UserProfile.objects.filter(user=user).update(notification_preferences=list(preferences))
    if not active:
        type(user).objects.filter(pk=user.pk).update(is_active=False)
    if not profile_active:
        UserProfile.objects.filter(user=user).update(is_active=False)
    PushSubscriptionFactory(user=user, endpoint=f"https://fcm.googleapis.com/fcm/send/{name}")
    return user


def names(service):
    """The users reached, by the last part of their endpoint."""
    return sorted(endpoint.rsplit("/", 1)[1] for endpoint in service.endpoints())


def subscription_of(user) -> PushSubscription:
    return PushSubscription.objects.get(user=user)


def login(client, role):
    """``client`` signed in as a new user in ``role`` (``client.user``)."""
    user = UserFactory(role=role)
    client.force_login(user)
    client.user = user
    return client


def send(client, method, url, body=None):
    if method == "get":
        return client.get(url)
    return getattr(client, method)(url, json.dumps(body) if body is not None else "", content_type="application/json")


def subscription_body(endpoint=FCM, p256dh=PUSH_P256DH, auth=PUSH_AUTH):
    """The body of the POST of a browser subscription."""
    return {"subscription": {"endpoint": endpoint, "keys": {"p256dh": p256dh, "auth": auth}}}
