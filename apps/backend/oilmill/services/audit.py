"""Audit trail writes (append-only, actor-aware, never breaking the caller).

Views pass the actor explicitly (``actor=request.user``). Model signals have no request:
they fall back to the user of the request this thread is serving (see
``config.current_user``); with no request at all the actor is "system".
"""

import logging

from django.db import transaction

from config.current_user import get_current_user

from ..models import AuditEvent

logger = logging.getLogger(__name__)

_FROM_REQUEST = object()


def actor_fields(user):
    if user is None:
        return {"actor_type": AuditEvent.ACTOR_SYSTEM}
    if not getattr(user, "is_authenticated", False):
        return {"actor_type": AuditEvent.ACTOR_ANONYMOUS}
    # Device service users own a DeviceToken (reverse one-to-one, cached after auth).
    is_device = hasattr(user, "device_token")
    return {
        "actor": user,
        "actor_username": user.get_username(),
        "actor_type": AuditEvent.ACTOR_DEVICE if is_device else AuditEvent.ACTOR_USER,
    }


def record(event_type, payload=None, *, actor=_FROM_REQUEST, target=None, before=None, after=None, undoable=False):
    """Write an AuditEvent in a savepoint: any failure is logged, never propagated.

    ``actor``: the user (or device service user) who acted; ``None`` for the system. When
    omitted, the user of the current request (signals)."""
    try:
        with transaction.atomic():
            fields = actor_fields(get_current_user() if actor is _FROM_REQUEST else actor)
            if target is not None:
                fields["target_type"] = target._meta.model_name
                fields["target_id"] = str(target.pk)
            return AuditEvent.objects.create(
                event_type=event_type,
                payload=payload or {},
                before=before,
                after=after,
                undoable=undoable,
                **fields,
            )
    except Exception:
        logger.exception("Audit write failed for %s", event_type)
        return None
