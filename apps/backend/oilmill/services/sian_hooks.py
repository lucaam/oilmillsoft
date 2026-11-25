"""Hooks towards the SIAN register (ADM-4, wave F; docs/specs/amministrazione-sian-pacchetti.md
§1.5 and §9.3; amministrazione-parere-ondata-f.md §2, which prevails).

Each hook names the source keys a fact touches and lets ``services.sian.register.sync`` bring
their lines in line with it (a draft created or updated, a confirmation dropped, a revision or a
cancellation of a line already sent): see services/sian/sources.py for what each fact registers.

Contract of every hook:
- called inside the caller's transaction, after its writes, with the actor explicit;
- never raises for incomplete data (it creates the draft with the failed checks); it may raise
  only for programming errors;
- never publishes directly: ``staff_alerts.publish`` (``sian.updated {operation_ids}``).

| Hook | Source keys |
|---|---|
| ``on_milling_completed``, ``on_oil_recorded``, ``on_oil_corrected``, ``on_destination_changed`` | ``batch:<id>:T0A`` and ``batch:<id>:T0B`` (only one exists: the destination's; none without oil) |
| ``on_milling_reopened`` | the lines of the partita never sent are deleted (the partita may go back to the queue) |
| ``on_tank_movement`` | ``movement:<id>`` (T6, TP1/SP, C4; a transfer on its out, once its in exists), ``mix:<id>``; nothing for ``milling_load``, ``correction``, ``opening_balance``, ``bottling_unload``, ``legacy`` |
| ``on_movement_reversed`` | the same keys: the fact is gone |
| ``on_delivery`` / ``on_delivery_undone`` | ``settlement:<id>:c4`` (the molenda without a tank); the movements have their own hooks |
| ``on_bottling_run`` / ``on_bottling_run_reversed`` | ``run:<id>`` |
| ``on_delivery_note`` / ``on_delivery_note_voided`` | ``ddt:<id>:run:<run id>`` per lot, and the document of the T6 of its bulk lines |

``due_counts(day)``: ``{"due_soon", "overdue"}`` (services.sian.review.due_counts); the task
``deadline_refresh`` recomputes the ``deadline`` check of the open lines every morning.
"""

import logging

from celery import shared_task

logger = logging.getLogger(__name__)

AVAILABLE = True


def _sync(keys, *, actor, reason=""):
    from .sian import register

    return register.sync_keys(keys, actor=actor, reason=reason)


def _batch_keys(batch):
    from .sian import register

    return register.batch_keys(batch.pk)


def on_milling_completed(batch, *, actor):
    """The T0A/T0B draft of a milling completed with oil (decision 2: none without oil)."""
    _sync(_batch_keys(batch), actor=actor, reason="Molitura completata")
    return None


def on_milling_reopened(batch, *, actor):
    """A milling completed is reopened: it is not a fact of the register any more. Its lines never
    sent are deleted (so the partita can go back to the queue and be removed: ``ticket`` is
    PROTECT); the lines already sent stay, and the next completion corrects them if needed."""
    from .sian import register

    deleted = register.drop_unsent_for_ticket(batch.ticket_id, actor=actor, reason="Molitura riaperta")
    register.publish(deleted, actor=actor)
    return None


def on_destination_changed(batch, *, actor):
    """T0A ↔ T0B or another tank: the key of the old destination disappears (cancelled, or a
    cancellation of the line sent), the new one registers."""
    _sync(_batch_keys(batch), actor=actor, reason="Destinazione della molitura cambiata")
    return None


def on_oil_corrected(batch, correction, *, actor):
    """The oil corrected (ADM-1): the draft follows; a line sent gets a revision with the
    correction's reason."""
    _sync(_batch_keys(batch), actor=actor, reason=f"Correzione dell'olio n. {correction.pk}: {correction.reason}"[:300])
    return None


def on_oil_recorded(batch, *, actor):
    """The oil of a completed milling recorded or changed before its lock (``queue.record_oil``,
    F0): the T0A/T0B draft of ``batch:<id>`` follows the measured oil (P21)."""
    _sync(_batch_keys(batch), actor=actor, reason="Olio della molitura registrato di nuovo")
    return None


def on_tank_movement(movement, *, actor):
    """A tank movement recorded by services.stock (no line for ``milling_load``, ``correction``,
    ``opening_balance``, ``bottling_unload``, ``legacy``: another key covers them; a mix of
    provenance of a load has its own ``mix:<id>``)."""
    from .sian import sources

    keys = sources.keys_of_movement(movement)
    if keys:
        _sync(keys, actor=actor, reason=movement.reason or "Movimento di botte")
    return None


def on_movement_reversed(movement, reversal, *, actor):
    """A movement reversed: its line disappears (a cancellation for a line sent, with the
    original's quantities)."""
    from .sian import sources

    keys = sources.keys_of_movement(movement)
    if keys:
        _sync(keys, actor=actor, reason=f"Movimento stornato: {reversal.reason}"[:300] if reversal.reason else "Movimento stornato")
    return None


def on_delivery(settlement, *, actor):
    """The delivery recorded: its movements have their hooks (T6, C4); the molenda without a tank
    is a C4 that the ``tank_code`` check blocks."""
    from .sian import sources

    _sync([sources.settlement_key(settlement.pk)], actor=actor, reason="Consegna registrata")
    return None


def on_delivery_undone(ticket, *, actor):
    """The delivery undone: the reversals of its movements already cancelled their lines; the
    C4 without a tank of its deleted settlement disappears too."""
    from ..models import SianOperation

    keys = list(
        SianOperation.objects.filter(ticket_id=ticket.pk, source_key__startswith="settlement:")
        .values_list("source_key", flat=True).distinct()
    )
    if keys:
        _sync(keys, actor=actor, reason="Consegna annullata")
    return None


# --- wave F (F0): bottling and delivery notes (ADM-3) -------------------------------------------


def on_bottling_run(run, *, actor):
    """A ``BottlingRun`` recorded (after its ``bottling_unload`` movement): the TL of its lot."""
    from .sian import sources

    _sync([sources.run_key(run.pk)], actor=actor, reason="Confezionamento registrato")
    return None


def on_bottling_labelled(run, *, actor):
    """A TL1 lot labelled later (domain review of wave F, M4: the TL2 of guida v6 §8.13.9 p. 80,
    key ``run:<id>:TL2``). Placeholder of the fix round: bottling calls it once it records the
    labelling; the SIAN registry fills it in."""
    return None


def on_bottling_run_reversed(run, *, actor):
    """A ``BottlingRun`` reversed (``reversed_at`` set, its movement reversed): its TL disappears
    (a draft is cancelled, a line already sent gets a cancelling rettifica)."""
    from .sian import sources

    reason = f"Lotto stornato: {run.reverse_reason}"[:300] if run.reverse_reason else "Lotto stornato"
    _sync([sources.run_key(run.pk)], actor=actor, reason=reason)
    return None


def _note_keys(note):
    from ..models import DeliveryNoteLine
    from .sian import sources

    lines = list(DeliveryNoteLine.objects.filter(note_id=note.pk).values_list("kind", "run_id", "tank_movement_id"))
    t9 = [sources.ddt_key(note.pk, run_id) for kind, run_id, _movement in lines if kind == DeliveryNoteLine.KIND_PACKAGED and run_id]
    t6 = [sources.movement_key(movement) for kind, _run, movement in lines if kind == DeliveryNoteLine.KIND_BULK and movement]
    return t9, t6


def on_delivery_note(note, *, actor):
    """A ``DeliveryNote`` issued: the T9 of each lot of its packaged lines and the justifying
    document of the T6 of its bulk lines."""
    t9, t6 = _note_keys(note)
    _sync(t9 + t6, actor=actor, reason=f"DDT {note.number}/{note.year} emesso")
    return None


def on_delivery_note_voided(note, *, actor):
    """A ``DeliveryNote`` voided: its T9 disappear and its T6 lose the document."""
    from ..models import SianOperation
    from .sian import register

    t9, t6 = _note_keys(note)
    number = f"{note.number}/{note.year}"
    register.lock_keys(t9 + t6)  # every row of the note's keys, by increasing id
    # the T6 drafts that carried this DDT go back to the movement's own reference (or none)
    for line in SianOperation.objects.filter(source_key__in=t6, status="draft", document_type="ddt",
                                             document_number=number).order_by("id"):
        line.document_type = ""
        line.document_number = ""
        line.document_date = None
        line.save(update_fields=["document_type", "document_number", "document_date", "updated_at"])
    reason = f"DDT {number} annullato: {note.void_reason}"[:300] if note.void_reason else f"DDT {number} annullato"
    register.sync_keys(t9 + t6, actor=actor, reason=reason)
    return None


def due_counts(day) -> dict:
    """``{"due_soon", "overdue"}``: the SIAN registrations close to or past their deadline on
    ``day`` (services.sian.review.due_counts)."""
    from .sian import review

    return review.due_counts(day)


@shared_task
def deadline_refresh():
    """The morning recomputation of the ``deadline`` check of the open lines (Celery beat 06:30
    Europe/Rome, before the reconciliation scan). Returns how many lines changed."""
    from .sian import review

    changed = review.deadline_refresh()
    logger.info("SIAN deadlines: %s lines refreshed", changed)
    return changed
