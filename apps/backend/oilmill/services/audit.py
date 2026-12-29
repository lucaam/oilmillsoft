"""Audit trail writes (append-only, with the actor, never breaking the caller).

The views pass the actor; the model signals fall back to the user of the request this thread serves
(``config.current_user``), else "system". An event of an offline outbox operation gets
``payload["client"] = {"queued_at", "op"}`` from its headers, normalized: never free text from the client.
"""

import logging

from django.db import transaction
from django.db.models import CharField, Q
from django.db.models.functions import Cast
from django.utils.dateparse import parse_datetime

from config.current_user import get_current_request, get_current_user

from ..audit_retention import retention_class
from ..errors import DomainError
from ..models import AuditEvent, EInvoice, SianOperation, SupplierPayment
from ..permissions import SUPERUSER, has_capability, has_role
from .einvoicing.common import sees_member_invoices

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
                retention_class=retention_class(event_type, payload),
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



# Who reads the audit of each family of events (the type's prefix): the staff (None) or the holders of one of the
# capabilities. A family not listed is the superuser's only, so a new one is classified before the office reads it.
AUDIT_FAMILIES = {
    **{family: None for family in (
        "archive", "audit", "booking", "booking_calendar", "booking_closure", "bottling", "byproduct", "charges",
        "compliance", "credit", "credits", "cultivar", "customer", "ddt", "delivery", "device", "einvoice",
        "finished_goods", "fiscal_document", "haccp", "label_template", "label_text", "labels", "milling",
        "notification_template", "oil_correction", "packaging_format", "payment", "policy", "pomace", "price_list",
        "privacy_notice", "product_article", "public", "public_link", "purchase", "quality", "queue", "receipt",
        "reconciliation", "retail", "revenue", "rt_document", "sale", "scale_config", "settings", "sian", "spreading",
        "sso", "staff", "stock", "supplier_payment", "tank", "threshold", "user", "vegetation_water", "weighing",
    )},
    # the members' book and their settlements are the ADMINS' (GDPR art. 5 c. 1 lett. c)
    "cooperative": ("cooperative.members", "cooperative.settlement"),
}
# Event types read with the capability that reads their resource, whatever their family: who reads the contributions
# (/cooperative/contributions/, purchases.write) reads their events, with the member the page already shows
AUDIT_EVENT_TYPES = {
    "cooperative.contribution_recorded": ("purchases.write",),
    "cooperative.weighing_delivery_set": ("purchases.write",),
}
# the payload keys that name a member or a settlement: the event is hidden as the cooperative's, whatever its family
MEMBER_KEYS = ["member_id", "member_ids", "member_number", "member_numbers", "member_settlement_id",
               "member_settlement_ids"]


def _keys(queryset, field="id"):
    return queryset.annotate(key=Cast(field, CharField())).values("key")


def visible_events(user, queryset=None):
    """The audit events ``user`` reads: those of its families and of ``AUDIT_EVENT_TYPES``; without
    ``sees_member_invoices`` never those of an invoice on a member's behalf, of its fiscal document, of a payment to a
    member or naming a member outside ``AUDIT_EVENT_TYPES``."""
    queryset = AuditEvent.objects.all() if queryset is None else queryset
    if has_role(user, SUPERUSER):
        return queryset
    families = Q()
    for family, capabilities in AUDIT_FAMILIES.items():
        if capabilities is None or any(has_capability(user, name) for name in capabilities):
            families |= Q(event_type__startswith=f"{family}.")
    readable = [event_type for event_type, capabilities in AUDIT_EVENT_TYPES.items()
                if any(has_capability(user, name) for name in capabilities)]
    if readable:
        families |= Q(event_type__in=readable)
    queryset = queryset.filter(families)
    if sees_member_invoices(user):
        return queryset
    naming = Q(payload__has_any_keys=MEMBER_KEYS)
    if readable:
        naming &= ~Q(event_type__in=readable)
    invoices = EInvoice.objects.filter(source=EInvoice.SOURCE_MEMBER_SETTLEMENT)
    payments = SupplierPayment.objects.filter(allocations__member_settlement__isnull=False)
    return (queryset
            .exclude(target_type="einvoice", target_id__in=_keys(invoices))
            .exclude(target_type="fiscaldocument", target_id__in=_keys(invoices.filter(fiscal_document__isnull=False),
                                                                      "fiscal_document_id"))
            .exclude(target_type="supplierpayment", target_id__in=_keys(payments))
            .exclude(naming))
