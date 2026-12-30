"""The advances that wrote a milling's oil become regulatory, as the new ones are written
(audit_retention.retention_class) and as 0148 did for the other queue events: the nightly purge keeps who
wrote the oil. Backwards they are technical again."""

from django.db import migrations

OIL_KEYS = ("oil_kg", "oil_liters", "oil_yield")


def _with_oil(AuditEvent, retention_class):
    rows = AuditEvent.objects.filter(event_type="queue.advance", retention_class=retention_class).only("id", "payload")
    return [row.id for row in rows.iterator() if any((row.payload or {}).get(key) is not None for key in OIL_KEYS)]


def forward(apps, schema_editor):
    AuditEvent = apps.get_model("oilmill", "AuditEvent")
    AuditEvent.objects.filter(pk__in=_with_oil(AuditEvent, "technical")).update(retention_class="regulatory")


def backward(apps, schema_editor):
    AuditEvent = apps.get_model("oilmill", "AuditEvent")
    AuditEvent.objects.filter(pk__in=_with_oil(AuditEvent, "regulatory")).update(retention_class="technical")


class Migration(migrations.Migration):

    dependencies = [
        ("oilmill", "0152_expected_durations_zero_default"),
    ]

    operations = [
        migrations.RunPython(forward, backward),
    ]
