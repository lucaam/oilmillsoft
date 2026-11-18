"""WP-PAG+ADM-5, reconciliation per partita (docs/specs/amministrazione-sian-pacchetti.md §5.4).

Paths: /reconciliation/partite/[export.csv], /reconciliation/items/[{id}/close/],
/reconciliation/scan/.

PLACEHOLDER written by E0. Included by config/urls.py under /api/v1/ before the router
(FEATURE_URL_MODULES): paths here are relative to it and must not overlap those of another
module. Permissions are declarative (oilmill.permissions: ``roles_required``,
``policy_roles``); the logic stays in services.reconciliation. Empty until WP-PAG+ADM-5 adds
its views.
"""

urlpatterns = []
