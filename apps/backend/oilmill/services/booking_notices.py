"""The service messages of a booking (WH-B, docs/specs/parere-ondata-h.md §3.2 points 3 and 8): the
contact's verification code (``booking_verification``), the confirmation (``booking_confirmed``), the
reminder of the day before (``booking_reminder``) and the cancellation (``booking_cancelled``).

They reuse the notices of F8 (services.notices): the ``NotificationTemplate`` of the event, channel and
language (seeded by migration 0119, edited by the administrators), the channels configured in
Administration, ``notices.deliver`` with its timeouts and attempts, the stable outcome codes. They
differ in what follows:

- a notice is a ``CustomerNotification`` of the **booking** (``booking``, no ``ticket``), sent to the
  booking's own contact (its phone by SMS, else its e-mail), in the booking's language;
- they are messages of service of a precontractual measure (Reg. UE 2016/679 art. 6 par. 1 lett. b),
  never marketing: no consent is asked (the legal basis stays a question for the privacy consultant,
  §3.6). A cancellation is never sent for a booking nobody confirmed;
- the verification code is drawn **by the sending task** (``booking.issue_verification_code``): only its
  hash is stored, the code never leaves the worker but towards the provider. A code superseded by a
  resend before its task ran is ``skipped`` with ``superseded``;
- the task re-checks the booking before sending (``booking_changed`` when its state no longer asks for
  the message) and works only on ``queued`` notices under their row lock, as notices does;
- the outcome is published on the ``staff`` group only (``booking_notification.updated {id,
  booking_id, status}``): neither the text nor the recipient is stored, logged, audited or published.
"""

import logging
from decimal import Decimal

from celery import shared_task
from django.db import transaction
from django.utils import timezone

from ..models import AppConfiguration, Booking, BookingVerification, CustomerNotification
from . import notices

logger = logging.getLogger(__name__)

EVENT_VERIFICATION = "booking_verification"
EVENT_CONFIRMED = "booking_confirmed"
EVENT_REMINDER = "booking_reminder"
EVENT_CANCELLED = "booking_cancelled"
EVENTS = (EVENT_VERIFICATION, EVENT_CONFIRMED, EVENT_REMINDER, EVENT_CANCELLED)
PLACEHOLDERS = ("mill_name", "booking_code", "slot_date", "slot_time", "line_name", "estimated_kg")
VERIFICATION_PLACEHOLDERS = PLACEHOLDERS + ("verification_code", "verification_minutes")
PLACEHOLDERS_BY_EVENT = {
    EVENT_VERIFICATION: VERIFICATION_PLACEHOLDERS,
    EVENT_CONFIRMED: PLACEHOLDERS,
    EVENT_REMINDER: PLACEHOLDERS,
    EVENT_CANCELLED: PLACEHOLDERS,
}
SUPERSEDED = "superseded"
BOOKING_CHANGED = "booking_changed"
WHOLE = Decimal("1")


def channel_for(booking, config=None):
    """The channel of a booking's messages: SMS to its phone, else e-mail; the enabled one first."""
    config = config or AppConfiguration.get_current()
    if booking.contact_phone and notices.channel_enabled(notices.SMS, config):
        return notices.SMS
    if booking.contact_email and notices.channel_enabled(notices.EMAIL, config):
        return notices.EMAIL
    if booking.contact_phone:
        return notices.SMS
    if booking.contact_email:
        return notices.EMAIL
    return None


def contact_for(booking, channel) -> str:
    return (booking.contact_phone if channel == notices.SMS else booking.contact_email or "").strip()


def check(booking, channel, event, config=None) -> notices.Check:
    """Template (in the booking's language, else Italian), contact, channel enabled: no consent (above)."""
    template = notices.find_template(event, channel, booking.language or notices.FALLBACK_LANGUAGE)
    if template is None:
        return notices.Check(None, notices.NO_TEMPLATE)
    if not contact_for(booking, channel):
        return notices.Check(template, notices.NO_CONTACT)
    if not notices.channel_enabled(channel, config):
        return notices.Check(template, notices.CHANNEL_DISABLED)
    return notices.Check(template)


def values(booking, language, *, config=None, code=None) -> dict:
    """The values of a booking's message, formatted in ``language``; never the contact or the name."""
    config = config or AppConfiguration.get_current()
    local = timezone.localtime(booking.slot.starts_at)
    return {
        "mill_name": config.mill_name,
        "booking_code": booking.code,
        "slot_date": notices.format_date(local.date(), language),
        "slot_time": f"{local:%H:%M}",
        "line_name": booking.slot.line.name,
        "estimated_kg": notices.format_decimal(booking.estimated_kg, language, places=WHOLE),
        "verification_code": code or "",
        "verification_minutes": int(_verification_ttl().total_seconds() // 60),
    }


def _verification_ttl():
    from .booking import VERIFICATION_TTL

    return VERIFICATION_TTL


def publish(notification) -> None:
    from .staff_alerts import publish as staff_publish

    staff_publish("booking_notification.updated", id=notification.id, booking_id=notification.booking_id, status=notification.status)


def _enqueue_after_commit(notification_id) -> None:
    def _send_later():
        try:
            # retry=False: a broker down answers at once (config.settings, CELERY_BROKER_*)
            send_booking_notification_task.apply_async((notification_id,), retry=False)
        except Exception:
            logger.warning("Booking notice %s: broker unavailable, not queued", notification_id)
            _mark(notification_id, CustomerNotification.STATUS_FAILED, notices.BROKER_UNAVAILABLE)

    transaction.on_commit(_send_later)


def _mark(notification_id, status, code) -> None:
    try:
        with transaction.atomic():
            notification = CustomerNotification.objects.select_for_update().filter(
                pk=notification_id, status=CustomerNotification.STATUS_QUEUED).first()
            if notification is None:
                return
            notification.status = status
            notification.error_code = code
            notification.save(update_fields=["status", "error_code"])
            publish(notification)
    except Exception:
        logger.exception("Booking notice %s: could not record the outcome", notification_id)


def request(booking, event, *, actor, channel=None):
    """One message of ``event`` to the booking's contact (inside the caller's transaction): the
    ``CustomerNotification`` ``queued`` (its task after the commit) or ``skipped`` with the reason;
    None when the booking has no contact at all (an office booking of a customer)."""
    if event not in EVENTS:
        raise ValueError(f"unknown booking event {event!r}")
    config = AppConfiguration.get_current()
    channel = channel or channel_for(booking, config)
    if channel is None:
        return None
    outcome = check(booking, channel, event, config)
    template = outcome.template
    notification = CustomerNotification.objects.create(
        booking=booking,
        template=template,
        event=event,
        channel=channel,
        language=template.language if template is not None else (booking.language or notices.FALLBACK_LANGUAGE),
        status=CustomerNotification.STATUS_QUEUED if outcome.ok else CustomerNotification.STATUS_SKIPPED,
        error_code=outcome.reason,
        requested_by=actor if getattr(actor, "is_authenticated", False) else None,
    )
    publish(notification)
    if outcome.ok:
        _enqueue_after_commit(notification.id)
    return notification


def notified_ids(event):
    """The ids of the bookings with a ``sent`` notice of ``event``, or a ``queued`` one not expired."""
    return (CustomerNotification.objects.filter(event=event, booking__isnull=False).filter(notices._notified_q())
            .values("booking_id"))


def already_notified(booking, event) -> bool:
    return CustomerNotification.objects.filter(booking=booking, event=event).filter(notices._notified_q()).exists()


def _still_wanted(notification) -> bool:
    """Whether the booking's state still asks for this message (it may have changed since the request)."""
    booking = notification.booking
    event = notification.event
    if booking.anonymized_at is not None:
        return False
    if event == EVENT_VERIFICATION:
        return booking.status == Booking.STATUS_PENDING and booking.confirmation_mode == "verify_contact"
    from .booking import is_held

    if event == EVENT_CONFIRMED:
        return booking.status in Booking.HOLDING_STATUSES or is_held(booking)
    if event == EVENT_REMINDER:
        return booking.status == Booking.STATUS_CONFIRMED or is_held(booking)
    return booking.status in (Booking.STATUS_CANCELLED_BY_CUSTOMER, Booking.STATUS_CANCELLED_BY_MILL)


@shared_task
def send_booking_notification_task(notification_id: int) -> str | None:
    """Send one ``queued`` notice of a booking; any other status is left alone. An unexpected error makes
    it ``failed``/``task_error``. Returns the final status."""
    try:
        return send(notification_id)
    except Exception:
        logger.error("Booking notice %s: unexpected error while sending", notification_id)  # no detail: the recipient
        _mark(notification_id, CustomerNotification.STATUS_FAILED, notices.TASK_ERROR)
        return CustomerNotification.STATUS_FAILED


def send(notification_id):
    from .booking import issue_verification_code

    with transaction.atomic():
        notification = (
            CustomerNotification.objects.select_for_update(of=("self",))
            .select_related("booking__slot__line", "template")
            .filter(pk=notification_id, booking__isnull=False)
            .first()
        )
        if notification is None:
            return None
        if notification.status != CustomerNotification.STATUS_QUEUED:
            return notification.status
        booking = notification.booking
        config = AppConfiguration.get_current()
        outcome = check(booking, notification.channel, notification.event, config)
        if notices.is_expired(notification):
            notification.status, notification.error_code = CustomerNotification.STATUS_FAILED, notices.EXPIRED
        elif not _still_wanted(notification):
            notification.status, notification.error_code = CustomerNotification.STATUS_SKIPPED, BOOKING_CHANGED
        elif not outcome.ok:
            notification.status, notification.error_code = CustomerNotification.STATUS_SKIPPED, outcome.reason
        else:
            template = notification.template if notification.template is not None and notification.template.is_active else outcome.template
            code = None
            verification = None
            if notification.event == EVENT_VERIFICATION:
                verification = (BookingVerification.objects.select_for_update()
                                .filter(booking=booking, superseded_at__isnull=True, code_hash="")
                                .order_by("-created_at", "-id").first())
            if notification.event == EVENT_VERIFICATION and verification is None:
                error = SUPERSEDED  # a resend came first: its own notice sends the new code
            else:
                if verification is not None:
                    code = issue_verification_code(verification)
                try:
                    subject, body = notices.render(template, values(booking, template.language, config=config, code=code))
                except notices.TemplateTextError:
                    error = notices.TEMPLATE_INVALID
                else:
                    error = notices.deliver(notification.channel, config, contact_for(booking, notification.channel), subject, body)
            notification.template = template
            notification.language = template.language
            notification.error_code = error
            if error == SUPERSEDED:
                notification.status = CustomerNotification.STATUS_SKIPPED
            elif error:
                notification.status = CustomerNotification.STATUS_FAILED
            else:
                notification.status = CustomerNotification.STATUS_SENT
                notification.sent_at = timezone.now()
        notification.save(update_fields=["status", "error_code", "template", "language", "sent_at"])
        logger.info("Booking notice %s (%s): %s %s", notification.id, notification.channel, notification.status, notification.error_code)
        publish(notification)
        return notification.status
