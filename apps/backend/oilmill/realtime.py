"""Helpers to talk to connected clients from synchronous code."""

import logging

from asgiref.sync import async_to_sync
from channels.layers import get_channel_layer
from django.conf import settings
from django.db import transaction

from .consumers import CLOSE_UNAUTHENTICATED, user_group

logger = logging.getLogger(__name__)


def allowed_websocket_origins():
    """Browser origins allowed to open sockets: the CSRF-trusted origins plus explicit hosts."""
    hosts = [host for host in settings.ALLOWED_HOSTS if host and host != "*"]
    return list(dict.fromkeys(list(settings.CSRF_TRUSTED_ORIGINS) + hosts))


def disconnect_user(user_id, code=CLOSE_UNAUTHENTICATED) -> None:
    """Close every socket of ``user_id`` once the current transaction commits."""

    def _send():
        try:
            layer = get_channel_layer()
            if layer is not None:
                async_to_sync(layer.group_send)(user_group(user_id), {"type": "force.disconnect", "code": code})
        except Exception:
            logger.exception("Could not force-disconnect user %s", user_id)

    transaction.on_commit(_send)
