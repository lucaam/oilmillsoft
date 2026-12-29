"""The queue events that wrote a milling's oil (its completion, the advance) become regulatory, as the new ones
are written (audit_retention.retention_class): the nightly purge keeps who wrote the oil.

Backwards they are technical again."""

from django.db import migrations

QUEUE_TYPES = ("queue.status_changed", "queue.advanced", "queue.undo.status_changed")
OIL_KEYS = ("oil_kg", "oil_liters", "oil_yield")


def _with_oil(AuditEvent, retention_class):
    rows = AuditEvent.objects.filter(event_type__in=QUEUE_TYPES, retention_class=retention_class).only("id", "payload")
    return [row.id for row in rows.iterator() if any((row.payload or {}).get(key) is not None for key in OIL_KEYS)]


def forward(apps, schema_editor):
    AuditEvent = apps.get_model("oilmill", "AuditEvent")
    AuditEvent.objects.filter(pk__in=_with_oil(AuditEvent, "technical")).update(retention_class="regulatory")


def backward(apps, schema_editor):
    AuditEvent = apps.get_model("oilmill", "AuditEvent")
    AuditEvent.objects.filter(pk__in=_with_oil(AuditEvent, "regulatory")).update(retention_class="technical")


class Migration(migrations.Migration):

    dependencies = [
        ("oilmill", "0146_spreading_event_live_pomace_movement"),
    ]

    operations = [
        migrations.RunPython(forward, backward),
    ]
