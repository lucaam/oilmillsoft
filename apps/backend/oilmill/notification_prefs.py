"""Notification types and the choice a new account starts with, per role.

Every new account gets these (``signals.create_user_profile``, user management, seeding):
an empty list means "the user switched every notification off", so a profile created empty
used to receive no toast at all until someone changed the preferences by hand.

Two families (the mirror of apps/web-ui/src/notifications/notificationTypes.js):

- ``OPERATIONS_TYPES``: the events of the ``operations`` and ``customers`` sockets, for every
  role that may open them;
- ``STAFF_TYPES`` (wave E, docs/specs/amministrazione-sian-pacchetti.md §7.3): the events of
  the ``staff`` socket (``services.staff_alerts``), on by default for the STAFF roles only and
  never delivered to anyone else (no socket, no push: ``push_notifications.send_staff_push``).

``PATCH /api/v1/me/`` keeps the types of the user's role (``types_for``: the staff ones only for
the STAFF) and drops the rest.
"""

from .models import UserProfile

OPERATIONS_TYPES = [
    "customer.created",
    "customer.updated",
    "weighing.created",
    "weighing.updated",
    "queue.created",
    "queue.updated",
]

# Toasts (and, with AdminPolicy.push_staff_events, pushes) of the office. The synchronisation
# events (compliance.updated, stock.updated, credit.updated, reconciliation.updated, ...) only
# refresh the pages: they are no type and never a toast.
STAFF_TYPES = [
    "credit.overdue",
    "payment.recorded",
    "pickup.open_balance",
    "oil_correction.requested",
    "oil_correction.decided",
    "oil_correction.reminder",
    "compliance.override",
    "reconciliation.digest",
    "sian.due",
    "portal.locked",  # a receipt link locked by wrong PINs or birth dates (wave E integration, migration 0070)
    "oil_correction.threshold_crossed",  # a correction across the fascicolo threshold (domain review A3, migration 0074)
    # the compliance documents of the HACCP expired or expiring, from the morning digest (WG-H, migration 0103)
    "haccp.document_expired",
    "haccp.document_expiring",
    # a booking waiting for the office's confirmation (WH-B, migration 0120)
    "booking.requested",
]

NOTIFICATION_TYPES = OPERATIONS_TYPES + STAFF_TYPES

STAFF_ROLES = (UserProfile.ROLE_SUPERUSER, UserProfile.ROLE_ADMIN, UserProfile.ROLE_OFFICE)

DEFAULT_PREFERENCES = {
    UserProfile.ROLE_SUPERUSER: NOTIFICATION_TYPES,
    UserProfile.ROLE_ADMIN: NOTIFICATION_TYPES,
    UserProfile.ROLE_OFFICE: NOTIFICATION_TYPES,
    UserProfile.ROLE_TABLET: ["customer.created", "weighing.created", "weighing.updated"],
    UserProfile.ROLE_FORKLIFT: ["weighing.created", "weighing.updated"],
    # a viewer cannot open customers: a "new customer" toast would lead nowhere
    UserProfile.ROLE_VIEWER: [],
}


def types_for(role):
    """The types ``role`` may receive: the staff ones only for the STAFF roles."""
    return list(NOTIFICATION_TYPES if role in STAFF_ROLES else OPERATIONS_TYPES)


def default_preferences_for(role):
    return list(DEFAULT_PREFERENCES.get(role, OPERATIONS_TYPES))
