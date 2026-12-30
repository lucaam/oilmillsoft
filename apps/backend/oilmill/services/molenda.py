"""The delivery of a partita's oil and how its charges are paid: in cash, or partly in oil (the
molenda: a percentage of the oil, kg per quintal of olives, or the covered amount at a value per kg).
The delivery closes the charges and moves the oil (T0A: back to the customer, the molenda to the mill's
tank; T0B: the molenda and the withdrawal out of the deposit), its undo reverses every movement.
Lock order (§1.4): capacity, weighings, ticket, batch, charges and delivery, tanks by id.
"""

from decimal import Decimal

from django.db import transaction
from django.utils import timezone

from ..errors import DomainError
from ..models import (
    AdminPolicy,
    MillingBatch,
    OilCorrection,
    OilSettlement,
    PartitaCharge,
    PriceList,
    QueueTicket,
    StorageTank,
    TankMovement,
    Weighing,
)
from . import compliance, credits, pricing, reconciliation, sian_hooks, stock
from . import queue as queue_service
from .audit import record as audit
from .common import CENT, quantize, text, user_or_none
from .oil import yield_percent as oil_yield_percent
from .partita import require_third_party

ZERO = Decimal("0.00")
HUNDRED = Decimal("100")
TM = TankMovement
DELIVERABLE = (QueueTicket.STATUS_COMPLETED, QueueTicket.STATUS_COLLECTED)
PAYMENT_MODES = (OilSettlement.PAYMENT_CASH, OilSettlement.PAYMENT_OIL)
# percent and quintal modes: the molenda covers the milling lines, the minimum included
MILLING_LINE_KINDS = (pricing.KIND_MILLING_LINE, pricing.KIND_MINIMUM_LINE)
MAX_OVERRIDE_REASON = 200
MIN_CONFIRMATION_REASON = 10  # a warning with ``reason_required`` (the rule of the other confirmations)


class DeliveryError(DomainError):
    """A delivery refused (``extra``: ids, kg, amounts and codes only)."""

    default_detail = "Consegna non consentita."


def parse_kg(value, field):
    """A quantity ≥ 0 from the API (string or number), None when absent; 400 ``invalid_molenda``
    / ``invalid_withdrawal``, or ``invalid_decimal`` with more than 2 decimals."""
    if value is None or value == "":
        return None
    code = "invalid_molenda" if field == "molenda_kg" else "invalid_withdrawal"
    invalid = "Quantità non valida."
    if isinstance(value, bool):
        raise DeliveryError(400, code, invalid, field=field)
    try:
        number = Decimal(str(value).strip().replace(",", "."))
    except (ArithmeticError, TypeError, ValueError):
        raise DeliveryError(400, code, invalid, field=field) from None
    if not number.is_finite() or number < 0 or number > Decimal("99999999.99"):
        raise DeliveryError(400, code, invalid, field=field)
    if number != number.quantize(CENT):
        raise DeliveryError(400, "invalid_decimal", "Al massimo due decimali.", field=field)
    return number.quantize(CENT)


def oil_of(batch):
    """The kg of the batch's oil, None without oil (litres only: × the batch's density)."""
    if batch is None:
        return None
    oil_kg, _liters = stock._batch_oil(batch)
    return oil_kg if oil_kg > 0 else None


def _line_keys(lines):
    """A key per line: the id of a stored line, ``auto-<n>`` for the n-th automatic line of an
    open partita (computed, without an id). The order is the one ``pricing.close`` keeps."""
    keys, auto = [], 0
    for line in lines:
        if line["id"] is not None:
            keys.append(str(line["id"]))
        else:
            keys.append(f"auto-{auto}")
            auto += 1
    return keys


def _keys_from(covered):
    if covered is None:
        return None
    if isinstance(covered, str):
        covered = [part for part in covered.split(",") if part.strip()]
    if not isinstance(covered, (list, tuple)):
        raise DeliveryError(400, "invalid_covered", "Le righe pagate in olio vanno indicate in un elenco.")
    return [str(item).strip() for item in covered]


def _tank(tank_id):
    if tank_id in (None, ""):
        return None
    tank = StorageTank.objects.filter(pk=tank_id).first()
    if tank is None:
        raise DeliveryError(400, "invalid_tank", "Botte non trovata.", tank_id=tank_id)
    return tank


def _advisories(customer, batch):
    """The compliance advisories of a molenda, on the CUAA group and the campaign of the milling."""
    campaign = compliance.batch_campaign(batch)
    return [
        {**advisory, "severity": advisory.get("severity") or "warning"}
        for advisory in (compliance.advisories_for_oil_transfer(customer, kind="molenda", campaign=campaign) or [])
    ]


def plan(ticket, batch, *, payment_mode, covered=None, molenda_kg=None, override_reason="", withdraw_kg=None,
         tank_id=None, summary=None, policy=None, occurred_at=None):
    """What a delivery would record, without writing; ``occurred_at`` (a delivery registered later)
    is the moment whose T0B stock counts."""
    if payment_mode not in PAYMENT_MODES:
        raise DeliveryError(400, "invalid_payment", "Il pagamento è in denaro (cash) o in olio (oil).")
    policy = policy or AdminPolicy.get_current()
    summary = summary or pricing.summary(ticket)
    lines = summary["lines"]
    keys = _line_keys(lines)
    oil_kg = oil_of(batch)
    t0b = batch is not None and batch.sian_mode == stock.T0B and batch.storage_tank_id is not None
    price_list = PriceList.objects.filter(pk=summary["price_list"]["id"]).first() if summary["price_list"] else None
    mode = price_list.molenda_mode if price_list is not None else ""
    rate = None
    if mode == PriceList.MOLENDA_PERCENT:
        rate = price_list.molenda_percent
    elif mode == PriceList.MOLENDA_VALUE:
        rate = price_list.oil_value_per_kg
    elif mode == PriceList.MOLENDA_QUINTAL:
        rate = price_list.molenda_kg_per_quintal
    available = bool(mode) and rate is not None and rate > 0

    covered_indexes = []
    if payment_mode == OilSettlement.PAYMENT_OIL:
        if oil_kg is None:
            raise DeliveryError(400, "oil_required", "Il pagamento in olio richiede l'olio della molitura.")
        if not available:
            raise DeliveryError(400, "molenda_unavailable", "Il listino applicabile non ha un modo di molenda.")
        wanted = _keys_from(covered)
        covered_indexes = [index for index, line in enumerate(lines)
                           if mode == PriceList.MOLENDA_VALUE or line["kind"] in MILLING_LINE_KINDS]
        if wanted is not None:
            unknown = sorted(set(wanted) - set(keys))
            if unknown:
                raise DeliveryError(400, "invalid_covered", "Righe coperte non valide per questa partita.", keys=unknown)
            fixed = [keys[index] for index in covered_indexes]
            if mode != PriceList.MOLENDA_VALUE and set(wanted) != set(fixed):
                # the percent and the quintal molenda pay the milling whatever is chosen: another set of lines
                # would have the customer pay the milling twice, or a service with no oil
                raise DeliveryError(400, "covered_not_selectable",
                                    "Con la molenda a percentuale o a quintale l'olio paga le righe della molitura.",
                                    covered_keys=fixed)
            covered_indexes = [index for index, key in enumerate(keys) if key in wanted]
    covered_amount = sum((Decimal(lines[index]["amount"]) for index in covered_indexes), ZERO)

    computed = ZERO
    if payment_mode == OilSettlement.PAYMENT_OIL:
        if mode == PriceList.MOLENDA_PERCENT:
            computed = quantize(oil_kg * rate / HUNDRED)
        elif mode == PriceList.MOLENDA_QUINTAL:
            # kg of oil per quintal (100 kg) of the olives milled
            computed = quantize(Decimal(ticket.olives_kg or 0) * rate / HUNDRED)
        else:
            computed = quantize(covered_amount / rate)
        if molenda_kg is None and computed > oil_kg:
            raise DeliveryError(400, "molenda_exceeds_oil", "La molenda calcolata supera l'olio prodotto: indica la molenda "
                                "trattenuta con il motivo.", molenda_kg_computed=text(computed), oil_kg=text(oil_kg))
    molenda = computed
    reason = override_reason.strip() if isinstance(override_reason, str) else ""
    if payment_mode == OilSettlement.PAYMENT_OIL and molenda_kg is not None:
        if molenda_kg < 0 or molenda_kg > oil_kg:
            raise DeliveryError(400, "invalid_molenda", "La molenda va da 0 all'olio prodotto.", oil_kg=text(oil_kg))
        if molenda_kg != computed:
            if not reason:
                raise DeliveryError(400, "override_reason_required", "Indica il motivo della molenda modificata.")
            if len(reason) > MAX_OVERRIDE_REASON:
                raise DeliveryError(400, "override_reason_required", f"Il motivo è al massimo di {MAX_OVERRIDE_REASON} caratteri.")
        molenda = molenda_kg
    if molenda == computed:
        reason = ""

    tank = _tank(tank_id)
    withdraw = None
    kept = ZERO
    if t0b:
        oil = oil_kg or ZERO
        withdraw = quantize(oil - molenda) if withdraw_kg is None else withdraw_kg
        kept = quantize(oil - molenda - withdraw)
        if withdraw < 0 or kept < 0:
            raise DeliveryError(400, "invalid_withdrawal", "Il ritiro supera l'olio della partita al netto della molenda.",
                                max_kg=text(max(oil - molenda, ZERO)))
        # the molenda and the withdrawal leave the customer's stock in the batch's tank now: the
        # check of the record's movements (stock.move), so the preview predicts its 409
        available = stock.available(batch.storage_tank_id, ticket.customer_id, occurred_at)
        if molenda + withdraw > 0 and available - molenda - withdraw < 0:
            raise stock.stock_negative(batch.storage_tank, available)
        returned = withdraw
        molenda_tank = tank or batch.storage_tank
    else:
        returned = quantize(oil_kg - molenda) if oil_kg is not None else None
        molenda_tank = tank

    warnings = []
    if molenda > 0:
        warnings.extend(_advisories(ticket.customer, batch))
        if molenda_tank is None:
            if policy.molenda_tank_required:
                raise DeliveryError(400, "molenda_tank_required", "La molenda va caricata in una botte del frantoio.")
            warnings.append({"code": "molenda_without_tank", "severity": "warning"})
        else:
            if molenda_tank.retired_at is not None:
                raise DeliveryError(409, "tank_retired", f"La botte {molenda_tank.code} è ritirata.", tank_id=molenda_tank.id)
            # the owners in the tank when the molenda goes in: after the customer's molenda and
            # withdrawal when it is the batch's tank (the order of _movements)
            stocked = stock.owners_with_stock(molenda_tank)
            if t0b and molenda_tank.id == batch.storage_tank_id:
                remaining = stocked.get(ticket.customer_id, ZERO) - molenda - (withdraw or ZERO)
                if remaining > 0:
                    stocked[ticket.customer_id] = remaining
                else:
                    stocked.pop(ticket.customer_id, None)
            others = {owner for owner in stocked if owner is not None}
            if others:
                if policy.multi_owner_tank_policy == AdminPolicy.MULTI_OWNER_BLOCK and None not in stocked:
                    raise DeliveryError(409, "tank_multiple_owners",
                                        f"La botte {molenda_tank.code} contiene olio di altri proprietari: scegli una botte del frantoio.",
                                        tank_id=molenda_tank.id, count=len(others) + 1)
                warnings.append({"code": "tank_multiple_owners", "severity": "info", "tank_id": molenda_tank.id,
                                 "count": len(others) + 1})
            mix = stock.origin_mix(molenda_tank, set(stock._origin_keys([ticket.id]).values()), exclude_ticket=ticket.id)
            if mix is not None:
                confirm = stock.mixed_origin_policy(policy) == stock.MIXED_ORIGIN_CONFIRM
                warnings.append({"code": "tank_mixed_origin", "severity": "warning" if confirm else "info", "tank_id": molenda_tank.id,
                                 "qualification": dict(zip(("is_organic", "certification", "certification_name"), mix, strict=True))})

    total = Decimal(summary["total"])
    settled = covered_amount if payment_mode == OilSettlement.PAYMENT_OIL else ZERO
    return {
        "ticket_id": ticket.id,
        "status": ticket.status,
        "sian_mode": batch.sian_mode if batch is not None else "",
        "storage_tank": batch.storage_tank if t0b else None,
        "oil_kg": oil_kg,
        "oil_liters": batch.oil_liters if batch is not None and oil_kg is not None else None,
        "yield_percent": oil_yield_percent(oil_kg, ticket.olives_kg),
        "payment_mode": payment_mode,
        "molenda_mode": mode,
        "molenda_rate": rate,
        "molenda_available": available and oil_kg is not None,
        "lines": [{**line, "key": key, "covered": index in covered_indexes} for index, (line, key) in enumerate(zip(lines, keys, strict=True))],
        "covered_indexes": covered_indexes,
        "covered_selectable": mode == PriceList.MOLENDA_VALUE,
        "total": total,
        "covered_amount": covered_amount,
        "molenda_kg_computed": computed,
        "molenda_kg": molenda,
        "override_reason": reason,
        "oil_returned_kg": returned,
        "withdraw_kg": withdraw,
        "oil_kept_in_stock_kg": kept,
        "amount_settled_in_oil": settled,
        "amount_due_cash": total - settled,
        "molenda_tank": molenda_tank,
        "t0b": t0b,
        "warnings": warnings,
    }


def gross_of_plan(result):
    """The gross amounts of a plan (as ``pricing.delivery_amounts``): None where a gross is unknown
    (prices without VAT and no rate)."""
    lines = result["lines"]
    if not lines or all(line.get("vat_included", True) for line in lines):
        return {"prices_include_vat": True, "total_gross": result["total"],
                "amount_settled_in_oil_gross": result["amount_settled_in_oil"], "amount_due_cash_gross": result["amount_due_cash"]}

    def gross(rows):
        values = [line.get("amount_gross") for line in rows]
        return None if any(value is None for value in values) else sum((Decimal(value) for value in values), ZERO)

    total = gross(lines)
    oil = gross([line for line in lines if line["covered"]]) if result["payment_mode"] == OilSettlement.PAYMENT_OIL else ZERO
    return {"prices_include_vat": False, "total_gross": total, "amount_settled_in_oil_gross": oil,
            "amount_due_cash_gross": None if total is None or oil is None else total - oil}


def parse_confirmations(acknowledge=(), confirmations=None):
    """``(codes, {code: reason}, {code: {reason, reason_code, reason_date}})`` of ``acknowledge`` and
    ``confirmations``."""
    codes = {str(code) for code in (acknowledge or []) if isinstance(code, (str, int)) and not isinstance(code, bool)}
    reasons, items = {}, {}
    if confirmations in (None, ""):
        return codes, reasons, items
    if not isinstance(confirmations, (list, tuple)):
        raise DeliveryError(400, "invalid_confirmations", "Le conferme vanno indicate in un elenco di codici con il motivo.")
    for item in confirmations:
        code = item.get("code") if isinstance(item, dict) else None
        reason = item.get("reason", "") if isinstance(item, dict) else None
        extra = [item.get(name) for name in ("reason_code", "reason_date")] if isinstance(item, dict) else [None]
        if (not isinstance(code, str) or not code.strip() or not isinstance(reason, (str, type(None)))
                or not all(isinstance(value, (str, type(None))) for value in extra)):
            raise DeliveryError(400, "invalid_confirmations", "Le conferme vanno indicate in un elenco di codici con il motivo.")
        reason = (reason or "").strip()
        if len(reason) > MAX_OVERRIDE_REASON:
            raise DeliveryError(400, "invalid_confirmations", f"Il motivo è al massimo di {MAX_OVERRIDE_REASON} caratteri.",
                                field=code.strip())
        codes.add(code.strip())
        if reason:
            reasons[code.strip()] = reason
        items[code.strip()] = {"reason": reason, "reason_code": extra[0], "reason_date": extra[1]}
    return codes, reasons, items


def check_confirmations(warnings, codes, reasons, items=None):
    """409 ``confirmation_required`` with every warning to confirm (severity not ``info``) while one is
    missing or lacks its reason; else ``({code: reason text}, {code: structured reason})``."""
    items = items or {}
    to_confirm = [warning for warning in warnings if warning.get("severity") != "info"]
    listed, missing, given, structured = [], False, {}, {}
    for warning in to_confirm:
        code = warning["code"]
        entry = dict(warning)
        if warning.get("reason_required") and warning.get("reason_codes"):
            parsed, offered = compliance.structured_reason(items.get(code) or {})
            if parsed is None:
                missing = True
                if offered:
                    entry["reason_invalid"] = True
            else:
                given[code] = parsed["reason"]
                structured[code] = parsed
        elif warning.get("reason_required"):
            reason = reasons.get(code, "")
            if not MIN_CONFIRMATION_REASON <= len(reason) <= MAX_OVERRIDE_REASON:
                missing = True
                if code in reasons:
                    entry["reason_invalid"] = True
            else:
                given[code] = reason
        elif code not in codes:
            missing = True
        elif code in reasons:
            given[code] = reasons[code]
        listed.append(entry)
    if missing:
        raise DeliveryError(409, "confirmation_required", "Conferma gli avvisi per registrare la consegna.", warnings=listed)
    return given, structured


def _check_deliverable(ticket):
    require_third_party(ticket)  # an own partita has no delivery
    if OilSettlement.objects.filter(ticket_id=ticket.id).exists():
        raise DeliveryError(409, "already_delivered", "La consegna di questa partita è già registrata.", ticket_id=ticket.id)
    if ticket.status not in DELIVERABLE:
        raise DeliveryError(409, "delivery_not_allowed", "La consegna si registra per una partita pronta o ritirata.",
                            current_status=ticket.status)
    pending = OilCorrection.objects.filter(batch__ticket_id=ticket.id, status=OilCorrection.STATUS_PENDING).values_list(
        "id", flat=True).first()
    if pending is not None:
        # the oil may still change: a delivery now would split it on a value that the second
        # approval could make impossible to apply (stock_negative), and stay on the old one
        raise DeliveryError(409, "correction_pending", "Una correzione dell'olio attende la conferma: confermala o annullala prima della consegna.", correction_id=pending)


def delivery_moment(batch, occurred_on, late_reason, *, check_reason=True):
    """``(moment, late_reason, warnings)`` of a delivery dated ``occurred_on``, never before the end of
    the milling (the rule of the deposit's operations)."""
    not_before = batch.completed_at if batch is not None else None
    return stock.registration_moment(occurred_on, late_reason, operation="delivery", not_before=not_before,
                                     check_reason=check_reason)


def preview(ticket_id, *, occurred_on=None, late_reason="", **options):
    """The plan of a delivery and the reconciliation blockers, without locks or writes."""
    ticket = QueueTicket.objects.select_related("customer").filter(pk=ticket_id).first()
    if ticket is None:
        raise DeliveryError(404, "not_found", "Partita non trovata.")
    _check_deliverable(ticket)
    batch = MillingBatch.objects.select_related("storage_tank").filter(ticket=ticket).first()
    moment, late = None, []
    if occurred_on is not None:
        moment, _reason, late = delivery_moment(batch, occurred_on, late_reason, check_reason=False)
    result = plan(ticket, batch, occurred_at=moment, **options)
    result["warnings"] = late + result["warnings"]
    result["blockers"] = list(reconciliation.delivery_blockers(ticket) or [])
    return result


def _lock(ticket_id):
    """Capacity, weighings, ticket, batch: the queue's lock order (the delivery moves the
    partita to collected through ``queue.transition``)."""
    queue_service.lock_capacity()
    list(Weighing.objects.select_for_update(of=("self",)).filter(queue_ticket_id=ticket_id).order_by("id"))
    ticket = QueueTicket.objects.select_for_update(of=("self",)).select_related("customer", "campaign").filter(pk=ticket_id).first()
    if ticket is None:
        raise DeliveryError(404, "not_found", "Partita non trovata.")
    batch = MillingBatch.objects.select_for_update(of=("self",)).filter(ticket=ticket).first()
    return ticket, batch


def settlement_snapshot(settlement):
    return {
        "settlement_id": settlement.id,
        "ticket_id": settlement.ticket_id,
        "payment_mode": settlement.payment_mode,
        "oil_produced_kg": text(settlement.oil_produced_kg),
        "molenda_mode": settlement.molenda_mode,
        "molenda_rate": str(settlement.molenda_rate) if settlement.molenda_rate is not None else None,
        "molenda_kg_computed": text(settlement.molenda_kg_computed),
        "molenda_kg": text(settlement.molenda_kg),
        "oil_returned_kg": text(settlement.oil_returned_kg),
        "oil_kept_in_stock_kg": text(settlement.oil_kept_in_stock_kg),
        "amount_total": text(settlement.amount_total),
        "amount_settled_in_oil": text(settlement.amount_settled_in_oil),
        "amount_due_cash": text(settlement.amount_due_cash),
        "tank_movement_id": settlement.tank_movement_id,
        "delivered_on": timezone.localtime(settlement.delivered_at).date().isoformat() if settlement.delivered_at else None,
    }


def _movements(result, settlement, ticket, batch, *, actor, acknowledge, occurred_at=None):
    """The tank movements of a delivery, linked to it and to the partita, dated ``occurred_at``."""
    molenda = result["molenda_kg"]
    target = result["molenda_tank"]
    density = batch.oil_density_kg_per_l if batch is not None else None
    note = f"Molenda partita {ticket.queue_number}/{ticket.campaign.label}"
    created, warnings = [], []
    if result["t0b"]:
        stock.lock_tanks(batch.storage_tank_id, target)
        if molenda > 0:
            movement, _w = stock._move(kind=TM.KIND_MOLENDA_UNLOAD, tank=batch.storage_tank_id, owner=ticket.customer_id, kg=molenda,
                                       density=density, actor=actor, ticket=ticket.id, settlement=settlement, reason=note,
                                       occurred_at=occurred_at)
            created.append(movement)
    elif target is not None and molenda > 0:
        stock.lock_tanks(target)
    if result["t0b"] and result["withdraw_kg"] and result["withdraw_kg"] > 0:
        movement, _w = stock._move(kind=TM.KIND_RETURN_BULK, tank=batch.storage_tank_id, owner=ticket.customer_id,
                                   kg=result["withdraw_kg"], density=density, actor=actor, ticket=ticket.id, settlement=settlement,
                                   reason=f"Ritiro alla consegna della partita {ticket.queue_number}/{ticket.campaign.label}",
                                   occurred_at=occurred_at)
        created.append(movement)
    # the mill's load last: a tank the customer leaves empty has one owner (block policy)
    if target is not None and molenda > 0:
        movement, move_warnings = stock._move(kind=TM.KIND_MOLENDA_LOAD, tank=target, owner=None, kg=molenda, density=density,
                                              actor=actor, ticket=ticket.id, settlement=settlement, reason=note,
                                              acknowledge=acknowledge, occurred_at=occurred_at)
        created.append(movement)
        warnings.extend(move_warnings)
        settlement.tank_movement = movement
    return created, warnings


def record(ticket_id, *, actor, payment_mode, covered=None, molenda_kg=None, override_reason="", tank_id=None,
           withdraw_kg=None, notes="", acknowledge=(), confirmations=None, occurred_on=None, late_reason=""):
    """``(settlement, movements, warnings)``; ``occurred_on``: the real date of a delivery registered
    later, with ``late_reason`` past the SIAN term."""
    codes, reasons, items = parse_confirmations(acknowledge, confirmations)
    acknowledge = sorted(codes)
    with transaction.atomic():
        ticket, batch = _lock(ticket_id)
        _check_deliverable(ticket)
        blockers = list(reconciliation.delivery_blockers(ticket) or [])
        if blockers:
            raise DeliveryError(409, "reconciliation_open", "Ci sono punti di riconciliazione aperti che bloccano la consegna.",
                                item_ids=[item.get("id") for item in blockers])
        moment, late_text, late = None, "", []
        if occurred_on is not None:
            moment, late_text, late = delivery_moment(batch, occurred_on, late_reason)
        result = plan(ticket, batch, payment_mode=payment_mode, covered=covered, molenda_kg=molenda_kg,
                      override_reason=override_reason, withdraw_kg=withdraw_kg, tank_id=tank_id, occurred_at=moment)
        confirmed_reasons, structured = check_confirmations(result["warnings"], codes, reasons, items)

        closed = pricing.close(ticket, actor)
        closed_here = not closed.get("already_applied")
        if len(closed["lines"]) != len(result["lines"]):  # never under these locks; defensive
            raise DeliveryError(409, "charges_changed", "Gli addebiti sono cambiati: ricarica la consegna.")
        covered_ids = [closed["lines"][index]["id"] for index in result["covered_indexes"]]
        if covered_ids:
            PartitaCharge.objects.filter(ticket=ticket, pk__in=covered_ids).update(settled_in_oil=True)
        user = user_or_none(actor)
        settlement = OilSettlement.objects.create(
            ticket=ticket,
            payment_mode=payment_mode,
            oil_produced_kg=result["oil_kg"],
            molenda_mode=result["molenda_mode"] if payment_mode == OilSettlement.PAYMENT_OIL else "",
            molenda_rate=result["molenda_rate"] if payment_mode == OilSettlement.PAYMENT_OIL else None,
            molenda_kg_computed=result["molenda_kg_computed"],
            molenda_kg=result["molenda_kg"],
            override_reason=result["override_reason"],
            oil_returned_kg=result["oil_returned_kg"],
            oil_kept_in_stock_kg=result["oil_kept_in_stock_kg"],
            amount_total=result["total"],
            amount_settled_in_oil=result["amount_settled_in_oil"],
            amount_due_cash=result["amount_due_cash"],
            delivered_by=user,
            notes=notes or "",
            collected_before=ticket.status == QueueTicket.STATUS_COLLECTED,
            charges_closed_by_delivery=closed_here,
            late_reason=late_text if late else "",
            delivered_at=moment if moment is not None else timezone.now(),
        )
        movements, move_warnings = _movements(result, settlement, ticket, batch, actor=actor, acknowledge=acknowledge,
                                              occurred_at=moment)
        if settlement.tank_movement_id is not None:
            settlement.save(update_fields=["tank_movement"])

        if ticket.status == QueueTicket.STATUS_COMPLETED:
            queue_service.transition(ticket.id, QueueTicket.STATUS_COLLECTED, actor=actor, event_type="queue.delivered",
                                     expect_status=QueueTicket.STATUS_COMPLETED)
        else:
            queue_service.publish_ticket_updated(ticket, actor=actor)
        credits.on_delivered(settlement, actor=actor)
        sian_hooks.on_delivery(settlement, actor=actor)
        reconciliation.refresh(ticket=ticket)
        for warning in result["warnings"]:
            if warning["code"] == compliance.FASCICOLO_NO_SALE and warning["code"] in structured:
                # the molenda of a producer without a fascicolo, confirmed with its reason
                compliance.record_transfer_override(
                    ticket, structured[warning["code"]], kind="molenda", actor=actor, policy=warning.get("policy"),
                    settlement_id=settlement.id, molenda_kg=text(settlement.molenda_kg), campaign_id=warning.get("campaign_id"),
                )
        warnings = late + result["warnings"] + [warning for warning in move_warnings
                                                if warning["code"] not in {item["code"] for item in result["warnings"]}]
        snapshot = settlement_snapshot(settlement)
        audit("delivery.recorded",
              {**snapshot, "queue_number": ticket.queue_number, "customer_number": ticket.customer.customer_number,
               "override_reason": settlement.override_reason, "covered_line_ids": covered_ids,
               "movement_ids": [movement.id for movement in movements], "acknowledged": acknowledge,
               "confirmation_reasons": confirmed_reasons,
               "confirmation_reason_codes": {code: reason["reason_code"] for code, reason in structured.items()},
               "late_registration": bool(late), "late_reason": settlement.late_reason,
               "warnings": sorted({warning["code"] for warning in warnings})},
              actor=actor, target=ticket, after=snapshot)
        return settlement, movements, warnings


def status_after_undo(settlement) -> str:
    """The partita's state once its delivery is undone: still collected when it was picked up before the delivery."""
    return QueueTicket.STATUS_COLLECTED if settlement.collected_before else QueueTicket.STATUS_COMPLETED


def undo(ticket_id, *, actor):
    """``(ticket, reversals, charges reopened)``: the partita back to the state it had before the delivery, the
    ticket read again after the charges are reopened."""
    with transaction.atomic():
        ticket, _batch = _lock(ticket_id)
        require_third_party(ticket)
        settlement = OilSettlement.objects.select_for_update().filter(ticket=ticket).first()
        if settlement is None:
            raise DeliveryError(409, "no_delivery", "La partita non ha una consegna registrata.", current_status=ticket.status)
        if ticket.status != QueueTicket.STATUS_COLLECTED:
            raise DeliveryError(409, "delivery_not_allowed", "La partita non è più ritirata.", current_status=ticket.status)
        credits.on_delivery_undone(ticket, actor=actor)
        movements = stock.live(TM.objects.filter(settlement=settlement))
        stock.lock_tanks(*(movement.storage_tank_id for movement in movements))
        for movement in movements:
            if movement.kind == TM.KIND_RETURN_BULK:
                stock.refuse_in_ddt(movement)  # an issued DDT would carry oil back in deposit
        reversals = stock.reverse_all(movements, reason=stock.REASON_DELIVERY_UNDONE, actor=actor)
        snapshot = settlement_snapshot(settlement)
        back_to = status_after_undo(settlement)
        reopen = settlement.charges_closed_by_delivery and ticket.charges_closed_at is not None
        PartitaCharge.objects.filter(ticket=ticket, settled_in_oil=True).update(settled_in_oil=False)
        settlement.delete()  # its movements stay, with the partita (settlement SET_NULL)
        if reopen:  # charges closed before the delivery stay closed: reopening them is the ADMINS'
            pricing.reopen(ticket, actor)
        if back_to == QueueTicket.STATUS_COLLECTED:
            # picked up before the delivery: it stays collected, with the provisional credit of a
            # pickup without delivery back (credits.on_collected), on the charges as reopened
            ticket.refresh_from_db()
            credits.on_collected(ticket, actor=actor)
            queue_service.publish_ticket_updated(ticket, actor=actor)
        else:
            ticket, _event = queue_service.transition(ticket.id, back_to, actor=actor,
                                                      event_type="queue.delivery_undone", expect_status=QueueTicket.STATUS_COLLECTED)
        sian_hooks.on_delivery_undone(ticket, actor=actor)
        reconciliation.refresh(ticket=ticket)
        audit("delivery.undone",
              {"ticket_id": ticket.id, "queue_number": ticket.queue_number, "customer_number": ticket.customer.customer_number,
               "reversal_ids": [reversal.id for reversal in reversals], "status": ticket.status},
              actor=actor, target=ticket, before=snapshot)
        return ticket, reversals, reopen
