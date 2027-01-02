"""The facts of the system the register has no line to record from (UC-SIA-04, docs/specs/sian-fatti-senza-riga.md):
never a line, the last one discarded or rejected, or sent as a cancellation. Read only: a manual entry passes through
``review.record_manual``, a draft through ``register.rebuild``. For STAFF: a subject by number and name, as on a line."""

from datetime import timedelta

from django.db.models import Q
from django.utils import timezone

from ...models import (
    BottlingRun,
    Campaign,
    Customer,
    MillingBatch,
    QueueTicket,
    SianOperation,
    StorageTank,
    TankMovement,
)
from .. import countries
from ..common import day_iso, start_of, text
from . import CANCEL, CANCELLED, OPEN_STATUSES, REJECTED, SENT_STATUSES, SianError, bodies, register, sources

NONE, DISCARDED, REJECTED_LINE, CANCELLED_AT_SIAN = "none", "discarded", "rejected", "cancelled_at_sian"
REASONS = (NONE, DISCARDED, REJECTED_LINE, CANCELLED_AT_SIAN)
# a draft is created only for a fact with no line ever or whose registration the SIAN holds cancelled
DRAFTABLE = (NONE, CANCELLED_AT_SIAN)
# the first part of a source key (sources.KEY_PATTERN), never a manual line
KINDS = ("batch", "movement", "mix", "run", "ddt", "settlement", "declass", "classification", "pomace", "pomace_inventory",
         "intake", "intake_day", "sale", "retail", "fg_movement", "dop_cert")
Q_MAX = 60


def kind_of(source_key) -> str:
    return source_key.split(":", 1)[0]


def reason_of(rows):
    """Why a fact with the lines ``[(revision, status, action)]`` has none to record from; None if it has one."""
    if not rows:
        return NONE
    if any(status in OPEN_STATUSES for _revision, status, _action in rows):
        return None
    sent = [row for row in rows if row[1] in SENT_STATUSES]
    if sent and max(sent)[2] != CANCEL:
        return None  # registered at the SIAN: a correction starts from its line
    status = max(rows)[1]
    if status == CANCELLED:
        return DISCARDED
    if status == REJECTED:
        return REJECTED_LINE
    return CANCELLED_AT_SIAN


def _values(raw, allowed, field):
    wanted = [item.strip() for item in (raw or "").split(",") if item.strip()]
    if any(item not in allowed for item in wanted):
        raise SianError(400, "invalid_filters", f"Valori ammessi: {', '.join(allowed)}.", field=field)
    return set(wanted)


def _period(params):
    from .review import parse_day

    since = parse_day(params.get("since"), "since", required=False, not_future=False)
    until = parse_day(params.get("until"), "until", required=False, not_future=False)
    since = since or Campaign.bounds_for(timezone.localdate())[1]  # the current campaign, from 1 July
    if until is not None and until < since:
        raise SianError(400, "invalid_filters", "La data finale precede quella iniziale.", field="until")
    return since, until


def _related(specs) -> dict:
    """The subjects, tanks, lots, partite and tank movements of ``specs`` (one query each)."""
    def ids(field):
        return {spec[field] for spec in specs if spec[field]}

    return {
        "customer_id": Customer.objects.in_bulk(ids("customer_id")),
        "tank_id": StorageTank.objects.in_bulk(ids("tank_id")),
        "bottling_run_id": BottlingRun.objects.in_bulk(ids("bottling_run_id")),
        "ticket_id": QueueTicket.objects.select_related("campaign").in_bulk(ids("ticket_id")),
        "tank_movement_id": TankMovement.objects.in_bulk(ids("tank_movement_id")),
    }


def _groups(keys) -> dict:
    return {key: sources.parse_key(key).groupdict() for key in keys}


def _ids(groups, *names) -> set:
    return {int(group[name]) for group in groups.values() for name in names if group.get(name)}


def _silent_batches(keys) -> set:
    """The keys of millings that register nothing: the modes a milling does not use, a milling with no oil (the rules
    of ``sources.batch_spec``, read in one query)."""
    groups = {key: group for key, group in _groups(keys).items() if group["batch"]}
    batches = {row["id"]: row for row in MillingBatch.objects.filter(pk__in=_ids(groups, "batch")).values(
        "id", "sian_mode", "own_codes", "oil_kg", "oil_liters", "storage_tank_id", "ticket__account", "ticket__olives_kg")}
    silent = set()
    for key, group in groups.items():
        batch = batches.get(int(group["batch"]))
        if batch is None:
            silent.add(key)
            continue
        oil = bool(batch["oil_kg"] and batch["oil_kg"] > 0) or bool(batch["oil_liters"] and batch["oil_liters"] > 0)
        own = batch["ticket__account"] == QueueTicket.ACCOUNT_OWN and batch["sian_mode"] == MillingBatch.SIAN_MODE_OWN
        mode = group["mode"]
        if mode in sources.OWN_BATCH_CODES:
            codes = ("B0", "B2") if batch["own_codes"] == MillingBatch.OWN_CODES_B0_B2 else ("B3",)
            olives = bool(batch["ticket__olives_kg"] and batch["ticket__olives_kg"] > 0)
            registers = (own and batch["storage_tank_id"] is not None and mode in codes and (mode == "B0" or oil)
                         and (mode == "B2" or olives))
        else:
            registers = batch["ticket__account"] != QueueTicket.ACCOUNT_OWN and batch["sian_mode"] != MillingBatch.SIAN_MODE_OWN and oil
        if not registers:
            silent.add(key)
    return silent


def _silent_links(keys) -> set:
    """The keys whose fact lost the record it registers from, which ``register._fact_keys`` does not read (the rules of
    ``sources.sale_spec``, ``pomace_inventory_spec`` and ``movement_spec``, one query each)."""
    from ...models import BulkOilSaleLine, OilPurchase, PomaceMovement

    groups = _groups(keys)
    silent = set()
    sales = _ids(groups, "sale")
    if sales:
        live = set(BulkOilSaleLine.objects.filter(pk__in=sales, tank_movement__reversed_by__isnull=True).values_list("id", flat=True))
        silent.update(key for key, group in groups.items() if group["sale"] and int(group["sale"]) not in live)
    counted = _ids(groups, "pomace_inventory")
    if counted:
        first = {}  # the first difference of each inventory, as the spec reads it
        for inventory_id, reversal in (PomaceMovement.objects.filter(inventory_id__in=counted, kind__in=[
                PomaceMovement.KIND_LOSS, PomaceMovement.KIND_SURPLUS]).order_by("inventory_id", "id")
                .values_list("inventory_id", "reversed_by")):
            first.setdefault(inventory_id, reversal)
        silent.update(key for key, group in groups.items() if group["pomace_inventory"]
                      and first.get(int(group["pomace_inventory"]), True) is not None)
    movements = _ids(groups, "movement")
    moved = dict(TankMovement.objects.filter(pk__in=movements, kind__in=[
        TankMovement.KIND_PURCHASE_LOAD, TankMovement.KIND_SOLD_TO_MILL_UNLOAD, TankMovement.KIND_TRANSFER_OUT])
        .values_list("id", "kind")) if movements else {}
    if moved:
        bought = set()
        for load, unload in OilPurchase.objects.filter(voided_at__isnull=True).filter(
                Q(load_movement_id__in=list(moved)) | Q(unload_movement_id__in=list(moved))).values_list("load_movement_id",
                                                                                                         "unload_movement_id"):
            bought.update((load, unload))
        paired = set(TankMovement.objects.filter(pair_id__in=list(moved), kind=TankMovement.KIND_TRANSFER_IN,
                                                 reversed_by__isnull=True).values_list("pair_id", flat=True))
        for key, group in groups.items():
            movement_id = int(group["movement"]) if group["movement"] else None
            kind = moved.get(movement_id)
            if kind is not None and movement_id not in (paired if kind == TankMovement.KIND_TRANSFER_OUT else bought):
                silent.add(key)
    return silent


def _silent_uncertain(found, policy) -> set:
    """The facts of ``found`` (``[(key, reason)]``) of the kinds whose register line rests on quantities read from their
    fact (a declassification, a labelling, the O0 of a lot): they read it. A transfer whose line exists was synced with
    its declassifications: those that never had a line need none."""
    # one read per fact, bounded by the transfers and the lots labelled or reclassified without an open line, never by the
    # millings: their litres come from the lot's movements and DDTs around its moment, which no single query gives
    reasons = dict(found)
    groups = _groups(reasons)
    synced = set(SianOperation.objects.filter(source_key__in=[sources.movement_key(pk) for pk in _ids(groups, "declass")])
                 .values_list("source_key", flat=True))
    silent = set()
    for key, group in groups.items():
        if group["declass"] and reasons[key] == NONE and sources.movement_key(group["declass"]) in synced:
            silent.add(key)
        elif group["declass"] or group["run_step"] or group["classification_run"]:
            if sources.spec_for(key, policy=policy) is None:
                silent.add(key)
    return silent


def _key_texts(keys) -> dict:
    """``{key: [texts]}`` the search reads: the key, the code of its line and the partita, subject, tank and lot of its
    fact, read with a query per kind (sources' rules for the codes)."""
    from ...models import (
        BulkOilSaleLine,
        DeliveryNote,
        DopCertification,
        FinishedGoodsMovement,
        OilClassification,
        OilPurchase,
        OilSettlement,
        OliveIntake,
        PomaceMovement,
    )

    groups = _groups(keys)
    batches = MillingBatch.objects.select_related("ticket__campaign", "ticket__customer", "storage_tank").in_bulk(_ids(groups, "batch"))
    moved = FinishedGoodsMovement.objects.select_related("counterparty").in_bulk(_ids(groups, "fg_movement"))
    runs = BottlingRun.objects.select_related("owner", "tank").in_bulk(
        _ids(groups, "run", "ddt_run", "classification_run", "retail_run") | {item.run_id for item in moved.values()})
    notes = DeliveryNote.objects.select_related("customer").in_bulk(_ids(groups, "ddt"))
    movements = TankMovement.objects.select_related("storage_tank", "owner", "ticket__campaign", "ticket__customer").in_bulk(
        _ids(groups, "movement", "mix", "declass"))
    bought = {row.load_movement_id: row.supplier for row in OilPurchase.objects.select_related("supplier").filter(
        load_movement_id__in=_ids(groups, "movement"))}
    owners = Customer.objects.in_bulk({int(group["declass_side"].split(":")[1]) for group in groups.values()
                                       if group["declass_side"] and group["declass_side"].split(":")[-1].isdigit()})
    settlements = OilSettlement.objects.select_related("ticket__campaign", "ticket__customer").in_bulk(_ids(groups, "settlement"))
    classified = OilClassification.objects.select_related("tank", "owner").in_bulk(_ids(groups, "classification"))
    sales = BulkOilSaleLine.objects.select_related("sale__buyer", "sale__recipient", "tank").in_bulk(_ids(groups, "sale"))
    pomace = PomaceMovement.objects.select_related("owner", "counterparty").in_bulk(_ids(groups, "pomace"))
    counted = dict(PomaceMovement.objects.filter(inventory_id__in=_ids(groups, "pomace_inventory"),
                                                 kind__in=[PomaceMovement.KIND_LOSS, PomaceMovement.KIND_SURPLUS])
                   .values_list("inventory_id", "kind"))
    intakes = OliveIntake.objects.select_related("supplier").in_bulk(_ids(groups, "intake"))
    suppliers = Customer.objects.in_bulk(_ids(groups, "intake_day_supplier"))
    certified = DopCertification.objects.select_related("tank").in_bulk(_ids(groups, "dop_cert"))

    def of(code="", *customers, tank=None, ticket=None, run=None):
        found = [code or ""]
        for customer in customers:
            if customer is not None:
                found.extend((customer.customer_number, customer.full_name))
        return [*found, *((tank.code, tank.name) if tank else ()), f"{ticket.queue_number} {ticket.campaign.label}" if ticket else "",
                run.lot_code if run else ""]

    def lot(run, code):
        return of(code, run.owner, tank=run.tank, run=run) if run is not None else []

    def item(key, group):
        number = int(next(value for name, value in group.items() if value and value.isdigit()))
        if group["batch"]:
            batch = batches.get(number)
            return of(group["mode"], batch.ticket.customer, tank=batch.storage_tank, ticket=batch.ticket) if batch else []
        if group["run"]:
            run = runs.get(number)
            if run is None:
                return []
            third = run.owner_id is not None
            code = ("TL2" if third else "L2") if group["run_step"] else (("TL" if run.labelled else "TL1") if third else (
                "L" if run.labelled else "L1"))
            return lot(run, code)
        if group["ddt"]:
            note, run = notes.get(number), runs.get(int(group["ddt_run"]))
            if note is None or run is None:
                return []
            code = "T9" if run.owner_id is not None else sources.lot_sale_code(note.customer)
            return [*lot(run, code), *of("", note.customer)]
        if group["classification_run"]:
            run = runs.get(int(group["classification_run"]))
            return lot(run, "T10" if run is not None and run.owner_id is not None else "O0")
        if group["classification"]:
            found = classified.get(number)
            if found is None:
                return []
            pending = found.category_from == "pending"
            code = ("T10" if pending else "T11") if found.owner_id else ("O0" if pending else "O1")
            return of(code, found.owner, tank=found.tank)
        if group["retail_run"]:
            return lot(runs.get(int(group["retail_run"])), "S0")
        if group["fg_movement"]:
            found = moved.get(number)
            if found is None:
                return []
            return [*lot(runs.get(found.run_id), sources.FG_CODES.get(found.kind, "")), *of("", found.counterparty)]
        if group["movement"] or group["mix"] or group["declass"]:
            found = movements.get(number)
            if found is None:
                return []
            # the owner of the oil moved, the supplier of a purchase, the owner of the oil a declassification changes
            side = group["declass_side"] or ""
            subjects = (found.owner, found.ticket.customer if found.ticket_id else None, bought.get(found.id),
                        owners.get(int(side.split(":")[1])) if side.split(":")[-1].isdigit() else None)
            return of("", *subjects, tank=found.storage_tank, ticket=found.ticket)
        if group["settlement"]:
            found = settlements.get(number)
            return of("C4", found.ticket.customer, ticket=found.ticket) if found else []
        if group["sale"]:
            found = sales.get(number)
            if found is None:
                return []
            return of(sources.sale_subject(found.sale)[0], found.sale.buyer, found.sale.recipient, tank=found.tank)
        if group["pomace"]:
            found = pomace.get(number)
            if found is None:
                return []
            code, suggested = sources.pomace_code(found)
            return of(code or suggested, found.owner, found.counterparty)
        if group["pomace_inventory"]:
            kind = counted.get(number)
            return of("G6" if kind == PomaceMovement.KIND_LOSS else "G7" if kind else "")
        if group["intake"]:
            found = intakes.get(number)
            return of(sources.intake_code(found), found.supplier) if found else []
        if group["intake_day"]:
            supplier = suppliers.get(int(group["intake_day_supplier"]))
            return of(sources.INTAKE_CODES[countries.counterparty_area(supplier)], supplier) if supplier else []
        if group["dop_cert"]:
            found = certified.get(number)
            return of("C9", tank=found.tank) if found else []
        return []

    return {key: [key, *item(key, group)] for key, group in groups.items()}


def facts_without_line(params, *, policy=None) -> list:
    """``[(source_key, reason)]`` of the facts of ``params`` without a line to record from, by date; their fact is read
    for a page only (``bodies_of``)."""
    policy = policy or register.policy_now()
    since, until = _period(params)
    kinds, reasons = _values(params.get("kind"), KINDS, "kind"), _values(params.get("reason"), REASONS, "reason")
    needle = (params.get("q") or "").strip().lower()
    if len(needle) > Q_MAX:
        raise SianError(400, "invalid_filters", f"Al massimo {Q_MAX} caratteri.", field="q")
    end = start_of(until + timedelta(days=1)) if until is not None else None
    keys = {}
    for moment, key in register._fact_keys(since=since, policy=policy):
        if (end is None or moment < end) and (not kinds or kind_of(key) in kinds):
            keys.setdefault(key, moment)
    # one query drops the facts with a line to record from
    rows = {}
    for key, revision, status, action in (SianOperation.objects.filter(source_key__in=list(keys)).order_by()
                                          .values_list("source_key", "revision", "status", "action")):
        rows.setdefault(key, []).append((revision, status, action))
    found = []
    for key in keys:
        reason = reason_of(rows.get(key, []))
        if reason is not None and (not reasons or reason in reasons):
            found.append((key, reason))
    candidates = [key for key, _reason in found]
    silent = _silent_batches(candidates) | _silent_links(candidates) | _silent_uncertain(found, policy)
    found = [item for item in found if item[0] not in silent]
    if needle:
        texts = _key_texts([key for key, _reason in found])
        found = [item for item in found if any(needle in (value or "").lower() for value in texts[item[0]])]
    return found


def bodies_of(page, *, policy=None) -> list:
    """The facts of ``page`` as the API gives them (a fact that turns out to register nothing is left out)."""
    from .review import four_eyes

    policy = policy or register.policy_now()
    page = [(key, reason, spec) for key, reason in page if (spec := sources.spec_for(key, policy=policy)) is not None]
    # the line each fact would make, unsaved (as register.fresh_copy): its source is the one of its future line
    lines = [register._new_line(spec, actor=None) for _key, _reason, spec in page]
    related = _related([spec for _key, _reason, spec in page])
    # the revision an entry by hand would write and whether the SIAN held an earlier one (review.record_manual), one query
    heads, sent = {}, set()
    rows = SianOperation.objects.filter(source_key__in=[key for key, _reason, _spec in page]).order_by()
    for key, revision, status in rows.values_list("source_key", "revision", "status"):
        heads[key] = max(heads.get(key, -1), revision)
        if status in SENT_STATUSES:
            sent.add(key)
    result = []
    for (key, reason, spec), line in zip(page, lines, strict=True):
        for field in ("customer_id", "tank_id", "bottling_run_id", "ticket_id", "tank_movement_id"):
            found = related[field].get(getattr(line, field))
            if found is not None:
                setattr(line, field[:-3], found)
        customer = line.customer if line.customer_id else None
        tank = line.tank if line.tank_id else None
        run = line.bottling_run if line.bottling_run_id else None
        result.append({
            "source_key": key,
            "kind": kind_of(key),
            "source": bodies.source_body(line),
            "reason": reason,
            "occurred_at": day_iso(spec["operation_date"]),
            "code": line.code.code if line.code_id else None,
            "needs_code": line.needs_code,
            "is_third_party": line.is_third_party,
            "customer": bodies.customer_body(customer),
            "tank": bodies.tank_body(tank),
            "lot": {"bottling_run_id": run.id, "lot_code": run.lot_code} if run is not None else None,
            "ticket": bodies.ticket_ref(line.ticket if line.ticket_id else None),
            "olives_kg": text(line.olives_kg),
            "oil_kg": text(line.oil_kg),
            "oil_liters": text(line.oil_liters),
            "pomace_kg": text(line.pomace_kg),
            "actions": ["manual", *(["rebuild"] if reason in DRAFTABLE else [])],
            # the entry by hand waits for a second user's confirmation
            "four_eyes_required": four_eyes(policy, revision=heads.get(key, -1) + 1, sent_before=lambda key=key: key in sent),
        })
    return result
