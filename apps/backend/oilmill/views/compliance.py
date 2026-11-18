"""ADM-1, customer position, self-use threshold and oil corrections
(docs/specs/amministrazione-sian-pacchetti.md §3.4).

Paths: /compliance/self-use/[export.csv], /customers/{id}/compliance/,
/weighings/{id}/customer-document/, /milling-batches/{id}/oil-corrections/,
/oil-corrections/[{id}/approve|reject|cancel/], /admin-policy/compliance/,
/compliance/campaigns/{id}/, /regulatory-thresholds/[{id}/].

PLACEHOLDER written by E0. Included by config/urls.py under /api/v1/ before the router
(FEATURE_URL_MODULES): paths here are relative to it and must not overlap those of another
module. Permissions are declarative (oilmill.permissions: ``roles_required``,
``policy_roles``); the logic stays in services.compliance. Empty until ADM-1 adds its views.
"""

urlpatterns = []
