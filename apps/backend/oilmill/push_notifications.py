"""Web push (VAPID). Pushes go through third-party push services and appear on lock screens:
generic text only, never names, tax codes, phone numbers or amounts (the app refetches the
details through the API).

- ``send_push_event(payload)``: the operational events of today (``customer.created``,
  ``weighing.created``...), to every subscription but the actor's, as before. It never sends
  an office event (``notification_prefs.STAFF_TYPES``).
- ``send_staff_push(payload)`` (wave E, WP-NOT, docs/specs/amministrazione-sian-pacchetti.md
  §7.3): an office event, only to the subscriptions of active STAFF users who chose that event
  in their preferences, with a generic text ("Crediti scaduti: 3", "Correzione olio da
  confermare"). ``services.staff_alerts.publish`` calls it after the commit, and only while
  ``AdminPolicy.push_staff_events`` is on.

Both are sent by a Celery task (``deliver_push_event``, ``deliver_staff_push``), never in the
request: the callers queue them after the commit with ``queue_push_event`` and
``queue_staff_push`` (a broker down is logged, never an error for the caller), and every
``webpush`` call has a timeout and a TTL (a push service that does not answer cannot hold a
worker, and a push older than the TTL is dropped by the push service).
"""

import json
import logging
import os

from celery import shared_task

from .models import PushSubscription
from .notification_prefs import STAFF_TYPES

logger = logging.getLogger(__name__)

PUSH_TIMEOUT_SECONDS = 5
PUSH_TTL_SECONDS = 3600  # an event older than an hour is no news on a lock screen

STAFF_ROLES = ("superuser", "admin", "office")

# (title, body) of each office event: counts only, never who or how much
STAFF_PUSH_TEXTS = {
    "credit.overdue": ("Crediti scaduti: {count}", "Apri OilMill per i dettagli."),
    "payment.recorded": ("Incasso registrato", "Apri OilMill per i dettagli."),
    "pickup.open_balance": ("Ritiro con saldo da regolare", "Apri OilMill per i dettagli."),
    "oil_correction.requested": ("Correzione olio da confermare", "Serve la seconda conferma."),
    "oil_correction.decided": ("Correzione olio decisa", "Apri OilMill per i dettagli."),
    "oil_correction.reminder": ("Correzioni olio in attesa: {count}", "Da confermare da più di 24 ore."),
    "oil_correction.threshold_crossed": ("Correzione olio sulla soglia del fascicolo", "Serve la seconda conferma."),
    "compliance.override": ("Deroga sul fascicolo", "Molitura o molenda confermata con un motivo."),
    "reconciliation.digest": ("Punti da riconciliare: {count}", "Apri OilMill per i dettagli."),
    "sian.due": ("Registrazioni SIAN in scadenza: {count}", "Apri OilMill per i dettagli."),
    "portal.locked": ("Link di una ricevuta bloccato", "Troppi tentativi errati: rigenera il link dalle Pesate."),
    # WG-H: the HACCP compliance documents (a training certificate names a person: never here)
    "haccp.document_expired": ("Documenti HACCP scaduti: {count}", "Apri OilMill per i dettagli."),
    "haccp.document_expiring": ("Documenti HACCP in scadenza: {count}", "Apri OilMill per i dettagli."),
    # WH-B: a booking waiting for the office's confirmation (never who booked)
    "booking.requested": ("Prenotazione da confermare", "Apri le prenotazioni di OilMill."),
}
# what the notification carries for the app (ids and counts, as the socket)
STAFF_PUSH_DATA_KEYS = ("event", "id", "ticket_id", "batch_id", "weighing_id", "booking_id", "status", "count")


def _vapid():
    private_key = os.getenv("OILMILL_VAPID_PRIVATE_KEY", "")
    subject = os.getenv("OILMILL_VAPID_SUBJECT", "mailto:admin@example.com")
    return private_key, subject


def _deliver(subscriptions, message, private_key, subject) -> int:
    """``message`` to each subscription; a gone endpoint (404, 410) is deleted. The number sent."""
    try:
        from pywebpush import WebPushException, webpush
    except ImportError:
        return 0
    data = json.dumps(message)
    sent = 0
    for subscription in subscriptions:
        try:
            webpush(
                subscription_info={
                    "endpoint": subscription.endpoint,
                    "keys": {"p256dh": subscription.p256dh, "auth": subscription.auth},
                },
                data=data,
                vapid_private_key=private_key,
                vapid_claims={"sub": subject},
                timeout=PUSH_TIMEOUT_SECONDS,
                ttl=PUSH_TTL_SECONDS,
            )
            sent += 1
        except WebPushException as error:
            response = getattr(error, "response", None)
            if response is not None and response.status_code in {404, 410}:
                subscription.delete()
        except Exception:
            continue
    return sent


def send_push_event(payload):
    private_key, subject = _vapid()
    if not private_key:
        return
    if payload.get("event") in STAFF_TYPES:
        # the office's events never go to every subscription (tablets, forklifts, viewers)
        return

    # Generic text only: pushes go through third-party push services and appear on lock
    # screens, so no names, tax codes or phone numbers (the app refetches the details).
    title = {
        "customer.created": "Nuovo cliente",
        "weighing.created": "Nuova pesata",
    }.get(payload.get("event"), "OilMill")
    code = payload.get("customer_number")
    body = f"Cliente {code}" if code else "Nuovo evento operativo"
    data = {"event": payload.get("event"), "id": payload.get("id")}
    actor_id = payload.get("actor_id")
    subscriptions = PushSubscription.objects.exclude(user_id=actor_id) if actor_id else PushSubscription.objects.all()
    _deliver(
        subscriptions.iterator(),
        {"title": title, "body": body, "tag": payload.get("event", "oilmill"), "data": data},
        private_key,
        subject,
    )


def staff_push_text(payload) -> tuple:
    """``(title, body)`` of an office event, with its count; ("", "") for any other event."""
    event = payload.get("event")
    if event not in STAFF_PUSH_TEXTS:
        return "", ""
    title, body = STAFF_PUSH_TEXTS[event]
    count = payload.get("count")
    count = count if isinstance(count, int) and not isinstance(count, bool) else ""
    return title.format(count=count).strip(), body


def staff_subscriptions(event, *, exclude_user_id=None):
    """The subscriptions of active STAFF users (active profile too) with ``event`` among their
    preferences: tablet, forklift and viewer never, whatever their preferences say."""
    subscriptions = PushSubscription.objects.filter(
        user__is_active=True,
        user__profile__is_active=True,
        user__profile__role__in=STAFF_ROLES,
        user__profile__notification_preferences__contains=[event],
    )
    if exclude_user_id:
        subscriptions = subscriptions.exclude(user_id=exclude_user_id)
    return subscriptions.order_by("id")


def send_staff_push(payload) -> int:
    """An office event as a push to the STAFF subscriptions that chose it (see the module
    docstring); without the VAPID key, or for another event, nothing. The number sent."""
    event = payload.get("event")
    title, body = staff_push_text(payload)
    if not title:
        return 0
    private_key, subject = _vapid()
    if not private_key:
        return 0
    data = {key: payload[key] for key in STAFF_PUSH_DATA_KEYS if key in payload}
    actor_id = payload.get("actor_id")
    subscriptions = staff_subscriptions(event, exclude_user_id=actor_id if isinstance(actor_id, int) else None)
    sent = _deliver(subscriptions.iterator(), {"title": title, "body": body, "tag": event, "data": data}, private_key, subject)
    logger.info("Staff push %s: %s sent", event, sent)
    return sent


# --- the tasks: the pushes leave the request -----------------------------------------------------


@shared_task(ignore_result=True)
def deliver_push_event(payload):
    """``send_push_event`` in a worker."""
    send_push_event(payload)


@shared_task(ignore_result=True)
def deliver_staff_push(payload):
    """``send_staff_push`` in a worker."""
    send_staff_push(payload)


def _queue(task, payload) -> None:
    try:
        # retry=False: a broker down answers at once (logged) instead of holding the request
        task.apply_async((payload,), retry=False)
    except Exception:
        logger.exception("Push not queued for %s (broker unavailable?)", payload.get("event"))


def queue_push_event(payload) -> None:
    """Queue ``send_push_event`` (call it once the transaction committed)."""
    _queue(deliver_push_event, payload)


def queue_staff_push(payload) -> None:
    """Queue ``send_staff_push`` (call it once the transaction committed)."""
    _queue(deliver_staff_push, payload)
