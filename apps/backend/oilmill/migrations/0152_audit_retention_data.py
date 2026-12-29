"""The retention of the existing installation: the old default of 30 days becomes 400 (it now applies to
the technical events only; another value is the owner's and stays), and the existing events of the
technical types are classified as such (a frozen copy of ``audit_retention.TECHNICAL_EVENT_TYPES``).
The reverse changes nothing: 400 is valid before 0151 too, and the classes go with its column."""

from django.db import migrations

TECHNICAL_EVENT_TYPES = (
    "queue.created", "queue.updated", "queue.enqueued", "queue.removed", "queue.status_changed", "queue.advance",
    "queue.advanced", "queue.undo.enqueued", "queue.undo.removed", "queue.undo.status_changed",
    "public_link.reissued", "public_link.revoked", "public.unlock", "public.portal_locked", "public.portal_unlocked",
    "booking.created", "booking.verified", "booking.verification_failed", "booking.verification_capped",
    "booking.code_resent", "booking.link_reissued", "booking.confirmed", "booking.cancelled", "booking.checked_in",
    "booking.converted", "booking.reverted", "booking.no_show", "booking.anonymized",
    "customer.notification_requested", "staff.digest_sent",
)


def forwards(apps, schema_editor):
    apps.get_model("oilmill", "AppConfiguration").objects.filter(audit_history_days=30).update(audit_history_days=400)
    apps.get_model("oilmill", "AuditEvent").objects.filter(event_type__in=TECHNICAL_EVENT_TYPES).update(
        retention_class="technical")


class Migration(migrations.Migration):

    dependencies = [
        ('oilmill', '0151_audit_retention_class'),
    ]

    operations = [
        migrations.RunPython(forwards, migrations.RunPython.noop),
    ]
