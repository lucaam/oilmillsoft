"""Hooks towards the SIAN register: each names the source keys a fact touches and lets
``register.sync`` bring their lines in line (services/sian/sources.py says what each fact
registers). Called inside the caller's transaction with an explicit actor; never raises for
incomplete data (the draft carries the failed checks); publishes only through ``staff_alerts``."""

import logging

from celery import shared_task

logger = logging.getLogger(__name__)


def _sync(keys, *, actor, reason=""):
    from .sian import register

    return register.sync_keys(keys, actor=actor, reason=reason)


def _batch_keys(batch):
    """T0A/T0B of a third-party milling; B3, B0, B1, B2 of an own one."""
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
    """The oil corrected: the draft follows; a line sent gets a revision with the
    correction's reason."""
    _sync(_batch_keys(batch), actor=actor, reason=f"Correzione dell'olio n. {correction.pk}: {correction.reason}"[:300])
    return None


def on_oil_recorded(batch, *, actor):
    """The oil of a completed milling recorded or changed before its lock (``queue.record_oil``):
    the T0A/T0B draft of ``batch:<id>`` follows the measured oil."""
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


# --- bottling and delivery notes ----------------------------------------------------------------


def on_bottling_run(run, *, actor):
    """A ``BottlingRun`` recorded (after its ``bottling_unload`` movement): the TL of its lot."""
    from .sian import sources

    _sync([sources.run_key(run.pk)], actor=actor, reason="Confezionamento registrato")
    return None


def on_bottling_labelled(run, *, actor):
    """A TL1 lot labelled later (``labelled_at`` set): the TL2 of guida v6 §8.13.9 p. 80, key ``run:<id>:TL2``, dated the day of the labelling (its deadline that
    day + the term). Nothing for a TL (labelled when packaged)."""
    from .sian import sources

    _sync([sources.labelling_key(run.pk)], actor=actor, reason="Etichettatura registrata")
    return None


def on_bottling_run_reversed(run, *, actor):
    """A ``BottlingRun`` reversed (``reversed_at`` set, its movement reversed): its TL and its TL2
    disappear (a draft is cancelled, a line already sent gets a cancelling rettifica)."""
    from .sian import sources

    reason = f"Lotto stornato: {run.reverse_reason}"[:300] if run.reverse_reason else "Lotto stornato"
    _sync(sources.run_keys(run.pk) + sources.lot_classification_keys(run.pk), actor=actor, reason=reason)
    return None


def on_finished_goods_movement(movement, *, actor):
    """A movement of the finished product of a lot of the mill recorded or reversed
    (services.finished_goods): its ``fg_movement:<id>`` (S6 a gift, S9 a transfer to a shop, C8 a
    return, X an emptying, a breakage without a code); the wholesale has the DDT's key, the
    production the lot's, the counter sale its S0."""
    from .sian import sources

    reason = "Movimento del prodotto finito stornato" if _fg_reversed(movement) else "Movimento del prodotto finito"
    # the litres the lot's own O0 classifies follow a movement dated before its classification
    _sync([sources.fg_movement_key(movement.pk), *sources.lot_classification_keys(movement.run_id)], actor=actor, reason=reason)
    return None


def on_retail_sale(sale, *, actor):
    """A counter sale confirmed or voided (services.retail): the S0 of each lot and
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
    """``(t9, lots, t6)``: the T9 per lot of the note; of its lots, the TL2 of those labelled (a DDT issued before the
    labelling gave back unlabelled litres the TL2 does not label) and the O0/T10 (the litres before their
    classification); the T6 of its bulk."""
    from ..models import BottlingRun, DeliveryNoteLine
    from .sian import sources

    lines = list(DeliveryNoteLine.objects.filter(note_id=note.pk).values_list("kind", "run_id", "tank_movement_id"))
    runs = sorted({run_id for kind, run_id, _movement in lines if kind == DeliveryNoteLine.KIND_PACKAGED and run_id})
    t9 = [sources.ddt_key(note.pk, run_id) for run_id in runs]
    labelled = BottlingRun.objects.filter(pk__in=runs, labelled_at__isnull=False).order_by("id").values_list("id", flat=True)
    lots = [sources.labelling_key(run_id) for run_id in labelled]
    lots += [key for run_id in runs for key in sources.lot_classification_keys(run_id)]
    t6 = [sources.movement_key(movement) for kind, _run, movement in lines if kind == DeliveryNoteLine.KIND_BULK and movement]
    return t9, lots, t6


def _pomace_note_keys(note):
    """The ``pomace:<id>`` of the exits a DDT of the pomace justifies."""
    from ..models import PomaceMovement
    from .sian import sources

    return [sources.pomace_key(pk) for pk in
            PomaceMovement.objects.filter(delivery_note_id=note.pk).order_by("id").values_list("id", flat=True)]


def _sale_note_keys(note):
    """The ``sale:<line id>`` of the tanks of a bulk sale its DDT (``oil_sale``) carries."""
    from ..models import BulkOilSaleLine
    from .sian import sources

    lines = BulkOilSaleLine.objects.filter(tank_movement__delivery_note_lines__note_id=note.pk).order_by("id")
    return [sources.sale_key(pk) for pk in lines.values_list("id", flat=True).distinct()]


def on_delivery_note(note, *, actor):
    """A ``DeliveryNote`` issued: the T9 of each lot of its packaged lines, the TL2 of its lots
    labelled (a DDT dated before the labelling lowers its litres) and the justifying document of
    the T6 of its bulk lines; for a DDT of the pomace, the document of its exit's line; for a DDT of
    a bulk sale, the document of its S lines."""
    t9, lots, t6 = _note_keys(note)
    _sync(t9 + lots + t6 + _pomace_note_keys(note) + _sale_note_keys(note), actor=actor,
          reason=f"DDT {note.number}/{note.year} emesso")
    return None


def on_delivery_note_voided(note, *, actor):
    """A ``DeliveryNote`` voided: its T9 disappear and its T6 lose the document. The document
    removed is a change of the source like any other (services.sian.sources ``documents_removed``):
    a draft clears it, a confirmed line goes back to draft with ``needs_review``, a line sent gets
    an update revision without it."""
    from .sian import register

    t9, lots, t6 = _note_keys(note)
    number = f"{note.number}/{note.year}"
    reason = f"DDT {number} annullato: {note.void_reason}"[:300] if note.void_reason else f"DDT {number} annullato"
    # every row of the note's keys locked by id first
    register.sync_keys(t9 + lots + t6 + _pomace_note_keys(note) + _sale_note_keys(note), actor=actor, reason=reason)
    return None


@shared_task
def deadline_refresh():
    """The morning recomputation of the ``deadline`` check of the open lines (Celery beat 06:30
    Europe/Rome, before the reconciliation scan). Returns how many lines changed."""
    from .sian import review

    changed = review.deadline_refresh()
    logger.info("SIAN deadlines: %s lines refreshed", changed)
    return changed
