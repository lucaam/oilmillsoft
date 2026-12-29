"""The queue's pushes for the tablet and forklift accounts that already exist: ``queue.created`` and
``queue.updated`` join the preferences that are still the role's old default (a frozen copy of
``notification_prefs.DEFAULT_PREFERENCES`` before the PWA). The list cannot tell "never set" from
"removed by hand", so only an untouched old default is completed; any other list stays as it is.
The reverse takes the two types out of the lists that are exactly the new default."""

from django.db import migrations

QUEUE_TYPES = ["queue.created", "queue.updated"]
OLD_DEFAULTS = {
    "tablet": ["customer.created", "weighing.created", "weighing.updated"],
    "forklift": ["weighing.created", "weighing.updated"],
}


def _replace(apps, source, target):
    UserProfile = apps.get_model("oilmill", "UserProfile")
    for role, old in OLD_DEFAULTS.items():
        before, after = source(old), target(old)
        for profile in UserProfile.objects.filter(role=role).only("id", "notification_preferences"):
            if sorted(profile.notification_preferences or []) == sorted(before):
                profile.notification_preferences = after
                profile.save(update_fields=["notification_preferences"])


def forwards(apps, schema_editor):
    _replace(apps, source=lambda old: old, target=lambda old: old + QUEUE_TYPES)


def backwards(apps, schema_editor):
    _replace(apps, source=lambda old: old + QUEUE_TYPES, target=lambda old: old)


class Migration(migrations.Migration):

    dependencies = [
        ("oilmill", "0145_app_yield_warning_bounds"),
    ]

    operations = [
        migrations.RunPython(forwards, backwards),
    ]
