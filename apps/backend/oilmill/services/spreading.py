"""The spreading of the vegetation water and of the wet pomace (WG-S, wave G;
docs/specs/parere-ondata-g.md §2.3; L. 574/1996).

PLACEHOLDER written by G0 with the final signatures and a neutral behaviour. The schema is in
place (migration 0090): ``SpreadingRuleSet`` (``national`` and ``campania`` seeded by 0091),
``SpreadingParcel``, ``SpreadingNotice`` with its ``SpreadingNoticePlot`` rows, ``SpreadingEvent``,
``ReconciliationItem.vegetation_water_container``, the AdminPolicy section ``spreading``
(``spreading_region`` empty: the spreading is off, ``region_not_configured``;
``av_storage_warning_days`` 25), the national limits as RegulatoryThreshold rows
(``thresholds.SPREADING_AV_TRADITIONAL_M3_HA`` 50, ``SPREADING_AV_CONTINUOUS_M3_HA`` 80,
``SPREADING_NOTICE_LEAD_DAYS`` 30, ``AV_STORAGE_MAX_DAYS`` 30: a region's set is never looser).

- ``rule_set_in_force(region, *, on=None)``: the region's ``SpreadingRuleSet`` in force on ``on``
  (default today, Europe/Rome), the latest ``valid_from`` not after it among the rows still
  valid; None without one.
- ``detect_items(container_ids=None) -> list[Finding]``: the reconciliation provider of
  ``AV_STORAGE_OVER_30_DAYS`` (the water of a container stored beyond the set's
  ``storage_max_days``, FIFO; severity ``high``), subject ``("vegetation_water_container", id)``,
  ``details`` with ids, m³ and days only. WG-S wires it into services.reconciliation (its code in
  ``CODES`` with the UI's label, ``_subject_fields``, ``refresh`` and the nightly scan) as ADM-6
  did with ``byproducts.detect_items``. Placeholder: no finding.

The limits are per plot and year: Σ m³ of the material in the set's year (``rolling_365`` or
``fixed`` from its day) over the plot's ha, never above the limit of the material and of the
plant's cycle (``spreading_limit_exceeded``, ``limit_missing``); an excluded plot takes nothing
(``SpreadingParcel.is_excluded``); the notice is sent at least ``notice_lead_days`` before. The
holders of the plots are personal data: for the STAFF only, never in the audit or in events.
"""

from django.db.models import Q
from django.utils import timezone

from ..models import SpreadingRuleSet


def rule_set_in_force(region, *, on=None):
    """The ``SpreadingRuleSet`` of ``region`` in force on ``on`` (a date; default today), or None."""
    if not region:
        return None
    day = on or timezone.localdate()
    return (
        SpreadingRuleSet.objects.filter(region=region, valid_from__lte=day)
        .filter(Q(valid_to__isnull=True) | Q(valid_to__gte=day))
        .order_by("-valid_from")
        .first()
    )


def detect_items(container_ids=None) -> list:
    """Placeholder: no finding (WG-S)."""
    return []
