"""WH-I (optional), the integration of the plant, read only: devices, tags, samples and the summaries
per milling (docs/specs/parere-ondata-h.md §6). The backend never opens a connection to a PLC and
never writes to one.

PLACEHOLDER written by H0 (**owner: WH-I**). Included by config/urls.py under /api/v1/ before the
router (FEATURE_URL_MODULES): paths here are relative to it and must not overlap those of another
module (suggested prefix: ``plant/``). Permissions are declarative (oilmill.permissions:
``capability("plant.read")`` and ``"plant.devices"``; the gateway's ingest
``device_required(PLANT_SCOPE)``, a session user refused). H0 mounts only the policy section:

- ``admin-policy/plant/`` GET (STAFF), PATCH (ADMINS, ``plant.policy``): ``plant_ingest_enabled``
  (false), ``plant_temperature_interval_seconds`` (60, 10-3600), ``plant_sample_retention_days``
  (30, 1-365), ``plant_oil_mismatch_percent`` (5.00).
"""

from django.urls import path

from .policy_sections import section_view

urlpatterns = [
    path("admin-policy/plant/", section_view("plant").as_view(), name="admin-policy-plant"),
]
