"""WH-B, the online booking of the milling (docs/specs/parere-ondata-h.md §3, decisions at the top: off
by default; when on, confirmed through the contact's code, by the office while no channel is active).

**Calendars and slots** (§3.2 point 1). A ``BookingCalendar`` per processing line: weekly hours in local
time, slot length (60 min), kg limits, validity. A slot's capacity is ``capacity_t_per_8h × 1000 / 8 ×
hours of the slot × booking_capacity_ratio`` (``slot_capacity``: 8.00 t/8 h, 60 min, 0.80 → 800 kg). A
slot is closed by a ``BookingClosure`` of its calendar or of every line. Slots are materialised as
``BookingSlot`` the first time a booking asks for them (``INSERT … ON CONFLICT DO NOTHING``, then
``select_for_update``): the row the capacity is decided on.

**Capacity** (§3.2 point 6, the concurrency invariant). The kilos of the bookings that hold a slot
(confirmed, checked in, converted) plus the new ones never exceed its capacity ×
``booking_overbooking_ratio``: decided under the slot's row lock, ``confirmed_kg`` recomputed under it.
A request (public or office) is refused ``slot_full`` (409) when it would not fit even before its
confirmation; the confirmation checks again. The office goes beyond with a reason
(``slot_overbooked``, a warning). Lock order: a public request's contact (``lock_contacts``, advisory
locks on its HMACs) and the system's lock of the day's codes (``lock_verifications``), then the slot,
then the booking (then, at the check-in, the queue's own rows: weighings, ticket); the queue's hooks
take the booking after the ticket with ``skip_locked`` (a new partita, the undo of a removal), so they
never wait for a check-in in progress (which links the partita itself).

**Confirmation** (§3.2 point 3, ``booking_confirmation``): ``verify_contact`` (a 6-digit code valid 10
minutes, 5 attempts, only its hash kept; it works as ``manual`` while no SMS or e-mail channel can
reach the contact, B-10), ``manual`` (the office confirms) or ``auto``. A contact with
``booking_no_show_limit`` no-shows in the campaign is confirmed by the office, and the answer to the
request never depends on it (the privacy review of wave H): in ``verify_contact`` after its code; in
``auto`` the server holds the booking for the office (``is_held``: pending in the mode ``auto``, its
kilos holding the slot, ``booking.requested`` and the warning ``booking_no_show_history``) while the
public pages show it as any other contact's, confirmed (``public_status``); the office confirms it, or
cancels it and the contact is told. The contact is matched through an HMAC with the server's secret
(``contact_hmac``): the active bookings (3 at most per contact, counted under the contact's lock; the
refusal answers as the throttle per IP, ``ContactThrottled``) and the no-shows, never the contact in
clear. The verification codes have a daily cap, system-wide and per contact
(``BOOKING_VERIFICATIONS_PER_DAY``, ``BOOKING_VERIFICATIONS_PER_CONTACT_PER_DAY``): above it no code
leaves, the booking waits for the office (``manual``, ``booking.requested``, audit
``booking.verification_capped`` with the scope).

**Cancellation** (§3.2 point 4): the customer from the link until ``booking_cancel_cutoff_hours``
before the slot (409 ``booking_cancel_cutoff``), the office always with a reason; a converted booking
is not cancellable (409 ``booking_not_cancellable``). ``no_show`` by the task two hours after the end
of the slot (``mark_no_shows``).

**Check-in and queue** (§3.2 point 5): at the arrival (``booking.checkin``: the office and the tablet)
the customer is linked (an existing one, or a new one created by the office); the partita is the
customer's open one of the day without a booking, or the one enqueued at once with the customer's
free validated deliveries; otherwise the booking stays ``checked_in`` and the first partita of the
customer that day takes it (``on_partita_created``, called by services.queue); a check-in pressed again
with nothing to change (``_unchanged_check_in``) takes no lock and writes nothing. The partita gets
``QueueTicket.booking`` and the booking becomes ``converted`` (its contact is dropped: the customer
holds it). With ``booking_queue_priority = slot_order`` the partita goes before the first waiting one
that arrived after its slot began, or that holds a later slot; with ``none`` the order is the
arrival's. A partita removed from the queue gives its booking back to ``checked_in``; its undo links
it again.

**Retention** (§3.2 point 9, ``purge_retention``): ``booking_retention_days`` after the slot, a booking
never converted loses name, contact, HMACs, token and codes; state and kg stay for the statistics.

**Privacy** (B-03, B-04, B-09): the public payloads are allow-listed in ``public_payloads``; the
answer to a request is the same whether the contact is known or not; the audit ``booking.*`` carries
ids, code, state and kg (the actor anonymous for the public), never a name or a contact; the events
go to the ``staff`` group only, with ids and state.

Every refusal is a ``BookingError`` with an HTTP status and a stable ``code`` (§3.4), warnings are
``{code, ...}``.
"""

import hashlib
import logging
import re
import secrets
from datetime import datetime, time, timedelta
from decimal import ROUND_HALF_UP, Decimal, InvalidOperation

from celery import shared_task
from django.contrib.auth.hashers import check_password, make_password
from django.core.exceptions import ValidationError
from django.core.validators import validate_email
from django.db import IntegrityError, connection, transaction
from django.db.models import Count, Q, Sum
from django.utils import timezone
from django.utils.crypto import salted_hmac
from django.utils.dateparse import parse_date, parse_datetime

from ..errors import DomainError
from ..models import (
    AdminPolicy,
    AppConfiguration,
    Booking,
    BookingCalendar,
    BookingClosure,
    BookingSlot,
    BookingVerification,
    Campaign,
    Customer,
    PrivacyNotice,
    ProcessingLine,
    QueueTicket,
    Weighing,
)
from . import staff_alerts
from .audit import record as audit
from .common import iso

logger = logging.getLogger(__name__)

KG = Decimal("0.001")
B = Booking
HOLDING = B.HOLDING_STATUSES
ACTIVE = (B.STATUS_PENDING, B.STATUS_CONFIRMED)
# the states a partita is still waiting in (services.queue.REMOVABLE)
WAITING = (QueueTicket.STATUS_REGISTERED, QueueTicket.STATUS_ACCEPTED, QueueTicket.STATUS_QUEUED)
MODE_VERIFY = AdminPolicy.BOOKING_VERIFY_CONTACT
MODE_MANUAL = AdminPolicy.BOOKING_MANUAL
MODE_AUTO = AdminPolicy.BOOKING_AUTO
CODE_PREFIX = "PR-"
CODE_ALPHABET = "23456789ABCDEFGHJKLMNPQRSTUVWXYZ"  # no 0/O, 1/I: read on the phone
CODE_LENGTH = 4
VERIFICATION_DIGITS = 6
VERIFICATION_TTL = timedelta(minutes=10)
VERIFICATION_ATTEMPTS = 5
VERIFICATION_CODES_PER_BOOKING = 3
ACTIVE_PER_CONTACT = 3
NO_SHOW_GRACE = timedelta(hours=2)
# below this share of its capacity a slot is ``limited`` on the public page
LIMITED_SHARE = Decimal("0.25")
MAX_RANGE_DAYS = 31
TIME_RE = re.compile(r"^([01]\d|2[0-3]):([0-5]\d)$")
PHONE_RE = re.compile(r"^\+[1-9]\d{7,14}$")
NAME_MAX = 120

# availability of a slot on the public page: never a count, never kilos
AVAILABLE, LIMITED, FULL = "available", "limited", "full"

# warnings (§3.4, "solo avviso")
SLOT_OVERBOOKED = "slot_overbooked"
NO_SHOW_HISTORY = "booking_no_show_history"
FASCICOLO_MAY_BE_REQUIRED = "fascicolo_may_be_required"
UNMATCHED_CUSTOMER = "booking_unmatched_customer"


class BookingError(DomainError):
    """A refused booking operation: HTTP ``status``, stable ``code`` (§3.4), ``extra`` (ids, states,
    counters and seconds only: never a name or a contact)."""


def _invalid(errors, detail="Dati della prenotazione non validi."):
    return BookingError(400, "invalid_booking", detail, errors=errors)


def _not_found(detail="Prenotazione non trovata."):
    return BookingError(404, "not_found", detail)


def _invalid_status(booking, detail="La prenotazione non è in uno stato che lo consente."):
    return BookingError(409, "booking_invalid_status", detail, booking_id=booking.id, status=booking.status)


# --- small helpers ----------------------------------------------------------------------------


def kg(value) -> Decimal:
    return Decimal(value).quantize(KG, rounding=ROUND_HALF_UP)


def kg_text(value) -> str | None:
    return None if value is None else str(kg(value))


def _actor(actor):
    return actor if getattr(actor, "is_authenticated", False) else None


def _policy():
    return AdminPolicy.get_current()


def contact_hmac(kind: str, value: str) -> str:
    """HMAC-SHA256 of a normalised contact with the server's secret (``SECRET_KEY``): matches the same
    contact across bookings without keeping it in clear (a key rotation restarts the counts)."""
    if not value:
        return ""
    return salted_hmac(f"oilmill.booking.contact.{kind}", value, algorithm="sha256").hexdigest()


def token_hash(token: str) -> str:
    return hashlib.sha256((token or "").encode("utf-8")).hexdigest()


def new_token() -> str:
    return secrets.token_urlsafe(16)  # 22 characters


def new_code() -> str:
    return CODE_PREFIX + "".join(secrets.choice(CODE_ALPHABET) for _ in range(CODE_LENGTH))


def new_verification_code() -> str:
    return f"{secrets.randbelow(10**VERIFICATION_DIGITS):0{VERIFICATION_DIGITS}d}"


def normalize_phone(raw) -> str:
    """``raw`` as ``+<digits>`` (E.164, Italian prefix when none is given), or ``ValueError``."""
    text = re.sub(r"[\s\-./()]", "", str(raw or ""))
    if text.startswith("00"):
        text = "+" + text[2:]
    elif not text.startswith("+"):
        text = "+39" + text
    if not PHONE_RE.fullmatch(text):
        raise ValueError("phone")
    return text


def normalize_email(raw) -> str:
    text = str(raw or "").strip().lower()
    try:
        validate_email(text)
    except ValidationError:
        raise ValueError("email") from None
    if len(text) > 254:
        raise ValueError("email")
    return text


def mask_phone(phone: str) -> str:
    """'+393331234512' → '+39 *** *** 12'."""
    if not phone:
        return ""
    return f"{phone[:3]} *** *** {phone[-2:]}"


def mask_email(email: str) -> str:
    """'mario.rossi@example.it' → 'm***@e***.it'."""
    if not email or "@" not in email:
        return ""
    local, domain = email.split("@", 1)
    name, _dot, tld = domain.rpartition(".")
    return f"{local[:1]}***@{(name or domain)[:1]}***" + (f".{tld}" if name else "")


def mask_name(name: str) -> str:
    """'Mario Rossi' → 'M*** R***', as the public screen masks a customer."""
    parts = (name or "").split()
    if len(parts) >= 2:
        return f"{parts[0][0]}*** {parts[-1][0]}***"
    if parts:
        return f"{parts[0][0]}***"
    return ""


def masked_contact(booking) -> str:
    return mask_phone(booking.contact_phone) if booking.contact_phone else mask_email(booking.contact_email)


# --- calendars and slots ----------------------------------------------------------------------


def slot_capacity(line, slot_minutes, policy=None) -> Decimal | None:
    """The kg a slot of ``slot_minutes`` offers on ``line``: ``capacity_t_per_8h × 1000 / 8 × hours ×
    booking_capacity_ratio`` (3 decimals); None when the line has no capacity."""
    if line is None or line.capacity_t_per_8h is None:
        return None
    policy = policy or _policy()
    hours = Decimal(slot_minutes) / Decimal(60)
    return kg(Decimal(line.capacity_t_per_8h) * Decimal(1000) / Decimal(8) * hours * Decimal(policy.booking_capacity_ratio))


def _parse_time(text):
    match = TIME_RE.fullmatch(text) if isinstance(text, str) else None
    if match is None:
        raise ValueError
    return time(int(match.group(1)), int(match.group(2)))


def parse_weekly_hours(value, slot_minutes) -> dict:
    """``{"mon": [["08:00", "12:00"], ...], ...}`` checked: known days, ``HH:MM`` ranges in order, not
    overlapping, each at least one slot long; ``ValueError`` with the message otherwise."""
    if not isinstance(value, dict):
        raise ValueError("Serve un oggetto con i giorni della settimana.")
    result = {}
    for day, ranges in value.items():
        if day not in BookingCalendar.WEEKDAYS:
            raise ValueError(f"Giorno sconosciuto: {day}.")
        if not isinstance(ranges, list):
            raise ValueError(f"{day}: serve un elenco di fasce orarie.")
        parsed = []
        for item in ranges:
            if not isinstance(item, (list, tuple)) or len(item) != 2:
                raise ValueError(f"{day}: ogni fascia è [inizio, fine].")
            try:
                start, end = _parse_time(item[0]), _parse_time(item[1])
            except ValueError:
                raise ValueError(f"{day}: orari nel formato HH:MM.") from None
            minutes = (end.hour * 60 + end.minute) - (start.hour * 60 + start.minute)
            if minutes < slot_minutes:
                raise ValueError(f"{day}: la fascia {item[0]}-{item[1]} è più corta di uno slot.")
            parsed.append((start, end))
        parsed.sort()
        for (_s1, e1), (s2, _e2) in zip(parsed, parsed[1:], strict=False):
            if s2 < e1:
                raise ValueError(f"{day}: le fasce orarie si sovrappongono.")
        if parsed:
            result[day] = [[f"{s:%H:%M}", f"{e:%H:%M}"] for s, e in parsed]
    return {day: result[day] for day in BookingCalendar.WEEKDAYS if day in result}


def _aware(day, moment):
    return timezone.make_aware(datetime.combine(day, moment), timezone.get_current_timezone())


def calendar_slots(calendar, day_from, day_to):
    """``[(starts_at, ends_at)]`` of ``calendar`` between the two local dates (both included), within
    its validity, in time order."""
    slots = []
    day = max(day_from, calendar.valid_from) if calendar.valid_from else day_from
    last = min(day_to, calendar.valid_to) if calendar.valid_to else day_to
    step = timedelta(minutes=calendar.slot_minutes)
    while day <= last:
        for start_text, end_text in (calendar.weekly_hours or {}).get(BookingCalendar.WEEKDAYS[day.weekday()], []):
            start, end = _aware(day, _parse_time(start_text)), _aware(day, _parse_time(end_text))
            moment = start
            while moment + step <= end:
                slots.append((moment, moment + step))
                moment += step
        day += timedelta(days=1)
    return slots


def _closures(calendar, starts, ends):
    return list(
        BookingClosure.objects.filter(Q(calendar=calendar) | Q(calendar__isnull=True), starts_at__lt=ends, ends_at__gt=starts)
    )


def _closed(closures, starts, ends) -> bool:
    return any(item.starts_at < ends and item.ends_at > starts for item in closures)


def active_calendar(line_id):
    calendar = (BookingCalendar.objects.select_related("line")
                .filter(line_id=line_id, is_active=True, line__is_active=True).first())
    return calendar


def _slot_of(calendar, starts_at):
    """``(starts_at, ends_at)`` of the calendar's slot that starts at ``starts_at``, or 400 ``invalid_slot``."""
    local_day = timezone.localtime(starts_at).date()
    for starts, ends in calendar_slots(calendar, local_day, local_day):
        if starts == starts_at:
            return starts, ends
    raise BookingError(400, "invalid_slot", "Lo slot richiesto non esiste nel calendario della linea.")


def _materialize_and_lock(calendar, starts_at, ends_at):
    """The ``BookingSlot`` row under its lock, created when missing (concurrent creations meet on the
    unique index: one inserts, the other waits for it and then locks the same row)."""
    BookingSlot.objects.bulk_create(
        [BookingSlot(calendar=calendar, line_id=calendar.line_id, starts_at=starts_at, ends_at=ends_at)],
        ignore_conflicts=True,
    )
    return BookingSlot.objects.select_for_update().select_related("calendar", "line").get(line_id=calendar.line_id, starts_at=starts_at)


def lock_slot(slot_id):
    return BookingSlot.objects.select_for_update().select_related("calendar", "line").get(pk=slot_id)


def _held_kg(slot_id, exclude=None) -> Decimal:
    rows = Booking.objects.filter(slot_id=slot_id).filter(Q(status__in=HOLDING) | HELD)
    if exclude is not None:
        rows = rows.exclude(pk=exclude)
    return kg(rows.aggregate(total=Sum("estimated_kg"))["total"] or 0)


def refresh_slot(slot, policy=None):
    """Capacity from the line and the policy now, confirmed kg from the bookings (under the slot's lock)."""
    capacity = slot_capacity(slot.line, slot.calendar.slot_minutes, policy) or Decimal("0")
    slot.capacity_kg = kg(capacity)
    slot.confirmed_kg = _held_kg(slot.pk)
    slot.save(update_fields=["capacity_kg", "confirmed_kg"])
    return slot


def limit_kg(slot, policy=None) -> Decimal:
    policy = policy or _policy()
    return kg(Decimal(slot.capacity_kg) * Decimal(policy.booking_overbooking_ratio))


def _fits(slot, amount, policy, *, booking=None) -> bool:
    """Whether ``amount`` more kilos fit the slot (``confirmed_kg`` read under its lock); ``booking``: the
    one being confirmed, whose kilos the slot already holds when it is held (``is_held``)."""
    already = booking.estimated_kg if booking is not None and is_held(booking) else 0
    return slot.confirmed_kg - already + amount <= limit_kg(slot, policy)


def availability_of(capacity, confirmed, *, policy, min_kg=None) -> str:
    limit = Decimal(capacity) * Decimal(policy.booking_overbooking_ratio)
    remaining = limit - Decimal(confirmed)
    least = Decimal(min_kg) if min_kg else KG
    if capacity <= 0 or remaining < least:
        return FULL
    if remaining < Decimal(capacity) * LIMITED_SHARE:
        return LIMITED
    return AVAILABLE


def lock_booking(booking_id):
    """``(slot, booking)`` under their locks, in the order of every booking operation: the slot first."""
    slot_id = Booking.objects.filter(pk=booking_id).values_list("slot_id", flat=True).first()
    if slot_id is None:
        raise _not_found()
    slot = lock_slot(slot_id)
    booking = (Booking.objects.select_for_update(of=("self",)).select_related("slot__line", "slot__calendar", "customer")
               .get(pk=booking_id))
    return slot, booking


def window_end(policy, today=None):
    return (today or timezone.localdate()) + timedelta(days=policy.booking_window_days)


def check_time(starts, ends, *, policy, public, now=None):
    """The slot's time against now, the notice and the window (the office: only a slot not over)."""
    now = now or timezone.now()
    if public:
        if starts <= now:
            raise BookingError(400, "slot_in_past", "Lo slot è già iniziato.")
        if starts < now + timedelta(hours=policy.booking_cutoff_hours):
            raise BookingError(400, "booking_cutoff", "Lo slot è troppo vicino: serve un preavviso maggiore.",
                               cutoff_hours=policy.booking_cutoff_hours)
        if timezone.localtime(starts).date() > window_end(policy, timezone.localtime(now).date()):
            raise BookingError(400, "outside_booking_window", "Lo slot è oltre la finestra prenotabile.",
                               window_days=policy.booking_window_days)
    elif ends <= now:
        raise BookingError(400, "slot_in_past", "Lo slot è già terminato.")


def check_kg(calendar, amount):
    if amount <= 0 or (calendar.min_kg is not None and amount < calendar.min_kg) or (
            calendar.max_kg is not None and amount > calendar.max_kg):
        raise BookingError(400, "kg_out_of_range", "Quantità di olive fuori dai limiti della linea.",
                           min_kg=kg_text(calendar.min_kg), max_kg=kg_text(calendar.max_kg))


# --- privacy notices --------------------------------------------------------------------------


def current_notice(purpose=PrivacyNotice.PURPOSE_BOOKING):
    return PrivacyNotice.objects.filter(purpose=purpose, published_at__lte=timezone.now()).order_by("-version").first()


def publish_notice(data, *, actor):
    """A new version of the booking's information (never an edit): ``{title, body_it, body_en}``."""
    data = data if isinstance(data, dict) else {}
    errors = {}
    title = str(data.get("title") or "").strip()
    body_it = str(data.get("body_it") or "").strip()
    body_en = str(data.get("body_en") or "").strip()
    if not title:
        errors["title"] = "Obbligatorio."
    elif len(title) > 150:
        errors["title"] = "Al massimo 150 caratteri."
    if not body_it:
        errors["body_it"] = "Obbligatorio."
    if errors:
        raise BookingError(400, "invalid_privacy_notice", "Informativa non valida.", errors=errors)
    from .numbering import allocate

    with transaction.atomic():
        floor = PrivacyNotice.objects.filter(purpose=PrivacyNotice.PURPOSE_BOOKING).order_by("-version").values_list(
            "version", flat=True).first() or 0
        version = allocate("privacy_notice:booking", floor=floor)
        notice = PrivacyNotice.objects.create(version=version, title=title, body_it=body_it, body_en=body_en,
                                              published_by=_actor(actor))
        audit("privacy_notice.published", {"notice_id": notice.id, "purpose": notice.purpose, "version": notice.version},
              actor=actor, target=notice)
    return notice


# --- calendars and closures (the office) ------------------------------------------------------


def _decimal_or_none(value, field, errors):
    if value in (None, ""):
        return None
    try:
        number = Decimal(str(value).replace(",", "."))
    except (InvalidOperation, ValueError):
        errors[field] = "Serve un numero."
        return None
    if not number.is_finite() or number <= 0:
        errors[field] = "Serve un numero positivo."
        return None
    if number != number.quantize(KG):
        errors[field] = "Al massimo 3 decimali."
        return None
    if number >= Decimal("10000000"):
        errors[field] = "Valore troppo grande."
        return None
    return kg(number)


def _date_or_none(value, field, errors):
    if value in (None, ""):
        return None
    try:
        parsed = parse_date(str(value))
    except ValueError:
        parsed = None
    if parsed is None:
        errors[field] = "Serve una data (AAAA-MM-GG)."
    return parsed


CALENDAR_FIELDS = ("is_active", "slot_minutes", "weekly_hours", "min_kg", "max_kg", "valid_from", "valid_to")


def _calendar_values(data, current=None):
    errors, values = {}, {}
    unknown = sorted(set(data) - set(CALENDAR_FIELDS) - {"line_id"})
    for field in unknown:
        errors[field] = "Campo non modificabile."
    if "is_active" in data:
        if not isinstance(data["is_active"], bool):
            errors["is_active"] = "Vero o falso."
        else:
            values["is_active"] = data["is_active"]
    minutes = current.slot_minutes if current else 60
    if "slot_minutes" in data:
        value = data["slot_minutes"]
        if isinstance(value, bool) or not isinstance(value, int) or not 15 <= value <= 480:
            errors["slot_minutes"] = "Tra 15 e 480 minuti."
        else:
            values["slot_minutes"] = minutes = value
    if "weekly_hours" in data or "slot_minutes" in values:
        try:
            values["weekly_hours"] = parse_weekly_hours(data.get("weekly_hours", current.weekly_hours if current else {}), minutes)
        except ValueError as exc:
            errors["weekly_hours"] = str(exc)
    for field in ("min_kg", "max_kg"):
        if field in data:
            values[field] = _decimal_or_none(data[field], field, errors)
    for field in ("valid_from", "valid_to"):
        if field in data:
            values[field] = _date_or_none(data[field], field, errors)

    def merged(field):
        return values.get(field, getattr(current, field, None))

    if not {"min_kg", "max_kg"} & set(errors) and merged("min_kg") is not None and merged("max_kg") is not None \
            and merged("max_kg") < merged("min_kg"):
        errors["max_kg"] = "Il massimo non è sotto il minimo."
    if not {"valid_from", "valid_to"} & set(errors) and merged("valid_from") and merged("valid_to") \
            and merged("valid_to") < merged("valid_from"):
        errors["valid_to"] = "La fine non precede l'inizio."
    if errors:
        raise BookingError(400, "invalid_calendar", "Calendario non valido.", errors=errors)
    return values


def create_calendar(data, *, actor):
    data = data if isinstance(data, dict) else {}
    line = ProcessingLine.objects.filter(pk=data.get("line_id")).first() if isinstance(data.get("line_id"), int) else None
    if line is None:
        raise BookingError(400, "invalid_calendar", "Calendario non valido.", errors={"line_id": "Linea non trovata."})
    values = _calendar_values(data)
    if line.capacity_t_per_8h is None:
        raise BookingError(409, "line_capacity_missing", "La linea non ha una capacità (t/8 h): indicala prima.", line_id=line.id)
    with transaction.atomic():
        try:
            with transaction.atomic():
                calendar = BookingCalendar.objects.create(line=line, **values)
        except IntegrityError:
            raise BookingError(409, "calendar_exists", "La linea ha già un calendario.", line_id=line.id) from None
        audit("booking_calendar.created", {"calendar_id": calendar.id, "line_id": line.id, "fields": sorted(values)},
              actor=actor, target=calendar)
        staff_alerts.publish("booking.calendar_updated", actor=actor, calendar_id=calendar.id)
    return calendar


def update_calendar(calendar_id, data, *, actor):
    data = data if isinstance(data, dict) else {}
    if "line_id" in data:
        raise BookingError(400, "invalid_calendar", "Calendario non valido.", errors={"line_id": "Non modificabile."})
    with transaction.atomic():
        calendar = BookingCalendar.objects.select_for_update(of=("self",)).select_related("line").filter(pk=calendar_id).first()
        if calendar is None:
            raise BookingError(404, "not_found", "Calendario non trovato.")
        values = _calendar_values(data, calendar)
        if values.get("is_active") and calendar.line.capacity_t_per_8h is None:
            raise BookingError(409, "line_capacity_missing", "La linea non ha una capacità (t/8 h): indicala prima.",
                               line_id=calendar.line_id)
        changed = sorted(field for field, value in values.items() if getattr(calendar, field) != value)
        for field, value in values.items():
            setattr(calendar, field, value)
        if changed:
            calendar.save()
            audit("booking_calendar.updated", {"calendar_id": calendar.id, "line_id": calendar.line_id, "fields": changed},
                  actor=actor, target=calendar)
            staff_alerts.publish("booking.calendar_updated", actor=actor, calendar_id=calendar.id)
    return calendar


def _parse_moment(value, field, errors):
    try:
        moment = parse_datetime(str(value)) if value not in (None, "") else None
    except ValueError:
        moment = None
    if moment is None:
        errors[field] = "Serve data e ora (ISO 8601)."
        return None
    if timezone.is_naive(moment):
        moment = timezone.make_aware(moment, timezone.get_current_timezone())
    return moment


def create_closure(data, *, actor):
    """A closure of a calendar (``calendar_id``) or of every line (null): ``(closure, warnings)``, the
    warning ``closure_has_bookings`` with the bookings still active inside it (the office cancels them,
    with its reason: nothing is cancelled here)."""
    data = data if isinstance(data, dict) else {}
    errors = {}
    calendar = None
    if data.get("calendar_id") not in (None, ""):
        calendar = BookingCalendar.objects.filter(pk=data.get("calendar_id")).first() if isinstance(data.get("calendar_id"), int) else None
        if calendar is None:
            errors["calendar_id"] = "Calendario non trovato."
    starts = _parse_moment(data.get("starts_at"), "starts_at", errors)
    ends = _parse_moment(data.get("ends_at"), "ends_at", errors)
    reason = str(data.get("reason") or "").strip()
    if len(reason) > 200:
        errors["reason"] = "Al massimo 200 caratteri."
    if starts and ends and ends <= starts:
        errors["ends_at"] = "La fine segue l'inizio."
    if errors:
        raise BookingError(400, "invalid_closure", "Chiusura non valida.", errors=errors)
    with transaction.atomic():
        closure = BookingClosure.objects.create(calendar=calendar, starts_at=starts, ends_at=ends, reason=reason,
                                                created_by=_actor(actor))
        inside = Booking.objects.filter(status__in=(*ACTIVE, B.STATUS_CHECKED_IN), slot__starts_at__lt=ends, slot__ends_at__gt=starts)
        if calendar is not None:
            inside = inside.filter(slot__calendar=calendar)
        booking_ids = sorted(inside.values_list("id", flat=True))
        audit("booking_closure.created", {"closure_id": closure.id, "calendar_id": calendar.id if calendar else None,
                                          "starts_at": iso(starts), "ends_at": iso(ends),
                                          "booking_ids": booking_ids}, actor=actor, target=closure)
        staff_alerts.publish("booking.calendar_updated", actor=actor, closure_id=closure.id)
    warnings = [{"code": "closure_has_bookings", "booking_ids": booking_ids, "count": len(booking_ids)}] if booking_ids else []
    return closure, warnings


def delete_closure(closure_id, *, actor):
    with transaction.atomic():
        closure = BookingClosure.objects.select_for_update().filter(pk=closure_id).first()
        if closure is None:
            raise BookingError(404, "not_found", "Chiusura non trovata.")
        payload = {"closure_id": closure.id, "calendar_id": closure.calendar_id, "starts_at": iso(closure.starts_at),
                   "ends_at": iso(closure.ends_at)}
        closure.delete()
        audit("booking_closure.deleted", payload, actor=actor)
        staff_alerts.publish("booking.calendar_updated", actor=actor, closure_id=payload["closure_id"])


# --- reading the slots ------------------------------------------------------------------------


def parse_range(day_from, day_to, *, default_days=7, max_days=MAX_RANGE_DAYS):
    """``(from, to)`` local dates from the query (default: today and the next ``default_days``), at most
    ``max_days`` apart; 400 ``invalid_range``."""
    today = timezone.localdate()
    try:
        start = parse_date(day_from) if day_from else today
        end = parse_date(day_to) if day_to else (start or today) + timedelta(days=default_days)
    except (TypeError, ValueError):
        start = end = None
    if start is None or end is None or end < start or (end - start).days > max_days:
        raise BookingError(400, "invalid_range", f"Intervallo di date non valido (al massimo {max_days} giorni).")
    return start, end


def slot_rows(calendar, day_from, day_to, *, policy=None, now=None):
    """The calendar's slots between two dates, materialised or not: ``[{starts_at, ends_at, slot,
    capacity_kg, confirmed_kg, pending_kg, closed}]`` (the kilos of the materialised rows, the
    capacity from the line and the policy now)."""
    policy = policy or _policy()
    slots = calendar_slots(calendar, day_from, day_to)
    if not slots:
        return []
    first, last = slots[0][0], slots[-1][1]
    stored = {row.starts_at: row for row in BookingSlot.objects.filter(line_id=calendar.line_id, starts_at__gte=first, starts_at__lt=last)}
    pending = dict(
        Booking.objects.filter(slot__line_id=calendar.line_id, slot__starts_at__gte=first, slot__starts_at__lt=last, status=B.STATUS_PENDING)
        .exclude(HELD)  # a held booking's kilos are in confirmed_kg (refresh_slot)
        .values_list("slot__starts_at").annotate(total=Sum("estimated_kg"))
    )
    counts = dict(
        Booking.objects.filter(slot__line_id=calendar.line_id, slot__starts_at__gte=first, slot__starts_at__lt=last,
                               status__in=(*HOLDING, B.STATUS_PENDING))
        .values_list("slot__starts_at").annotate(total=Count("id"))
    )
    capacity = slot_capacity(calendar.line, calendar.slot_minutes, policy) or Decimal("0")
    closures = _closures(calendar, first, last)
    rows = []
    for starts, ends in slots:
        row = stored.get(starts)
        rows.append({
            "starts_at": starts, "ends_at": ends, "slot": row, "capacity_kg": capacity,
            "confirmed_kg": kg(row.confirmed_kg) if row else kg(0),
            "pending_kg": kg(pending.get(starts) or 0), "bookings_count": counts.get(starts, 0),
            "closed": _closed(closures, starts, ends),
        })
    return rows


def public_availability(line_id, day_from, day_to, *, now=None):
    """``[{starts_at, ends_at, availability}]`` of the bookable slots of the line (open, after the
    notice, within the window): only a state per slot, never a count or kilos (B-03)."""
    policy = _policy()
    calendar = active_calendar(line_id)
    if calendar is None:
        raise BookingError(400, "invalid_slot", "Linea non prenotabile.")
    now = now or timezone.now()
    today = timezone.localtime(now).date()
    start, end = parse_range(day_from, day_to, default_days=policy.booking_window_days,
                             max_days=max(MAX_RANGE_DAYS, policy.booking_window_days))
    end = min(end, window_end(policy, today))
    earliest = now + timedelta(hours=policy.booking_cutoff_hours)
    result = []
    if end < start:
        return calendar, result
    for row in slot_rows(calendar, max(start, today), end, policy=policy, now=now):
        if row["closed"] or row["starts_at"] < earliest:
            continue
        result.append({"starts_at": row["starts_at"], "ends_at": row["ends_at"],
                       "availability": availability_of(row["capacity_kg"], row["confirmed_kg"], policy=policy,
                                                       min_kg=calendar.min_kg)})
    return calendar, result


# --- requests ---------------------------------------------------------------------------------


def _bool(data, field, errors, default=False):
    value = data.get(field, default)
    if not isinstance(value, bool):
        errors[field] = "Vero o falso."
        return default
    return value


def _choice(data, field, choices, errors, default=""):
    value = data.get(field, default)
    value = "" if value is None else value
    if not isinstance(value, str) or value not in [code for code, _label in choices]:
        errors[field] = "Valore non ammesso."
        return default
    return value


def _amount(data, errors):
    value = data.get("estimated_kg")
    if isinstance(value, bool) or not isinstance(value, (int, str, float, Decimal)):
        errors["estimated_kg"] = "Serve una quantità in kg."
        return None
    try:
        number = Decimal(str(value).replace(",", "."))
    except (InvalidOperation, ValueError):
        errors["estimated_kg"] = "Serve una quantità in kg."
        return None
    if not number.is_finite() or number >= Decimal("10000000"):
        errors["estimated_kg"] = "Serve una quantità in kg."
        return None
    if number != number.quantize(KG):
        errors["estimated_kg"] = "Al massimo 3 decimali."
        return None
    return kg(number)


def _contact(data, *, required):
    """``(name, phone, email)`` normalised; 400 ``contact_required`` / ``invalid_contact``."""
    name = str(data.get("contact_name") or "").strip()
    raw_phone = str(data.get("contact_phone") or "").strip()
    raw_email = str(data.get("contact_email") or "").strip()
    if required and (not name or not (raw_phone or raw_email)):
        missing = [field for field, value in (("contact_name", name), ("contact", raw_phone or raw_email)) if not value]
        raise BookingError(400, "contact_required", "Servono il nome e un telefono o un'email.", fields=missing)
    invalid = []
    if len(name) > NAME_MAX:
        invalid.append("contact_name")
    phone = email = ""
    if raw_phone:
        try:
            phone = normalize_phone(raw_phone)
        except ValueError:
            invalid.append("contact_phone")
    if raw_email:
        try:
            email = normalize_email(raw_email)
        except ValueError:
            invalid.append("contact_email")
    if invalid:
        raise BookingError(400, "invalid_contact", "Recapito non valido.", fields=invalid)
    return name, phone, email


def _request_values(data, *, public):
    """The fields of a request, checked: ``(calendar, starts, values)``; the refusals in §3.4 order."""
    data = data if isinstance(data, dict) else {}
    errors = {}
    line_id = data.get("line_id")
    starts = _parse_moment(data.get("starts_at"), "starts_at", errors)
    amount = _amount(data, errors)
    values = {
        "is_organic": _bool(data, "is_organic", errors),
        "certification": _choice(data, "certification", [("", ""), *Weighing.CERTIFICATION_CHOICES], errors),
        "oil_destination": _choice(data, "oil_destination", B.DESTINATION_CHOICES, errors),
        "language": _choice(data, "language", Customer.LANGUAGE_CHOICES, errors, default="it") or "it",
    }
    if not isinstance(line_id, int) or isinstance(line_id, bool):
        errors["line_id"] = "Linea non valida."
    if errors:
        raise _invalid(errors)
    calendar = active_calendar(line_id)
    if calendar is None:
        raise BookingError(400, "invalid_slot", "Linea non prenotabile.")
    values["estimated_kg"] = amount
    return calendar, starts, values


def _history(phone_hmac, email_hmac, *, day=None) -> int:
    """The contact's no-shows in the campaign of ``day`` (today)."""
    match = Q()
    if phone_hmac:
        match |= Q(phone_hmac=phone_hmac)
    if email_hmac:
        match |= Q(email_hmac=email_hmac)
    if not match:
        return 0
    _label, start, end = Campaign.bounds_for(day or timezone.localdate())
    return Booking.objects.filter(match, status=B.STATUS_NO_SHOW, slot__starts_at__date__gte=start,
                                  slot__starts_at__date__lte=end).count()


def no_show_count(booking) -> int:
    return _history(booking.phone_hmac, booking.email_hmac)


def _active_for_contact(phone_hmac, email_hmac, now) -> int:
    match = Q()
    if phone_hmac:
        match |= Q(phone_hmac=phone_hmac)
    if email_hmac:
        match |= Q(email_hmac=email_hmac)
    if not match:
        return 0
    return Booking.objects.filter(match, status__in=ACTIVE, slot__ends_at__gt=now).count()


def channel_status(config=None) -> dict:
    """``{"sms": bool, "email": bool}``: the channels enabled in Administration now."""
    from . import notices

    config = config or AppConfiguration.get_current()
    return {"sms": notices.channel_enabled(notices.SMS, config), "email": notices.channel_enabled(notices.EMAIL, config)}


def reachable_channels(phone, email, config=None) -> list:
    """The channels a code can leave through for this contact now (SMS first)."""
    from . import notices

    config = config or AppConfiguration.get_current()
    channels = []
    if phone and notices.channel_enabled(notices.SMS, config):
        channels.append(notices.SMS)
    if email and notices.channel_enabled(notices.EMAIL, config):
        channels.append(notices.EMAIL)
    return channels


def effective_mode(policy, *, phone, email, config=None) -> str:
    """How a public request is confirmed: the policy's mode, ``manual`` for ``verify_contact`` without
    a channel that reaches the contact (B-10). The contact's no-shows never change what the request is
    answered (``request_public`` holds an ``auto`` booking for the office, ``verify`` looks at them after
    the code)."""
    mode = policy.booking_confirmation
    if mode == MODE_VERIFY and not reachable_channels(phone, email, config):
        return MODE_MANUAL
    return mode


def is_held(booking) -> bool:
    """A public request of ``auto`` that the server keeps for the office (the contact's no-shows reached
    ``booking_no_show_limit``): pending with the mode ``auto``, the only pending booking in that mode.
    The public pages answer it as a confirmed one (``public_status``: B-04, the history never shows), its
    kilos hold the slot, the office confirms or cancels it (``booking.requested``, the warning
    ``booking_no_show_history``)."""
    return booking.status == B.STATUS_PENDING and booking.confirmation_mode == MODE_AUTO


HELD = Q(status=B.STATUS_PENDING, confirmation_mode=MODE_AUTO)


def _answered_confirmed(booking) -> bool:
    """Confirmed, or held and answered as confirmed: the contact gets its reminder and its no-show alike."""
    return booking.status == B.STATUS_CONFIRMED or is_held(booking)


def public_status(booking) -> str:
    """The state the public pages show: a held booking (``is_held``) is ``confirmed`` there, as for a
    contact without no-shows."""
    return B.STATUS_CONFIRMED if is_held(booking) else booking.status


# --- the contact's locks and the cap of the verification codes (privacy review of wave H) -------------

# pg_advisory_xact_lock(int, int) classes: a contact (its HMAC), the day's codes of the whole system
CONTACT_LOCK = 72_011
VERIFICATION_LOCK = 72_012
VERIFICATION_CAPPED = "booking.verification_capped"


def _advisory_key(value: str) -> int:
    """A signed 32-bit key of an HMAC (hex): two contacts on one key only wait for each other."""
    number = int(value[:8], 16)
    return number - (1 << 32) if number >= (1 << 31) else number


def lock_contacts(*hmacs):
    """The contacts (their HMACs) locked for the transaction, by key: their active bookings and their
    codes of the day are counted under these locks. Taken first, before the slot (and the system's lock
    of the codes)."""
    keys = sorted({_advisory_key(value) for value in hmacs if value})
    with connection.cursor() as cursor:
        for key in keys:
            cursor.execute("SELECT pg_advisory_xact_lock(%s, %s)", [CONTACT_LOCK, key])


def lock_verifications():
    """The system's lock of the day's verification codes (after the contacts', before the slot)."""
    with connection.cursor() as cursor:
        cursor.execute("SELECT pg_advisory_xact_lock(%s, %s)", [VERIFICATION_LOCK, 0])


def verification_cap(phone_hmac, email_hmac) -> str | None:
    """``"system"`` or ``"contact"`` when one more code today would pass ``BOOKING_VERIFICATIONS_PER_DAY``
    (every contact) or ``BOOKING_VERIFICATIONS_PER_CONTACT_PER_DAY`` (this contact, by its HMACs), None
    otherwise. Under ``lock_contacts`` and ``lock_verifications``."""
    from django.conf import settings

    today = BookingVerification.objects.filter(created_at__gte=_today_start())
    if today.count() >= settings.BOOKING_VERIFICATIONS_PER_DAY:
        return "system"
    match = Q()
    if phone_hmac:
        match |= Q(booking__phone_hmac=phone_hmac)
    if email_hmac:
        match |= Q(booking__email_hmac=email_hmac)
    if match and today.filter(match).count() >= settings.BOOKING_VERIFICATIONS_PER_CONTACT_PER_DAY:
        return "contact"
    return None


def _to_office(booking, scope, *, actor):
    """Above the cap of the codes: the booking waits for the office (``manual``), which gets the
    ``booking.requested`` alert; the audit and the log say the scope, never the contact."""
    booking.confirmation_mode = MODE_MANUAL
    booking.save(update_fields=["confirmation_mode", "updated_at"])
    audit("booking.verification_capped", {"booking_id": booking.id, "code": booking.code, "status": booking.status,
                                          "scope": scope}, actor=actor, target=booking)
    logger.warning("Booking %s: verification codes capped (%s), confirmation left to the office", booking.id, scope)
    staff_alerts.publish("booking.requested", actor=actor, booking_id=booking.id, status=booking.status)


class ContactThrottled(BookingError):
    """429 ``throttled`` of the contact's limit (``ACTIVE_PER_CONTACT`` active bookings): the public view
    answers it exactly as its throttle per IP (views.booking), never saying why."""

    def __init__(self):
        super().__init__(429, "throttled", "Troppe richieste.")


def _create_row(**fields):
    """The booking with a fresh short code (another one on the rare clash) and a token: ``(booking, token)``."""
    for _attempt in range(12):
        token = new_token()
        try:
            with transaction.atomic():
                return Booking.objects.create(code=new_code(), token_hash=token_hash(token), **fields), token
        except IntegrityError:
            continue
    raise RuntimeError("could not allocate a booking code")


def _booking_ids(booking) -> dict:
    """What the audit and the events say of a booking: ids, code, state and kg, never a name or a contact."""
    return {"booking_id": booking.id, "code": booking.code, "status": booking.status, "slot_id": booking.slot_id,
            "line_id": booking.slot.line_id, "starts_at": iso(booking.slot.starts_at),
            "estimated_kg": kg_text(booking.estimated_kg)}


def publish(booking, *, actor=None):
    staff_alerts.publish("booking.updated", actor=actor, id=booking.id, status=booking.status, slot_id=booking.slot_id)


def request_public(data, *, actor, now=None):
    """A request from the public page (``booking_enabled``): ``(booking, token)``. Refusals: 404
    ``booking_disabled`` (off, or no information published), 400 ``invalid_booking``,
    ``invalid_slot``, ``privacy_notice_required``, ``contact_required``, ``invalid_contact``,
    ``slot_in_past``, ``booking_cutoff``, ``outside_booking_window``, ``kg_out_of_range``, 409
    ``slot_closed``, ``slot_full``, 429 ``throttled`` (3 active bookings with the same contact, counted
    under the contact's lock: ``ContactThrottled``, answered as the throttle per IP). The answer does not
    depend on whether the contact is known (B-04), nor on its no-shows: in ``auto`` a contact with
    ``booking_no_show_limit`` no-shows gets the answer of any other (confirmed), while the server holds
    the booking for the office (``is_held``: ``booking.requested`` and the warning
    ``booking_no_show_history``). In ``verify_contact`` above the day's cap of the codes
    (``verification_cap``) the booking waits for the office (``manual``, ``booking.requested``)."""
    policy = _policy()
    notice = current_notice()
    if not policy.booking_enabled or notice is None:
        raise BookingError(404, "booking_disabled", "La prenotazione online non è attiva.")
    now = now or timezone.now()
    data = data if isinstance(data, dict) else {}
    calendar, starts, values = _request_values(data, public=True)
    if data.get("privacy_acknowledged") is not True or data.get("privacy_notice_version") != notice.version:
        raise BookingError(400, "privacy_notice_required", "Conferma di aver letto l'informativa sulla privacy.",
                           privacy_notice_version=notice.version)
    name, phone, email = _contact(data, required=True)
    starts, ends = _slot_of(calendar, starts)
    check_time(starts, ends, policy=policy, public=True, now=now)
    check_kg(calendar, values["estimated_kg"])
    phone_hmac, email_hmac = contact_hmac("phone", phone), contact_hmac("email", email)
    config = AppConfiguration.get_current()
    mode = effective_mode(policy, phone=phone, email=email, config=config)
    with transaction.atomic():
        # the contact first (its active bookings, its codes of the day), then the system's codes, then the slot
        lock_contacts(phone_hmac, email_hmac)
        if _active_for_contact(phone_hmac, email_hmac, now) >= ACTIVE_PER_CONTACT:
            raise ContactThrottled()
        if mode == MODE_VERIFY:
            lock_verifications()
        slot = _materialize_and_lock(calendar, starts, ends)
        if _closed(_closures(calendar, starts, ends), starts, ends):
            raise BookingError(409, "slot_closed", "Lo slot è chiuso.")
        refresh_slot(slot, policy)
        if not _fits(slot, values["estimated_kg"], policy):
            raise BookingError(409, "slot_full", "Lo slot non ha più posto per questa quantità.")
        held = mode == MODE_AUTO and _history(phone_hmac, email_hmac) >= policy.booking_no_show_limit
        booking, token = _create_row(
            status=B.STATUS_PENDING, source=B.SOURCE_PUBLIC, confirmation_mode=mode, slot=slot,
            contact_name=name, contact_phone=phone, contact_email=email, phone_hmac=phone_hmac, email_hmac=email_hmac,
            privacy_notice=notice, privacy_acknowledged_at=now, **values,
        )
        audit("booking.created", {**_booking_ids(booking), "source": booking.source, "confirmation_mode": mode,
                                  "privacy_notice_version": notice.version, **({"held_for_office": True} if held else {})},
              actor=actor, target=booking)
        from . import booking_notices

        if held:
            # answered and told as confirmed (public_status), its kilos hold the slot, the office decides
            refresh_slot(slot, policy)
            booking_notices.request(booking, booking_notices.EVENT_CONFIRMED, actor=actor)
            staff_alerts.publish("booking.requested", actor=actor, booking_id=booking.id, status=booking.status)
        elif mode == MODE_AUTO:
            _confirm_locked(slot, booking, actor=actor, policy=policy, now=now)
        elif mode == MODE_VERIFY:
            scope = verification_cap(phone_hmac, email_hmac)
            if scope is not None:
                _to_office(booking, scope, actor=actor)
            else:
                channel = reachable_channels(phone, email, config)[0]
                BookingVerification.objects.create(booking=booking, channel=channel)
                booking_notices.request(booking, booking_notices.EVENT_VERIFICATION, actor=actor, channel=channel)
        else:
            staff_alerts.publish("booking.requested", actor=actor, booking_id=booking.id, status=booking.status)
        publish(booking, actor=actor)
    return booking, token


def create_by_office(data, *, actor, now=None):
    """A booking typed by the office (``booking.manage``), for a customer or a contact: ``(booking,
    token, warnings)``. ``confirm`` (default true) confirms it at once, beyond the capacity only with
    ``overbook_reason`` (``slot_overbooked``); without it the booking waits for its confirmation
    (``manual``). The window and the notice of the public page do not apply, a slot over does."""
    policy = _policy()
    now = now or timezone.now()
    data = data if isinstance(data, dict) else {}
    calendar, starts, values = _request_values(data, public=False)
    customer = None
    if data.get("customer_id") not in (None, ""):
        customer_id = data.get("customer_id")
        customer = Customer.objects.filter(pk=customer_id).first() if isinstance(customer_id, int) else None
        if customer is None:
            raise _invalid({"customer_id": "Cliente non trovato."})
    name, phone, email = _contact(data, required=False)
    if customer is None and not (name or phone or email):
        raise BookingError(400, "contact_required", "Indica il cliente o almeno il nome di chi prenota.",
                           fields=["customer_id", "contact_name"])
    confirm = data.get("confirm", True)
    reason = str(data.get("overbook_reason") or "").strip()
    if not isinstance(confirm, bool):
        raise _invalid({"confirm": "Vero o falso."})
    if len(reason) > 200:
        raise _invalid({"overbook_reason": "Al massimo 200 caratteri."})
    starts, ends = _slot_of(calendar, starts)
    check_time(starts, ends, policy=policy, public=False, now=now)
    check_kg(calendar, values["estimated_kg"])
    with transaction.atomic():
        slot = _materialize_and_lock(calendar, starts, ends)
        if _closed(_closures(calendar, starts, ends), starts, ends):
            raise BookingError(409, "slot_closed", "Lo slot è chiuso.")
        refresh_slot(slot, policy)
        # beyond the capacity only a booking confirmed now, with the office's reason
        if not _fits(slot, values["estimated_kg"], policy) and not (confirm and reason):
            raise _slot_full(slot, policy, overbookable=True)
        booking, token = _create_row(
            status=B.STATUS_PENDING, source=B.SOURCE_OFFICE, confirmation_mode=MODE_MANUAL, slot=slot, customer=customer,
            contact_name=name, contact_phone=phone, contact_email=email, phone_hmac=contact_hmac("phone", phone),
            email_hmac=contact_hmac("email", email), created_by=_actor(actor), **values,
        )
        audit("booking.created", {**_booking_ids(booking), "source": booking.source, "confirmation_mode": MODE_MANUAL,
                                  "customer_number": customer.customer_number if customer else None},
              actor=actor, target=booking)
        warnings = []
        if confirm:
            warnings = _confirm_locked(slot, booking, actor=actor, policy=policy, now=now, overbook_reason=reason)
        publish(booking, actor=actor)
    return booking, token, warnings + booking_warnings(booking)


def _slot_full(slot, policy, *, overbookable=False):
    extra = {"overbookable": True, "capacity_kg": kg_text(limit_kg(slot, policy)), "confirmed_kg": kg_text(slot.confirmed_kg)} \
        if overbookable else {}
    return BookingError(409, "slot_full", "Lo slot non ha più posto per questa quantità.", **extra)


def _confirm_locked(slot, booking, *, actor, policy, now, overbook_reason="", notify=True):
    """Confirm ``booking`` under the slot's lock (held by the caller): 409 ``slot_full`` unless it fits
    or the office gives ``overbook_reason`` (then the warning ``slot_overbooked``)."""
    from . import booking_notices

    warnings = []
    if not _fits(slot, booking.estimated_kg, policy, booking=booking):
        if not overbook_reason:
            # the slot's kilos only to the office (a signed-in actor), never on a public answer
            raise _slot_full(slot, policy, overbookable=_actor(actor) is not None)
        booking.overbooked_reason = overbook_reason
        already = booking.estimated_kg if is_held(booking) else 0
        warnings.append({"code": SLOT_OVERBOOKED, "capacity_kg": kg_text(limit_kg(slot, policy)),
                         "confirmed_kg": kg_text(slot.confirmed_kg - already + booking.estimated_kg)})
    booking.status = B.STATUS_CONFIRMED
    booking.confirmed_at = now
    booking.confirmed_by = _actor(actor)
    booking.save(update_fields=["status", "confirmed_at", "confirmed_by", "overbooked_reason", "updated_at"])
    refresh_slot(slot, policy)
    audit("booking.confirmed", {**_booking_ids(booking), "overbooked": bool(booking.overbooked_reason),
                                "confirmed_kg": kg_text(slot.confirmed_kg)}, actor=actor, target=booking)
    if notify:
        booking_notices.request(booking, booking_notices.EVENT_CONFIRMED, actor=actor)
    return warnings


def confirm(booking_id, *, actor, overbook_reason="", now=None):
    """The office confirms a pending booking (``booking.manage``): ``(booking, warnings)``; 409
    ``slot_full`` (with the slot's kilos: the office may go beyond with ``overbook_reason``),
    ``booking_invalid_status``, 400 ``slot_in_past``. A confirmed booking is given back as it is."""
    policy = _policy()
    now = now or timezone.now()
    reason = str(overbook_reason or "").strip()
    if len(reason) > 200:
        raise _invalid({"overbook_reason": "Al massimo 200 caratteri."})
    with transaction.atomic():
        slot, booking = lock_booking(booking_id)
        if booking.status == B.STATUS_CONFIRMED:
            return booking, []
        if booking.status != B.STATUS_PENDING:
            raise _invalid_status(booking, "Si conferma solo una prenotazione in attesa.")
        if slot.ends_at <= now:
            raise BookingError(400, "slot_in_past", "Lo slot è già terminato.")
        refresh_slot(slot, policy)
        # a held booking's contact was told it is confirmed with the answer to its request
        warnings = _confirm_locked(slot, booking, actor=actor, policy=policy, now=now, overbook_reason=reason,
                                   notify=not is_held(booking))
        publish(booking, actor=actor)
    return booking, warnings + booking_warnings(booking)


# --- verification of the contact (public) -----------------------------------------------------


def _latest_verification(booking, *, lock=False):
    rows = BookingVerification.objects.filter(booking=booking, superseded_at__isnull=True).order_by("-created_at", "-id")
    return (rows.select_for_update() if lock else rows).first()


def issue_verification_code(verification, now=None) -> str:
    """A fresh code for ``verification`` (locked by the caller): its hash and expiry stored, the code
    returned once (to the sending task only)."""
    now = now or timezone.now()
    code = new_verification_code()
    verification.code_hash = make_password(code)
    verification.issued_at = now
    verification.expires_at = now + VERIFICATION_TTL
    verification.attempts = 0
    verification.save(update_fields=["code_hash", "issued_at", "expires_at", "attempts"])
    return code


def verify(booking_id, code, *, actor, now=None):
    """The contact's code (``verify_contact``): the booking, confirmed when the slot still fits, or left
    to the office (``manual``) when the contact has too many no-shows or the slot filled up meanwhile
    (then 409 ``slot_full``). Refusals: 400 ``verification_failed`` ``{attempts_left}`` (a wrong code;
    ``expired: true`` for an old one), 429 ``verification_locked`` (5 wrong codes), 409
    ``booking_invalid_status``. The attempts are committed before a refusal is raised."""
    candidate = str(code if code is not None and not isinstance(code, bool) else "").strip()
    if not re.fullmatch(rf"\d{{{VERIFICATION_DIGITS}}}", candidate):
        raise BookingError(400, "verification_failed", "Il codice è di 6 cifre.")
    now = now or timezone.now()
    policy = _policy()
    outcome = None
    with transaction.atomic():
        slot, booking = lock_booking(booking_id)
        if booking.status == B.STATUS_CONFIRMED:
            return booking
        if booking.status != B.STATUS_PENDING or booking.confirmation_mode != MODE_VERIFY:
            raise _invalid_status(booking, "La prenotazione non attende un codice.")
        verification = _latest_verification(booking, lock=True)
        if verification is None or not verification.code_hash:
            raise BookingError(400, "verification_failed", "Nessun codice inviato: chiedine uno nuovo.", attempts_left=None)
        if verification.locked_at is not None or verification.attempts >= VERIFICATION_ATTEMPTS:
            raise BookingError(429, "verification_locked", "Troppi tentativi: chiedi un nuovo codice o contatta il frantoio.")
        if verification.expires_at is not None and verification.expires_at <= now:
            raise BookingError(400, "verification_failed", "Il codice è scaduto: chiedine uno nuovo.", expired=True,
                               attempts_left=VERIFICATION_ATTEMPTS - verification.attempts)
        if not check_password(candidate, verification.code_hash):
            verification.attempts += 1
            locked = verification.attempts >= VERIFICATION_ATTEMPTS
            if locked:
                verification.locked_at = now
            verification.save(update_fields=["attempts", "locked_at"])
            audit("booking.verification_failed", {"booking_id": booking.id, "code": booking.code, "status": booking.status,
                                                  "attempts": verification.attempts, "locked": locked},
                  actor=actor, target=booking)
            if locked:
                outcome = BookingError(429, "verification_locked", "Troppi tentativi: chiedi un nuovo codice o contatta il frantoio.")
                staff_alerts.publish("booking.requested", actor=actor, booking_id=booking.id, status=booking.status)
            else:
                outcome = BookingError(400, "verification_failed", "Codice non corretto.",
                                       attempts_left=VERIFICATION_ATTEMPTS - verification.attempts)
        else:
            verification.verified_at = now
            verification.save(update_fields=["verified_at"])
            refresh_slot(slot, policy)
            if no_show_count(booking) >= policy.booking_no_show_limit or not _fits(slot, booking.estimated_kg, policy):
                full = not _fits(slot, booking.estimated_kg, policy)
                booking.confirmation_mode = MODE_MANUAL
                booking.save(update_fields=["confirmation_mode", "updated_at"])
                audit("booking.verified", {**_booking_ids(booking), "confirmation_mode": MODE_MANUAL}, actor=actor, target=booking)
                staff_alerts.publish("booking.requested", actor=actor, booking_id=booking.id, status=booking.status)
                publish(booking, actor=actor)
                if full:
                    outcome = _slot_full(slot, policy)
            else:
                audit("booking.verified", {**_booking_ids(booking), "confirmation_mode": MODE_VERIFY}, actor=actor, target=booking)
                _confirm_locked(slot, booking, actor=actor, policy=policy, now=now)
                publish(booking, actor=actor)
    if outcome is not None:
        raise outcome
    return booking


def resend_code(booking_id, *, actor, now=None):
    """A new code for a booking waiting for its contact's code: the previous ones stop working; at most
    3 codes per booking (429 ``throttled``). Above the day's cap of the codes (``verification_cap``) no
    code leaves: the booking waits for the office (``manual``)."""
    from . import booking_notices

    now = now or timezone.now()
    contact = Booking.objects.filter(pk=booking_id).values("phone_hmac", "email_hmac").first() or {}
    with transaction.atomic():
        # the contact's and the system's locks of the codes before the slot (as request_public)
        lock_contacts(contact.get("phone_hmac"), contact.get("email_hmac"))
        lock_verifications()
        _slot, booking = lock_booking(booking_id)
        if booking.status != B.STATUS_PENDING or booking.confirmation_mode != MODE_VERIFY:
            raise _invalid_status(booking, "La prenotazione non attende un codice.")
        issued = BookingVerification.objects.filter(booking=booking).count()
        if issued >= VERIFICATION_CODES_PER_BOOKING:
            raise BookingError(429, "throttled", "Hai già chiesto troppi codici: contatta il frantoio.")
        scope = verification_cap(booking.phone_hmac, booking.email_hmac)
        if scope is not None:  # above the day's cap: the office confirms it
            BookingVerification.objects.filter(booking=booking, superseded_at__isnull=True).update(superseded_at=now)
            _to_office(booking, scope, actor=actor)
            publish(booking, actor=actor)
            return booking
        previous = _latest_verification(booking, lock=True)
        channel = previous.channel if previous is not None else None
        BookingVerification.objects.filter(booking=booking, superseded_at__isnull=True).update(superseded_at=now)
        channels = reachable_channels(booking.contact_phone, booking.contact_email)
        channel = channel if channel in channels else (channels[0] if channels else channel)
        if channel is None:
            raise _invalid_status(booking, "Nessun canale disponibile per inviare il codice.")
        BookingVerification.objects.create(booking=booking, channel=channel)
        audit("booking.code_resent", {"booking_id": booking.id, "code": booking.code, "status": booking.status,
                                      "channel": channel}, actor=actor, target=booking)
        booking_notices.request(booking, booking_notices.EVENT_VERIFICATION, actor=actor, channel=channel)
    return booking


# --- cancellation -----------------------------------------------------------------------------


def cancel_until(booking, policy=None):
    policy = policy or _policy()
    return booking.slot.starts_at - timedelta(hours=policy.booking_cancel_cutoff_hours)


def _cancel_locked(slot, booking, *, status, actor, reason, policy, now):
    from . import booking_notices

    # a held booking was answered as confirmed (public_status): its contact is told as well
    was_confirmed = booking.confirmed_at is not None or booking.status in HOLDING or is_held(booking)
    booking.status = status
    booking.cancelled_at = now
    booking.cancelled_by = _actor(actor)
    booking.cancel_reason = reason
    booking.save(update_fields=["status", "cancelled_at", "cancelled_by", "cancel_reason", "updated_at"])
    refresh_slot(slot, policy)
    audit("booking.cancelled", {**_booking_ids(booking), "by": "customer" if status == B.STATUS_CANCELLED_BY_CUSTOMER else "mill",
                                "has_reason": bool(reason)}, actor=actor, target=booking)
    if was_confirmed:  # never a message to a contact nobody confirmed
        booking_notices.request(booking, booking_notices.EVENT_CANCELLED, actor=actor)
    publish(booking, actor=actor)


def cancel_by_customer(booking_id, *, actor, now=None):
    """From the management link: until ``booking_cancel_cutoff_hours`` before the slot (409
    ``booking_cancel_cutoff`` ``{cancel_until}``); 409 ``booking_not_cancellable`` once checked in,
    converted or absent. An already cancelled booking is given back as it is."""
    policy = _policy()
    now = now or timezone.now()
    with transaction.atomic():
        slot, booking = lock_booking(booking_id)
        if booking.status in (B.STATUS_CANCELLED_BY_CUSTOMER, B.STATUS_CANCELLED_BY_MILL):
            return booking
        if booking.status not in ACTIVE:
            raise BookingError(409, "booking_not_cancellable", "La prenotazione non si può più annullare.", status=booking.status)
        limit = cancel_until(booking, policy)
        if now > limit:
            raise BookingError(409, "booking_cancel_cutoff", "Troppo tardi per annullare dal link: contatta il frantoio.",
                               cancel_until=iso(limit), cancel_cutoff_hours=policy.booking_cancel_cutoff_hours)
        _cancel_locked(slot, booking, status=B.STATUS_CANCELLED_BY_CUSTOMER, actor=actor, reason="", policy=policy, now=now)
    return booking


def cancel_by_mill(booking_id, reason, *, actor, now=None):
    """The office cancels (``booking.manage``), always with a reason (400 ``invalid_booking``): a
    pending, confirmed or checked-in booking without a partita; 409 ``booking_not_cancellable`` for a
    converted one."""
    policy = _policy()
    now = now or timezone.now()
    reason = str(reason or "").strip()
    if not reason or len(reason) > 200:
        raise _invalid({"reason": "Serve un motivo (al massimo 200 caratteri)."})
    with transaction.atomic():
        slot, booking = lock_booking(booking_id)
        if booking.status == B.STATUS_CANCELLED_BY_MILL:
            return booking
        if booking.status == B.STATUS_CONVERTED:
            raise BookingError(409, "booking_not_cancellable", "La prenotazione è già diventata una partita.", status=booking.status)
        if booking.status not in (*ACTIVE, B.STATUS_CHECKED_IN):
            raise _invalid_status(booking, "La prenotazione è già chiusa.")
        _cancel_locked(slot, booking, status=B.STATUS_CANCELLED_BY_MILL, actor=actor, reason=reason, policy=policy, now=now)
    return booking


def reissue_link(booking_id, *, actor):
    """A new management token (the old link stops working), given back once: for an office booking, or
    a customer who lost the link."""
    with transaction.atomic():
        _slot, booking = lock_booking(booking_id)
        if booking.anonymized_at is not None:
            raise _invalid_status(booking, "Prenotazione anonimizzata.")
        token = new_token()
        booking.token_hash = token_hash(token)
        booking.save(update_fields=["token_hash", "updated_at"])
        audit("booking.link_reissued", {"booking_id": booking.id, "code": booking.code, "status": booking.status},
              actor=actor, target=booking)
    return booking, token


# --- check-in and the queue -------------------------------------------------------------------


def _today_start():
    return _aware(timezone.localdate(), time(0, 0))


def _slot_order_position(ticket, booking):
    """The queue position of a booked partita with ``slot_order``: right before the first waiting partita
    that arrived after this booking's slot began, or that holds a later slot (ties in ``position`` keep
    the older partita first: ``ordering = [position, id]``). None: its own place, at the end."""
    slot_start = booking.slot.starts_at
    waiting = (QueueTicket.objects.filter(status__in=WAITING).exclude(pk=ticket.pk)
               .select_related("booking__slot").order_by("position", "id"))
    for other in waiting:
        later = (other.booking.slot.starts_at > slot_start) if other.booking_id else other.created_at > slot_start
        if later:
            return max(0, other.position - 1)
    return None


def _convert(booking, ticket, *, actor, policy=None, now=None):
    """Link the partita to the checked-in booking (both locked by the caller)."""
    policy = policy or _policy()
    now = now or timezone.now()
    fields = ["booking", "updated_at"]
    ticket.booking = booking
    if policy.booking_queue_priority == AdminPolicy.BOOKING_PRIORITY_SLOT and ticket.status in WAITING:
        position = _slot_order_position(ticket, booking)
        if position is not None and position < ticket.position:
            ticket.position = position
            fields.append("position")
    ticket.save(update_fields=fields)
    booking.status = B.STATUS_CONVERTED
    booking.converted_at = now
    if booking.customer_id is not None:  # §3.2 point 9: the customer holds the contact from now on
        booking.contact_name = booking.contact_phone = booking.contact_email = ""
        booking.phone_hmac = booking.email_hmac = ""
    booking.save(update_fields=["status", "converted_at", "contact_name", "contact_phone", "contact_email", "phone_hmac",
                                "email_hmac", "updated_at"])
    audit("booking.converted", {**_booking_ids(booking), "ticket_id": ticket.id, "queue_number": ticket.queue_number,
                                "queue_priority": policy.booking_queue_priority, "position": ticket.position},
          actor=actor, target=booking)
    publish(booking, actor=actor)
    return ticket


def on_partita_created(ticket, *, actor):
    """Seam of services.queue (enqueue): the first partita of a customer the day of a check-in takes the
    customer's checked-in booking (the earliest slot). The booking is taken with ``skip_locked``: one
    locked by a check-in in progress is left to it (which links the partita itself)."""
    if ticket.customer_id is None or ticket.booking_id is not None or ticket.account != QueueTicket.ACCOUNT_THIRD_PARTY:
        return None
    booking = (
        Booking.objects.select_for_update(of=("self",), skip_locked=True).select_related("slot")
        .filter(customer_id=ticket.customer_id, status=B.STATUS_CHECKED_IN, checked_in_at__gte=_today_start(),
                queue_ticket__isnull=True)
        .order_by("slot__starts_at", "id").first()
    )
    if booking is None:
        return None
    _convert(booking, ticket, actor=actor)
    return booking


def on_partita_removed(ticket, *, actor):
    """Seam of services.queue (removal, before the delete): the partita's booking goes back to
    ``checked_in`` (its partita is gone); returns its id for the removal's payload (and its undo)."""
    if ticket.booking_id is None:
        return None
    booking = Booking.objects.select_for_update(of=("self",)).select_related("slot").filter(pk=ticket.booking_id).first()
    if booking is None or booking.status != B.STATUS_CONVERTED:
        return None
    booking.status = B.STATUS_CHECKED_IN
    booking.converted_at = None
    booking.save(update_fields=["status", "converted_at", "updated_at"])
    audit("booking.reverted", {**_booking_ids(booking), "ticket_id": ticket.id}, actor=actor, target=booking)
    publish(booking, actor=actor)
    return booking.id


def on_partita_restored(ticket, booking_id, *, actor):
    """Seam of services.queue (the undo of a removal): the booking is linked again while it is still
    checked in without a partita. Taken with ``skip_locked``, as ``on_partita_created``: the undo holds
    the capacity and the weighings, a check-in in progress holds the booking and waits for those
    weighings (it links the restored partita itself once the undo commits: ``already_enqueued``)."""
    if not booking_id or ticket.customer_id is None:
        return None
    booking = (Booking.objects.select_for_update(of=("self",), skip_locked=True).select_related("slot")
               .filter(pk=booking_id, customer_id=ticket.customer_id, status=B.STATUS_CHECKED_IN, queue_ticket__isnull=True).first())
    if booking is None:
        return None
    _convert(booking, ticket, actor=actor)
    return booking


def _open_partita(customer):
    """The customer's open partita of today without a booking, locked (the latest), or None."""
    return (
        QueueTicket.objects.select_for_update(of=("self",))
        .filter(customer=customer, account=QueueTicket.ACCOUNT_THIRD_PARTY, status__in=WAITING, booking__isnull=True,
                created_at__gte=_today_start())
        .order_by("-created_at", "-id").first()
    )


def _attach_partita(booking, *, actor):
    """The partita of a checked-in booking: the customer's open one of today without a booking, or one
    enqueued now with the customer's free validated deliveries; ``(ticket, warning)``. An enqueue that
    commits between the two reads (its partita not seen yet, its deliveries not free any more) took the
    deliveries into a partita that its hook could not give this booking (not checked in yet when it
    looked): that partita is read again (wave H fix round, the race of a check-in against an enqueue)."""
    from . import queue

    customer = booking.customer
    open_ticket = _open_partita(customer)
    if open_ticket is not None:
        return _convert(booking, open_ticket, actor=actor), None
    if not queue.free_weighings(customer):
        late = _open_partita(customer)  # a new statement: it sees the partita the deliveries are in now
        return (_convert(booking, late, actor=actor), None) if late is not None else (None, None)
    try:
        ticket, _event = queue.enqueue_request(customer, actor=actor)
    except queue.QueueError as exc:
        if exc.code == "already_enqueued":
            held = QueueTicket.objects.select_for_update(of=("self",)).filter(
                pk=exc.extra.get("queue_ticket_id"), booking__isnull=True, status__in=WAITING).first()
            if held is not None:
                return _convert(booking, held, actor=actor), None
        return None, {"code": exc.code}
    booking.refresh_from_db()
    return (ticket, None) if booking.status == B.STATUS_CONVERTED else (None, None)


def _attachable(customer_id) -> bool:
    """Whether a check-in of the customer's booking would link a partita now: the customer's open one of
    today without a booking, or free validated deliveries to enqueue (read without locks)."""
    if customer_id is None:
        return False
    if QueueTicket.objects.filter(customer_id=customer_id, account=QueueTicket.ACCOUNT_THIRD_PARTY, status__in=WAITING,
                                  booking__isnull=True, created_at__gte=_today_start()).exists():
        return True
    # services.queue.free_weighings: validated, in no partita, of the third-party account
    return Weighing.objects.filter(customer_id=customer_id, is_validated=True, queue_ticket__isnull=True,
                                   account=Weighing.ACCOUNT_THIRD_PARTY).exists()


def _unchanged_check_in(booking_id, *, customer_id, new_customer, consent):
    """The booking, when a check-in would change nothing: already checked in, the same customer (or none
    given), no new customer, no consent, no partita to link (``_attachable``). Read without a lock, so
    that a check-in pressed again takes none: neither the booking's (which the queue's hooks take with
    ``skip_locked``) nor the weighings'. None otherwise (the check-in runs under its locks)."""
    if new_customer is not None or consent:
        return None
    row = Booking.objects.filter(pk=booking_id).values("status", "customer_id").first()
    if row is None or row["status"] != B.STATUS_CHECKED_IN or customer_id not in (None, row["customer_id"]):
        return None
    if _attachable(row["customer_id"]):
        return None
    return Booking.objects.select_related("slot__line", "slot__calendar", "customer").get(pk=booking_id)


def check_in(booking_id, *, actor, customer_id=None, new_customer=None, consent=None, now=None, context=None):
    """The arrival of a booking (``booking.checkin``: the office and the tablet): ``(booking, ticket,
    warnings)``. The customer is an existing one (``customer_id``), a new one (``new_customer``, the
    fields of the customers' API: the office only, permissions.fields_require) or none yet
    (``booking_unmatched_customer``). ``consent`` ``{consent_sms, consent_email}``: recorded on the
    customer through services.notices.set_consent. A confirmed booking (or an absent one arriving late)
    is checked in; 409 ``booking_invalid_status`` otherwise; a converted one is given back as it is."""
    from . import customers as customers_service
    from . import notices

    policy = _policy()
    now = now or timezone.now()
    if customer_id is not None and (not isinstance(customer_id, int) or isinstance(customer_id, bool)):
        raise _invalid({"customer_id": "Cliente non valido."})
    if new_customer is not None and not isinstance(new_customer, dict):
        raise _invalid({"new_customer": "Servono i dati del cliente."})
    if customer_id is not None and new_customer is not None:
        raise _invalid({"customer_id": "Indica un cliente esistente oppure uno nuovo, non entrambi."})
    if consent is not None and (not isinstance(consent, dict) or any(
            not isinstance(consent.get(key, False), bool) for key in ("consent_sms", "consent_email"))):
        raise _invalid({"consent": "Consensi non validi."})
    unchanged = _unchanged_check_in(booking_id, customer_id=customer_id, new_customer=new_customer, consent=consent)
    if unchanged is not None:
        return unchanged, None, booking_warnings(unchanged)
    with transaction.atomic():
        slot, booking = lock_booking(booking_id)
        if booking.status == B.STATUS_CONVERTED:
            return booking, getattr(booking, "queue_ticket", None), booking_warnings(booking)
        if booking.status not in (B.STATUS_CONFIRMED, B.STATUS_NO_SHOW, B.STATUS_CHECKED_IN) and not is_held(booking):
            raise _invalid_status(booking, "Si registra l'arrivo solo di una prenotazione confermata.")
        customer = booking.customer
        if customer_id is not None:
            customer = Customer.objects.filter(pk=customer_id).first()
            if customer is None:
                raise _invalid({"customer_id": "Cliente non trovato."})
        elif new_customer is not None:
            customer = customers_service.create(new_customer, actor=actor, context=context)
        previous = booking.status
        booking.customer = customer
        if previous != B.STATUS_CHECKED_IN:
            booking.status = B.STATUS_CHECKED_IN
            booking.checked_in_at = now
            booking.checked_in_by = _actor(actor)
        booking.save(update_fields=["customer", "status", "checked_in_at", "checked_in_by", "updated_at"])
        refresh_slot(slot, policy)
        audit("booking.checked_in", {**_booking_ids(booking), "previous_status": previous,
                                     "customer_number": customer.customer_number if customer else None},
              actor=actor, target=booking)
        if customer is not None and consent:
            notices.set_consent(customer.id, consent_email=bool(consent.get("consent_email", customer.consent_email)),
                                consent_sms=bool(consent.get("consent_sms", customer.consent_sms)),
                                preferred_language=customer.preferred_language or booking.language, actor=actor)
        ticket, warning = (None, None)
        if customer is not None:
            ticket, warning = _attach_partita(booking, actor=actor)
            booking.refresh_from_db()
        publish(booking, actor=actor)
    warnings = booking_warnings(booking)
    if warning:
        warnings.append(warning)
    return booking, ticket, warnings


def history_counts(bookings) -> dict:
    """``{booking_id: no-shows of its contact in the campaign}`` of the active ``bookings``, in one query
    (the office's list)."""
    active = [item for item in bookings if item.status in (*ACTIVE, B.STATUS_CHECKED_IN) and (item.phone_hmac or item.email_hmac)]
    if not active:
        return {}
    phones = {item.phone_hmac for item in active if item.phone_hmac}
    emails = {item.email_hmac for item in active if item.email_hmac}
    _label, start, end = Campaign.bounds_for(timezone.localdate())
    absent = list(Booking.objects.filter(Q(phone_hmac__in=phones) | Q(email_hmac__in=emails), status=B.STATUS_NO_SHOW,
                                         slot__starts_at__date__gte=start, slot__starts_at__date__lte=end)
                  .values_list("id", "phone_hmac", "email_hmac"))
    return {item.id: sum(1 for _id, phone, email in absent
                         if (item.phone_hmac and phone == item.phone_hmac) or (item.email_hmac and email == item.email_hmac))
            for item in active}


def booking_warnings(booking, *, history=None) -> list:
    """The warnings of a booking for the office (§3.4): beyond the capacity, the contact's no-shows, the
    fascicolo for an oil to sell, a check-in without a customer. ``history``: the no-shows when already
    counted (``history_counts``)."""
    warnings = []
    if booking.overbooked_reason:
        warnings.append({"code": SLOT_OVERBOOKED})
    if history is not None:
        count = history
    else:
        count = no_show_count(booking) if booking.status in (*ACTIVE, B.STATUS_CHECKED_IN) else 0
    if count:
        warnings.append({"code": NO_SHOW_HISTORY, "count": count})
    if booking.oil_destination == B.DESTINATION_SALE:
        warnings.append({"code": FASCICOLO_MAY_BE_REQUIRED})
    if booking.status in (B.STATUS_CHECKED_IN, B.STATUS_CONVERTED) and booking.customer_id is None:
        warnings.append({"code": UNMATCHED_CUSTOMER})
    return warnings


ACTIONS = {
    B.STATUS_PENDING: ("confirm", "cancel"),
    B.STATUS_CONFIRMED: ("check_in", "cancel"),
    B.STATUS_NO_SHOW: ("check_in",),
    B.STATUS_CHECKED_IN: ("check_in", "cancel"),
}


def allowed_actions(booking) -> list:
    """The buttons of a booking for the office (the tablet: ``check_in`` only, by its permissions)."""
    return list(ACTIONS.get(booking.status, ()))


# --- statistics -------------------------------------------------------------------------------


def stats(day_from, day_to):
    """Counts and kg per state of the bookings whose slot is between two dates (anonymised ones too, B-08)."""
    start, end = parse_range(day_from, day_to, default_days=30, max_days=400)
    rows = (Booking.objects.filter(slot__starts_at__date__gte=start, slot__starts_at__date__lte=end)
            .values("status").annotate(count=Count("id"), total=Sum("estimated_kg")))
    by_status = {row["status"]: {"count": row["count"], "kg": kg_text(row["total"] or 0)} for row in rows}
    total = sum((Decimal(item["kg"]) for item in by_status.values()), Decimal("0"))
    return {"from": start.isoformat(), "to": end.isoformat(), "by_status": by_status, "total_kg": kg_text(total),
            "count": sum(item["count"] for item in by_status.values())}


# --- tasks ------------------------------------------------------------------------------------


@shared_task
def mark_no_shows(now=None):
    """The confirmed bookings whose slot ended more than two hours ago become ``no_show`` (one at a time,
    slot then booking under their locks). Returns how many."""
    now = now or timezone.now()
    policy = _policy()
    marked = 0
    for booking_id in list(Booking.objects.filter(Q(status=B.STATUS_CONFIRMED) | HELD, slot__ends_at__lt=now - NO_SHOW_GRACE)
                           .order_by("id").values_list("id", flat=True)):
        with transaction.atomic():
            slot, booking = lock_booking(booking_id)
            if not _answered_confirmed(booking) or slot.ends_at >= now - NO_SHOW_GRACE:
                continue
            booking.status = B.STATUS_NO_SHOW
            booking.no_show_at = now
            booking.save(update_fields=["status", "no_show_at", "updated_at"])
            refresh_slot(slot, policy)
            audit("booking.no_show", _booking_ids(booking), actor=None, target=booking)
            publish(booking)
            marked += 1
    return marked


@shared_task
def send_reminders(now=None):
    """The day before: a ``booking_reminder`` to every confirmed booking of tomorrow without one yet."""
    from . import booking_notices

    now = now or timezone.now()
    tomorrow = timezone.localtime(now).date() + timedelta(days=1)
    reminded = booking_notices.notified_ids(booking_notices.EVENT_REMINDER)
    sent = 0
    for booking_id in list(Booking.objects.filter(Q(status=B.STATUS_CONFIRMED) | HELD, slot__starts_at__date=tomorrow)
                           .exclude(pk__in=reminded).order_by("id").values_list("id", flat=True)):
        with transaction.atomic():
            booking = Booking.objects.select_for_update(of=("self",)).select_related("slot__line").filter(pk=booking_id).first()
            if booking is None or not _answered_confirmed(booking) or booking_notices.already_notified(booking, booking_notices.EVENT_REMINDER):
                continue
            booking_notices.request(booking, booking_notices.EVENT_REMINDER, actor=None)
            sent += 1
    return sent


ANONYMIZED_FIELDS = {"contact_name": "", "contact_phone": "", "contact_email": "", "phone_hmac": "", "email_hmac": "",
                     "token_hash": None}


@shared_task
def purge_retention(now=None):
    """§3.2 point 9: the bookings never converted, ``booking_retention_days`` after their slot, lose name,
    contact, HMACs, token and codes (state and kg stay); the converted ones with a customer lose the
    contact. One audit ``booking.anonymized`` with the ids and the count (system actor)."""
    now = now or timezone.now()
    policy = _policy()
    cutoff = now - timedelta(days=policy.booking_retention_days)
    stale = Booking.objects.filter(anonymized_at__isnull=True).filter(
        Q(slot__ends_at__lt=cutoff) & ~Q(status=B.STATUS_CONVERTED)
        | Q(status=B.STATUS_CONVERTED, customer__isnull=False) & (~Q(contact_name="") | ~Q(contact_phone="") | ~Q(contact_email=""))
    )
    ids = []
    with transaction.atomic():
        for booking in stale.select_for_update(of=("self",), skip_locked=True).order_by("id"):
            if booking.status == B.STATUS_CONVERTED:
                booking.contact_name = booking.contact_phone = booking.contact_email = ""
                booking.phone_hmac = booking.email_hmac = ""
                booking.save(update_fields=["contact_name", "contact_phone", "contact_email", "phone_hmac", "email_hmac", "updated_at"])
            else:
                for field, value in ANONYMIZED_FIELDS.items():
                    setattr(booking, field, value)
                booking.anonymized_at = now
                booking.save(update_fields=[*ANONYMIZED_FIELDS, "anonymized_at", "updated_at"])
                BookingVerification.objects.filter(booking=booking).delete()
            ids.append(booking.id)
        if ids:
            audit("booking.anonymized", {"booking_ids": ids, "count": len(ids), "retention_days": policy.booking_retention_days},
                  actor=None)
    return len(ids)
