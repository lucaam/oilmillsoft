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

from .device_auth import device_has_scope
from .errors import DomainError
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
    from .services.profiles import _get_or_create_profile  # local import: avoid a cycle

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


# The server side of the same names in apps/web-ui/src/capabilities.js; the views declare
# ``permission_classes = [capability("quality.write")]``.
CAPABILITIES = {
    "quality.read": STAFF,  # samples, analyses, certificates, readings, the "a freddo", the deadlines
    "quality.write": STAFF,  # laboratories, panels, samples, analyses, manual readings, the tank's sign
    "byproducts.pomace": STAFF,  # pomace exits, inventories, the vegetation water movements
    "spreading.write": STAFF,  # plots, notices, the spreading register
    "einvoice.issue": STAFF,  # drafts, generation, sending, receipts
    "einvoice.void": ADMINS,  # a credit note (TD04) or the discard of a rejected e-invoice
    "haccp.write": STAFF,  # entries, non-conformities, compliance documents
    # the training certificates name a person: ADMINS, whatever haccp.write says
    "haccp.training": ADMINS,
    # the PATCH of the policy sections (views.policy_sections, GET STAFF)
    "quality.policy": ADMINS,
    "spreading.policy": ADMINS,
    "einvoicing.policy": ADMINS,
    "haccp.policy": ADMINS,
    # the registers and the operations are the STAFF's; prices, members, settlements and devices the ADMINS'
    # olive intakes, bulk oil purchases and sales, purchase documents; payments to the suppliers
    "purchases.write": STAFF,
    "supplier_payments.write": STAFF,
    # contracts, their prices and grids, the approval of an intake's valuation
    "purchases.prices": ADMINS,
    # the members' book (personal and economic data) and the settlements, advances, ristorni
    "cooperative.members": ADMINS,
    "cooperative.settlement": ADMINS,
    # the calendars, slots and bookings of the office (the tablet reads them: CAPABILITY_READ),
    # and the check-in of a booking at the arrival
    "booking.manage": STAFF,
    "booking.checkin": QUEUE_OPERATORS,
    # articles, texts, templates; printing the labels
    "labels.write": STAFF,
    "labels.print": STAFF,
    # the counter sales (their void and refund follow the policy ``retail_void_roles``)
    "retail.sell": STAFF,
    # the plant's data, and its devices and tags (read only; no endpoint uses them)
    "plant.read": STAFF,
    "plant.devices": ADMINS,
    # the PATCH of the other policy sections (GET STAFF through views.policy_sections)
    "own_account.policy": ADMINS,
    "cooperative.policy": ADMINS,
    "booking.policy": ADMINS,
    "labels.policy": ADMINS,
    "retail.policy": ADMINS,
    "plant.policy": ADMINS,
    # web push on this device (subscription, test push), and the roles push_notifications sends to:
    # never the viewer
    "notifications.push": STAFF + (TABLET, FORKLIFT),
}
# The roles that may also use the safe methods of a capability (``read`` of ``capability``): part of
# its definition, so the views and capabilities.js agree.
CAPABILITY_READ = {
    "booking.manage": (TABLET,),
}

# The scope of the plant gateway's device token (``Authorization: Device``, ``device_required(PLANT_SCOPE)``)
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


class PushRoles(RolePermission):
    """Web push: subscribing and the test push need ``notifications.push``. Every role may read
    whether push is on (GET) and remove its own subscriptions (DELETE): a viewer learns that it
    receives none and can drop a row it subscribed before."""

    roles = CAPABILITIES["notifications.push"]
    read_roles = (VIEWER,)

    def has_permission(self, request, view):
        if request.method == "DELETE":
            return user_role(request.user) is not None
        return super().has_permission(request, view)


def has_capability(user, name) -> bool:
    """Whether ``user`` holds the capability ``name`` for a write: for the rows of a broader view that
    only a narrower capability may see (the members' settlements among the payments). Devices and
    anonymous users hold none; an unknown name is a programming error."""
    if name not in CAPABILITIES:
        raise ValueError(f"{name!r} is not a capability of oilmill.permissions.CAPABILITIES")
    return has_role(user, *CAPABILITIES[name])


def device_required(scope):
    """Only a field device (``Authorization: Device <key>``, oilmill.device_auth) whose token carries
    ``scope``: a session user is refused, whatever its role (the office records by hand through
    its own endpoints)."""

    class DeviceRequired(BasePermission):
        message = "Serve il token di un dispositivo abilitato a questa operazione."
        device_scope = scope

        def has_permission(self, request, view):
            return device_has_scope(request, scope)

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


def has_policy_role(user, field) -> bool:
    """Whether ``user`` is among the roles of the policy field ``field`` now, as ``policy_roles``: for a
    refusal that depends on a row the service reads under its lock."""
    return user_role(user) in policy_role_set(field)


def policy_roles(field, *, read=()):
    """A permission whose roles come from the AdminPolicy: the field ``field`` (one of
    ``AdminPolicy.ROLE_FIELDS``) names ``admins`` or ``staff``, read at every request. ``read``: roles
    that may also use the safe methods, as in ``roles_required``."""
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


def device_scope_or_roles(scope, *roles, message=None, safe_only=False, device_message=None):
    """A device token carrying ``scope`` (``Authorization: Device``), or a session of one of ``roles``.
    ``safe_only``: the device only reads. ``device_message``: the refusal of a device without ``scope``
    (default ``message``)."""
    refusal = message or RolePermission.message

    class DeviceScopeOrRoles(BasePermission):
        message = refusal

        def has_permission(self, request, view):
            from .models import DeviceToken

            if isinstance(getattr(request, "auth", None), DeviceToken):
                if not device_has_scope(request, scope):
                    self.message = device_message or refusal
                    return False
                return not safe_only or request.method in SAFE_METHODS
            return user_role(request.user) in roles

    DeviceScopeOrRoles.device_scope = scope
    DeviceScopeOrRoles.roles = tuple(roles)
    if safe_only:
        DeviceScopeOrRoles.device_safe_only = True
    DeviceScopeOrRoles.__name__ = f"DeviceScopeOrRoles_{scope}"
    return DeviceScopeOrRoles


class ForkliftSetsNoPrices(BasePermission):
    """The forklift records weights, the prices are the office's: its write naming ``applied_price_per_kg`` is
    refused, but for an empty price on a create (POST), which takes the list's."""

    def has_permission(self, request, view):
        if request.method in SAFE_METHODS or user_role(request.user) != FORKLIFT:
            return True
        data = request.data if isinstance(request.data, dict) else {}
        if "applied_price_per_kg" not in data:
            return True
        if request.method == "POST" and data.get("applied_price_per_kg") in (None, ""):
            return True
        raise DomainError(status.HTTP_403_FORBIDDEN, "permission_denied", "Il mulettista non imposta i prezzi.",
                          field="applied_price_per_kg")


class OfficeUndoesWeighings(BasePermission):
    """Deleting a weighing and withdrawing its validation are the office's: the forklift records
    weighings, never takes them back. Checked on the object, after its lookup: an id not found
    stays a 404."""

    roles = STAFF
    details = {"destroy": "Solo l'ufficio può eliminare una pesata.",
               "invalidate_weighing": "Solo l'ufficio può annullare una validazione."}

    def has_object_permission(self, request, view, obj):
        if user_role(request.user) in self.roles:
            return True
        raise DomainError(status.HTTP_403_FORBIDDEN, "forbidden", self.details[view.action])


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
    """Customer portal: public, but the request carries ``X-Portal-Key``, the key that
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


class DisplayTokenRequired(BasePermission):
    """The page of the TV's QR: public, the credential is the URL's ``token`` that services.portal
    signed for a partita on the TV. A token not signed here: 404; a partita that left the TV: 410.
    The partita is left on ``request.display_ticket`` for the view."""

    def has_permission(self, request, view):
        from .services.portal import DISPLAY_STATUSES, display_ticket

        ticket = display_ticket((getattr(view, "kwargs", None) or {}).get("token"))
        if ticket is None:
            raise NotFound("Link non trovato.")
        if ticket.status not in DISPLAY_STATUSES:
            raise PortalLinkGone()
        request.display_ticket = ticket
        return True


# The public pages of the booking: no user is needed (anonymous visitors); the credential of a
# booking's own pages is its management token.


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
