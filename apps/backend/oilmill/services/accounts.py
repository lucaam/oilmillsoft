"""User accounts: who counts as a person, the first-run setup code, and the accounts created by the
management commands and the seed."""

import hashlib
import hmac

from django.conf import settings
from django.contrib.auth import get_user_model

from ..models import UserProfile
from ..notification_prefs import default_preferences_for


def people():
    """Accounts of people: the devices' service users exist from the first start and must not count."""
    return get_user_model().objects.filter(device_token__isnull=True)


def first_run_setup_code():
    """The code that allows the first account: without it, whoever reaches a fresh installation first
    becomes superuser. Derived from SECRET_KEY (stable, nothing stored), printed in the startup log."""
    digest = hmac.new(settings.SECRET_KEY.encode(), b"oilmill:first-run-setup", hashlib.sha256).hexdigest().upper()
    return "-".join(digest[index:index + 4] for index in range(0, 12, 4))  # e.g. 3F9A-1C0B-7E2D


def setup_code_matches(value):
    """Case, spaces and dashes do not matter; ASCII bytes, as compare_digest raises on other text."""
    def normalize(code):
        return "".join(ch for ch in str(code or "").upper() if ch.isascii() and ch.isalnum()).encode()

    return hmac.compare_digest(normalize(value), normalize(first_run_setup_code()))


def ensure_user(username, role, password, *, email=None, staff=False, reset_password=True, first_name="", last_name=""):
    """An existing account keeps its names, its email and, unless ``reset_password``, its password."""
    user, created = get_user_model().objects.get_or_create(
        username=username,
        defaults={"email": email or f"{username}@example.com", "first_name": first_name, "last_name": last_name},
    )
    if created or reset_password:
        user.set_password(password)
    user.is_active = True
    if staff:
        user.is_staff = True
        user.is_superuser = True
    user.save()
    profile, _ = UserProfile.objects.get_or_create(user=user, defaults={"role": role})
    fields = ["role", "is_active", "updated_at"]
    # an existing choice (even "all off") is kept: ensure_superuser runs at every start
    if created or profile.role != role:
        profile.notification_preferences = default_preferences_for(role)
        fields.append("notification_preferences")
    profile.role = role
    profile.is_active = True
    profile.save(update_fields=fields)
    return user
