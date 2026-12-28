"""The delivery of a partita's oil and the molenda (F6, docs/specs/fase-2-funzioni-competitor.md
§4 F6, as extended by amministrazione-sian-pacchetti.md §4.3 "Consegna").

At the delivery the office records how the charges are paid: in cash, or partly in oil (the
molenda, a percentage of the oil, the covered amount at a value per kg, or kg of oil per quintal
of olives (domain review B7), from the price list in force). The delivery closes the charges (``pricing.close``), marks the covered lines
``settled_in_oil`` and moves a ``completed`` partita to ``collected`` in the same transaction
(event ``queue.delivered``: the generic undo never reverses it). A partita ``collected``
without a delivery gets one recorded only.

The oil (ADM-2):
- T0A (or a batch before wave E): everything goes back, minus the molenda; with ``tank_id`` the
  molenda is loaded into the mill's tank (``molenda_load``, owner the mill). Without a tank:
  the warning ``molenda_without_tank``, or 400 ``molenda_tank_required`` by policy.
- T0B: ``molenda_unload`` from the customer's stock in the batch's tank, ``return_bulk`` of the
  withdrawal (default oil − molenda), then ``molenda_load`` of the mill (into ``tank_id`` or the
  same tank; with the ``block`` policy a tank that keeps another owner's oil is a 409
  ``tank_multiple_owners``, already in the preview); what is left stays in deposit
  (``oil_kept_in_stock_kg``).

Warnings ``[{code, severity}]``: ADM-1's advisories (``compliance.advisories_for_oil_transfer``,
when there is a molenda), ``molenda_without_tank``, the tank's ``tank_multiple_owners`` and
``tank_mixed_origin``. One confirmation for every package, whatever the codes (the list is
open-ended): those with severity ``warning`` (a missing severity counts as one) need it, those
with ``info`` are only returned. 409 ``confirmation_required {warnings}`` (every warning to
confirm) until the request repeats with each code in ``acknowledge: [codes]`` or in
``confirmations: [{code, reason}]``; a warning with ``reason_required: true`` is confirmed only
through ``confirmations`` with a reason of 10 to 200 characters (otherwise it comes back with
``reason_invalid: true`` when one was given). The confirmed codes and their reasons go to the
audit ``delivery.recorded``.

Domain review of wave E:
- A1: ADM-1's ``FASCICOLO_NO_SALE`` (a molenda from a producer whose CUAA group has no fascicolo
  in the campaign of the milling) follows ``self_use_policy``: ``confirm`` (default) a structured
  reason (``confirmations: [{code, reason_code, reason_date?, reason?}]``, ``reason_codes`` on the
  warning) and the audit ``compliance.override`` with ``kind: molenda``; ``block`` a refusal (409
  ``fascicolo_no_sale``); ``warn`` an acknowledgement;
- B1: the molenda goes into a tank by default (``molenda_tank_required``);
- B4: ``occurred_on``, the real date of a delivery registered later (never before the end of the
  milling; past the SIAN term with ``late_reason`` and the warning ``late_registration``): the
  settlement's ``delivered_at`` and its movements' date. A refusal (a ``DeliveryError``, ``StockError`` or a
``compliance.ComplianceError`` from ADM-1's seam) is never confirmed. The open reconciliation
points that block a delivery (``reconciliation.delivery_blockers``) refuse it with 409
``reconciliation_open``.

The undo (STAFF) runs in one transaction: ``credits.on_delivery_undone`` (409
``credit_has_payments``), the reversal of every movement of the delivery ("Annullamento
consegna": 409 ``stock_negative`` when the mill already used its molenda), the delivery deleted
(its movements stay, with the partita), the charges reopened, the partita back to the state it
had before the delivery: ``completed`` (event ``queue.delivery_undone``), or ``collected`` when it
was picked up before (``OilSettlement.collected_before``), with the provisional credit of that
pickup back (``credits.on_collected``). Movements are never deleted. A partita with an oil
correction waiting for its second approval is not delivered (409 ``correction_pending``, also in
the preview).

Wave H (H0-1): a delivery exists for a third-party partita only: the preview, the record and the
undo of an own partita answer 409 ``own_partita_not_supported`` (``partita.require_third_party``).

Lock order (§1.4): capacity, weighings, ticket, batch, charges and delivery, tanks by id.
Audit ``delivery.recorded`` / ``delivery.undone`` with ids, customer number, kg, amounts and
codes (the override reason included, never the notes).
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
from .common import CENT, quantize, text
from .oil import yield_percent as oil_yield_percent
from .partita import require_third_party

ZERO = Decimal("0.00")
HUNDRED = Decimal("100")
TM = TankMovement
DELIVERABLE = (QueueTicket.STATUS_COMPLETED, QueueTicket.STATUS_COLLECTED)
PAYMENT_MODES = (OilSettlement.PAYMENT_CASH, OilSettlement.PAYMENT_OIL)
# percent mode: the molenda covers the milling lines, the minimum included (F6)
MILLING_LINE_KINDS = (pricing.KIND_MILLING_LINE, pricing.KIND_MINIMUM_LINE)
MAX_OVERRIDE_REASON = 200
MIN_CONFIRMATION_REASON = 10  # a warning with ``reason_required`` (the rule of the other confirmations)


class DeliveryError(DomainError):
    """A delivery refused: HTTP ``status``, a stable ``code`` and ``extra`` data (ids, kg,
    amounts and codes only)."""

    default_detail = "Consegna non consentita."


def parse_kg(value, field):
    """A quantity ≥ 0 from the API (string or number), None when absent; 400 ``invalid_molenda``
    / ``invalid_withdrawal``, or ``invalid_decimal`` with more than 2 decimals."""
    if value is None or value == "":
        return None
    code = "invalid_molenda" if field == "molenda_kg" else "invalid_withdrawal"
    if isinstance(value, bool):
        raise DeliveryError(400, code, f"{field}: quantità non valida.", field=field)
    try:
        number = Decimal(str(value).strip().replace(",", "."))
    except (ArithmeticError, TypeError, ValueError):
        raise DeliveryError(400, code, f"{field}: quantità non valida.", field=field) from None
    if not number.is_finite() or number < 0 or number > Decimal("99999999.99"):
        raise DeliveryError(400, code, f"{field}: quantità non valida.", field=field)
    if number != number.quantize(CENT):
        raise DeliveryError(400, "invalid_decimal", f"{field}: al massimo due decimali.", field=field)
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
        raise DeliveryError(400, "invalid_covered", "covered_line_ids: un elenco di righe.")
    return [str(item).strip() for item in covered]


def _tank(tank_id):
    if tank_id in (None, ""):
        return None
    tank = StorageTank.objects.filter(pk=tank_id).first()
    if tank is None:
        raise DeliveryError(400, "invalid_tank", "Botte non trovata.", tank_id=tank_id)
    return tank


def _advisories(customer, batch):
    """ADM-1's advisories of a molenda, on the CUAA group and the campaign of the milling (A1):
    a refusal (``self_use_policy`` ``block``) is a ``compliance.ComplianceError``."""
    campaign = compliance.batch_campaign(batch)
    return [
        {**advisory, "severity": advisory.get("severity") or "warning"}
        for advisory in (compliance.advisories_for_oil_transfer(customer, kind="molenda", campaign=campaign) or [])
    ]


def plan(ticket, batch, *, payment_mode, covered=None, molenda_kg=None, override_reason="", withdraw_kg=None,
         tank_id=None, summary=None, policy=None, occurred_at=None):
    """What a delivery would record, without writing: lines with their key and ``covered``
    flag, molenda (computed and applied), oil returned, kept in deposit, amounts, the target
    tank of the molenda and the warnings. 400 ``DeliveryError`` for the validation.
    ``occurred_at``: the real moment of a delivery registered later (B4): the T0B stock is the
    one available from then on."""
    if payment_mode not in PAYMENT_MODES:
        raise DeliveryError(400, "invalid_payment", "payment_mode: 'cash' (denaro) o 'oil' (molenda).")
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
            # B7: kg of oil per quintal (100 kg) of the olives milled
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
    """The gross amounts of a delivery plan (review C2/D2, the rule of
    ``pricing.delivery_amounts``): the plan's own amounts when every line's prices include VAT,
    else the gross of the lines, the oil part being the covered ones. None where a gross is
    unknown (prices without VAT and no rate)."""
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
    """``(codes, reasons, items)`` of a request: the codes of ``acknowledge`` and of
    ``confirmations`` (``[{code, reason?, reason_code?, reason_date?}]``), ``{code: reason}`` of
    the confirmations with a reason (trimmed), and ``{code: {reason, reason_code, reason_date}}``
    of every confirmation (the structured reasons of A8). 400 ``invalid_confirmations`` for a
    malformed list or a reason above 200 characters."""
    codes = {str(code) for code in (acknowledge or []) if isinstance(code, (str, int)) and not isinstance(code, bool)}
    reasons, items = {}, {}
    if confirmations in (None, ""):
        return codes, reasons, items
    if not isinstance(confirmations, (list, tuple)):
        raise DeliveryError(400, "invalid_confirmations", "confirmations: un elenco di {code, reason}.")
    for item in confirmations:
        code = item.get("code") if isinstance(item, dict) else None
        reason = item.get("reason", "") if isinstance(item, dict) else None
        extra = [item.get(name) for name in ("reason_code", "reason_date")] if isinstance(item, dict) else [None]
        if (not isinstance(code, str) or not code.strip() or not isinstance(reason, (str, type(None)))
                or not all(isinstance(value, (str, type(None))) for value in extra)):
            raise DeliveryError(400, "invalid_confirmations", "confirmations: un elenco di {code, reason}.")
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
    """The warnings of a delivery to confirm (severity other than ``info``), each checked
    against the request: 409 ``confirmation_required`` with all of them while one is missing,
    or lacks the reason it requires. A warning with ``reason_codes`` (ADM-1's
    ``FASCICOLO_NO_SALE`` under the ``confirm`` policy) takes a structured reason
    (``compliance.structured_reason``: ``reason_code`` and ``reason_date``, or a text of 10-200
    characters). Returns ``({code: reason text}, {code: structured reason})`` of the confirmed
    ones."""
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
    require_third_party(ticket)  # H0-1: an own partita has no delivery
    if OilSettlement.objects.filter(ticket_id=ticket.id).exists():
        raise DeliveryError(409, "already_delivered", "La consegna di questa partita è già registrata.", ticket_id=ticket.id)
    if ticket.status not in DELIVERABLE:
        raise DeliveryError(409, "delivery_not_allowed", "La consegna si registra per una partita pronta o ritirata.",
                            current_status=ticket.status)
    pending = OilCorrection.objects.filter(batch__ticket_id=ticket.id, status=OilCorrection.STATUS_PENDING).values_list(
        "id", flat=True).first()
    if pending is not None:
        # the oil may still change (ADM-1): a delivery now would split it on a value that the second
        # approval could make impossible to apply (stock_negative), and stay on the old one
        raise DeliveryError(409, "correction_pending", "L'olio della partita ha una correzione in attesa di conferma: "
                            "confermala o annullala prima della consegna.", correction_id=pending)


def delivery_moment(batch, occurred_on, late_reason, *, check_reason=True):
    """``(moment, late_reason, warnings)`` of a delivery dated ``occurred_on`` (B4): the rule of
    the deposit's operations (``stock.registration_moment``), never before the end of the
    milling; None stays now. The preview does not check the reason (``check_reason``)."""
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
    """The tank movements of a delivery (§4.3), all linked to it and to the partita, dated
    ``occurred_at`` (the real moment of a delivery registered later, B4; None: now)."""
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
    """Record the delivery (§4.3): returns ``(settlement, movements, warnings)``. The warnings
    are confirmed with ``acknowledge`` (codes) and ``confirmations`` (``[{code, reason,
    reason_code, reason_date}]``, the only way for a warning with ``reason_required``): see the
    module doc. ``occurred_on`` (B4): the real date (or moment) of a delivery registered later,
    with ``late_reason`` past the SIAN term (``late_registration``)."""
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
        user = actor if getattr(actor, "pk", None) else None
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
                # A1: the molenda of a producer without a fascicolo, confirmed with its reason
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


def undo(ticket_id, *, actor):
    """Undo the delivery (§4.3): returns ``(ticket, reversals)``. 409 ``no_delivery``;
    ``credit_has_payments`` (credits) and ``stock_negative`` leave the delivery as it is."""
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
        collected_before = settlement.collected_before
        reopen = settlement.charges_closed_by_delivery and ticket.charges_closed_at is not None
        PartitaCharge.objects.filter(ticket=ticket, settled_in_oil=True).update(settled_in_oil=False)
        settlement.delete()  # its movements stay, with the partita (settlement SET_NULL)
        if reopen:  # charges closed before the delivery stay closed: reopening them is the ADMINS'
            pricing.reopen(ticket, actor)
        if collected_before:
            # picked up before the delivery: it stays collected, with the provisional credit of a
            # pickup without delivery back (credits.on_collected), on the charges as reopened
            ticket.refresh_from_db()
            credits.on_collected(ticket, actor=actor)
            queue_service.publish_ticket_updated(ticket, actor=actor)
        else:
            ticket, _event = queue_service.transition(ticket.id, QueueTicket.STATUS_COMPLETED, actor=actor,
                                                      event_type="queue.delivery_undone", expect_status=QueueTicket.STATUS_COLLECTED)
        sian_hooks.on_delivery_undone(ticket, actor=actor)
        reconciliation.refresh(ticket=ticket)
        audit("delivery.undone",
              {"ticket_id": ticket.id, "queue_number": ticket.queue_number, "customer_number": ticket.customer.customer_number,
               "reversal_ids": [reversal.id for reversal in reversals], "status": ticket.status},
              actor=actor, target=ticket, before=snapshot)
        return ticket, reversals
