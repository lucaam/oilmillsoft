"""``Idempotency-Key`` for the writes the offline outbox replays (docs/architecture.md,
"Contratto offline"; spec fase-2-ux-offline.md §3.5).

A decorator on the DRF actions, not a global middleware:
- it runs after DRF's authentication, permissions and throttling, so a 401, 403 or 429 is
  never stored;
- the endpoints that accept a key are listed in the code;
- the key row and the mutation share one transaction (and the view's thread, also under
  ASGI): a concurrent request with the same key waits on the unique index until the first
  one commits, then replays its outcome.

The same key of the same user (UUID v4, ``Idempotency-Key`` header) gives one mutation; a
retry gets the stored status and a projection of the body, with ``Idempotent-Replayed: true``.
The same key with another request (method, path, If-Match or body) is a 422
``idempotency_key_reused``. Statuses outside ``STORED`` roll everything back: the client may
retry with the same key. Without the header nothing changes.
"""

import hashlib
import json
import logging
import re
import uuid
from datetime import timedelta
from functools import wraps

from django.conf import settings
from django.db import IntegrityError, transaction
from django.utils import timezone
from rest_framework import status
from rest_framework.exceptions import APIException, ErrorDetail
from rest_framework.response import Response
from rest_framework.utils.encoders import JSONEncoder

from .models import IdempotencyKey
from .preconditions import etag

logger = logging.getLogger(__name__)

HEADER = "Idempotency-Key"
REPLAYED_HEADER = "Idempotent-Replayed"
OUTBOX_USER_HEADER = "X-Outbox-User"
# 401/403/408/429/5xx are not stored: rolled back, the client retries with the same key
STORED = frozenset({200, 201, 202, 204, 400, 404, 409, 410, 412, 422})
UUID_V4 = re.compile(r"^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$")
# keys of an error body that are kept when it is stored (with the field errors, below)
ERROR_KEYS = frozenset({
    "detail", "code", "current_version", "current_status", "updated_at", "started_at", "queue_ticket_id", "queue_number",
    "milling_capacity", "batch_id", "batch_version", "groups", "weighing_ids",
    # ADM-1: the milling start guard's 409 fascicolo_required and the oil corrections' refusals
    "ticket_id", "reason_required", "overridable", "reason_invalid", "reason_code", "policy", "loaded_kg", "external_kg",
    "forecast_kg", "total_kg", "threshold_kg", "correction_id",
    # the domain review of wave E: the structured reasons (A8), the missing threshold (A6), the
    # molenda refused without a fascicolo (A1)
    "reason_codes", "threshold", "kind", "campaign_id", "forecast_yield_percent",
})
SCRUBBED = "[omesso]"
IN_PROGRESS_RETRY_AFTER = 2  # seconds (Retry-After of a 503 idempotency_in_progress)

# What is stored of a successful body: closed lists, never personal data (the client reads
# the record again after every write). The queue's bodies are stored whole: ids, numbers,
# states, kg and the audit event id.
CUSTOMER_PROJECTION = ("id", "customer_number", "version")
BATCH_PROJECTION = ("id", "version", "oil_liters", "oil_kg", "oil_yield_l_per_kg")
WEIGHING_KEYS = (
    "id", "version", "is_validated", "gross_kg", "tare_kg", "net_kg", "box_count", "occurred_at", "queue_ticket_id",
    "already_applied",
)


def weighing_projection(data):
    """A weighing body (WeighingSerializer) without its nested customer: only the customer id."""
    projected = {key: data[key] for key in WEIGHING_KEYS if key in data}
    customer = data.get("customer")
    projected["customer_id"] = customer.get("id") if isinstance(customer, dict) else None
    return projected


class IdempotencyKeyInvalid(APIException):
    status_code = status.HTTP_400_BAD_REQUEST
    default_code = "idempotency_key_invalid"
    default_detail = "Idempotency-Key non valida: serve un UUID v4."

    def __init__(self):
        super().__init__()
        self.detail = {"detail": ErrorDetail(self.default_detail, code=self.default_code), "code": self.default_code}


def parse_key(value):
    """None without the header; the UUID v4 it carries; otherwise 400 idempotency_key_invalid."""
    if value is None or not value.strip():
        return None
    value = value.strip().lower()
    if not UUID_V4.match(value):
        raise IdempotencyKeyInvalid()
    return uuid.UUID(value)


def _canonical(data):
    if hasattr(data, "lists"):  # QueryDict (form bodies): every value, in a stable order
        return {key: values for key, values in data.lists()}
    return data


def request_fingerprint(request) -> str:
    """sha256 of method, path, If-Match and the body as canonical JSON."""
    # default=str: deterministic for anything a parser may give (an uploaded file: its name)
    body = json.dumps(_canonical(request.data), sort_keys=True, separators=(",", ":"), default=str)
    parts = (request.method, request.path, (request.headers.get("If-Match") or "").strip(), body)
    return hashlib.sha256("\n".join(parts).encode("utf-8")).hexdigest()


def _jsonable(value):
    """Plain JSON (Decimals and datetimes as the API renders them)."""
    return json.loads(json.dumps(value, cls=JSONEncoder))


def _request_strings(data, found=None):
    """The text values a request carried (at least 4 characters), to keep them out of what is
    stored: a validation message must never echo the customer's data."""
    found = set() if found is None else found
    if isinstance(data, str):
        if len(data.strip()) >= 4:
            found.add(data.strip().lower())
    elif isinstance(data, dict) or hasattr(data, "lists"):
        for value in _canonical(data).values():
            _request_strings(value, found)
    elif isinstance(data, (list, tuple)):
        for value in data:
            _request_strings(value, found)
    return found


def _messages(value, secrets):
    """Validation messages (strings, lists and dicts of them) with any text that repeats a
    value of the request replaced; anything else is dropped."""
    if isinstance(value, str):
        lowered = value.lower()
        return SCRUBBED if any(secret in lowered for secret in secrets) else value
    if isinstance(value, list):
        return [message for message in (_messages(item, secrets) for item in value) if message is not None]
    if isinstance(value, dict):
        return {key: _messages(item, secrets) for key, item in value.items()}
    return None


def _error_projection(data, secrets):
    """An error body: ``detail``, ``code`` and the conflict extras (ids, states, versions:
    server-made), plus the field messages of a validation error, scrubbed of the request's
    values."""
    data = _jsonable(data)
    if not isinstance(data, dict):
        return {"detail": _messages(data, secrets)}
    return {key: value if key in ERROR_KEYS else _messages(value, secrets) for key, value in data.items()}


def project(data, status_code, projection, request):
    """What is stored of a response body (never personal data)."""
    if data is None:
        return None
    if status_code >= 400:
        return _error_projection(data, _request_strings(request.data))
    if projection is None:
        return _jsonable(data)
    if callable(projection):
        return _jsonable(projection(data))
    return _jsonable({key: data[key] for key in projection if key in data})


def _replay(record):
    response = Response(record.response_body, status=record.response_status, headers={REPLAYED_HEADER: "true"})
    body = record.response_body
    if record.response_status < 400 and isinstance(body, dict) and body.get("version") is not None:
        response["ETag"] = etag(body["version"])
    return response


def _call(view, request, method, args, kwargs):
    """The view in a savepoint: a raised error (validation, 404, 412) is turned into its
    response here, so it is stored, and leaves no partial write behind."""
    try:
        with transaction.atomic():
            return method(view, request, *args, **kwargs)
    except Exception as exc:  # DRF's handler re-raises what is not an API error (a 500)
        return view.handle_exception(exc)


def _execute(view, request, method, args, kwargs, key, projection):
    fingerprint = request_fingerprint(request)
    with transaction.atomic():
        try:
            with transaction.atomic():  # a concurrent request with the same key waits here for our commit
                record = IdempotencyKey.objects.create(
                    user=request.user, key=key, method=request.method, path=request.path[:255], fingerprint=fingerprint,
                )
        except IntegrityError:
            record = IdempotencyKey.objects.filter(user=request.user, key=key).first()
            if record is None or record.response_status is None:  # purged meanwhile, or never stored
                # a retryable 503 (not stored: nothing was written), never a conflict to resolve
                return Response(
                    {"detail": "Richiesta con questa chiave in corso: riprova.", "code": "idempotency_in_progress"},
                    status=status.HTTP_503_SERVICE_UNAVAILABLE,
                    headers={"Retry-After": str(IN_PROGRESS_RETRY_AFTER)},
                )
            if record.fingerprint != fingerprint:
                return Response(
                    {"detail": "Chiave già usata per un'altra richiesta.", "code": "idempotency_key_reused"},
                    status=status.HTTP_422_UNPROCESSABLE_ENTITY,
                )
            return _replay(record)

        response = _call(view, request, method, args, kwargs)
        if response.status_code not in STORED:
            transaction.set_rollback(True)  # nothing happened: a retry with the same key runs again
            return response
        record.response_status = response.status_code
        record.response_body = project(getattr(response, "data", None), response.status_code, projection, request)
        record.save(update_fields=["response_status", "response_body"])
        return response


def outbox_user_mismatch(request):
    """``X-Outbox-User: <user id>``: the user an outbox operation was queued for. In the
    seconds after a login in another tab, a tab could still send it with the new session:
    refused (409 ``outbox_user_mismatch``) before any key or write, never stored. Without the
    header: None (as before). Runs after DRF's authentication and permissions, so an expired
    session is still the usual 403."""
    value = request.headers.get(OUTBOX_USER_HEADER)
    if value is None:
        return None
    user_id = getattr(request.user, "id", None) if getattr(request.user, "is_authenticated", False) else None
    if user_id is not None and value.strip() == str(user_id):
        return None
    return Response(
        {"detail": "Operazione in attesa di un altro utente: non viene inviata con questa sessione.",
         "code": "outbox_user_mismatch"},
        status=status.HTTP_409_CONFLICT,
    )


def idempotent(projection=None):
    """Decorator of a DRF action. ``projection``: what is stored of a successful body, as a
    tuple of keys or a callable ``data -> dict``; None stores the whole body (only for bodies
    made of ids, numbers, states and kg, like the queue's). One level per call chain: a
    decorated action calling another decorated one runs the inner one plainly."""

    def decorator(method):
        @wraps(method)
        def wrapper(view, request, *args, **kwargs):
            refused = outbox_user_mismatch(request)
            if refused is not None:
                return refused
            if getattr(request, "_idempotency_active", False):
                return method(view, request, *args, **kwargs)
            key = parse_key(request.headers.get(HEADER))
            if key is None or not getattr(request.user, "is_authenticated", False):
                return method(view, request, *args, **kwargs)
            request._idempotency_active = True
            try:
                return _execute(view, request, method, args, kwargs, key, projection)
            finally:
                request._idempotency_active = False

        return wrapper

    return decorator


def purge_expired(now=None) -> int:
    """Delete the keys older than IDEMPOTENCY_TTL_HOURS (longer than the outbox's 48 h)."""
    cutoff = (now or timezone.now()) - timedelta(hours=settings.IDEMPOTENCY_TTL_HOURS)
    deleted, _ = IdempotencyKey.objects.filter(created_at__lt=cutoff).delete()
    if deleted:
        logger.info("Purged %s idempotency keys older than %s", deleted, cutoff.isoformat())
    return deleted
