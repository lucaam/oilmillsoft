"""The classifications recorded before 0161 get the moment the register gave them: their recording, at the latest the
end of their day in Europe/Rome (``services.sian.sources.classification_moment`` before the field), so no line moves.
Backwards the field is emptied: that moment is read again from ``classified_on`` and ``created_at``."""

from datetime import datetime, time
from zoneinfo import ZoneInfo

from django.db import migrations

ROME = ZoneInfo("Europe/Rome")


def forward(apps, schema_editor):
    OilClassification = apps.get_model("oilmill", "OilClassification")
    items = []
    for item in OilClassification.objects.filter(classified_at__isnull=True).only("id", "classified_on", "created_at").iterator():
        end_of_day = datetime.combine(item.classified_on, time.max, tzinfo=ROME)
        item.classified_at = min(end_of_day, item.created_at) if item.created_at is not None else end_of_day
        items.append(item)
    OilClassification.objects.bulk_update(items, ["classified_at"], batch_size=500)


def backward(apps, schema_editor):
    apps.get_model("oilmill", "OilClassification").objects.update(classified_at=None)


class Migration(migrations.Migration):

    dependencies = [
        ("oilmill", "0161_classified_at_fact_at"),
    ]

    operations = [
        migrations.RunPython(forward, backward),
    ]
