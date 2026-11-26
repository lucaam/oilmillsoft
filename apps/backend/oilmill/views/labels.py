"""WH-E, the finished product and its labels: articles, category and origin texts, templates, prints,
the lots of the mill and their stock (docs/specs/parere-ondata-h.md §4).

PLACEHOLDER written by H0 (**owner: WH-E**). Included by config/urls.py under /api/v1/ before the
router (FEATURE_URL_MODULES): paths here are relative to it and must not overlap those of another
module (suggested prefixes: ``labels/``, ``articles/``, ``finished-goods/``). Permissions are
declarative (oilmill.permissions: ``capability("labels.write")`` and ``"labels.print"``); the logic
stays in services.finished_goods and WH-E's label service. H0 mounts only the policy section:

- ``admin-policy/labels/`` GET (STAFF), PATCH (ADMINS, ``labels.policy``): ``tmc_default_months``
  (18, the practice, not a legal limit), ``tmc_warning_months`` (24, not before the proposed one),
  ``third_party_label_mode`` (``lot_only``).
"""

from django.urls import path

from .policy_sections import section_view

urlpatterns = [
    path("admin-policy/labels/", section_view("labels").as_view(), name="admin-policy-labels"),
]
