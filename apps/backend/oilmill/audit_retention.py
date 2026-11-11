"""Audit-log retention (AppConfiguration.audit_history_days).

``audit_history_days = 0`` means "keep everything": nothing is purged and the
audit views show the whole history. Purging runs only from the scheduled task
or the management command, never as a side effect of reading the history.
"""

from datetime import timedelta

from django.utils import timezone

from .models import AppConfiguration, AuditEvent


def retention_cutoff(now=None):
    """Oldest timestamp still within retention, or None when retention is unlimited."""
    days = AppConfiguration.get_current().audit_history_days or 0
    if days <= 0:
        return None
    return (now or timezone.now()) - timedelta(days=days)


def purge_expired_audit_events(now=None) -> int:
    cutoff = retention_cutoff(now)
    if cutoff is None:
        return 0
    deleted, _ = AuditEvent.objects.filter(created_at__lt=cutoff).delete()
    return deleted
