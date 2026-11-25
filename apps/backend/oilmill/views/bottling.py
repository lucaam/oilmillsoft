"""ADM-3, bottling on request, lots and delivery notes (docs/specs/amministrazione-sian-pacchetti.md
§8.4).

Paths: /packaging-formats/[{id}/], /bottling/orders/[{id}/][cancel/|runs/|close/],
/bottling/runs/{id}/reverse/, /bottling/lots/, /delivery-notes/[{id}/][pdf/|void/],
/admin-policy/bottling/.

PLACEHOLDER written by F0. Included by config/urls.py under /api/v1/ before the router
(FEATURE_URL_MODULES): paths here are relative to it and must not overlap those of another
module. Permissions are declarative (oilmill.permissions: ``roles_required``, ``policy_roles``,
e.g. ``policy_roles("stock_adjustment_roles")`` for the reversal of a run); the logic stays in
services.bottling and services.delivery_notes. Empty until ADM-3 adds its views.
"""

urlpatterns = []
