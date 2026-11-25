"""WG-Q, quality: laboratories and panels, samples, analyses and their certificates, the
classification resting on an analysis, the temperature readings of the millings and the "a
freddo", the tank's sign and the classification deadlines (docs/specs/parere-ondata-g.md §1).

PLACEHOLDER written by G0. Included by config/urls.py under /api/v1/ before the router
(FEATURE_URL_MODULES): paths here are relative to it and must not overlap those of another module.
Permissions are declarative (oilmill.permissions: ``capability("quality.read")``,
``capability("quality.write")``; the probes with ``Authorization: Device`` as the scale); the logic
stays in services.quality; the certificates are served by a ``views.archive.ProtectedFileView``
(STAFF, ``no-store``). G0 mounts only the policy section:

- ``admin-policy/quality/`` GET (STAFF), PATCH (ADMINS): ``classification_analysis_required``
  (``block``), ``classification_analysis_required_lampante`` (``confirm``),
  ``analysis_sample_after_last_load`` (``block``), ``analysis_max_age_days`` (60),
  ``lab_accreditation_check`` and ``panel_recognition_check`` (``confirm``), ``cold_flag_mode``
  (``suggest``), ``quality_document_retention_years`` (5), the cold declaration
  (``cold_declaration_submitted_on``, ``cold_declaration_ref``, ``cold_declaration_withdrawn_on``).
"""

from django.urls import path

from .policy_sections import section_view

urlpatterns = [
    path("admin-policy/quality/", section_view("quality").as_view(), name="admin-policy-quality"),
]
