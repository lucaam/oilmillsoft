"""Hooks towards the SIAN register (ADM-4, wave F; docs/specs/amministrazione-sian-pacchetti.md
§1.5 and §9.3).

PLACEHOLDER written by E0 and F0: no-ops (``AVAILABLE = False``) until ADM-4 implements them; the
drafts of the facts that happened before are created with its ``rebuild``. E0 wrote the hooks of
the milling, the stock and the delivery; F0 adds ``on_oil_recorded``, those of the bottling
(ADM-3) and the task of the deadlines.

Contract of every hook:
- called inside the caller's transaction, after its writes, with the actor explicit;
- never raises for incomplete data (it creates the draft with the failed checks); it may raise
  only for programming errors;
- never publishes directly: ``staff_alerts.publish``.

Callers: ``queue.transition``/``queue.advance`` (milling completed and reopened),
``queue.record_oil`` (the oil of a completed milling recorded or changed),
services.stock (destination, movements, reversals), services.compliance (oil corrections),
services.molenda (delivery and its undo), services.bottling (a bottling run and its reversal:
the TL of its lot) and services.delivery_notes (a delivery note issued: the T9 of each of its
lots and the document of the T6 of its bulk lines; voided: they disappear);
``due_counts`` from ``staff_alerts.daily_digest``; ``deadline_refresh`` from Celery beat.
"""

from celery import shared_task

AVAILABLE = False


def on_milling_completed(batch, *, actor):
    return None


def on_milling_reopened(batch, *, actor):
    return None


def on_destination_changed(batch, *, actor):
    return None


def on_oil_corrected(batch, correction, *, actor):
    return None


def on_oil_recorded(batch, *, actor):
    """The oil of a completed milling recorded or changed before its lock (``queue.record_oil``,
    F0): the T0A/T0B draft of ``batch:<id>`` follows the measured oil."""
    return None


def on_tank_movement(movement, *, actor):
    """A tank movement recorded by services.stock. No draft for the kinds already covered by
    another source key: ``milling_load`` (the T0B of ``batch:<id>``), ``correction`` (the
    correction of the batch's oil), ``opening_balance`` (outside the register) and
    ``bottling_unload`` (the TL of ``run:<id>``)."""
    return None


def on_movement_reversed(movement, reversal, *, actor):
    return None


def on_delivery(settlement, *, actor):
    return None


def on_delivery_undone(ticket, *, actor):
    return None


# --- wave F (F0): bottling and delivery notes (ADM-3) -------------------------------------------


def on_bottling_run(run, *, actor):
    """A ``BottlingRun`` recorded (after its ``bottling_unload`` movement): the TL of its lot."""
    return None


def on_bottling_run_reversed(run, *, actor):
    """A ``BottlingRun`` reversed (``reversed_at`` set, its movement reversed): its TL disappears
    (a draft is cancelled, a line already sent gets a cancelling rettifica)."""
    return None


def on_delivery_note(note, *, actor):
    """A ``DeliveryNote`` issued: the T9 of each lot of its packaged lines and the justifying
    document of the T6 of its bulk lines."""
    return None


def on_delivery_note_voided(note, *, actor):
    """A ``DeliveryNote`` voided: its T9 disappear and its T6 lose the document."""
    return None


def due_counts(day) -> dict:
    """``{"due_soon", "overdue"}``: the SIAN registrations close to or past their deadline on
    ``day``. Placeholder: none."""
    return {"due_soon": 0, "overdue": 0}


@shared_task
def deadline_refresh():
    """The morning recomputation of the ``deadline`` check of the open lines (Celery beat 06:30
    Europe/Rome, before the reconciliation scan). Placeholder: nothing to recompute."""
    return None
