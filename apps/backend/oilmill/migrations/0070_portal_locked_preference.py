"""Wave E integration (privacy review): the office notification type ``portal.locked`` (a receipt
link locked by wrong PINs or birth dates, services.portal.record_lockout) joins the preferences of
the STAFF profiles that already have some, as 0067 did for the types of WP-NOT. Data only; the
reverse takes it out of every profile."""

from django.db import migrations

STAFF_ROLES = ("superuser", "admin", "office")
# a copy of the type added at the time of this migration (notification_prefs.STAFF_TYPES)
TYPES = ("portal.locked",)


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
    dependencies = [("oilmill", "0069_wave_e_fix_origin_and_pickup")]

    operations = [migrations.RunPython(seed, unseed)]
