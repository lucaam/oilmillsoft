"""Make User.is_active the single source of truth for disabled accounts.

UserProfile.is_active was set by the user-management UI but never enforced:
copy every "disabled" profile onto its User, which Django's ModelBackend
rejects at login and on every request of an existing session.
"""

from django.db import migrations


def disable_users_with_inactive_profile(apps, schema_editor):
    UserProfile = apps.get_model("oilmill", "UserProfile")
    User = apps.get_model("auth", "User")
    to_disable = set(UserProfile.objects.filter(is_active=False).values_list("user_id", flat=True))
    superusers = set(User.objects.filter(is_active=True, is_superuser=True).values_list("id", flat=True))
    superusers |= set(UserProfile.objects.filter(role="superuser", user__is_active=True).values_list("user_id", flat=True))
    if superusers and superusers <= to_disable:
        # Never lock everybody out: if every active superuser has a disabled profile, keep
        # them enabled (an administrator can disable them explicitly afterwards), with a
        # consistent profile flag (the Users page would show them as disabled).
        to_disable -= superusers
        UserProfile.objects.filter(user_id__in=superusers).update(is_active=True)
    User.objects.filter(pk__in=list(to_disable), is_active=True).update(is_active=False)


class Migration(migrations.Migration):
    dependencies = [
        ("auth", "0012_alter_user_first_name_max_length"),
        ("oilmill", "0031_customer_comune_code_len"),
    ]

    operations = [
        # Not reversible on purpose: re-enabling accounts must be an explicit admin decision.
        migrations.RunPython(disable_users_with_inactive_profile, migrations.RunPython.noop),
    ]
