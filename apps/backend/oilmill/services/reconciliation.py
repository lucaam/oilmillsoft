"""Reconciliation per partita: open points recomputed from their causes (WP-PAG+ADM-5,
docs/specs/amministrazione-sian-pacchetti.md §5.3).

PLACEHOLDER written by E0 with the final signatures of §1.5 and a neutral behaviour: nothing
is detected, nothing blocks a delivery, the nightly scan does nothing. WP-PAG+ADM-5 completes
it; F0 adds the ``byproducts.detect_items`` provider (wave F).

Contract
- ``refresh(*, ticket=None, payment=None, document=None, sale=None)``: recompute the
  ``ReconciliationItem`` of the subject, inside the caller's transaction (credits, molenda,
  compliance, sian, byproducts call it after their writes).
- ``delivery_blockers(ticket) -> list[dict]``: the open items of the partita's customer with
  severity ``block`` (``[{"id", "code"}]``); services.molenda refuses the delivery with 409
  ``reconciliation_open`` when it is not empty.
- ``count_open(*, older_than_days) -> int``: open items detected more than that many days ago
  (``staff_alerts.daily_digest``).
- task ``nightly_scan()`` (Celery beat, 06:45 Europe/Rome): recompute every subject of the
  current and the previous campaign; idempotent.

The other detectors (§1.5, ``Finding``): ``reconciliation_sian.detect`` (ADM-4) and, from wave
F, ``byproducts.detect_items`` (ADM-6). The fiscal checks never read the SIAN.
"""

from celery import shared_task

from . import reconciliation_sian  # noqa: F401 (the SIAN provider of §1.5, wired by WP-PAG+ADM-5)


def refresh(*, ticket=None, payment=None, document=None, sale=None):
    """Placeholder: nothing to recompute."""
    return None


def delivery_blockers(ticket) -> list:
    """Placeholder: nothing blocks a delivery."""
    return []


def count_open(*, older_than_days) -> int:
    """Placeholder: no open item."""
    return 0


@shared_task
def nightly_scan():
    """Placeholder of the nightly recomputation (CELERY_BEAT_SCHEDULE, 06:45)."""
    return None
