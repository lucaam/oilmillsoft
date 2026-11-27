"""WH-B in the fix round of wave H (the privacy and security review, the backend review): in ``auto`` a
contact with no-shows is answered exactly as any other while the server holds the booking for the office;
the limit of three active bookings per contact answers as the throttle per IP; a daily cap of the
verification codes, system-wide and per contact, hands the booking to the office; the public pages are
throttled before their token is looked up; a check-in pressed again with nothing to change takes no lock
and writes nothing."""

import json
import re
from datetime import datetime, time
from decimal import Decimal

import pytest
from django.db import connection
from django.test.utils import CaptureQueriesContext
from django.utils import timezone

from oilmill.models import AuditEvent, Booking, BookingSlot, BookingVerification, CustomerNotification, QueueTicket
from oilmill.services import booking as service
from oilmill.services import staff_alerts
from oilmill.tests import test_booking as base
from oilmill.tests.factories import CustomerFactory, WeighingFactory
from oilmill.tests.test_booking import (
    OFFICE,
    PHONE,
    PUBLIC,
    _calendar,
    _enable,
    _held,
    _json,
    _no_personal_data,
    _request,
    _row,
    _start,
)
from oilmill.throttling import PublicBookingRateThrottle, PublicBookingReadRateThrottle, PublicUnlockRateThrottle

# the fixtures of test_booking (the cache of the throttles emptied around every test, the users, the SMS)
_clean_cache, office, sms = base._clean_cache, base.office, base.sms
D = Decimal
B = Booking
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


# --- 12. auto: the no-shows never show on the public answer -------------------------------------------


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


# --- 12. the limit of three active bookings answers as the throttle per IP ----------------------------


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


# --- 13. the daily cap of the verification codes --------------------------------------------------------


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


# --- 14. the throttles before the token's lookup ----------------------------------------------------------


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


# --- 4. a check-in pressed again with nothing to change -------------------------------------------------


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
    """The race of a check-in against an enqueue (test_wave_h_fix_races): the partita not seen by the first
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
