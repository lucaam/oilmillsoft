"""The queue's expected durations saved as 0 before the one-minute minimum take their defaults (15, 25 and 50
minutes): an estimate of 0 minutes is no estimate. Backwards nothing changes: which ones were 0 is not kept."""

from django.db import migrations

DEFAULTS = {"expected_weighing_to_queue_minutes": 15, "expected_queue_to_milling_minutes": 25, "expected_milling_minutes": 50}


def forward(apps, schema_editor):
    AppConfiguration = apps.get_model("oilmill", "AppConfiguration")
    for field, default in DEFAULTS.items():
        AppConfiguration.objects.filter(**{f"{field}__lte": 0}).update(**{field: default})


class Migration(migrations.Migration):

    dependencies = [
        ("oilmill", "0151_seeded_notes_user_language"),
    ]

    operations = [
        migrations.RunPython(forward, migrations.RunPython.noop),
    ]
