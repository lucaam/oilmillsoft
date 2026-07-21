from django.db import migrations


def promote_superusers(apps, schema_editor):
    User = apps.get_model("auth", "User")
    UserProfile = apps.get_model("oilmill", "UserProfile")
    for profile in UserProfile.objects.select_related("user").all():
        if getattr(profile.user, "is_superuser", False):
            profile.role = "superuser"
            profile.save(update_fields=["role", "updated_at"])


def noop_reverse(apps, schema_editor):
    return


class Migration(migrations.Migration):

    dependencies = [
        ("oilmill", "0022_app_configuration_branding"),
    ]

    operations = [
        migrations.RunPython(promote_superusers, noop_reverse),
    ]
