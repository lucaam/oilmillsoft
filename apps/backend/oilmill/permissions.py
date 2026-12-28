"""Role-based DRF permissions: the single place where the role matrix lives.

    superuser ⊇ admin ⊇ office      (office = desk staff)
    tablet    queue operator (milling area)
    forklift  intake: weighings and the tablet customer view, no prices/deletions
    viewer    read-only

Deactivated accounts (``User.is_active = False``) are rejected by Django's
ModelBackend at login *and* on every request of an existing session, so the
role helpers below never see them as authenticated.
"""

from rest_framework import status
from rest_framework.exceptions import APIException, ErrorDetail, NotFound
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


# Wave G (docs/specs/parere-ondata-g.md §0, G0-7): the capabilities of the four packages, the server
# side of the same names in apps/web-ui/src/capabilities.js. Their views declare
# ``permission_classes = [capability("quality.write")]``. The reads of the pomace and of the
# spreading are byproducts.read (STAFF), those of the e-invoices the fiscal documents' (STAFF); the
# training certificates of the HACCP name a person: ADMINS, whatever haccp.write says.
CAPABILITIES = {
    "quality.read": STAFF,  # samples, analyses, certificates, readings, the "a freddo", the deadlines
    "quality.write": STAFF,  # laboratories, panels, samples, analyses, manual readings, the tank's sign
    "byproducts.pomace": STAFF,  # pomace exits, inventories, the vegetation water movements
    "spreading.write": STAFF,  # plots, notices, the spreading register
    "einvoice.issue": STAFF,  # drafts, generation, sending, receipts
    "einvoice.void": ADMINS,  # a credit note (TD04) or the discard of a rejected e-invoice
    "haccp.write": STAFF,  # entries, non-conformities, compliance documents
    # WG-H: the training certificates, which name a person (reading, recording, voiding, the file)
    "haccp.training": ADMINS,
    # the PATCH of the new policy sections (G0-3), as views.policy_sections serves them (GET STAFF)
    "quality.policy": ADMINS,
    "spreading.policy": ADMINS,
    "einvoicing.policy": ADMINS,
    "haccp.policy": ADMINS,
    # Wave H (docs/specs/parere-ondata-h.md §0, H0-8): the registers and the operations are the STAFF's,
    # prices, members, settlements and devices the ADMINS'.
    # WH-P §1: olive intakes, bulk oil purchases and sales, purchase documents; payments to the suppliers
    "purchases.write": STAFF,
    "supplier_payments.write": STAFF,
    # contracts, their prices and grids, the approval of an intake's valuation
    "purchases.prices": ADMINS,
    # WH-C §2: the members' book (personal and economic data) and the settlements, advances, ristorni
    "cooperative.members": ADMINS,
    "cooperative.settlement": ADMINS,
    # WH-B §3: the calendars, slots and bookings of the office (the tablet reads them: CAPABILITY_READ),
    # and the check-in of a booking at the arrival
    "booking.manage": STAFF,
    "booking.checkin": QUEUE_OPERATORS,
    # WH-E §4: articles, texts, templates; printing the labels
    "labels.write": STAFF,
    "labels.print": STAFF,
    # WH-R §5: the counter sales (their void and refund follow the policy ``retail_void_roles``)
    "retail.sell": STAFF,
    # WH-I §6 (optional, read only): the plant's data, and its devices and tags
    "plant.read": STAFF,
    "plant.devices": ADMINS,
    # the PATCH of the wave H policy sections (H0-7; GET STAFF through views.policy_sections)
    "own_account.policy": ADMINS,
    "cooperative.policy": ADMINS,
    "booking.policy": ADMINS,
    "labels.policy": ADMINS,
    "retail.policy": ADMINS,
    "plant.policy": ADMINS,
}
# The roles that may also use the safe methods of a capability (``read`` of ``capability``): part of
# its definition, so the views and capabilities.js agree. Wave H: the tablet reads the bookings.
CAPABILITY_READ = {
    "booking.manage": (TABLET,),
}

# Wave H (H0-8, WH-I): the scope of the plant gateway's device token (``Authorization: Device``): it
# pushes the samples of the PLC, read only (``device_required(PLANT_SCOPE)``)
PLANT_SCOPE = "plant"


def capability(name, *, read=()):
    """The permission of the capability ``name`` (``CAPABILITIES``): its roles, plus ``read`` for
    the safe methods as in ``roles_required`` (by default the capability's ``CAPABILITY_READ``). An
    unknown name is a programming error."""
    if name not in CAPABILITIES:
        raise ValueError(f"{name!r} is not a capability of oilmill.permissions.CAPABILITIES")
    permission = roles_required(*CAPABILITIES[name], read=tuple(read) or CAPABILITY_READ.get(name, ()))
    permission.__name__ = f"Capability_{name.replace('.', '_')}"
    permission.capability = name
    return permission


def has_capability(user, name) -> bool:
    """Whether ``user`` holds the capability ``name`` (``CAPABILITIES``) for a write: the rows a view of a
    broader capability serves or takes only for the holders of a narrower one (WH-C fix round, M2 and M4:
    the members' settlements in WH-P's payments are ``cooperative.settlement``'s). A device or an
    anonymous user holds none. An unknown name is a programming error."""
    if name not in CAPABILITIES:
        raise ValueError(f"{name!r} is not a capability of oilmill.permissions.CAPABILITIES")
    return has_role(user, *CAPABILITIES[name])


def device_required(scope):
    """Only a field device (``Authorization: Device <key>``, oilmill.device_auth) whose token carries
    ``scope``: a session user is refused, whatever its role (the office records by hand through
    its own endpoints). Wave G, WG-Q: the temperature probes (``temperature``).
    ``authentication_classes = [DeviceTokenAuthentication]``, ``permission_classes =
    [device_required("temperature")]``."""

    class DeviceRequired(BasePermission):
        message = "Serve il token di un dispositivo abilitato a questa operazione."
        device_scope = scope

        def has_permission(self, request, view):
            from .models import DeviceToken

            token = getattr(request, "auth", None)
            return isinstance(token, DeviceToken) and scope in (token.scopes or [])

    DeviceRequired.__name__ = f"DeviceRequired_{scope}"
    return DeviceRequired


POLICY_ROLE_GROUPS = {"admins": ADMINS, "staff": STAFF}
DEFAULT_POLICY_GROUP = "admins"


def policy_groups(policy=None) -> dict:
    """``{field: "admins"|"staff"}`` of every configurable role field of the AdminPolicy
    (``AdminPolicy.ROLE_FIELDS``); a value outside the two groups reads as ``admins``. For
    ``/api/v1/me/`` (``policy_roles``) and the UI's ``can()``."""
    from .models import AdminPolicy

    policy = policy or AdminPolicy.get_current()
    groups = {}
    for field in AdminPolicy.ROLE_FIELDS:
        value = getattr(policy, field, None)
        groups[field] = value if value in POLICY_ROLE_GROUPS else DEFAULT_POLICY_GROUP
    return groups


def policy_role_set(field, policy=None) -> tuple:
    """The roles allowed by the configurable role field ``field`` now: ADMINS or STAFF."""
    return POLICY_ROLE_GROUPS[policy_groups(policy)[field]]


def policy_roles(field, *, read=()):
    """A permission whose roles come from the AdminPolicy (wave E, §1.3): the field ``field``
    (one of ``AdminPolicy.ROLE_FIELDS``) names ``admins`` or ``staff``, read at every request.
    ``read``: roles that may also use the safe methods, as in ``roles_required``.
    ``permission_classes = [policy_roles("oil_correction_roles")]``"""
    from .models import AdminPolicy

    if field not in AdminPolicy.ROLE_FIELDS:
        raise ValueError(f"{field!r} is not a configurable role field of AdminPolicy")

    class PolicyRoles(BasePermission):
        message = RolePermission.message
        policy_field = field

        def has_permission(self, request, view):
            role = user_role(request.user)
            if role is None:
                return False
            if request.method in SAFE_METHODS and role in read:
                return True
            return role in policy_role_set(field)

    PolicyRoles.__name__ = f"PolicyRoles_{field}"
    return PolicyRoles


def fields_require(roles, *fields, prefixes=(), message=None):
    """A write (any method but the safe ones) whose body names one of ``fields``, or a field
    starting with one of ``prefixes``, needs ``roles``; the other writes are left to the view's
    other permission classes. E.g. the retirement of a tank: ``permission_classes =
    [roles_required(*STAFF), fields_require(ADMINS, "retired_at")]``."""
    fields = tuple(fields)
    prefixes = tuple(prefixes)
    roles = tuple(roles)

    class FieldsRequire(BasePermission):
        def has_permission(self, request, view):
            if request.method in SAFE_METHODS:
                return True
            data = request.data if isinstance(request.data, dict) else {}
            named = any(field in data for field in fields) or any(str(key).startswith(prefixes) for key in data)
            if not named:
                return True
            return user_role(request.user) in roles

    FieldsRequire.message = message or RolePermission.message
    FieldsRequire.__name__ = f"FieldsRequire_{'_'.join(fields + prefixes)}"
    return FieldsRequire


SUPERUSER_ONLY = "Solo un superuser gestisce gli account superuser e il loro ruolo."


class ManagesAccounts(RolePermission):
    """The ADMINS manage the accounts of people; a superuser account, or the superuser role, only a
    superuser. The object is the target's UserProfile."""

    roles = ADMINS
    message = "Solo gli amministratori gestiscono gli utenti."

    def has_permission(self, request, view):
        if not super().has_permission(request, view):
            return False
        data = request.data if isinstance(request.data, dict) else {}
        if str(data.get("role") or "").strip() == SUPERUSER and user_role(request.user) != SUPERUSER:
            self.message, self.code = SUPERUSER_ONLY, "superuser_required"
            return False
        return True

    def has_object_permission(self, request, view, obj):
        if obj.role == SUPERUSER and user_role(request.user) != SUPERUSER:
            self.message, self.code = SUPERUSER_ONLY, "superuser_required"
            return False
        return True


def roles_or_device(*roles, message=None):
    """``roles``, or a device token for the safe methods only (its scope is ``device_scope``'s)."""

    class RolesOrDevice(BasePermission):
        def has_permission(self, request, view):
            from .models import DeviceToken

            if isinstance(getattr(request, "auth", None), DeviceToken):
                return request.method in SAFE_METHODS
            return user_role(request.user) in roles

    RolesOrDevice.message = message or RolePermission.message
    RolesOrDevice.roles = tuple(roles)
    return RolesOrDevice


def public_read(*roles):
    """Anyone may read (the view returns a public payload to anonymous users); writes need
    ``roles``. ``permission_classes = [public_read(*ADMINS)]``"""

    class PublicRead(RolePermission):
        def has_permission(self, request, view):
            return request.method in SAFE_METHODS or super().has_permission(request, view)

    PublicRead.roles = tuple(roles)
    return PublicRead


PORTAL_KEY_HEADER = "X-Portal-Key"


class PortalKeyMissing(APIException):
    """401 ``{"detail", "pin_required": true}``: the portal asks for the receipt PIN again."""

    status_code = status.HTTP_401_UNAUTHORIZED
    default_code = "pin_required"
    default_detail = "Inserisci il PIN della ricevuta."
    # a 401 names its scheme; browsers prompt only for Basic/Digest, never for this one
    auth_header = 'Portal-Key realm="portal"'

    def __init__(self):
        super().__init__()
        self.detail = {"detail": ErrorDetail(self.default_detail, code=self.default_code), "pin_required": True}


class PortalLinkGone(APIException):
    """410: the link was revoked, or expired with its partita (PublicLink.is_valid), as the
    public link pages answer."""

    status_code = status.HTTP_410_GONE
    default_code = "link_gone"
    default_detail = "Link scaduto o revocato."


class PortalKeyRequired(BasePermission):
    """Customer portal (F5): public, but the request carries ``X-Portal-Key``, the key that
    services.pins gave for a correct PIN of the link named by the URL's ``token``. No user is
    needed (anonymous customers); the key is the credential. Unknown token: 404; revoked or
    expired link: 410, whatever the key (a key outlives a revocation by up to its 30 minutes);
    missing, altered, expired or superseded key: 401 ``{"detail", "pin_required": true}``. The
    link is left on ``request.portal_link`` for the view."""

    def has_permission(self, request, view):
        from .models import PublicLink
        from .services.pins import verify_portal_key

        token = (getattr(view, "kwargs", None) or {}).get("token")
        link = PublicLink.objects.select_related("weighing__queue_ticket").filter(token=token).first() if token else None
        if link is None:
            raise NotFound("Link non trovato.")
        if not link.is_valid():
            raise PortalLinkGone()
        if not verify_portal_key(link, request.headers.get(PORTAL_KEY_HEADER)):
            raise PortalKeyMissing()
        request.portal_link = link
        return True


# Wave H (WH-B, docs/specs/parere-ondata-h.md §3.2 point 7): the public pages of the booking. No user
# is needed (anonymous visitors); the credential of a booking's own pages is its management token.


class BookingDisabled(NotFound):
    """404 ``booking_disabled``: the online booking is off (``AdminPolicy.booking_enabled``)."""

    default_code = "booking_disabled"
    default_detail = "La prenotazione online non è attiva."


class BookingEnabled(BasePermission):
    """The public booking pages (information, availability, request, the contact's code): only while
    ``AdminPolicy.booking_enabled`` is on, else 404 ``booking_disabled`` whatever the request."""

    def has_permission(self, request, view):
        from .models import AdminPolicy

        if not AdminPolicy.get_current().booking_enabled:
            raise BookingDisabled()
        return True


class BookingTokenRequired(BasePermission):
    """A booking's own public pages: the URL's ``token`` is the management token of an existing booking
    (only its SHA-256 is stored); unknown, or anonymised: 404 ``not_found``. The booking is left on
    ``request.booking`` for the view."""

    def has_permission(self, request, view):
        from .models import Booking
        from .services.booking import token_hash

        token = (getattr(view, "kwargs", None) or {}).get("token")
        booking = Booking.objects.filter(token_hash=token_hash(token)).select_related("slot__line").first() if token else None
        if booking is None:
            raise NotFound("Prenotazione non trovata.")
        request.booking = booking
        return True
