"""Role-based DRF permissions: the single place where the role matrix lives.

    superuser ⊇ admin ⊇ office      (office = desk staff)
    tablet    queue operator (milling area)
    forklift  intake: weighings and the tablet customer view, no prices/deletions
    viewer    read-only

Deactivated accounts (``User.is_active = False``) are rejected by Django's
ModelBackend at login *and* on every request of an existing session, so the
role helpers below never see them as authenticated.
"""

from rest_framework.permissions import SAFE_METHODS, BasePermission

from .models import UserProfile

SUPERUSER = UserProfile.ROLE_SUPERUSER
ADMIN = UserProfile.ROLE_ADMIN
OFFICE = UserProfile.ROLE_OFFICE
TABLET = UserProfile.ROLE_TABLET
FORKLIFT = UserProfile.ROLE_FORKLIFT
VIEWER = UserProfile.ROLE_VIEWER

ADMINS = (SUPERUSER, ADMIN)
STAFF = (SUPERUSER, ADMIN, OFFICE)
QUEUE_OPERATORS = STAFF + (TABLET,)
INTAKE = STAFF + (FORKLIFT,)
CUSTOMER_READERS = STAFF + (TABLET, FORKLIFT)
ALL_ROLES = STAFF + (TABLET, FORKLIFT, VIEWER)


def user_role(user):
    """Role of an authenticated, active user, else None."""
    if not getattr(user, "is_authenticated", False) or not getattr(user, "is_active", False):
        return None
    # Always read the profile from the database: ``user.profile`` may be a stale cached
    # instance (e.g. the one created by the post_save signal before the role was set).
    from .views.common import _get_or_create_profile  # local import: avoid a cycle

    return _get_or_create_profile(user).role


def has_role(user, *roles):
    return user_role(user) in roles


class RolePermission(BasePermission):
    """Allow ``roles``; for safe methods (GET/HEAD/OPTIONS) also ``read_roles``."""

    roles: tuple = ()
    read_roles: tuple = ()
    message = "Permessi insufficienti per questa operazione."

    def has_permission(self, request, view):
        role = user_role(request.user)
        if role is None:
            return False
        if request.method in SAFE_METHODS and role in (self.roles + self.read_roles):
            return True
        return role in self.roles


def roles_required(*roles, read=()):
    """``permission_classes = [roles_required(*STAFF, read=(TABLET,))]``"""
    return type(
        "RolesRequired",
        (RolePermission,),
        {"roles": tuple(roles), "read_roles": tuple(read)},
    )


def public_read(*roles):
    """Anyone may read (the view returns a public payload to anonymous users); writes need
    ``roles``. ``permission_classes = [public_read(*ADMINS)]``"""

    class PublicRead(RolePermission):
        def has_permission(self, request, view):
            return request.method in SAFE_METHODS or super().has_permission(request, view)

    PublicRead.roles = tuple(roles)
    return PublicRead
