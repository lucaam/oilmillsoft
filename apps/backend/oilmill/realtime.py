"""Helpers to talk to connected clients from synchronous code."""

import logging

from asgiref.sync import async_to_sync
from channels import DEFAULT_CHANNEL_LAYER
from channels.layers import get_channel_layer
from django.conf import settings
from django.db import transaction

from .consumers import CLOSE_UNAUTHENTICATED, session_group, user_group

logger = logging.getLogger(__name__)
PUBLISH_LAYER = "publish"


def publish_layer():
    """The layer the requests publish through: ``publish`` (a short timeout) when configured."""
    return get_channel_layer(PUBLISH_LAYER if PUBLISH_LAYER in settings.CHANNEL_LAYERS else DEFAULT_CHANNEL_LAYER)


def allowed_websocket_origins():
    """Browser origins allowed to open sockets: the CSRF-trusted origins plus explicit hosts."""
    hosts = [host for host in settings.ALLOWED_HOSTS if host and host != "*"]
    return list(dict.fromkeys(list(settings.CSRF_TRUSTED_ORIGINS) + hosts))


def _force_disconnect(group, code, what) -> None:
    def _send():
        try:
            layer = publish_layer()
            if layer is not None:
                async_to_sync(layer.group_send)(group, {"type": "force.disconnect", "code": code})
        except Exception:
            logger.exception("Could not force-disconnect %s", what)

    transaction.on_commit(_send)


def disconnect_user(user_id, code=CLOSE_UNAUTHENTICATED) -> None:
    """Close every socket of ``user_id`` (on every device) once the transaction commits."""
    _force_disconnect(user_group(user_id), code, f"user {user_id}")


# Random id of a login session's sockets, stored in the session at login. Unlike the session
# key it survives key rotations (cycle_key, a match on SECRET_KEY_FALLBACKS): a logout must
# close the sockets opened before the rotation too.
SOCKET_GROUP_SESSION_KEY = "oilmill_socket_group"


def session_socket_id(session):
    """Group id of the sockets of ``session`` (sessions older than the stored id: its key)."""
    return session.get(SOCKET_GROUP_SESSION_KEY) or session.session_key


def disconnect_session(socket_id, code=CLOSE_UNAUTHENTICATED) -> None:
    """Close the sockets opened with this login session only (logout on one tablet)."""
    _force_disconnect(session_group(socket_id), code, "a session")


# What an event may carry to every connected client (and to the push services): ids, numbers,
# states, timestamps and counts (wave E: the staff digest), never personal data. The clients
# refetch the details through the API.
EVENT_KEYS = frozenset({"event", "id", "status", "queue_number", "customer_number", "updated_at", "count"})


def _allowed_key(key) -> bool:
    return key in EVENT_KEYS or key.endswith("_id") or key.endswith("_ids")


def _allowed_value(value) -> bool:
    if isinstance(value, (list, tuple)):
        return all(isinstance(item, int) and not isinstance(item, bool) for item in value)
    return value is None or isinstance(value, (bool, int, str))


def slim_event(payload) -> dict:
    """``payload`` restricted to EVENT_KEYS, ``*_id``/``*_ids`` keys and scalar values; any
    other key is dropped (and logged: a caller is trying to publish more than ids)."""
    slim = {key: value for key, value in payload.items() if _allowed_key(key) and _allowed_value(value)}
    dropped = sorted(set(payload) - set(slim))
    if dropped:
        logger.warning("Realtime event %s: dropped keys %s (ids and states only)", payload.get("event"), dropped)
    return slim


def publish_after_commit(groups, payload, push=False) -> None:
    """Send ``payload`` to the socket ``groups`` ("operations", "customers", "staff") once the current
    transaction commits; with ``push`` also as a web push. Only ids and states (``slim_event``);
    a Redis or push outage is logged, never an error for the caller."""
    groups = (groups,) if isinstance(groups, str) else tuple(groups)
    event = slim_event(payload)

    def _send():
        try:
            layer = publish_layer()
        except Exception:
            logger.exception("Realtime layer unavailable for %s", event.get("event"))
            layer = None
        for group in groups if layer is not None else ():
            try:
                async_to_sync(layer.group_send)(group, {"type": "event_message", "payload": event})
            except Exception:
                logger.exception("Realtime publish to '%s' failed for %s", group, event.get("event"))
        if push:
            try:
                from .push_notifications import queue_push_event

                queue_push_event(event)  # a Celery task: a slow push service never holds the request
            except Exception:
                logger.exception("Web push failed for %s", event.get("event"))

    transaction.on_commit(_send)
