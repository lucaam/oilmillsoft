"""WH-R, the counter: sales of the mill's finished product with the cash register (RT), returns, the
daily close (docs/specs/parere-ondata-h.md §5).

PLACEHOLDER written by H0 (**owner: WH-R**). Included by config/urls.py under /api/v1/ before the
router (FEATURE_URL_MODULES): paths here are relative to it and must not overlap those of another
module (suggested prefix: ``retail/``). Permissions are declarative (oilmill.permissions:
``capability("retail.sell")``; the void and the refund ``policy_roles("retail_void_roles")``); the
document of the till goes through services.einvoicing.rt (``record`` and its ``retail_branch``). H0
mounts only the policy section:

- ``admin-policy/retail/`` GET (STAFF), PATCH (ADMINS, ``retail.policy``):
  ``retail_require_rt_document`` (``require``), ``retail_s0_period`` (``weekly``),
  ``retail_return_restock`` (false), ``retail_bulk_sale`` (``confirm``), ``retail_void_roles``
  (``admins``).
"""

from django.urls import path

from .policy_sections import section_view

urlpatterns = [
    path("admin-policy/retail/", section_view("retail").as_view(), name="admin-policy-retail"),
]
