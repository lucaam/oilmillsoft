"""WP-NOT, manual payment reminders (services.notices ``payment_reminder``, views.reminders;
docs/specs/amministrazione-sian-pacchetti.md §7.3, §7.4, §7.6 NOT-P01, NOT-P04-P07 and
payments §4.1 AC-46). No real message leaves: the email backend is locmem, the SMS webhook a
mock."""

import importlib
import json
import uuid
from datetime import timedelta
from decimal import Decimal

import pytest
from django.core import mail
from django.db import connection
from django.test.utils import CaptureQueriesContext
from django.utils import timezone

from oilmill import notification_prefs, realtime
from oilmill.models import (
    AdminPolicy,
    AppConfiguration,
    AuditEvent,
    CustomerNotification,
    NotificationTemplate,
    PartitaCredit,
    Payment,
    QueueTicket,
    UserProfile,
)
from oilmill.services import notices
from oilmill.tests.factories import (
    AdminPolicyFactory,
    CustomerFactory,
    PartitaCreditFactory,
    PaymentAllocationFactory,
    PaymentFactory,
    QueueTicketFactory,
    UserFactory,
)

pytestmark = pytest.mark.django_db

EMAIL = "anna.cliente@example.org"
MOBILE = "+393331234567"
R = UserProfile
ROLES = [R.ROLE_SUPERUSER, R.ROLE_ADMIN, R.ROLE_OFFICE, R.ROLE_TABLET, R.ROLE_FORKLIFT, R.ROLE_VIEWER, None]
STAFF = {R.ROLE_SUPERUSER, R.ROLE_ADMIN, R.ROLE_OFFICE}
ADMINS = {R.ROLE_SUPERUSER, R.ROLE_ADMIN}
MILL = "Frantoio Collaudo"


def _post(client, url, data, **headers):
    return client.post(url, json.dumps(data), content_type="application/json", **headers)


def _patch(client, url, data):
    return client.patch(url, json.dumps(data), content_type="application/json")


def _login(client, role):
    user = None
    if role is not None:
        user = UserFactory(role=role)
        client.force_login(user)
    client.user = user
    return client


def _enable(email=True, sms=True):
    config = AppConfiguration.get_current()
    config.mill_name = MILL
    config.notification_email_enabled = email
    config.notification_smtp_host = "smtp.example.org"
    config.notification_smtp_port = 25
    config.notification_smtp_use_tls = False
    config.notification_from_email = "frantoio@example.org"
    config.notification_sms_enabled = sms
    config.notification_sms_webhook_url = "http://sms.example/send"
    config.save()
    return config


def _customer(language="it", **fields):
    return CustomerFactory(first_name="Anna", email=EMAIL, mobile=MOBILE, preferred_language=language, **fields)


def _credit(customer=None, *, days_late=10, amount="228.52", **fields):
    """An open credit of a collected partita, ``days_late`` days past its due date."""
    customer = customer or _customer()
    ticket = QueueTicketFactory(customer=customer, status=QueueTicket.STATUS_COLLECTED)
    return PartitaCreditFactory(
        ticket=ticket, amount_due=Decimal(amount), due_date=timezone.localdate() - timedelta(days=days_late), **fields
    )


def _payment(credit, amount="50.00", hours_ago=72):
    """A payment of ``amount`` allocated to ``credit``, recorded ``hours_ago`` hours ago."""
    allocation = PaymentAllocationFactory(credit=credit, amount=Decimal(amount), payment__amount=Decimal(amount))
    Payment.objects.filter(pk=allocation.payment_id).update(recorded_at=timezone.now() - timedelta(hours=hours_ago))
    return Payment.objects.get(pk=allocation.payment_id)


def _remind(client, credits, channels, capture, **headers):
    ids = [credit if isinstance(credit, int) else credit.id for credit in credits]
    with capture(execute=True):
        return _post(client, "/api/v1/credits/remind/", {"credit_ids": ids, "channels": channels}, **headers)


@pytest.fixture
def sms(monkeypatch):
    """The SMS webhook, mocked: ``sms.calls`` are the requests it received."""

    class Hook:
        calls = []

    class Answer:
        status_code = 200
        ok = True

    def post(url, json=None, **kwargs):
        Hook.calls.append({"url": url, "json": json})
        return Answer()

    Hook.calls = []
    monkeypatch.setattr(notices.requests, "post", post)
    monkeypatch.setattr(notices.time, "sleep", lambda seconds: None)
    return Hook


@pytest.fixture
def office(client):
    return _login(client, R.ROLE_OFFICE)


@pytest.fixture
def sent(monkeypatch):
    """Every event sent to a socket group: (group, payload)."""
    events = []

    def fake_async_to_sync(send):
        return lambda group, message: events.append((group, message["payload"]))

    monkeypatch.setattr(realtime, "async_to_sync", fake_async_to_sync)
    return events


# --- roles (NOT-P07) ---------------------------------------------------------------------------


ENDPOINTS = [
    ("post", "/api/v1/credits/remind/", lambda credit: {"credit_ids": [credit.id], "channels": ["email"]}, STAFF),
    ("post", "/api/v1/credits/remind/preview/", lambda credit: {"credit_id": credit.id, "channel": "email"}, STAFF),
    ("get", "/api/v1/credits/{id}/reminders/", None, STAFF),
    ("get", "/api/v1/staff-alerts/summary/", None, STAFF),
    ("get", "/api/v1/admin-policy/notifications/", None, STAFF),
    ("patch", "/api/v1/admin-policy/notifications/", lambda credit: {"reminder_min_interval_days": 9}, ADMINS),
]


@pytest.mark.parametrize("role", ROLES)
@pytest.mark.parametrize("method, url, body, allowed", ENDPOINTS, ids=[f"{m} {u}" for m, u, _b, _a in ENDPOINTS])
def test_only_the_office_reaches_the_reminder_endpoints(client, django_capture_on_commit_callbacks, role, method, url, body, allowed):
    _enable()
    credit = _credit()
    _login(client, role)
    url = url.format(id=credit.id)
    with django_capture_on_commit_callbacks(execute=True):
        if method == "get":
            response = client.get(url)
        else:
            response = getattr(client, method)(url, json.dumps(body(credit)), content_type="application/json")
    if role in allowed:
        assert response.status_code in {200, 202}, response.content
    else:
        assert response.status_code == 403
        assert not CustomerNotification.objects.exists()
        assert not mail.outbox
        assert AdminPolicy.get_current().reminder_min_interval_days == 7


# --- sending (AC-46, NOT-P01, NOT-P04) ---------------------------------------------------------


def test_a_reminder_goes_to_the_customer_only_with_a_neutral_subject(office, sms, django_capture_on_commit_callbacks):
    _enable()
    credit = _credit()
    response = _remind(office, [credit], ["email", "sms"], django_capture_on_commit_callbacks)

    assert response.status_code == 202, response.content
    body = response.json()
    [result] = body["results"]
    assert result["credit_id"] == credit.id and result["ok"] is True and result["code"] == ""
    assert {channel: item["status"] for channel, item in result["channels"].items()} == {"email": "queued", "sms": "queued"}
    assert body["summary"] == {"credits": 1, "reminded": 1, "refused": 0, "queued": 2, "skipped": 0, "by_reason": {}}

    [message] = mail.outbox
    assert message.to == [EMAIL] and message.cc == [] and message.bcc == []
    assert message.subject == f"Riepilogo partita n. {credit.ticket.queue_number} – {MILL}"
    assert "importo 228,52 €" in message.body
    assert "sollecit" not in (message.subject + message.body).lower()
    assert [call["json"]["to"] for call in sms.calls] == [MOBILE]
    assert "228,52" in sms.calls[0]["json"]["message"]

    notifications = CustomerNotification.objects.filter(event="payment_reminder", ticket=credit.ticket)
    assert sorted(notifications.values_list("channel", "status")) == [("email", "sent"), ("sms", "sent")]
    # the notice keeps neither the text nor the recipient
    fields = {field.name for field in CustomerNotification._meta.get_fields()}
    assert not fields & {"subject", "body", "text", "message", "recipient", "email", "mobile"}


def test_the_audit_names_credit_channel_and_status_never_the_contact_or_the_text(office, sms, django_capture_on_commit_callbacks):
    _enable()
    credit = _credit()
    _remind(office, [credit], ["email", "sms"], django_capture_on_commit_callbacks)

    events = AuditEvent.objects.filter(event_type="credit.reminder_requested").order_by("id")
    assert [(event.payload["credit_id"], event.payload["channel"], event.payload["status"]) for event in events] == [
        (credit.id, "email", "queued"), (credit.id, "sms", "queued"),
    ]
    assert {event.actor_id for event in events} == {office.user.id}
    dump = json.dumps([[event.payload, event.before, event.after] for event in AuditEvent.objects.all()])
    for secret in (EMAIL, MOBILE, credit.customer.full_name, "Riepilogo", "228,52"):
        assert secret not in dump


def test_the_outcome_is_published_on_the_staff_group_only_with_ids_and_states(office, sms, sent, django_capture_on_commit_callbacks):
    _enable()
    credit = _credit()
    _remind(office, [credit], ["email"], django_capture_on_commit_callbacks)

    reminder_events = [(group, payload) for group, payload in sent if payload["event"] == "credit.reminder_updated"]
    assert {group for group, _payload in reminder_events} == {"staff"}
    assert [payload["status"] for _group, payload in reminder_events] == ["queued", "sent"]
    for _group, payload in reminder_events:
        assert set(payload) == {"event", "id", "credit_id", "ticket_id", "status"}
        assert payload["credit_id"] == credit.id
    # the tablet, the forklift and the viewer never learn of a reminder
    assert not [payload for group, payload in sent if group != "staff"]


def test_a_payment_of_two_hours_ago_refuses_the_reminder(office, django_capture_on_commit_callbacks):
    _enable()
    credit = _credit()
    _payment(credit, hours_ago=2)
    response = _remind(office, [credit], ["email"], django_capture_on_commit_callbacks)
    assert response.status_code == 409
    assert response.json()["code"] == "recent_payment"
    assert response.json()["results"][0]["code"] == "recent_payment"
    assert not CustomerNotification.objects.exists() and not mail.outbox


def test_a_voided_payment_or_one_older_than_a_day_does_not_count(office, django_capture_on_commit_callbacks):
    _enable()
    credit = _credit()
    _payment(credit, hours_ago=25)
    voided = PaymentFactory(customer=credit.customer)
    Payment.objects.filter(pk=voided.pk).update(voided_at=timezone.now())
    assert _remind(office, [credit], ["email"], django_capture_on_commit_callbacks).status_code == 202
    assert len(mail.outbox) == 1


def test_a_second_reminder_within_the_interval_is_refused(office, django_capture_on_commit_callbacks):
    _enable()
    credit = _credit()
    assert _remind(office, [credit], ["email"], django_capture_on_commit_callbacks).status_code == 202
    again = _remind(office, [credit], ["email"], django_capture_on_commit_callbacks)
    assert again.status_code == 409
    assert again.json()["code"] == "reminder_too_soon"
    assert again.json()["results"][0]["last_reminder_at"]
    assert len(mail.outbox) == 1

    # seven days later (the default) it may go again; the interval is configurable
    CustomerNotification.objects.update(created_at=timezone.now() - timedelta(days=7, minutes=1))
    assert _remind(office, [credit], ["email"], django_capture_on_commit_callbacks).status_code == 202
    CustomerNotification.objects.update(created_at=timezone.now() - timedelta(days=8))
    AdminPolicyFactory(reminder_min_interval_days=30)
    assert _remind(office, [credit], ["email"], django_capture_on_commit_callbacks).json()["code"] == "reminder_too_soon"
    assert len(mail.outbox) == 2


def test_the_interval_is_per_customer(office, django_capture_on_commit_callbacks):
    _enable()
    customer = _customer()
    first = _credit(customer)
    second = _credit(customer)
    assert _remind(office, [first], ["email"], django_capture_on_commit_callbacks).status_code == 202
    response = _remind(office, [second], ["email"], django_capture_on_commit_callbacks)
    assert response.status_code == 409 and response.json()["code"] == "reminder_too_soon"
    assert _remind(office, [_credit()], ["email"], django_capture_on_commit_callbacks).status_code == 202  # another customer
    assert len(mail.outbox) == 2


def test_a_skipped_reminder_does_not_hold_the_next_one(office, django_capture_on_commit_callbacks):
    _enable(email=False)
    credit = _credit()
    first = _remind(office, [credit], ["email"], django_capture_on_commit_callbacks)
    assert first.status_code == 202
    assert first.json()["results"][0]["channels"]["email"] == {
        "ok": False, "status": "skipped", "notification_id": CustomerNotification.objects.get().id, "code": "channel_disabled",
    }
    assert first.json()["summary"]["by_reason"] == {"channel_disabled": 1}
    _enable()
    assert _remind(office, [credit], ["email"], django_capture_on_commit_callbacks).status_code == 202
    assert len(mail.outbox) == 1


def test_consent_is_checked_only_when_the_policy_requires_it(office, django_capture_on_commit_callbacks):
    _enable()
    credit = _credit()  # consent_email is off for every customer until recorded
    assert credit.customer.consent_email is False
    AdminPolicyFactory(reminder_requires_consent=True)
    response = _remind(office, [credit], ["email"], django_capture_on_commit_callbacks)
    assert response.status_code == 202
    assert response.json()["results"][0]["channels"]["email"]["status"] == "skipped"
    assert response.json()["results"][0]["channels"]["email"]["code"] == "no_consent"
    assert not mail.outbox

    AdminPolicyFactory(reminder_requires_consent=False)  # the default: the contract
    assert _remind(office, [credit], ["email"], django_capture_on_commit_callbacks).json()["results"][0]["ok"] is True
    assert len(mail.outbox) == 1


def test_a_credit_without_residual_or_not_open_is_refused(office, django_capture_on_commit_callbacks):
    _enable()
    paid = _credit(amount="50.00")
    _payment(paid, amount="50.00", hours_ago=72)
    cancelled = _credit(status=PartitaCredit.STATUS_CANCELLED)
    response = _remind(office, [paid, cancelled, 999999], ["email"], django_capture_on_commit_callbacks)
    assert response.status_code == 409
    assert response.json()["code"] == "no_open_credit"
    assert [item["credit_id"] for item in response.json()["results"]] == [paid.id, cancelled.id, 999999]
    assert not CustomerNotification.objects.exists()


def test_a_refused_credit_does_not_stop_the_others(office, django_capture_on_commit_callbacks):
    _enable()
    refused = _credit()
    _payment(refused, hours_ago=1)
    other = _credit()
    response = _remind(office, [refused, other], ["email"], django_capture_on_commit_callbacks)
    assert response.status_code == 202
    by_credit = {item["credit_id"]: item for item in response.json()["results"]}
    assert by_credit[refused.id]["code"] == "recent_payment"
    assert by_credit[other.id]["ok"] is True
    assert response.json()["summary"]["refused"] == 1 and response.json()["summary"]["queued"] == 1
    assert mail.outbox[0].subject.startswith(f"Riepilogo partita n. {other.ticket.queue_number} ")


def test_refusals_for_different_reasons_answer_202(office, django_capture_on_commit_callbacks):
    _enable()
    recent = _credit()
    _payment(recent, hours_ago=1)
    cancelled = _credit(status=PartitaCredit.STATUS_CANCELLED)
    response = _remind(office, [recent, cancelled], ["email"], django_capture_on_commit_callbacks)
    assert response.status_code == 202
    assert response.json()["summary"]["by_reason"] == {"recent_payment": 1, "no_open_credit": 1}


def test_two_credits_of_one_customer_get_one_message_about_the_most_overdue(office, django_capture_on_commit_callbacks):
    _enable()
    customer = _customer()
    newer = _credit(customer, days_late=3, amount="55.00")
    older = _credit(customer, days_late=20, amount="228.52")
    response = _remind(office, [newer, older], ["email"], django_capture_on_commit_callbacks)
    assert response.status_code == 202
    by_credit = {item["credit_id"]: item for item in response.json()["results"]}
    assert by_credit[older.id]["ok"] is True
    assert by_credit[newer.id]["code"] == "reminder_too_soon"
    [message] = mail.outbox
    assert f"n. {older.ticket.queue_number} " in message.subject
    assert "importo 228,52 €" in message.body
    assert "da saldare 283,52 € IVA inclusa (partite aperte: 2)" in message.body


def test_customers_are_locked_in_ascending_order_whatever_the_due_dates(office, django_capture_on_commit_callbacks):
    """Two bulk requests lock the customers' credits in the same order (no deadlock): by
    customer id, then the most overdue credit of each customer first."""
    _enable()
    first_customer, second_customer = _customer(), _customer()
    assert first_customer.id < second_customer.id
    late_of_second = _credit(second_customer, days_late=40)
    recent_of_first = _credit(first_customer, days_late=2)
    response = _remind(office, [late_of_second, recent_of_first], ["email"], django_capture_on_commit_callbacks)
    assert [item["credit_id"] for item in response.json()["results"]] == [late_of_second.id, recent_of_first.id]  # the request's order
    created = list(CustomerNotification.objects.order_by("id").values_list("ticket__customer_id", flat=True))
    assert created == [first_customer.id, second_customer.id]


def test_the_amount_is_the_residual_due(office, django_capture_on_commit_callbacks):
    _enable()
    credit = _credit()
    _payment(credit, amount="28.52", hours_ago=48)
    _remind(office, [credit], ["email"], django_capture_on_commit_callbacks)
    [message] = mail.outbox
    assert "importo 200,00 €" in message.body and "da saldare 200,00 € IVA inclusa (partite aperte: 1)" in message.body


def test_an_english_customer_gets_the_english_text_with_its_separators(office, django_capture_on_commit_callbacks):
    _enable()
    credit = _credit(_customer(language="en"), amount="1234.50")
    _remind(office, [credit], ["email"], django_capture_on_commit_callbacks)
    [message] = mail.outbox
    assert message.subject == f"Summary of batch no. {credit.ticket.queue_number} – {MILL}"
    assert "amount 1,234.50 EUR" in message.body
    due = credit.due_date
    assert f"due on {due.day} {notices.EN_MONTHS[due.month - 1]} {due.year}" in message.body


def test_a_retry_with_the_same_idempotency_key_sends_once(office, django_capture_on_commit_callbacks):
    _enable()
    credit = _credit()
    key = str(uuid.uuid4())
    first = _remind(office, [credit], ["email"], django_capture_on_commit_callbacks, HTTP_IDEMPOTENCY_KEY=key)
    again = _remind(office, [credit], ["email"], django_capture_on_commit_callbacks, HTTP_IDEMPOTENCY_KEY=key)
    assert first.status_code == again.status_code == 202
    assert again.json() == first.json()
    assert len(mail.outbox) == 1 and CustomerNotification.objects.count() == 1


def test_the_task_checks_the_credit_again_before_sending(office, django_capture_on_commit_callbacks):
    _enable()
    credit = _credit()
    with django_capture_on_commit_callbacks(execute=False) as callbacks:
        response = _post(office, "/api/v1/credits/remind/", {"credit_ids": [credit.id], "channels": ["email"]})
    assert response.status_code == 202
    PartitaCredit.objects.filter(pk=credit.pk).update(status=PartitaCredit.STATUS_SETTLED)  # paid meanwhile
    for callback in callbacks:
        callback()
    notification = CustomerNotification.objects.get()
    assert (notification.status, notification.error_code) == ("skipped", "no_open_credit")
    assert not mail.outbox


def test_the_oil_ready_flow_refuses_the_reminder_event():
    with pytest.raises(ValueError):
        notices.request_notifications(1, ["email"], actor=None, event="payment_reminder")


@pytest.mark.parametrize("data, code", [
    ({"credit_ids": [], "channels": ["email"]}, "invalid_credits"),
    ({"credit_ids": ["x"], "channels": ["email"]}, "invalid_credits"),
    ({"credit_ids": [True], "channels": ["email"]}, "invalid_credits"),
    ({"credit_ids": 4, "channels": ["email"]}, "invalid_credits"),
    ({"credit_ids": [1], "channels": []}, "invalid_channels"),
    ({"credit_ids": [1], "channels": ["fax"]}, "invalid_channels"),
    ({"credit_ids": list(range(1, 202)), "channels": ["email"]}, "too_many_credits"),
])
def test_an_invalid_request_is_a_400(office, data, code):
    response = _post(office, "/api/v1/credits/remind/", data)
    assert response.status_code == 400 and response.json()["code"] == code


# --- preview (NOT-P05) -------------------------------------------------------------------------


def test_the_preview_has_the_neutral_subject_and_the_amount_in_the_customer_language(office):
    _enable()
    italian = _credit(amount="1234.56")
    english = _credit(_customer(language="en"), amount="1234.56")

    it = _post(office, "/api/v1/credits/remind/preview/", {"credit_id": italian.id, "channel": "email"})
    en = _post(office, "/api/v1/credits/remind/preview/", {"credit_id": english.id, "channel": "email"})
    assert it.status_code == en.status_code == 200
    it, en = it.json(), en.json()
    assert it["subject"] == f"Riepilogo partita n. {italian.ticket.queue_number} – {MILL}"
    assert en["subject"] == f"Summary of batch no. {english.ticket.queue_number} – {MILL}"
    assert "1.234,56 €" in it["body"] and "1,234.56 EUR" in en["body"]
    for preview in (it, en):
        assert "sollecit" not in (preview["subject"] + preview["body"]).lower()
        assert "recupero" not in preview["body"].lower()
        assert preview["warnings"] == []
        assert preview["last_payment_at"] is None and preview["last_payment"] is None
    sms = _post(office, "/api/v1/credits/remind/preview/", {"credit_id": italian.id, "channel": "sms"}).json()
    assert sms["subject"] == "" and sms["body"].startswith(f"{MILL}: riepilogo partita n. {italian.ticket.queue_number}")
    assert not mail.outbox and not CustomerNotification.objects.exists()  # a preview sends nothing


def test_the_preview_shows_the_last_payment_and_what_would_stop_the_send(office):
    _enable(email=False)
    credit = _credit()
    payment = _payment(credit, amount="28.52", hours_ago=3)
    preview = _post(office, "/api/v1/credits/remind/preview/", {"credit_id": credit.id, "channel": "email"}).json()
    assert preview["last_payment"] == {"id": payment.id, "received_on": str(payment.received_on), "amount": "28.52", "method": "cash"}
    assert preview["last_payment_at"]
    assert [item["code"] for item in preview["warnings"]] == ["recent_payment", "channel_disabled"]
    assert "200,00 €" in preview["body"]  # the residual


def test_the_total_of_a_reminder_is_net_of_the_customers_advances(office, django_capture_on_commit_callbacks):
    _enable()
    credit = _credit()
    advance = PaymentFactory(customer=credit.customer, amount=Decimal("50.00"), method="pos")
    Payment.objects.filter(pk=advance.pk).update(recorded_at=timezone.now() - timedelta(days=3))
    preview = _post(office, "/api/v1/credits/remind/preview/", {"credit_id": credit.id, "channel": "email"}).json()
    assert preview["warnings"] == []
    assert "importo 228,52 €" in preview["body"] and "In totale risultano da saldare 178,52 €" in preview["body"]

    PaymentFactory(customer=credit.customer, amount=Decimal("178.52"), method="pos")
    Payment.objects.update(recorded_at=timezone.now() - timedelta(days=3))
    covered = _post(office, "/api/v1/credits/remind/preview/", {"credit_id": credit.id, "channel": "email"}).json()
    assert [item["code"] for item in covered["warnings"]] == ["advances_cover_the_debt"]
    response = _remind(office, [credit], ["email"], django_capture_on_commit_callbacks)
    assert (response.status_code, response.json()["code"]) == (409, "advances_cover_the_debt")
    assert not CustomerNotification.objects.exists() and not mail.outbox


def test_the_preview_without_template_or_open_credit_is_a_409(office):
    credit = _credit()
    NotificationTemplate.objects.filter(event="payment_reminder", channel="sms").update(is_active=False)
    response = _post(office, "/api/v1/credits/remind/preview/", {"credit_id": credit.id, "channel": "sms"})
    assert response.status_code == 409 and response.json()["code"] == "no_template"

    settled = _credit(status=PartitaCredit.STATUS_SETTLED)
    response = _post(office, "/api/v1/credits/remind/preview/", {"credit_id": settled.id, "channel": "email"})
    assert response.status_code == 409 and response.json()["code"] == "no_open_credit"
    assert _post(office, "/api/v1/credits/remind/preview/", {"credit_id": 999999, "channel": "email"}).status_code == 404
    assert _post(office, "/api/v1/credits/remind/preview/", {"credit_id": credit.id, "channel": "fax"}).status_code == 400


def test_the_preview_falls_back_on_the_italian_template():
    _enable()
    credit = _credit(_customer(language="en"))
    NotificationTemplate.objects.filter(event="payment_reminder", language="en").update(is_active=False)
    preview = notices.preview_reminder(credit.id, "email")
    assert preview["language"] == "it" and preview["subject"].startswith("Riepilogo partita n.")


# --- history -----------------------------------------------------------------------------------


def test_the_history_lists_the_reminders_of_the_credit_without_text_or_contact(office, django_capture_on_commit_callbacks):
    _enable(sms=False)
    credit = _credit()
    other = _credit()
    _remind(office, [credit, other], ["email", "sms"], django_capture_on_commit_callbacks)
    body = office.get(f"/api/v1/credits/{credit.id}/reminders/").json()
    assert body["credit_id"] == credit.id
    assert sorted((item["channel"], item["status"], item["error_code"]) for item in body["results"]) == [
        ("email", "sent", ""), ("sms", "skipped", "channel_disabled"),
    ]
    for item in body["results"]:
        assert set(item) == {"id", "ticket_id", "channel", "language", "status", "error_code", "created_at", "sent_at", "requested_by_username"}
        assert item["ticket_id"] == credit.ticket_id
        assert item["requested_by_username"] == office.user.username
    assert office.get("/api/v1/credits/999999/reminders/").status_code == 404


def test_the_history_costs_the_same_queries_with_1_and_20_reminders(office):
    credit = _credit()
    requester = UserFactory(role=R.ROLE_OFFICE)

    def add(count):
        for _ in range(count):
            CustomerNotification.objects.create(
                ticket=credit.ticket, event="payment_reminder", channel="email", status="sent", requested_by=requester
            )

    def queries():
        with CaptureQueriesContext(connection) as captured:
            response = office.get(f"/api/v1/credits/{credit.id}/reminders/")
            assert response.status_code == 200
        return len(captured), len(response.json()["results"])

    add(1)
    one, rows = queries()
    assert rows == 1
    add(19)
    assert queries() == (one, 20)


# --- the policy --------------------------------------------------------------------------------


def test_the_policy_section_is_read_by_the_office_and_changed_by_the_admins(client):
    _login(client, R.ROLE_OFFICE)
    data = client.get("/api/v1/admin-policy/notifications/").json()
    assert {key: value for key, value in data.items() if key != "updated_at"} == {
        "reminder_min_interval_days": 7, "reminder_requires_consent": False, "push_enabled": True,
        "push_staff_events": False, "staff_digest_enabled": True, "updated_by_username": None,
    }
    assert _patch(client, "/api/v1/admin-policy/notifications/", {"reminder_min_interval_days": 3}).status_code == 403

    admin = UserFactory(role=R.ROLE_ADMIN)
    client.force_login(admin)
    response = _patch(client, "/api/v1/admin-policy/notifications/", {"reminder_min_interval_days": 14, "push_staff_events": True})
    assert response.status_code == 200
    assert response.json()["reminder_min_interval_days"] == 14 and response.json()["push_staff_events"] is True
    assert response.json()["updated_by_username"] == admin.username
    policy = AdminPolicy.get_current()
    assert (policy.reminder_min_interval_days, policy.push_staff_events, policy.updated_by_id) == (14, True, admin.id)
    event = AuditEvent.objects.get(event_type="policy.changed")
    assert event.actor_id == admin.id
    assert event.payload == {
        "section": "notifications",
        "before": {"reminder_min_interval_days": 7, "push_staff_events": False},
        "after": {"reminder_min_interval_days": 14, "push_staff_events": True},
    }
    # the same values again: no change, no audit
    assert _patch(client, "/api/v1/admin-policy/notifications/", {"reminder_min_interval_days": 14}).status_code == 200
    assert AuditEvent.objects.filter(event_type="policy.changed").count() == 1


@pytest.mark.parametrize("data, field", [
    ({"reminder_min_interval_days": 0}, "reminder_min_interval_days"),
    ({"reminder_min_interval_days": 366}, "reminder_min_interval_days"),
    ({"reminder_min_interval_days": "sette"}, "reminder_min_interval_days"),
    ({"reminder_min_interval_days": 7.5}, "reminder_min_interval_days"),
    ({"reminder_min_interval_days": True}, "reminder_min_interval_days"),
    ({"reminder_requires_consent": "yes"}, "reminder_requires_consent"),
    ({"staff_digest_enabled": None}, "staff_digest_enabled"),
    ({"self_use_policy": "block"}, "self_use_policy"),  # another section's field
])
def test_an_invalid_policy_is_a_400_with_the_field(client, data, field):
    _login(client, R.ROLE_ADMIN)
    response = _patch(client, "/api/v1/admin-policy/notifications/", data)
    assert response.status_code == 400
    assert response.json()["code"] == "invalid_policy" and field in response.json()["errors"]
    assert AdminPolicy.get_current().reminder_min_interval_days == 7
    assert not AuditEvent.objects.filter(event_type="policy.changed").exists()


# --- the templates and the preferences (E0 follow-ups) ----------------------------------------


def test_the_reminder_templates_can_be_saved_and_previewed_with_their_placeholders(client):
    _login(client, R.ROLE_ADMIN)
    _enable()
    template = NotificationTemplate.objects.get(event="payment_reminder", channel="email", language="it")
    # saving the seeded text as it is used to fail: {amount_due} was not a placeholder
    saved = _patch(client, f"/api/v1/notification-templates/{template.id}/", {"subject": template.subject, "body": template.body})
    assert saved.status_code == 200, saved.content
    preview = _post(client, f"/api/v1/notification-templates/{template.id}/preview/", {}).json()
    assert "importo 228,52 €" in preview["body"] and "283,52 €" in preview["body"] and "partite aperte: 2" in preview["body"]
    assert preview["subject"] == f"Riepilogo partita n. 12 – {MILL}"
    refused = _patch(client, f"/api/v1/notification-templates/{template.id}/", {"body": "{importo}"})
    assert refused.status_code == 400 and refused.json()["code"] == "invalid_placeholder"
    # a new template of the event is accepted
    NotificationTemplate.objects.filter(pk=template.pk).delete()
    created = _post(client, "/api/v1/notification-templates/", {
        "event": "payment_reminder", "channel": "email", "language": "it", "subject": "Riepilogo {queue_number}", "body": "{open_total}",
    })
    assert created.status_code == 201, created.content


def test_each_event_names_its_own_placeholders():
    assert notices.text_errors("{amount_due} {portal_url}") == []  # any event's, without the event
    assert [item["placeholder"] for item in notices.text_errors("{portal_url}", event="payment_reminder")] == ["portal_url"]
    assert [item["placeholder"] for item in notices.text_errors("{open_total}", event="oil_ready")] == ["open_total"]
    assert set(notices.PLACEHOLDERS_BY_EVENT["payment_reminder"]) >= {"amount_due", "due_date", "open_total", "partita_count"}


def test_all_notifications_off_stays_off_and_reading_the_profile_never_writes(client):
    user = UserFactory(role=R.ROLE_TABLET)
    client.force_login(user)
    response = _patch(client, "/api/v1/me/", {"notification_preferences": []})
    assert response.status_code == 200
    assert response.json()["notification_preferences"] == []
    saved_at = UserProfile.objects.get(user=user).updated_at

    with CaptureQueriesContext(connection) as queries:
        body = client.get("/api/v1/me/").json()
    assert body["notification_preferences"] == []  # the user's choice, not the role's defaults
    profile = UserProfile.objects.get(user=user)
    assert profile.notification_preferences == []
    assert profile.updated_at == saved_at
    profile_writes = [
        q["sql"] for q in queries.captured_queries
        if q["sql"].lstrip().upper().startswith(("UPDATE", "INSERT")) and "oilmill_userprofile" in q["sql"]
    ]
    assert profile_writes == []  # the session may be saved; the profile never is


@pytest.mark.parametrize("body, code, field, detail", [
    ({"notification_preferences": "queue.updated"}, "invalid_value", "notification_preferences",
     "Le preferenze di notifica sono un elenco."),
    ({"auto_close_fullscreen_views": "forse"}, "invalid_boolean", "auto_close_fullscreen_views", "Indica vero o falso."),
])
def test_a_profile_patch_of_the_wrong_type_is_a_400_with_its_code(client, body, code, field, detail):
    user = UserFactory(role=R.ROLE_OFFICE)
    client.force_login(user)
    before = UserProfile.objects.get(user=user)
    response = _patch(client, "/api/v1/me/", body)
    assert (response.status_code, response.json()["code"], response.json()["field"], response.json()["detail"]) == (
        400, code, field, detail)
    after = UserProfile.objects.get(user=user)
    assert (after.notification_preferences, after.auto_close_fullscreen_views, after.updated_at) == (
        before.notification_preferences, before.auto_close_fullscreen_views, before.updated_at)


def test_the_preferences_keep_every_notification_type(client):
    user = UserFactory(role=R.ROLE_OFFICE)
    client.force_login(user)
    chosen = ["queue.updated", "credit.overdue", "oil_correction.requested", "sian.due", "invented.type"]
    kept = ["queue.updated", "credit.overdue", "oil_correction.requested", "sian.due"]
    response = _patch(client, "/api/v1/me/", {"notification_preferences": chosen})
    assert response.status_code == 200
    assert response.json()["notification_preferences"] == kept
    assert client.get("/api/v1/me/").json()["notification_preferences"] == kept
    assert UserProfile.objects.get(user=user).notification_preferences == kept
    every = notification_prefs.NOTIFICATION_TYPES
    assert _patch(client, "/api/v1/me/", {"notification_preferences": every}).json()["notification_preferences"] == every


@pytest.mark.parametrize("role", [R.ROLE_TABLET, R.ROLE_FORKLIFT, R.ROLE_VIEWER])
def test_the_preferences_of_a_role_outside_the_staff_keep_only_its_types(client, role):
    """PATCH /me/ filters with notification_prefs.types_for(role): the office types (staff
    group) are never saved for a tablet, a forklift or a viewer."""
    user = UserFactory(role=role)
    client.force_login(user)
    chosen = ["weighing.created", "credit.overdue", "oil_correction.requested", "compliance.override", "queue.updated"]
    response = _patch(client, "/api/v1/me/", {"notification_preferences": chosen})
    assert response.status_code == 200
    assert response.json()["notification_preferences"] == ["weighing.created", "queue.updated"]
    assert UserProfile.objects.get(user=user).notification_preferences == ["weighing.created", "queue.updated"]


def test_the_staff_types_are_on_by_default_for_the_staff_only():
    for role in (R.ROLE_SUPERUSER, R.ROLE_ADMIN, R.ROLE_OFFICE):
        assert set(notification_prefs.STAFF_TYPES) <= set(notification_prefs.default_preferences_for(role))
        assert notification_prefs.types_for(role) == notification_prefs.NOTIFICATION_TYPES
    for role in (R.ROLE_TABLET, R.ROLE_FORKLIFT, R.ROLE_VIEWER, "unknown"):
        assert not set(notification_prefs.STAFF_TYPES) & set(notification_prefs.default_preferences_for(role))
        assert notification_prefs.types_for(role) == notification_prefs.OPERATIONS_TYPES


def test_the_seed_0067_adds_the_types_of_notification_prefs():
    """NOT-P06: the migration's copy of the staff types is the list of notification_prefs (the
    seed itself, forward and back, is tested in test_schema_credits_stock_compliance.py)."""
    seed = importlib.import_module("oilmill.migrations.0067_not_seed_reminders")
    later = importlib.import_module("oilmill.migrations.0070_portal_locked_preference")  # portal.locked
    review = importlib.import_module("oilmill.migrations.0074_threshold_crossed_preference")  # the domain review A3
    haccp = importlib.import_module("oilmill.migrations.0103_wgh_haccp_document_preferences")  # WG-H, wave G
    booking = importlib.import_module("oilmill.migrations.0120_whb_booking_requested_preferences")  # WH-B, wave H
    copies = list(seed.STAFF_TYPES) + list(later.TYPES) + list(review.TYPES) + list(haccp.TYPES) + list(booking.TYPES)
    assert copies == notification_prefs.STAFF_TYPES
    assert NotificationTemplate.objects.filter(event="payment_reminder").count() == 4
    for template in NotificationTemplate.objects.filter(event="payment_reminder"):
        assert notices.text_errors(template.subject, event="payment_reminder") == []
        assert notices.text_errors(template.body, event="payment_reminder") == []
