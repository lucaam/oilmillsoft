"""The push of the office's events (push_notifications.send_staff_push, through
services.staff_alerts.publish): only the STAFF who chose the event, generic texts, ids and counts.
No push service is ever reached: pywebpush.webpush is mocked."""

import json

import pytest

from oilmill import notification_prefs, push_notifications
from oilmill.models import PushSubscription, UserProfile
from oilmill.services import staff_alerts
from oilmill.tests import push_helpers
from oilmill.tests.factories import AdminPolicyFactory

pytestmark = pytest.mark.django_db

R = UserProfile
EVENT = "oil_correction.requested"


@pytest.fixture
def webpush(monkeypatch):
    """The push service, mocked: the (endpoint, message) of every push sent."""
    return push_helpers.install(monkeypatch).sent


_subscribed = push_helpers.subscribed


def _subscriptions():
    """An office and an admin with the preference, an office without it, a forklift, a tablet
    and a viewer that chose it anyway, a disabled office account and an office whose profile is
    disabled."""
    _subscribed("office-yes", R.ROLE_OFFICE, [EVENT])
    _subscribed("admin-yes", R.ROLE_ADMIN, notification_prefs.NOTIFICATION_TYPES)
    _subscribed("office-no", R.ROLE_OFFICE, ["queue.updated"])
    _subscribed("forklift", R.ROLE_FORKLIFT, [EVENT, "weighing.created"])
    _subscribed("tablet", R.ROLE_TABLET, [EVENT])
    _subscribed("viewer", R.ROLE_VIEWER, notification_prefs.NOTIFICATION_TYPES)
    _subscribed("office-off", R.ROLE_OFFICE, [EVENT], active=False)
    _subscribed("office-profile-off", R.ROLE_OFFICE, [EVENT], profile_active=False)


def _endpoints(webpush):
    return sorted(endpoint.rsplit("/", 1)[1] for endpoint, _message in webpush)


def test_without_the_policy_no_push_at_all(webpush, django_capture_on_commit_callbacks):
    _subscriptions()
    with django_capture_on_commit_callbacks(execute=True):
        staff_alerts.publish(EVENT, id=5, batch_id=8, ticket_id=13)
    assert webpush == []


def test_with_the_policy_only_the_staff_who_chose_the_event_get_it(webpush, django_capture_on_commit_callbacks):
    _subscriptions()
    AdminPolicyFactory(push_staff_events=True)
    with django_capture_on_commit_callbacks(execute=True):
        staff_alerts.publish(EVENT, id=5, batch_id=8, ticket_id=13)
    assert _endpoints(webpush) == ["admin-yes", "office-yes"]
    for _endpoint, message in webpush:
        assert message == {
            "title": "Correzione olio da confermare",
            "body": "Serve la seconda conferma.",
            "tag": EVENT,
            "data": {"event": EVENT, "id": 5, "ticket_id": 13, "batch_id": 8},
        }


def test_a_count_is_the_only_figure_in_the_text(webpush, django_capture_on_commit_callbacks):
    _subscribed("office-yes", R.ROLE_OFFICE, ["credit.overdue"])
    AdminPolicyFactory(push_staff_events=True)
    with django_capture_on_commit_callbacks(execute=True):
        staff_alerts.publish("credit.overdue", count=3)
    [(_endpoint, message)] = webpush
    assert message["title"] == "Crediti scaduti: 3"
    assert message["data"] == {"event": "credit.overdue", "count": 3}


def test_the_push_carries_no_personal_data(webpush):
    """AC-42: even a payload with names and amounts leaves with ids and counts only."""
    _subscribed("office-yes", R.ROLE_OFFICE, ["payment.recorded"])
    payload = {
        "event": "payment.recorded", "id": 4, "customer_id": 9, "full_name": "Mario Rossi", "tax_code": "RSSMRA80A01H501U",
        "amount": "27.00", "email": "mario@example.org", "phone": "+39333",
    }
    assert push_notifications.send_staff_push(payload) == 1
    [(_endpoint, message)] = webpush
    dump = json.dumps(message)
    for secret in ("Mario Rossi", "RSSMRA80A01H501U", "27.00", "mario@example.org", "+39333", "customer_id"):
        assert secret not in dump
    assert message["data"] == {"event": "payment.recorded", "id": 4}


def test_the_actor_gets_no_push_of_its_own_action(webpush):
    actor = _subscribed("office-actor", R.ROLE_OFFICE, [EVENT])
    _subscribed("office-other", R.ROLE_OFFICE, [EVENT])
    push_notifications.send_staff_push({"event": EVENT, "id": 1, "actor_id": actor.id})
    assert _endpoints(webpush) == ["office-other"]


def test_the_operational_push_never_sends_an_office_event(webpush):
    _subscriptions()
    push_notifications.send_push_event({"event": EVENT, "id": 5})
    push_notifications.send_push_event({"event": "credit.overdue", "count": 3})
    assert webpush == []
    # an operational event reaches only who chose it: of these, the admin and the forklift (the
    # viewer chose it too, and gets nothing)
    push_notifications.send_push_event({"event": "weighing.created", "id": 7, "customer_number": "C0001"})
    assert _endpoints(webpush) == ["admin-yes", "forklift"]


def test_an_event_that_is_not_an_office_one_or_no_key_sends_nothing(webpush, monkeypatch):
    _subscriptions()
    assert push_notifications.send_staff_push({"event": "credit.updated", "id": 1}) == 0
    monkeypatch.delenv("OILMILL_VAPID_PRIVATE_KEY")
    assert push_notifications.send_staff_push({"event": EVENT, "id": 1}) == 0
    assert webpush == []


def test_a_gone_subscription_is_deleted(monkeypatch):
    service = push_helpers.install(monkeypatch)
    user = _subscribed("office-yes", R.ROLE_OFFICE, [EVENT])
    service.answers[push_helpers.subscription_of(user).endpoint] = push_helpers.refused(410)
    assert push_notifications.send_staff_push({"event": EVENT, "id": 1}) == 0
    assert not PushSubscription.objects.exists()


def test_every_office_event_has_a_generic_text():
    for event in notification_prefs.STAFF_TYPES:
        title, body = push_notifications.staff_push_text({"event": event, "count": 2})
        assert title and body, event
    assert push_notifications.staff_push_text({"event": "sian.due", "count": "3; DROP"}) == ("Registrazioni SIAN in scadenza:", "Apri OilMill per i dettagli.")
