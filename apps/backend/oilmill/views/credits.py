"""WP-PAG+ADM-5, credits, payments and fiscal documents
(docs/specs/amministrazione-sian-pacchetti.md §5.4, fase-2-pagamenti-e-limiti.md §2.9).

Paths: /credits/[{id}/], /customers/{id}/account/, /payments/[{id}/void|allocations|fiscal-document/],
/fiscal-documents/[{id}/void|credits/], /credits/cash-summary/, /admin-policy/credits/.
/credits/remind/ is in views/reminders.py, /regulatory-thresholds/ in views/compliance.py.

PLACEHOLDER written by E0. Included by config/urls.py under /api/v1/ before the router
(FEATURE_URL_MODULES): paths here are relative to it and must not overlap those of another
module. Permissions are declarative (oilmill.permissions: ``roles_required``,
``policy_roles``); the logic stays in services.credits. Empty until WP-PAG+ADM-5 adds its views.
"""

urlpatterns = []
