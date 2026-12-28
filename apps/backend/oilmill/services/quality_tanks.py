"""The quality of the oil in the tanks (WG-Q, wave G; docs/specs/parere-ondata-g.md §1.2 "Cartello del
recipiente" and "Scadenzario della classificazione", §1.5 Q-16, Q-17).

**The view of a tank** (``tank_view``): per owner with oil there, the register's category
(services.sian.ledger, drafts included: a classification just recorded counts), the provenance,
the harvest campaign when all the oil present comes from one, the "a freddo" of the tank
(services.quality_cold; the mentions only on extra vergine and vergine, art. 10), the oil still
"in attesa di classificazione" and its deadline, the stage of its classification (``no_sample``,
``sampled``, ``sample_sent``, ``report_received``, ``classified``), the sign.

**Deadlines** (circolare ICQRF 0316321/2025, "tutti gli operatori"): the pending loads still
present (``lots_by_owner``: first in, first out; a classification from "in attesa" classifies its
kg, the oldest pending first, at the end of its day; a transfer and the molenda taken from a T0B
tank carry the production day and the state of the lots they took from the source, an opening
balance its registered category) and the oldest of them: produced by 31/12, classified by 10/1;
produced in January, by 10/2; from 1/2, within D+6. ``classification_overdue`` after the day,
``classification_due_soon`` within ``DUE_SOON_DAYS``. The registration of the classification within 6
days is the SIAN line's own ``due_date``; the T0A oil given back at once never enters a tank, so
never here.

**The sign** (art. 5-bis c. 1 DM 23/12/2013, circolare p. 4): code, SIAN code and total capacity, per
owner (the customer number, never a name) category, origin, organic, the optional mentions used
("a freddo", harvest campaign: both only on extra vergine and vergine, Reg. UE 2022/2104 artt. 10
and 11 par. 1). ``sign_content(tank)`` is what it would show now; ``print_sign``
records it in ``StorageTank.sign_snapshot`` with ``sign_printed_at`` and returns the PDF. A change of
what it shows (a classification, a load that changes the qualification, a transfer, the tank
emptied) makes it ``tank_sign_outdated`` until it is printed again. Audit ``quality.sign_printed``
(ids, codes and the categories only).

A pending oil loaded onto oil of the same owner already classified is ``classified_tank_mixed``: it
needs a new analysis.
"""

from datetime import date, timedelta
from decimal import Decimal

from django.db import transaction
from django.utils import timezone

from .. import oil_categories
from ..models import OilAnalysis, OilClassification, OilSample, StorageTank, TankMovement
from .audit import record as audit
from .common import day_iso, iso, start_of, user_or_none
from .quality_common import QualityError, customer_ref, local_day, publish, quantize, text

TM = TankMovement
PENDING = oil_categories.PENDING
MENTION_CATEGORIES = frozenset({oil_categories.EVO, oil_categories.VIRGIN})
DUE_SOON_DAYS = 3
SIGN_NOTE = ("Cartello del recipiente (art. 5-bis, comma 1, DM 23/12/2013): si aggiorna contestualmente alla "
             "classificazione e a ogni operazione che cambia categoria, origine o indicazioni facoltative.")


def due_date(produced: date) -> date:
    """The day by which the oil produced on ``produced`` is classified (module doc)."""
    if produced.month >= 7:
        return date(produced.year + 1, 1, 10)
    if produced.month == 1:
        return date(produced.year, 2, 10)
    return produced + timedelta(days=6)


def due_state(due, today=None):
    if due is None:
        return None
    today = today or timezone.localdate()
    if today > due:
        return "overdue"
    if (due - today).days <= DUE_SOON_DAYS:
        return "soon"
    return "ok"


def feeding_tanks(tank_ids) -> set:
    """``tank_ids`` and the tanks whose oil reached them, recursively: the source of a transfer, the
    T0B tank a molenda load was taken from (the unload of the same delivery)."""
    seen = {tank_id for tank_id in tank_ids if tank_id is not None}
    frontier = set(seen)
    while frontier:
        sources = set(TM.objects.filter(storage_tank_id__in=frontier, kind=TM.KIND_TRANSFER_IN, pair__isnull=False)
                      .values_list("pair__storage_tank_id", flat=True))
        settlements = TM.objects.filter(storage_tank_id__in=frontier, kind=TM.KIND_MOLENDA_LOAD,
                                        settlement__isnull=False).values_list("settlement_id", flat=True)
        sources |= set(TM.objects.filter(settlement_id__in=settlements, kind=TM.KIND_MOLENDA_UNLOAD)
                       .values_list("storage_tank_id", flat=True))
        frontier = sources - seen
        seen |= frontier
    return seen


def _take(queue, amount) -> list:
    """The lots ``amount`` kg take from ``queue``, first in, first out (the queue shrinks)."""
    taken = []
    while amount > 0 and queue:
        head = queue[0]
        part = min(head["kg"], amount)
        taken.append({**head, "kg": part})
        head["kg"] -= part
        amount -= part
        if head["kg"] <= 0:
            queue.pop(0)
    return taken


def _classify(queue, kg):
    """The kg a classification from "in attesa" takes (the register's T10/O0), oldest pending first."""
    left = quantize(kg)
    position = 0
    while left > 0 and position < len(queue):
        lot = queue[position]
        if lot["pending"]:
            if lot["kg"] > left:
                queue.insert(position + 1, {**lot, "kg": lot["kg"] - left})
                lot["kg"] = left
            lot["pending"] = False
            left -= lot["kg"]
        position += 1


def lots_by_owner(tank_ids) -> dict:
    """``{(tank_id, owner_id): [lot]}``: the loads still in each of ``tank_ids``, per owner (None: the
    mill), oldest first, ``{"moment", "day", "kg", "campaign", "pending"}`` (module doc; Q-4):

    - first in, first out; reversed movements count as never made; a classification from "in attesa"
      classifies its kg, oldest pending first, when it was recorded (at the end of its day when it was
      recorded later);
    - ``moment``: when the oil arrived in this tank (the samples of its classification come after
      it); ``day``: when it was produced, the deadline's;
    - a milling's load, or a molenda load of a T0A, is produced at the completion of its milling and
      pending while the register's T0A/T0B says "in attesa"; a transfer and a molenda load taken from
      a T0B tank carry the lots their unload took from the source (production day, pending or
      classified, campaign); an opening balance is pending unless its registered category
      (``opening_category``) is one, produced on its day."""
    from collections import defaultdict

    from .sian import sources

    tanks = feeding_tanks(tank_ids)
    movements = (TM.objects.filter(storage_tank_id__in=tanks).exclude(kind=TM.KIND_REVERSAL).filter(reversed_by__isnull=True)
                 .values_list("id", "storage_tank_id", "owner_id", "moved_at", "kind", "direction", "kg", "ticket_id",
                              "ticket__campaign__label", "milling_batch__completed_at", "pair_id", "settlement_id",
                              "opening_category"))
    events = [(row[3], 0, row[0], ("move", row)) for row in movements]
    classifications = OilClassification.objects.filter(tank_id__in=tanks, reversed_at__isnull=True, category_from=PENDING)
    for classification_id, tank_id, owner_id, day, kg, created in classifications.values_list(
            "id", "tank_id", "owner_id", "classified_on", "kg", "created_at"):
        # when it was recorded, on its own day (a transfer later that day moves classified oil); at the
        # end of the day it names when recorded later
        moment = min(created, start_of(day + timedelta(days=1)) - timedelta(microseconds=1))
        events.append((moment, 1, classification_id, ("classify", (tank_id, owner_id, kg))))
    # the register's category of every partita whose oil is loaded here, in two queries (never one
    # per partita: the final review of wave G)
    categories = sources.load_categories_of_tickets({row[7] for row in movements})

    def pending_of(ticket_id):
        if ticket_id is None:
            return True
        return categories.get(ticket_id, "") in ("", PENDING)

    queues, moved, molenda = defaultdict(list), {}, defaultdict(list)
    for _moment, _order, _id, (event, row) in sorted(events, key=lambda item: (item[0], item[1], item[2])):
        if event == "classify":
            tank_id, owner_id, kg = row
            _classify(queues[(tank_id, owner_id)], kg)
            continue
        (movement_id, tank_id, owner_id, moment, kind, direction, kg, ticket_id, label, completed, pair_id, settlement_id,
         opening) = row
        queue = queues[(tank_id, owner_id)]
        amount = quantize(kg or Decimal("0"))
        if direction != TM.DIRECTION_IN:
            taken = _take(queue, amount)
            if kind == TM.KIND_TRANSFER_OUT:
                moved[movement_id] = taken
            elif kind == TM.KIND_MOLENDA_UNLOAD and settlement_id is not None:
                molenda[settlement_id].extend(taken)
            continue
        carried = None
        if kind == TM.KIND_TRANSFER_IN and pair_id is not None:
            carried = moved.pop(pair_id, None)
        elif kind == TM.KIND_MOLENDA_LOAD and settlement_id in molenda:
            carried = molenda.pop(settlement_id)
        if carried is not None:
            for lot in carried:
                queue.append({**lot, "moment": moment})
            amount -= sum((lot["kg"] for lot in carried), Decimal("0"))
            if amount <= 0:
                continue
        if kind in (TM.KIND_MILLING_LOAD, TM.KIND_MOLENDA_LOAD, TM.KIND_CORRECTION) and ticket_id is not None:
            produced, pending = completed or moment, pending_of(ticket_id)
        elif kind == TM.KIND_OPENING_BALANCE:
            produced, pending = moment, (opening or PENDING) == PENDING
        else:  # a transfer whose source is unknown, a legacy row
            produced, pending = moment, True
        queue.append({"moment": moment, "day": local_day(produced), "kg": amount, "campaign": label, "pending": pending})
    wanted = {tank_id for tank_id in tank_ids if tank_id is not None}
    return {key: [lot for lot in queue if lot["kg"] > 0] for key, queue in queues.items() if key[0] in wanted}


def owner_lots(tank_id, owner_id, *, lots=None) -> list:
    """The loads of ``owner_id`` (None: the mill) still in the tank, oldest first (``lots_by_owner``;
    ``lots`` its result when already computed)."""
    lots = lots if lots is not None else lots_by_owner([tank_id])
    return lots.get((tank_id, owner_id), [])


def _stage(tank_id, owner_id, since):
    """The stage of the classification of the pending oil: the samples of (tank, owner) taken
    since ``since`` (the oldest pending load) and their analyses."""
    samples = OilSample.objects.filter(tank_id=tank_id, voided_at__isnull=True, sampled_at__gte=since)
    samples = samples.filter(owner__isnull=True) if owner_id is None else samples.filter(owner_id=owner_id)
    latest = samples.order_by("-sampled_at", "-id").first()
    if latest is None:
        return "no_sample", None, None
    analysis = (OilAnalysis.objects.filter(sample__in=samples, voided_at__isnull=True).order_by("-report_date", "-id").first())
    if analysis is not None:
        return "report_received", latest, analysis
    if samples.filter(sent_to_lab_on__isnull=False).exists():
        return "sample_sent", latest, None
    return "sampled", latest, None


def _provenance(tank, owner_id, policy):
    from .bottling import origin_label
    from .sian import sources
    from .stock import owner_origin_keys

    group = sources.merged(owner_origin_keys(tank, owner_id))
    fields = sources._provenance(group, policy)
    return {"is_organic": fields["is_organic"], "certification": fields["certification"],
            "certification_name": group[2] if fields["certification"] else "", "origin_code": fields["origin_code"],
            "origin_specific": fields["origin_specific"],
            "origin_label": origin_label(fields["origin_code"], fields["origin_specific"])}


def _register(tank_id, policy):
    from .sian import OPEN_STATUSES, SENT_STATUSES, ledger

    rows = ledger.candidate_rows([tank_id], statuses=OPEN_STATUSES + SENT_STATUSES)
    return ledger.Simulation(ledger.base_stock([tank_id], policy)).run(ledger.effective(rows))


def _owner_view(tank, owner_id, kg, *, simulation, cold, policy, customers, today, lots=None):
    present = {category: quantize(value) for category, value in simulation.present(tank.id, owner_id).items()}
    category = sorted(present.items(), key=lambda item: (-item[1], item[0]))[0][0] if present else ""
    lots = owner_lots(tank.id, owner_id, lots=lots)
    pending = [lot for lot in lots if lot["pending"]]
    campaigns = {lot["campaign"] for lot in lots}
    mention = category in MENTION_CATEGORIES
    # the harvest campaign only when all the oil comes from it, and only on extra vergine and vergine
    # (Reg. UE 2022/2104 art. 11 par. 1, Q-9)
    harvest = next(iter(campaigns)) if mention and len(campaigns) == 1 and None not in campaigns else ""
    warnings = []
    oldest = pending[0] if pending else None
    due = due_date(oldest["day"]) if oldest else None
    state = due_state(due, today)
    if state == "overdue":
        warnings.append({"code": "classification_overdue", "severity": "warning", "due_on": due.isoformat()})
    elif state == "soon":
        warnings.append({"code": "classification_due_soon", "severity": "warning", "due_on": due.isoformat()})
    classified = [name for name in present if name != PENDING and name]
    if pending and (classified or any(not lot["pending"] for lot in lots)):
        warnings.append({"code": "classified_tank_mixed", "severity": "warning", "categories": sorted(classified)})
    if oldest is not None:
        stage, sample, analysis = _stage(tank.id, owner_id, oldest["moment"])
    else:
        stage, sample, analysis = ("classified" if lots else None), None, None
    mention = mention and cold is not None
    provenance = _provenance(tank, owner_id, policy)
    return {
        "customer": customer_ref(customers.get(owner_id)) if owner_id is not None else None,
        "is_mill": owner_id is None, "kg": text(kg), "category": category or None,
        "categories": {name or "unknown": text(value) for name, value in sorted(present.items())},
        "pending_kg": text(sum((lot["kg"] for lot in pending), Decimal("0"))), "oldest_pending_on": day_iso(oldest["day"]) if oldest else None,
        "due_on": day_iso(due), "due_state": state, "classification_state": stage,
        "latest_sample": {"id": sample.id, "code": sample.code, "sampled_at": iso(sample.sampled_at),
                          "sent_to_lab_on": day_iso(sample.sent_to_lab_on)} if sample else None,
        "latest_analysis": {"id": analysis.id, "report_number": analysis.report_number, "report_date": day_iso(analysis.report_date),
                            "proposed_category": analysis.proposed_category or None} if analysis else None,
        "provenance": provenance, "harvest_campaign": harvest,
        "cold_extraction": bool(mention and cold["cold_extraction"]),
        "first_cold_pressing": bool(mention and cold["first_cold_pressing"]),
        "warnings": warnings,
    }


def _sign_owner(view) -> dict:
    customer = view["customer"]
    provenance = view["provenance"]
    return {
        "customer_number": customer["customer_number"] if customer else None, "is_mill": view["is_mill"],
        "category": view["category"] or "", "origin_code": provenance["origin_code"], "origin_specific": provenance["origin_specific"],
        "is_organic": provenance["is_organic"], "certification": provenance["certification"],
        "cold_extraction": view["cold_extraction"], "first_cold_pressing": view["first_cold_pressing"],
        "harvest_campaign": view["harvest_campaign"],
        # every category of the owner's oil, the "in attesa" too: the sign states the content (art. 5-bis)
        "categories": [{"category": name, "kg": kg} for name, kg in view["categories"].items()],
    }


def sign_content(tank, owners) -> dict:
    """What the sign of ``tank`` shows with the owner views ``owners`` (codes and quantities only)."""
    return {
        "tank_code": tank.code, "sian_code": tank.sian_code,
        "capacity_liters": text(tank.capacity_liters), "capacity_kg": text(tank.capacity_kg),
        "owners": [_sign_owner(view) for view in owners],
    }


def tank_view(tank, *, policy=None, today=None, summaries=None, lots=None) -> dict:
    """The quality view of ``tank`` (module doc); ``summaries`` and ``lots`` (``lots_by_owner``)
    when already computed for many tanks."""
    from ..models import AdminPolicy, Customer
    from .quality_cold import tank_cold_state
    from .stock import tank_summaries

    policy = policy or AdminPolicy.get_current()
    today = today or timezone.localdate()
    summary = (summaries or tank_summaries([tank.id]))[tank.id]
    stocked = [(owner["customer_id"], owner["kg"]) for owner in summary["owners"] if owner["kg"] > 0]
    customers = {customer.id: customer for customer in Customer.objects.filter(pk__in=[owner for owner, _kg in stocked if owner])}
    cold = tank_cold_state(tank.id)
    simulation = _register(tank.id, policy)
    lots = lots if lots is not None else lots_by_owner([tank.id])
    owners = [_owner_view(tank, owner_id, kg, simulation=simulation, cold=cold, policy=policy, customers=customers, today=today,
                          lots=lots)
              for owner_id, kg in stocked]
    content = sign_content(tank, owners)
    printed = (tank.sign_snapshot or {}).get("content") if isinstance(tank.sign_snapshot, dict) else None
    outdated = (printed != content) if printed is not None else bool(owners)
    warnings = [warning for view in owners for warning in view["warnings"]]
    if outdated:
        warnings.insert(0, {"code": "tank_sign_outdated", "severity": "warning", "printed_at": iso(tank.sign_printed_at)})
    return {
        "tank": {"id": tank.id, "code": tank.code, "name": tank.name, "sian_code": tank.sian_code,
                 "capacity_liters": text(tank.capacity_liters), "capacity_kg": text(tank.capacity_kg),
                 "retired": tank.retired_at is not None},
        "kg": text(summary["current_kg"]),
        "cold": cold,
        "owners": owners,
        "sign": {"printed_at": iso(tank.sign_printed_at), "outdated": outdated, "content": content, "printed": printed},
        "warnings": warnings,
    }


def tanks(params):
    """The tanks of the quality view: the active ones, and the retired ones that still hold oil or
    a sign; ``tank_id`` for one."""
    queryset = StorageTank.objects.order_by("code")
    value = (params.get("tank_id") or "").strip()
    if value:
        if not value.isdigit():
            raise QualityError(400, "invalid_filters", "tank_id: un id.", field="tank_id")
        queryset = queryset.filter(pk=int(value))
    return queryset


def visible(items) -> list:
    """The tanks of the view among ``items``: the retired ones only while they hold oil or a sign
    (one summary query)."""
    from .stock import tank_summaries

    items = list(items)
    retired = [tank.id for tank in items if tank.retired_at is not None and tank.sign_snapshot is None]
    stocked = tank_summaries(retired) if retired else {}
    return [tank for tank in items if tank.id not in stocked or stocked[tank.id]["current_kg"] > 0]


def needs_all(params) -> bool:
    """Whether the filters of ``params`` read every tank's view (deadlines, outdated signs)."""
    return bool((params.get("due_state") or "").strip() or (params.get("outdated") or "").strip())


def tank_views(items, *, params=None) -> list:
    """``tank_view`` of many tanks (one summary query), filtered by ``due_state`` (``overdue``,
    ``soon``) and ``outdated=true`` when given."""
    from ..models import AdminPolicy
    from .stock import tank_summaries

    params = params or {}
    items = list(items)
    policy = AdminPolicy.get_current()
    summaries = tank_summaries([tank.id for tank in items])
    today = timezone.localdate()
    shown = [tank for tank in items
             if not (tank.retired_at is not None and summaries[tank.id]["current_kg"] <= 0 and tank.sign_snapshot is None)]
    lots = lots_by_owner([tank.id for tank in shown])
    views = [tank_view(tank, policy=policy, today=today, summaries=summaries, lots=lots) for tank in shown]
    wanted = (params.get("due_state") or "").strip()
    if wanted:
        if wanted not in ("overdue", "soon"):
            raise QualityError(400, "invalid_filters", "due_state: overdue o soon.", field="due_state")
        views = [view for view in views if any(owner["due_state"] == wanted for owner in view["owners"])]
    if (params.get("outdated") or "").strip() == "true":
        views = [view for view in views if view["sign"]["outdated"]]
    return views


# --- the sign (PDF) -----------------------------------------------------------------------------


def _mentions(owner) -> str:
    mentions = []
    if owner["first_cold_pressing"]:
        mentions.append("Prima spremitura a freddo")
    if owner["cold_extraction"]:
        mentions.append("Estratto a freddo")
    if owner["harvest_campaign"]:
        mentions.append(f"Campagna di raccolta {owner['harvest_campaign']}")
    return ", ".join(mentions) or "-"


def _categories(owner) -> list:
    """The rows "Categoria" of an owner: its category, or each category with its kg when it has more."""
    rows = owner.get("categories") or []
    if len(rows) < 2:
        return [("Categoria", oil_categories.label(owner["category"]) or "Da determinare")]
    from .delivery_notes import format_number

    return [("Categoria" if index == 0 else "",
             f"{oil_categories.label(row['category']) or 'Da determinare'}: {format_number(row['kg'])} kg")
            for index, row in enumerate(rows)]


def sign_pdf(tank, content, *, printed_at) -> bytes:
    from io import BytesIO

    from reportlab.lib.units import mm

    from ..models import AppConfiguration
    from . import pdf
    from .bottling import origin_label

    buffer = BytesIO()
    canvas = pdf.new_canvas(buffer, title=f"Cartello {tank.code}")
    width, _height = pdf.page_size("a4")
    margin = pdf.HEADER_MARGIN_MM * mm
    usable = width - 2 * margin
    y = pdf.mill_header(canvas, AppConfiguration.get_current(), title="Cartello del recipiente")
    pdf.register_fonts()
    canvas.setFont(pdf.FONT_BOLD, 36)
    y -= 16 * mm
    canvas.drawString(margin, y, f"Botte {tank.code}")
    y -= 8 * mm
    capacity = f"{content['capacity_liters']} L" + (f" ({content['capacity_kg']} kg)" if content["capacity_kg"] else "")
    rows = [("Codice SIAN", content["sian_code"] or "-"), ("Capacità totale", capacity),
            ("Aggiornato il", timezone.localtime(printed_at).strftime("%d/%m/%Y %H:%M"))]
    y = pdf.draw_table(canvas, rows, x=margin, y=y, widths=[45 * mm, usable - 45 * mm], font_size=12) - 6 * mm
    # one block per owner: the category in full, readable from the floor
    for owner in content["owners"]:
        block = [
            ("Proprietario", "Frantoio" if owner["is_mill"] else f"Cliente n. {owner['customer_number']}"),
            *_categories(owner),
            ("Origine", origin_label(owner["origin_code"], owner["origin_specific"])),
            ("Biologico", "Sì" if owner["is_organic"] else "No"),
            ("Indicazioni facoltative", _mentions(owner)),
        ]
        y = pdf.draw_table(canvas, block, x=margin, y=y, widths=[45 * mm, usable - 45 * mm], font_size=12) - 5 * mm
    if not content["owners"]:
        y = pdf.draw_table(canvas, [("Contenuto", "Botte vuota")], x=margin, y=y, widths=[45 * mm, usable - 45 * mm],
                           font_size=12) - 5 * mm
    pdf.draw_table(canvas, [(SIGN_NOTE,)], x=margin, y=y, widths=[usable], font_size=9)
    canvas.showPage()
    canvas.save()
    return buffer.getvalue()


def print_sign(tank_id, *, actor):
    """The sign of the tank printed now: its content recorded (``sign_printed_at``,
    ``sign_snapshot``) and the PDF. Returns ``(tank, pdf bytes)``; 404."""
    from .stock import lock_tanks

    with transaction.atomic():
        tank = lock_tanks(tank_id).get(tank_id)
        if tank is None:
            raise QualityError(404, "not_found", "Botte non trovata.")
        view = tank_view(tank)
        content = view["sign"]["content"]
        now = timezone.now()
        tank.sign_printed_at = now
        tank.sign_snapshot = {"content": content, "printed_by_id": getattr(user_or_none(actor), "id", None)}
        tank.save(update_fields=["sign_printed_at", "sign_snapshot"])
        audit("quality.sign_printed", {"tank_id": tank.id, "tank_code": tank.code, "owners": len(content["owners"]),
                                       "categories": sorted({owner["category"] for owner in content["owners"]})},
              actor=actor, target=tank, after={"content": content})
        publish(actor=actor, tank_id=tank.id)
        document = sign_pdf(tank, content, printed_at=now)
    return tank, document
