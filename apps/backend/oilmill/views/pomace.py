"""WG-S, by-products: the pomace (theoretical production, exits with their SIAN drafts, inventories),
the vegetation water (containers, production, storage age) and the spreading (rule sets, plots,
notices, register), in the by-products page next to the olive pit (docs/specs/parere-ondata-g.md
§2; the orchestrator's decision of 25/11/2026).

PLACEHOLDER written by G0. Included by config/urls.py under /api/v1/ before the router
(FEATURE_URL_MODULES): paths here are relative to it and must not overlap those of another module,
views/byproducts.py's ``byproducts/...`` included (suggested prefixes: ``pomace/``,
``vegetation-water/``, ``spreading/``). Permissions are declarative (oilmill.permissions:
``capability("byproducts.pomace")``, ``capability("spreading.write")``, reads ``byproducts.read``
STAFF); the logic stays in services.pomace and services.spreading; the technical reports and FIR
are served by a ``views.archive.ProtectedFileView``. The plots' cadastre and holders are for the
STAFF only. G0 mounts only the policy section (the pomace fields are in ``byproducts``, served by
views/byproducts.py):

- ``admin-policy/spreading/`` GET (STAFF), PATCH (ADMINS): ``spreading_region`` (no default: the
  spreading is off; a region with a SpreadingRuleSet, ``national`` or ``campania`` as seeded) and
  ``av_storage_warning_days`` (25).
"""

from django.urls import path

from .policy_sections import section_view

urlpatterns = [
    path("admin-policy/spreading/", section_view("spreading").as_view(), name="admin-policy-spreading"),
]
