"""WH-P, the own account (conto proprio): olive intakes, contracts and prices, bulk oil purchases and
sales, purchase documents, payments to the suppliers (docs/specs/parere-ondata-h.md §1).

PLACEHOLDER written by H0 (**owner: WH-P**). Included by config/urls.py under /api/v1/ before the
router (FEATURE_URL_MODULES): paths here are relative to it and must not overlap those of another
module (suggested prefixes: ``purchases/``, ``supplier-payments/``). Permissions are declarative
(oilmill.permissions: ``capability("purchases.write")``, ``"purchases.prices"``,
``"supplier_payments.write"``; the void of a supplier payment ``policy_roles(
"supplier_payment_void_roles")``); the logic stays in services.purchases; the signed contracts and the
suppliers' documents are served by a ``views.archive.ProtectedFileView``. H0 mounts only the policy
section:

- ``admin-policy/own_account/`` GET (STAFF), PATCH (ADMINS, ``own_account.policy``):
  ``own_milling_pooling`` (``per_supplier``), ``own_milling_codes`` (``b3``), ``a1_aggregation``
  (``per_weighing``), ``purchase_contract_required`` (``confirm``), ``perishable_olives`` (true),
  ``bulk_sale_unclassified`` (``block``), ``bulk_sale_invoice_mode`` (``ask``),
  ``self_invoice_deferred`` (``off``), ``einvoice_ali_comp`` (``off``),
  ``supplier_payment_due_warning_days`` (5, 1-60), ``supplier_payment_void_roles`` (``admins``).
"""

from django.urls import path

from .policy_sections import section_view

urlpatterns = [
    path("admin-policy/own_account/", section_view("own_account").as_view(), name="admin-policy-own-account"),
]
