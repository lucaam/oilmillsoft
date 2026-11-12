"""Accounts created with no notification preference (every one so far: the User post_save
signal created the profile with an empty list) get their role's defaults, so the toasts and
the notification panel finally show something. Device service users are left alone."""

from django.db import migrations

ALL = ["customer.created", "customer.updated", "weighing.created", "weighing.updated", "queue.created", "queue.updated"]
# a copy of oilmill.notification_prefs.DEFAULT_PREFERENCES at the time of this migration
DEFAULTS = {
    "superuser": ALL,
    "admin": ALL,
    "office": ALL,
    "tablet": ["customer.created", "weighing.created", "weighing.updated"],
    "forklift": ["weighing.created", "weighing.updated"],
    "viewer": [],
}


def fill_empty_preferences(apps, schema_editor):
    UserProfile = apps.get_model("oilmill", "UserProfile")
    profiles = UserProfile.objects.filter(notification_preferences=[], user__device_token__isnull=True)
    for profile in profiles:
        profile.notification_preferences = DEFAULTS.get(profile.role, ALL)
        profile.save(update_fields=["notification_preferences"])


class Migration(migrations.Migration):
    dependencies = [("oilmill", "0046_remove_unused_scale_settings")]

    operations = [migrations.RunPython(fill_empty_preferences, migrations.RunPython.noop)]
