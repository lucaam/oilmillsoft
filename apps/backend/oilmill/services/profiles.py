"""The profile of a user, created on first use with the defaults of its role."""

from ..models import UserProfile
from ..notification_prefs import default_preferences_for


def _get_default_auto_close_fullscreen_views_for_role(role):
    return role not in {
        UserProfile.ROLE_SUPERUSER,
        UserProfile.ROLE_ADMIN,
        UserProfile.ROLE_OFFICE,
    }


def _get_or_create_profile(user):
    initial_role = UserProfile.ROLE_SUPERUSER if getattr(user, "is_superuser", False) else UserProfile.ROLE_VIEWER
    profile, _ = UserProfile.objects.get_or_create(
        user=user,
        defaults={
            "role": initial_role,
            "notification_preferences": default_preferences_for(initial_role),
            "auto_close_fullscreen_views": _get_default_auto_close_fullscreen_views_for_role(initial_role),
            "is_active": True,
        },
    )
    desired_role = UserProfile.ROLE_SUPERUSER if getattr(user, "is_superuser", False) else profile.role
    if desired_role != profile.role:
        profile.role = desired_role
        profile.save(update_fields=["role", "updated_at"])
    return profile
