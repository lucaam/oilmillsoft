"""The pushes of the events: who receives them, which events are pushed, the state changes of a
partita, the texts, the delivery (headers, gone endpoints). No push service is reached."""

import importlib
import json
from decimal import Decimal

import pytest
from django.apps import apps as django_apps

from oilmill import notification_prefs, push_notifications, signals
from oilmill.models import AppConfiguration, PushSubscription, QueueTicket, UserProfile
from oilmill.tests import push_helpers
from oilmill.tests.factories import (
    CustomerFactory,
    PushSubscriptionFactory,
    QueueTicketFactory,
    UserFactory,
    WeighingFactory,
)
from oilmill.tests.push_helpers import names, subscribed

pytestmark = pytest.mark.django_db
THRESHOLDS = importlib.import_module("oilmill.migrations.0061_e0_seed_thresholds")

R = UserProfile
ROLES = [R.ROLE_SUPERUSER, R.ROLE_ADMIN, R.ROLE_OFFICE, R.ROLE_TABLET, R.ROLE_FORKLIFT, R.ROLE_VIEWER]
STAFF = {R.ROLE_SUPERUSER, R.ROLE_ADMIN, R.ROLE_OFFICE}
PUSHED_ROLES = STAFF | {R.ROLE_TABLET, R.ROLE_FORKLIFT}

WEIGHING = {"event": "weighing.created", "id": 40, "customer_number": "T00042"}
QUEUE_READY = {"event": "queue.updated", "id": 12, "queue_number": 7, "status": "completed", "previous_status": "milling"}
QUEUE_CREATED = {"event": "queue.created", "id": 12, "queue_number": 7, "status": "queued", "previous_status": None}
CORRECTION = {"event": "oil_correction.requested", "id": 5, "batch_id": 8, "ticket_id": 13}


@pytest.fixture
def push(monkeypatch):
    return push_helpers.install(monkeypatch)


# --- recipients ---------------------------------------------------------------------------------


def _population(event):
    """One subscribed user per role, with and without the preference. Without it a user has every
    other type of its role, so only that preference is missing."""
    users = {}
    others = [kind for kind in notification_prefs.NOTIFICATION_TYPES if kind != event]
    for role in ROLES:
        for chose in (True, False):
            name = f"{role}-{'yes' if chose else 'no'}"
            users[name] = (role, chose, subscribed(name, role, [event] + others if chose else others))
    return users


@pytest.mark.parametrize("actor_role", ROLES)
@pytest.mark.parametrize(("payload", "roles"), [
    (WEIGHING, PUSHED_ROLES),
    (QUEUE_READY, PUSHED_ROLES),
    (QUEUE_CREATED, PUSHED_ROLES),
    (CORRECTION, STAFF),
], ids=["weighing", "queue", "queue_created", "staff"])
def test_the_recipients_by_role_preference_and_actor(push, payload, roles, actor_role):
    users = _population(payload["event"])
    actor = users[f"{actor_role}-yes"][2]
    send = push_notifications.send_staff_push if payload is CORRECTION else push_notifications.send_push_event

    sent = send({**payload, "actor_id": actor.id})

    expected = sorted(name for name, (role, chose, user) in users.items() if role in roles and chose and user != actor)
    assert names(push) == expected
    assert sent == len(expected)
    # the viewer never, even with the preference set by hand; the actor never its own event
    assert "viewer-yes" not in names(push)
    assert f"{actor_role}-yes" not in names(push)


# Who may not receive an operational event, next to a forklift that does. The office events have
# the same cases in test_push_filter (through services.staff_alerts.publish).
EXCLUDED = {
    "preference_off": {"role": R.ROLE_TABLET, "chose": False},
    "viewer": {"role": R.ROLE_VIEWER, "chose": True},
    "user_inactive": {"role": R.ROLE_TABLET, "chose": True, "active": False},
    "profile_inactive": {"role": R.ROLE_TABLET, "chose": True, "profile_active": False},
}


@pytest.mark.parametrize("case", list(EXCLUDED))
@pytest.mark.parametrize("payload", [WEIGHING, QUEUE_READY, QUEUE_CREATED], ids=["weighing", "queue", "queue_created"])
def test_an_operational_event_skips_who_may_not_receive_it(push, payload, case):
    event = payload["event"]
    subscribed("control", R.ROLE_FORKLIFT, [event])
    excluded = dict(EXCLUDED[case])
    chose = excluded.pop("chose")
    others = [kind for kind in notification_prefs.NOTIFICATION_TYPES if kind != event]
    subscribed("excluded", excluded.pop("role"), [event] + others if chose else others, **excluded)

    sent = push_notifications.send_push_event(payload)

    assert names(push) == ["control"]
    assert sent == 1


def test_a_system_event_without_actor_reaches_every_recipient(push):
    subscribed("office", R.ROLE_OFFICE, ["weighing.created"])
    subscribed("forklift", R.ROLE_FORKLIFT, ["weighing.created"])
    assert push_notifications.send_push_event(WEIGHING) == 2
    assert names(push) == ["forklift", "office"]


def test_the_staff_events_never_reach_tablet_forklift_or_viewer(push):
    for role in ROLES:
        subscribed(role, role, notification_prefs.NOTIFICATION_TYPES)
    for event in notification_prefs.STAFF_TYPES:
        push.calls.clear()
        push_notifications.send_staff_push({"event": event, "id": 1, "count": 2})
        assert names(push) == sorted(STAFF), event
        # the operational path never sends an office event
        push.calls.clear()
        assert push_notifications.send_push_event({"event": event, "id": 1, "count": 2}) == 0
        assert push.calls == []


def test_tablet_and_forklift_start_with_the_queue_events():
    for role in (R.ROLE_TABLET, R.ROLE_FORKLIFT):
        assert {"queue.created", "queue.updated", "weighing.created"} <= set(notification_prefs.default_preferences_for(role))
    assert notification_prefs.default_preferences_for(R.ROLE_VIEWER) == []


# --- which events are pushed --------------------------------------------------------------------


@pytest.fixture
def everyone(push):
    """A subscribed user per role that chose every type of its role."""
    for role in ROLES:
        subscribed(role, role, notification_prefs.types_for(role))
    return push


def test_the_events_that_are_pushed_and_their_texts(everyone):
    assert push_notifications.send_push_event(WEIGHING) == 5
    assert push_notifications.send_push_event(QUEUE_CREATED) == 5
    assert push_notifications.send_push_event(QUEUE_READY) == 5
    weighing, created, ready = everyone.messages()[0], everyone.messages()[5], everyone.messages()[-1]
    assert weighing == {"title": "Nuova pesata", "body": "Cliente T00042", "tag": "weighing.created",
                        "data": {"event": "weighing.created", "id": 40, "weighing_id": 40}}
    # the same tag for every state of a partita: the newer notification replaces the older one
    assert created == {"title": "Partita 7 in coda", "body": "Apri la coda di OilMill.", "tag": "queue.updated.12",
                       "data": {"event": "queue.created", "id": 12, "ticket_id": 12, "status": "queued"}}
    assert ready == {"title": "Partita 7 pronta", "body": "Apri la coda di OilMill.", "tag": "queue.updated.12",
                     "data": {"event": "queue.updated", "id": 12, "ticket_id": 12, "status": "completed"}}


@pytest.mark.parametrize(("status", "title"), [
    ("queued", "Partita 7 in coda"), ("milling", "Partita 7 in molitura"), ("completed", "Partita 7 pronta"),
])
def test_a_partita_that_reaches_a_state_of_the_tablet_is_pushed(everyone, status, title):
    previous = "milling" if status != "milling" else "queued"
    push_notifications.send_push_event({**QUEUE_READY, "status": status, "previous_status": previous})
    assert {message["title"] for message in everyone.messages()} == {title}


@pytest.mark.parametrize("payload", [
    {"event": "customer.created", "id": 3, "customer_number": "T00001"},
    {"event": "customer.updated", "id": 3, "customer_number": "T00001"},
    {"event": "weighing.updated", "id": 40, "customer_number": "T00042"},
    {"event": "weighing.deleted", "id": 40},
    # a partita born in another state: its move into the queue is pushed later, as queue.updated
    {**QUEUE_CREATED, "status": "registered"},
    {**QUEUE_CREATED, "status": "accepted"},
    {**QUEUE_CREATED, "queue_number": None},
    {"event": "queue.removed", "id": 12, "queue_number": 7},
    # a save that leaves the state as it was, or with no stored state to compare
    {**QUEUE_READY, "previous_status": "completed"},
    {**QUEUE_READY, "previous_status": None},
    {key: value for key, value in QUEUE_READY.items() if key != "previous_status"},
    # states the tablet does not wait for
    {**QUEUE_READY, "status": "collected", "previous_status": "completed"},
    {**QUEUE_READY, "status": "registered", "previous_status": "accepted"},
    {**QUEUE_READY, "status": "accepted", "previous_status": "registered"},
    {"event": "x", "id": 1},
], ids=lambda payload: f"{payload['event']}-{payload.get('status')}-{payload.get('previous_status')}")
def test_the_events_that_stay_on_the_socket(everyone, monkeypatch, payload):
    queued = []
    monkeypatch.setattr(push_notifications.deliver_push_event, "apply_async", lambda args, **kwargs: queued.append(args))
    assert push_notifications.send_push_event(payload) == 0
    push_notifications.queue_push_event(payload)
    assert everyone.calls == []
    assert queued == []  # not even a task


def test_without_both_vapid_keys_nothing_is_sent(everyone, monkeypatch):
    monkeypatch.delenv("OILMILL_VAPID_PUBLIC_KEY")
    assert push_notifications.send_push_event(WEIGHING) == 0
    assert push_notifications.send_staff_push(CORRECTION) == 0
    assert everyone.calls == []


# --- the state of a partita, from the database ----------------------------------------------------


def _titles(push):
    return [message["title"] for message in push.messages()]


def _received(push):
    """(recipient, title, event) of every push, in the order they were sent."""
    return [(endpoint.rsplit("/", 1)[1], message["title"], message["data"]["event"]) for endpoint, message, _kwargs in push.calls]


def test_a_partita_born_queued_is_pushed_once(push, django_capture_on_commit_callbacks):
    """queue.created in the queue notifies who chose queue.created, once even when the same
    transaction saves the partita again; never the viewer. (The actor: the matrix above and the
    API test below.)"""
    subscribed("office", R.ROLE_OFFICE, ["queue.created"])
    subscribed("tablet", R.ROLE_TABLET, ["queue.created"])
    subscribed("forklift", R.ROLE_FORKLIFT, ["queue.updated"])  # chose the moves only
    subscribed("viewer", R.ROLE_VIEWER, ["queue.created", "queue.updated"])
    with django_capture_on_commit_callbacks(execute=True):
        ticket = QueueTicketFactory(status=QueueTicket.STATUS_QUEUED)
        ticket.olives_kg = Decimal("310.00")
        ticket.save(update_fields=["olives_kg", "updated_at"])
        ticket.save()  # still queued: no queue.updated
    title = f"Partita {ticket.queue_number} in coda"
    assert _received(push) == [("office", title, "queue.created"), ("tablet", title, "queue.created")]


def test_a_partita_born_registered_is_pushed_when_it_enters_the_queue(push, django_capture_on_commit_callbacks):
    subscribed("tablet", R.ROLE_TABLET, ["queue.created", "queue.updated"])
    with django_capture_on_commit_callbacks(execute=True):
        ticket = QueueTicketFactory(status=QueueTicket.STATUS_REGISTERED)
    assert push.calls == []
    with django_capture_on_commit_callbacks(execute=True):
        ticket.status = QueueTicket.STATUS_QUEUED
        ticket.save()
    assert _received(push) == [("tablet", f"Partita {ticket.queue_number} in coda", "queue.updated")]


def test_only_a_real_change_of_state_is_pushed(push, django_capture_on_commit_callbacks):
    subscribed("tablet", R.ROLE_TABLET, ["queue.updated"])
    with django_capture_on_commit_callbacks(execute=True):
        ticket = QueueTicketFactory(status=QueueTicket.STATUS_REGISTERED)
    assert push.calls == []  # queue.created

    with django_capture_on_commit_callbacks(execute=True):
        ticket.save()  # nothing changed
        ticket.olives_kg = Decimal("310.00")
        ticket.save(update_fields=["olives_kg"])
    assert push.calls == []

    with django_capture_on_commit_callbacks(execute=True):
        ticket.status = QueueTicket.STATUS_QUEUED
        ticket.save()
        ticket.save()  # the same instance saved again: no second push
    assert _titles(push) == [f"Partita {ticket.queue_number} in coda"]

    push.calls.clear()
    with django_capture_on_commit_callbacks(execute=True):
        ticket.status = QueueTicket.STATUS_MILLING
        ticket.save(update_fields=["status", "updated_at"])
        ticket.status = QueueTicket.STATUS_COMPLETED
        ticket.save(update_fields=["status", "updated_at"])
        ticket.status = QueueTicket.STATUS_COLLECTED
        ticket.save(update_fields=["status", "updated_at"])
    assert _titles(push) == [f"Partita {ticket.queue_number} in molitura", f"Partita {ticket.queue_number} pronta"]


def test_every_save_reads_the_stored_status_afresh(push, django_capture_on_commit_callbacks):
    """pre_save sets ``_stored_status`` at every save, so post_save needs not clear it: a save that
    leaves the status out after a real change pushes nothing more, and an instance without a row
    (no pk) reads no status."""
    subscribed("tablet", R.ROLE_TABLET, ["queue.updated"])
    ticket = QueueTicketFactory(status=QueueTicket.STATUS_REGISTERED)
    with django_capture_on_commit_callbacks(execute=True):
        ticket.status = QueueTicket.STATUS_QUEUED
        ticket.save()
        assert ticket._stored_status == QueueTicket.STATUS_REGISTERED
        ticket.save(update_fields=["olives_kg", "updated_at"])
        assert ticket._stored_status is None
    assert _titles(push) == [f"Partita {ticket.queue_number} in coda"]

    rowless = QueueTicket(status=QueueTicket.STATUS_QUEUED)
    rowless._state.adding = False
    signals.remember_the_stored_status(QueueTicket, rowless)
    assert rowless._stored_status is None


def test_the_state_compared_is_the_row_s_not_the_instance_s(push, django_capture_on_commit_callbacks):
    """A stale instance still holding "queued" is compared with what the row has: saving it
    over a milling partita moves the row back to the queue, and that is pushed."""
    subscribed("tablet", R.ROLE_TABLET, ["queue.updated"])
    ticket = QueueTicketFactory(status=QueueTicket.STATUS_QUEUED)
    stale = QueueTicket.objects.get(pk=ticket.pk)
    QueueTicket.objects.filter(pk=ticket.pk).update(status=QueueTicket.STATUS_MILLING)
    with django_capture_on_commit_callbacks(execute=True):
        ticket.refresh_from_db()
        ticket.save()  # refreshed: milling -> milling, nothing to push
    assert push.calls == []
    with django_capture_on_commit_callbacks(execute=True):
        stale.save()
    assert _titles(push) == [f"Partita {ticket.queue_number} in coda"]


def _post(client, url, body=None):
    return client.post(url, json.dumps(body or {}), content_type="application/json")


def test_the_queue_of_the_tablet_end_to_end(client, push, django_capture_on_commit_callbacks):
    """Through the API: the enqueue (queue.created), the start, the completion and a return to the
    queue are pushed, the pickup is not; the tablet that acts gets none of them, a forklift that
    chose only the moves gets no enqueue."""
    THRESHOLDS.seed_thresholds(django_apps, None)  # the start's guard reads them; a transactional test may have flushed them
    config = AppConfiguration.get_current()
    config.milling_capacity = 2
    config.save()
    actor = subscribed("acting-tablet", R.ROLE_TABLET, ["queue.created", "queue.updated"])
    subscribed("other-tablet", R.ROLE_TABLET, ["queue.created", "queue.updated"])
    subscribed("forklift", R.ROLE_FORKLIFT, ["queue.updated"])  # the moves, not the enqueue
    customer = CustomerFactory()
    WeighingFactory(customer=customer)
    client.force_login(actor)

    def status(ticket_id, value, **extra):
        response = _post(client, f"/api/v1/queue-tickets/{ticket_id}/set-status/", {"status": value, **extra})
        assert response.status_code == 200, response.content

    with django_capture_on_commit_callbacks(execute=True):
        created = _post(client, "/api/v1/queue-tickets/enqueue-weighings/", {"customer_id": customer.id})
        assert created.status_code in (200, 201), created.content
    ticket = QueueTicket.objects.get(pk=created.json()["id"])
    number = ticket.queue_number
    assert _received(push) == [("other-tablet", f"Partita {number} in coda", "queue.created")]
    push.calls.clear()

    with django_capture_on_commit_callbacks(execute=True):
        status(ticket.id, "milling")
        status(ticket.id, "queued")
        status(ticket.id, "milling")
        status(ticket.id, "completed", oil_liters="41.25")
        status(ticket.id, "collected")
    titles = [f"Partita {number} in molitura", f"Partita {number} in coda", f"Partita {number} in molitura",
              f"Partita {number} pronta"]
    assert _received(push) == [(name, title, "queue.updated") for title in titles for name in ("other-tablet", "forklift")]
    assert {message["data"]["ticket_id"] for message in push.messages()} == {ticket.id}


def test_a_new_weighing_is_pushed_through_the_signal(push, django_capture_on_commit_callbacks):
    subscribed("forklift", R.ROLE_FORKLIFT, ["weighing.created"])
    with django_capture_on_commit_callbacks(execute=True):
        weighing = WeighingFactory(customer=CustomerFactory(customer_number="T00777"))
        weighing.net_kg = Decimal("300.000")
        weighing.save()  # weighing.updated: socket only
    assert push.messages() == [{"title": "Nuova pesata", "body": "Cliente T00777", "tag": "weighing.created",
                                "data": {"event": "weighing.created", "id": weighing.id, "weighing_id": weighing.id}}]


# --- no personal data ---------------------------------------------------------------------------------


def test_the_pushes_carry_no_personal_data_of_the_customer(push, django_capture_on_commit_callbacks):
    secrets = {"full_name": "Gelsomina Quartararo", "tax_code": "QRTGSM70A41A662Z", "vat_number": "07643520567",
               "phone": "+390801234567", "mobile": "+393331234567", "email": "gelsomina@frantoio.test"}
    customer = CustomerFactory(first_name="Gelsomina", last_name="Quartararo", **secrets)
    subscribed("office", R.ROLE_OFFICE, notification_prefs.NOTIFICATION_TYPES)
    subscribed("tablet", R.ROLE_TABLET, ["weighing.created", "queue.updated"])
    with django_capture_on_commit_callbacks(execute=True):
        WeighingFactory(customer=customer)
        ticket = QueueTicketFactory(customer=customer, status=QueueTicket.STATUS_REGISTERED)
        ticket.status = QueueTicket.STATUS_QUEUED
        ticket.save()
        customer.city = "Gravina"
        customer.save()
    # a payload with personal data still leaves with codes, ids and states only
    push_notifications.send_push_event({**WEIGHING, **secrets, "customer_id": customer.id})
    push_notifications.send_staff_push({"event": "payment.recorded", "id": 4, "amount": "27.00", **secrets})

    assert {message["title"] for message in push.messages()} == {"Nuova pesata", f"Partita {ticket.queue_number} in coda",
                                                                 "Incasso registrato"}
    dump = json.dumps([(message, kwargs["headers"]) for _endpoint, message, kwargs in push.calls])
    for secret in [*secrets.values(), "Gelsomina", "Quartararo", "27.00"]:
        assert secret not in dump
    for message in push.messages():
        assert set(message) == {"title", "body", "tag", "data"}
        assert set(message["data"]) <= {"event", "id", "ticket_id", "weighing_id", "status", "count"}


# --- delivery -----------------------------------------------------------------------------------------


def test_the_delivery_headers_ttl_and_timeout(push):
    subscribed("office", R.ROLE_OFFICE, notification_prefs.NOTIFICATION_TYPES)
    push_notifications.send_staff_push(CORRECTION)
    push_notifications.send_staff_push({"event": "credit.overdue", "count": 3})
    push_notifications.send_push_event(QUEUE_READY)
    push_notifications.send_push_event(WEIGHING)
    options = [kwargs for _endpoint, _message, kwargs in push.calls]

    assert [kwargs["headers"] for kwargs in options] == [
        {"Urgency": "high", "Topic": "oil_correction_requested-5"},
        {"Urgency": "normal", "Topic": "credit_overdue"},
        {"Urgency": "normal", "Topic": "queue_updated-12"},
        {"Urgency": "normal", "Topic": "weighing_created-40"},
    ]
    for kwargs in options:
        assert (kwargs["ttl"], kwargs["timeout"]) == (3600, 5)
        assert kwargs["vapid_private_key"] == push_helpers.VAPID_PRIVATE
        assert kwargs["vapid_claims"] == {"sub": "mailto:admin@example.com"}
        assert kwargs["requests_session"].max_redirects == 0  # never a redirect to another host


@pytest.mark.parametrize("event", ["oil_correction.requested", "oil_correction.threshold_crossed", "compliance.override", "portal.locked"])
def test_the_events_that_ask_for_an_action_are_urgent(push, event):
    subscribed("office", R.ROLE_OFFICE, [event])
    push_notifications.send_staff_push({"event": event, "id": 9})
    [(_endpoint, _message, kwargs)] = push.calls
    assert kwargs["headers"]["Urgency"] == "high"


def test_every_topic_is_at_most_32_base64url_characters():
    for event in notification_prefs.NOTIFICATION_TYPES + ["push.test"]:
        for ident in (None, 7, 123456789012):
            value = push_notifications.topic(event, ident)
            assert 0 < len(value) <= 32
            assert all(char.isascii() and (char.isalnum() or char in "-_") for char in value), value
    long_a = push_notifications.topic("oil_correction.threshold_crossed", 1)
    long_b = push_notifications.topic("oil_correction.threshold_crossed", 2)
    assert long_a != long_b  # hashed, still one per event and id


def test_without_a_subject_the_pushes_sign_with_the_site_s_https_origin(push, settings):
    settings.PUBLIC_BASE_URL = "https://frantoio.test/portale"
    subscribed("office", R.ROLE_OFFICE, ["weighing.created"])
    push_notifications.send_push_event(WEIGHING)
    [(_endpoint, _message, kwargs)] = push.calls
    assert kwargs["vapid_claims"]["sub"] == "https://frantoio.test"


def test_each_push_signs_for_its_own_push_service(push):
    """``webpush`` writes the ``aud`` of the endpoint into the claims it gets: each call has its own."""
    subscribed("office", R.ROLE_OFFICE, ["weighing.created"])
    subscribed("tablet", R.ROLE_TABLET, ["weighing.created"])
    push_notifications.send_push_event(WEIGHING)
    claims = [kwargs["vapid_claims"] for _endpoint, _message, kwargs in push.calls]
    assert len(claims) == 2 and claims[0] is not claims[1]


@pytest.mark.parametrize("status", [404, 410])
def test_a_gone_subscription_is_deleted(push, status):
    gone = subscribed("gone", R.ROLE_OFFICE, ["weighing.created"])
    kept = subscribed("kept", R.ROLE_OFFICE, ["weighing.created"])
    push.answers[push_helpers.subscription_of(gone).endpoint] = push_helpers.refused(status)
    assert push_notifications.send_push_event(WEIGHING) == 1
    assert list(PushSubscription.objects.values_list("user", flat=True)) == [kept.id]


@pytest.mark.parametrize("error", [push_helpers.refused(500), push_helpers.refused(429), TimeoutError("no answer")])
def test_any_other_failure_keeps_the_subscription(push, error):
    user = subscribed("office", R.ROLE_OFFICE, ["weighing.created"])
    push.answers[push_helpers.subscription_of(user).endpoint] = error
    assert push_notifications.send_push_event(WEIGHING) == 0
    assert PushSubscription.objects.filter(user=user).exists()


def test_a_stored_row_outside_the_allowlist_is_never_contacted(push):
    office = UserFactory(role=R.ROLE_OFFICE)
    UserProfile.objects.filter(user=office).update(notification_preferences=["weighing.created"])
    for endpoint in ("http://10.0.0.1/push", "https://evil.example/push", "https://fcm.googleapis.com:8443/x"):
        PushSubscriptionFactory(user=office, endpoint=endpoint)
    PushSubscriptionFactory(user=office, endpoint="https://fcm.googleapis.com/fcm/send/bad-key", p256dh="k", auth="a")
    good = PushSubscriptionFactory(user=office)
    assert push_notifications.send_push_event(WEIGHING) == 1
    assert push.endpoints() == [good.endpoint]
