from celery import shared_task

from .audit_retention import purge_expired_audit_events
from .push_notifications import deliver_push_event, deliver_staff_push  # noqa: F401 (registered: web push)
from .services.booking import mark_no_shows, purge_retention, send_reminders  # noqa: F401 (wave H, WH-B: beat)
from .services.booking_notices import send_booking_notification_task  # noqa: F401 (wave H, WH-B)
from .services.notices import send_notification_task  # noqa: F401 (registered for the worker: F8)
from .services.reconciliation import nightly_scan  # noqa: F401 (registered for the worker: wave E, beat 06:45)
from .services.sian_hooks import deadline_refresh  # noqa: F401 (registered for the worker: wave F, beat 06:30)
from .services.staff_alerts import daily_digest  # noqa: F401 (registered for the worker: wave E, beat 07:30)


@shared_task
def purge_audit_events() -> int:
    """Daily retention purge (scheduled in CELERY_BEAT_SCHEDULE)."""
    return purge_expired_audit_events()


@shared_task
def purge_idempotency_keys() -> int:
    """Daily: drop the idempotency keys older than IDEMPOTENCY_TTL_HOURS (their stored
    outcomes are retry caches, not history)."""
    from .idempotency import purge_expired

    return purge_expired()


@shared_task
def clear_expired_sessions() -> None:
    """Daily: drop expired login sessions (database session backend keeps them otherwise)."""
    from django.core.management import call_command

    call_command("clearsessions")
