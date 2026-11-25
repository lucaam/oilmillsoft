"""WG-H, light HACCP: the registers and their entries, the non-conformities with their corrective
actions, the compliance documents and their expiries (docs/specs/parere-ondata-g.md §4).

PLACEHOLDER written by G0. Included by config/urls.py under /api/v1/ before the router
(FEATURE_URL_MODULES): paths here are relative to it and must not overlap those of another module
(suggested prefix: ``haccp/``). Permissions are declarative (oilmill.permissions:
``capability("haccp.write")``; the training certificates, which name a person, for the ADMINS
only); the logic stays in services.haccp; the attachments are served by a
``views.archive.ProtectedFileView``. G0 mounts only the policy section:

- ``admin-policy/haccp/`` GET (STAFF), PATCH (ADMINS): ``haccp_retention_years`` (5) and
  ``haccp_expiry_warning_days`` (30).
"""

from django.urls import path

from .policy_sections import section_view

urlpatterns = [
    path("admin-policy/haccp/", section_view("haccp").as_view(), name="admin-policy-haccp"),
]
