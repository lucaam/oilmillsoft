"""Web push (VAPID): the texts, the recipients, the delivery, the subscriptions.

Pushes go through third-party push services and appear on lock screens: generic text only,
never names, tax codes, phone numbers or amounts. Customer and partita numbers are codes and
may appear, as on the socket. ``data`` carries the event, ids, the status and a count: the app
reads the details through the API.

Recipients of an event (``recipients``): active users with an active profile, a role with the
capability ``notifications.push`` (never the viewer), the event among the types of their role (``types_for``) and
among their preferences; the actor is left out.

- ``send_push_event(payload)``: the operational events that are pushed (``operations_message``):
  ``weighing.created``; ``queue.created`` of a partita born ``queued``; ``queue.updated`` when the
  status really moved to ``queued``, ``milling`` or ``completed`` (the signal adds the status
  stored before the save, ``previous_status``). Every other event stays on the socket.
- ``send_staff_push(payload)``: an office event (``STAFF_PUSH_TEXTS``), queued by
  ``services.staff_alerts.publish`` while ``AdminPolicy.push_staff_events`` is on.
- ``send_test_push(user, endpoint)``: the test push of the user's devices, from the request.

Nothing is pushed while ``push_active`` is false: no VAPID keys, the outbound switch off, or the
administrator's general switch ``AdminPolicy.push_enabled`` off (read by ``push_policy_enabled``
only). ``push_staff_events`` counts only while the general switch is on.

The events are sent by Celery tasks after the commit (``queue_push_event``, ``queue_staff_push``):
a broker down is logged, never an error for the caller. Every ``webpush`` call has a timeout, a
TTL, an ``Urgency`` and a ``Topic`` (RFC 8030), and only an endpoint that passes
``check_subscription`` is ever contacted.
"""

import base64
import binascii
import hashlib
import ipaddress
import json
import logging
import os
import re
import socket
from urllib.parse import urlsplit, urlunsplit

import pywebpush
import requests
from celery import shared_task
from celery.exceptions import SoftTimeLimitExceeded
from django.conf import settings
from django.contrib.auth import get_user_model
from django.db import IntegrityError, transaction

from .models import AdminPolicy, PushSubscription
from .notification_prefs import STAFF_TYPES, types_for
from .permissions import CAPABILITIES, STAFF, user_role

logger = logging.getLogger(__name__)

PUSH_TIMEOUT_SECONDS = 5
PUSH_TTL_SECONDS = 3600  # an event older than an hour is no news on a lock screen
# a delivery task stops at the soft limit (the push services left are skipped) and is killed at the hard one
PUSH_TASK_SOFT_LIMIT_SECONDS = 60
PUSH_TASK_LIMIT_SECONDS = 90
SUBSCRIPTIONS_PER_USER = 10  # beyond, a new subscription replaces the user's least recent one
TEST_PUSH_DEVICES = 5  # the test push reaches the caller's most recent devices only
DEFAULT_VAPID_SUBJECT = "mailto:admin@example.com"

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
    # a training certificate names a person: counts only
    "haccp.document_expired": ("Documenti HACCP scaduti: {count}", "Apri OilMill per i dettagli."),
    "haccp.document_expiring": ("Documenti HACCP in scadenza: {count}", "Apri OilMill per i dettagli."),
    "booking.requested": ("Prenotazione da confermare", "Apri le prenotazioni di OilMill."),
}
# what an office push carries for the app (ids and counts, as the socket)
STAFF_PUSH_DATA_KEYS = ("event", "id", "ticket_id", "batch_id", "weighing_id", "booking_id", "status", "count")
# the office events that ask somebody to act: delivered at once (Urgency: high)
URGENT_EVENTS = frozenset({"oil_correction.requested", "oil_correction.threshold_crossed", "compliance.override", "portal.locked"})

# the operational events that may be pushed (``operations_message`` decides on each payload)
PUSHED_OPERATIONS = ("weighing.created", "queue.created", "queue.updated")

# the title of a partita born queued (``queue.created``) or that reached one of these states (``queue.updated``)
QUEUE_PUSH_TITLES = {
    "queued": "Partita {queue_number} in coda",
    "milling": "Partita {queue_number} in molitura",
    "completed": "Partita {queue_number} pronta",
}
QUEUE_PUSH_BODY = "Apri la coda di OilMill."

TEST_PUSH = {"title": "Notifica di prova", "body": "Le notifiche di OilMill funzionano su questo dispositivo.",
             "tag": "push.test", "data": {"event": "push.test"}}

# --- configuration ----------------------------------------------------------------------------


def site_origin() -> str:
    """The site's public https origin (``https://host[:port]``): ``OILMILL_PUBLIC_BASE_URL``, or the
    first https entry of ``OILMILL_CSRF_TRUSTED_ORIGINS``, as for the links of the messages; "" with
    neither."""
    for candidate in (settings.PUBLIC_BASE_URL, *settings.CSRF_TRUSTED_ORIGINS):
        try:
            parts = urlsplit(candidate or "")
            port = parts.port
        except ValueError:
            continue
        if parts.scheme == "https" and parts.hostname:
            host = f"[{parts.hostname}]" if ":" in parts.hostname else parts.hostname
            return f"https://{host}" + (f":{port}" if port and port != 443 else "")
    return ""


def vapid_subject() -> str:
    """The contact the push services see (RFC 8292 ``sub``, a ``mailto:`` or ``https:`` URI):
    ``OILMILL_VAPID_SUBJECT``, otherwise the site's public https origin, so no address has to be
    written anywhere; the example address only without either (``checks`` warns about it)."""
    return os.environ.get("OILMILL_VAPID_SUBJECT", "").strip() or site_origin() or DEFAULT_VAPID_SUBJECT


def _vapid():
    """``(private key, subject)``, read at every call: without the private key (unset, or dropped by
    ``OILMILL_OUTBOUND_MESSAGES_ENABLED=false``, config.settings) nothing is sent."""
    return os.environ.get("OILMILL_VAPID_PRIVATE_KEY", "").strip(), vapid_subject()


def vapid_public_key() -> str:
    """The key the browsers subscribe with, read from the environment at every call."""
    return os.environ.get("OILMILL_VAPID_PUBLIC_KEY", "").strip()


def push_configured() -> bool:
    """Both VAPID keys are set and the messages may leave the server (``OUTBOUND_MESSAGES_ENABLED``):
    the clients can subscribe and the server can sign."""
    return bool(settings.OUTBOUND_MESSAGES_ENABLED and vapid_public_key() and _vapid()[0])


def push_policy_enabled() -> bool:
    """``AdminPolicy.push_enabled``, the administrator's general switch: the one place it is read.
    Read without creating the row and in a savepoint, so a failed read never dooms the caller's
    transaction. No row yet, or a failed read: on, the field's default (the switch only ever
    silences the push when an administrator turned it off)."""
    try:
        with transaction.atomic():
            enabled = AdminPolicy.objects.filter(pk=1).values_list("push_enabled", flat=True).first()
    except Exception:
        logger.exception("Push: cannot read the policy's general switch")
        return True
    return enabled is not False


def push_active() -> bool:
    """The server pushes: ``push_configured`` and the policy's general switch on
    (``push_policy_enabled``). Off, ``push_state`` is off for everybody, no event is sent and the
    test push is ``push_not_configured``; the subscriptions are still accepted and kept, as without
    the keys, and receive again once the switch is back on."""
    return push_configured() and push_policy_enabled()


def push_state(user) -> dict:
    """``{public_key, enabled, push_events}`` for ``user``: off (no key, no events) without both
    VAPID keys, with the outbound switch or the policy's general switch off (``push_active``), or
    for a role that receives no push.
    ``push_events``: what the server may push to this role, whatever the user's preferences (the
    app leaves those notifications of the socket to the push): the operational events of its
    types, and the office events for the STAFF while ``AdminPolicy.push_staff_events`` is on."""
    role = user_role(user)
    if not (role in CAPABILITIES["notifications.push"] and push_active()):
        return {"public_key": "", "enabled": False, "push_events": []}
    from .services.staff_alerts import push_staff_events_enabled  # here: staff_alerts pushes through this module

    allowed = types_for(role)
    events = [event for event in PUSHED_OPERATIONS if event in allowed]
    if role in STAFF and push_staff_events_enabled():
        events += [event for event in STAFF_TYPES if event in STAFF_PUSH_TEXTS and event in allowed]
    return {"public_key": vapid_public_key(), "enabled": True, "push_events": events}


# --- subscriptions ----------------------------------------------------------------------------

SUBSCRIPTION_INVALID = "push_subscription_invalid"
ENDPOINT_NOT_ALLOWED = "push_endpoint_not_allowed"
NOT_CONFIGURED = "push_not_configured"
NO_SUBSCRIPTION = "push_no_subscription"
SUBSCRIPTION_CONFLICT = "push_subscription_conflict"

ENDPOINT_MAX_LENGTH = PushSubscription._meta.get_field("endpoint").max_length
BASE64URL = re.compile(r"^[A-Za-z0-9_-]+={0,2}$")
HOST_LABEL = re.compile(r"^(?!-)[a-z0-9-]{1,63}(?<!-)$")
P256DH_BYTES = 65  # an uncompressed P-256 point: 0x04, x, y
AUTH_BYTES = 16


class PushError(Exception):
    """A refused push request: HTTP ``status``, stable ``code``, ``detail``."""

    def __init__(self, status, code, detail):
        super().__init__(detail)
        self.status = status
        self.code = code
        self.detail = detail

    def as_dict(self) -> dict:
        return {"detail": self.detail, "code": self.code}


def _invalid(detail="Sottoscrizione push non valida."):
    return PushError(400, SUBSCRIPTION_INVALID, detail)


def _not_allowed():
    return PushError(400, ENDPOINT_NOT_ALLOWED, "Il servizio push di questo browser non è tra quelli ammessi.")


def _base64url_bytes(value):
    """The bytes of a base64url string (padding optional), or None."""
    if not isinstance(value, str) or not BASE64URL.match(value):
        return None
    try:
        return base64.urlsafe_b64decode(value + "=" * (-len(value) % 4))
    except (binascii.Error, ValueError):
        return None


def _control(char) -> bool:
    return char.isspace() or ord(char) < 0x20 or ord(char) == 0x7F


DEFAULT_PORTS = {"https": 443, "http": 80}


def normalize_endpoint(endpoint) -> str:
    """``endpoint`` in the one form stored and compared: scheme and host in lower case, no default
    port, no fragment; the path and the query as sent (so ``HTTPS://FCM.googleapis.com:443/x#a``
    and ``https://fcm.googleapis.com/x`` are one subscription). ``PushError`` (400) when it is no
    URL; whether it may be contacted is ``check_endpoint``'s."""
    # before urlsplit, which silently drops tabs and newlines
    if not isinstance(endpoint, str) or not endpoint or len(endpoint) > ENDPOINT_MAX_LENGTH or any(map(_control, endpoint)):
        raise _invalid()
    try:
        parts = urlsplit(endpoint)
        port = parts.port
    except ValueError:
        raise _invalid() from None
    host = parts.hostname
    if not host:
        raise _invalid()
    scheme = parts.scheme.lower()
    userinfo = parts.netloc.rpartition("@")[0]  # kept: check_endpoint refuses credentials
    netloc = (f"{userinfo}@" if "@" in parts.netloc else "") + (f"[{host}]" if ":" in host else host)
    if port is not None and port != DEFAULT_PORTS.get(scheme):
        netloc += f":{port}"
    return urlunsplit((scheme, netloc, parts.path, parts.query, ""))


def _ip_literal(host) -> bool:
    """``host`` is an IP address, in any form a resolver would take (``127.1``, ``0x7f000001``)."""
    try:
        ipaddress.ip_address(host)
        return True
    except ValueError:
        pass
    try:
        socket.inet_aton(host)
        return True
    except OSError:
        return False


def host_allowed(host) -> bool:
    """``host`` equals an entry of ``PUSH_ALLOWED_HOSTS``, or is a subdomain of a ``*.`` entry."""
    for entry in settings.PUSH_ALLOWED_HOSTS:
        entry = entry.strip().lower()
        if entry.startswith("*."):
            if host.endswith(entry[1:]):
                return True
        elif entry and host == entry:
            return True
    return False


def check_endpoint(endpoint) -> None:
    """The endpoint is one the server may contact, else ``PushError`` (400): ``https`` on port
    443, a host name (never an IP) in ``PUSH_ALLOWED_HOSTS``, no credentials. With ``DEBUG``,
    ``http`` on any port too (the fake push receiver of the E2E stack)."""
    if not isinstance(endpoint, str) or not endpoint or len(endpoint) > ENDPOINT_MAX_LENGTH or any(map(_control, endpoint)):
        raise _invalid()
    try:
        parts = urlsplit(endpoint)
        port = parts.port
    except ValueError:
        raise _invalid() from None
    host = parts.hostname or ""
    if not host:
        raise _invalid()
    if parts.scheme == "https":
        if port not in (None, 443):
            raise _not_allowed()
    elif not (parts.scheme == "http" and settings.DEBUG):
        raise _not_allowed()
    if parts.username is not None or parts.password is not None:
        raise _not_allowed()
    if _ip_literal(host) or not all(HOST_LABEL.match(label) for label in host.split(".")):
        raise _not_allowed()
    if not host_allowed(host):
        raise _not_allowed()


def check_subscription(endpoint, p256dh, auth) -> None:
    """A subscription the server may store and contact (``check_endpoint``, a P-256 public key
    and a 16-byte secret in base64url), else ``PushError`` (400)."""
    check_endpoint(endpoint)
    key = _base64url_bytes(p256dh)
    if key is None or len(key) != P256DH_BYTES or key[0] != 0x04:
        raise _invalid()
    secret = _base64url_bytes(auth)
    if secret is None or len(secret) != AUTH_BYTES:
        raise _invalid()


def subscribe(user, data) -> PushSubscription:
    """Store the browser subscription ``{subscription: {endpoint, keys: {p256dh, auth}}}`` (or the
    subscription itself) for ``user``, its endpoint normalized: upsert by endpoint. Another user's
    row passes to ``user`` only with the same keys, which prove the device (a shared tablet presents
    them again at every login); with other keys ``PushError`` 409 ``push_subscription_conflict`` and
    the row stays as it was. At most ``SUBSCRIPTIONS_PER_USER`` per user: the least recent go.
    Locks: the user's row (one subscription of a user at a time), the row of the endpoint, then the
    user's rows."""
    subscription = (data.get("subscription") or data) if isinstance(data, dict) else None
    if not isinstance(subscription, dict):
        raise _invalid()
    keys = subscription.get("keys")
    if not isinstance(keys, dict):
        raise _invalid()
    endpoint = normalize_endpoint(subscription.get("endpoint"))
    p256dh, auth = keys.get("p256dh"), keys.get("auth")
    check_subscription(endpoint, p256dh, auth)
    with transaction.atomic():
        get_user_model().objects.select_for_update().only("pk").get(pk=user.pk)
        row = PushSubscription.objects.select_for_update().filter(endpoint=endpoint).first()
        created = False
        if row is None:
            try:
                with transaction.atomic():
                    row = PushSubscription.objects.create(user=user, endpoint=endpoint, p256dh=p256dh, auth=auth)
                created = True
            except IntegrityError:  # created meanwhile by another request
                row = PushSubscription.objects.select_for_update().get(endpoint=endpoint)
        if not created and row.user_id != user.pk and (row.p256dh, row.auth) != (p256dh, auth):
            raise PushError(409, SUBSCRIPTION_CONFLICT, "Questo dispositivo è già registrato da un altro utente.")
        if not created:
            row.user, row.p256dh, row.auth = user, p256dh, auth
            row.save()  # updated_at: now the user's most recent subscription
        _trim(user)
    return row


def _trim(user) -> None:
    """Keep ``user``'s ``SUBSCRIPTIONS_PER_USER`` most recent subscriptions (locked, newest first)."""
    ids = list(PushSubscription.objects.select_for_update().filter(user=user)
               .order_by("-updated_at", "-id").values_list("id", flat=True))
    if len(ids) > SUBSCRIPTIONS_PER_USER:
        PushSubscription.objects.filter(pk__in=ids[SUBSCRIPTIONS_PER_USER:]).delete()


def _endpoints(endpoint) -> set:
    """``endpoint`` as sent and normalized (none when it is no URL)."""
    try:
        return {endpoint, normalize_endpoint(endpoint)}
    except PushError:
        return set()


def unsubscribe(user, endpoint) -> None:
    """Remove the row of ``endpoint`` if it is ``user``'s."""
    endpoints = _endpoints(endpoint)
    if endpoints:
        PushSubscription.objects.filter(user=user, endpoint__in=endpoints).delete()


def recipients(event, *, exclude_user_id=None):
    """The subscriptions that receive ``event`` (see the module docstring)."""
    roles = [role for role in CAPABILITIES["notifications.push"] if event in types_for(role)]
    subscriptions = PushSubscription.objects.filter(
        user__is_active=True,
        user__profile__is_active=True,
        user__profile__role__in=roles,
        user__profile__notification_preferences__contains=[event],
    )
    if exclude_user_id is not None:
        subscriptions = subscriptions.exclude(user_id=exclude_user_id)
    return subscriptions.order_by("id")


# --- delivery ---------------------------------------------------------------------------------


def topic(event, ident=None) -> str:
    """RFC 8030 ``Topic`` of ``event`` and ``ident``: a newer push of the same pair replaces one
    not yet delivered. At most 32 base64url characters (a hash when the name is longer)."""
    name = re.sub(r"[^A-Za-z0-9_-]", "_", f"{event}-{ident}" if ident is not None else str(event))
    if len(name) <= 32:
        return name
    return base64.urlsafe_b64encode(hashlib.sha256(name.encode()).digest()).decode()[:32]


def _push_session():
    """A requests session that follows no redirect: only the endpoint checked is contacted."""
    session = requests.Session()
    session.max_redirects = 0
    return session


def _send(subscription, data, subject, options) -> bool:
    """One push; False when it failed (a gone endpoint, 404 or 410, is deleted)."""
    try:
        pywebpush.webpush(
            subscription_info={"endpoint": subscription.endpoint, "keys": {"p256dh": subscription.p256dh, "auth": subscription.auth}},
            data=data,
            vapid_claims={"sub": subject},  # a new dict each time: webpush adds this endpoint's "aud"
            **options,
        )
        return True
    except SoftTimeLimitExceeded:
        raise  # the task's time is up: no more push services
    except pywebpush.WebPushException as error:
        status = getattr(getattr(error, "response", None), "status_code", None)
        if status in {404, 410}:
            subscription.delete()
        else:
            logger.warning("Push to subscription %s refused: %s", subscription.id, status)
    except Exception as error:
        logger.warning("Push to subscription %s failed: %s", subscription.id, type(error).__name__)
    return False


def _deliver(subscriptions, message, *, urgency="normal", push_topic) -> tuple:
    """``message`` to each subscription; a row that fails ``check_subscription`` is never
    contacted. ``(sent, failed)``."""
    private_key, subject = _vapid()
    data = json.dumps(message)
    sent = failed = 0
    with _push_session() as session:
        options = {"vapid_private_key": private_key, "timeout": PUSH_TIMEOUT_SECONDS, "ttl": PUSH_TTL_SECONDS,
                   "headers": {"Urgency": urgency, "Topic": push_topic}, "requests_session": session}
        for subscription in subscriptions:
            try:
                check_subscription(subscription.endpoint, subscription.p256dh, subscription.auth)
            except PushError as error:
                logger.warning("Push subscription %s skipped: %s", subscription.id, error.code)
                failed += 1
                continue
            if _send(subscription, data, subject, options):
                sent += 1
            else:
                failed += 1
    return sent, failed


def _actor_id(payload):
    actor_id = payload.get("actor_id")
    return actor_id if isinstance(actor_id, int) and not isinstance(actor_id, bool) else None


def _code(value):
    """A customer or partita number for a text: a short code, else None."""
    if isinstance(value, bool) or not isinstance(value, (str, int)):
        return None
    text = str(value).strip()
    return text if text and len(text) <= 32 else None


def operations_message(payload):
    """The push of an operational event, or None for an event that is not pushed."""
    event = payload.get("event")
    ident = payload.get("id")
    if event == "weighing.created":
        number = _code(payload.get("customer_number"))
        return {"title": "Nuova pesata", "body": f"Cliente {number}" if number else "Apri le pesate di OilMill.",
                "tag": event, "data": {"event": event, "id": ident, "weighing_id": ident}}
    if event in ("queue.created", "queue.updated"):
        status = payload.get("status")
        number = _code(payload.get("queue_number"))
        if event == "queue.created":
            pushed = status == "queued"
        else:
            previous = payload.get("previous_status")
            pushed = status in QUEUE_PUSH_TITLES and previous is not None and previous != status
        if not pushed or number is None:
            return None
        # one tag per partita: its next state replaces the notification of the previous one
        return {"title": QUEUE_PUSH_TITLES[status].format(queue_number=number), "body": QUEUE_PUSH_BODY,
                "tag": f"queue.updated.{ident}", "data": {"event": event, "id": ident, "ticket_id": ident, "status": status}}
    return None


def send_push_event(payload) -> int:
    """An operational event as a push to its recipients (module docstring). The number sent."""
    message = operations_message(payload)
    if message is None or not push_active():
        return 0
    event = payload["event"]
    subscriptions = recipients(event, exclude_user_id=_actor_id(payload))
    sent, failed = _deliver(subscriptions, message, push_topic=topic(event, payload.get("id")))
    logger.info("Push %s: %s sent, %s failed", event, sent, failed)
    return sent


def staff_push_text(payload) -> tuple:
    """``(title, body)`` of an office event, with its count; ("", "") for any other event."""
    event = payload.get("event")
    if event not in STAFF_PUSH_TEXTS:
        return "", ""
    title, body = STAFF_PUSH_TEXTS[event]
    count = payload.get("count")
    count = count if isinstance(count, int) and not isinstance(count, bool) else ""
    return title.format(count=count).strip(), body


def send_staff_push(payload) -> int:
    """An office event as a push to the STAFF who chose it (module docstring). The number sent."""
    event = payload.get("event")
    title, body = staff_push_text(payload)
    if not title or not push_active():
        return 0
    data = {key: payload[key] for key in STAFF_PUSH_DATA_KEYS if key in payload}
    subscriptions = recipients(event, exclude_user_id=_actor_id(payload))
    sent, failed = _deliver(
        subscriptions, {"title": title, "body": body, "tag": event, "data": data},
        urgency="high" if event in URGENT_EVENTS else "normal", push_topic=topic(event, payload.get("id")),
    )
    logger.info("Staff push %s: %s sent, %s failed", event, sent, failed)
    return sent


def send_test_push(user, endpoint=None) -> dict:
    """The test push to ``user``'s ``TEST_PUSH_DEVICES`` most recent subscriptions (only
    ``endpoint``'s when given), now: ``{sent, failed}``. ``PushError`` 409 while the server does not
    push (``push_active``: no VAPID keys, or the general switch off), 404 without a subscription."""
    if not push_active():
        raise PushError(409, NOT_CONFIGURED, "Le notifiche push non sono configurate su questo server.")
    subscriptions = PushSubscription.objects.filter(user=user)
    if endpoint is not None:
        endpoints = _endpoints(endpoint)
        if not endpoints:
            raise _invalid()
        subscriptions = subscriptions.filter(endpoint__in=endpoints)
    subscriptions = list(subscriptions.order_by("-updated_at", "-id")[:TEST_PUSH_DEVICES])
    if not subscriptions:
        raise PushError(404, NO_SUBSCRIPTION, "Nessun dispositivo con le notifiche attive.")
    sent, failed = _deliver(subscriptions, TEST_PUSH, push_topic=topic("push.test"))
    return {"sent": sent, "failed": failed}


# --- the tasks: the pushes leave the request -----------------------------------------------------


PUSH_TASK = {"ignore_result": True, "soft_time_limit": PUSH_TASK_SOFT_LIMIT_SECONDS, "time_limit": PUSH_TASK_LIMIT_SECONDS}


@shared_task(**PUSH_TASK)
def deliver_push_event(payload):
    """``send_push_event`` in a worker, within the task's time limits."""
    try:
        send_push_event(payload)
    except SoftTimeLimitExceeded:
        logger.warning("Push %s stopped at the time limit", payload.get("event"))


@shared_task(**PUSH_TASK)
def deliver_staff_push(payload):
    """``send_staff_push`` in a worker, within the task's time limits."""
    try:
        send_staff_push(payload)
    except SoftTimeLimitExceeded:
        logger.warning("Staff push %s stopped at the time limit", payload.get("event"))


def _queue(task, payload) -> None:
    try:
        # retry=False: a broker down answers at once (logged) instead of holding the request
        task.apply_async((payload,), retry=False)
    except Exception:
        logger.exception("Push not queued for %s (broker unavailable?)", payload.get("event"))


def queue_push_event(payload) -> None:
    """Queue ``send_push_event`` for an event that is pushed (call it once committed)."""
    if operations_message(payload) is not None:
        _queue(deliver_push_event, payload)


def queue_staff_push(payload) -> None:
    """Queue ``send_staff_push`` (call it once the transaction committed)."""
    _queue(deliver_staff_push, payload)
