"""WP-NOT, staff notifications and manual reminders (docs/specs/amministrazione-sian-pacchetti.md §7.4).

Paths: /credits/remind/[preview/], /credits/{id}/reminders/, /staff-alerts/summary/,
/admin-policy/notifications/.

PLACEHOLDER written by E0. Included by config/urls.py under /api/v1/ before the router
(FEATURE_URL_MODULES): paths here are relative to it and must not overlap those of another
module. Permissions are declarative (oilmill.permissions: ``roles_required``,
``policy_roles``); the logic stays in services.staff_alerts and services.notices. Empty until
WP-NOT adds its views.
"""

urlpatterns = []
