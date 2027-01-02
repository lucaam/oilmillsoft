"""The profile of a user, created on first use with the defaults of its role, and the preferences
of the interface kept on it (no AuditEvent, as the notification preferences of /me/)."""


from django.db import transaction

from ..errors import DomainError
from ..models import UserProfile
from ..notification_prefs import default_preferences_for

# a release's "X.Y.Z" (scripts/release/version.py): ASCII digits, no leading zeros, as SemVer 2.0 §2
SEEN_VERSION_LENGTH = UserProfile._meta.get_field("seen_version").max_length


class ProfileError(DomainError):
    pass


def _get_or_create_profile(user):
    initial_role = UserProfile.ROLE_SUPERUSER if getattr(user, "is_superuser", False) else UserProfile.ROLE_VIEWER
    profile, _ = UserProfile.objects.get_or_create(
        user=user,
        defaults={
            "role": initial_role,
            "notification_preferences": default_preferences_for(initial_role),
            "is_active": True,
        },
    )
    desired_role = UserProfile.ROLE_SUPERUSER if getattr(user, "is_superuser", False) else profile.role
    if desired_role != profile.role:
        profile.role = desired_role
        profile.save(update_fields=["role", "updated_at"])
    return profile


def release_version(text):
    """(major, minor, patch) of a release version "X.Y.Z", None for anything else."""
    if not isinstance(text, str) or len(text) > SEEN_VERSION_LENGTH:
        return None
    parts = text.split(".")
    if len(parts) != 3 or not all(_release_number(part) for part in parts):
        return None
    return tuple(int(part) for part in parts)


def _release_number(part):
    """A SemVer number: ASCII digits, no leading zero."""
    return part.isascii() and part.isdigit() and (part == "0" or not part.startswith("0"))


def lock_profile(user):
    return UserProfile.objects.select_for_update().get(user=user)


def record_seen_version(user, version):
    """The last release whose news ``user`` has seen: never moved back to an older one."""
    seen = release_version(version)
    if seen is None:
        raise ProfileError(400, "invalid_version", "Versione non valida: usa il formato X.Y.Z.")
    with transaction.atomic():
        # two tabs of the same person: the stored version is read again under the lock
        profile = lock_profile(user)
        stored = release_version(profile.seen_version)
        if stored is not None and stored >= seen:
            return
        profile.seen_version = version
        profile.save(update_fields=["seen_version", "updated_at"])
