"""The facts of the system and what each one registers at the SIAN (docs/specs/amministrazione-
parere-ondata-f.md §2, "Dagli eventi ai codici"; every code ``verified=False`` until checked).

``spec_for(source_key)`` reads the fact behind a stable key and returns what its line holds (a
``dict``, below), or None when the fact is not there (any more), happened before
``sian_registry_start_date``, or registers nothing:

| Key | Fact | Code |
|---|---|---|
| ``batch:<id>:T0A`` | a milling completed with oil, given back at once (``sian_mode`` t0a or "") | T0A, no tank; all the oil, molenda included; olives of the partita |
| ``batch:<id>:T0B`` | a milling completed with oil into a tank | T0B with the tank |
| ``movement:<id>`` of a ``molenda_unload`` | the molenda of a T0B out of the customer's tank | T6, document "see the notes" |
| ``movement:<id>`` of a ``return_bulk`` | a withdrawal of bulk oil | T6, document from the bulk DDT when there is one |
| ``movement:<id>`` of a ``molenda_load`` | the molenda into the mill's tank | C4 of the mill, document "see the notes" |
| ``movement:<id>`` of a ``loss`` | a loss | TP1 (a customer's oil) or SP (the mill's) |
| ``movement:<out id>`` of a ``transfer_out`` | a transfer (with its ``transfer_in``) | T12 / M1, or T16 / M2 when the destination holds oil of another origin (DOP/IGP) |
| ``mix:<id>`` of a ``milling_load``/``molenda_load`` with ``qualification_after`` | a mix of provenance confirmed in a tank | none: ``needs_code`` with a suggestion, T11 for a customer, N (origin) or O1 (qualification) for the mill |
| ``run:<id>`` | a bottling run (ADM-3) | TL (labelled) or TL1: kg unloaded, litres obtained, lot |
| ``ddt:<id>:run:<run id>`` | a delivery note issued, per lot | T9: litres, lot, DDT number/year and date |
| ``settlement:<id>:c4`` | a molenda without a tank (policy) | C4 without a tank: the ``tank_code`` check blocks it |

No line for ``milling_load``, ``correction`` (the T0B's ``batch:*`` follows the oil),
``opening_balance``, ``legacy`` (the base of the register) and ``bottling_unload`` (the TL).

The spec: the links (``customer_id`` None = the mill; ``tank_id``, ``tank_to_id``,
``bottling_run_id``, ``delivery_note_id``, ``ticket_id``, ``milling_batch_id``,
``tank_movement_id``, ``settlement_id``), ``code`` (or ``needs_code`` with ``suggested_code``),
``operation_date`` (the local day of the fact) and, for T0A/T0B, ``date_bounds`` (first weighing,
completion); the quantities (kg with 2 decimals; litres only for the packaged oil); the oil
(``category`` with its ``category_mode``: ``load`` a default the office may change, ``derived``
from the register's stock of the tank, ``fixed`` from the bottling run; ``category_end``,
provenance and origin); the document the source gives (``document_*``) and default ``notes``.
"""

import re
from datetime import datetime, time

from django.db.models import Q
from django.utils import timezone

from ...models import (
    AdminPolicy,
    BottlingRun,
    DeliveryNote,
    DeliveryNoteLine,
    MillingBatch,
    OilSettlement,
    SianOperation,
    TankMovement,
    Weighing,
)
from ..partita import partita_group_key
from . import CATEGORY_PENDING, CENT, DEFAULT_CATEGORY, ORIGIN_DOP_IGP, ZERO, ledger, normalize_category, quantize

TM = TankMovement
ANY = object()

KEY_PATTERN = re.compile(
    r"^(?:batch:(?P<batch>\d+):(?P<mode>T0A|T0B)|movement:(?P<movement>\d+)|mix:(?P<mix>\d+)|run:(?P<run>\d+)"
    r"|ddt:(?P<ddt>\d+):run:(?P<ddt_run>\d+)|settlement:(?P<settlement>\d+):c4)$"
)
MOVEMENT_KINDS = (TM.KIND_MOLENDA_UNLOAD, TM.KIND_RETURN_BULK, TM.KIND_MOLENDA_LOAD, TM.KIND_LOSS, TM.KIND_TRANSFER_OUT)
MIX_KINDS = (TM.KIND_MILLING_LOAD, TM.KIND_MOLENDA_LOAD)  # a transfer's mix is its own T16/M2
MOLENDA_T6_NOTE = "Scarico di olio dal conto terzi per acquisto diretto del frantoio (molenda)"
DOCUMENT_TYPES = frozenset(code for code, _label in SianOperation.DOCUMENT_TYPE_CHOICES if code)


# --- keys --------------------------------------------------------------------------------------


def batch_key(batch_id, mode) -> str:
    return f"batch:{batch_id}:{mode}"


def movement_key(movement_id) -> str:
    return f"movement:{movement_id}"


def mix_key(movement_id) -> str:
    return f"mix:{movement_id}"


def run_key(run_id) -> str:
    return f"run:{run_id}"


def ddt_key(note_id, run_id) -> str:
    return f"ddt:{note_id}:run:{run_id}"


def settlement_key(settlement_id) -> str:
    return f"settlement:{settlement_id}:c4"


def parse_key(source_key):
    """The match of a valid source key, else None."""
    return KEY_PATTERN.match(source_key or "")


def valid_key(source_key) -> bool:
    return parse_key(source_key) is not None


# --- reading the facts -------------------------------------------------------------------------


def local_day(moment):
    return timezone.localtime(moment).date()


def _before_start(day, policy) -> bool:
    start = policy.sian_registry_start_date
    return start is not None and day < start


def _is_reversed(movement_id) -> bool:
    return TM.objects.filter(reverses_id=movement_id).exists()


def batch_oil_kg(batch):
    """The kg of a batch's oil (its litres × its density when recorded in litres), None without."""
    if batch.oil_kg is not None and batch.oil_kg > 0:
        return quantize(batch.oil_kg)
    liters = batch.oil_liters or ZERO
    if liters > 0:
        from ..stock import config_density

        return quantize(liters * (batch.oil_density_kg_per_l or config_density()))
    return None


def ticket_origin(ticket_id) -> tuple:
    """``(is_organic, certification, certification_name)`` of a partita (F2): its deliveries share
    one group; a partita typed by hand is conventional."""
    if ticket_id is None:
        return (False, "", "")
    weighing = (
        Weighing.objects.filter(queue_ticket_id=ticket_id).order_by("occurred_at", "id")
        .only("is_organic", "certification", "certification_name").first()
    )
    return partita_group_key(weighing) if weighing is not None else (False, "", "")


def groups_before(tank_id, movement, *, owner_id=ANY) -> set:
    """The provenance groups ``(is_organic, certification, certification_name)`` of the oil in
    ``tank_id`` just before ``movement`` (of ``owner_id``, None the mill; ANY: every owner), as
    services.stock reads them: for each owner with a positive stock, its live loads since its stock
    last went to zero; a load that mixed provenance gives its qualification to every owner there."""
    from ..stock import ORIGIN_KINDS

    cutoff = Q(moved_at__lt=movement.moved_at) | Q(moved_at=movement.moved_at, id__lt=movement.id)
    rows = list(
        TM.objects.filter(storage_tank_id=tank_id).filter(cutoff).order_by("moved_at", "id")
        .values_list("id", "owner_id", "kind", "direction", "kg", "ticket_id", "origin_keys", "reverses_id", "qualification_after")
    )
    reversed_ids = {row[7] for row in rows if row[7] is not None}
    state = {}
    for movement_id, owner, kind, direction, kg, ticket_id, keys, _reverses, qualification in rows:
        entry = state.setdefault(owner, [ZERO, []])
        entry[0] += (kg or ZERO) * direction
        live_load = direction == TM.DIRECTION_IN and kind in ORIGIN_KINDS and movement_id not in reversed_ids
        if live_load and (ticket_id is not None or keys):
            entry[1].append((ticket_id, keys))
        if entry[0] <= 0:
            entry[1] = []
        if qualification and live_load:
            for other in state.values():
                if other[0] > 0:
                    other[1] = [(None, qualification)]
    groups = set()
    for owner, (stock_kg, loads) in state.items():
        if stock_kg <= 0 or (owner_id is not ANY and owner != owner_id):
            continue
        for ticket_id, keys in loads:
            if keys:
                groups.update(tuple(group) for group in keys)
            else:
                groups.add(ticket_origin(ticket_id))
    return groups


def merged(groups) -> tuple:
    """The provenance a mix of ``groups`` keeps: organic only when all are, a certification only
    when all share it (services.stock.merged_qualification); conventional without groups."""
    groups = [tuple(group) for group in groups]
    if not groups:
        return (False, "", "")
    certifications = {(group[1], group[2]) for group in groups}
    certification, name = next(iter(certifications)) if len(certifications) == 1 else ("", "")
    return (all(group[0] for group in groups), certification, name)


def origin_changed(present, incoming) -> bool:
    """Whether oil of ``incoming`` groups changes the origin (DOP/IGP) of the oil ``present`` in a
    tank: both there and their certifications differ."""
    if not present or not incoming:
        return False
    return len({(group[1], group[2]) for group in set(present) | set(incoming)}) > 1


def _provenance(group, policy) -> dict:
    """The provenance fields of a line from a group: DOP/IGP take the origin "13" (atto a divenire)
    and the denomination (guida v6 §7.6); the others the policy's default macro-area."""
    is_organic, certification, name = group
    if certification:
        return {"is_organic": bool(is_organic), "certification": certification, "origin_code": ORIGIN_DOP_IGP,
                "origin_specific": (name or "")[:60]}
    return {"is_organic": bool(is_organic), "certification": "", "origin_code": policy.sian_default_origin_code or "1",
            "origin_specific": ""}


def _spec(source_key, **fields) -> dict:
    spec = {
        "source_key": source_key, "code": None, "needs_code": False, "suggested_code": "",
        "operation_date": None, "date_bounds": None, "moment": None,
        "customer_id": None, "is_third_party": False, "tank_id": None, "tank_to_id": None, "bottling_run_id": None,
        "delivery_note_id": None, "ticket_id": None, "milling_batch_id": None, "tank_movement_id": None,
        "settlement_id": None, "olives_kg": None, "oil_kg": None, "oil_liters": None,
        "category": "", "category_mode": "load", "category_end": "", "category_end_follows": False, "certification": "",
        "is_organic": False, "origin_code": "", "origin_specific": "", "document_type": "", "document_number": "",
        "document_date": None, "notes": "",
    }
    spec.update(fields)
    return spec


def _derived(spec, tank_id, owner_id, policy, *, with_end=False):
    """The category of an unload from the register's stock of (tank, owner) on its day; with
    ``with_end`` (a transfer, a mix) the category at the end is the same."""
    category = ledger.derived_category(tank_id, owner_id, on=spec["operation_date"], exclude_key=spec["source_key"], policy=policy)
    spec["category"] = category
    spec["category_mode"] = "derived"
    if with_end:
        spec["category_end"] = category
        spec["category_end_follows"] = True
    return spec


def load_category_of_ticket(ticket_id) -> str:
    """The category of the oil of a partita in the register: its T0A/T0B line's, else the default."""
    if ticket_id is None:
        return DEFAULT_CATEGORY
    batch_id = MillingBatch.objects.filter(ticket_id=ticket_id).values_list("id", flat=True).first()
    if batch_id is None:
        return DEFAULT_CATEGORY
    category = (
        SianOperation.objects.filter(source_key__in=[batch_key(batch_id, mode) for mode in ("T0A", "T0B")])
        .exclude(status="cancelled").order_by("-revision", "-id").values_list("category", flat=True).first()
    )
    return category or DEFAULT_CATEGORY


# --- the specs ---------------------------------------------------------------------------------


def _customer_document(ticket_id):
    """The customer's transport documents of the olives (ADM-1, ``customer_document_*``): type,
    numbers (joined, 40 characters at most) and the latest date; empty without any."""
    rows = list(
        Weighing.objects.filter(queue_ticket_id=ticket_id).exclude(customer_document_number="")
        .order_by("occurred_at", "id").values_list("customer_document_number", "customer_document_date")
    )
    if not rows:
        return "", "", None
    numbers = list(dict.fromkeys(number.strip() for number, _date in rows if number.strip()))
    dates = [day for _number, day in rows if day is not None]
    return "customer_ddt", ", ".join(numbers)[:40], max(dates) if dates else None


def _batch_bounds(batch, completion_day):
    first = (
        Weighing.objects.filter(queue_ticket_id=batch.ticket_id).order_by("occurred_at").values_list("occurred_at", flat=True).first()
    )
    start = local_day(first) if first is not None else (local_day(batch.started_at) if batch.started_at else completion_day)
    return (min(start, completion_day), completion_day)


def batch_spec(batch_id, mode, policy):
    batch = MillingBatch.objects.select_related("ticket").filter(pk=batch_id).first()
    if batch is None or batch.completed_at is None:
        return None
    current = "T0B" if batch.sian_mode == MillingBatch.SIAN_MODE_T0B else "T0A"
    if current != mode:
        return None
    kg = batch_oil_kg(batch)
    if kg is None or kg <= 0:
        return None
    day = local_day(batch.completed_at)
    if _before_start(day, policy):
        return None
    ticket = batch.ticket
    document_type, document_number, document_date = _customer_document(ticket.id)
    return _spec(
        batch_key(batch.id, mode), code=mode, operation_date=day, date_bounds=_batch_bounds(batch, day), moment=batch.completed_at,
        customer_id=ticket.customer_id, is_third_party=True, tank_id=batch.storage_tank_id if mode == "T0B" else None,
        ticket_id=ticket.id, milling_batch_id=batch.id, olives_kg=quantize(ticket.olives_kg), oil_kg=kg,
        category=CATEGORY_PENDING, category_mode="load", document_type=document_type, document_number=document_number,
        document_date=document_date, **_provenance(ticket_origin(ticket.id), policy),
    )


def _bulk_document(movement):
    """The document of a withdrawal: the issued DDT of its bulk line, else the reference typed."""
    line = (
        DeliveryNoteLine.objects.filter(tank_movement_id=movement.id, kind=DeliveryNoteLine.KIND_BULK,
                                        note__status=DeliveryNote.STATUS_ISSUED)
        .select_related("note").order_by("-note__issued_on", "-note_id").first()
    )
    if line is not None:
        return "ddt", f"{line.note.number}/{line.note.year}", line.note.issued_on
    if movement.document_ref:
        return "ddt", movement.document_ref[:40], None
    return "", "", None


def _partita_label(ticket):
    return f"partita {ticket.queue_number}/{ticket.campaign.label}" if ticket is not None else ""


def movement_spec(movement_id, policy):
    movement = TM.objects.select_related("ticket__campaign", "storage_tank").filter(pk=movement_id).first()
    if movement is None or movement.kind not in MOVEMENT_KINDS or _is_reversed(movement.id):
        return None
    day = local_day(movement.moved_at)
    if _before_start(day, policy):
        return None
    common = {
        "operation_date": day, "moment": movement.moved_at, "customer_id": movement.owner_id,
        "is_third_party": movement.owner_id is not None, "tank_id": movement.storage_tank_id,
        "tank_movement_id": movement.id, "ticket_id": movement.ticket_id, "settlement_id": movement.settlement_id,
        "oil_kg": quantize(movement.kg),
    }
    key = movement_key(movement.id)
    kind = movement.kind
    if kind == TM.KIND_MOLENDA_UNLOAD:
        groups = groups_before(movement.storage_tank_id, movement, owner_id=movement.owner_id)
        label = _partita_label(movement.ticket)
        spec = _spec(key, code="T6", document_type="see_notes",
                     notes=f"{MOLENDA_T6_NOTE}, {label}; riferimento alla fattura d'acquisto: da indicare." if label
                     else f"{MOLENDA_T6_NOTE}; riferimento alla fattura d'acquisto: da indicare.",
                     **common, **_provenance(merged(groups), policy))
        return _derived(spec, movement.storage_tank_id, movement.owner_id, policy)
    if kind == TM.KIND_RETURN_BULK:
        groups = groups_before(movement.storage_tank_id, movement, owner_id=movement.owner_id)
        document_type, document_number, document_date = _bulk_document(movement)
        spec = _spec(key, code="T6", document_type=document_type, document_number=document_number,
                     document_date=document_date, **common, **_provenance(merged(groups), policy))
        return _derived(spec, movement.storage_tank_id, movement.owner_id, policy)
    if kind == TM.KIND_LOSS:
        groups = groups_before(movement.storage_tank_id, movement, owner_id=movement.owner_id)
        code = "TP1" if movement.owner_id is not None else "SP"
        spec = _spec(key, code=code, notes=(movement.reason or "")[:300], **common, **_provenance(merged(groups), policy))
        return _derived(spec, movement.storage_tank_id, movement.owner_id, policy)
    if kind == TM.KIND_MOLENDA_LOAD:
        label = _partita_label(movement.ticket)
        return _spec(key, code="C4", document_type="see_notes",
                     notes=f"Carico olio da molenda, {label}." if label else "Carico olio da molenda.",
                     category=load_category_of_ticket(movement.ticket_id), category_mode="load",
                     **{**common, "customer_id": None, "is_third_party": False}, **_provenance(ticket_origin(movement.ticket_id), policy))
    # a transfer: keyed on its out, registered once its in exists
    into = TM.objects.filter(pair_id=movement.id, kind=TM.KIND_TRANSFER_IN).first()
    if into is None or _is_reversed(into.id):
        return None
    incoming = {tuple(group) for group in (into.origin_keys or [])} or groups_before(
        movement.storage_tank_id, movement, owner_id=movement.owner_id)
    present = groups_before(into.storage_tank_id, into)
    changed = origin_changed(present, incoming)
    third = movement.owner_id is not None
    code = ("T16" if changed else "T12") if third else ("M2" if changed else "M1")
    spec = _spec(key, code=code, tank_to_id=into.storage_tank_id, notes=(movement.reason or "")[:300], **common,
                 **_provenance(merged(incoming), policy))
    return _derived(spec, movement.storage_tank_id, movement.owner_id, policy, with_end=True)


def mix_spec(movement_id, policy):
    movement = TM.objects.select_related("storage_tank").filter(pk=movement_id).first()
    if movement is None or movement.kind not in MIX_KINDS or not movement.qualification_after or _is_reversed(movement.id):
        return None
    day = local_day(movement.moved_at)
    if _before_start(day, policy):
        return None
    after = tuple(movement.qualification_after[0])
    present = groups_before(movement.storage_tank_id, movement)
    changed = origin_changed(present, {ticket_origin(movement.ticket_id)})
    third = movement.owner_id is not None
    suggested = "T11" if third else ("N" if changed else "O1")
    qualification = ("biologico" if after[0] else "non biologico") + (f", {after[1].upper()} {after[2]}".rstrip() if after[1] else "")
    notes = (f"Miscela di olio di provenienza diversa nella botte {movement.storage_tank.code}: dopo il carico l'olio è "
             f"{qualification}. Codice da scegliere (olio di terzi: T11 o T16; olio del frantoio: N o O1).")
    spec = _spec(mix_key(movement.id), needs_code=True, suggested_code=suggested, operation_date=day, moment=movement.moved_at,
                 customer_id=movement.owner_id, is_third_party=third, tank_id=movement.storage_tank_id,
                 tank_movement_id=movement.id, ticket_id=movement.ticket_id, oil_kg=ledger.owner_balance_after(movement),
                 notes=notes[:1000], **_provenance(after, policy))
    return _derived(spec, movement.storage_tank_id, movement.owner_id, policy, with_end=True)


def run_spec(run_id, policy):
    run = BottlingRun.objects.filter(pk=run_id).first()
    if run is None or run.reversed_at is not None or _before_start(run.performed_on, policy):
        return None
    group = (bool(run.is_organic), run.certification or "", "")
    if run.certification:
        movement = TM.objects.filter(pk=run.tank_movement_id).first()
        names = {name for _organic, certification, name in (groups_before(run.tank_id, movement, owner_id=run.owner_id)
                                                            if movement else ()) if certification == run.certification and name}
        group = (bool(run.is_organic), run.certification, next(iter(names)) if len(names) == 1 else "")
    provenance = _provenance(group, policy)
    if run.origin_code:
        provenance["origin_code"] = run.origin_code
    spec = _spec(run_key(run.id), code="TL" if run.labelled else "TL1", operation_date=run.performed_on, moment=run.performed_at,
                 customer_id=run.owner_id, is_third_party=True, tank_id=run.tank_id, bottling_run_id=run.id,
                 tank_movement_id=run.tank_movement_id, oil_kg=quantize(run.bulk_kg), oil_liters=quantize(run.liters_obtained),
                 category=normalize_category(run.category), category_mode="fixed", **provenance)
    if not spec["category"]:
        return _derived(spec, run.tank_id, run.owner_id, policy)
    return spec


def ddt_spec(note_id, run_id, policy):
    note = DeliveryNote.objects.filter(pk=note_id).first()
    if note is None or note.status != DeliveryNote.STATUS_ISSUED or _before_start(note.issued_on, policy):
        return None
    lines = list(DeliveryNoteLine.objects.filter(note_id=note.id, kind=DeliveryNoteLine.KIND_PACKAGED, run_id=run_id))
    if not lines:
        return None
    run = BottlingRun.objects.filter(pk=run_id).first()
    liters = sum((line.liters or ZERO for line in lines), ZERO).quantize(CENT)
    provenance = _provenance((bool(run.is_organic), run.certification or "", ""), policy)
    if run.origin_code:
        provenance["origin_code"] = run.origin_code
    return _spec(ddt_key(note.id, run_id), code="T9", operation_date=note.issued_on,
                 moment=timezone.make_aware(datetime.combine(note.issued_on, time.min)),
                 customer_id=note.customer_id, is_third_party=True, bottling_run_id=run.id, delivery_note_id=note.id,
                 oil_liters=liters, category=normalize_category(run.category) or DEFAULT_CATEGORY, category_mode="fixed",
                 document_type="ddt", document_number=f"{note.number}/{note.year}", document_date=note.issued_on, **provenance)


def settlement_spec(settlement_id, policy):
    settlement = OilSettlement.objects.select_related("ticket__campaign").filter(pk=settlement_id).first()
    if settlement is None or settlement.tank_movement_id is not None or not settlement.molenda_kg or settlement.molenda_kg <= 0:
        return None
    day = local_day(settlement.delivered_at)
    if _before_start(day, policy):
        return None
    label = _partita_label(settlement.ticket)
    return _spec(settlement_key(settlement.id), code="C4", operation_date=day, moment=settlement.delivered_at,
                 ticket_id=settlement.ticket_id, settlement_id=settlement.id, oil_kg=quantize(settlement.molenda_kg),
                 category=load_category_of_ticket(settlement.ticket_id), category_mode="load", document_type="see_notes",
                 notes=f"Carico olio da molenda, {label}: botte da indicare (molenda senza botte)."[:1000],
                 **_provenance(ticket_origin(settlement.ticket_id), policy))


def spec_for(source_key, *, policy=None):
    """The spec of ``source_key`` (module doc), or None."""
    match = parse_key(source_key)
    if match is None:
        return None
    policy = policy or AdminPolicy.get_current()
    groups = match.groupdict()
    if groups["batch"]:
        return batch_spec(int(groups["batch"]), groups["mode"], policy)
    if groups["movement"]:
        return movement_spec(int(groups["movement"]), policy)
    if groups["mix"]:
        return mix_spec(int(groups["mix"]), policy)
    if groups["run"]:
        return run_spec(int(groups["run"]), policy)
    if groups["ddt"]:
        return ddt_spec(int(groups["ddt"]), int(groups["ddt_run"]), policy)
    return settlement_spec(int(groups["settlement"]), policy)


def keys_of_movement(movement) -> list:
    """The source keys a movement may give: its own (a transfer's on its out) and its mix."""
    keys = []
    if movement.kind == TM.KIND_TRANSFER_IN:
        if movement.pair_id is not None:
            keys.append(movement_key(movement.pair_id))
    elif movement.kind in MOVEMENT_KINDS:
        keys.append(movement_key(movement.id))
    if movement.kind in MIX_KINDS:
        keys.append(mix_key(movement.id))
    return keys
