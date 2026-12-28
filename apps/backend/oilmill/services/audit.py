"""Audit trail writes (append-only, actor-aware, never breaking the caller).

Views pass the actor explicitly (``actor=request.user``). Model signals have no request:
they fall back to the user of the request this thread is serving (see
``config.current_user``); with no request at all the actor is "system".

Operations sent by the offline outbox (docs/architecture.md, "Contratto offline") carry
``Idempotency-Key`` and ``X-Client-Queued-At``: every event of such a request gets
``payload["client"] = {"queued_at": <ISO>, "op": <UUID>}``, both normalized (a value that is
not a date or a UUID v4 is left out: never free text from the client).
"""

import logging

from django.db import transaction
from django.db.models import Q
from django.utils.dateparse import parse_datetime

from config.current_user import get_current_request, get_current_user

from ..audit_retention import retention_class
from ..errors import DomainError
from ..models import AuditEvent, SianOperation

logger = logging.getLogger(__name__)

_FROM_REQUEST = object()
QUEUED_AT_HEADER = "X-Client-Queued-At"


def client_info(request=None):
    """``{"queued_at", "op"}`` of the request this thread serves, None without either header."""
    from ..idempotency import HEADER, IdempotencyKeyInvalid, parse_key

    request = request if request is not None else get_current_request()
    headers = getattr(request, "headers", None)
    if not headers:
        return None
    info = {}
    try:
        queued_at = parse_datetime((headers.get(QUEUED_AT_HEADER) or "").strip())
    except ValueError:
        queued_at = None
    if queued_at is not None and queued_at.tzinfo is not None:
        info["queued_at"] = queued_at.isoformat()
    try:
        key = parse_key(headers.get(HEADER))
    except IdempotencyKeyInvalid:
        key = None
    if key is not None:
        info["op"] = str(key)
    return info or None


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
            payload = dict(payload or {})
            client = client_info()
            if client is not None:
                payload["client"] = client
            return AuditEvent.objects.create(
                event_type=event_type,
                retention_class=retention_class(event_type),
                payload=payload,
                before=before,
                after=after,
                undoable=undoable,
                **fields,
            )
    except Exception:
        logger.exception("Audit write failed for %s", event_type)
        return None


def has_regulatory_history(user) -> bool:
    """Whether regulatory events or SIAN confirmations name ``user`` (their FKs are SET_NULL)."""
    return (
        AuditEvent.objects.filter(actor=user, retention_class=AuditEvent.RETENTION_REGULATORY).exists()
        or SianOperation.objects.filter(Q(confirmed_by=user) | Q(second_confirmed_by=user)).exists()
    )


def refuse_deleting_history(user) -> None:
    """409 for an account with regulatory history: it is deactivated, never deleted."""
    if has_regulatory_history(user):
        # deleting it would drop who did what from the records that support the SIAN register and the invoices
        raise DomainError(409, "user_has_regulatory_history",
                          "L'utente ha operazioni da conservare: disattivalo invece di eliminarlo.",
                          suggested_action="deactivate")
