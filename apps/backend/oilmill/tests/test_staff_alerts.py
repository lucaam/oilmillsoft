"""WP-NOT, the office's events and the morning digest (services.staff_alerts;
docs/specs/amministrazione-sian-pacchetti.md §7.3, §7.6 NOT-P02 and NOT-P07, payments §4.1
AC-40-AC-42)."""

import json
from datetime import timedelta
from decimal import Decimal

import pytest
from asgiref.sync import async_to_sync
from channels.testing import WebsocketCommunicator
from django.test import Client
from django.utils import timezone

from oilmill import realtime, tasks
from oilmill.models import AuditEvent, OilCorrection, PartitaCredit, ReconciliationItem, UserProfile
from oilmill.services import staff_alerts
from oilmill.tests.factories import (
    AdminPolicyFactory,
    OilCorrectionFactory,
    PartitaCreditFactory,
    PaymentAllocationFactory,
    ReconciliationItemFactory,
    UserFactory,
)

pytestmark = pytest.mark.django_db

R = UserProfile
ROLES = [R.ROLE_SUPERUSER, R.ROLE_ADMIN, R.ROLE_OFFICE, R.ROLE_TABLET, R.ROLE_FORKLIFT, R.ROLE_VIEWER, None]
STAFF = {R.ROLE_SUPERUSER, R.ROLE_ADMIN, R.ROLE_OFFICE}
ALLOWED_KEYS = {"event", "count", "id", "status"}


@pytest.fixture
def sent(monkeypatch):
    """Every event sent to a socket group: (group, payload)."""
    events = []

    def fake_async_to_sync(send):
        return lambda group, message: events.append((group, message["payload"]))

    monkeypatch.setattr(realtime, "async_to_sync", fake_async_to_sync)
    return events


@pytest.fixture
def pushed(monkeypatch):
    """The office pushes asked for (send_staff_push, mocked)."""
    calls = []
    monkeypatch.setattr("oilmill.push_notifications.send_staff_push", calls.append)
    return calls


def _credit(days_late, **fields):
    return PartitaCreditFactory(due_date=timezone.localdate() - timedelta(days=days_late), **fields)


def _aged(model, instance, field, **delta):
    model.objects.filter(pk=instance.pk).update(**{field: timezone.now() - timedelta(**delta)})
    instance.refresh_from_db()
    return instance


def _scenario():
    """3 credits overdue and never reported, plus some that must not count; 1 correction pending
    for 25 hours and 1 for 2; 2 reconciliation items open for 4 days and 1 for 1 day."""
    new_overdue = [_credit(1), _credit(5), _credit(30)]
    reported = _credit(3, overdue_notified_at=timezone.now() - timedelta(days=2))
    not_due = _credit(0)  # due today: not overdue yet
    settled = _credit(10, status=PartitaCredit.STATUS_SETTLED)
    paid = _credit(10, amount_due=Decimal("27.00"))
    PaymentAllocationFactory(credit=paid, amount=Decimal("27.00"))
    old_correction = _aged(OilCorrection, OilCorrectionFactory(), "requested_at", hours=25)
    _aged(OilCorrection, OilCorrectionFactory(), "requested_at", hours=2)
    old_items = [_aged(ReconciliationItem, ReconciliationItemFactory(), "detected_at", days=4) for _ in range(2)]
    young_item = _aged(ReconciliationItem, ReconciliationItemFactory(), "detected_at", days=1)
    return {
        "new_overdue": new_overdue, "reported": reported, "not_due": not_due, "settled": settled, "paid": paid,
        "old_correction": old_correction, "old_items": old_items, "young_item": young_item,
    }


def _staff_events(sent):
    return [payload for group, payload in sent if group == "staff"]


# --- the morning digest (NOT-P02, AC-40) -------------------------------------------------------


def test_the_digest_publishes_one_count_per_kind_to_the_staff_group(sent, django_capture_on_commit_callbacks):
    data = _scenario()
    with django_capture_on_commit_callbacks(execute=True):
        counts = staff_alerts.run_digest()

    assert counts == {"credit.overdue": 3, "oil_correction.reminder": 1, "reconciliation.digest": 2, "sian.due": 0,
                      "haccp.document_expired": 0, "haccp.document_expiring": 0}
    assert _staff_events(sent) == [
        {"event": "credit.overdue", "count": 3},
        {"event": "oil_correction.reminder", "count": 1},
        {"event": "reconciliation.digest", "count": 2},
    ]
    assert {group for group, _payload in sent} == {"staff"}

    notified = set(PartitaCredit.objects.filter(overdue_notified_at__isnull=False).values_list("id", flat=True))
    assert notified == {credit.id for credit in data["new_overdue"]} | {data["reported"].id}
    reminded = set(ReconciliationItem.objects.filter(last_reminded_at__isnull=False).values_list("id", flat=True))
    assert reminded == {item.id for item in data["old_items"]}

    event = AuditEvent.objects.get(event_type="staff.digest_sent")
    assert event.actor_id is None and event.actor_type == AuditEvent.ACTOR_SYSTEM
    assert event.payload == {
        "day": timezone.localdate().isoformat(),
        "credit_overdue": 3, "oil_correction_reminder": 1, "reconciliation_digest": 2, "sian_due": 0,
        "haccp_document_expired": 0, "haccp_document_expiring": 0,
    }


def test_the_second_run_of_the_day_publishes_nothing(sent, django_capture_on_commit_callbacks):
    _scenario()
    with django_capture_on_commit_callbacks(execute=True):
        staff_alerts.run_digest()
    sent.clear()
    late = _credit(2)  # overdue, but the digest of the day has gone
    with django_capture_on_commit_callbacks(execute=True):
        assert staff_alerts.run_digest() is None
    assert sent == []
    late.refresh_from_db()
    assert late.overdue_notified_at is None
    assert AuditEvent.objects.filter(event_type="staff.digest_sent").count() == 1


def test_the_next_day_only_what_is_new_or_still_waiting(sent, django_capture_on_commit_callbacks):
    data = _scenario()
    with django_capture_on_commit_callbacks(execute=True):
        staff_alerts.run_digest()
    sent.clear()
    tomorrow = timezone.now() + timedelta(days=1)
    with django_capture_on_commit_callbacks(execute=True):
        counts = staff_alerts.run_digest(now=tomorrow)
    # the credit due today is overdue tomorrow; the others were already reported
    assert counts["credit.overdue"] == 1
    data["not_due"].refresh_from_db()
    assert data["not_due"].overdue_notified_at == tomorrow
    # the corrections still pending are recalled every day (the one of 2 hours is 26 hours old)
    assert counts["oil_correction.reminder"] == 2
    assert {payload["event"] for payload in _staff_events(sent)} == {"credit.overdue", "oil_correction.reminder", "reconciliation.digest"}


def test_with_the_digest_off_nothing_happens(sent, django_capture_on_commit_callbacks):
    data = _scenario()
    AdminPolicyFactory(staff_digest_enabled=False)
    with django_capture_on_commit_callbacks(execute=True):
        assert staff_alerts.run_digest() is None
    assert sent == []
    # only the credit reported two days ago carries the mark
    assert list(PartitaCredit.objects.filter(overdue_notified_at__isnull=False).values_list("id", flat=True)) == [data["reported"].id]
    assert not ReconciliationItem.objects.filter(last_reminded_at__isnull=False).exists()
    assert not AuditEvent.objects.filter(event_type="staff.digest_sent").exists()


def test_the_reconciliation_threshold_is_the_policy(sent, django_capture_on_commit_callbacks):
    _scenario()
    AdminPolicyFactory(reconciliation_reminder_days=5)
    with django_capture_on_commit_callbacks(execute=True):
        counts = staff_alerts.run_digest()
    assert counts["reconciliation.digest"] == 0
    assert "reconciliation.digest" not in {payload["event"] for payload in _staff_events(sent)}
    assert not ReconciliationItem.objects.filter(last_reminded_at__isnull=False).exists()


def test_the_digest_counts_and_marks_the_same_items_at_its_own_time(sent, django_capture_on_commit_callbacks):
    """One rule (reconciliation.count_open, WP-PAG+ADM-5): the items open for more than
    ``reconciliation_reminder_days`` at the digest's time, counted and marked alike."""
    old = _aged(ReconciliationItem, ReconciliationItemFactory(), "detected_at", days=4)
    borderline = _aged(ReconciliationItem, ReconciliationItemFactory(), "detected_at", hours=60)  # 2.5 days
    _aged(ReconciliationItem, ReconciliationItemFactory(), "detected_at", days=1)
    tomorrow = timezone.now() + timedelta(days=1)  # the borderline item is 3.5 days old by then
    with django_capture_on_commit_callbacks(execute=True):
        counts = staff_alerts.run_digest(now=tomorrow)
    reminded = set(ReconciliationItem.objects.filter(last_reminded_at=tomorrow).values_list("id", flat=True))
    assert reminded == {old.id, borderline.id}
    assert counts["reconciliation.digest"] == len(reminded) == 2
    assert {"event": "reconciliation.digest", "count": 2} in _staff_events(sent)


def test_the_sian_deadlines_are_counted_together(sent, monkeypatch, django_capture_on_commit_callbacks):
    monkeypatch.setattr("oilmill.services.sian.review.due_counts", lambda day: {"due_soon": 1, "overdue": 2})
    with django_capture_on_commit_callbacks(execute=True):
        counts = staff_alerts.run_digest()
    assert counts == {"credit.overdue": 0, "oil_correction.reminder": 0, "reconciliation.digest": 0, "sian.due": 3,
                      "haccp.document_expired": 0, "haccp.document_expiring": 0}
    assert _staff_events(sent) == [{"event": "sian.due", "count": 3}]


def test_with_nothing_to_report_nothing_is_published_but_the_day_is_done(sent, django_capture_on_commit_callbacks):
    with django_capture_on_commit_callbacks(execute=True):
        assert staff_alerts.run_digest() == {"credit.overdue": 0, "oil_correction.reminder": 0, "reconciliation.digest": 0,
                                             "sian.due": 0, "haccp.document_expired": 0, "haccp.document_expiring": 0}
    assert sent == []
    assert staff_alerts.already_sent(timezone.localdate())


def test_the_beat_task_runs_the_digest():
    _credit(4)
    assert tasks.daily_digest.apply().get() is None
    assert AuditEvent.objects.get(event_type="staff.digest_sent").payload["credit_overdue"] == 1


def test_redis_down_never_stops_the_digest(monkeypatch, django_capture_on_commit_callbacks):
    """AC-41: the channel layer raises; the digest marks, audits and returns."""

    def broken_layer():
        raise ConnectionError("redis down")

    monkeypatch.setattr(realtime, "get_channel_layer", broken_layer)
    data = _scenario()
    with django_capture_on_commit_callbacks(execute=True):
        counts = staff_alerts.run_digest()
    assert counts["credit.overdue"] == 3
    assert all(PartitaCredit.objects.get(pk=credit.pk).overdue_notified_at for credit in data["new_overdue"])
    assert AuditEvent.objects.filter(event_type="staff.digest_sent").exists()


def test_the_digest_events_carry_counts_only(sent, django_capture_on_commit_callbacks):
    """AC-42: no name, tax code, VAT number, phone, email, address or amount."""
    data = _scenario()
    with django_capture_on_commit_callbacks(execute=True):
        staff_alerts.run_digest()
    dump = json.dumps(sent)
    for credit in data["new_overdue"]:
        assert credit.customer.full_name not in dump and credit.customer.customer_number not in dump
    for _group, payload in sent:
        assert set(payload) <= ALLOWED_KEYS
    # the ids are allowed and are sequences that can read as an amount: the amounts are looked for without them
    amounts = json.dumps([(group, {key: value for key, value in payload.items() if key != "id"}) for group, payload in sent])
    assert "228" not in amounts and "55.00" not in amounts


# --- publish and the filtered push -------------------------------------------------------------


def test_the_office_events_are_pushed_only_while_the_policy_allows_it(sent, pushed, django_capture_on_commit_callbacks):
    with django_capture_on_commit_callbacks(execute=True):
        staff_alerts.publish("oil_correction.requested", id=5, batch_id=8, ticket_id=13)
    assert pushed == []
    assert sent == [("staff", {"event": "oil_correction.requested", "id": 5, "batch_id": 8, "ticket_id": 13})]

    AdminPolicyFactory(push_staff_events=True)
    with django_capture_on_commit_callbacks(execute=True) as callbacks:
        staff_alerts.publish("oil_correction.requested", id=5, batch_id=8, ticket_id=13, full_name="Mario Rossi")
        staff_alerts.publish("credit.updated", id=7)  # synchronisation only: never a push
        assert pushed == []  # not before the commit
    assert len(callbacks) == 3
    assert pushed == [{"event": "oil_correction.requested", "id": 5, "batch_id": 8, "ticket_id": 13}]


def test_a_failing_push_never_reaches_the_caller(monkeypatch, django_capture_on_commit_callbacks):
    AdminPolicyFactory(push_staff_events=True)

    def broken(payload):
        raise RuntimeError("push service down")

    def broken_layer():
        raise ConnectionError("redis down")

    monkeypatch.setattr("oilmill.push_notifications.send_staff_push", broken)
    monkeypatch.setattr(realtime, "get_channel_layer", broken_layer)
    with django_capture_on_commit_callbacks(execute=True) as callbacks:
        staff_alerts.publish("credit.overdue", count=2)
    assert len(callbacks) == 2  # both ran and swallowed their failures


# --- the panel's summary -----------------------------------------------------------------------


@pytest.mark.parametrize("role", ROLES)
def test_the_summary_counts_what_needs_the_office(client, role):
    _scenario()
    if role is not None:
        client.force_login(UserFactory(role=role))
    response = client.get("/api/v1/staff-alerts/summary/")
    if role not in STAFF:
        assert response.status_code == 403
        return
    assert response.status_code == 200
    # every overdue credit with a residual (reported or not), every pending correction, every
    # open item; the SIAN deadlines come with wave F
    assert response.json() == {"overdue_credits": 4, "pending_corrections": 2, "open_items": 3, "sian_due": 0, "locked_links": 0,
                               "haccp_documents": 0}


# --- the staff socket (NOT-P07) -----------------------------------------------------------------

ORIGIN = (b"origin", b"http://localhost:5176")


def _session_header(user):
    client = Client()
    client.force_login(user)
    return (b"cookie", f"sessionid={client.cookies['sessionid'].value}".encode())


@pytest.mark.django_db(transaction=True)
@pytest.mark.parametrize("role", [R.ROLE_TABLET, R.ROLE_FORKLIFT])
def test_the_staff_socket_refuses_the_tablet_and_the_forklift(role):
    from config.asgi import application

    headers = [ORIGIN, _session_header(UserFactory(role=role))]

    async def scenario():
        communicator = WebsocketCommunicator(application, "/ws/staff/", headers=headers)
        await communicator.connect()
        assert (await communicator.receive_output()) == {"type": "websocket.close", "code": 4403}

    async_to_sync(scenario)()
