"""The administrator's general switch of the web push (``AdminPolicy.push_enabled``): off, the
server pushes nothing to anybody (state, events, office events, test push) but still keeps the
subscriptions; a failed read of the policy counts as on, its default. No push service is reached."""

import json

import pytest
from django.db import DatabaseError, connection, transaction

from oilmill import push_notifications
from oilmill.models import AdminPolicy, AuditEvent, PushSubscription, QueueTicket, UserProfile
from oilmill.services import staff_alerts
from oilmill.tests import push_helpers
from oilmill.tests.factories import AdminPolicyFactory, QueueTicketFactory, UserFactory
from oilmill.tests.push_helpers import FCM, TEST_URL, URL, login, names, send, subscribed, subscription_body

pytestmark = pytest.mark.django_db

R = UserProfile
OFF = {"public_key": "", "enabled": False, "push_events": []}
OPERATIONS = ["weighing.created", "queue.created", "queue.updated"]
POLICY_URL = "/api/v1/admin-policy/notifications/"
CORRECTION = {"event": "oil_correction.requested", "id": 5, "batch_id": 8, "ticket_id": 13}
QUEUE_READY = {"event": "queue.updated", "id": 12, "queue_number": 7, "status": "completed", "previous_status": "milling"}


@pytest.fixture
def push(monkeypatch):
    return push_helpers.install(monkeypatch)


def _switch(on):
    AdminPolicyFactory(push_enabled=on, push_staff_events=True)


# --- GET: the state of this user ------------------------------------------------------------------


@pytest.mark.parametrize("role", [R.ROLE_OFFICE, R.ROLE_ADMIN, R.ROLE_TABLET])
def test_the_switch_off_turns_the_state_off_for_every_role(client, push, role):
    """Off: as without the keys, whatever push_staff_events says; on again: the state as before."""
    client = login(client, role)
    _switch(False)
    assert client.get(URL).json() == OFF

    _switch(True)
    body = client.get(URL).json()
    assert (body["enabled"], body["public_key"]) == (True, push_helpers.VAPID_PUBLIC)
    if role == R.ROLE_TABLET:
        assert body["push_events"] == OPERATIONS
    else:
        assert body["push_events"][:3] == OPERATIONS and "oil_correction.requested" in body["push_events"]


def test_the_switch_is_on_by_default(client, push):
    """The row of a new installation, and no row at all: on (never created by the read)."""
    AdminPolicy.objects.all().delete()
    assert login(client, R.ROLE_TABLET).get(URL).json()["enabled"] is True
    assert not AdminPolicy.objects.exists()
    assert AdminPolicy.get_current().push_enabled is True


# --- nothing is pushed ----------------------------------------------------------------------------


def test_no_push_at_all_with_the_switch_off(push, django_capture_on_commit_callbacks):
    """Neither an operational event (a real partita entering the queue, through the signal and the
    task) nor an office event (staff_alerts.publish), nor the direct sends; on again, both arrive."""
    subscribed("office", R.ROLE_OFFICE, ["queue.created", "oil_correction.requested"])
    subscribed("tablet", R.ROLE_TABLET, ["queue.created", "queue.updated"])

    _switch(False)
    with django_capture_on_commit_callbacks(execute=True):
        QueueTicketFactory(status=QueueTicket.STATUS_QUEUED)
        staff_alerts.publish(CORRECTION["event"], id=5, batch_id=8, ticket_id=13)
    assert push_notifications.send_push_event(QUEUE_READY) == 0
    assert push_notifications.send_staff_push(CORRECTION) == 0
    assert push.calls == []

    _switch(True)
    with django_capture_on_commit_callbacks(execute=True):
        QueueTicketFactory(status=QueueTicket.STATUS_QUEUED)
        staff_alerts.publish(CORRECTION["event"], id=5, batch_id=8, ticket_id=13)
    assert names(push) == ["office", "office", "tablet"]
    assert sorted(message["data"]["event"] for message in push.messages()) == [
        "oil_correction.requested", "queue.created", "queue.created",
    ]


def test_the_test_push_is_refused_with_the_switch_off(client, push):
    office = login(client, R.ROLE_OFFICE)
    assert send(office, "post", URL, subscription_body()).status_code == 200
    _switch(False)
    response = send(office, "post", TEST_URL)
    assert (response.status_code, response.json()["code"]) == (409, "push_not_configured")
    assert push.calls == []

    _switch(True)
    response = send(office, "post", TEST_URL)
    assert (response.status_code, response.json()) == (200, {"sent": 1, "failed": 0})
    assert push.endpoints() == [FCM]


def test_a_subscription_is_still_accepted_and_kept_with_the_switch_off(client, push):
    """As without the keys: the device stays registered and receives again once the switch is on."""
    _switch(False)
    tablet = login(client, R.ROLE_TABLET)
    assert send(tablet, "post", URL, subscription_body()).json() == {"subscribed": True}
    assert PushSubscription.objects.filter(user=tablet.user, endpoint=FCM).exists()


# --- the policy: written and audited as the other fields ----------------------------------------


def test_the_admins_change_the_switch_and_the_audit_keeps_it(client):
    office = login(client, R.ROLE_OFFICE)
    assert office.get(POLICY_URL).json()["push_enabled"] is True
    patch = json.dumps({"push_enabled": False})
    assert office.patch(POLICY_URL, patch, content_type="application/json").status_code == 403

    admin = UserFactory(role=R.ROLE_ADMIN)
    client.force_login(admin)
    response = client.patch(POLICY_URL, patch, content_type="application/json")
    assert response.status_code == 200 and response.json()["push_enabled"] is False
    policy = AdminPolicy.get_current()
    assert (policy.push_enabled, policy.updated_by_id) == (False, admin.id)
    event = AuditEvent.objects.get(event_type="policy.changed")
    assert event.actor_id == admin.id
    assert event.payload == {"section": "notifications", "before": {"push_enabled": True}, "after": {"push_enabled": False}}

    wrong = client.patch(POLICY_URL, json.dumps({"push_enabled": "no"}), content_type="application/json")
    assert (wrong.status_code, wrong.json()["code"]) == (400, "invalid_policy")
    assert AdminPolicy.get_current().push_enabled is False


# --- a failed read ----------------------------------------------------------------------------------


def _failing_policy_read(execute, sql, params, many, context):
    """The read of the switch fails in the database (a real error, which dooms a transaction)."""
    if "push_enabled" in sql and sql.lstrip().upper().startswith("SELECT"):
        return execute("SELECT 1/0", None, many, context)
    return execute(sql, params, many, context)


def test_a_failed_read_counts_as_on_and_leaves_the_caller_s_transaction_usable(push):
    """Stored off, but the read fails: on (the default), in a savepoint, so the transaction of
    the caller goes on."""
    _switch(False)
    tablet = subscribed("tablet", R.ROLE_TABLET, ["queue.updated"])
    with transaction.atomic():
        with connection.execute_wrapper(_failing_policy_read):
            assert push_notifications.push_policy_enabled() is True
            assert push_notifications.push_state(tablet)["enabled"] is True
            assert push_notifications.send_push_event(QUEUE_READY) == 1
        assert AdminPolicy.objects.get(pk=1).push_enabled is False  # the transaction is not doomed
    assert names(push) == ["tablet"]


def test_a_failed_read_outside_the_database_counts_as_on(monkeypatch):
    def broken(*args, **kwargs):
        raise DatabaseError("database down")

    monkeypatch.setattr(AdminPolicy.objects, "filter", broken)
    assert push_notifications.push_policy_enabled() is True
