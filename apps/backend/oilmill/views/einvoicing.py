"""WG-F, e-invoicing: the FatturaPA drafts, their generation with the number of the series, the XML,
the manual sending, the SdI receipts, the credit notes; the commercial documents of the cash
register through the RT abstraction (docs/specs/parere-ondata-g.md §3).

PLACEHOLDER written by G0. Included by config/urls.py under /api/v1/ before the router
(FEATURE_URL_MODULES): paths here are relative to it and must not overlap those of another module
(suggested prefix: ``einvoices/``). Permissions are declarative (oilmill.permissions:
``capability("einvoice.issue")``, ``capability("einvoice.void")``); the logic stays in
services/einvoicing; the XML and the receipts are served by a ``views.archive.ProtectedFileView``
(STAFF, ``no-store``). G0 mounts only the policy section:

- ``admin-policy/einvoicing/`` GET (STAFF), PATCH (ADMINS): ``einvoice_adapter``
  (``manual_xml_v1``), ``rt_adapter`` (``manual``), ``einvoice_retention_years`` (10),
  ``bollo_charged_to_customer`` (false).
"""

from django.urls import path

from .policy_sections import section_view

urlpatterns = [
    path("admin-policy/einvoicing/", section_view("einvoicing").as_view(), name="admin-policy-einvoicing"),
]
