"""Hooks towards the SIAN register (ADM-4, wave F; docs/specs/amministrazione-sian-pacchetti.md
§1.5 and §9.3).

PLACEHOLDER written by E0: no-ops in wave E (``AVAILABLE = False``). ADM-4 implements them; the
drafts of the facts that happened before are created with its ``rebuild``. F0 adds the
bottling and delivery-note hooks.

Contract of every hook:
- called inside the caller's transaction, after its writes, with the actor explicit;
- never raises for incomplete data (it creates the draft with the failed checks); it may raise
  only for programming errors;
- never publishes directly: ``staff_alerts.publish``.

Callers: ``queue.transition``/``queue.advance`` (milling completed and reopened),
services.stock (destination, movements, reversals), services.compliance (oil corrections),
services.molenda (delivery and its undo); ``due_counts`` from ``staff_alerts.daily_digest``.
"""

AVAILABLE = False


def on_milling_completed(batch, *, actor):
    return None


def on_milling_reopened(batch, *, actor):
    return None


def on_destination_changed(batch, *, actor):
    return None


def on_oil_corrected(batch, correction, *, actor):
    return None


def on_tank_movement(movement, *, actor):
    return None


def on_movement_reversed(movement, reversal, *, actor):
    return None


def on_delivery(settlement, *, actor):
    return None


def on_delivery_undone(ticket, *, actor):
    return None


def due_counts(day) -> dict:
    """``{"due_soon", "overdue"}``: the SIAN registrations close to or past their deadline on
    ``day``. Placeholder: none."""
    return {"due_soon": 0, "overdue": 0}
