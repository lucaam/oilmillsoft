"""WH-C, the cooperative: the members' book and shares, the commitments, the contributions, the
settlements with their advances, the ristorni, the mutual prevalence (docs/specs/parere-ondata-h.md §2).

PLACEHOLDER written by H0 (**owner: WH-C**). Included by config/urls.py under /api/v1/ before the
router (FEATURE_URL_MODULES): paths here are relative to it and must not overlap those of another
module (suggested prefix: ``cooperative/``). Permissions are declarative (oilmill.permissions:
``capability("cooperative.members")`` and ``"cooperative.settlement"``, both ADMINS: the members'
book holds personal and economic data, never in the portal, the events or the audit). H0 mounts only
the policy section:

- ``admin-policy/cooperative/`` GET (STAFF), PATCH (ADMINS, ``cooperative.policy``):
  ``cooperative_mode`` (``off``), ``member_delivery_default`` (``contribution``),
  ``share_nominal_value``, ``share_value_min``, ``share_value_max`` (null: no statute value seeded;
  the minimum not above the maximum, the nominal value not above the maximum), ``advance_max_ratio``
  (0.80), ``member_invoice_mode`` (``cooperative_issues``), ``ristorno_withholding`` (``off``),
  ``prevalence_warning_ratio`` (0.50).
"""

from django.urls import path

from .policy_sections import section_view

urlpatterns = [
    path("admin-policy/cooperative/", section_view("cooperative").as_view(), name="admin-policy-cooperative"),
]
