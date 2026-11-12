"""Notification types and the choice a new account starts with, per role.

Every new account gets these (``signals.create_user_profile``, user management, seeding):
an empty list means "the user switched every notification off", so a profile created empty
used to receive no toast at all until someone changed the preferences by hand.
"""

from .models import UserProfile

NOTIFICATION_TYPES = [
    "customer.created",
    "customer.updated",
    "weighing.created",
    "weighing.updated",
    "queue.created",
    "queue.updated",
]

DEFAULT_PREFERENCES = {
    UserProfile.ROLE_SUPERUSER: NOTIFICATION_TYPES,
    UserProfile.ROLE_ADMIN: NOTIFICATION_TYPES,
    UserProfile.ROLE_OFFICE: NOTIFICATION_TYPES,
    UserProfile.ROLE_TABLET: ["customer.created", "weighing.created", "weighing.updated"],
    UserProfile.ROLE_FORKLIFT: ["weighing.created", "weighing.updated"],
    # a viewer cannot open customers: a "new customer" toast would lead nowhere
    UserProfile.ROLE_VIEWER: [],
}


def default_preferences_for(role):
    return list(DEFAULT_PREFERENCES.get(role, NOTIFICATION_TYPES))
