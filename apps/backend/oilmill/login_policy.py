"""The "SSO only" login policy, shared by the API login and the Django admin form.

When SSO is active and local logins are off, only superusers may use a password
(break-glass, in case the identity provider is misconfigured). The policy is decided from
the username *before* the password is checked, and a superuser's wrong password gets the
same answer as everybody else's: neither passwords nor superuser names leak.
"""

from django.contrib.auth import get_user_model
from django.db.models import Q

from .models import AppConfiguration, UserProfile

SSO_ONLY_MESSAGE = "Accesso consentito solo tramite SSO (salvo gli account di emergenza)."


def sso_only_active() -> bool:
    from .views.common import sso_active  # local import: the views import this module

    config = AppConfiguration.get_current()
    return sso_active(config) and not config.oidc_allow_local_login


def is_break_glass_account(username: str) -> bool:
    """Superusers keep the password login: ``createsuperuser`` accounts (is_superuser, role
    still "viewer") and accounts whose role is superuser."""
    if not username:
        return False
    return get_user_model().objects.filter(
        Q(username=username) & (Q(is_superuser=True) | Q(profile__role=UserProfile.ROLE_SUPERUSER)),
        is_active=True,
    ).exists()


def spend_password_check_time(password: str) -> None:
    """Hash once, like a real check: refusing before ``authenticate()`` must take as long
    as a wrong password, or the timing would tell superuser names apart (Django's
    ModelBackend does the same for unknown usernames)."""
    get_user_model()().set_password(password or "")

