"""The "a freddo" of the oil (WG-Q, wave G; docs/specs/parere-ondata-g.md §1.2 "Estratto a freddo e
prima spremitura a freddo", §1.4, §1.5 Q-10…Q-15): processing lines, temperature readings, the
eligibility of a milling, the flags of its T0A/T0B draft and their propagation in the tanks.

**Processing lines** (``save_line``, ADMINS): code, name, extraction system (``press`` gives only
"prima spremitura a freddo", a centrifuge or the percolation only "estratto a freddo": Reg. UE
2022/2104 art. 10 lett. a/b; never both), active, the ratios WG-S reads. Never deleted. A line
created, or whose extraction system or capacity changed (``plant_changed_at``: a variation of the
plant, not of its notes or name), after the mill's declaration warns ``cold_declaration_outdated``.

**Readings** (``MillingTemperatureReading``, immutable): by hand (``record_reading``, STAFF) or from
a probe (``ingest``, ``Authorization: Device`` with the scope ``temperature``; ``source_ref``
required, ``(source, source_ref)`` idempotent: the same pair again is a ``duplicate``, with other
values a ``conflict``). Outside −5…60 °C: 400 ``invalid_value``. The milling is the one given, or
the only one running on the line at that instant. A mistake is voided with a reason
(``void_reading``), never edited.

**Eligibility** (``evaluate``): at least one live reading of the milling in its window (start,
completion) and the highest strictly below ``COLD_EXTRACTION_MAX_C`` (27.0 °C, "a meno di 27 °C"),
the declaration presented and not withdrawn on the completion day, a line with an extraction
system. Reasons of a ``not_eligible``: ``line_missing``, ``line_system_unset``,
``declaration_missing``, ``no_readings``, ``max_at_or_above``, ``threshold_missing``. Which points
must stay below the threshold is question Q-ICQRF-3: the policy ``cold_temperature_points`` names
them (``counted_points``), empty by default, i.e. every reading of the milling counts; a change of
it shows in the ``current`` evaluation and is saved at the next recomputation.
Computed at the completion (``on_milling_completed``, before the SIAN draft), back to ``unknown``
at a reopening, recomputed by every reading recorded or voided afterwards (``recompute``): the
T0A/T0B line still a ``draft`` then takes the new suggestion; a line confirmed or sent loses only a
flag no longer allowed (the register invalidates the confirmation or makes a revision).

**The SIAN** (services.sian.sources ``batch_spec`` and register ``apply_spec``): ``cold_spec(batch)``
is ``{"allowed", "suggested"}``; the suggestion is the allowed flag when the policy
``cold_flag_mode`` is ``suggest``, nothing when ``off``. The office may always take a flag away;
``cold_flag_refusal`` says why it cannot set one: 409 ``cold_declaration_missing``,
``cold_flag_system_mismatch``, ``cold_not_supported`` (services.sian.review).

**Propagation** (services.stock, the only writer of the movements, calls ``cold_after_load`` for
every load and ``cold_after_values`` to recompute a tank): ``TankMovement.cold_after`` is the
qualification of the destination tank after a load: the incoming oil's (a milling's allowed flags,
the source tank's for a transfer, nothing for an opening balance or a row before wave G) AND the
oil already there; a mix of oil that has a flag with oil that has not loses it (the information
``cold_lost_mixing``). ``tank_cold_state`` reads it back (a tank emptied starts again; reversed
loads count as never made); ``run_cold`` is the tank's before the unload of a bottling run.
"""

import logging
from decimal import Decimal

from django.db import IntegrityError, transaction
from django.db.models import Q
from django.utils import timezone

from ..models import AdminPolicy, MillingBatch, MillingTemperatureReading, ProcessingLine, QueueTicket, TankMovement
from . import thresholds
from .audit import record as audit
from .common import day_iso, iso, start_of, user_or_none
from .quality_common import (
    TENTH,
    QualityError,
    local_day,
    parse_bool,
    parse_choice,
    parse_decimal,
    parse_id,
    parse_moment,
    parse_reason,
    parse_text,
    publish,
    quantize,
)

logger = logging.getLogger(__name__)

TM = TankMovement
R = MillingTemperatureReading
COLD_FLAGS = ("cold_extraction", "first_cold_pressing")
NOT_COLD = {"cold_extraction": False, "first_cold_pressing": False}
TEMPERATURE_SCOPE = "temperature"
INGEST_MAX = 500
SOURCE_REF_MAX = 120
LINE_CODE_PATTERN = r"^[A-Za-z0-9_-]{1,16}$"
INCOMING_KINDS = (TM.KIND_MILLING_LOAD, TM.KIND_MOLENDA_LOAD, TM.KIND_TRANSFER_IN, TM.KIND_OPENING_BALANCE, TM.KIND_LEGACY)
REASONS = ("line_missing", "line_system_unset", "declaration_missing", "no_readings", "max_at_or_above", "threshold_missing")
# the fields of a line whose change is a variation of the plant the cold declaration describes (Q-8)
PLANT_FIELDS = ("extraction_system", "capacity_t_per_8h")


def _policy(policy=None):
    return policy or AdminPolicy.get_current()


def flags_for_system(system) -> dict:
    """The flag a line's extraction system allows (art. 10 lett. a/b)."""
    return {
        "cold_extraction": system in ProcessingLine.COLD_EXTRACTION_SYSTEMS,
        "first_cold_pressing": system in ProcessingLine.FIRST_COLD_PRESSING_SYSTEMS,
    }


def both(first, second) -> dict:
    return {flag: bool(first.get(flag)) and bool(second.get(flag)) for flag in COLD_FLAGS}


def declaration(policy=None) -> dict:
    policy = _policy(policy)
    return {"submitted_on": day_iso(policy.cold_declaration_submitted_on), "ref": policy.cold_declaration_ref,
            "withdrawn_on": day_iso(policy.cold_declaration_withdrawn_on),
            "active": declaration_active(policy, timezone.localdate())}


def declaration_active(policy, day) -> bool:
    """The mill's "Dichiarazione a freddo" presented by ``day`` and not withdrawn by then."""
    submitted, withdrawn = policy.cold_declaration_submitted_on, policy.cold_declaration_withdrawn_on
    return submitted is not None and submitted <= day and (withdrawn is None or withdrawn > day)


# --- processing lines --------------------------------------------------------------------------


def _code(value):
    import re

    code = parse_text(value, "code", max_length=16, required=True)
    if not re.match(LINE_CODE_PATTERN, code):
        raise QualityError(400, "invalid_value", "code: lettere, cifre, - e _ (al massimo 16).", field="code")
    return code


LINE_FIELDS = {
    "code": _code,
    "name": lambda value: parse_text(value, "name", max_length=80, required=True),
    "extraction_system": lambda value: parse_choice(value or "", "extraction_system", ProcessingLine.SYSTEM_CHOICES,
                                                    allow_blank=True),
    "is_active": lambda value: parse_bool(value, "is_active"),
    "capacity_t_per_8h": lambda value: parse_decimal(value, "capacity_t_per_8h", decimal_places=2, max_digits=7,
                                                     minimum=Decimal("0.01")),
    "vegetation_water_m3_per_t": lambda value: parse_decimal(value, "vegetation_water_m3_per_t", decimal_places=3,
                                                             max_digits=5, minimum=Decimal("0")),
    "wet_pomace_kg_per_kg": lambda value: parse_decimal(value, "wet_pomace_kg_per_kg", decimal_places=3, max_digits=4,
                                                        minimum=Decimal("0"), maximum=Decimal("1")),
    "notes": lambda value: parse_text(value, "notes", max_length=2000, multiline=True),
}


def line_warnings(line, policy=None) -> list:
    policy = _policy(policy)
    warnings = []
    if not line.extraction_system:
        warnings.append({"code": "extraction_system_unset", "severity": "warning"})
    submitted = policy.cold_declaration_submitted_on
    # a variation of the plant (created, its extraction system or capacity changed), not of its
    # notes or name (Q-8)
    if submitted is not None and policy.cold_declaration_withdrawn_on is None and line.plant_changed_at is not None \
            and local_day(line.plant_changed_at) > submitted:
        warnings.append({"code": "cold_declaration_outdated", "severity": "warning", "declared_on": submitted.isoformat(),
                         "changed_on": local_day(line.plant_changed_at).isoformat()})
    return warnings


def line_body(line, policy=None) -> dict:
    return {
        "id": line.id, "code": line.code, "name": line.name, "extraction_system": line.extraction_system,
        "is_active": line.is_active, "capacity_t_per_8h": None if line.capacity_t_per_8h is None else str(line.capacity_t_per_8h),
        "vegetation_water_m3_per_t": None if line.vegetation_water_m3_per_t is None else str(line.vegetation_water_m3_per_t),
        "wet_pomace_kg_per_kg": None if line.wet_pomace_kg_per_kg is None else str(line.wet_pomace_kg_per_kg),
        "notes": line.notes, "allowed_flags": flags_for_system(line.extraction_system),
        "created_at": iso(line.created_at), "updated_at": iso(line.updated_at), "plant_changed_at": iso(line.plant_changed_at),
        "warnings": line_warnings(line, policy),
    }


def lines(params):
    queryset = ProcessingLine.objects.order_by("code")
    active = (params.get("active") or "").strip()
    if active:
        if active not in ("true", "false"):
            raise QualityError(400, "invalid_filters", "active: true o false.", field="active")
        queryset = queryset.filter(is_active=active == "true")
    return queryset


def save_line(data, *, actor, pk=None):
    """A processing line created (``pk`` None: ``code`` and ``name`` required) or changed (the code
    never): 400 ``invalid_value``, ``unknown_field``, ``nothing_to_change``; 404; 409 ``code_taken``."""
    data = data if isinstance(data, dict) else {}
    creating = pk is None
    unknown = sorted(set(data) - set(LINE_FIELDS))
    if unknown:
        raise QualityError(400, "unknown_field", f"{unknown[0]}: campo sconosciuto.", field=unknown[0])
    if not creating and "code" in data:
        raise QualityError(400, "field_not_editable", "code: il codice di una linea non cambia.", field="code")
    if creating:
        for field in ("code", "name"):
            if field not in data:
                raise QualityError(400, "invalid_value", f"{field}: obbligatorio.", field=field)
    changes = {field: parse(data[field]) for field, parse in LINE_FIELDS.items() if field in data}
    with transaction.atomic():
        if creating:
            try:
                with transaction.atomic():
                    line = ProcessingLine.objects.create(**changes, plant_changed_at=timezone.now())
            except IntegrityError:
                raise QualityError(409, "code_taken", "Esiste già una linea con questo codice.", field="code") from None
            fields = sorted(changes)
            before = None
        else:
            line = ProcessingLine.objects.select_for_update().filter(pk=pk).first()
            if line is None:
                raise QualityError(404, "not_found", "Linea non trovata.")
            fields = sorted(field for field, value in changes.items() if getattr(line, field) != value)
            if not fields:
                raise QualityError(400, "nothing_to_change", "Nessun campo da modificare.")
            before = {field: _plain(getattr(line, field)) for field in fields}
            for field in fields:
                setattr(line, field, changes[field])
            saved = [*fields, "updated_at"]
            if set(fields) & set(PLANT_FIELDS):
                # a variation of the plant: the cold declaration is outdated (Q-8)
                line.plant_changed_at = timezone.now()
                saved.append("plant_changed_at")
            line.save(update_fields=saved)
        after = {field: _plain(getattr(line, field)) for field in fields if field != "notes"}
        audit("quality.line_created" if creating else "quality.line_updated",
              {"line_id": line.id, "code": line.code, "fields": fields, "extraction_system": line.extraction_system,
               "is_active": line.is_active},
              actor=actor, target=line, before={key: value for key, value in (before or {}).items() if key != "notes"} or None,
              after=after)
        publish(actor=actor, line_id=line.id)
    return line


def _plain(value):
    return str(value) if isinstance(value, Decimal) else value


# --- eligibility -------------------------------------------------------------------------------


def threshold(on):
    """The "a freddo" limit in °C on ``on`` (one decimal), None when it is missing (logged)."""
    try:
        return quantize(thresholds.value(thresholds.COLD_EXTRACTION_MAX_C, on=on), TENTH)
    except thresholds.ThresholdMissing:
        logger.error("Threshold %s missing on %s", thresholds.COLD_EXTRACTION_MAX_C, on)
        return None


def counted_points(policy=None) -> list:
    """The points whose readings count for the "a freddo" (policy ``cold_temperature_points``, Q-7):
    the ones chosen, or every point when none is."""
    chosen = [point for point in (_policy(policy).cold_temperature_points or []) if point in dict(R.POINT_CHOICES)]
    return chosen or [point for point, _label in R.POINT_CHOICES]


def window_readings(batch, policy=None):
    """The live readings of the milling in its window (start, completion), at the points that count
    (``counted_points``)."""
    queryset = R.objects.filter(milling_batch_id=batch.id, voided_at__isnull=True, point__in=counted_points(policy))
    if batch.started_at is not None:
        queryset = queryset.filter(measured_at__gte=batch.started_at)
    if batch.completed_at is not None:
        queryset = queryset.filter(measured_at__lte=batch.completed_at)
    return queryset


def evaluate(batch, *, policy=None) -> dict:
    """The eligibility of ``batch`` now (module doc), not saved: ``{status, max_c, reasons,
    warnings, line_id, extraction_system, threshold_c, readings, allowed}``."""
    policy = _policy(policy)
    line = ProcessingLine.for_batch(batch)
    system = line.extraction_system if line is not None else ""
    base = {"line_id": getattr(line, "id", None), "line_code": getattr(line, "code", None), "extraction_system": system}
    if batch.completed_at is None:
        return {**base, "status": MillingBatch.COLD_UNKNOWN, "max_c": None, "reasons": [], "warnings": [], "threshold_c": None,
                "readings": 0, "points": counted_points(policy), "allowed": dict(NOT_COLD)}
    day = local_day(batch.completed_at)
    reasons = []
    if line is None:
        reasons.append("line_missing")
    elif not system:
        reasons.append("line_system_unset")
    if not declaration_active(policy, day):
        reasons.append("declaration_missing")
    values = list(window_readings(batch, policy).values_list("celsius", flat=True))
    highest = max(values) if values else None
    limit = threshold(day)
    if not values:
        reasons.append("no_readings")
    elif limit is None:
        reasons.append("threshold_missing")
    elif highest >= limit:  # "a meno di 27 °C": strictly below
        reasons.append("max_at_or_above")
    warnings = [item for item in (line_warnings(line, policy) if line is not None else []) if item["code"] == "cold_declaration_outdated"]
    status = MillingBatch.COLD_NOT_ELIGIBLE if reasons else MillingBatch.COLD_ELIGIBLE
    return {**base, "status": status, "max_c": highest, "reasons": reasons, "warnings": warnings,
            "threshold_c": None if limit is None else str(limit), "readings": len(values),
            "points": counted_points(policy),
            "allowed": flags_for_system(system) if status == MillingBatch.COLD_ELIGIBLE else dict(NOT_COLD)}


def _save(batch, status, max_c, reasons):
    # part of the completion (or of a reading): no new version of the batch (test_preconditions)
    MillingBatch.objects.filter(pk=batch.pk).update(cold_status=status, cold_max_c=max_c, cold_reasons=list(reasons))
    batch.cold_status, batch.cold_max_c, batch.cold_reasons = status, max_c, list(reasons)


def _audit_evaluation(batch, result, *, actor, cause):
    ticket = QueueTicket.objects.filter(pk=batch.ticket_id).values("id", "queue_number").first() or {}
    audit("quality.cold_evaluated", {
        "batch_id": batch.id, "ticket_id": batch.ticket_id, "queue_number": ticket.get("queue_number"),
        "cold_status": result["status"], "cold_max_c": None if result["max_c"] is None else str(result["max_c"]),
        "reasons": list(result["reasons"]), "line_id": result.get("line_id"), "cause": cause,
    }, actor=actor, target=batch)


def on_milling_completed(batch, *, actor):
    """The eligibility computed at the completion, before the SIAN draft reads it. Nothing is
    published: the queue announces the completion (services.milling_hooks' contract), and the
    quality page reloads on it."""
    result = evaluate(batch)
    _save(batch, result["status"], result["max_c"], result["reasons"])
    _audit_evaluation(batch, result, actor=actor, cause="completed")
    return None


def on_milling_reopened(batch, *, actor):
    """A milling reopened: its eligibility is unknown until the next completion (announced by the
    queue, as the completion)."""
    if batch.cold_status == MillingBatch.COLD_UNKNOWN and batch.cold_max_c is None and not batch.cold_reasons:
        return None
    _save(batch, MillingBatch.COLD_UNKNOWN, None, [])
    _audit_evaluation(batch, {"status": MillingBatch.COLD_UNKNOWN, "max_c": None, "reasons": []}, actor=actor, cause="reopened")
    return None


def recompute(batch_id, *, actor, cause="recomputed"):
    """The eligibility of a completed milling again (a reading recorded or voided, a line or the
    declaration changed): saved when it changed, then the T0A/T0B drafts and the tank of its T0B
    follow. Returns the evaluation (None: no such milling)."""
    from .stock import lock_tanks, refresh_cold_after

    with transaction.atomic():
        batch = MillingBatch.objects.select_for_update(of=("self",)).filter(pk=batch_id).first()
        if batch is None:
            return None
        result = evaluate(batch)
        if batch.completed_at is None:
            return result
        changed = (batch.cold_status, batch.cold_max_c, list(batch.cold_reasons or [])) != (
            result["status"], result["max_c"], result["reasons"])
        if not changed:
            return result
        previous = batch.cold_status
        _save(batch, result["status"], result["max_c"], result["reasons"])
        _audit_evaluation(batch, result, actor=actor, cause=cause)
        if batch.sian_mode == MillingBatch.SIAN_MODE_T0B and batch.storage_tank_id:
            lock_tanks(batch.storage_tank_id)
            refresh_cold_after(batch.storage_tank_id)
        if previous != result["status"]:
            refresh_drafts(batch, actor=actor, reason="Idoneità «a freddo» ricalcolata")
        else:
            refresh_drafts(batch, actor=actor, reason="Idoneità «a freddo» ricalcolata", suggest=False)
        publish(actor=actor, batch_id=batch.id)
    return result


# --- the SIAN ----------------------------------------------------------------------------------


def cold_spec(batch, policy=None) -> dict:
    """``{"allowed", "suggested"}`` of the T0A/T0B line of ``batch`` from its saved eligibility."""
    policy = _policy(policy)
    allowed = dict(NOT_COLD)
    if batch.cold_status == MillingBatch.COLD_ELIGIBLE:
        line = ProcessingLine.for_batch(batch)
        allowed = flags_for_system(line.extraction_system if line is not None else "")
    suggested = dict(allowed) if policy.cold_flag_mode == AdminPolicy.COLD_FLAG_SUGGEST else dict(NOT_COLD)
    return {"allowed": allowed, "suggested": suggested}


def cold_flag_refusal(batch_id, field, *, category=""):
    """Why the flag ``field`` cannot be set on the T0A/T0B line of the milling: ``(code,
    detail)``, or None when it may."""
    batch = MillingBatch.objects.filter(pk=batch_id).first() if batch_id else None
    if batch is None or batch.completed_at is None:
        return "cold_not_supported", "La molitura non risulta idonea alla menzione «a freddo»."
    policy = _policy()
    if not declaration_active(policy, local_day(batch.completed_at)):
        return "cold_declaration_missing", "Manca la «Dichiarazione a freddo» del frantoio (o è ritirata)."
    line = ProcessingLine.for_batch(batch)
    if not flags_for_system(line.extraction_system if line is not None else "")[field]:
        return "cold_flag_system_mismatch", ("La menzione non è coerente con il sistema di estrazione della linea: pressa → prima "
                                             "spremitura a freddo, centrifuga o percolazione → estratto a freddo.")
    if batch.cold_status != MillingBatch.COLD_ELIGIBLE:
        return "cold_not_supported", "La molitura non è idonea: temperature non registrate o non inferiori a 27 °C."
    if category == "lampante":
        return "cold_not_supported", "Le menzioni «a freddo» valgono solo per l'extra vergine e il vergine."
    return None


def refresh_drafts(batch, *, actor, reason, suggest=True):
    """The T0A/T0B lines of the milling synced with the source; with ``suggest`` a line still a
    ``draft`` takes the suggestion (services.sian.register.apply_spec)."""
    from .sian import register, sources

    policy = register.policy_now()
    keys = register.batch_keys(batch.pk)
    changed = []
    with transaction.atomic():
        register.lock_keys(keys)
        for key in keys:
            spec = sources.spec_for(key, policy=policy)
            if spec is not None and spec.get("cold") is not None and suggest:
                spec["cold"] = {**spec["cold"], "refresh": True}
            changed.extend(register.sync(key, actor=actor, reason=reason, spec=spec, policy=policy))
    register.publish([line.id for line in changed], actor=actor)
    return changed


def batch_body(batch, *, readings=None, policy=None) -> dict:
    """A milling with its saved eligibility, what it would be now and its readings."""
    policy = _policy(policy)
    ticket = batch.ticket
    now = evaluate(batch, policy=policy)
    body = {
        "batch_id": batch.id, "ticket_id": ticket.id, "queue_number": ticket.queue_number,
        "customer_number": ticket.customer.customer_number if ticket.customer_id else None,
        "started_at": iso(batch.started_at), "completed_at": iso(batch.completed_at), "sian_mode": batch.sian_mode,
        "line": {"id": now["line_id"], "code": now["line_code"], "extraction_system": now["extraction_system"]} if now["line_id"] else None,
        "cold_status": batch.cold_status, "cold_max_c": None if batch.cold_max_c is None else str(batch.cold_max_c),
        "cold_reasons": list(batch.cold_reasons or []), "allowed_flags": cold_spec(batch, policy)["allowed"],
        "current": {"status": now["status"], "reasons": now["reasons"], "warnings": now["warnings"],
                    "max_c": None if now["max_c"] is None else str(now["max_c"]), "threshold_c": now["threshold_c"],
                    "readings": now["readings"], "points": now["points"]},
    }
    if readings is not None:
        body["readings"] = [reading_body(reading) for reading in readings]
    return body


def millings(params):
    """The millings started, newest first; ``cold_status``, ``ticket_id``, ``from``/``to`` (the day of
    the start)."""
    from .quality_common import parse_day

    queryset = MillingBatch.objects.filter(started_at__isnull=False).select_related("ticket", "ticket__customer", "line")
    status = (params.get("cold_status") or "").strip()
    if status:
        queryset = queryset.filter(cold_status=parse_choice(status, "cold_status", MillingBatch.COLD_STATUS_CHOICES))
    value = (params.get("ticket_id") or "").strip()
    if value:
        if not value.isdigit():
            raise QualityError(400, "invalid_filters", "ticket_id: un id.", field="ticket_id")
        queryset = queryset.filter(ticket_id=int(value))

    start = parse_day(params.get("from"), "from", required=False, not_future=False)
    end = parse_day(params.get("to"), "to", required=False, not_future=False)
    if start is not None:
        queryset = queryset.filter(started_at__gte=start_of(start))
    if end is not None:
        from datetime import timedelta

        queryset = queryset.filter(started_at__lt=start_of(end + timedelta(days=1)))
    return queryset.order_by("-started_at", "-id")


# --- readings ----------------------------------------------------------------------------------


def batch_at(line, moment):
    """The only milling running on ``line`` at ``moment`` (None: none, or more than one)."""
    candidates = MillingBatch.objects.filter(started_at__lte=moment).filter(Q(completed_at__isnull=True) | Q(completed_at__gte=moment))
    only_line = ProcessingLine.for_batch(None)
    if only_line is not None and only_line.id == line.id:
        candidates = candidates.filter(Q(line_id=line.id) | Q(line__isnull=True))
    else:
        candidates = candidates.filter(line_id=line.id)
    found = list(candidates.order_by("id").values_list("id", flat=True)[:2])
    return found[0] if len(found) == 1 else None


def _line(data, batch):
    if data.get("line_id") not in (None, ""):
        line = ProcessingLine.objects.filter(pk=parse_id(data.get("line_id"), "line_id")).first()
        if line is None:
            raise QualityError(400, "invalid_value", "line_id: linea non trovata.", field="line_id")
        return line
    if data.get("line") not in (None, ""):
        code = parse_text(data.get("line"), "line", max_length=16, required=True)
        line = ProcessingLine.objects.filter(code=code).first()
        if line is None:
            raise QualityError(400, "invalid_value", "line: linea non trovata.", field="line")
        return line
    line = ProcessingLine.for_batch(batch)
    if line is None:
        raise QualityError(400, "line_required", "Indica la linea della lettura.", field="line_id")
    return line


def parse_reading(data, *, source):
    """The fields of a reading from a body (module doc): ``(fields, warnings)``."""
    data = data if isinstance(data, dict) else {}
    celsius = parse_decimal(data.get("celsius"), "celsius", decimal_places=1, max_digits=4, minimum=R.MIN_CELSIUS,
                            maximum=R.MAX_CELSIUS, required=True)
    point = parse_choice(data.get("point"), "point", R.POINT_CHOICES)
    moment = parse_moment(data.get("measured_at"), "measured_at", required=source == R.SOURCE_DEVICE)
    source_ref = parse_text(data.get("source_ref"), "source_ref", max_length=SOURCE_REF_MAX, required=source == R.SOURCE_DEVICE)
    probe_ref = parse_text(data.get("probe_ref"), "probe_ref", max_length=60)
    batch = None
    batch_id = parse_id(data.get("milling_batch_id"), "milling_batch_id", required=False)
    if batch_id is not None:
        batch = MillingBatch.objects.filter(pk=batch_id).first()
        if batch is None:
            raise QualityError(400, "invalid_value", "milling_batch_id: molitura non trovata.", field="milling_batch_id")
    line = _line(data, batch)
    if batch is None:
        found = batch_at(line, moment)
        batch = MillingBatch.objects.filter(pk=found).first() if found else None
    warnings = []
    if batch is None:
        warnings.append({"code": "no_milling_running", "severity": "info", "line_id": line.id})
    elif (batch.started_at is not None and moment < batch.started_at) or (batch.completed_at is not None and moment > batch.completed_at):
        warnings.append({"code": "reading_outside_window", "severity": "info", "batch_id": batch.id})
    fields = {"line": line, "milling_batch": batch, "point": point, "measured_at": moment, "celsius": celsius, "source": source,
              "source_ref": source_ref, "probe_ref": probe_ref}
    return fields, warnings


def lock_batches(batch_ids):
    """Lock the millings by increasing id (the order of every writer of the readings)."""
    ids = sorted({batch_id for batch_id in batch_ids if batch_id})
    if ids:
        list(MillingBatch.objects.select_for_update(of=("self",)).filter(pk__in=ids).order_by("id").values_list("id", flat=True))


def _reading_audit(reading) -> dict:
    return {"reading_id": reading.id, "line_id": reading.line_id, "batch_id": reading.milling_batch_id, "point": reading.point,
            "celsius": str(reading.celsius), "source": reading.source, "measured_at": iso(reading.measured_at),
            "has_source_ref": bool(reading.source_ref)}


def _after_reading(batch_id, *, actor):
    if batch_id is None:
        return None
    completed = MillingBatch.objects.filter(pk=batch_id, completed_at__isnull=False).exists()
    return recompute(batch_id, actor=actor, cause="reading") if completed else None


def record_reading(data, *, actor):
    """A reading by hand (STAFF): ``(reading, warnings)``; a ``source_ref`` already recorded is 409
    ``duplicate_reading``."""
    fields, warnings = parse_reading(data, source=R.SOURCE_MANUAL)
    with transaction.atomic():
        # the milling first: its row is locked before the reading's insert takes its key share
        lock_batches([fields["milling_batch"].id] if fields["milling_batch"] is not None else [])
        if fields["source_ref"] and R.objects.filter(source=R.SOURCE_MANUAL, source_ref=fields["source_ref"]).exists():
            raise QualityError(409, "duplicate_reading", "Lettura già registrata con questo riferimento.", field="source_ref")
        try:
            with transaction.atomic():
                reading = R.objects.create(recorded_by=user_or_none(actor), **fields)
        except IntegrityError:
            raise QualityError(409, "duplicate_reading", "Lettura già registrata con questo riferimento.", field="source_ref") from None
        audit("quality.reading_recorded", _reading_audit(reading), actor=actor, target=reading)
        _after_reading(reading.milling_batch_id, actor=actor)
        publish(actor=actor, reading_id=reading.id, batch_id=reading.milling_batch_id, line_id=reading.line_id)
    return reading, warnings


def _same(reading, fields) -> bool:
    return (reading.line_id == fields["line"].id and reading.point == fields["point"] and reading.celsius == fields["celsius"]
            and reading.measured_at == fields["measured_at"])


def ingest(records, *, actor):
    """The readings of a probe (``Authorization: Device``, scope ``temperature``): ``{"created",
    "duplicates", "conflicts", "invalid", "results": [{index, source_ref, status, id?, code?,
    field?}]}``. Each record in its own savepoint; the millings touched recomputed afterwards, by id."""
    if not isinstance(records, list) or not records:
        raise QualityError(400, "invalid_value", "readings: un elenco di letture.", field="readings")
    if len(records) > INGEST_MAX:
        raise QualityError(400, "too_many", f"Al massimo {INGEST_MAX} letture per richiesta.", max=INGEST_MAX)
    results, touched, parsed = [], set(), []
    for index, record in enumerate(records):
        ref = record.get("source_ref") if isinstance(record, dict) else None
        try:
            fields, _warnings = parse_reading(record, source=R.SOURCE_DEVICE)
        except QualityError as exc:
            results.append({"index": index, "source_ref": ref if isinstance(ref, str) else None, "status": "invalid",
                            "code": exc.code, "field": exc.extra.get("field")})
            continue
        parsed.append((index, fields))
    with transaction.atomic():
        # the millings first, by id: locked before the readings' inserts take their key share
        lock_batches([fields["milling_batch"].id for _index, fields in parsed if fields["milling_batch"] is not None])
        for index, fields in parsed:
            existing = R.objects.filter(source=R.SOURCE_DEVICE, source_ref=fields["source_ref"]).first()
            if existing is not None:
                status = "duplicate" if _same(existing, fields) else "conflict"
                results.append({"index": index, "source_ref": fields["source_ref"], "status": status, "id": existing.id})
                continue
            try:
                with transaction.atomic():
                    reading = R.objects.create(recorded_by=user_or_none(actor), **fields)
            except IntegrityError:  # the same reference written meanwhile by another request
                existing = R.objects.filter(source=R.SOURCE_DEVICE, source_ref=fields["source_ref"]).first()
                status = "duplicate" if existing is not None and _same(existing, fields) else "conflict"
                results.append({"index": index, "source_ref": fields["source_ref"], "status": status,
                                "id": getattr(existing, "id", None)})
                continue
            audit("quality.reading_recorded", _reading_audit(reading), actor=actor, target=reading)
            results.append({"index": index, "source_ref": reading.source_ref, "status": "created", "id": reading.id})
            if reading.milling_batch_id:
                touched.add(reading.milling_batch_id)
        for batch_id in sorted(touched):
            _after_reading(batch_id, actor=actor)
        if any(item["status"] == "created" for item in results):
            publish(actor=actor, batch_ids=sorted(touched) or None)
    results.sort(key=lambda item: item["index"])
    counts = {status: sum(1 for item in results if item["status"] == status) for status in ("created", "duplicate", "conflict", "invalid")}
    return {"created": counts["created"], "duplicates": counts["duplicate"], "conflicts": counts["conflict"],
            "invalid": counts["invalid"], "results": results}


def void_reading(pk, *, reason, actor):
    """A reading voided with a reason (409 ``already_voided``): its milling is recomputed."""
    reason = parse_reason(reason)
    with transaction.atomic():
        batch_id = R.objects.filter(pk=pk).values_list("milling_batch_id", flat=True).first()
        lock_batches([batch_id] if batch_id else [])
        reading = R.objects.select_for_update().filter(pk=pk).first()
        if reading is None:
            raise QualityError(404, "not_found", "Lettura non trovata.")
        if reading.voided_at is not None:
            raise QualityError(409, "already_voided", "La lettura è già stornata.", reading_id=reading.id)
        reading.voided_at = timezone.now()
        reading.voided_by = user_or_none(actor)
        reading.void_reason = reason
        reading.save(update_fields=["voided_at", "voided_by", "void_reason"])
        audit("quality.reading_voided", {**_reading_audit(reading), "reason": reason}, actor=actor, target=reading)
        _after_reading(reading.milling_batch_id, actor=actor)
        publish(actor=actor, reading_id=reading.id, batch_id=reading.milling_batch_id)
    return reading


def readings(params):
    """The readings, newest first: ``milling_batch_id``, ``line_id``, ``source``, ``voided``
    (true/false/all, default all)."""
    queryset = R.objects.select_related("line", "recorded_by", "voided_by").order_by("-measured_at", "-id")
    for name in ("milling_batch_id", "line_id"):
        value = (params.get(name) or "").strip()
        if value:
            if not value.isdigit():
                raise QualityError(400, "invalid_filters", f"{name}: un id.", field=name)
            queryset = queryset.filter(**{name: int(value)})
    source = (params.get("source") or "").strip()
    if source:
        queryset = queryset.filter(source=parse_choice(source, "source", R.SOURCE_CHOICES))
    voided = (params.get("voided") or "all").strip()
    if voided not in ("true", "false", "all"):
        raise QualityError(400, "invalid_filters", "voided: true, false o all.", field="voided")
    if voided != "all":
        queryset = queryset.filter(voided_at__isnull=voided == "false")
    return queryset


def reading_body(reading) -> dict:
    return {
        "id": reading.id, "line": {"id": reading.line_id, "code": reading.line.code}, "milling_batch_id": reading.milling_batch_id,
        "point": reading.point, "measured_at": iso(reading.measured_at), "celsius": str(reading.celsius), "source": reading.source,
        "source_ref": reading.source_ref, "probe_ref": reading.probe_ref,
        "recorded_by": reading.recorded_by.get_username() if reading.recorded_by_id else None,
        "created_at": iso(reading.created_at), "voided": reading.voided_at is not None, "voided_at": iso(reading.voided_at),
        "void_reason": reading.void_reason,
    }


# --- propagation in the tanks (services.stock) -------------------------------------------------


def _rows(tank_id, *, before=None):
    """The movements of a tank in order, without the reversed ones and their reversals (a mistake
    counts as never made), up to ``before`` (``(moved_at, id)``, excluded)."""
    queryset = TM.objects.filter(storage_tank_id=tank_id).exclude(kind=TM.KIND_REVERSAL).filter(reversed_by__isnull=True)
    if before is not None:
        moment, movement_id = before
        queryset = queryset.filter(Q(moved_at__lt=moment) | Q(moved_at=moment, id__lt=movement_id))
    return queryset.order_by("moved_at", "id").values_list("id", "kind", "direction", "kg", "liters", "cold_after", "ticket_id",
                                                           "pair_id", "moved_at")


def _walk(rows, incoming_of=None):
    """``(state, values)``: the "a freddo" of the tank after ``rows`` (None: empty), and with
    ``incoming_of`` (recompute) the ``cold_after`` each incoming row should have."""
    stock, state, values = Decimal("0"), None, {}
    for row in rows:
        movement_id, kind, direction, kg, liters, stored, *_rest = row
        amount = (kg if kg is not None else (liters or Decimal("0"))) * direction
        incoming = direction == TM.DIRECTION_IN and kind in INCOMING_KINDS
        if incoming:
            if incoming_of is not None:
                flags = incoming_of(row)
                after = flags if state is None or stock <= 0 else both(state, flags)
                values[movement_id] = after
            else:
                after = stored if kind != TM.KIND_LEGACY and isinstance(stored, dict) else dict(NOT_COLD)
            state = {flag: bool(after.get(flag)) for flag in COLD_FLAGS}
        stock += amount
        if stock <= 0:
            state = None
    return state, values


def tank_cold_state(tank_id, *, before=None):
    """The "a freddo" of the oil in the tank (``{cold_extraction, first_cold_pressing}``), None when
    it is empty; ``before`` (``(moved_at, id)``) the state before that movement."""
    return _walk(_rows(tank_id, before=before))[0]


def batch_flags(batch, *, live=False) -> dict:
    """The flags a milling's oil carries: allowed by its eligibility (``live``: evaluated now)."""
    if batch is None:
        return dict(NOT_COLD)
    if live:
        return evaluate(batch)["allowed"]
    return cold_spec(batch)["allowed"]


def _incoming(kind, *, batch, pair_id, pair_moment, live):
    if kind == TM.KIND_MILLING_LOAD:
        return batch_flags(batch, live=live)
    if kind == TM.KIND_MOLENDA_LOAD:
        flags = batch_flags(batch, live=False)
        if batch is not None and batch.sian_mode == MillingBatch.SIAN_MODE_T0B and batch.storage_tank_id:
            source = tank_cold_state(batch.storage_tank_id)
            flags = both(flags, source or NOT_COLD)
        return flags
    if kind == TM.KIND_TRANSFER_IN and pair_id is not None:
        source_tank = TM.objects.filter(pk=pair_id).values_list("storage_tank_id", flat=True).first()
        if source_tank is None:
            return dict(NOT_COLD)
        return tank_cold_state(source_tank, before=(pair_moment, pair_id)) or dict(NOT_COLD)
    return dict(NOT_COLD)


def cold_after_load(*, kind, tank_id, batch, pair, moment):
    """``(cold_after, warnings)`` of a load into ``tank_id`` at ``moment`` (services.stock._move,
    before writing it): the incoming oil's flags AND the oil there; ``cold_lost_mixing`` when a
    flag is lost in the mix."""
    from .stock import _pk

    pair_id = _pk(pair)
    pair_moment = pair.moved_at if pair is not None and hasattr(pair, "moved_at") else moment
    incoming = _incoming(kind, batch=batch, pair_id=pair_id, pair_moment=pair_moment, live=True)
    present = _walk(TM.objects.filter(storage_tank_id=tank_id).exclude(kind=TM.KIND_REVERSAL).filter(reversed_by__isnull=True,
                                                                                                      moved_at__lte=moment)
                    .order_by("moved_at", "id").values_list("id", "kind", "direction", "kg", "liters", "cold_after", "ticket_id",
                                                            "pair_id", "moved_at"))[0]
    after = dict(incoming) if present is None else both(present, incoming)
    warnings = []
    if present is not None:
        lost = sorted(flag for flag in COLD_FLAGS if (present[flag] or incoming[flag]) and not after[flag])
        if lost:
            warnings.append({"code": "cold_lost_mixing", "severity": "info", "tank_id": tank_id, "flags": lost})
    return after, warnings


def cold_after_values(tank_id) -> dict:
    """``{movement_id: cold_after}`` of every incoming movement of the tank recomputed in order
    (services.stock.refresh_cold_after writes the ones that changed)."""
    tickets = {}

    def batch_of(ticket_id):
        if ticket_id is None:
            return None
        if ticket_id not in tickets:
            tickets[ticket_id] = MillingBatch.objects.filter(ticket_id=ticket_id).first()
        return tickets[ticket_id]

    def incoming_of(row):
        movement_id, kind, _direction, _kg, _liters, _stored, ticket_id, pair_id, moved_at = row
        pair_moment = None
        if kind == TM.KIND_TRANSFER_IN and pair_id is not None:
            pair_moment = TM.objects.filter(pk=pair_id).values_list("moved_at", flat=True).first()
        return _incoming(kind, batch=batch_of(ticket_id), pair_id=pair_id, pair_moment=pair_moment or moved_at, live=False)

    return _walk(_rows(tank_id), incoming_of)[1]


def run_cold(run) -> dict:
    """The "a freddo" of a bottling run: the tank's before its unload (all the oil it took)."""
    movement = run.tank_movement
    state = tank_cold_state(run.tank_id, before=(movement.moved_at, movement.id))
    return state or dict(NOT_COLD)
