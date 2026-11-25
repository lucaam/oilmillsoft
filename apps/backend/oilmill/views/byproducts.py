"""ADM-6, by-products: the olive pit in bags, its stock and its sales (docs/specs/
amministrazione-sian-pacchetti.md §10.4).

Paths: /byproducts/[{id}/], /byproducts/{id}/movements/, /byproducts/movements/{id}/reverse/,
/byproducts/price/, /byproducts/sales/[{id}/][fiscal-document/|void/].

PLACEHOLDER written by F0. Included by config/urls.py under /api/v1/ before the router
(FEATURE_URL_MODULES): paths here are relative to it and must not overlap those of another
module. Permissions are declarative (oilmill.permissions: ``roles_required``,
``policy_roles("stock_adjustment_roles")`` for the adjustments and reversals); the logic stays
in services.byproducts. Empty until ADM-6 adds its views.
"""

urlpatterns = []
