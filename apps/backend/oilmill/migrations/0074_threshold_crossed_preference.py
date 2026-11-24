"""Domain review of wave E, A3 (data): the office notification type
``oil_correction.threshold_crossed`` (an oil correction across the fascicolo threshold of a
producer without one, services.compliance.request_correction) joins the preferences of the STAFF
profiles that already have some, as 0070 did. Data only; the reverse takes it out of every
profile."""

from django.db import migrations

STAFF_ROLES = ("superuser", "admin", "office")
# a copy of the type added at the time of this migration (notification_prefs.STAFF_TYPES)
TYPES = ("oil_correction.threshold_crossed",)


def seed(apps, schema_editor):
    UserProfile = apps.get_model("oilmill", "UserProfile")
    profiles = UserProfile.objects.filter(role__in=STAFF_ROLES, user__device_token__isnull=True).order_by("id")
    for profile in profiles:
        preferences = list(profile.notification_preferences or [])
        if not preferences:  # an empty list gets the role's defaults on the next read of /me/
            continue
        missing = [kind for kind in TYPES if kind not in preferences]
        if missing:
            profile.notification_preferences = preferences + missing
            profile.save(update_fields=["notification_preferences"])


def unseed(apps, schema_editor):
    UserProfile = apps.get_model("oilmill", "UserProfile")
    for profile in UserProfile.objects.order_by("id"):
        preferences = list(profile.notification_preferences or [])
        kept = [kind for kind in preferences if kind not in TYPES]
        if kept != preferences:
            profile.notification_preferences = kept
            profile.save(update_fields=["notification_preferences"])


class Migration(migrations.Migration):
    dependencies = [("oilmill", "0073_policy_prudent_defaults")]

    operations = [migrations.RunPython(seed, unseed)]
