"""WH-B, the online booking: calendars per line, slots, bookings with the contact's verification, the
check-in at the arrival (docs/specs/parere-ondata-h.md §3).

PLACEHOLDER written by H0 (**owner: WH-B**). Included by config/urls.py under /api/v1/ before the
router (FEATURE_URL_MODULES): paths here are relative to it and must not overlap those of another
module (suggested prefixes: ``booking/`` for the office, ``public/booking/`` for the public pages,
whose payloads are allow-listed in ``public_payloads``). Permissions are declarative
(oilmill.permissions: ``capability("booking.manage")``, STAFF with the tablet reading,
``capability("booking.checkin")``, STAFF and tablet; the public endpoints with a permission class of
the booking's token, as ``PortalKeyRequired``, never ``AllowAny``). H0 mounts only the policy section:

- ``admin-policy/booking/`` GET (STAFF), PATCH (ADMINS, ``booking.policy``): ``booking_enabled``
  (false), ``booking_confirmation`` (``verify_contact``; ``manual`` without a channel),
  ``booking_capacity_ratio`` (0.80), ``booking_window_days`` (14), ``booking_cutoff_hours`` (12),
  ``booking_cancel_cutoff_hours`` (6), ``booking_no_show_limit`` (2), ``booking_queue_priority``
  (``none``), ``booking_overbooking_ratio`` (1.00), ``booking_retention_days`` (90).
"""

from django.urls import path

from .policy_sections import section_view

urlpatterns = [
    path("admin-policy/booking/", section_view("booking").as_view(), name="admin-policy-booking"),
]
