"""ADM-4, the SIAN register: drafts, review, confirmation, export (docs/specs/amministrazione-sian-
pacchetti.md §9.4).

Paths: /sian/operations/[{id}/][unconfirm/|discard/|rettifica/], /sian/operations/check/,
/sian/operations/confirm/, /sian/operations/manual/, /sian/operations/rebuild/,
/sian/submissions/[{id}/][file/|uploaded/|outcome/], /sian/codes/[{id}/], /sian/deadlines/,
/customers/{id}/sian-subject/, /admin-policy/sian/.

PLACEHOLDER written by F0. Included by config/urls.py under /api/v1/ before the router
(FEATURE_URL_MODULES): paths here are relative to it and must not overlap those of another
module. Permissions are declarative (oilmill.permissions: ``roles_required``,
``policy_roles("sian_confirm_roles")``); the logic stays in services/sian/** and
services.sian_hooks. The file of a submission is served with ``Cache-Control: no-store``, never
from MEDIA. Empty until ADM-4 adds its views.
"""

urlpatterns = []
