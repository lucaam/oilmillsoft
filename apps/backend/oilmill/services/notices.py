"""Customer notices: "olio pronto" from templates, with consent (F8,
docs/specs/fase-2-funzioni-competitor.md); later the payment reminders reuse it.

WP0-BE seam: the Celery task exists and the worker registers it (``oilmill.tasks`` imports
it), so the views can queue it in ``transaction.on_commit``. WP-AVV completes this module:
template rendering with the allowed placeholders, the checks before sending (template,
consent, contact, channel enabled), the send with timeout and retries, and the outcome on the
CustomerNotification (``sent`` / ``failed`` with an error code, never the text or the
recipient), published with ``realtime.publish_after_commit``.
"""

from celery import shared_task


@shared_task
def send_notification_task(notification_id: int) -> None:
    """Send one ``queued`` CustomerNotification (idempotent: any other status is left alone).
    Empty until WP-AVV implements it: queued notices stay queued."""
    return None
