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
| ``on_milling_completed``, ``on_oil_recorded``, ``on_oil_corrected``, ``on_destination_changed`` | ``batch:<id>:T0A`` and ``batch:<id>:T0B`` (only one exists: the destination's; none without oil); for an own partita (wave H) ``batch:<id>:B3``, ``B0``, ``B1``, ``B2`` (WH-P's specs) |
| ``on_milling_reopened`` | the lines of the partita never sent are deleted (the partita may go back to the queue) |
| ``on_tank_movement`` | ``movement:<id>`` (T6, TP1/SP, C4; a transfer on its out, once its in exists, after the ``declass:<out id>:*`` of the DOP/IGP oil it mixes and of the organic oil of the destination it makes not organic), ``mix:<id>``; nothing for ``milling_load``, ``correction``, ``opening_balance``, ``bottling_unload``, ``legacy`` |
| ``on_movement_reversed`` | the same keys: the fact is gone |
| ``on_delivery`` / ``on_delivery_undone`` | ``settlement:<id>:c4`` (the molenda without a tank); the movements have their own hooks |
| ``on_bottling_run`` | ``run:<id>`` |
| ``on_bottling_labelled`` | ``run:<id>:TL2`` (the TL2 of a TL1 lot) |
| ``on_bottling_run_reversed`` | ``run:<id>`` and ``run:<id>:TL2`` |
| ``on_finished_goods_movement`` (wave H, WH-E) | ``fg_movement:<id>`` of a movement of the finished product (and of its reversal: the original's key) |
| ``on_retail_sale`` (wave H, WH-R) | ``retail:<run id>:<period>`` of the lots and S0 periods of a counter sale confirmed or voided |
| ``on_delivery_note`` / ``on_delivery_note_voided`` | ``ddt:<id>:run:<run id>`` per lot, the ``run:<run id>:TL2`` of its lots labelled (the litres given back before the labelling), and the document of the T6 of its bulk lines; the ``pomace:<id>`` of the exit of a DDT of the pomace (wave G) |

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
    """T0A/T0B of a third-party milling; B3, B0, B1, B2 of an own one (wave H, H0-5)."""
    from .partita import is_third_party
    from .sian import register

    return register.batch_keys(batch.pk, own=not is_third_party(batch.ticket))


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
    """A TL1 lot labelled later (``labelled_at`` set; domain review of wave F, M4): the TL2 of
    guida v6 §8.13.9 p. 80, key ``run:<id>:TL2``, dated the day of the labelling (its deadline that
    day + the term). Nothing for a TL (labelled when packaged)."""
    from .sian import sources

    _sync([sources.labelling_key(run.pk)], actor=actor, reason="Etichettatura registrata")
    return None


def on_bottling_run_reversed(run, *, actor):
    """A ``BottlingRun`` reversed (``reversed_at`` set, its movement reversed): its TL and its TL2
    disappear (a draft is cancelled, a line already sent gets a cancelling rettifica)."""
    from .sian import sources

    reason = f"Lotto stornato: {run.reverse_reason}"[:300] if run.reverse_reason else "Lotto stornato"
    _sync(sources.run_keys(run.pk), actor=actor, reason=reason)
    return None


def on_finished_goods_movement(movement, *, actor):
    """Wave H (WH-E): a movement of the finished product of a lot of the mill recorded or reversed
    (services.finished_goods): its ``fg_movement:<id>`` (S6 a gift, S9 a transfer to a shop, C8 a
    return, X an emptying, a breakage without a code); the wholesale has the DDT's key, the
    production the lot's, the counter sale WH-R's S0."""
    from .sian import sources

    reason = "Movimento del prodotto finito stornato" if _fg_reversed(movement) else "Movimento del prodotto finito"
    _sync([sources.fg_movement_key(movement.pk)], actor=actor, reason=reason)
    return None


def on_retail_sale(sale, *, actor):
    """Wave H (WH-R): a counter sale confirmed or voided (services.retail): the S0 of each lot and
    period of its lines (``retail:<run id>:<period>``) sums the litres of the counter again; a draft
    follows, a line already sent gets an ``update`` (or a cancellation when nothing is left)."""
    from .retail import s0_keys

    keys = s0_keys(sale)
    if keys:
        reason = f"Vendita al banco n. {sale.pk} annullata" if sale.status == "voided" else f"Vendita al banco n. {sale.pk}"
        _sync(keys, actor=actor, reason=reason)
    return None


def _fg_reversed(movement) -> bool:
    from ..models import FinishedGoodsMovement

    return FinishedGoodsMovement.objects.filter(reverses_id=movement.pk).exists()


def _note_keys(note):
    """``(t9, tl2, t6)``: the T9 per lot of the note, the TL2 of its lots labelled (a DDT issued
    before the labelling gave back unlabelled litres the TL2 does not label), the T6 of its bulk."""
    from ..models import BottlingRun, DeliveryNoteLine
    from .sian import sources

    lines = list(DeliveryNoteLine.objects.filter(note_id=note.pk).values_list("kind", "run_id", "tank_movement_id"))
    runs = sorted({run_id for kind, run_id, _movement in lines if kind == DeliveryNoteLine.KIND_PACKAGED and run_id})
    t9 = [sources.ddt_key(note.pk, run_id) for run_id in runs]
    labelled = BottlingRun.objects.filter(pk__in=runs, labelled_at__isnull=False).order_by("id").values_list("id", flat=True)
    tl2 = [sources.labelling_key(run_id) for run_id in labelled]
    t6 = [sources.movement_key(movement) for kind, _run, movement in lines if kind == DeliveryNoteLine.KIND_BULK and movement]
    return t9, tl2, t6


def _pomace_note_keys(note):
    """Wave G (WG-S): the ``pomace:<id>`` of the exits a DDT of the pomace justifies."""
    from ..models import PomaceMovement
    from .sian import sources

    return [sources.pomace_key(pk) for pk in
            PomaceMovement.objects.filter(delivery_note_id=note.pk).order_by("id").values_list("id", flat=True)]


def _sale_note_keys(note):
    """WH-P: the ``sale:<line id>`` of the tanks of a bulk sale its DDT (``oil_sale``) carries."""
    from ..models import BulkOilSaleLine
    from .sian import sources

    lines = BulkOilSaleLine.objects.filter(tank_movement__delivery_note_lines__note_id=note.pk).order_by("id")
    return [sources.sale_key(pk) for pk in lines.values_list("id", flat=True).distinct()]


def on_delivery_note(note, *, actor):
    """A ``DeliveryNote`` issued: the T9 of each lot of its packaged lines, the TL2 of its lots
    labelled (a DDT dated before the labelling lowers its litres) and the justifying document of
    the T6 of its bulk lines; for a DDT of the pomace (wave G), the document of its exit's line; for
    a DDT of a bulk sale (WH-P), the document of its S lines."""
    t9, tl2, t6 = _note_keys(note)
    _sync(t9 + tl2 + t6 + _pomace_note_keys(note) + _sale_note_keys(note), actor=actor,
          reason=f"DDT {note.number}/{note.year} emesso")
    return None


def on_delivery_note_voided(note, *, actor):
    """A ``DeliveryNote`` voided: its T9 disappear and its T6 lose the document. The document
    removed is a change of the source like any other (services.sian.sources ``documents_removed``):
    a draft clears it, a confirmed line goes back to draft with ``needs_review``, a line sent gets
    an update revision without it."""
    from .sian import register

    t9, tl2, t6 = _note_keys(note)
    number = f"{note.number}/{note.year}"
    reason = f"DDT {number} annullato: {note.void_reason}"[:300] if note.void_reason else f"DDT {number} annullato"
    # every row of the note's keys locked by id first
    register.sync_keys(t9 + tl2 + t6 + _pomace_note_keys(note) + _sale_note_keys(note), actor=actor, reason=reason)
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
