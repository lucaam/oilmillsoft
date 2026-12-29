"""Audit-log retention by class (``AuditEvent.retention_class``, decided by the event type at write).

Technical events (a closed list) expire after ``AppConfiguration.audit_history_days`` (0 = never);
every other event is regulatory and is never purged automatically: it supports obligations with
a term (invoices' audit trail, art. 21 c. 3 DPR 633/72 and art. 2220 c.c.; SIAN, DM 23/12/2013);
only by hand, past at least ten calendar years (``purge_regulatory_audit``).
"""

from datetime import date, timedelta

from django.db import transaction
from django.db.models import Q
from django.utils import timezone

from .models import AppConfiguration, AuditEvent
from .services.common import start_of

# Default-deny: a type missing here is regulatory. Only operational moves that no obligation needs.
TECHNICAL_EVENT_TYPES = frozenset({
    # the queue's order, states and undo (not queue.edited, which changes customer and kg, nor the deliveries)
    "queue.created", "queue.updated", "queue.enqueued", "queue.removed", "queue.status_changed", "queue.advance",
    "queue.advanced", "queue.undo.enqueued", "queue.undo.removed", "queue.undo.status_changed",
    # the public links of the receipts and the portal
    "public_link.reissued", "public_link.revoked", "public.unlock", "public.portal_locked", "public.portal_unlocked",
    # the online booking
    "booking.created", "booking.verified", "booking.verification_failed", "booking.verification_capped",
    "booking.code_resent", "booking.link_reissued", "booking.confirmed", "booking.cancelled", "booking.checked_in",
    "booking.converted", "booking.reverted", "booking.no_show", "booking.anonymized",
    # the sending of the notices and the daily digest's marker
    "customer.notification_requested", "staff.digest_sent",
})


# a technical type that writes the oil of a milling (its completion, the advance) keeps it as "Modifica litri" does
OIL_KEYS = ("oil_kg", "oil_liters", "oil_yield")


def retention_class(event_type, payload=None) -> str:
    writes_oil = any((payload or {}).get(key) is not None for key in OIL_KEYS)
    technical = event_type in TECHNICAL_EVENT_TYPES and not writes_oil
    return AuditEvent.RETENTION_TECHNICAL if technical else AuditEvent.RETENTION_REGULATORY


def retention_cutoff(now=None):
    """Oldest timestamp of a technical event still kept, or None when they are kept for ever."""
    days = AppConfiguration.get_current().audit_history_days or 0
    if days <= 0:
        return None
    return (now or timezone.now()) - timedelta(days=days)


def within_retention(queryset, now=None):
    """``queryset`` of AuditEvent without the technical events past the retention (not purged yet)."""
    cutoff = retention_cutoff(now)
    if cutoff is None:
        return queryset
    return queryset.filter(Q(retention_class=AuditEvent.RETENTION_REGULATORY) | Q(created_at__gte=cutoff))


def purge_expired_audit_events(now=None) -> int:
    cutoff = retention_cutoff(now)
    if cutoff is None:
        return 0
    deleted, _ = AuditEvent.objects.filter(retention_class=AuditEvent.RETENTION_TECHNICAL, created_at__lt=cutoff).delete()
    return deleted


# art. 2220 c.c.: ten years; counted in whole calendar years, so an event of 2015 goes from 1/1/2026 on
REGULATORY_MIN_YEARS = 10


def regulatory_cutoff(years) -> date:
    """The first day kept by a manual purge of the regulatory events older than ``years`` calendar years."""
    return date(timezone.localdate().year - years, 1, 1)


def expired_regulatory_events(cutoff):
    return AuditEvent.objects.filter(retention_class=AuditEvent.RETENTION_REGULATORY, created_at__lt=start_of(cutoff))


def purge_regulatory_audit_events(years) -> int:
    """Delete the regulatory events before ``regulatory_cutoff(years)`` and record the purge (count and threshold)."""
    from .services.audit import record

    cutoff = regulatory_cutoff(years)
    with transaction.atomic():
        deleted, _ = expired_regulatory_events(cutoff).delete()
        record("audit.regulatory_purged", {"deleted": deleted, "older_than_years": years, "before": cutoff.isoformat()},
               actor=None)
    return deleted
