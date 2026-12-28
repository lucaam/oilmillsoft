"""Audit-log retention by class (``AuditEvent.retention_class``, decided by the event type at write).

Technical events (a closed list) expire after ``AppConfiguration.audit_history_days`` (0 = never);
every other event is regulatory and is never purged automatically: it supports obligations with
a term (invoices' audit trail, art. 21 c. 3 DPR 633/72 and art. 2220 c.c.; SIAN, DM 23/12/2013).
"""

from datetime import timedelta

from django.db.models import Q
from django.utils import timezone

from .models import AppConfiguration, AuditEvent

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


def retention_class(event_type) -> str:
    return AuditEvent.RETENTION_TECHNICAL if event_type in TECHNICAL_EVENT_TYPES else AuditEvent.RETENTION_REGULATORY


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
