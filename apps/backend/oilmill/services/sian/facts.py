"""The facts of the system the register has no line to record from (UC-SIA-04, docs/specs/sian-fatti-senza-riga.md):
never a line, the last one discarded or rejected, or sent as a cancellation. Read only: a manual entry passes through
``review.record_manual``, a draft through ``register.rebuild``. For STAFF: a subject by number and name, as on a line."""

from datetime import timedelta

from django.utils import timezone

from ...models import BottlingRun, Campaign, Customer, QueueTicket, SianOperation, StorageTank, TankMovement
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


def _matches(source_key, spec, related, needle) -> bool:
    customer = related["customer_id"].get(spec["customer_id"])
    tank = related["tank_id"].get(spec["tank_id"])
    run = related["bottling_run_id"].get(spec["bottling_run_id"])
    ticket = related["ticket_id"].get(spec["ticket_id"])
    texts = [source_key, spec["code"] or "", *((customer.customer_number, customer.full_name) if customer else ()),
             *((tank.code, tank.name) if tank else ()), run.lot_code if run else "",
             f"{ticket.queue_number} {ticket.campaign.label}" if ticket else ""]
    return any(needle in (value or "").lower() for value in texts)


def facts_without_line(params, *, policy=None) -> list:
    """``[(source_key, reason, spec)]`` of the facts of ``params`` without a line to record from, by date."""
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
    # one query drops the facts with a line to record from; only the others read their fact (spec_for)
    rows = {}
    for key, revision, status, action in (SianOperation.objects.filter(source_key__in=list(keys)).order_by()
                                          .values_list("source_key", "revision", "status", "action")):
        rows.setdefault(key, []).append((revision, status, action))
    found = []
    for key in keys:
        reason = reason_of(rows.get(key, []))
        if reason is None or (reasons and reason not in reasons):
            continue
        spec = sources.spec_for(key, policy=policy)
        if spec is not None:
            found.append((key, reason, spec))
    if needle:
        related = _related([spec for _key, _reason, spec in found])
        found = [item for item in found if _matches(item[0], item[2], related, needle)]
    return found


def bodies_of(page) -> list:
    """The facts of ``page`` as the API gives them."""
    # the line each fact would make, unsaved (as register.fresh_copy): its source is the one of its future line
    lines = [register._new_line(spec, actor=None) for _key, _reason, spec in page]
    related = _related([spec for _key, _reason, spec in page])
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
        })
    return result
