"""Helpers to talk to connected clients from synchronous code."""

import logging

from asgiref.sync import async_to_sync
from channels.layers import get_channel_layer
from django.conf import settings
from django.db import transaction

from .consumers import CLOSE_UNAUTHENTICATED, session_group, user_group

logger = logging.getLogger(__name__)


def allowed_websocket_origins():
    """Browser origins allowed to open sockets: the CSRF-trusted origins plus explicit hosts."""
    hosts = [host for host in settings.ALLOWED_HOSTS if host and host != "*"]
    return list(dict.fromkeys(list(settings.CSRF_TRUSTED_ORIGINS) + hosts))


def _force_disconnect(group, code, what) -> None:
    def _send():
        try:
            layer = get_channel_layer()
            if layer is not None:
                async_to_sync(layer.group_send)(group, {"type": "force.disconnect", "code": code})
        except Exception:
            logger.exception("Could not force-disconnect %s", what)

    transaction.on_commit(_send)


def disconnect_user(user_id, code=CLOSE_UNAUTHENTICATED) -> None:
    """Close every socket of ``user_id`` (on every device) once the transaction commits."""
    _force_disconnect(user_group(user_id), code, f"user {user_id}")


def disconnect_session(session_key, code=CLOSE_UNAUTHENTICATED) -> None:
    """Close the sockets opened with this session only (logout on one tablet)."""
    _force_disconnect(session_group(session_key), code, "a session")
