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
"""

import logging
import smtplib
import string
import time
from dataclasses import dataclass
from datetime import timedelta
from decimal import ROUND_HALF_UP, Decimal

import requests
from celery import shared_task
from django.conf import settings
from django.core.mail import EmailMessage, get_connection
from django.db import transaction
from django.db.models import Q
from django.utils import timezone

from .. import realtime
from ..models import AppConfiguration, Customer, CustomerNotification, NotificationTemplate, QueueTicket
from . import oil
from .audit import record as audit

logger = logging.getLogger(__name__)

EVENT_OIL_READY = NotificationTemplate.EVENT_OIL_READY
EVENTS = frozenset({EVENT_OIL_READY})
EMAIL = NotificationTemplate.CHANNEL_EMAIL
SMS = NotificationTemplate.CHANNEL_SMS
CHANNELS = (EMAIL, SMS)
LANGUAGES = tuple(code for code, _label in Customer.LANGUAGE_CHOICES)
FALLBACK_LANGUAGE = "it"
PLACEHOLDERS = (
    "mill_name",
    "customer_number",
    "first_name",
    "queue_number",
    "campaign",
    "oil_kg",
    "oil_liters",
    "yield_percent",
    "completed_at",
    "portal_url",
)
SMS_WARNING_LENGTH = 480
# partite whose customer may be told the oil is ready (as before F8)
READY_STATUSES = frozenset({QueueTicket.STATUS_COMPLETED, QueueTicket.STATUS_COLLECTED})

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

CENT = Decimal("0.01")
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


def text_errors(text: str) -> list:
    """The placeholders of ``text`` that are not allowed (an empty list when it is valid)."""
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
        elif field not in PLACEHOLDERS:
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
    """The public page of the partita's first delivery (its QR link), "" without one."""
    from ..models import PublicLink
    from .partita import first_weighing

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
    }


def values_for(ticket, language: str, *, config=None, base_url=None, create_link=True) -> dict:
    config = config or AppConfiguration.get_current()
    return format_values(
        raw_values(ticket),
        language,
        mill_name=config.mill_name,
        portal=portal_url(ticket, base_url=base_url, create=create_link),
    )


def sample_values(language: str, *, config=None, base_url=None) -> dict:
    config = config or AppConfiguration.get_current()
    raw = {**SAMPLE_VALUES, "completed_at": timezone.now()}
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
    """``{channel: {ok, reason}}`` for the buttons of a partita (also "not ready")."""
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
            send_notification_task.delay(notification_id)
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
    if event not in EVENTS:
        raise ValueError(f"unknown event {event!r}")
    with transaction.atomic():
        ticket = _locked_ticket(ticket_id)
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
    ``event``."""
    notified = CustomerNotification.objects.filter(event=event).filter(_notified_q()).values("ticket_id")
    return QueueTicket.objects.filter(status=QueueTicket.STATUS_COMPLETED).exclude(pk__in=notified).order_by("pk")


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
        # the partita, consent, contact or settings may have changed since the request
        outcome = check(ticket, notification.channel, event=notification.event, config=config)
        if is_expired(notification):
            notification.status = CustomerNotification.STATUS_FAILED
            notification.error_code = EXPIRED
        elif ticket.status not in READY_STATUSES:
            notification.status = CustomerNotification.STATUS_SKIPPED
            notification.error_code = TICKET_NOT_READY
        elif not outcome.ok:
            notification.status = CustomerNotification.STATUS_SKIPPED
            notification.error_code = outcome.reason
        else:
            template = notification.template if notification.template is not None and notification.template.is_active else outcome.template
            language = template.language
            try:
                subject, body = render(template, values_for(ticket, language, config=config))
            except TemplateTextError:
                code = TEMPLATE_INVALID
            else:
                code = deliver(notification.channel, config, contact_of(ticket.customer, notification.channel), subject, body)
            notification.template = template
            notification.language = language
            notification.error_code = code
            if code:
                notification.status = CustomerNotification.STATUS_FAILED
            else:
                notification.status = CustomerNotification.STATUS_SENT
                notification.sent_at = timezone.now()
        notification.save(update_fields=["status", "error_code", "template", "language", "sent_at"])
        # id and code only: the provider's error text may contain the recipient
        logger.info("Notice %s (%s): %s %s", notification.id, notification.channel, notification.status, notification.error_code)
        _publish(notification)
        return notification.status
