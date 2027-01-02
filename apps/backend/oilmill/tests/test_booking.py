"""The online booking of the milling (docs/specs/parere-ondata-h.md §3): calendars and slots, the capacity
under the slot's lock, the public request with the contact's code and the privacy information, the office's
confirmation and cancellation, the no-shows, the bookings held for the office in ``auto``, the contact's limit
and the daily cap of the codes, the check-in that links the partita, the queue priority, the retention, the
notices, the permissions by role, the throttling and no personal data in the public payloads, the audit or the
events. The acceptance criteria B-01...B-10 are named in the tests."""

import hashlib
import importlib
import json
import re
from datetime import datetime, time, timedelta
from decimal import Decimal

import pytest
from django.apps import apps as django_apps
from django.contrib.auth.hashers import check_password
from django.contrib.auth.models import AnonymousUser
from django.core import mail
from django.core.cache import cache
from django.db import IntegrityError, connection, transaction
from django.test.utils import CaptureQueriesContext
from django.utils import timezone

from oilmill import realtime
from oilmill.models import (
    AdminPolicy,
    AppConfiguration,
    AuditEvent,
    Booking,
    BookingCalendar,
    BookingClosure,
    BookingSlot,
    BookingVerification,
    CustomerNotification,
    NotificationTemplate,
    PrivacyNotice,
    QueueTicket,
    UserProfile,
)
from oilmill.notification_prefs import STAFF_TYPES
from oilmill.public_payloads import (
    BOOKING_CREATED_FIELDS,
    BOOKING_LINE_FIELDS,
    BOOKING_PUBLIC_FIELDS,
    BOOKING_SLOT_FIELDS,
)
from oilmill.services import booking as service
from oilmill.services import booking_notices, notices, staff_alerts
from oilmill.services import queue as queue_service
from oilmill.services import weighings as weighing_service
from oilmill.tests.factories import (
    AdminPolicyFactory,
    CustomerFactory,
    ProcessingLineFactory,
    QueueTicketFactory,
    UserFactory,
    WeighingFactory,
)
from oilmill.tests.lock_helpers import interleave
from oilmill.throttling import PublicBookingRateThrottle, PublicBookingReadRateThrottle, PublicUnlockRateThrottle

D = Decimal
B = Booking
R = UserProfile
ROLES = [R.ROLE_SUPERUSER, R.ROLE_ADMIN, R.ROLE_OFFICE, R.ROLE_TABLET, R.ROLE_FORKLIFT, R.ROLE_VIEWER]
STAFF = (R.ROLE_SUPERUSER, R.ROLE_ADMIN, R.ROLE_OFFICE)
READERS = (*STAFF, R.ROLE_TABLET)
ANON = AnonymousUser()
NAME = "Mario Rossi"
PHONE = "+39 333 1234512"
EMAIL = "mario.rossi@example.org"
# what a public payload, the audit or an event must never carry (B-03, B-09)
PERSONAL = ("Mario", "Rossi", "1234512", "3331234512", "mario.rossi", "example.org")
PUBLIC = "/api/v1/public/booking/"
OFFICE = "/api/v1/booking/"
EVERY_HOUR = {day: [["00:00", "23:00"]] for day in BookingCalendar.WEEKDAYS}
SCHEMA_0118 = importlib.import_module("oilmill.migrations.0118_whb_booking_schema")
PREFERENCES_0120 = importlib.import_module("oilmill.migrations.0120_whb_booking_requested_preferences")


pytestmark = pytest.mark.usefixtures("clean_cache")  # the throttle buckets of the public pages


@pytest.fixture
def office():
    return UserFactory(role=R.ROLE_OFFICE)


@pytest.fixture
def tablet():
    return UserFactory(role=R.ROLE_TABLET)


class SmsResponse:
    def __init__(self, status_code):
        self.status_code = status_code
        self.ok = status_code < 400


@pytest.fixture
def sms(monkeypatch):
    """The SMS channel enabled, its webhook mocked: ``sms.calls`` are the messages that left."""

    class Hook:
        calls = []

    def post(url, json=None, **kwargs):
        Hook.calls.append(json)
        return SmsResponse(200)

    Hook.calls = []
    monkeypatch.setattr(notices.requests, "post", post)
    monkeypatch.setattr(notices.time, "sleep", lambda seconds: None)
    config = AppConfiguration.get_current()
    config.mill_name = "Frantoio Prova"
    config.notification_sms_enabled = True
    config.notification_sms_webhook_url = "http://sms.example/send"
    config.save()
    return Hook


def _json(client, method, url, body=None):
    return getattr(client, method)(url, body if body is not None else {}, content_type="application/json")


def _line(capacity="8.00"):
    return ProcessingLineFactory(capacity_t_per_8h=D(capacity))


def _calendar(line=None, **fields):
    return BookingCalendar.objects.create(line=line or _line(), weekly_hours=fields.pop("weekly_hours", EVERY_HOUR), **fields)


def _start(days=3, hour=9):
    day = timezone.localdate() + timedelta(days=days)
    return timezone.make_aware(datetime.combine(day, time(hour, 0)), timezone.get_current_timezone())


def _notice(**fields):
    version = (PrivacyNotice.objects.order_by("-version").values_list("version", flat=True).first() or 0) + 1
    return PrivacyNotice.objects.create(version=version, title="Informativa", body_it="Testo dell'informativa.", **fields)


def _enable(confirmation="manual", **fields):
    notice = service.current_notice() or _notice()
    AdminPolicyFactory(booking_enabled=True, booking_confirmation=confirmation, **fields)
    return notice


def _body(calendar, starts, **over):
    notice = service.current_notice()
    body = {
        "line_id": calendar.line_id, "starts_at": starts.isoformat(), "estimated_kg": "300", "contact_name": NAME,
        "contact_phone": PHONE, "privacy_notice_version": notice.version if notice else None, "privacy_acknowledged": True,
    }
    body.update(over)
    return body


def _request(client, calendar, starts, **over):
    return _json(client, "post", PUBLIC, _body(calendar, starts, **over))


def _held(calendar, starts, amount, actor, now=None, **over):
    """A booking of the office, confirmed (unless ``confirm=False``), holding ``amount`` kg of the slot."""
    body = {"line_id": calendar.line_id, "starts_at": starts.isoformat(), "estimated_kg": str(amount), "contact_name": "Ufficio",
            **over}
    booking, token, _warnings = service.create_by_office(body, actor=actor, now=now)
    return booking, token


def _next_slot(calendar, after):
    """The calendar's first slot starting at or after ``after`` (today or tomorrow)."""
    day = timezone.localtime(after).date()
    return next(starts for starts, _ends in service.calendar_slots(calendar, day, day + timedelta(days=1)) if starts >= after)


def _row(calendar, starts, status, **fields):
    """A booking written straight in the database (history, old bookings)."""
    slot, _ = BookingSlot.objects.get_or_create(calendar=calendar, line=calendar.line, starts_at=starts,
                                                defaults={"ends_at": starts + timedelta(minutes=calendar.slot_minutes)})
    code = f"PR-T{Booking.objects.count():03d}"
    return Booking.objects.create(code=code, token_hash=hashlib.sha256(code.encode()).hexdigest(), status=status,
                                  source=B.SOURCE_OFFICE, confirmation_mode="manual", slot=slot,
                                  estimated_kg=fields.pop("estimated_kg", D("100")), **fields)


def _sent_code(sms):
    return re.search(r"\b(\d{6})\b", sms.calls[-1]["message"]).group(1)


def _no_personal_data(value, what):
    text = json.dumps(value, default=str)
    for fragment in PERSONAL:
        assert fragment not in text, (what, fragment)


# --- B-01: the capacity of a slot -------------------------------------------------------------


@pytest.mark.django_db
def test_b01_a_slot_offers_the_lines_capacity_by_the_policys_share_and_refuses_beyond_it(client, office):
    calendar = _calendar(_line("8.00"))
    assert service.slot_capacity(calendar.line, 60, AdminPolicy.get_current()) == D("800.000")
    _enable(confirmation="manual")
    starts = _start()
    _held(calendar, starts, 500, office)
    refused = _request(client, calendar, starts, estimated_kg="301")
    assert refused.status_code == 409 and refused.json()["code"] == "slot_full"
    assert refused.json()["detail"] == "La fascia oraria non ha più posto per questa quantità."
    assert "capacity_kg" not in refused.json()  # never the slot's kilos on a public answer
    accepted = _request(client, calendar, starts, estimated_kg="300")
    assert accepted.status_code == 201, accepted.content
    assert accepted.json()["status"] == B.STATUS_PENDING
    slot = BookingSlot.objects.get(line=calendar.line, starts_at=starts)
    assert (slot.capacity_kg, slot.confirmed_kg) == (D("800.000"), D("500.000"))  # pending holds nothing yet


@pytest.mark.django_db
def test_b01_in_auto_mode_the_request_is_confirmed_at_once_until_the_slot_is_full(client, office):
    _enable(confirmation="auto")
    calendar = _calendar()
    starts = _start()
    _held(calendar, starts, 500, office)
    accepted = _request(client, calendar, starts)
    assert accepted.status_code == 201 and accepted.json()["status"] == B.STATUS_CONFIRMED
    assert BookingSlot.objects.get(line=calendar.line, starts_at=starts).confirmed_kg == D("800.000")
    again = _request(client, calendar, starts, estimated_kg="1", contact_phone="+393330000099")
    assert again.status_code == 409 and again.json()["code"] == "slot_full"


@pytest.mark.django_db
def test_the_overbooking_ratio_widens_the_slot(client, office):
    _enable(confirmation="auto", booking_overbooking_ratio=D("1.10"))
    calendar = _calendar()
    starts = _start()
    _held(calendar, starts, 800, office)
    assert _request(client, calendar, starts, estimated_kg="80").status_code == 201
    assert _request(client, calendar, starts, estimated_kg="1", contact_phone="+393330000098").json()["code"] == "slot_full"


# --- B-02: two requests for the last kilos ----------------------------------------------------


@pytest.mark.django_db(transaction=True)
def test_b02_two_concurrent_requests_for_the_last_300_kg_one_201_one_409(monkeypatch):
    _enable(confirmation="auto")
    calendar = _calendar()
    starts = _start()
    _held(calendar, starts, 500, UserFactory(role=R.ROLE_OFFICE))

    def ask(phone):
        return lambda: service.request_public(_body(calendar, starts, contact_phone=phone), actor=ANON)

    points = ((service, "_materialize_and_lock"),)
    result = interleave(monkeypatch, ("first", ask("+393330000001"), points), ("second", ask("+393330000002"), points),
                        refusals=(service.BookingError,))
    assert not result["errors"], result
    assert result["overlap"] == "follower_waiting", result  # the same first lock: the slot's row
    assert sorted(result["outcomes"].values()) == ["ok", "slot_full"]
    slot = BookingSlot.objects.get(line=calendar.line, starts_at=starts)
    assert slot.confirmed_kg == D("800.000")
    assert Booking.objects.filter(slot=slot, status=B.STATUS_CONFIRMED).count() == 2


@pytest.mark.django_db(transaction=True)
def test_b02_two_office_confirmations_of_the_last_kilos_one_wins(monkeypatch):
    _enable(confirmation="manual")
    office = UserFactory(role=R.ROLE_OFFICE)
    calendar = _calendar()
    starts = _start()
    _held(calendar, starts, 500, office)
    first = service.request_public(_body(calendar, starts, contact_phone="+393330000011"), actor=ANON)[0]
    second = service.request_public(_body(calendar, starts, contact_phone="+393330000012"), actor=ANON)[0]
    points = ((service, "lock_slot"),)
    result = interleave(monkeypatch, ("first", lambda: service.confirm(first.id, actor=office), points),
                        ("second", lambda: service.confirm(second.id, actor=office), points), refusals=(service.BookingError,))
    assert not result["errors"], result
    assert sorted(result["outcomes"].values()) == ["ok", "slot_full"]
    assert BookingSlot.objects.get(pk=first.slot_id).confirmed_kg == D("800.000")


# --- B-03: the availability says a state per slot, nothing else -------------------------------


def _keys(value):
    if isinstance(value, dict):
        return set(value) | {key for item in value.values() for key in _keys(item)}
    if isinstance(value, list):
        return {key for item in value for key in _keys(item)}
    return set()


@pytest.mark.django_db
def test_b03_the_availability_is_only_a_state_per_slot(client, office):
    _enable()
    calendar = _calendar(min_kg=D("50"))
    starts = _start()
    _held(calendar, starts, 790, office, contact_name=NAME, contact_phone=PHONE, contact_email=EMAIL)
    _held(calendar, starts + timedelta(hours=1), 650, office)
    response = client.get(f"{PUBLIC}availability/", {"line": calendar.line_id, "from": starts.date().isoformat(),
                                                      "to": starts.date().isoformat()})
    assert response.status_code == 200, response.content
    data = response.json()
    assert _keys(data) == {"line_id", "slots", "starts_at", "ends_at", "availability"}
    states = {item["starts_at"]: item["availability"] for item in data["slots"]}
    assert states[timezone.localtime(starts).isoformat()] == "full"  # 10 kg left, below the 50 kg a booking needs
    assert states[timezone.localtime(starts + timedelta(hours=1)).isoformat()] == "limited"
    assert states[timezone.localtime(starts + timedelta(hours=2)).isoformat()] == "available"
    assert {item["availability"] for item in data["slots"]} <= {"available", "limited", "full"}
    _no_personal_data(data, "availability")
    # the booked kg in no slot (the slots alone: line_id is a sequence that can read 790)
    assert "790" not in json.dumps(data["slots"]) and "650" not in json.dumps(data["slots"])


@pytest.mark.django_db
def test_the_public_lines_and_slots_carry_only_the_fields_of_their_allow_lists(client, office):
    _enable()
    calendar = _calendar(min_kg=D("50"), max_kg=D("900"))
    starts = _start()
    _held(calendar, starts, 300, office, contact_name=NAME, contact_phone=PHONE, contact_email=EMAIL)
    info = client.get(PUBLIC)
    assert info.status_code == 200, info.content
    lines = info.json()["lines"]
    assert [line["id"] for line in lines] == [calendar.line_id]
    assert all(set(line) == set(BOOKING_LINE_FIELDS) for line in lines), lines
    availability = client.get(f"{PUBLIC}availability/", {"line": calendar.line_id, "from": starts.date().isoformat(),
                                                          "to": starts.date().isoformat()})
    assert availability.status_code == 200, availability.content
    slots = availability.json()["slots"]
    assert slots
    assert all(set(slot) == set(BOOKING_SLOT_FIELDS) for slot in slots), slots[0]


@pytest.mark.django_db
def test_the_availability_leaves_out_closed_slots_and_those_inside_the_notice(client):
    _enable()
    calendar = _calendar()
    day = _start(days=4, hour=0)
    BookingClosure.objects.create(calendar=calendar, starts_at=day + timedelta(hours=10), ends_at=day + timedelta(hours=12))
    data = client.get(f"{PUBLIC}availability/", {"line": calendar.line_id, "from": day.date().isoformat(),
                                                 "to": day.date().isoformat()}).json()
    hours = [timezone.localtime(datetime.fromisoformat(item["starts_at"])).hour for item in data["slots"]]
    assert 10 not in hours and 11 not in hours and 9 in hours and 12 in hours
    today = client.get(f"{PUBLIC}availability/", {"line": calendar.line_id}).json()
    earliest = timezone.now() + timedelta(hours=12)
    assert all(datetime.fromisoformat(item["starts_at"]) >= earliest for item in today["slots"])


# --- B-04: no enumeration of the contacts -----------------------------------------------------


@pytest.mark.django_db
def test_b04_the_answer_is_the_same_for_a_known_and_a_new_phone(client, office):
    _enable(confirmation="manual")
    calendar = _calendar()
    starts = _start()
    CustomerFactory(first_name="Mario", last_name="Rossi", mobile="+393331234512")
    _held(calendar, starts + timedelta(hours=2), 100, office, contact_phone="+393331234512")  # a booking with it, too
    known = _request(client, calendar, starts, contact_phone="+393331234512")
    new = _request(client, calendar, starts, contact_phone="+393339876512")  # the same last two digits
    assert known.status_code == new.status_code == 201
    first, second = known.json(), new.json()
    assert set(first) == set(second) == set(BOOKING_CREATED_FIELDS)
    for field in ("code", "token", "manage_url"):
        assert first.pop(field) != second.pop(field)
    assert first == second
    assert first["contact_masked"] == "+39 *** *** 12"


# --- B-05: the contact's code -----------------------------------------------------------------


@pytest.mark.django_db
def test_b05_five_wrong_codes_lock_the_verification_and_only_hashes_are_stored(client, sms, django_capture_on_commit_callbacks):
    _enable(confirmation="verify_contact")
    calendar = _calendar()
    with django_capture_on_commit_callbacks(execute=True):
        response = _request(client, calendar, _start())
    assert response.status_code == 201, response.content
    data = response.json()
    assert (data["status"], data["awaiting"], data["verification"]) == (B.STATUS_PENDING, "code", {"channel": "sms"})
    code = _sent_code(sms)
    assert sms.calls[-1]["to"] == "+393331234512"
    token = data["token"]
    wrong = f"{(int(code) + 1) % 10**6:06d}"
    answers = [_json(client, "post", f"{PUBLIC}{token}/verify/", {"code": wrong}) for _ in range(5)]
    assert [item.status_code for item in answers] == [400, 400, 400, 400, 429]
    assert [item.json()["code"] for item in answers] == ["verification_failed"] * 4 + ["verification_locked"]
    assert [item.json().get("attempts_left") for item in answers[:4]] == [4, 3, 2, 1]
    late = _json(client, "post", f"{PUBLIC}{token}/verify/", {"code": code})
    assert late.status_code == 429 and late.json()["code"] == "verification_locked"
    booking = Booking.objects.get(code=data["code"])
    assert booking.status == B.STATUS_PENDING
    verification = booking.verifications.get()
    assert verification.attempts == 5 and verification.locked_at is not None
    assert code not in verification.code_hash and check_password(code, verification.code_hash)
    assert booking.token_hash == hashlib.sha256(token.encode()).hexdigest()
    texts = Booking.objects.filter(pk=booking.pk).values("code", "token_hash", "contact_name", "contact_phone", "contact_email",
                                                          "phone_hmac", "email_hmac").get()
    assert token not in json.dumps(texts)
    assert texts["phone_hmac"] == service.contact_hmac("phone", "+393331234512") != "+393331234512"


@pytest.mark.django_db
def test_the_right_code_confirms_the_booking_and_the_confirmation_leaves(client, sms, django_capture_on_commit_callbacks):
    _enable(confirmation="verify_contact")
    calendar = _calendar()
    with django_capture_on_commit_callbacks(execute=True):
        data = _request(client, calendar, _start()).json()
    code = _sent_code(sms)
    with django_capture_on_commit_callbacks(execute=True):
        response = _json(client, "post", f"{PUBLIC}{data['token']}/verify/", {"code": code})
    assert response.status_code == 200, response.content
    assert response.json()["status"] == B.STATUS_CONFIRMED and response.json()["awaiting"] is None
    assert "confermata" in sms.calls[-1]["message"] and data["code"] in sms.calls[-1]["message"]
    booking = Booking.objects.get(code=data["code"])
    events = list(booking.notifications.order_by("id").values_list("event", "status"))
    assert events == [("booking_verification", "sent"), ("booking_confirmed", "sent")]
    assert BookingSlot.objects.get(pk=booking.slot_id).confirmed_kg == D("300.000")


@pytest.mark.django_db
def test_an_expired_code_is_refused_and_a_resend_supersedes_it(client, sms, django_capture_on_commit_callbacks):
    _enable(confirmation="verify_contact")
    calendar = _calendar()
    with django_capture_on_commit_callbacks(execute=True):
        data = _request(client, calendar, _start()).json()
    old = _sent_code(sms)
    BookingVerification.objects.update(expires_at=timezone.now() - timedelta(seconds=1))
    expired = _json(client, "post", f"{PUBLIC}{data['token']}/verify/", {"code": old})
    assert expired.status_code == 400 and expired.json()["code"] == "verification_failed" and expired.json()["expired"] is True
    for _attempt in range(2):
        with django_capture_on_commit_callbacks(execute=True):
            assert _json(client, "post", f"{PUBLIC}{data['token']}/resend/").status_code == 200
    third = _json(client, "post", f"{PUBLIC}{data['token']}/resend/")
    # its own code: the page tells to call the mill, not to retry later as after a throttle
    assert (third.status_code, third.json()) == (429, {
        "code": "booking_code_limit",
        "detail": "Hai già chiesto il numero massimo di codici per questa prenotazione: contatta il frantoio.",
    })
    assert not third.has_header("Retry-After") and third["Cache-Control"] == "no-store"
    new = _sent_code(sms)
    booking = Booking.objects.get(code=data["code"])
    assert booking.verifications.count() == 3
    assert AuditEvent.objects.filter(event_type="booking.code_resent", target_id=str(booking.id)).count() == 2
    assert booking.verifications.filter(superseded_at__isnull=True).count() == 1
    if new != old:
        assert _json(client, "post", f"{PUBLIC}{data['token']}/verify/", {"code": old}).json()["code"] == "verification_failed"
    assert _json(client, "post", f"{PUBLIC}{data['token']}/verify/", {"code": new}).json()["status"] == B.STATUS_CONFIRMED


@pytest.mark.django_db
def test_a_malformed_code_is_not_counted(client, sms, django_capture_on_commit_callbacks):
    _enable(confirmation="verify_contact")
    with django_capture_on_commit_callbacks(execute=True):
        data = _request(client, _calendar(), _start()).json()
    response = _json(client, "post", f"{PUBLIC}{data['token']}/verify/", {"code": "12ab"})
    assert response.status_code == 400 and response.json()["code"] == "verification_failed"
    assert BookingVerification.objects.get().attempts == 0


# --- B-06: the cancellation -------------------------------------------------------------------


@pytest.mark.django_db
def test_b06_a_cancellation_five_hours_before_with_a_notice_of_six_is_refused_the_office_cancels_with_a_reason(client, office):
    _enable(booking_cancel_cutoff_hours=6)
    calendar = _calendar()
    starts = _start()
    booking, token = _held(calendar, starts, 300, office, contact_phone=PHONE)
    with pytest.raises(service.BookingError) as refused:
        service.cancel_by_customer(booking.id, actor=ANON, now=starts - timedelta(hours=5))
    assert (refused.value.status, refused.value.code) == (409, "booking_cancel_cutoff")
    assert refused.value.extra["cancel_until"] == timezone.localtime(starts - timedelta(hours=6)).isoformat()
    client.force_login(office)
    no_reason = _json(client, "post", f"{OFFICE}bookings/{booking.id}/cancel/", {})
    assert no_reason.status_code == 400 and no_reason.json()["code"] == "invalid_booking"
    cancelled = _json(client, "post", f"{OFFICE}bookings/{booking.id}/cancel/", {"reason": "Linea ferma per guasto"})
    assert cancelled.status_code == 200, cancelled.content
    assert cancelled.json()["status"] == B.STATUS_CANCELLED_BY_MILL
    assert BookingSlot.objects.get(pk=booking.slot_id).confirmed_kg == D("0.000")


@pytest.mark.django_db
def test_the_customer_cancels_from_the_link_in_time_and_a_converted_booking_is_not_cancellable(client, office):
    _enable()
    calendar = _calendar()
    booking, token = _held(calendar, _start(), 300, office, contact_phone=PHONE)
    response = _json(client, "post", f"{PUBLIC}{token}/cancel/")
    assert response.status_code == 200 and response.json()["status"] == B.STATUS_CANCELLED_BY_CUSTOMER
    assert _json(client, "post", f"{PUBLIC}{token}/cancel/").status_code == 200  # again: as it is
    other, other_token = _held(calendar, _start(days=4), 300, office, customer_id=CustomerFactory().id)
    Booking.objects.filter(pk=other.pk).update(status=B.STATUS_CONVERTED)
    refused = _json(client, "post", f"{PUBLIC}{other_token}/cancel/")
    assert refused.status_code == 409 and refused.json()["code"] == "booking_not_cancellable"
    client.force_login(office)
    by_office = _json(client, "post", f"{OFFICE}bookings/{other.id}/cancel/", {"reason": "prova"})
    assert by_office.status_code == 409 and by_office.json()["code"] == "booking_not_cancellable"


# --- B-07: check-in and the partita -----------------------------------------------------------


@pytest.mark.django_db
def test_b07_check_in_then_the_first_validated_weighing_makes_the_partita_of_the_booking(client, office, tablet):
    _enable()
    calendar = _calendar()
    customer = CustomerFactory(first_name="Giuseppe", last_name="Verdi")
    booking, token = _held(calendar, _start(), 300, office, contact_name=NAME, contact_phone=PHONE, customer_id=customer.id)
    client.force_login(tablet)
    checked = _json(client, "post", f"{OFFICE}bookings/{booking.id}/check-in/", {})
    assert checked.status_code == 200, checked.content
    assert checked.json()["status"] == B.STATUS_CHECKED_IN and checked.json()["queue_ticket"] is None
    weighing = WeighingFactory(customer=customer, is_validated=False, validated_at=None)
    _weighing, enqueued = weighing_service.validate(weighing.pk, actor=office, auto_enqueue=True)
    ticket = QueueTicket.objects.get(pk=enqueued.pk)
    booking.refresh_from_db()
    assert ticket.booking_id == booking.id and booking.status == B.STATUS_CONVERTED
    assert (booking.contact_name, booking.contact_phone, booking.phone_hmac) == ("", "", "")  # the customer holds it now
    client.logout()
    public = client.get(f"{PUBLIC}{token}/").json()
    assert public["partita"] == {"queue_number": ticket.queue_number, "status": QueueTicket.STATUS_QUEUED}
    assert public["name_masked"] == "G*** V***" and public["status"] == B.STATUS_CONVERTED
    assert "Giuseppe" not in json.dumps(public) and "Verdi" not in json.dumps(public)
    assert set(public) == set(BOOKING_PUBLIC_FIELDS)
    client.force_login(office)
    queue_row = client.get(f"/api/v1/queue-tickets/{ticket.id}/").json()
    assert (queue_row["booking"]["code"], queue_row["booking"]["line_id"]) == (booking.code, booking.slot.line_id)


@pytest.mark.django_db
def test_the_tablet_checks_a_booking_in_and_its_weighed_olives_enter_the_queue(client, office, tablet):
    _enable()
    calendar = _calendar()
    customer = CustomerFactory()
    WeighingFactory(customer=customer)  # validated, in no partita
    booking, _token = _held(calendar, _start(), 300, office, contact_name=NAME)
    client.force_login(tablet)
    data = _json(client, "post", f"{OFFICE}bookings/{booking.id}/check-in/", {"customer_id": customer.id}).json()
    assert data["status"] == B.STATUS_CONVERTED and data["customer"]["customer_number"] == customer.customer_number
    ticket = QueueTicket.objects.get(pk=data["queue_ticket"]["id"])
    assert (ticket.status, ticket.customer_id, ticket.booking_id) == (QueueTicket.STATUS_QUEUED, customer.id, booking.id)
    assert "contact_phone" not in data and data["allowed_actions"] == []


@pytest.mark.django_db
def test_a_check_in_without_a_customer_warns_and_the_office_creates_the_customer(client, office, tablet):
    _enable()
    calendar = _calendar()
    booking, _token = _held(calendar, _start(), 300, office, contact_name=NAME, oil_destination="sale")
    client.force_login(tablet)
    data = _json(client, "post", f"{OFFICE}bookings/{booking.id}/check-in/", {}).json()
    assert {item["code"] for item in data["warnings"]} == {"booking_unmatched_customer", "fascicolo_may_be_required"}
    refused = _json(client, "post", f"{OFFICE}bookings/{booking.id}/check-in/", {"new_customer": {"full_name": NAME}})
    assert refused.status_code == 403  # a new customer is the office's
    consent = _json(client, "post", f"{OFFICE}bookings/{booking.id}/check-in/", {"consent": {"consent_sms": True}})
    assert consent.status_code == 403  # and so is the customer's consent (customers.manage)
    client.force_login(office)
    created = _json(client, "post", f"{OFFICE}bookings/{booking.id}/check-in/",
                    {"new_customer": {"first_name": "Mario", "last_name": "Rossi", "full_name": NAME, "street_type": "Via",
                                      "street_name": "Roma", "street_number": "1", "city": "Bari", "province": "BA",
                                      "postal_code": "70121"},
                     "consent": {"consent_sms": True}})
    assert created.status_code == 200, created.content
    customer = Booking.objects.get(pk=booking.pk).customer
    assert customer.full_name == NAME and customer.consent_sms is True
    assert AuditEvent.objects.filter(event_type="customer.consent_changed", target_id=str(customer.id)).exists()


@pytest.mark.django_db
def test_a_pending_booking_is_not_checked_in(client, office):
    _enable()
    booking = service.request_public(_body(_calendar(), _start()), actor=ANON)[0]
    client.force_login(office)
    response = _json(client, "post", f"{OFFICE}bookings/{booking.id}/check-in/", {})
    assert response.status_code == 409 and response.json()["code"] == "booking_invalid_status"


@pytest.mark.django_db
def test_removing_the_partita_gives_the_booking_back_and_the_undo_links_it_again(office):
    _enable()
    customer = CustomerFactory()
    WeighingFactory(customer=customer)
    booking, _token = _held(_calendar(), _start(), 300, office, customer_id=customer.id)
    _booking, ticket, _warnings = service.check_in(booking.id, actor=office)
    event = queue_service.remove(ticket.id, actor=office)
    booking.refresh_from_db()
    assert booking.status == B.STATUS_CHECKED_IN and event.payload["booking_id"] == booking.id
    queue_service.undo(event.id, actor=office)
    booking.refresh_from_db()
    assert booking.status == B.STATUS_CONVERTED and QueueTicket.objects.get(pk=ticket.id).booking_id == booking.id


@pytest.mark.django_db
@pytest.mark.parametrize("priority", ["none", "slot_order"])
def test_the_queue_priority_of_a_booked_partita(office, priority):
    _enable(booking_queue_priority=priority)
    calendar = _calendar()
    slot_start = timezone.now().replace(minute=0, second=0, microsecond=0) - timedelta(hours=1)
    early = QueueTicketFactory()
    QueueTicket.objects.filter(pk=early.pk).update(created_at=slot_start - timedelta(hours=1))
    walk_ins = [QueueTicketFactory(), QueueTicketFactory()]  # created now, after the slot began
    customer = CustomerFactory()
    booking = _row(calendar, slot_start, B.STATUS_CHECKED_IN, customer=customer, checked_in_at=timezone.now())
    WeighingFactory(customer=customer)
    ticket, _event = queue_service.enqueue_request(customer, actor=office)
    assert QueueTicket.objects.get(pk=ticket.pk).booking_id == booking.id
    order = list(QueueTicket.objects.filter(status=QueueTicket.STATUS_QUEUED).order_by("position", "id").values_list("id", flat=True))
    expected = [early.id, ticket.id, *(item.id for item in walk_ins)] if priority == "slot_order" else \
        [early.id, *(item.id for item in walk_ins), ticket.id]
    assert order == expected


@pytest.mark.django_db(transaction=True)
def test_two_check_ins_with_the_slot_order_place_their_partite_one_after_the_other(monkeypatch):
    _enable(booking_queue_priority="slot_order")
    AppConfiguration.get_current()  # the row of the capacity lock, as in production
    office = UserFactory(role=R.ROLE_OFFICE)
    early_slot = timezone.now().replace(minute=0, second=0, microsecond=0) - timedelta(hours=3)
    walk_in = QueueTicketFactory()  # arrived after both slots began
    later, earlier = CustomerFactory(), CustomerFactory()
    later_ticket, earlier_ticket = QueueTicketFactory(customer=later), QueueTicketFactory(customer=earlier)
    for ticket, position in ((walk_in, 10), (later_ticket, 20), (earlier_ticket, 30)):
        QueueTicket.objects.filter(pk=ticket.pk).update(position=position)
    QueueTicket.objects.filter(pk=walk_in.pk).update(created_at=early_slot + timedelta(minutes=90))
    # two lines: the check-ins share no slot, calendar or line row, only the queue
    later_booking = _row(_calendar(), early_slot + timedelta(hours=1), B.STATUS_CONFIRMED, customer=later)
    earlier_booking = _row(_calendar(), early_slot, B.STATUS_CONFIRMED, customer=earlier)
    # the positions are read under the queue's capacity lock: the second check-in sees the first partita moved
    points = [(service, "_open_partita")]
    result = interleave(monkeypatch, ("later", lambda: service.check_in(later_booking.id, actor=office), points),
                        ("earlier", lambda: service.check_in(earlier_booking.id, actor=office), points),
                        refusals=(service.BookingError,))
    assert result["errors"] == [] and result["outcomes"] == {"later": "ok", "earlier": "ok"}, result
    assert result["overlap"] == "follower_waiting", result
    order = list(QueueTicket.objects.filter(status=QueueTicket.STATUS_QUEUED).order_by("position", "id").values_list("id", flat=True))
    assert order == [earlier_ticket.id, later_ticket.id, walk_in.id]


def _waiting_partite(*, before_slot, after_slot, slot_start, first_position=10):
    """Partite waiting at consecutive positions: ``before_slot`` created before ``slot_start``, then ``after_slot``."""
    tickets = [QueueTicketFactory() for _ in range(before_slot + after_slot)]
    for index, ticket in enumerate(tickets):
        created = slot_start - timedelta(hours=1) if index < before_slot else timezone.now()
        QueueTicket.objects.filter(pk=ticket.pk).update(position=first_position + index, created_at=created)
    return tickets


def _positions():
    return dict(QueueTicket.objects.filter(status=QueueTicket.STATUS_QUEUED).values_list("id", "position"))


@pytest.mark.django_db
def test_with_the_slot_order_the_booked_partita_takes_the_place_of_the_first_after_its_slot(office):
    _enable(booking_queue_priority="slot_order")
    slot_start = timezone.now().replace(minute=0, second=0, microsecond=0) - timedelta(hours=1)
    early, first, second = _waiting_partite(before_slot=1, after_slot=2, slot_start=slot_start)
    customer = CustomerFactory()
    booking = _row(_calendar(), slot_start, B.STATUS_CHECKED_IN, customer=customer, checked_in_at=timezone.now())
    WeighingFactory(customer=customer)
    ticket, event = queue_service.enqueue_request(customer, actor=office)
    # never the position of the partita before it (10): the ones from the first after the slot on move one place
    assert _positions() == {early.id: 10, ticket.id: 11, first.id: 12, second.id: 13}
    assert event.payload["shifted_positions"] == [[first.id, 11], [second.id, 12]]
    converted = AuditEvent.objects.get(event_type="booking.converted", target_id=str(booking.id))
    assert (converted.payload["position"], converted.payload["shifted_positions"]) == (11, [[first.id, 11], [second.id, 12]])


@pytest.mark.django_db
def test_with_the_slot_order_the_advance_starts_the_partita_before_the_booked_one_first(office):
    _enable(booking_queue_priority="slot_order")
    config = AppConfiguration.get_current()
    config.milling_capacity = 2
    config.save(update_fields=["milling_capacity"])
    slot_start = timezone.now().replace(minute=0, second=0, microsecond=0) - timedelta(hours=1)
    customer = CustomerFactory()
    booked = QueueTicketFactory(customer=customer)  # an older row than the others: the lower id
    early, first = _waiting_partite(before_slot=1, after_slot=1, slot_start=slot_start)
    QueueTicket.objects.filter(pk=booked.pk).update(position=20)
    booking = _row(_calendar(), slot_start, B.STATUS_CONFIRMED, customer=customer)
    _booking, ticket, _warnings = service.check_in(booking.id, actor=office)
    assert ticket.id == booked.id
    order = list(QueueTicket.objects.filter(status=QueueTicket.STATUS_QUEUED).order_by("position", "id")
                 .values_list("id", flat=True))
    assert order == [early.id, booked.id, first.id]
    result, _event = queue_service.advance(actor=office)
    assert result["started_ids"] == [early.id, booked.id]
    assert QueueTicket.objects.get(pk=first.pk).status == QueueTicket.STATUS_QUEUED


@pytest.mark.django_db
def test_the_undo_of_the_enqueue_of_a_booked_partita_puts_the_others_back_in_their_places(office):
    _enable(booking_queue_priority="slot_order")
    slot_start = timezone.now().replace(minute=0, second=0, microsecond=0) - timedelta(hours=1)
    early, first, second = _waiting_partite(before_slot=1, after_slot=2, slot_start=slot_start)
    customer = CustomerFactory()
    booking = _row(_calendar(), slot_start, B.STATUS_CHECKED_IN, customer=customer, checked_in_at=timezone.now())
    WeighingFactory(customer=customer)
    ticket, event = queue_service.enqueue_request(customer, actor=office)
    assert _positions()[first.id] == 12
    QueueTicket.objects.filter(pk=second.pk).update(position=30)  # moved meanwhile: its new place stays
    queue_service.undo(event.id, actor=office)
    assert not QueueTicket.objects.filter(pk=ticket.id).exists()
    assert _positions() == {early.id: 10, first.id: 11, second.id: 30}
    booking.refresh_from_db()
    assert (booking.status, getattr(booking, "queue_ticket", None)) == (B.STATUS_CHECKED_IN, None)


@pytest.mark.django_db
def test_with_the_slot_order_a_manual_partita_of_a_booked_customer_makes_room_and_its_undo_gives_it_back(office):
    _enable(booking_queue_priority="slot_order")
    slot_start = timezone.now().replace(minute=0, second=0, microsecond=0) - timedelta(hours=1)
    early, first, second = _waiting_partite(before_slot=1, after_slot=2, slot_start=slot_start)
    customer = CustomerFactory()
    booking = _row(_calendar(), slot_start, B.STATUS_CHECKED_IN, customer=customer, checked_in_at=timezone.now())
    ticket, event = queue_service.enqueue_manual(customer, D("200.00"), actor=office)
    assert _positions() == {early.id: 10, ticket.id: 11, first.id: 12, second.id: 13}
    assert (event.payload["booking_id"], event.payload["shifted_positions"]) == (booking.id, [[first.id, 11], [second.id, 12]])
    queue_service.undo(event.id, actor=office)
    assert _positions() == {early.id: 10, first.id: 11, second.id: 12}


@pytest.mark.django_db
def test_with_the_slot_order_deliveries_joined_to_a_partita_link_the_booking_and_their_event_keeps_no_shifts(office):
    _enable(booking_queue_priority="slot_order")
    config = AppConfiguration.get_current()
    config.partita_join_mode = AppConfiguration.JOIN_SAME_DAY
    config.save()
    today = timezone.localtime().replace(hour=0, minute=0, second=0, microsecond=0)
    slot_start = max(timezone.now().replace(minute=0, second=0, microsecond=0) - timedelta(hours=1), today)
    early, first, second = _waiting_partite(before_slot=1, after_slot=2, slot_start=slot_start)
    customer = CustomerFactory()
    partita = QueueTicketFactory(customer=customer, weighings=[WeighingFactory(customer=customer, occurred_at=_earlier_today(2))])
    QueueTicket.objects.filter(pk=partita.pk).update(position=20)
    booking = _row(_calendar(), slot_start, B.STATUS_CHECKED_IN, customer=customer, checked_in_at=timezone.now())
    WeighingFactory(customer=customer, occurred_at=_earlier_today(1))
    ticket, event = queue_service.enqueue_request(customer, actor=office)
    assert (ticket.id, event.event_type) == (partita.id, "queue.weighings_attached")
    assert _positions() == {early.id: 10, partita.id: 11, first.id: 12, second.id: 13}
    assert (event.payload["booking_id"], "shifted_positions" in event.payload) == (booking.id, False)
    converted = AuditEvent.objects.get(event_type="booking.converted", target_id=str(booking.id))
    assert converted.payload["shifted_positions"] == [[first.id, 11], [second.id, 12]]


def _earlier_today(hours):
    """``hours`` before now, but on today's date: just after midnight a delivery two hours ago would be
    yesterday's, and the same-day join would not apply. The order of two calls stays (2 before 1)."""
    now = timezone.now()
    start = timezone.localtime(now).replace(hour=0, minute=0, second=0, microsecond=0)
    return max(now - timedelta(hours=hours), start + (now - start) / (hours + 1))


@pytest.mark.django_db
def test_a_check_in_whose_deliveries_join_an_existing_partita_converts_the_booking(office):
    _enable()
    config = AppConfiguration.get_current()
    config.partita_join_mode = AppConfiguration.JOIN_SAME_DAY
    config.save()
    customer = CustomerFactory()
    earlier = WeighingFactory(customer=customer, occurred_at=_earlier_today(2))
    partita = QueueTicketFactory(customer=customer, weighings=[earlier])
    QueueTicket.objects.filter(pk=partita.pk).update(created_at=timezone.now() - timedelta(days=1))  # not "of today"
    WeighingFactory(customer=customer, occurred_at=_earlier_today(1))  # joins it (same day)
    today = timezone.localtime().replace(hour=0, minute=0, second=0, microsecond=0)
    slot = max(timezone.now().replace(minute=0, second=0, microsecond=0) - timedelta(hours=1), today)
    booking = _row(_calendar(), slot, B.STATUS_CONFIRMED, customer=customer)
    _booking, ticket, _warnings = service.check_in(booking.id, actor=office)
    booking.refresh_from_db()
    assert (booking.status, getattr(ticket, "id", None)) == (B.STATUS_CONVERTED, partita.id)
    assert QueueTicket.objects.get(pk=partita.pk).booking_id == booking.id


@pytest.mark.django_db
def test_a_check_in_whose_deliveries_would_join_a_partita_of_another_booking_gets_a_partita_of_its_own(office):
    _enable()
    config = AppConfiguration.get_current()
    config.partita_join_mode = AppConfiguration.JOIN_SAME_DAY
    config.save()
    customer = CustomerFactory()
    calendar = _calendar()
    hour = timezone.now().replace(minute=0, second=0, microsecond=0)
    earlier = WeighingFactory(customer=customer, occurred_at=timezone.now() - timedelta(hours=2))
    partita = QueueTicketFactory(customer=customer, weighings=[earlier])
    other = _row(calendar, hour - timedelta(hours=2), B.STATUS_CONVERTED, customer=customer)
    QueueTicket.objects.filter(pk=partita.pk).update(booking=other)
    later = WeighingFactory(customer=customer, occurred_at=timezone.now() - timedelta(hours=1))  # same day as the partita
    booking = _row(calendar, hour - timedelta(hours=1), B.STATUS_CONFIRMED, customer=customer)
    _booking, ticket, _warnings = service.check_in(booking.id, actor=office)
    booking.refresh_from_db()
    # the booking never stays "arrived" without its partita: the deliveries go into a new one
    assert (booking.status, ticket.id != partita.id, ticket.booking_id) == (B.STATUS_CONVERTED, True, booking.id)
    assert list(QueueTicket.objects.get(pk=ticket.id).weighings.values_list("id", flat=True)) == [later.id]
    assert (QueueTicket.objects.get(pk=partita.pk).booking_id, list(partita.weighings.values_list("id", flat=True))) == (
        other.id, [earlier.id])


@pytest.mark.django_db
@pytest.mark.parametrize("partita_booked", [False, True])
def test_an_arrived_booking_takes_the_queued_partita_its_later_delivery_joins_unless_another_booking_has_it(
        office, partita_booked):
    _enable()
    customer = CustomerFactory()
    calendar = _calendar()
    hour = timezone.now().replace(minute=0, second=0, microsecond=0)
    partita = QueueTicketFactory(customer=customer, weighings=[WeighingFactory(customer=customer)])
    other = _row(calendar, hour - timedelta(hours=2), B.STATUS_CONVERTED, customer=customer) if partita_booked else None
    QueueTicket.objects.filter(pk=partita.pk).update(booking=other)
    arrived = _row(calendar, hour, B.STATUS_CHECKED_IN, customer=customer, checked_in_at=timezone.now())  # no delivery yet
    delivery = WeighingFactory(customer=customer)

    ticket, _event = queue_service.attach(partita.id, [delivery.id], actor=office)

    arrived.refresh_from_db()
    assert ticket.id == partita.id and delivery.id in set(partita.weighings.values_list("id", flat=True))
    if partita_booked:  # one booking per partita: the arrived one waits for a partita of its own
        assert (arrived.status, QueueTicket.objects.get(pk=partita.pk).booking_id) == (B.STATUS_CHECKED_IN, other.id)
        assert not AuditEvent.objects.filter(event_type="booking.converted").exists()
    else:
        assert (arrived.status, QueueTicket.objects.get(pk=partita.pk).booking_id) == (B.STATUS_CONVERTED, arrived.id)
        assert AuditEvent.objects.get(event_type="booking.converted").payload["ticket_id"] == partita.id


# --- B-08: retention --------------------------------------------------------------------------


@pytest.mark.django_db
def test_b08_after_90_days_a_booking_never_converted_has_no_contact_and_still_counts_in_the_statistics(client, office):
    _enable()
    calendar = _calendar()
    old_start = _start(days=-91)
    old = _row(calendar, old_start, B.STATUS_NO_SHOW, contact_name=NAME, contact_phone="+393331234512",
               contact_email=EMAIL, phone_hmac="a" * 64, email_hmac="b" * 64, estimated_kg=D("420"))
    BookingVerification.objects.create(booking=old, channel="sms", code_hash="x")
    recent = _row(calendar, _start(days=-10), B.STATUS_CANCELLED_BY_CUSTOMER, contact_name=NAME, contact_phone="+393331234512")
    assert service.purge_retention() == 1
    old.refresh_from_db()
    recent.refresh_from_db()
    assert (old.contact_name, old.contact_phone, old.contact_email, old.phone_hmac, old.email_hmac, old.token_hash) == \
        ("", "", "", "", "", None)
    assert old.anonymized_at is not None and old.status == B.STATUS_NO_SHOW and old.estimated_kg == D("420.000")
    assert not old.verifications.exists()
    assert recent.contact_name == NAME
    client.force_login(office)
    stats = client.get(f"{OFFICE}stats/", {"from": (old_start - timedelta(days=1)).date().isoformat(),
                                           "to": old_start.date().isoformat()}).json()
    assert stats["by_status"]["no_show"] == {"count": 1, "kg": "420.000"}
    event = AuditEvent.objects.get(event_type="booking.anonymized")
    assert event.payload["booking_ids"] == [old.id] and event.actor_type == AuditEvent.ACTOR_SYSTEM
    assert service.purge_retention() == 0


# --- B-09: audit and events -------------------------------------------------------------------


@pytest.mark.django_db
def test_b09_the_audit_and_the_events_carry_ids_states_and_kg_never_names_or_contacts(client, office, monkeypatch):
    published = []
    monkeypatch.setattr(realtime, "publish_after_commit", lambda groups, payload: published.append((groups, payload)))
    _enable(confirmation="manual")
    calendar = _calendar()
    data = _request(client, calendar, _start(), contact_email=EMAIL).json()
    booking = Booking.objects.get(code=data["code"])
    created = AuditEvent.objects.get(event_type="booking.created", target_id=str(booking.id))
    assert created.actor_type == AuditEvent.ACTOR_ANONYMOUS
    assert created.payload["estimated_kg"] == "300.000" and created.payload["status"] == B.STATUS_PENDING
    client.force_login(office)
    _json(client, "post", f"{OFFICE}bookings/{booking.id}/confirm/")
    _json(client, "post", f"{OFFICE}bookings/{booking.id}/cancel/", {"reason": "Telefonata di Mario Rossi"})
    events = AuditEvent.objects.filter(event_type__startswith="booking.")
    assert {item.event_type for item in events} >= {"booking.created", "booking.confirmed", "booking.cancelled"}
    for item in events:
        _no_personal_data([item.payload, item.before, item.after], item.event_type)
    booking_events = [(groups, payload) for groups, payload in published if str(payload.get("event", "")).startswith("booking")]
    assert booking_events and all(groups == "staff" for groups, _payload in booking_events)
    for _groups, payload in booking_events:
        assert set(payload) <= {"event", "id", "status", "slot_id", "booking_id", "actor_id"}, payload
        _no_personal_data(payload, payload["event"])


# --- B-10: without channels the office confirms -----------------------------------------------


@pytest.mark.django_db
def test_b10_verify_contact_without_a_channel_waits_for_the_office(client, office):
    _enable(confirmation="verify_contact")
    data = _request(client, _calendar(), _start()).json()
    assert (data["status"], data["awaiting"], data["verification"]) == (B.STATUS_PENDING, "office", None)
    booking = Booking.objects.get(code=data["code"])
    assert booking.confirmation_mode == "manual" and not booking.verifications.exists()
    client.force_login(office)
    overview = client.get(f"{OFFICE}overview/").json()
    assert (overview["effective_confirmation"], overview["pending_count"]) == ("manual", 1)
    confirmed = _json(client, "post", f"{OFFICE}bookings/{booking.id}/confirm/")
    assert confirmed.status_code == 200 and confirmed.json()["status"] == B.STATUS_CONFIRMED


@pytest.mark.django_db
def test_an_email_only_contact_without_an_email_channel_waits_for_the_office(client, sms):
    _enable(confirmation="verify_contact")
    data = _request(client, _calendar(), _start(), contact_phone="", contact_email=EMAIL).json()
    assert data["awaiting"] == "office" and data["contact_masked"] == "m***@e***.org"


# --- no-shows ---------------------------------------------------------------------------------


@pytest.mark.django_db
def test_a_confirmed_booking_is_absent_two_hours_after_its_slot(office):
    _enable()
    calendar = _calendar()
    starts = _start(days=-1)
    booking, _token = _held(calendar, starts, 300, office, now=starts - timedelta(hours=1))
    ends = starts + timedelta(hours=1)
    assert service.mark_no_shows(now=ends + timedelta(hours=1)) == 0
    assert service.mark_no_shows(now=ends + timedelta(hours=2, minutes=1)) == 1
    booking.refresh_from_db()
    assert booking.status == B.STATUS_NO_SHOW and BookingSlot.objects.get(pk=booking.slot_id).confirmed_kg == D("0.000")
    assert AuditEvent.objects.get(event_type="booking.no_show").actor_type == AuditEvent.ACTOR_SYSTEM


@pytest.mark.django_db
def test_after_the_no_show_limit_the_office_confirms_and_the_list_warns(client, office):
    _enable(confirmation="auto")
    calendar = _calendar()
    phone_hmac = service.contact_hmac("phone", "+393331234512")
    today = timezone.localdate()
    for hour in (0, 1):
        _row(calendar, timezone.make_aware(datetime.combine(today, time(hour))), B.STATUS_NO_SHOW, phone_hmac=phone_hmac)
    data = _request(client, calendar, _start()).json()
    other = _request(client, calendar, _start(), contact_phone="+393339999999").json()
    # the privacy review of wave H: the same answer as any other contact's (B-04), the history never shows
    assert (data["status"], data["awaiting"]) == (other["status"], other["awaiting"]) == (B.STATUS_CONFIRMED, None)
    assert Booking.objects.get(code=data["code"]).status == B.STATUS_PENDING  # held for the office (service.is_held)
    client.force_login(office)
    rows = {item["code"]: item for item in client.get(f"{OFFICE}bookings/", {"status": "pending_verification"}).json()["results"]}
    assert {"code": "booking_no_show_history", "count": 2} in rows[data["code"]]["warnings"]


@pytest.mark.django_db
def test_a_booking_held_for_the_office_is_checked_in_at_the_arrival_as_a_confirmed_one(client, office, tablet):
    _enable(confirmation="auto")
    calendar = _calendar()
    phone_hmac = service.contact_hmac("phone", "+393331234512")
    for hour in (0, 1):
        _row(calendar, timezone.make_aware(datetime.combine(timezone.localdate(), time(hour))), B.STATUS_NO_SHOW, phone_hmac=phone_hmac)
    code = _request(client, calendar, _start()).json()["code"]
    held = Booking.objects.get(code=code)
    assert service.is_held(held)
    client.force_login(office)
    assert client.get(f"{OFFICE}bookings/{held.id}/").json()["allowed_actions"] == ["confirm", "check_in", "cancel"]
    # the contact was answered as confirmed: the tablet registers its arrival, the office still confirms or cancels
    client.force_login(tablet)
    rows = {row["id"]: row for row in client.get(f"{OFFICE}bookings/").json()["results"]}
    assert rows[held.id]["allowed_actions"] == ["check_in"]
    checked = _json(client, "post", f"{OFFICE}bookings/{held.id}/check-in/", {})
    assert checked.status_code == 200, checked.content
    assert Booking.objects.get(pk=held.id).status == B.STATUS_CHECKED_IN


@pytest.mark.django_db
def test_with_verify_contact_the_no_show_history_is_looked_at_after_the_code(client, sms, django_capture_on_commit_callbacks):
    _enable(confirmation="verify_contact")
    calendar = _calendar()
    phone_hmac = service.contact_hmac("phone", "+393331234512")
    for hour in (0, 1):
        _row(calendar, timezone.make_aware(datetime.combine(timezone.localdate(), time(hour))), B.STATUS_NO_SHOW,
             phone_hmac=phone_hmac)
    with django_capture_on_commit_callbacks(execute=True):
        data = _request(client, calendar, _start()).json()
    assert data["awaiting"] == "code"  # the same answer as for anybody (B-04)
    verified = _json(client, "post", f"{PUBLIC}{data['token']}/verify/", {"code": _sent_code(sms)}).json()
    assert verified["status"] == B.STATUS_PENDING and verified["awaiting"] == "office"


# --- reminders and notices --------------------------------------------------------------------


@pytest.mark.django_db
def test_the_reminder_leaves_once_the_day_before(office, sms, django_capture_on_commit_callbacks):
    _enable()
    calendar = _calendar()
    booking, _token = _held(calendar, _start(days=1, hour=10), 300, office, contact_phone=PHONE)
    _held(calendar, _start(days=2, hour=10), 300, office, contact_phone=PHONE)
    with django_capture_on_commit_callbacks(execute=True):
        assert service.send_reminders() == 1
    assert "domani" in sms.calls[-1]["message"] and booking.code in sms.calls[-1]["message"]
    assert service.send_reminders() == 0
    assert CustomerNotification.objects.filter(booking=booking, event="booking_reminder", status="sent").count() == 1


@pytest.mark.django_db
def test_an_english_booking_email_is_laid_out_in_english(office, django_capture_on_commit_callbacks):
    config = AppConfiguration.get_current()
    config.notification_email_enabled, config.notification_smtp_host, config.vat_number = True, "smtp.example.org", "01234567890"
    config.save()
    _enable()
    booking, _token = _held(_calendar(), _start(days=1, hour=10), 300, office, contact_phone="", contact_email=EMAIL, language="en")
    with django_capture_on_commit_callbacks(execute=True):
        assert service.send_reminders() == 1
    assert CustomerNotification.objects.get(booking=booking, event="booking_reminder").status == "sent"
    [message] = mail.outbox
    [(html, _kind)] = message.alternatives
    assert '<html lang="en"' in html and "VAT no. 01234567890" in html and "P. IVA" not in html


@pytest.mark.django_db
def test_a_booking_notice_the_broker_cannot_take_is_failed_and_told_to_the_staff(office, sms, alerts, monkeypatch,
                                                                                    django_capture_on_commit_callbacks):
    _enable()
    booking, _token = _held(_calendar(), _start(days=1, hour=10), 300, office, contact_phone=PHONE)

    def down(*args, **kwargs):
        raise ConnectionError("broker down")

    monkeypatch.setattr(booking_notices.send_booking_notification_task, "apply_async", down)
    with django_capture_on_commit_callbacks(execute=True):
        assert service.send_reminders() == 1
    notice = CustomerNotification.objects.get(booking=booking, event="booking_reminder")
    assert (notice.status, notice.error_code) == ("failed", "broker_unavailable")
    assert ("booking_notification.updated", {"id": notice.id, "booking_id": booking.id, "status": "failed"}) in alerts


@pytest.mark.django_db
def test_a_booking_notice_whose_task_breaks_is_failed_with_task_error(office, sms, alerts, monkeypatch,
                                                                      django_capture_on_commit_callbacks):
    _enable()
    booking, _token = _held(_calendar(), _start(days=1, hour=10), 300, office, contact_phone=PHONE)
    monkeypatch.setattr(booking_notices.send_booking_notification_task, "apply_async", lambda *args, **kwargs: None)
    with django_capture_on_commit_callbacks(execute=True):
        assert service.send_reminders() == 1
    notice = CustomerNotification.objects.get(booking=booking, event="booking_reminder")
    assert notice.status == "queued"

    def broken(notification_id):
        raise RuntimeError("unexpected")

    monkeypatch.setattr(booking_notices, "send", broken)
    assert booking_notices.send_booking_notification_task(notice.id) == "failed"
    notice.refresh_from_db()
    assert (notice.status, notice.error_code) == ("failed", "task_error")
    assert ("booking_notification.updated", {"id": notice.id, "booking_id": booking.id, "status": "failed"}) in alerts


@pytest.mark.django_db
def test_the_booking_templates_are_seeded_with_their_placeholders():
    for event in booking_notices.EVENTS:
        for channel in ("sms", "email"):
            for language in ("it", "en"):
                template = NotificationTemplate.objects.get(event=event, channel=channel, language=language)
                assert notices.text_errors(template.body, event) == [] and notices.text_errors(template.subject, event) == []
    assert "{verification_code}" in NotificationTemplate.objects.get(event="booking_verification", channel="sms", language="it").body


@pytest.mark.django_db
def test_a_notice_is_of_a_partita_or_of_a_booking(office):
    _enable()
    booking, _token = _held(_calendar(), _start(), 300, office)
    with pytest.raises(IntegrityError), transaction.atomic():
        CustomerNotification.objects.create(event="booking_confirmed", channel="sms", status="skipped")
    with pytest.raises(IntegrityError), transaction.atomic():
        CustomerNotification.objects.create(event="booking_confirmed", channel="sms", status="skipped", booking=booking,
                                            ticket=QueueTicketFactory())
    CustomerNotification.objects.create(event="booking_confirmed", channel="sms", status="skipped", booking=booking)


@pytest.mark.django_db
def test_an_office_booking_of_a_customer_without_a_contact_sends_nothing(office):
    _enable()
    booking, _token = _held(_calendar(), _start(), 300, office, contact_name="", customer_id=CustomerFactory().id)
    assert not booking.notifications.exists()


# --- the office's endpoints -------------------------------------------------------------------


@pytest.mark.django_db
@pytest.mark.parametrize("role", [*ROLES, None])
def test_the_office_endpoints_by_role(client, role):
    calendar = _calendar()
    _notice()
    if role:
        client.force_login(UserFactory(role=role))
    reads = [f"{OFFICE}overview/", f"{OFFICE}calendars/", f"{OFFICE}closures/", f"{OFFICE}privacy-notices/",
             f"{OFFICE}slots/", f"{OFFICE}bookings/", f"{OFFICE}stats/"]
    for url in reads:
        assert client.get(url).status_code == (200 if role in READERS else 403), (url, role)
    created = _json(client, "post", f"{OFFICE}bookings/", {"line_id": calendar.line_id, "starts_at": _start().isoformat(),
                                                           "estimated_kg": "300", "contact_name": "Ufficio"})
    assert created.status_code == (201 if role in STAFF else 403), (role, created.content)
    notice = _json(client, "post", f"{OFFICE}privacy-notices/", {"title": "Informativa", "body_it": "Testo"})
    assert notice.status_code == (201 if role in STAFF else 403)
    if role in STAFF:
        booking = Booking.objects.get()
        assert "contact_phone" in client.get(f"{OFFICE}bookings/{booking.id}/").json()


@pytest.mark.django_db
@pytest.mark.parametrize("role", [R.ROLE_TABLET, R.ROLE_FORKLIFT, R.ROLE_VIEWER])
def test_only_the_staff_confirm_cancel_and_reissue_and_only_the_queue_operators_check_in(client, office, role):
    booking, _token = _held(_calendar(), _start(), 300, office, confirm=False)
    client.force_login(UserFactory(role=role))
    for action in ("confirm", "cancel", "reissue-link"):
        assert _json(client, "post", f"{OFFICE}bookings/{booking.id}/{action}/", {"reason": "x"}).status_code == 403
    assert _json(client, "post", f"{OFFICE}bookings/{booking.id}/check-in/").status_code == (409 if role == R.ROLE_TABLET else 403)


@pytest.mark.django_db
def test_the_tablet_reads_the_bookings_without_the_contact(client, office, tablet):
    _held(_calendar(), _start(), 300, office, contact_name=NAME, contact_phone=PHONE, contact_email=EMAIL)
    client.force_login(tablet)
    row = client.get(f"{OFFICE}bookings/").json()["results"][0]
    assert row["contact_name"] == NAME and "contact_phone" not in row and "contact_email" not in row
    assert row["allowed_actions"] == ["check_in"]


@pytest.mark.django_db
def test_the_office_books_beyond_the_capacity_only_with_a_reason(client, office):
    calendar = _calendar()
    starts = _start()
    _held(calendar, starts, 800, office)
    client.force_login(office)
    body = {"line_id": calendar.line_id, "starts_at": starts.isoformat(), "estimated_kg": "50", "contact_name": "Ufficio"}
    refused = _json(client, "post", f"{OFFICE}bookings/", body)
    assert refused.status_code == 409 and refused.json()["code"] == "slot_full" and refused.json()["overbookable"] is True
    assert refused.json()["capacity_kg"] == "800.000"
    assert refused.json()["detail"] == "La fascia oraria non ha più posto per questa quantità."
    past = _json(client, "post", f"{OFFICE}bookings/", {**body, "starts_at": _start(days=-1).isoformat()})
    assert (past.status_code, past.json()["code"]) == (400, "slot_in_past")
    assert past.json()["detail"] == "La fascia oraria è già terminata."
    accepted = _json(client, "post", f"{OFFICE}bookings/", {**body, "overbook_reason": "Cliente storico"})
    assert accepted.status_code == 201, accepted.content
    assert {"code": "slot_overbooked", "capacity_kg": "800.000", "confirmed_kg": "850.000"} in accepted.json()["warnings"]
    assert accepted.json()["manage_url"].startswith("http") and "/public/booking/manage?t=" in accepted.json()["manage_url"]


@pytest.mark.django_db
def test_the_office_confirms_a_pending_booking_once(client, office):
    _enable()
    booking = service.request_public(_body(_calendar(), _start()), actor=ANON)[0]
    client.force_login(office)
    assert _json(client, "post", f"{OFFICE}bookings/{booking.id}/confirm/").json()["status"] == B.STATUS_CONFIRMED
    assert _json(client, "post", f"{OFFICE}bookings/{booking.id}/confirm/").status_code == 200
    service.cancel_by_mill(booking.id, "prova", actor=office)
    again = _json(client, "post", f"{OFFICE}bookings/{booking.id}/confirm/")
    assert again.status_code == 409 and again.json()["code"] == "booking_invalid_status"


@pytest.mark.django_db
def test_the_office_list_filters_and_searches(client, office):
    calendar = _calendar()
    first, _ = _held(calendar, _start(days=2), 100, office, contact_name="Anna Bianchi")
    _held(calendar, _start(days=3), 100, office, contact_name="Luca Neri", confirm=False)
    client.force_login(office)

    def codes(**params):
        return [item["code"] for item in client.get(f"{OFFICE}bookings/", params).json()["results"]]

    assert codes(search="bianchi") == [first.code]
    assert codes(search=first.code.lower()) == [first.code]
    assert codes(status="confirmed") == [first.code]
    assert codes(date=_start(days=2).date().isoformat()) == [first.code]
    assert len(codes(line=calendar.line_id)) == 2
    assert client.get(f"{OFFICE}bookings/", {"date": "2026-13-01"}).status_code == 400


@pytest.mark.django_db
def test_the_slots_of_the_office_show_capacity_and_kilos(client, office):
    _enable()
    calendar = _calendar()
    starts = _start()
    _held(calendar, starts, 500, office)
    service.request_public(_body(calendar, starts, estimated_kg="120"), actor=ANON)
    client.force_login(office)
    data = client.get(f"{OFFICE}slots/", {"line": calendar.line_id, "from": starts.date().isoformat(),
                                         "to": starts.date().isoformat()}).json()
    row = next(item for item in data["results"] if item["starts_at"] == timezone.localtime(starts).isoformat())
    assert (row["capacity_kg"], row["confirmed_kg"], row["pending_kg"], row["remaining_kg"], row["bookings_count"]) == \
        ("800.000", "500.000", "120.000", "300.000", 2)
    assert client.get(f"{OFFICE}slots/", {"from": "2026-01-01", "to": "2026-03-01"}).json()["code"] == "invalid_range"


# --- calendars, closures, privacy notices -----------------------------------------------------


@pytest.mark.django_db
def test_a_calendar_is_validated_and_needs_a_line_with_capacity(client, office):
    client.force_login(office)
    line = _line()
    bad = [
        {"line_id": line.id, "weekly_hours": {"mon": [["08:00", "08:30"]]}},
        {"line_id": line.id, "weekly_hours": {"mon": [["08:00", "12:00"], ["11:00", "13:00"]]}},
        {"line_id": line.id, "weekly_hours": {"xyz": []}},
        {"line_id": line.id, "weekly_hours": {"mon": [["8", "12"]]}},
        {"line_id": line.id, "min_kg": "500", "max_kg": "100"},
        {"line_id": line.id, "slot_minutes": 5},
        {"line_id": line.id, "valid_from": "2026-12-01", "valid_to": "2026-11-01"},
    ]
    for body in bad:
        response = _json(client, "post", f"{OFFICE}calendars/", body)
        assert response.status_code == 400 and response.json()["code"] == "invalid_calendar", body
    too_short = _json(client, "post", f"{OFFICE}calendars/", bad[0]).json()["errors"]
    assert too_short == {"weekly_hours": "Lunedì: l'apertura 08:00-08:30 è più corta di una fascia oraria (60 minuti)."}
    overlapping = _json(client, "post", f"{OFFICE}calendars/", {
        "line_id": line.id, "weekly_hours": {"sat": [["08:00", "12:00"], ["11:00", "13:00"]]}}).json()["errors"]
    assert overlapping == {"weekly_hours": "Sabato: gli orari di apertura si sovrappongono."}
    assert not BookingCalendar.objects.filter(line=line).exists()
    created = _json(client, "post", f"{OFFICE}calendars/", {"line_id": line.id, "slot_minutes": 120,
                                                            "weekly_hours": {"mon": [["14:00", "18:00"], ["08:00", "12:00"]]},
                                                            "min_kg": "50", "max_kg": "1500"})
    assert created.status_code == 201, created.content
    data = created.json()
    assert data["weekly_hours"] == {"mon": [["08:00", "12:00"], ["14:00", "18:00"]]} and data["slot_capacity_kg"] == "1600.000"
    again = _json(client, "post", f"{OFFICE}calendars/", {"line_id": line.id})
    assert again.status_code == 409 and again.json()["code"] == "calendar_exists"
    no_capacity = ProcessingLineFactory(capacity_t_per_8h=None)
    missing = _json(client, "post", f"{OFFICE}calendars/", {"line_id": no_capacity.id})
    assert missing.status_code == 409 and missing.json()["code"] == "line_capacity_missing"
    patched = _json(client, "patch", f"{OFFICE}calendars/{data['id']}/", {"is_active": False})
    assert patched.status_code == 200 and patched.json()["is_active"] is False
    assert AuditEvent.objects.filter(event_type="booking_calendar.updated", payload__fields=["is_active"]).exists()


@pytest.mark.django_db
def test_a_closure_over_active_bookings_warns_and_closes_the_slot(client, office):
    _enable()
    calendar = _calendar()
    starts = _start()
    booking, _token = _held(calendar, starts, 100, office)
    client.force_login(office)
    created = _json(client, "post", f"{OFFICE}closures/", {"calendar_id": calendar.id, "starts_at": starts.isoformat(),
                                                           "ends_at": (starts + timedelta(hours=3)).isoformat(),
                                                           "reason": "Manutenzione"})
    assert created.status_code == 201, created.content
    assert created.json()["warnings"] == [{"code": "closure_has_bookings", "booking_ids": [booking.id], "count": 1}]
    client.logout()
    refused = _request(client, calendar, starts + timedelta(hours=1))
    assert refused.status_code == 409 and refused.json()["code"] == "slot_closed"
    assert refused.json()["detail"] == "La fascia oraria è chiusa."
    client.force_login(office)
    assert client.delete(f"{OFFICE}closures/{created.json()['id']}/").status_code == 204
    assert not BookingClosure.objects.exists()
    invalid = _json(client, "post", f"{OFFICE}closures/", {"starts_at": starts.isoformat(), "ends_at": starts.isoformat()})
    assert invalid.status_code == 400 and invalid.json()["code"] == "invalid_closure"


@pytest.mark.django_db
def test_the_privacy_notice_is_versioned_and_the_booking_opens_only_with_one(client):
    admin = UserFactory(role=R.ROLE_ADMIN)
    client.force_login(admin)
    refused = _json(client, "patch", "/api/v1/admin-policy/booking/", {"booking_enabled": True})
    assert refused.status_code == 400 and "booking_enabled" in refused.json()["errors"]
    invalid = _json(client, "post", f"{OFFICE}privacy-notices/", {"title": "", "body_it": ""})
    assert invalid.status_code == 400 and invalid.json()["code"] == "invalid_privacy_notice"
    first = _json(client, "post", f"{OFFICE}privacy-notices/", {"title": "Informativa", "body_it": "Testo uno"}).json()
    second = _json(client, "post", f"{OFFICE}privacy-notices/", {"title": "Informativa", "body_it": "Testo due",
                                                                  "body_en": "Text two"}).json()
    assert (first["version"], second["version"]) == (1, 2)
    assert _json(client, "patch", "/api/v1/admin-policy/booking/", {"booking_enabled": True}).status_code == 200
    client.logout()
    info = client.get(PUBLIC, {"lang": "en"}).json()
    assert info["privacy_notice"] == {"version": 2, "title": "Informativa", "body": "Text two"}
    calendar = _calendar()
    stale = _request(client, calendar, _start(), privacy_notice_version=1)
    assert stale.status_code == 400 and stale.json()["code"] == "privacy_notice_required"
    assert stale.json()["privacy_notice_version"] == 2


# --- the public request: refusals -------------------------------------------------------------


@pytest.mark.django_db
def test_the_public_pages_answer_booking_disabled_while_the_booking_is_off(client, office):
    calendar = _calendar()
    _notice()
    booking, token = _held(calendar, _start(), 100, office, contact_phone=PHONE)
    for method, url in (("get", PUBLIC), ("post", PUBLIC), ("get", f"{PUBLIC}availability/?line={calendar.line_id}"),
                        ("post", f"{PUBLIC}{token}/verify/"), ("post", f"{PUBLIC}{token}/resend/")):
        response = _json(client, method, url) if method == "post" else client.get(url)
        assert response.status_code == 404 and response.json()["code"] == "booking_disabled", url
        assert response["Cache-Control"] == "no-store"
    # a booking's own page and its cancellation stay
    assert client.get(f"{PUBLIC}{token}/").status_code == 200
    assert _json(client, "post", f"{PUBLIC}{token}/cancel/").status_code == 200
    assert client.get(f"{PUBLIC}unknown-token/").json()["code"] == "not_found"


@pytest.mark.django_db
def test_the_public_request_refusals(client):
    _enable()
    calendar = _calendar(min_kg=D("50"), max_kg=D("600"))
    starts = _start()
    cases = [
        ({"privacy_acknowledged": False}, 400, "privacy_notice_required"),
        ({"contact_phone": "", "contact_email": ""}, 400, "contact_required"),
        ({"contact_name": ""}, 400, "contact_required"),
        ({"contact_phone": "12ab"}, 400, "invalid_contact"),
        ({"contact_phone": "", "contact_email": "not-an-email"}, 400, "invalid_contact"),
        ({"estimated_kg": "20"}, 400, "kg_out_of_range"),
        ({"estimated_kg": "700"}, 400, "kg_out_of_range"),
        ({"estimated_kg": "abc"}, 400, "invalid_booking"),
        ({"certification": "xyz"}, 400, "invalid_booking"),
        ({"oil_destination": "gift"}, 400, "invalid_booking"),
        ({"starts_at": (starts + timedelta(minutes=30)).isoformat()}, 400, "invalid_slot",
         "La fascia oraria richiesta non esiste nel calendario della linea."),
        ({"line_id": 999999}, 400, "invalid_slot"),
        ({"starts_at": _start(days=-1).isoformat()}, 400, "slot_in_past", "La fascia oraria è già iniziata."),
        ({"starts_at": _next_slot(calendar, timezone.now() + timedelta(hours=1)).isoformat()}, 400, "booking_cutoff",
         "La fascia oraria è troppo vicina: serve un preavviso maggiore."),
        ({"starts_at": _start(days=20).isoformat()}, 400, "outside_booking_window",
         "La fascia oraria è oltre la finestra prenotabile."),
    ]
    for over, status, code, *detail in cases:
        response = _request(client, calendar, starts, **over)
        assert (response.status_code, response.json()["code"]) == (status, code), (over, response.content)
        if detail:  # the page says «fascia oraria», never «slot»
            assert response.json()["detail"] == detail[0], (over, response.content)
    assert not Booking.objects.exists()


@pytest.mark.django_db
def test_the_public_request_is_throttled_per_ip_and_per_contact(client, monkeypatch):
    _enable()
    calendar = _calendar()
    for slot in range(3):
        assert _request(client, calendar, _start(hour=8 + slot), estimated_kg="100").status_code == 201
    fourth = _request(client, calendar, _start(hour=12), estimated_kg="100")
    assert fourth.status_code == 429 and fourth.json()["code"] == "throttled"  # three active with this phone
    cache.clear()
    monkeypatch.setattr(PublicBookingRateThrottle, "rate", "2/hour", raising=False)
    answers = [_request(client, calendar, _start(hour=14 + index), contact_phone=f"+39333000010{index}").status_code
               for index in range(3)]
    assert answers == [201, 201, 429]
    throttled = _request(client, calendar, _start(hour=18), contact_phone="+393330000200")
    assert throttled.json()["code"] == "throttled" and throttled["Cache-Control"] == "no-store"


@pytest.mark.django_db
def test_no_personal_data_in_any_public_payload(client, office, sms, django_capture_on_commit_callbacks):
    _enable(confirmation="verify_contact")
    calendar = _calendar()
    starts = _start()
    _held(calendar, starts, 200, office, contact_name="Giuseppe Verdi", contact_phone="+393357654321",
          customer_id=CustomerFactory(first_name="Giuseppe", last_name="Verdi").id)
    with django_capture_on_commit_callbacks(execute=True):
        created = _request(client, calendar, starts, contact_email=EMAIL)
    payloads = {"created": created.json(), "info": client.get(PUBLIC).json(),
                "availability": client.get(f"{PUBLIC}availability/", {"line": calendar.line_id}).json()}
    token = created.json()["token"]
    payloads["status"] = client.get(f"{PUBLIC}{token}/").json()
    payloads["verified"] = _json(client, "post", f"{PUBLIC}{token}/verify/", {"code": _sent_code(sms)}).json()
    for what, payload in payloads.items():
        _no_personal_data(payload, what)
        text = json.dumps(payload)
        assert "Giuseppe" not in text and "Verdi" not in text and "7654321" not in text, what
    assert payloads["status"]["name_masked"] == "M*** R***" and payloads["status"]["contact_masked"] == "+39 *** *** 12"
    assert set(payloads["status"]) == set(BOOKING_PUBLIC_FIELDS)


# --- schema, migrations, preferences ----------------------------------------------------------


@pytest.mark.django_db
def test_the_way_back_of_0118_is_refused_while_a_booking_notice_exists(office):
    SCHEMA_0118.refuse_booking_data(django_apps, None)  # nothing to keep: the way back is open
    booking, _token = _held(_calendar(), _start(), 100, office)
    CustomerNotification.objects.create(booking=booking, event="booking_confirmed", channel="sms", status="skipped")
    with pytest.raises(RuntimeError, match="0118"):
        SCHEMA_0118.refuse_booking_data(django_apps, None)


@pytest.mark.django_db
def test_0120_adds_the_booking_request_type_to_the_staff_preferences_and_takes_it_back():
    assert "booking.requested" in STAFF_TYPES
    office = UserFactory(role=R.ROLE_OFFICE)
    tablet = UserFactory(role=R.ROLE_TABLET)
    UserProfile.objects.filter(user=office).update(notification_preferences=["credit.overdue"])
    UserProfile.objects.filter(user=tablet).update(notification_preferences=["weighing.created"])
    PREFERENCES_0120.seed(django_apps, None)
    assert UserProfile.objects.get(user=office).notification_preferences == ["credit.overdue", "booking.requested"]
    assert UserProfile.objects.get(user=tablet).notification_preferences == ["weighing.created"]
    PREFERENCES_0120.unseed(django_apps, None)
    assert UserProfile.objects.get(user=office).notification_preferences == ["credit.overdue"]


@pytest.mark.django_db
def test_a_booking_waiting_for_the_office_tells_the_staff(client, monkeypatch):
    sent = []
    monkeypatch.setattr(service.staff_alerts, "publish", lambda event, **ids: sent.append((event, ids)))
    _enable(confirmation="manual")
    data = _request(client, _calendar(), _start()).json()
    booking = Booking.objects.get(code=data["code"])
    requested = [ids for event, ids in sent if event == "booking.requested"]
    assert len(requested) == 1
    assert (requested[0]["booking_id"], requested[0]["status"]) == (booking.id, B.STATUS_PENDING)
    assert not getattr(requested[0]["actor"], "is_authenticated", False)


@pytest.mark.django_db
def test_the_development_tools_give_the_e2e_a_fresh_code_and_nobody_else(client, sms, settings, django_capture_on_commit_callbacks):
    _enable(confirmation="verify_contact")
    with django_capture_on_commit_callbacks(execute=True):
        data = _request(client, _calendar(), _start()).json()
    url = "/api/v1/debug/booking-code/"
    settings.ENABLE_DEBUG_ENDPOINTS = False
    client.force_login(UserFactory(role=R.ROLE_SUPERUSER))
    assert _json(client, "post", url, {"code": data["code"]}).status_code == 404
    settings.ENABLE_DEBUG_ENDPOINTS = True
    client.force_login(UserFactory(role=R.ROLE_ADMIN))
    assert _json(client, "post", url, {"code": data["code"]}).status_code == 403
    client.force_login(UserFactory(role=R.ROLE_SUPERUSER))
    issued = _json(client, "post", url, {"code": data["code"]}).json()["verification_code"]
    client.logout()
    verified = _json(client, "post", f"{PUBLIC}{data['token']}/verify/", {"code": issued})
    assert verified.json()["status"] == B.STATUS_CONFIRMED


def test_the_masks_and_the_contact_normalisation():
    assert service.normalize_phone("333 123 4512") == "+393331234512"
    assert service.normalize_phone("0044 20 7946 0958") == "+442079460958"
    with pytest.raises(ValueError):
        service.normalize_phone("12")
    assert service.normalize_email(" Mario.Rossi@Example.ORG ") == "mario.rossi@example.org"
    assert service.mask_phone("+393331234512") == "+39 *** *** 12"
    assert service.mask_email("mario.rossi@example.org") == "m***@e***.org"
    assert service.mask_name("Mario De Rossi") == "M*** R***"
    assert service.contact_hmac("phone", "+393331234512") == service.contact_hmac("phone", "+393331234512")
    assert service.contact_hmac("phone", "+393331234512") != service.contact_hmac("email", "+393331234512")
    assert re.fullmatch(r"PR-[2-9A-HJ-NP-Z]{4}", service.new_code())


OTHER_PHONE = "+393339999999"
# what differs between two answers besides the state: the booking's own handles and the contact masked
OWN_KEYS = {"code", "token", "manage_url", "contact_masked"}


@pytest.fixture
def alerts(monkeypatch):
    """The staff events published (``staff_alerts.publish``), as ``(event, ids)``."""
    published = []
    real = staff_alerts.publish

    def publish(event, *, actor=None, **ids):
        published.append((event, ids))
        return real(event, actor=actor, **ids)

    monkeypatch.setattr(staff_alerts, "publish", publish)
    return published


def _absent_twice(calendar, phone=PHONE):
    phone_hmac = service.contact_hmac("phone", service.normalize_phone(phone))
    for hour in (0, 1):
        _row(calendar, timezone.make_aware(datetime.combine(timezone.localdate(), time(hour))), B.STATUS_NO_SHOW,
             phone_hmac=phone_hmac)


def _without(data, keys=OWN_KEYS):
    return {key: value for key, value in data.items() if key not in keys}


# --- auto: the no-shows never show on the public answer -------------------------------------------


@pytest.mark.django_db
def test_in_auto_a_contact_with_no_shows_gets_a_clean_contacts_answer_and_the_office_decides(client, office, alerts):
    _enable(confirmation="auto")
    calendar = _calendar()
    _absent_twice(calendar)
    starts = _start()
    held = _request(client, calendar, starts)
    clean = _request(client, calendar, starts, contact_phone=OTHER_PHONE)
    assert (held.status_code, clean.status_code) == (201, 201)
    assert _without(held.json()) == _without(clean.json())
    assert held.json()["status"] == B.STATUS_CONFIRMED and held.json()["awaiting"] is None
    held_page = client.get(f"{PUBLIC}{held.json()['token']}/").json()
    clean_page = client.get(f"{PUBLIC}{clean.json()['token']}/").json()
    assert _without(held_page, {"code", "contact_masked"}) == _without(clean_page, {"code", "contact_masked"})
    booking = Booking.objects.get(code=held.json()["code"])
    assert (booking.status, booking.confirmation_mode, service.is_held(booking)) == (B.STATUS_PENDING, "auto", True)
    assert Booking.objects.get(code=clean.json()["code"]).status == B.STATUS_CONFIRMED
    slot = BookingSlot.objects.get(line=calendar.line, starts_at=starts)
    assert slot.confirmed_kg == D("600.000")  # the held kilos keep the slot, as the answer promised
    assert ("booking.requested", {"booking_id": booking.id, "status": B.STATUS_PENDING}) in alerts
    created = AuditEvent.objects.get(event_type="booking.created", target_id=str(booking.id))
    assert created.payload["held_for_office"] is True
    _no_personal_data([created.payload, alerts], "audit and events")
    client.force_login(office)
    rows = {row["code"]: row for row in client.get(f"{OFFICE}bookings/", {"status": "pending_verification"}).json()["results"]}
    assert {"code": "booking_no_show_history", "count": 2} in rows[booking.code]["warnings"]
    confirmed = _json(client, "post", f"{OFFICE}bookings/{booking.id}/confirm/", {})
    assert confirmed.status_code == 200 and confirmed.json()["status"] == B.STATUS_CONFIRMED
    assert BookingSlot.objects.get(pk=slot.pk).confirmed_kg == D("600.000")  # counted once


@pytest.mark.django_db
def test_a_held_booking_cancelled_by_the_mill_tells_its_contact_and_one_that_arrives_is_checked_in(
        client, office, sms, django_capture_on_commit_callbacks):
    _enable(confirmation="auto")
    calendar = _calendar()
    _absent_twice(calendar)
    first = Booking.objects.get(code=_request(client, calendar, _start()).json()["code"])
    second = Booking.objects.get(code=_request(client, calendar, _start(hour=10)).json()["code"])
    assert service.is_held(first) and service.is_held(second)
    with django_capture_on_commit_callbacks(execute=True):
        service.cancel_by_mill(first.id, "Troppe assenze nella campagna", actor=office)
    assert CustomerNotification.objects.filter(booking=first, event="booking_cancelled").exists()
    checked, _ticket, warnings = service.check_in(second.id, actor=office, customer_id=CustomerFactory().id)
    assert checked.status == B.STATUS_CHECKED_IN and {"code": "booking_no_show_history", "count": 2} in warnings


@pytest.mark.django_db
def test_a_held_booking_gets_the_confirmation_and_the_reminder_of_any_other_contact_once(
        client, office, sms, django_capture_on_commit_callbacks):
    _enable(confirmation="auto")
    calendar = _calendar()
    _absent_twice(calendar)
    starts = _start(days=1, hour=22)  # tomorrow, beyond the 12 hours of notice whatever the time of the run
    with django_capture_on_commit_callbacks(execute=True):
        held = Booking.objects.get(code=_request(client, calendar, starts).json()["code"])
        clean = Booking.objects.get(code=_request(client, calendar, starts, contact_phone=OTHER_PHONE).json()["code"])
    assert service.is_held(held) and clean.status == B.STATUS_CONFIRMED
    for booking in (held, clean):
        assert list(booking.notifications.values_list("event", "status")) == [("booking_confirmed", "sent")]
    with django_capture_on_commit_callbacks(execute=True):
        assert service.send_reminders() == 2
    assert held.notifications.filter(event="booking_reminder", status="sent").count() == 1
    # the office confirms it later: the contact was already told, no second message
    with django_capture_on_commit_callbacks(execute=True):
        service.confirm(held.id, actor=office)
    assert held.notifications.filter(event="booking_confirmed").count() == 1


@pytest.mark.django_db
def test_a_held_booking_nobody_arrives_for_becomes_absent(office):
    notice = _enable(confirmation="auto")
    calendar = _calendar()
    starts = _start(days=-1)
    held = _row(calendar, starts, B.STATUS_PENDING, estimated_kg=D("300"))
    Booking.objects.filter(pk=held.pk).update(source=B.SOURCE_PUBLIC, confirmation_mode="auto", privacy_notice=notice,
                                              privacy_acknowledged_at=starts - timedelta(days=2))
    assert service.mark_no_shows(now=starts + timedelta(hours=3, minutes=1)) == 1
    held.refresh_from_db()
    assert (held.status, held.no_show_at) == (B.STATUS_NO_SHOW, starts + timedelta(hours=3, minutes=1))
    assert AuditEvent.objects.filter(event_type="booking.no_show", target_id=str(held.id)).exists()


# --- the limit of three active bookings answers as the throttle per IP ----------------------------


@pytest.mark.django_db
def test_the_contacts_limit_answers_exactly_as_the_ip_throttle(client, monkeypatch):
    _enable(confirmation="manual")
    calendar = _calendar()
    for hour in range(3):
        assert _request(client, calendar, _start(hour=8 + hour), estimated_kg="100").status_code == 201
    by_contact = _request(client, calendar, _start(hour=12), estimated_kg="100")
    from django.core.cache import cache

    cache.clear()
    monkeypatch.setattr(PublicBookingRateThrottle, "rate", "1/hour", raising=False)
    assert _request(client, calendar, _start(hour=13), estimated_kg="100", contact_phone=OTHER_PHONE).status_code == 201
    by_ip = _request(client, calendar, _start(hour=14), estimated_kg="100", contact_phone="+393338888888")
    assert by_contact.status_code == by_ip.status_code == 429
    assert set(by_contact.json()) == set(by_ip.json()) == {"detail", "code"}
    assert by_contact.json()["code"] == by_ip.json()["code"] == "throttled"
    assert re.sub(r"\d+", "N", by_contact.json()["detail"]) == re.sub(r"\d+", "N", by_ip.json()["detail"])
    assert by_contact.has_header("Retry-After") and by_ip.has_header("Retry-After")
    assert by_contact["Cache-Control"] == by_ip["Cache-Control"] == "no-store"
    assert "recapito" not in json.dumps(by_contact.json())


# --- the daily cap of the verification codes --------------------------------------------------------


@pytest.mark.django_db
def test_above_the_contacts_daily_cap_of_codes_the_office_confirms(client, sms, settings, alerts,
                                                                    django_capture_on_commit_callbacks):
    settings.BOOKING_VERIFICATIONS_PER_CONTACT_PER_DAY = 1
    _enable(confirmation="verify_contact")
    calendar = _calendar()
    with django_capture_on_commit_callbacks(execute=True):
        first = _request(client, calendar, _start()).json()
        second = _request(client, calendar, _start(hour=10)).json()
    assert (first["awaiting"], second["awaiting"]) == ("code", "office")
    capped = Booking.objects.get(code=second["code"])
    assert capped.confirmation_mode == "manual" and not capped.verifications.exists()
    assert len(sms.calls) == 1  # one code left, for the first booking only
    event = AuditEvent.objects.get(event_type=service.VERIFICATION_CAPPED)
    assert event.payload == {"booking_id": capped.id, "code": capped.code, "status": B.STATUS_PENDING, "scope": "contact"}
    assert ("booking.requested", {"booking_id": capped.id, "status": B.STATUS_PENDING}) in alerts
    resent = _json(client, "post", f"{PUBLIC}{first['token']}/resend/")
    assert resent.status_code == 200 and resent.json()["awaiting"] == "office"  # the resend is capped too
    assert Booking.objects.get(code=first["code"]).confirmation_mode == "manual"
    assert not BookingVerification.objects.filter(booking__code=first["code"], superseded_at__isnull=True).exists()


@pytest.mark.django_db
def test_above_the_systems_daily_cap_of_codes_the_office_confirms(client, sms, settings, django_capture_on_commit_callbacks):
    settings.BOOKING_VERIFICATIONS_PER_DAY = 2
    _enable(confirmation="verify_contact")
    calendar = _calendar()
    with django_capture_on_commit_callbacks(execute=True):
        answers = [_request(client, calendar, _start(hour=8 + index), contact_phone=f"+39333000020{index}").json()
                   for index in range(3)]
    assert [answer["awaiting"] for answer in answers] == ["code", "code", "office"]
    assert AuditEvent.objects.get(event_type=service.VERIFICATION_CAPPED).payload["scope"] == "system"
    assert BookingVerification.objects.count() == 2 and len(sms.calls) == 2


# --- the throttles before the token's lookup ----------------------------------------------------------


@pytest.mark.django_db
def test_unknown_tokens_are_throttled_before_any_lookup(client, monkeypatch):
    _enable()
    monkeypatch.setattr(PublicBookingReadRateThrottle, "rate", "2/min", raising=False)
    answers = [client.get(f"{PUBLIC}unknown-token-{index}/").status_code for index in range(2)]
    assert answers == [404, 404]
    with CaptureQueriesContext(connection) as queries:
        throttled = client.get(f"{PUBLIC}unknown-token-9/")
    assert throttled.status_code == 429 and throttled.json()["code"] == "throttled"
    assert not [query for query in queries.captured_queries if "oilmill_booking" in query["sql"]]
    monkeypatch.setattr(PublicUnlockRateThrottle, "rate", "1/min", raising=False)
    first = _json(client, "post", f"{PUBLIC}unknown-token-1/verify/", {"code": "123456"})
    second = _json(client, "post", f"{PUBLIC}unknown-token-2/verify/", {"code": "123456"})
    assert (first.status_code, second.status_code) == (404, 429)


# --- a check-in pressed again with nothing to change -------------------------------------------------


@pytest.mark.django_db
def test_a_check_in_pressed_again_with_nothing_to_change_writes_nothing(office):
    _enable()
    customer = CustomerFactory()
    booking, _token = _held(_calendar(), _start(), 300, office, customer_id=customer.id)
    service.check_in(booking.id, actor=office)
    events = AuditEvent.objects.filter(target_id=str(booking.id)).count()
    with CaptureQueriesContext(connection) as queries:
        again, ticket, _warnings = service.check_in(booking.id, actor=office, customer_id=customer.id)
    assert (again.status, ticket) == (B.STATUS_CHECKED_IN, None)
    assert AuditEvent.objects.filter(target_id=str(booking.id)).count() == events
    assert not [query for query in queries.captured_queries if "FOR UPDATE" in query["sql"]]  # no lock taken
    WeighingFactory(customer=customer)  # now something to link: the check-in enqueues it
    again, ticket, _warnings = service.check_in(booking.id, actor=office)
    assert again.status == B.STATUS_CONVERTED and QueueTicket.objects.get(pk=ticket.id).booking_id == booking.id


@pytest.mark.django_db
def test_a_check_in_links_the_partita_an_enqueue_made_between_its_two_reads(office, monkeypatch):
    """The race of a check-in against an enqueue (test_races_own_account_booking): the partita not seen by the first
    read, its deliveries not free any more at the second; its hook saw the booking not checked in yet."""
    from oilmill.services import queue as queue_service
    from oilmill.tests.factories import QueueTicketFactory

    _enable()
    customer = CustomerFactory()
    weighing = WeighingFactory(customer=customer)
    booking, _token = _held(_calendar(), _start(), 300, office, customer_id=customer.id)
    made = []

    def enqueued_meanwhile(who, group=None):
        made.append(QueueTicketFactory(customer=who, weighings=[weighing]))  # what the other transaction committed
        return []

    monkeypatch.setattr(queue_service, "free_weighings", enqueued_meanwhile)
    checked, ticket, _warnings = service.check_in(booking.id, actor=office)
    assert made and ticket is not None and ticket.pk == made[0].pk
    assert checked.status == B.STATUS_CONVERTED and QueueTicket.objects.get(pk=ticket.pk).booking_id == booking.id


@pytest.mark.django_db
def test_no_personal_data_in_the_new_audit_events_and_logs(client, sms, settings, caplog, django_capture_on_commit_callbacks):
    settings.BOOKING_VERIFICATIONS_PER_DAY = 0
    _enable(confirmation="verify_contact")
    with django_capture_on_commit_callbacks(execute=True):
        data = _request(client, _calendar(), _start()).json()
    assert data["awaiting"] == "office"
    _no_personal_data([event.payload for event in AuditEvent.objects.all()], "audit")
    _no_personal_data(caplog.text, "logs")
