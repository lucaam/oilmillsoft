"""Wave G, WG-H (data; docs/specs/parere-ondata-g.md §4.3, "Promemoria"): the office notification
types ``haccp.document_expired`` and ``haccp.document_expiring`` (the compliance documents expired or
expiring, announced by the morning digest with ids only, services.staff_alerts) join the preferences
of the STAFF profiles that already have some, as 0070 and 0074 did. Data only; the reverse takes
them out of every profile.
"""

from django.db import migrations

STAFF_ROLES = ("superuser", "admin", "office")
# a copy of the types added at the time of this migration (notification_prefs.STAFF_TYPES)
TYPES = ("haccp.document_expired", "haccp.document_expiring")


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
    dependencies = [("oilmill", "0102_wgh_haccp_storage_thresholds")]

    operations = [migrations.RunPython(seed, unseed)]
