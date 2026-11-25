"""Quality: analyses, the classification that rests on them and the "a freddo" (WG-Q, wave G;
docs/specs/parere-ondata-g.md §1).

PLACEHOLDER written by G0 with the final signatures and a neutral behaviour. The schema is in
place (migration 0088): ``Laboratory``, ``TastingPanel``, ``OilSample``, ``OilAnalysis`` (the
parameters of Reg. UE 2022/2104 annex I, the certificate in the protected archive),
``OilQualityLimit`` (table A seeded by 0089), ``MillingTemperatureReading`` (owned here, read by
WG-H), ``OilClassification.analysis``, ``MillingBatch.line/cold_status/cold_max_c/cold_reasons``,
``TankMovement.cold_after``, ``StorageTank.sign_printed_at/sign_snapshot``, the AdminPolicy
section ``quality``; the rules are WG-Q's.

- ``category_for(analysis, *, on=None) -> {"category": code | None, "reasons": [...]}``: the
  proposed category (§1.2: EVO, then virgin, then lampante; ``None`` with ``organoleptic_missing``
  without Md and Mf unless the acidity makes it a certain lampante; ``purity_out_of_range`` a
  warning) from the ``OilQualityLimit`` rows in force on ``on`` (default the report date).
  Placeholder: no proposal.
- ``on_milling_completed(batch, *, actor)`` / ``on_milling_reopened(batch, *, actor)``: called by
  services.milling_hooks before the SIAN hooks; the eligibility of the batch (at least one
  reading in the window from the start to the completion, ``max < COLD_EXTRACTION_MAX_C``
  strictly, the cold declaration present and not withdrawn, a line whose system allows the flag:
  ``ProcessingLine.FIRST_COLD_PRESSING_SYSTEMS`` / ``COLD_EXTRACTION_SYSTEMS``); reopened: back to
  ``unknown``. Placeholder: nothing.

Seams: ``thresholds.value(thresholds.COLD_EXTRACTION_MAX_C, on=...)``; ``ProcessingLine.for_batch``;
``policy_sections`` for the section; ``archive.store(kind=ProtectedFile.KIND_QUALITY_CERTIFICATE)``
and ``views.archive.ProtectedFileView`` for the certificates; services/sian/review.py (the cold flags
of T0A/T0B) and services/sian/classifications.py (``document_type="lab_report"``) for the SIAN; the
cold propagation is computed where the movements are written (services.stock.move, the only writer:
``cold_after``); ``numbering.allocate(f"sample:{campaign.label}")`` for the sample codes;
``staff_alerts.publish("quality.updated", ...)``; ``audit.record("quality.*", ...)`` with ids and
codes only, never a name.
"""


def category_for(analysis, *, on=None) -> dict:
    """Placeholder: no proposal (WG-Q)."""
    return {"category": None, "reasons": []}


def on_milling_completed(batch, *, actor):
    """Placeholder: the eligibility to the "a freddo" stays as it is (WG-Q)."""
    return None


def on_milling_reopened(batch, *, actor):
    """Placeholder: nothing to undo (WG-Q)."""
    return None
