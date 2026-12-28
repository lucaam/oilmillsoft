"""Customer notices: "olio pronto" from templates, with consent (F8,
docs/specs/fase-2-funzioni-competitor.md); later the payment reminders reuse it.

- **Templates**: ``NotificationTemplate`` per event, channel and language. Only the
  placeholders of ``PLACEHOLDERS`` are accepted, without attribute or index access and without
  format specs or conversions (``validate_text``): ``str.format`` on a validated text cannot
  reach anything but the values given to it. The values arrive already formatted in the
  customer's language ("37,79" in Italian, "37.79" in English).
- **Checks before sending**, per channel and in this order: an active template in the
  customer's language (fallback: Italian), the consent, the contact, the channel enabled in
  Administration. A failed check makes the notice ``skipped`` with ``no_template``,
  ``no_consent``, ``no_contact`` or ``channel_disabled``.
- **Sending**: a ``queued`` notice is sent by the Celery task ``send_notification_task``,
  enqueued in ``transaction.on_commit`` behind a try/except: a broker that cannot be reached
  makes it ``failed`` with ``broker_unavailable``, never an error for the caller.
- **The task** works only on ``queued`` notices, under their row lock (a second run, or a
  concurrent one, sends nothing). 10 s timeout and 3 attempts with backoff on network errors;
  the outcome is ``sent`` or ``failed`` with a stable code (``smtp_error``, ``sms_http_<code>``,
  ``sms_network_error``), never the provider's error text (it may echo the recipient).
- **Privacy**: neither the text nor the recipient is stored, logged, audited or published;
  the websocket event ``customer_notification.updated`` carries the id, the ticket id and the
  status, without push.

**Payment reminders** (wave E, WP-NOT, docs/specs/amministrazione-sian-pacchetti.md §7.3 and
payments §2.6), the event ``payment_reminder``: always requested by hand by the office, never
automatic. Same templates, task and outcomes as above, with these differences:

- a reminder is a ``CustomerNotification`` of the credit's partita, requested per credit
  (``request_reminders``). Before the channels, the credit must be ``open`` with a residual
  (``no_open_credit``), its customer must have had no reminder ``sent`` or ``queued`` in the
  last ``AdminPolicy.reminder_min_interval_days`` (``reminder_too_soon``) and no payment
  recorded in the last 24 hours (``recent_payment``, exactness: payments are recorded late).
  The checks run under the row locks of the customer's open credits (ids ascending), so two
  requests at once never remind twice. Credits are handled from the most overdue one: a second
  credit of the same customer in the same request is ``reminder_too_soon``, the first message
  already carries the customer's open total;
- the consent is checked only with ``AdminPolicy.reminder_requires_consent`` (off: the
  reminders rest on the contract, to be confirmed with the privacy consultant);
- the values are the credit's (``reminder_values``): ``{amount_due}`` (the partita's residual),
  ``{due_date}``, ``{open_total}`` and ``{partita_count}`` (the customer's open credits), in
  the customer's language; the subject is neutral (never "sollecito");
- privacy: the customer's own contact only (no CC, no BCC), the audit
  ``credit.reminder_requested {credit_id, channel, status}`` without contact or text, the
  outcome published on the ``staff`` group only (``credit.reminder_updated``): the tablet, the
  forklift and the viewer never learn that a partita is owed.

Review of wave E, D1 (amministrazione-revisione-ondata-e.md; the legal basis stays a question
for the privacy consultant):
- a customer who objected (``Customer.reminders_opt_out``, ``set_reminders_opt_out``, audited)
  gets no reminder: refused ``reminders_opt_out`` at the request, skipped with that code when it
  was objected to in the meantime;
- ``{payment_methods}`` lists the ways to pay, without cash when the customer's open total is at
  or above ``CASH_LIMIT`` (D.Lgs. 231/2007 art. 49; a missing threshold leaves cash out too); a
  text that names cash anyway (an edited template) is skipped with ``cash_not_allowed``, and
  the preview warns about it. The amounts are gross: the seeded texts say "IVA inclusa" (C2).

Wave H (H0-1): an own partita (conto proprio) has no customer to notify: ``availability``,
``values_for`` and ``request_notifications`` answer 409 ``own_partita_not_supported``
(``partita.require_third_party``) and ``bulk_candidates`` leaves it out.
"""

import logging
import re
import smtplib
import string
import time
from dataclasses import dataclass
from datetime import date, timedelta
from decimal import ROUND_HALF_UP, Decimal

import requests
from celery import shared_task
from django.conf import settings
from django.core.mail import EmailMessage, get_connection
from django.db import transaction
from django.db.models import F, Q
from django.utils import timezone

from .. import realtime
from ..errors import DomainError
from ..models import (
    AdminPolicy,
    AppConfiguration,
    Customer,
    CustomerNotification,
    NotificationTemplate,
    PartitaCredit,
    Payment,
    QueueTicket,
)
from . import oil
from .audit import record as audit
from .common import CENT
from .partita import require_third_party

logger = logging.getLogger(__name__)

EVENT_OIL_READY = NotificationTemplate.EVENT_OIL_READY
EVENT_PAYMENT_REMINDER = "payment_reminder"
# wave H (WH-B): the service messages of a booking, sent by services.booking_notices to the booking's
# contact (CustomerNotification.booking); their templates are edited here like the others
BOOKING_EVENTS = ("booking_verification", "booking_confirmed", "booking_reminder", "booking_cancelled")
BOOKING_PLACEHOLDERS = ("mill_name", "booking_code", "slot_date", "slot_time", "line_name", "estimated_kg")
EVENTS = frozenset({EVENT_OIL_READY, EVENT_PAYMENT_REMINDER, *BOOKING_EVENTS})
EMAIL = NotificationTemplate.CHANNEL_EMAIL
SMS = NotificationTemplate.CHANNEL_SMS
CHANNELS = (EMAIL, SMS)
LANGUAGES = tuple(code for code, _label in Customer.LANGUAGE_CHOICES)
FALLBACK_LANGUAGE = "it"
COMMON_PLACEHOLDERS = ("mill_name", "customer_number", "first_name", "queue_number", "campaign")
# the placeholders each event fills in
PLACEHOLDERS_BY_EVENT = {
    EVENT_OIL_READY: COMMON_PLACEHOLDERS + ("oil_kg", "oil_liters", "yield_percent", "completed_at", "portal_url"),
    EVENT_PAYMENT_REMINDER: COMMON_PLACEHOLDERS + ("amount_due", "due_date", "open_total", "partita_count", "payment_methods"),
    "booking_verification": BOOKING_PLACEHOLDERS + ("verification_code", "verification_minutes"),
    "booking_confirmed": BOOKING_PLACEHOLDERS,
    "booking_reminder": BOOKING_PLACEHOLDERS,
    "booking_cancelled": BOOKING_PLACEHOLDERS,
}
# What a template text may contain, whatever its event (the templates API validates a text
# without its event): a placeholder another event fills is rendered empty.
PLACEHOLDERS = tuple(dict.fromkeys(name for names in PLACEHOLDERS_BY_EVENT.values() for name in names))
SMS_WARNING_LENGTH = 480
# partite whose customer may be told the oil is ready (as before F8)
READY_STATUSES = frozenset({QueueTicket.STATUS_COMPLETED, QueueTicket.STATUS_COLLECTED})

# refusals of a payment reminder, before the channels
NO_OPEN_CREDIT = "no_open_credit"
REMINDER_TOO_SOON = "reminder_too_soon"
RECENT_PAYMENT = "recent_payment"
RECENT_PAYMENT_WINDOW = timedelta(hours=24)
REMINDERS_OPT_OUT = "reminders_opt_out"
ADVANCES_COVER_THE_DEBT = "advances_cover_the_debt"
CASH_NOT_ALLOWED = "cash_not_allowed"
# the ways to pay a reminder proposes (``{payment_methods}``), with and without cash (D1)
PAYMENT_METHODS_TEXT = {
    "it": ("in contanti, con carta (POS) o con bonifico", "con carta (POS) o con bonifico"),
    "en": ("in cash, by card or by bank transfer", "by card or by bank transfer"),
}
# a text that names cash (an edited template): never sent when cash is not allowed
CASH_WORDS = re.compile(r"contant|\bcash\b", re.IGNORECASE)
# skip reasons, in the order of the checks
NO_TEMPLATE = "no_template"
NO_CONSENT = "no_consent"
NO_CONTACT = "no_contact"
CHANNEL_DISABLED = "channel_disabled"
# failures
BROKER_UNAVAILABLE = "broker_unavailable"
SMTP_ERROR = "smtp_error"
SMS_NETWORK_ERROR = "sms_network_error"
TEMPLATE_INVALID = "template_invalid"
TASK_ERROR = "task_error"
TICKET_NOT_READY = "ticket_not_ready"
EXPIRED = "expired"
# a notice still queued after this was lost (worker down, broker restarted): it becomes failed
# with ``expired`` and is never sent late
QUEUED_EXPIRY = timedelta(minutes=15)

SEND_TIMEOUT_SECONDS = 10
SEND_ATTEMPTS = 3
BACKOFF_SECONDS = 1  # 1 s, then 2 s between the attempts

EN_MONTHS = ("Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec")

# Sample values of a preview without a partita (no real customer).
SAMPLE_VALUES = {
    "customer_number": "C0000",
    "first_name": "Mario",
    "queue_number": 12,
    "campaign": "2026/27",
    "oil_kg": Decimal("37.79"),
    "oil_liters": Decimal("41.25"),
    "yield_percent": Decimal("13.74"),
    "amount_due": Decimal("228.52"),
    "open_total": Decimal("283.52"),
    "partita_count": 2,
    "cash_allowed": True,
    # wave H (WH-B): a booking's
    "booking_code": "PR-7K3Q",
    "slot_time": "09:00",
    "line_name": "Linea 1",
    "estimated_kg": Decimal("300"),
    "verification_code": "123456",
    "verification_minutes": 10,
}


class TemplateTextError(ValueError):
    """A template text with placeholders that are not allowed: ``errors`` lists them as
    ``{code, placeholder}`` (``unknown_placeholder``, ``attribute_access``, ``format_spec``,
    ``positional_placeholder``, ``malformed``)."""

    def __init__(self, errors):
        super().__init__("; ".join(f"{error['code']}: {error.get('placeholder', '')}" for error in errors))
        self.errors = errors


@dataclass(frozen=True)
class Check:
    """Outcome of the checks of one channel: ``template`` when every check passed, otherwise
    the ``reason`` (a skip code)."""

    template: NotificationTemplate | None
    reason: str = ""

    @property
    def ok(self) -> bool:
        return not self.reason


# --- template texts ---------------------------------------------------------------------------


def text_errors(text: str, event=None) -> list:
    """The placeholders of ``text`` that are not allowed (an empty list when it is valid): those
    of any event, or only those ``event`` fills in."""
    allowed = PLACEHOLDERS_BY_EVENT.get(event, PLACEHOLDERS) if event else PLACEHOLDERS
    errors = []
    try:
        parsed = list(string.Formatter().parse(text or ""))
    except ValueError:  # an unmatched "{" or "}"
        return [{"code": "malformed", "placeholder": ""}]
    for _literal, field, spec, conversion in parsed:
        if field is None:
            continue
        if field == "" or field.isdigit():
            errors.append({"code": "positional_placeholder", "placeholder": field})
        elif any(char in field for char in ".[]"):
            errors.append({"code": "attribute_access", "placeholder": field})
        elif field not in allowed:
            errors.append({"code": "unknown_placeholder", "placeholder": field})
        elif spec or conversion:
            errors.append({"code": "format_spec", "placeholder": field})
    return errors


def validate_text(text: str) -> None:
    errors = text_errors(text)
    if errors:
        raise TemplateTextError(errors)


def render_text(text: str, values: dict) -> str:
    """``text`` with the placeholders replaced by ``values`` (validated first)."""
    validate_text(text)
    return (text or "").format(**{name: values.get(name, "") for name in PLACEHOLDERS})


def warnings_for(channel: str, body: str, config=None) -> list:
    """Non-blocking remarks on a template: an SMS longer than 480 characters, a channel that
    is not configured in Administration."""
    warnings = []
    if channel == SMS and len(body or "") > SMS_WARNING_LENGTH:
        warnings.append({"code": "sms_too_long", "length": len(body)})
    if not channel_enabled(channel, config):
        warnings.append({"code": CHANNEL_DISABLED})
    if "{portal_url}" in (body or "") and not getattr(settings, "PUBLIC_BASE_URL", ""):
        # the worker has no request: without it the link falls back on the first trusted origin
        warnings.append({"code": "public_base_url_missing"})
    return warnings


# --- values -----------------------------------------------------------------------------------


def format_decimal(value, language: str, places=CENT) -> str:
    """``Decimal`` as text in the customer's language: "1.234,56" (it), "1,234.56" (en)."""
    if value is None:
        return ""
    text = f"{Decimal(value).quantize(places, rounding=ROUND_HALF_UP):,}"
    if language == "en":
        return text
    return text.replace(",", "\x00").replace(".", ",").replace("\x00", ".")


def format_date(value, language: str) -> str:
    if value is None:
        return ""
    if language == "en":
        return f"{value.day} {EN_MONTHS[value.month - 1]} {value.year}"
    return f"{value:%d/%m/%Y}"


def format_datetime(value, language: str) -> str:
    if value is None:
        return ""
    local = timezone.localtime(value)
    if language == "en":
        return f"{local.day} {EN_MONTHS[local.month - 1]} {local.year}, {local:%H:%M}"
    return f"{local:%d/%m/%Y %H:%M}"


def public_base_url() -> str:
    """Base of the links in a message (no request in the worker): PUBLIC_BASE_URL, otherwise
    the first trusted origin."""
    base = getattr(settings, "PUBLIC_BASE_URL", "") or next(iter(getattr(settings, "CSRF_TRUSTED_ORIGINS", []) or []), "")
    return base.rstrip("/")


def portal_url(ticket, *, base_url=None, create=True) -> str:
    """The public page of the partita's last customer copy (the link whose PIN the customer holds),
    else of its first delivery; "" without one."""
    from ..models import PublicLink
    from .partita import first_weighing

    weighings = list(ticket.weighings.all())
    printed = (PublicLink.objects.filter(weighing__in=weighings, pin_issued_at__isnull=False)
               .select_related("weighing__queue_ticket").order_by("-pin_issued_at", "-id"))
    link = next((item for item in printed if item.is_valid()), None)
    if link is None:
        weighing = first_weighing(ticket)
        if weighing is None:
            return ""
        link = PublicLink.for_weighing(weighing) if create else PublicLink.objects.filter(weighing=weighing).first()
    if link is None or not link.is_valid():
        return ""
    base = public_base_url() if base_url is None else base_url.rstrip("/")
    return f"{base}/public/weighing?t={link.token}"


def raw_values(ticket) -> dict:
    """The values of the partita, before formatting (Decimals, datetimes)."""
    batch = getattr(ticket, "batch", None)
    customer = ticket.customer
    oil_kg = batch.oil_kg if batch is not None else None
    return {
        "customer_number": customer.customer_number,
        "first_name": customer.first_name or "",
        "queue_number": ticket.queue_number,
        "campaign": ticket.campaign.label if ticket.campaign_id else "",
        "oil_kg": oil_kg,
        "oil_liters": batch.oil_liters if batch is not None else None,
        "yield_percent": oil.yield_percent(oil_kg, ticket.olives_kg),
        "completed_at": batch.completed_at if batch is not None else None,
    }


def format_values(raw: dict, language: str, *, mill_name: str, portal: str) -> dict:
    return {
        "mill_name": mill_name,
        "customer_number": raw.get("customer_number") or "",
        "first_name": raw.get("first_name") or "",
        "queue_number": raw.get("queue_number") if raw.get("queue_number") is not None else "",
        "campaign": raw.get("campaign") or "",
        "oil_kg": format_decimal(raw.get("oil_kg"), language),
        "oil_liters": format_decimal(raw.get("oil_liters"), language),
        "yield_percent": format_decimal(raw.get("yield_percent"), language),
        "completed_at": format_datetime(raw.get("completed_at"), language),
        "portal_url": portal,
        "amount_due": format_decimal(raw.get("amount_due"), language),
        "due_date": format_date(raw.get("due_date"), language),
        "open_total": format_decimal(raw.get("open_total"), language),
        "partita_count": raw.get("partita_count") if raw.get("partita_count") is not None else "",
        "payment_methods": payment_methods_text(raw["cash_allowed"], language) if "cash_allowed" in raw else "",
        # wave H (WH-B): the sample of a booking's message (services.booking_notices.values renders the real ones)
        "booking_code": raw.get("booking_code") or "",
        "slot_date": format_date(raw.get("slot_date"), language),
        "slot_time": raw.get("slot_time") or "",
        "line_name": raw.get("line_name") or "",
        "estimated_kg": format_decimal(raw.get("estimated_kg"), language, places=Decimal("1")),
        "verification_code": raw.get("verification_code") or "",
        "verification_minutes": raw.get("verification_minutes") if raw.get("verification_minutes") is not None else "",
    }


def payment_methods_text(cash_allowed: bool, language: str) -> str:
    """The ways to pay in ``language``, without cash unless ``cash_allowed`` (D1)."""
    with_cash, without_cash = PAYMENT_METHODS_TEXT.get(language, PAYMENT_METHODS_TEXT[FALLBACK_LANGUAGE])
    return with_cash if cash_allowed else without_cash


def cash_allowed(open_total, *, day=None) -> bool:
    """Whether a reminder of ``open_total`` may propose cash: below ``CASH_LIMIT`` in force (the
    ban is for amounts "pari o superiori"); a missing threshold allows no cash (prudent)."""
    from . import thresholds

    try:
        limit = thresholds.value(thresholds.CASH_LIMIT, on=day)
    except thresholds.ThresholdMissing:
        return False
    return Decimal(open_total or 0) < limit


def proposes_cash(*texts) -> bool:
    return any(CASH_WORDS.search(text or "") for text in texts)


def values_for(ticket, language: str, *, config=None, base_url=None, create_link=True) -> dict:
    require_third_party(ticket)  # H0-1: an own partita has no customer to write to
    config = config or AppConfiguration.get_current()
    return format_values(
        raw_values(ticket),
        language,
        mill_name=config.mill_name,
        portal=portal_url(ticket, base_url=base_url, create=create_link),
    )


def sample_values(language: str, *, config=None, base_url=None) -> dict:
    config = config or AppConfiguration.get_current()
    raw = {**SAMPLE_VALUES, "completed_at": timezone.now(), "due_date": timezone.localdate(),
           "slot_date": timezone.localdate() + timedelta(days=1)}
    base = public_base_url() if base_url is None else base_url.rstrip("/")
    return format_values(raw, language, mill_name=config.mill_name, portal=f"{base}/public/weighing?t=esempio")


def render(template: NotificationTemplate, values: dict) -> tuple:
    """``(subject, body)`` of ``template`` with ``values``."""
    return render_text(template.subject, values), render_text(template.body, values)


# --- checks -----------------------------------------------------------------------------------


def channel_enabled(channel: str, config=None) -> bool:
    """Enabled in Administration, with what the channel needs to send."""
    config = config or AppConfiguration.get_current()
    if channel == EMAIL:
        return bool(config.notification_email_enabled and config.notification_smtp_host)
    if channel == SMS:
        return bool(config.notification_sms_enabled and config.notification_sms_webhook_url)
    return False


def find_template(event: str, channel: str, language: str):
    """The active template in ``language``, otherwise the Italian one, otherwise None."""
    templates = {
        item.language: item
        for item in NotificationTemplate.objects.filter(event=event, channel=channel, is_active=True, language__in={language, FALLBACK_LANGUAGE})
    }
    return templates.get(language) or templates.get(FALLBACK_LANGUAGE)


def has_consent(customer, channel: str) -> bool:
    return bool(customer.consent_email if channel == EMAIL else customer.consent_sms)


def contact_of(customer, channel: str) -> str:
    return (customer.email if channel == EMAIL else customer.mobile or "").strip()


def check(ticket, channel: str, *, event=EVENT_OIL_READY, config=None) -> Check:
    """The checks before sending, in the spec's order: template, consent, contact, channel."""
    customer = ticket.customer
    template = find_template(event, channel, customer.preferred_language or FALLBACK_LANGUAGE)
    if template is None:
        return Check(None, NO_TEMPLATE)
    if not has_consent(customer, channel):
        return Check(template, NO_CONSENT)
    if not contact_of(customer, channel):
        return Check(template, NO_CONTACT)
    if not channel_enabled(channel, config):
        return Check(template, CHANNEL_DISABLED)
    return Check(template)


def availability(ticket, *, event=EVENT_OIL_READY) -> dict:
    """``{channel: {ok, reason}}`` for the buttons of a partita (also "not ready"); 409
    ``own_partita_not_supported`` for an own partita (H0-1)."""
    require_third_party(ticket)
    config = AppConfiguration.get_current()
    result = {}
    for channel in CHANNELS:
        if ticket.status not in READY_STATUSES:
            result[channel] = {"ok": False, "reason": TICKET_NOT_READY}
            continue
        outcome = check(ticket, channel, event=event, config=config)
        result[channel] = {"ok": outcome.ok, "reason": outcome.reason}
    return result


# --- requests ---------------------------------------------------------------------------------


def _publish(notification) -> None:
    if notification.booking_id is not None:  # wave H (WH-B): a booking's notice, on the staff group only
        from . import booking_notices

        booking_notices.publish(notification)
        return
    if notification.event == EVENT_PAYMENT_REMINDER:
        _publish_reminder(notification)
        return
    realtime.publish_after_commit("operations", {
        "event": "customer_notification.updated",
        "id": notification.id,
        "ticket_id": notification.ticket_id,
        "status": notification.status,
    })


def _mark_broker_unavailable(notification_id) -> None:
    try:
        with transaction.atomic():
            notification = CustomerNotification.objects.select_for_update().filter(
                pk=notification_id, status=CustomerNotification.STATUS_QUEUED
            ).first()
            if notification is None:
                return
            notification.status = CustomerNotification.STATUS_FAILED
            notification.error_code = BROKER_UNAVAILABLE
            notification.save(update_fields=["status", "error_code"])
            _publish(notification)
    except Exception:
        logger.exception("Notice %s: could not record the broker failure", notification_id)


def _enqueue_after_commit(notification_id) -> None:
    def _send():
        try:
            # retry=False: a broker down answers at once (config.settings, CELERY_BROKER_*)
            send_notification_task.apply_async((notification_id,), retry=False)
        except Exception:
            logger.warning("Notice %s: broker unavailable, not queued", notification_id)
            _mark_broker_unavailable(notification_id)

    transaction.on_commit(_send)


def _locked_ticket(ticket_id):
    return (
        QueueTicket.objects.select_for_update(of=("self",))
        .select_related("customer", "batch", "campaign")
        .filter(pk=ticket_id)
        .first()
    )


def _notified_q(now=None):
    """A ``sent`` notice, or a ``queued`` one not expired yet."""
    cutoff = (now or timezone.now()) - QUEUED_EXPIRY
    return Q(status=CustomerNotification.STATUS_SENT) | Q(status=CustomerNotification.STATUS_QUEUED, created_at__gte=cutoff)


def request_notifications(ticket_id, channels, *, actor, event=EVENT_OIL_READY, skip_if_notified=False) -> dict:
    """One notice per channel for the partita ``ticket_id`` (READY_STATUSES, checked by the
    caller and again here under the ticket lock): ``{channel: CustomerNotification}``, each
    ``queued`` (task enqueued after the commit) or ``skipped`` with its reason. Audited as
    ``customer.notification_requested`` with the ticket, the channels and the states.
    ``skip_if_notified`` (the bulk send): None when, under the lock, the partita already has a
    sent or queued notice, so two bulk presses at once never send twice."""
    if event != EVENT_OIL_READY:  # the reminders have their own path (request_reminders)
        raise ValueError(f"unknown event {event!r}")
    with transaction.atomic():
        ticket = _locked_ticket(ticket_id)
        require_third_party(ticket)  # H0-1: 409 own_partita_not_supported
        if ticket is None or ticket.status not in READY_STATUSES:
            return None
        if skip_if_notified and CustomerNotification.objects.filter(ticket=ticket, event=event).filter(_notified_q()).exists():
            return None
        config = AppConfiguration.get_current()
        created = {}
        for channel in channels:
            outcome = check(ticket, channel, event=event, config=config)
            template = outcome.template
            notification = CustomerNotification.objects.create(
                ticket=ticket,
                template=template,
                event=event,
                channel=channel,
                language=template.language if template is not None else (ticket.customer.preferred_language or FALLBACK_LANGUAGE),
                status=CustomerNotification.STATUS_QUEUED if outcome.ok else CustomerNotification.STATUS_SKIPPED,
                error_code=outcome.reason,
                requested_by=actor if getattr(actor, "is_authenticated", False) else None,
            )
            created[channel] = notification
            _publish(notification)
            if outcome.ok:
                _enqueue_after_commit(notification.id)
        audit(
            "customer.notification_requested",
            {
                "ticket_id": ticket.id,
                "queue_number": ticket.queue_number,
                "event": event,
                "channels": list(created),
                "statuses": {channel: item.status for channel, item in created.items()},
                "error_codes": {channel: item.error_code for channel, item in created.items() if item.error_code},
                "notification_ids": [item.id for item in created.values()],
            },
            actor=actor,
            target=ticket,
        )
        return created


def bulk_candidates(event=EVENT_OIL_READY):
    """Completed partite without a ``sent`` notice, or a ``queued`` one not expired, for
    ``event``; the third-party ones only (H0-1: an own partita has no customer to notify)."""
    notified = CustomerNotification.objects.filter(event=event).filter(_notified_q()).values("ticket_id")
    return (QueueTicket.objects.filter(status=QueueTicket.STATUS_COMPLETED, account=QueueTicket.ACCOUNT_THIRD_PARTY)
            .exclude(pk__in=notified).order_by("pk"))


def is_expired(notification, now=None) -> bool:
    """Queued for longer than QUEUED_EXPIRY: lost on the way."""
    return notification.status == CustomerNotification.STATUS_QUEUED and notification.created_at < (now or timezone.now()) - QUEUED_EXPIRY


def expire_stale(event=EVENT_OIL_READY) -> int:
    """The queued notices older than QUEUED_EXPIRY become ``failed``/``expired`` (published)."""
    cutoff = timezone.now() - QUEUED_EXPIRY
    with transaction.atomic():
        stale = list(
            CustomerNotification.objects.select_for_update(skip_locked=True)
            .filter(event=event, status=CustomerNotification.STATUS_QUEUED, created_at__lt=cutoff)
        )
        for notification in stale:
            notification.status = CustomerNotification.STATUS_FAILED
            notification.error_code = EXPIRED
            notification.save(update_fields=["status", "error_code"])
            _publish(notification)
    return len(stale)


def notify_ready(channels, *, actor, event=EVENT_OIL_READY) -> dict:
    """"Notify every ready partita": ``{tickets, queued, skipped, by_reason}`` (counts of
    notices, one per partita and channel)."""
    summary = {"tickets": 0, "queued": 0, "skipped": 0, "by_reason": {}}
    expire_stale(event)
    for ticket_id in list(bulk_candidates(event).values_list("pk", flat=True)):
        created = request_notifications(ticket_id, channels, actor=actor, event=event, skip_if_notified=True)
        if not created:  # changed state, or notified by someone else, meanwhile
            continue
        summary["tickets"] += 1
        for notification in created.values():
            if notification.status == CustomerNotification.STATUS_QUEUED:
                summary["queued"] += 1
            else:
                summary["skipped"] += 1
                summary["by_reason"][notification.error_code] = summary["by_reason"].get(notification.error_code, 0) + 1
    return summary


# --- payment reminders (WP-NOT) --------------------------------------------------------------


class ReminderError(DomainError):
    """A preview that cannot be made: ``status`` (404, 409), stable ``code``."""


def open_residuals(customer_id) -> list:
    """``[(credit_id, residual)]`` of the customer's open credits with something still due,
    the most overdue first (every campaign: a debt does not end with its campaign)."""
    rows = (
        PartitaCredit.objects.open()
        .filter(customer_id=customer_id)
        .with_residual()
        .filter(residual__gt=0)
        .order_by(F("due_date").asc(nulls_last=True), "id")
        .values_list("id", "residual")
    )
    return [(credit_id, Decimal(residual).quantize(CENT, rounding=ROUND_HALF_UP)) for credit_id, residual in rows]


def open_total(customer_id, residuals: dict) -> Decimal:
    """What the customer still has to pay: its open residuals less the advances not allocated yet,
    as the pickup warns (``credits.pickup_warnings``)."""
    from .credits import customer_advances

    return max(sum(residuals.values(), Decimal("0.00")) - customer_advances(customer_id), Decimal("0.00"))


def reminder_values(credit, language: str, *, config=None, residuals=None) -> dict:
    """The values of a reminder of ``credit``, formatted in ``language``: the partita's residual
    and due date, the customer's open total and number of open partite."""
    config = config or AppConfiguration.get_current()
    rows = residuals if residuals is not None else dict(open_residuals(credit.customer_id))
    customer = credit.customer
    total = open_total(credit.customer_id, rows)
    raw = {
        "customer_number": customer.customer_number,
        "first_name": customer.first_name or "",
        "queue_number": credit.ticket.queue_number,
        "campaign": credit.campaign.label if credit.campaign_id else "",
        "amount_due": rows.get(credit.id, Decimal("0.00")),
        "due_date": credit.due_date,
        "open_total": total,
        "partita_count": len(rows),
        "cash_allowed": cash_allowed(total),
    }
    return format_values(raw, language, mill_name=config.mill_name, portal="")


def reminder_check(customer, channel: str, *, config=None, policy=None) -> Check:
    """The channel checks of a reminder: template, consent (only when the policy requires it),
    contact, channel enabled."""
    template = find_template(EVENT_PAYMENT_REMINDER, channel, customer.preferred_language or FALLBACK_LANGUAGE)
    if template is None:
        return Check(None, NO_TEMPLATE)
    policy = policy or AdminPolicy.get_current()
    if policy.reminder_requires_consent and not has_consent(customer, channel):
        return Check(template, NO_CONSENT)
    if not contact_of(customer, channel):
        return Check(template, NO_CONTACT)
    if not channel_enabled(channel, config):
        return Check(template, CHANNEL_DISABLED)
    return Check(template)


def last_reminder(customer_id, *, days, now=None):
    """The customer's latest reminder ``sent`` (or ``queued`` and not lost) in the last ``days``."""
    if not days:
        return None
    now = now or timezone.now()
    return (
        CustomerNotification.objects.filter(
            event=EVENT_PAYMENT_REMINDER, ticket__customer_id=customer_id, created_at__gte=now - timedelta(days=days)
        )
        .filter(_notified_q(now))
        .order_by("-created_at", "-id")
        .first()
    )


def last_payment(customer_id):
    """The customer's latest payment recorded and not voided, or None."""
    return (
        Payment.objects.filter(customer_id=customer_id, voided_at__isnull=True)
        .order_by("-recorded_at", "-id")
        .only("id", "received_on", "recorded_at", "amount", "method")
        .first()
    )


def has_recent_payment(customer_id, now=None) -> bool:
    now = now or timezone.now()
    return Payment.objects.filter(
        customer_id=customer_id, voided_at__isnull=True, recorded_at__gte=now - RECENT_PAYMENT_WINDOW
    ).exists()


def reminder_refusal(credit, residuals: dict, *, policy, now=None) -> tuple:
    """``(code, extra)`` that refuses a reminder of ``credit`` before its channels, ``("", {})``
    when it may go: no open credit, too soon after the last one, a payment just recorded."""
    now = now or timezone.now()
    if credit.status != PartitaCredit.STATUS_OPEN or residuals.get(credit.id, Decimal("0.00")) <= 0:
        return NO_OPEN_CREDIT, {}
    if credit.customer.reminders_opt_out:  # D1: the customer objected to the reminders
        return REMINDERS_OPT_OUT, {}
    if open_total(credit.customer_id, residuals) <= 0:  # its advances pay everything: allocate them instead
        return ADVANCES_COVER_THE_DEBT, {}
    previous = last_reminder(credit.customer_id, days=policy.reminder_min_interval_days, now=now)
    if previous is not None:
        return REMINDER_TOO_SOON, {"last_reminder_at": previous.created_at}
    if has_recent_payment(credit.customer_id, now):
        return RECENT_PAYMENT, {}
    return "", {}


def _publish_reminder(notification) -> None:
    """The outcome of a reminder, on the office's group only (never the operations one, which
    the tablet, the forklift and the viewer receive)."""
    from .staff_alerts import publish  # here: the packages imported by staff_alerts import this module

    credit_id = PartitaCredit.objects.filter(ticket_id=notification.ticket_id).values_list("id", flat=True).first()
    publish(
        "credit.reminder_updated",
        id=notification.id,
        credit_id=credit_id,
        ticket_id=notification.ticket_id,
        status=notification.status,
    )


def _refused(credit_id, code, ticket_id=None, **extra) -> dict:
    return {"credit_id": credit_id, "ticket_id": ticket_id, "ok": False, "code": code, "channels": {}, **extra}


def _remind_one(credit_id, customer_id, channels, *, actor, policy, config) -> dict:
    now = timezone.now()
    with transaction.atomic():
        # the customer's open credits (and this one) under their row locks, ids ascending: two
        # reminders of the same customer at once wait for each other
        locked = list(
            PartitaCredit.objects.select_for_update(of=("self",))
            .select_related("customer", "ticket", "campaign")
            .filter(Q(pk=credit_id) | Q(customer_id=customer_id, status=PartitaCredit.STATUS_OPEN))
            .order_by("id")
        )
        credit = next((item for item in locked if item.id == credit_id), None)
        if credit is None:
            return _refused(credit_id, NO_OPEN_CREDIT)
        residuals = dict(open_residuals(credit.customer_id))
        code, extra = reminder_refusal(credit, residuals, policy=policy, now=now)
        if code:
            return _refused(credit.id, code, credit.ticket_id, **extra)
        customer = credit.customer
        results = {}
        for channel in channels:
            outcome = reminder_check(customer, channel, config=config, policy=policy)
            if outcome.ok and _cash_violation(outcome.template, credit, residuals, config=config):
                outcome = Check(outcome.template, CASH_NOT_ALLOWED)
            template = outcome.template
            notification = CustomerNotification.objects.create(
                ticket=credit.ticket,
                template=template,
                event=EVENT_PAYMENT_REMINDER,
                channel=channel,
                language=template.language if template is not None else (customer.preferred_language or FALLBACK_LANGUAGE),
                status=CustomerNotification.STATUS_QUEUED if outcome.ok else CustomerNotification.STATUS_SKIPPED,
                error_code=outcome.reason,
                requested_by=actor if getattr(actor, "is_authenticated", False) else None,
            )
            _publish(notification)
            audit(
                "credit.reminder_requested",
                {
                    "credit_id": credit.id,
                    "ticket_id": credit.ticket_id,
                    "customer_number": customer.customer_number,
                    "notification_id": notification.id,
                    "channel": channel,
                    "status": notification.status,
                    "error_code": notification.error_code,
                },
                actor=actor,
                target=credit,
            )
            if outcome.ok:
                _enqueue_after_commit(notification.id)
            results[channel] = {
                "ok": outcome.ok,
                "status": notification.status,
                "notification_id": notification.id,
                "code": notification.error_code,
            }
        return {
            "credit_id": credit.id,
            "ticket_id": credit.ticket_id,
            "ok": any(item["ok"] for item in results.values()),
            "code": "",
            "channels": results,
        }


def _cash_violation(template, credit, residuals, *, config=None) -> bool:
    """The template's text names cash while the customer's open total does not allow it (D1)."""
    if template is None or cash_allowed(open_total(credit.customer_id, residuals)):
        return False
    try:
        subject, body = render(template, reminder_values(credit, template.language, config=config, residuals=residuals))
    except TemplateTextError:
        return False  # refused later as template_invalid
    return proposes_cash(subject, body)


def request_reminders(credit_ids, channels, *, actor) -> list:
    """A reminder of each credit, by hand (never automatic): ``[{credit_id, ticket_id, ok, code,
    channels: {channel: {ok, status, notification_id, code}}}]`` in the request's order. A
    refused credit (``no_open_credit``, ``reminder_too_soon``, ``recent_payment``) does not stop
    the others: each credit has its own atomic block (a savepoint when the request is
    idempotent, and then the locks last until the request ends). The customers are taken in
    ascending id, so two requests lock their credits in the same order (no deadlock); within a
    customer the most overdue credit comes first, and gets the message."""
    policy = AdminPolicy.get_current()
    config = AppConfiguration.get_current()
    expire_stale(EVENT_PAYMENT_REMINDER)
    known = {credit.id: credit for credit in PartitaCredit.objects.filter(pk__in=credit_ids).only("id", "customer_id", "due_date")}
    order = sorted(
        known.values(),
        key=lambda credit: (credit.customer_id, credit.due_date is None, credit.due_date or date.max, credit.id),
    )
    results = {
        credit.id: _remind_one(credit.id, credit.customer_id, channels, actor=actor, policy=policy, config=config)
        for credit in order
    }
    return [results.get(credit_id) or _refused(credit_id, NO_OPEN_CREDIT) for credit_id in credit_ids]


def preview_reminder(credit_id, channel) -> dict:
    """What a reminder of ``credit_id`` on ``channel`` would say now, with the customer's last
    payment (exactness) and the ``warnings`` that would stop or skip it. Raises ReminderError:
    404 ``not_found``, 409 ``no_open_credit``, ``no_template``, ``template_invalid``."""
    credit = PartitaCredit.objects.select_related("customer", "ticket", "campaign").filter(pk=credit_id).first()
    if credit is None:
        raise ReminderError(404, "not_found", "Credito non trovato.")
    residuals = dict(open_residuals(credit.customer_id))
    if credit.status != PartitaCredit.STATUS_OPEN or residuals.get(credit.id, Decimal("0.00")) <= 0:
        raise ReminderError(409, NO_OPEN_CREDIT, "Il credito non ha importi da saldare.")
    customer = credit.customer
    template = find_template(EVENT_PAYMENT_REMINDER, channel, customer.preferred_language or FALLBACK_LANGUAGE)
    if template is None:
        raise ReminderError(409, NO_TEMPLATE, "Nessun template attivo per questo canale.")
    config = AppConfiguration.get_current()
    policy = AdminPolicy.get_current()
    try:
        subject, body = render(template, reminder_values(credit, template.language, config=config, residuals=residuals))
    except TemplateTextError as exc:
        raise ReminderError(409, TEMPLATE_INVALID, "Il template contiene segnaposto non validi.") from exc
    warnings = []
    code, extra = reminder_refusal(credit, residuals, policy=policy)
    if code:
        warnings.append({"code": code, **extra})
    outcome = reminder_check(customer, channel, config=config, policy=policy)
    if not outcome.ok:
        warnings.append({"code": outcome.reason})
    total = open_total(credit.customer_id, residuals)
    if not cash_allowed(total) and proposes_cash(subject, body):
        warnings.append({"code": CASH_NOT_ALLOWED})
    if channel == SMS and len(body) > SMS_WARNING_LENGTH:
        warnings.append({"code": "sms_too_long", "length": len(body)})
    payment = last_payment(credit.customer_id)
    return {
        "credit_id": credit.id,
        "ticket_id": credit.ticket_id,
        "channel": channel,
        "language": template.language,
        "subject": subject if channel == EMAIL else "",
        "body": body,
        "last_payment_at": payment.recorded_at if payment is not None else None,
        "last_payment": None if payment is None else {
            "id": payment.id,
            "received_on": payment.received_on,
            "amount": f"{payment.amount.quantize(CENT, rounding=ROUND_HALF_UP)}",
            "method": payment.method,
        },
        "cash_allowed": cash_allowed(total),
        "vat_included": True,  # the amounts are gross (review C2)
        "warnings": warnings,
    }


def reminder_history(credit):
    """The reminders of ``credit`` (its partita's ``payment_reminder`` notices), newest first."""
    return (
        CustomerNotification.objects.filter(event=EVENT_PAYMENT_REMINDER, ticket_id=credit.ticket_id)
        .select_related("requested_by")
        .order_by("-created_at", "-id")
    )


# --- consent ----------------------------------------------------------------------------------


def set_consent(customer_id, *, consent_email: bool, consent_sms: bool, preferred_language: str, actor):
    """The customer's notice consent and language, under the row lock, audited as
    ``customer.consent_changed`` with the before/after of the booleans and the language."""
    with transaction.atomic():
        customer = Customer.objects.select_for_update().filter(pk=customer_id).first()
        if customer is None:
            return None
        fields = ("consent_email", "consent_sms", "preferred_language")
        before = {field: getattr(customer, field) for field in fields}
        after = {"consent_email": consent_email, "consent_sms": consent_sms, "preferred_language": preferred_language}
        if before == after:
            return customer
        for field, value in after.items():
            setattr(customer, field, value)
        customer.consent_updated_at = timezone.now()
        customer.save(update_fields=[*fields, "consent_updated_at"])
        audit(
            "customer.consent_changed",
            {"customer_id": customer.id, "customer_number": customer.customer_number, "version": customer.version},
            actor=actor,
            target=customer,
            before=before,
            after=after,
        )
        return customer


def set_reminders_opt_out(customer_id, *, opt_out: bool, actor):
    """The customer's objection to the payment reminders (D1), under the row lock, audited as
    ``customer.reminders_opt_out_changed`` (before/after of the flag only). None for an unknown
    customer."""
    with transaction.atomic():
        customer = Customer.objects.select_for_update().filter(pk=customer_id).first()
        if customer is None:
            return None
        if customer.reminders_opt_out == opt_out:
            return customer
        before = {"reminders_opt_out": customer.reminders_opt_out}
        customer.reminders_opt_out = opt_out
        customer.reminders_opt_out_at = timezone.now()
        customer.save(update_fields=["reminders_opt_out", "reminders_opt_out_at"])
        audit(
            "customer.reminders_opt_out_changed",
            {"customer_id": customer.id, "customer_number": customer.customer_number, "reminders_opt_out": opt_out},
            actor=actor,
            target=customer,
            before=before,
            after={"reminders_opt_out": opt_out},
        )
        return customer


# --- delivery ---------------------------------------------------------------------------------


class NetworkFailure(Exception):
    """A network error worth another attempt."""


# SMTP refusals that another attempt will not change
PERMANENT_SMTP_ERRORS = (
    smtplib.SMTPAuthenticationError,
    smtplib.SMTPRecipientsRefused,
    smtplib.SMTPSenderRefused,
    smtplib.SMTPDataError,
    smtplib.SMTPNotSupportedError,
)


def _send_email(config, recipient, subject, body):
    connection = get_connection(
        host=config.notification_smtp_host,
        port=config.notification_smtp_port,
        username=config.notification_smtp_username or None,
        password=config.notification_smtp_password or None,
        use_tls=config.notification_smtp_use_tls,
        timeout=SEND_TIMEOUT_SECONDS,
    )
    try:
        sent = EmailMessage(subject, body, config.notification_from_email or None, [recipient], connection=connection).send()
    except PERMANENT_SMTP_ERRORS:
        return SMTP_ERROR
    except OSError as exc:  # refused, unreachable, timed out, disconnected (SMTPException is an OSError)
        raise NetworkFailure(SMTP_ERROR) from exc
    except Exception:
        return SMTP_ERROR
    return "" if sent == 1 else SMTP_ERROR


def _send_sms(config, recipient, body):
    headers = {"Authorization": f"Bearer {config.notification_sms_auth_token}"} if config.notification_sms_auth_token else {}
    try:
        response = requests.post(
            config.notification_sms_webhook_url,
            json={"to": recipient, "message": body, "sender": config.notification_sms_sender},
            headers=headers,
            timeout=SEND_TIMEOUT_SECONDS,
        )
    except (requests.ConnectionError, requests.Timeout) as exc:
        raise NetworkFailure(SMS_NETWORK_ERROR) from exc
    except Exception:
        return SMS_NETWORK_ERROR
    return "" if response.ok else f"sms_http_{response.status_code}"[:40]


def deliver(channel, config, recipient, subject, body) -> str:
    """Send with up to SEND_ATTEMPTS attempts on network errors: "" when sent, otherwise the
    error code."""
    if not settings.OUTBOUND_MESSAGES_ENABLED:
        return CHANNEL_DISABLED  # a restored copy or a test stack: nothing leaves (config.settings)
    for attempt in range(SEND_ATTEMPTS):
        try:
            if channel == EMAIL:
                return _send_email(config, recipient, subject, body)
            return _send_sms(config, recipient, body)
        except NetworkFailure as failure:
            code = str(failure)
            if attempt + 1 < SEND_ATTEMPTS:
                time.sleep(BACKOFF_SECONDS * 2**attempt)
    return code


def _mark_failed(notification_id, code) -> None:
    """``failed`` with ``code`` in a transaction of its own (the task's was rolled back)."""
    try:
        with transaction.atomic():
            notification = CustomerNotification.objects.select_for_update().filter(
                pk=notification_id, status=CustomerNotification.STATUS_QUEUED
            ).first()
            if notification is None:
                return
            notification.status = CustomerNotification.STATUS_FAILED
            notification.error_code = code
            notification.save(update_fields=["status", "error_code"])
            _publish(notification)
    except Exception:
        logger.exception("Notice %s: could not record the failure", notification_id)


@shared_task
def send_notification_task(notification_id: int) -> str | None:
    """Send one ``queued`` CustomerNotification; any other status is left alone (a second run
    sends nothing). The row stays locked while sending: a concurrent run waits, then finds
    the outcome. An unexpected error makes it ``failed``/``task_error``, never queued forever.
    Returns the final status."""
    try:
        return _send(notification_id)
    except Exception:
        # no detail: the error may carry the recipient
        logger.error("Notice %s: unexpected error while sending", notification_id)
        _mark_failed(notification_id, TASK_ERROR)
        return CustomerNotification.STATUS_FAILED


def _send(notification_id):
    if CustomerNotification.objects.filter(pk=notification_id, booking__isnull=False).exists():
        # wave H (WH-B): a booking's notice has its own sender (its contact, its values)
        from . import booking_notices

        return booking_notices.send(notification_id)
    with transaction.atomic():
        notification = (
            CustomerNotification.objects.select_for_update(of=("self",))
            .select_related("ticket__customer", "ticket__batch", "ticket__campaign", "template")
            .filter(pk=notification_id)
            .first()
        )
        if notification is None:
            return None
        if notification.status != CustomerNotification.STATUS_QUEUED:
            return notification.status
        ticket = notification.ticket
        config = AppConfiguration.get_current()
        # the partita, the credit, consent, contact or settings may have changed since the request
        reminder = notification.event == EVENT_PAYMENT_REMINDER
        if reminder:
            credit, residuals, refusal = _reminder_state(ticket)
            outcome = reminder_check(ticket.customer, notification.channel, config=config)
        else:
            refusal = "" if ticket.status in READY_STATUSES else TICKET_NOT_READY
            outcome = check(ticket, notification.channel, event=notification.event, config=config)
        if is_expired(notification):
            notification.status = CustomerNotification.STATUS_FAILED
            notification.error_code = EXPIRED
        elif refusal:
            notification.status = CustomerNotification.STATUS_SKIPPED
            notification.error_code = refusal
        elif not outcome.ok:
            notification.status = CustomerNotification.STATUS_SKIPPED
            notification.error_code = outcome.reason
        else:
            template = notification.template if notification.template is not None and notification.template.is_active else outcome.template
            language = template.language
            try:
                values = (
                    reminder_values(credit, language, config=config, residuals=residuals)
                    if reminder
                    else values_for(ticket, language, config=config)
                )
                subject, body = render(template, values)
            except TemplateTextError:
                code = TEMPLATE_INVALID
            else:
                if reminder and not cash_allowed(sum(residuals.values(), Decimal("0.00"))) and proposes_cash(subject, body):
                    code = CASH_NOT_ALLOWED  # D1: never a reminder that proposes cash above the limit
                else:
                    code = deliver(notification.channel, config, contact_of(ticket.customer, notification.channel), subject, body)
            notification.template = template
            notification.language = language
            notification.error_code = code
            if code == CASH_NOT_ALLOWED:
                notification.status = CustomerNotification.STATUS_SKIPPED
            elif code:
                notification.status = CustomerNotification.STATUS_FAILED
            else:
                notification.status = CustomerNotification.STATUS_SENT
                notification.sent_at = timezone.now()
        notification.save(update_fields=["status", "error_code", "template", "language", "sent_at"])
        # id and code only: the provider's error text may contain the recipient
        logger.info("Notice %s (%s): %s %s", notification.id, notification.channel, notification.status, notification.error_code)
        _publish(notification)
        return notification.status


def _reminder_state(ticket) -> tuple:
    """``(credit, residuals, refusal)`` of a reminder about to leave: the credit must still be
    open with a residual, and no payment recorded in the last 24 hours."""
    credit = PartitaCredit.objects.select_related("customer", "ticket", "campaign").filter(ticket_id=ticket.id).first()
    if credit is None:
        return None, {}, NO_OPEN_CREDIT
    residuals = dict(open_residuals(credit.customer_id))
    if credit.status != PartitaCredit.STATUS_OPEN or residuals.get(credit.id, Decimal("0.00")) <= 0:
        return credit, residuals, NO_OPEN_CREDIT
    if credit.customer.reminders_opt_out:  # objected to after the request (D1)
        return credit, residuals, REMINDERS_OPT_OUT
    if has_recent_payment(credit.customer_id):
        return credit, residuals, RECENT_PAYMENT
    return credit, residuals, ""
