"""F6+ADM-2, stock per tank and owner (docs/specs/amministrazione-sian-pacchetti.md §4.4).

Paths: /stock/withdrawals/, /stock/transfers/, /stock/losses/, /stock/opening-balances/,
/customers/{id}/stock-statement/, /milling-batches/{id}/destination/, /admin-policy/stock/.
The tanks and their movements are in views/tanks.py.

PLACEHOLDER written by E0. Included by config/urls.py under /api/v1/ before the router
(FEATURE_URL_MODULES): paths here are relative to it and must not overlap those of another
module. Permissions are declarative (oilmill.permissions: ``roles_required``,
``policy_roles``); the logic stays in services.stock. Empty until F6+ADM-2 adds its views.
"""

urlpatterns = []
