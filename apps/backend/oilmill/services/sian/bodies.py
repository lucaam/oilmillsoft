"""The SIAN lines, submissions and codes as the API gives them (STAFF only): ids, codes, states,
dates and decimal strings; the subject by its number and name for the office (never its CUAA or
tax code here: they are only in the exported file); nothing of this goes to websockets, push or
the audit."""

from decimal import Decimal

from django.db.models import Count, Max, Q

from ... import oil_categories
from ...models import AdminPolicy, AuditEvent, OilCorrection, SianOperation
from ..common import day_iso, iso, quantize, text, username
from ..partita import partita_ref
from . import (
    ACCEPTED,
    ACCEPTED_WITH_ERRORS,
    AWAITING_SECOND,
    CANCEL,
    CANCELLED,
    CATEGORY_CHANGE_CODES,
    CATEGORY_EDITABLE_CODES,
    CONFIRMED,
    DATE_EDITABLE_CODES,
    DRAFT,
    EXPORTED,
    REJECTED,
    SENT_STATUSES,
    checks,
    is_pomace,
    ledger,
    register,
    sources,
)


def heads_of(lines) -> set:
    """The ids of the lines of ``lines`` that are the last revision of their key (one query)."""
    keys = {line.source_key for line in lines}
    if not keys:
        return set()
    top = dict(SianOperation.objects.filter(source_key__in=keys).values("source_key").annotate(top=Max("revision"))
               .values_list("source_key", "top"))
    return {line.id for line in lines if top.get(line.source_key) == line.revision}


def actions_of(line, *, is_head) -> list:
    """What may be done on the line now (the UI also checks the capabilities)."""
    if line.status == DRAFT:
        actions = ["edit", "check", "confirm", "discard", "manual"]
    elif line.status == AWAITING_SECOND:
        actions = ["confirm", "unconfirm", "manual"]
    elif line.status == CONFIRMED:
        actions = ["export", "unconfirm", "manual"]
    elif line.status in SENT_STATUSES:
        actions = ["rettifica"] if is_head and line.action != CANCEL else []
        if line.status == EXPORTED:
            actions.append("outcome")
    else:
        actions = []
    # a line of no fact of the program (a «manual:» key, e.g. the cancellation of a line recorded by hand) is
    # never recorded by hand again from its own key: record_manual refuses it
    from .sources import is_manual_key

    if "manual" in actions and is_manual_key(line.source_key):
        actions.remove("manual")
    return actions


def editable_fields(line, *, spec=None) -> list:
    if line.status != DRAFT:
        return []
    code = ledger.code_of(line)
    fields = ["document_type", "document_number", "document_date", "notes"]
    unknown_stock = spec is not None and spec["category_mode"] == "derived" and not spec["category"]
    if code in CATEGORY_EDITABLE_CODES or unknown_stock or (spec is None and not line.category and code not in ("T9",)):
        fields.append("category")
    if (code in CATEGORY_CHANGE_CODES or line.needs_code) and not (spec is not None and spec["category_mode"] == "fixed"):
        fields.append("category_end")
    if line.needs_code or (spec is not None and spec["needs_code"]):
        fields.append("code")
    if code in DATE_EDITABLE_CODES:
        fields.extend(["operation_date", "cold_extraction", "first_cold_pressing"])
    if line.certification:
        fields.extend(sources.DOP_FIELD_NAMES)  # guida v6 §11.2: the office completes them
    return fields


def category_choices(line, editable) -> list:
    """The categories a PATCH of the line's ``category`` takes ([] where it is derived), as ``review._edits`` checks them."""
    from .review import MILLED_OIL_CODES, milled_category_choices

    if "category" not in editable:
        return []
    if ledger.code_of(line) not in MILLED_OIL_CODES:
        return list(oil_categories.CODES)
    return milled_category_choices(line, AdminPolicy.get_current())


def _time(value):
    return value.strftime("%H:%M") if value is not None else None


def code_body(code) -> dict:
    if code is None:
        return None
    return {
        "id": code.id, "code": code.code, "description": code.description, "unit": code.unit,
        "requires_tank": code.requires_tank, "requires_lot": code.requires_lot, "requires_document": code.requires_document,
        "requires_category_end": code.requires_category_end, "third_party": code.third_party,
        "valid_from": day_iso(code.valid_from), "valid_to": day_iso(code.valid_to), "verified": code.verified, "source": code.source,
    }


def measured_kg(lines) -> dict:
    """``{milling batch id: oil measured at the completion}`` of the batches of ``lines`` whose oil
    was corrected (one query): the first applied correction's baseline."""
    batch_ids = {line.milling_batch_id for line in lines if line.milling_batch_id and line.oil_kg is not None}
    if not batch_ids:
        return {}
    found = {}
    rows = (OilCorrection.objects.filter(batch_id__in=batch_ids, status=OilCorrection.STATUS_APPLIED).order_by("batch_id", "id")
            .values_list("batch_id", "baseline_kg", "before_kg"))
    for batch_id, baseline, before in rows:
        found.setdefault(batch_id, baseline if baseline is not None else before)
    return found


def measured_body(line, measured, tolerance):
    """The oil measured next to the one registered, or None when they are the same (no correction)."""
    kg = measured.get(line.milling_batch_id) if line.milling_batch_id and line.oil_kg is not None else None
    if kg is None or kg <= 0:
        return None
    deviation = Decimal(line.oil_kg) - Decimal(kg)
    percent = quantize(deviation / Decimal(kg) * 100)
    return {"oil_kg": text(kg), "deviation_kg": text(deviation), "deviation_percent": str(percent),
            "tolerance_percent": str(tolerance), "beyond_tolerance": abs(percent) > tolerance}


def tank_body(tank):
    return {"id": tank.id, "code": tank.code, "name": tank.name, "sian_code": tank.sian_code} if tank is not None else None


def customer_body(customer):
    """The subject of a line for STAFF: number and name, whether it has its SIAN subject code."""
    if customer is None:
        return None
    return {"id": customer.id, "customer_number": customer.customer_number, "name": customer.full_name,
            "has_subject_code": bool(customer.sian_subject_code)}


def ticket_ref(ticket) -> dict | None:
    return {"id": ticket.id, **partita_ref(ticket)} if ticket else None


def line_body(line, *, tolerance, measured, is_head=True, detail=False) -> dict:
    """``line`` annotated with its ``due_state`` (``review.with_due_state``)."""
    customer = line.customer if line.customer_id else None
    principal = line.principal_customer if line.principal_customer_id else None
    run = line.bottling_run if line.bottling_run_id else None
    note = line.delivery_note if line.delivery_note_id else None
    ticket = line.ticket if line.ticket_id else None
    submission = line.submission if line.submission_id else None
    results = line.check_results or []
    discarded = line.content_snapshot.get("discarded") if register.is_discarded(line) else None
    pending = register.manual_pending(line)
    body = {
        "id": line.id,
        "source_key": line.source_key,
        "revision": line.revision,
        "action": line.action,
        "status": line.status,
        "is_head": is_head,
        "code": code_body(line.code) if line.code_id else None,
        "needs_code": line.needs_code,
        "operation_date": day_iso(line.operation_date),
        # the moment of the fact, the order within the day (None: the end of the day)
        "fact_at": iso(line.fact_at),
        "due_date": day_iso(line.due_date),
        "due_state": line.due_state,
        "campaign": {"id": line.campaign_id, "label": line.campaign.label},
        "is_third_party": line.is_third_party,
        "customer": customer_body(customer),
        # the "committente" of a triangulation of the own account (guida v6 p. 83): id and number (the
        # STAFF's page; its name is in the customer's page, never here)
        "principal_customer_id": line.principal_customer_id,
        "principal_customer": {"id": principal.id, "customer_number": principal.customer_number} if principal is not None else None,
        "tank": tank_body(line.tank if line.tank_id else None),
        "tank_to": tank_body(line.tank_to if line.tank_to_id else None),
        "lot": {"bottling_run_id": run.id, "lot_code": run.lot_code} if run is not None else None,
        "delivery_note": {"id": note.id, "number": note.number, "year": note.year, "issued_on": day_iso(note.issued_on),
                          "status": note.status} if note is not None else None,
        "ticket": ticket_ref(ticket),
        "milling_batch_id": line.milling_batch_id,
        "tank_movement_id": line.tank_movement_id,
        "settlement_id": line.settlement_id,
        "olives_kg": text(line.olives_kg),
        "oil_kg": text(line.oil_kg),
        "oil_liters": text(line.oil_liters),
        "measured": measured_body(line, measured, tolerance),
        "pomace_kg": text(line.pomace_kg),  # the G*/TG* lines
        "is_pomace": is_pomace(line),
        "category": line.category,
        "category_end": line.category_end,
        "category_analysis_id": line.category_analysis_id,
        "certification": line.certification,
        "is_organic": line.is_organic,
        "origin_code": line.origin_code,
        "origin_specific": line.origin_specific,
        "is_organic_end": line.is_organic_end,
        "origin_code_end": line.origin_code_end,
        "origin_specific_end": line.origin_specific_end,
        "cold_extraction": line.cold_extraction,
        "first_cold_pressing": line.first_cold_pressing,
        "dop": {
            "harvest_date": day_iso(line.harvest_date), "harvest_time": _time(line.harvest_time),
            "milling_date": day_iso(line.milling_date), "milling_time": _time(line.milling_time), "vintage": line.vintage,
            "collar_series_from": line.collar_series_from, "collar_series_to": line.collar_series_to,
            "package_capacity_liters": None if line.package_capacity_liters is None
            else str(Decimal(line.package_capacity_liters).quantize(Decimal("0.001"))),
            "certificate_date": day_iso(line.certificate_date), "certificate_number": line.certificate_number,
        },
        "document_type": line.document_type,
        "document_number": line.document_number,
        "document_date": day_iso(line.document_date),
        "notes": line.notes,
        "corrects_id": line.corrects_id,
        "correction_reason": line.correction_reason,
        "needs_review": line.needs_review,
        "check_results": results,
        "checks_summary": checks.summary(results),
        "registration_seq": line.registration_seq,
        "confirmed_by": username(line.confirmed_by) if line.confirmed_by_id else None,
        "confirmed_at": iso(line.confirmed_at),
        "second_confirmed_by": username(line.second_confirmed_by) if line.second_confirmed_by_id else None,
        "second_confirmed_at": iso(line.second_confirmed_at),
        "submission": {"id": submission.id, "status": submission.status, "uploaded_at": iso(submission.uploaded_at)}
        if submission is not None else None,
        "sian_operation_number": line.sian_operation_number,
        "outcome_message": line.outcome_message,
        "outcome_at": iso(line.outcome_at),
        "manual_entry": line.manual_entry,
        # an entry by hand waiting for a second user's confirmation (four eyes)
        "manual_pending": {"sian_operation_number": pending["sian_operation_number"], "operation_date": pending["operation_date"]}
        if pending else None,
        "discarded": discarded,
        "cancel_kind": ("discarded" if discarded else "source_removed") if line.status == CANCELLED else None,
        "editable_fields": editable_fields(line),
        "actions": actions_of(line, is_head=is_head),
        "created_by": username(line.created_by) if line.created_by_id else None,
        "created_at": iso(line.created_at),
        "updated_at": iso(line.updated_at),
    }
    if detail:
        spec = sources.spec_for(line.source_key)
        body["editable_fields"] = editable_fields(line, spec=spec if line.status == DRAFT else None)
        if spec is not None and line.status == DRAFT:
            body["date_bounds"] = [day_iso(spec["date_bounds"][0]), day_iso(spec["date_bounds"][1])] if spec["date_bounds"] else None
            body["suggested_code"] = spec["suggested_code"] or None
        # the fact is still in the system: a line sent is corrected (update), a cancellation would
        # be undone by the next sync (409 source_present); gone: it is cancelled
        body["category_choices"] = category_choices(line, body["editable_fields"])
        body["source_present"] = spec is not None
        body["rettifica_actions"] = (["update"] if spec is not None else ["cancel"]) if "rettifica" in body["actions"] else []
        body["source"] = source_body(line)
        body["revisions"] = [
            {"id": row.id, "revision": row.revision, "action": row.action, "status": row.status, "oil_kg": text(row.oil_kg),
             "oil_liters": text(row.oil_liters), "olives_kg": text(row.olives_kg), "pomace_kg": text(row.pomace_kg),
             "sian_operation_number": row.sian_operation_number, "correction_reason": row.correction_reason,
             "submission_id": row.submission_id, "created_at": iso(row.created_at)}
            for row in SianOperation.objects.filter(source_key=line.source_key).order_by("revision")
        ]
        body["history"] = [
            {"event_type": event.event_type, "created_at": iso(event.created_at), "actor": event.actor_username or None,
             "reason": (event.payload or {}).get("reason"), "status": (event.after or {}).get("status")}
            for event in AuditEvent.objects.filter(target_type="sianoperation", target_id=str(line.id)).order_by("created_at", "id")
        ]
    return body


def source_body(line) -> dict:
    """What the line comes from, with the links of the UI (partita, tank movement, lot, DDT)."""
    match = sources.parse_key(line.source_key)
    groups = match.groupdict() if match else {}
    if groups.get("batch"):
        return {"kind": "batch", "batch_id": int(groups["batch"]), "mode": groups["mode"], "ticket_id": line.ticket_id}
    if groups.get("movement"):
        movement = line.tank_movement if line.tank_movement_id else None
        return {"kind": "movement", "movement_id": int(groups["movement"]), "movement_kind": movement.kind if movement else None,
                "moved_at": iso(movement.moved_at) if movement else None, "ticket_id": line.ticket_id}
    if groups.get("mix"):
        return {"kind": "mix", "movement_id": int(groups["mix"]), "ticket_id": line.ticket_id}
    if groups.get("run"):
        # ``labelling``: the TL2 of the lot (``run:<id>:TL2``), else its TL/TL1
        return {"kind": "run", "bottling_run_id": int(groups["run"]),
                "lot_code": line.bottling_run.lot_code if line.bottling_run_id else None,
                "order_id": line.bottling_run.order_id if line.bottling_run_id else None,
                "labelling": bool(groups.get("run_step"))}
    if groups.get("ddt"):
        return {"kind": "ddt", "delivery_note_id": int(groups["ddt"]), "bottling_run_id": int(groups["ddt_run"])}
    if groups.get("settlement"):
        return {"kind": "settlement", "settlement_id": line.settlement_id, "ticket_id": line.ticket_id}
    if groups.get("declass"):
        # ``side``: ``src`` the oil moved, ``dst`` an owner's DOP/IGP oil in the destination, ``bio``
        # an owner's organic oil in the destination that is not organic any more
        side = groups["declass_side"].split(":", 1)[0]
        return {"kind": "declass", "movement_id": int(groups["declass"]), "side": side, "tank_id": line.tank_id}
    if groups.get("classification"):
        body = {"kind": "classification", "classification_id": int(groups["classification"]), "tank_id": line.tank_id}
        if groups.get("classification_run"):  # the O0/T10 of a lot the classification of its tank reclassified
            body.update(bottling_run_id=int(groups["classification_run"]),
                        lot_code=line.bottling_run.lot_code if line.bottling_run_id else None)
        return body
    if groups.get("manual"):
        return {"kind": "manual"}
    if groups.get("pomace"):  # a pomace exit or return
        from ...models import PomaceMovement

        kind, destination = PomaceMovement.objects.filter(pk=groups["pomace"]).values_list("kind", "destination").first() or (None, None)
        return {"kind": "pomace", "movement_id": int(groups["pomace"]), "movement_kind": kind, "destination": destination or None}
    if groups.get("pomace_inventory"):
        return {"kind": "pomace_inventory", "inventory_id": int(groups["pomace_inventory"]), "counted_on": day_iso(line.operation_date)}
    # the supplier by its number, as the subject of the line
    supplier = line.customer.customer_number if line.customer_id else None
    if groups.get("intake"):
        return {"kind": "intake", "intake_id": int(groups["intake"]), "supplier_number": supplier}
    if groups.get("intake_day"):
        day = groups["intake_day"]
        return {"kind": "intake_day", "supplier_id": int(groups["intake_day_supplier"]), "supplier_number": supplier,
                "day": f"{day[:4]}-{day[4:6]}-{day[6:]}"}
    if groups.get("sale"):
        from ...models import BulkOilSaleLine

        sale_id = BulkOilSaleLine.objects.filter(pk=groups["sale"]).values_list("sale_id", flat=True).first()
        return {"kind": "sale", "sale_id": sale_id, "sale_line_id": int(groups["sale"]), "tank_id": line.tank_id}
    if groups.get("retail_run"):
        return {"kind": "retail", "bottling_run_id": int(groups["retail_run"]),
                "lot_code": line.bottling_run.lot_code if line.bottling_run_id else None, "period": groups["retail_period"]}
    if groups.get("fg_movement"):
        from ...models import FinishedGoodsMovement

        kind = FinishedGoodsMovement.objects.filter(pk=groups["fg_movement"]).values_list("kind", flat=True).first()
        return {"kind": "fg_movement", "movement_id": int(groups["fg_movement"]), "movement_kind": kind,
                "bottling_run_id": line.bottling_run_id, "lot_code": line.bottling_run.lot_code if line.bottling_run_id else None}
    if groups.get("dop_cert"):
        return {"kind": "dop_cert", "certification_id": int(groups["dop_cert"]), "tank_id": line.tank_id}
    return {"kind": "unknown"}


SUBMISSION_STATUS_COUNTS = {
    f"{status}_count": Count("operations", filter=Q(operations__status=status))
    for status in (EXPORTED, ACCEPTED, ACCEPTED_WITH_ERRORS, REJECTED)
}


def submission_body(submission, *, detail=False) -> dict:
    from . import adapters

    adapter = adapters.get(submission.adapter)
    body = {
        "id": submission.id,
        "adapter": submission.adapter,
        "adapter_version": submission.adapter_version,
        "official": bool(adapter is not None and adapter.official),
        "status": submission.status,
        "filename": submission.filename,
        "sha256": submission.sha256,
        "line_count": submission.line_count,
        "created_at": iso(submission.created_at),
        "created_by": username(submission.created_by) if submission.created_by_id else None,
        "uploaded_at": iso(submission.uploaded_at),
        "uploaded_by": username(submission.uploaded_by) if submission.uploaded_by_id else None,
        "outcome_imported_at": iso(submission.outcome_imported_at),
        "outcome_imported_by": username(submission.outcome_imported_by) if submission.outcome_imported_by_id else None,
        "outcome_status": submission.outcome_status,
        "outcome_sha256": submission.outcome_sha256,
        "counts": {status: getattr(submission, f"{status}_count", None)
                   for status in (EXPORTED, ACCEPTED, ACCEPTED_WITH_ERRORS, REJECTED)},
    }
    if detail:
        rows = submission.operations.only("id", "operation_date", "fact_at", "registration_seq")
        body["operation_ids"] = [row.id for row in sorted(rows, key=ledger.order_key)]  # the file's order
    return body
