"""The mill's bulk oil bought and sold (wave H, WH-P; docs/specs/parere-ondata-h.md §1.2 points 6, 7, 9).

**Bought** (``record_oil_purchase``, ``purchases.write``), an ``OilPurchase`` with its
``purchase_load`` into a tank of the mill (owner null; register line ``movement:<id>``, C0/C1/C2 by the
seller's area):

- ``supplier``: the seller's declared category (``category_declared_unverified``, info, when the
  mill's last analysis of the tank proposes another), provenance and origin (default its area's:
  Italy the policy's macro-area, a Member State "2", a third country "4", with the country). When
  the mill's oil already in the tank has another origin: 409 ``confirmation_required`` with
  ``origin_tank_mismatch {declared_origin_code, proposed_origin_code}`` (guida v6 p. 56: an oil
  introduced takes the designation of the destination's blend), and with the confirmation the C
  line carries the proposed one. A DOP/IGP oil from a third country is refused (C2 is forbidden in
  the circuit, 409 ``dop_code_not_allowed``). A tank reserved to the customers' oil asks a
  confirmation (``tank_reserved_mismatch``);
- ``customer_tank``: a customer's oil in deposit (T0B) bought by the mill: the customer's
  ``sold_to_mill_unload`` (T6 "vedasi note", guida v6 p. 82) then the C0 of the mill, into the same tank
  or another one; above the customer's stock 409 ``stock_negative`` (P-08);
- ``customer_milling``: a part of the oil of a partita given back at once (T0A), whose T0A
  registers all of it: the C0 of the part bought (409 ``stock_negative`` above what the milling gave
  less what the mill already bought).

``unit_price`` (EUR per kg, 4 decimals) gives the amount at the cent, established that day (the
payment term of 60 days runs from it, services.purchases.payables). Voided with a reason
(``void_oil_purchase``): its movements reversed (the load first), 409 ``oil_purchase_paid``,
``oil_purchase_invoiced``.

**Sold** (``record_bulk_sale``, ``purchases.write``): a ``BulkOilSale`` with a line per tank, each a
``sale_unload`` of the mill's oil (409 ``stock_negative``) and its register line ``sale:<line id>``
(S1/S2/S3 by the buyer's area, S5 to a third party's deposit, S4 to another site of the company); a
``recipient`` other than the buyer is a triangulation (guida v6 p. 83). The line keeps the register's
category of the mill's oil in the tank and its provenance; oil "in attesa di classificazione" is not
sold (guida v6 §7.7 p. 56): 409 ``category_unclassified_sale {tank_id}``, never a confirmation (domain
fix of wave H, M-5: the policy ``bulk_sale_unclassified`` keeps ``block`` only). A priced line has its VAT
rate, explicit (400 ``vat_rate_required``; a rate of zero needs its nature). The response suggests
the invoice (``invoice_suggestion``: TD01 within ``INVOICE_ISSUE_DAYS`` of the delivery, or TD24 with
the month's DDTs by the 15th of the next month; ``bulk_sale_invoice_mode``). ``issue_sale_note``: the
DDT ``oil_sale`` of a sale (the S lines take it as their document; voided by services.delivery_notes).
``void_bulk_sale``: 409 ``sale_in_ddt`` while its DDT is issued, ``sale_invoiced`` while a live e-invoice
bills it (one reversed by a certified TD04 does not: ``einvoicing.drafts.live_invoices``), ``sale_paid``
while incoming payments are allocated to it (services.credits); the movements reversed.

Lock order (§1.4): the counterparties FOR NO KEY UPDATE (``credits.lock_customer``, by id), the
partita of a T0A purchase, the tanks by id (``stock.lock_tanks``), then the rows that cite them (the
movements, the purchase, the sale and its lines, the DDT and its counter), then the SIAN lines. Audit
``purchase.oil_*`` and ``sale.*`` with ids, kg, codes and amounts, never a name; ``purchases.updated``
with ids after the commit.
"""

from datetime import timedelta
from decimal import Decimal

from django.db import transaction
from django.db.models import Max, Sum
from django.utils import timezone

from .. import oil_categories
from ..models import (
    AdminPolicy,
    AppConfiguration,
    BulkOilSale,
    BulkOilSaleLine,
    Campaign,
    Customer,
    DeliveryNote,
    DeliveryNoteLine,
    EInvoice,
    EInvoiceLine,
    MillingBatch,
    OilAnalysis,
    OilPurchase,
    PurchaseContract,
    QueueTicket,
    StorageTank,
    TankMovement,
)
from . import countries, credits, numbering, stock, thresholds
from .audit import record as audit
from .common import local_day, quantize, text, user_or_none
from .einvoicing.drafts import live_invoices
from .partita import is_third_party, partita_group_key
from .purchases import (
    MAX_PRICE,
    ZERO,
    PurchaseError,
    acknowledged,
    live_self_invoice_lines,
    parse_bool,
    parse_choice,
    parse_decimal,
    parse_id,
    parse_kg,
    parse_moment,
    parse_text,
    price_text,
    publish,
    reason_text,
    sync_sian,
)

TM = TankMovement
OP = OilPurchase
SALE_REASONS = {
    BulkOilSale.DEST_SALE: DeliveryNote.OIL_SALE_REASON,
    BulkOilSale.DEST_THIRD_PARTY_DEPOSIT: "Olio sfuso in conto deposito presso terzi",
    BulkOilSale.DEST_OWN_SITE: "Trasferimento olio sfuso tra sedi",
}
SALE_CATEGORIES = (oil_categories.EVO, oil_categories.VIRGIN, oil_categories.LAMPANTE, oil_categories.PENDING)
EXTERNAL_INVOICE = "external_invoice"


def _err(exc):
    """A ``stock.StockError`` as a ``PurchaseError`` (the same status, code and data)."""
    return PurchaseError(exc.status, exc.code, str(exc), **exc.extra)


def _moment(data, field):
    moment = parse_moment(data.get(field), field, default=timezone.now())
    return None if abs(timezone.now() - moment) < timedelta(seconds=1) else moment


def _provenance(data):
    certification = parse_choice(data.get("certification") or "", "certification", ["", "dop", "igp"])
    name = parse_text(data.get("certification_name"), "certification_name", max_length=120)
    if certification and not name:
        raise PurchaseError(400, "invalid_value", "Indica la denominazione DOP/IGP.", field="certification_name")
    return parse_bool(data.get("is_organic"), "is_organic"), certification, name if certification else ""


def tank_mill_origins(tank_id) -> set:
    """The origins ``(code, specific)`` of the mill's oil in a tank now: those of the live loads of the
    mill since its stock there was last zero (a purchase's register origin, an own milling's intakes,
    the default macro-area for the rest)."""
    from .sian import sources

    policy = AdminPolicy.get_current()
    rows = list(TM.objects.filter(storage_tank_id=tank_id, owner__isnull=True).order_by("moved_at", "id")
                .values_list("id", "kind", "direction", "kg", "ticket_id", "reverses_id"))
    reversed_ids = {row[5] for row in rows if row[5] is not None}
    running, live = ZERO, []
    for movement_id, kind, direction, kg, ticket_id, _reverses in rows:
        running += (kg or ZERO) * direction
        if direction == TM.DIRECTION_IN and movement_id not in reversed_ids and kind not in (TM.KIND_REVERSAL,):
            live.append((movement_id, kind, ticket_id))
        if running <= 0:
            live = []
    origins = set()
    purchases = dict(OP.objects.filter(load_movement_id__in=[row[0] for row in live])
                     .values_list("load_movement_id", "origin_code"))
    specifics = dict(OP.objects.filter(load_movement_id__in=[row[0] for row in live])
                     .values_list("load_movement_id", "origin_specific"))
    for movement_id, kind, ticket_id in live:
        if kind == TM.KIND_PURCHASE_LOAD and purchases.get(movement_id):
            origins.add((purchases[movement_id], specifics.get(movement_id) or ""))
        elif kind == TM.KIND_OWN_MILLING_LOAD and ticket_id is not None:
            origin = sources.own_ticket_origin(ticket_id, policy)
            if origin[0]:
                origins.add(origin)
        elif kind != TM.KIND_CORRECTION:
            origins.add((policy.sian_default_origin_code or "1", ""))
    return origins


def last_mill_category(tank_id):
    """The category the mill's latest analysis of the tank proposes ("" without one)."""
    analysis = (OilAnalysis.objects.filter(voided_at__isnull=True, sample__tank_id=tank_id, sample__owner__isnull=True,
                                           sample__voided_at__isnull=True)
                .order_by("-report_date", "-id").first())
    if analysis is None:
        return ""
    return oil_categories.normalize(analysis.proposed_category or analysis.lab_category)


def _tank(tank_id, field="tank_id"):
    tank = StorageTank.objects.filter(pk=tank_id).first()
    if tank is None:
        raise PurchaseError(400, "invalid_tank", "Botte non trovata.", field=field, tank_id=tank_id)
    return tank


def _reserved_warning(tank):
    if tank.reserved_for == StorageTank.RESERVED_THIRD_PARTY:
        return [{"code": "tank_reserved_mismatch", "severity": "warning", "confirm": True, "tank_id": tank.id,
                 "reserved_for": tank.reserved_for}]
    return []


def _confirmations(warnings, codes, data):
    """409 ``confirmation_required {warnings}`` while a warning asking it is not acknowledged; then the
    reason (10-200 characters) of the confirmation. Returns the reason ("" without confirmations)."""
    asked = [warning for warning in warnings if warning.get("confirm")]
    missing = [warning for warning in asked if warning["code"] not in codes]
    if missing:
        raise PurchaseError(409, "confirmation_required", "Conferma gli avvisi per proseguire.", warnings=missing)
    return reason_text(data.get("reason")) if asked else ""


def _contract(data, counterparty_id, subject):
    contract_id = parse_id(data.get("contract_id"), "contract_id", required=False)
    if contract_id is None:
        return None
    contract = PurchaseContract.objects.filter(pk=contract_id).first()
    if contract is None or contract.subject != subject:
        raise PurchaseError(400, "invalid_contract", "Contratto non trovato per questa operazione.", field="contract_id")
    if contract.voided_at is not None:
        raise PurchaseError(409, "contract_voided", "Il contratto è annullato.", contract_id=contract.id)
    if contract.counterparty_id != counterparty_id:
        raise PurchaseError(409, "contract_supplier_mismatch", "Il contratto è di un'altra controparte.", contract_id=contract.id)
    return contract


def purchase_snapshot(purchase) -> dict:
    return {"oil_purchase_id": purchase.id, "source": purchase.source, "supplier_id": purchase.supplier_id,
            "contract_id": purchase.contract_id, "tank_id": purchase.tank_id, "kg": text(purchase.kg),
            "category": purchase.category, "origin_code": purchase.origin_code or None,
            "declared_origin_code": purchase.declared_origin_code or None, "is_organic": purchase.is_organic,
            "certification": purchase.certification or None, "unit_price": price_text(purchase.unit_price),
            "amount": text(purchase.amount), "load_movement_id": purchase.load_movement_id,
            "unload_movement_id": purchase.unload_movement_id, "ticket_id": purchase.ticket_id,
            "voided": purchase.voided_at is not None}


def record_oil_purchase(data, *, actor):
    """Bulk oil bought (module doc): ``(purchase, warnings)``."""
    data = data if isinstance(data, dict) else {}
    source = parse_choice(data.get("source"), "source", OP.SOURCE_CHOICES, default=OP.SOURCE_SUPPLIER)
    kg = parse_kg(data.get("kg"))
    unit_price = parse_decimal(data.get("unit_price"), "unit_price", places=4, minimum=ZERO, maximum=MAX_PRICE, required=False)
    notes = parse_text(data.get("notes"), "notes")
    moment = _moment(data, "purchased_at")
    codes = acknowledged(data)
    if source == OP.SOURCE_SUPPLIER:
        return _from_supplier(data, kg=kg, unit_price=unit_price, notes=notes, moment=moment, codes=codes, actor=actor)
    return _from_customer(data, source, kg=kg, unit_price=unit_price, notes=notes, moment=moment, codes=codes, actor=actor)


def _finish_purchase(purchase, movements, *, unit_price, warnings, actor):
    day = local_day(purchase.purchased_at)
    if unit_price is not None:
        purchase.unit_price, purchase.amount, purchase.amount_fixed_on = unit_price, quantize(purchase.kg * unit_price), day
    purchase.save()
    audit("purchase.oil_recorded", {**purchase_snapshot(purchase), "warnings": [warning["code"] for warning in warnings]},
          actor=actor, target=purchase, after=purchase_snapshot(purchase))
    from .sian import sources

    sync_sian([sources.movement_key(movement.id) for movement in movements], actor=actor, reason="Acquisto di olio sfuso")
    publish(actor, oil_purchase_id=purchase.id, tank_id=purchase.tank_id)
    return purchase, warnings


def _from_supplier(data, *, kg, unit_price, notes, moment, codes, actor):
    from .sian import sources

    supplier_id = parse_id(data.get("supplier_id"), "supplier_id")
    tank_id = parse_id(data.get("tank_id"), "tank_id")
    category = oil_categories.normalize(data.get("category") or "")
    if category not in SALE_CATEGORIES:
        raise PurchaseError(400, "invalid_category", "Categoria dichiarata dal fornitore: evo, virgin, lampante o pending.",
                            field="category", allowed=list(SALE_CATEGORIES))
    is_organic, certification, name = _provenance(data)
    declared_code = parse_text(data.get("origin_code"), "origin_code", max_length=2)
    declared_specific = parse_text(data.get("origin_specific"), "origin_specific", max_length=60)
    ddt_number = parse_text(data.get("ddt_number"), "ddt_number", max_length=40)
    from .purchases import parse_day

    ddt_date = parse_day(data.get("ddt_date"), "ddt_date", required=False)
    with transaction.atomic():
        supplier = credits.lock_customer(supplier_id)
        if supplier is None:
            raise PurchaseError(400, "invalid_customer", "Fornitore non trovato.", field="supplier_id")
        contract = _contract(data, supplier.id, PurchaseContract.SUBJECT_BULK_OIL)
        area = countries.counterparty_area(supplier)
        if certification and area == countries.AREA_EXTRA_EU:
            raise PurchaseError(409, "dop_code_not_allowed", "Il C2 non è utilizzabile per l'olio DOP/IGP (guida SIAN v6 §11.2).",
                                code_sian="C2")
        policy = AdminPolicy.get_current()
        group = (is_organic, certification, name)
        if declared_code:
            if declared_code not in {str(number) for number in range(1, 15)}:
                raise PurchaseError(400, "invalid_value", "origin_code: una macro-area SIAN da 1 a 14.", field="origin_code")
            declared = (declared_code, declared_specific)
        else:
            declared = sources.area_origin(area, supplier.country_code, group, policy)
        tank = _tank(tank_id)
        stock.lock_tanks(tank.id)
        warnings = _reserved_warning(tank)
        present = tank_mill_origins(tank.id) if stock.balance(tank, owner=None) > 0 else set()
        origin = declared
        if present and present != {tuple(declared)} and not certification:
            proposed = sources.merge_origins(present | {tuple(declared)})
            if proposed != tuple(declared):
                warnings.append({"code": "origin_tank_mismatch", "severity": "warning", "confirm": True, "tank_id": tank.id,
                                 "declared_origin_code": declared[0], "proposed_origin_code": proposed[0],
                                 "proposed_origin_specific": proposed[1] or None})
                origin = proposed
        analysed = last_mill_category(tank.id)
        if analysed and analysed != category:
            warnings.append({"code": "category_declared_unverified", "severity": "info", "tank_id": tank.id,
                             "declared_category": category, "analysis_category": analysed})
        reason = _confirmations(warnings, codes, data)
        purchase = OP(source=OP.SOURCE_SUPPLIER, supplier=supplier, contract=contract,
                      purchased_at=moment or timezone.now(), tank=tank, kg=kg, category=category,
                      declared_origin_code=declared[0], declared_origin_specific=(declared[1] or "")[:60],
                      origin_code=origin[0], origin_specific=(origin[1] or "")[:60], is_organic=is_organic,
                      certification=certification, certification_name=name, ddt_number=ddt_number, ddt_date=ddt_date,
                      warnings=warnings, acknowledged=sorted(warning["code"] for warning in warnings if warning.get("confirm")),
                      confirmation_reason=reason, notes=notes, created_by=user_or_none(actor))
        purchase.campaign = Campaign.for_date(local_day(purchase.purchased_at))
        purchase.save()
        try:
            movement, load_warnings = stock._move(
                kind=TM.KIND_PURCHASE_LOAD, tank=tank, owner=None, kg=kg, actor=actor, reason="Acquisto di olio sfuso",
                document_ref=ddt_number, occurred_at=moment, acknowledge=sorted(codes), origin_keys={group},
            )
        except stock.StockError as exc:
            raise _err(exc) from None
        purchase.load_movement = movement
        return _finish_purchase(purchase, [movement], unit_price=unit_price, warnings=warnings + load_warnings, actor=actor)


def _from_customer(data, source, *, kg, unit_price, notes, moment, codes, actor):
    customer_id = parse_id(data.get("customer_id") or data.get("supplier_id"), "customer_id")
    with transaction.atomic():
        customer = credits.lock_customer(customer_id)
        if customer is None:
            raise PurchaseError(400, "invalid_customer", "Cliente non trovato.", field="customer_id")
        contract = _contract(data, customer.id, PurchaseContract.SUBJECT_BULK_OIL)
        ticket = None
        if source == OP.SOURCE_CUSTOMER_TANK:
            from_tank = _tank(parse_id(data.get("from_tank_id"), "from_tank_id"), "from_tank_id")
            tank = _tank(parse_id(data.get("tank_id"), "tank_id", required=False) or from_tank.id)
            keys = stock.owner_origin_keys(from_tank, customer.id)
            stock.lock_tanks(from_tank.id, tank.id)
            from .sian import ledger

            category = (ledger.derived_category(from_tank.id, customer.id, on=timezone.localdate(), exclude_key="",
                                                policy=AdminPolicy.get_current()) or oil_categories.DEFAULT)
        else:
            ticket = QueueTicket.objects.select_for_update(of=("self",)).filter(pk=parse_id(data.get("ticket_id"), "ticket_id")).first()
            if ticket is None or ticket.customer_id != customer.id or not is_third_party(ticket):
                raise PurchaseError(400, "invalid_ticket", "Partita del cliente non trovata.", field="ticket_id")
            batch = MillingBatch.objects.filter(ticket=ticket).first()
            if batch is None or batch.completed_at is None or batch.sian_mode not in (MillingBatch.SIAN_MODE_T0A,
                                                                                    MillingBatch.SIAN_MODE_NONE):
                raise PurchaseError(409, "not_t0a", "Si compra così solo l'olio di una molitura restituito subito (T0A).",
                                    ticket_id=ticket.id)
            from .sian.sources import batch_oil_kg, load_category_of_ticket

            oil = batch_oil_kg(batch) or ZERO
            bought = OP.objects.filter(ticket=ticket, voided_at__isnull=True).aggregate(total=Sum("kg"))["total"] or ZERO
            if bought + kg > oil:
                raise PurchaseError(409, "stock_negative", "Il frantoio non compra più olio di quello della molitura.",
                                    ticket_id=ticket.id, available_kg=text(max(oil - bought, ZERO)))
            weighing = ticket.weighings.order_by("occurred_at", "id").first()
            keys = {partita_group_key(weighing)} if weighing is not None else set()
            tank = _tank(parse_id(data.get("tank_id"), "tank_id"))
            from_tank = None
            stock.lock_tanks(tank.id)
            category = load_category_of_ticket(ticket.id)
        group = next(iter(keys)) if len(keys) == 1 else (False, "", "")
        warnings = _reserved_warning(tank)
        reason = _confirmations(warnings, codes, data)
        purchase = OP(source=source, supplier=customer, contract=contract, purchased_at=moment or timezone.now(), tank=tank,
                      kg=kg, category=category, is_organic=group[0], certification=group[1], certification_name=group[2],
                      from_tank=from_tank, ticket=ticket, warnings=warnings,
                      acknowledged=sorted(warning["code"] for warning in warnings if warning.get("confirm")),
                      confirmation_reason=reason, notes=notes, created_by=user_or_none(actor))
        purchase.campaign = Campaign.for_date(local_day(purchase.purchased_at))
        purchase.save()
        movements = []
        try:
            if from_tank is not None:
                unload, _unload_warnings = stock._move(
                    kind=TM.KIND_SOLD_TO_MILL_UNLOAD, tank=from_tank, owner=customer.id, kg=kg, actor=actor,
                    reason="Olio del cliente acquistato dal frantoio", occurred_at=moment,
                )
                purchase.unload_movement = unload
                movements.append(unload)
            load, load_warnings = stock._move(
                kind=TM.KIND_PURCHASE_LOAD, tank=tank, owner=None, kg=kg, actor=actor, reason="Olio del cliente acquistato dal frantoio",
                occurred_at=moment, acknowledge=sorted(codes), origin_keys=keys or None,
            )
        except stock.StockError as exc:
            raise _err(exc) from None
        purchase.load_movement = load
        movements.append(load)
        return _finish_purchase(purchase, movements, unit_price=unit_price, warnings=warnings + load_warnings, actor=actor)


def void_oil_purchase(purchase_id, data, *, actor):
    """Void an oil purchase with a reason: its movements reversed (the mill's load first)."""
    data = data if isinstance(data, dict) else {}
    reason = reason_text(data.get("reason"))
    with transaction.atomic():
        supplier_id = OP.objects.filter(pk=purchase_id).values_list("supplier_id", flat=True).first()
        if supplier_id is None:
            raise PurchaseError(404, "not_found", "Acquisto non trovato.")
        credits.lock_customer(supplier_id)
        purchase = OP.objects.select_for_update(of=("self",)).get(pk=purchase_id)
        if purchase.voided_at is not None:
            raise PurchaseError(409, "oil_purchase_voided", "L'acquisto è già stornato.", oil_purchase_id=purchase.id)
        paid = purchase.allocations.filter(payment__voided_at__isnull=True).exists()
        if paid:
            raise PurchaseError(409, "oil_purchase_paid", "L'acquisto ha pagamenti: storna prima i pagamenti.",
                                oil_purchase_id=purchase.id)
        invoiced = (live_self_invoice_lines(oil_purchase=purchase).exists()
                    or purchase.document_links.filter(document__voided_at__isnull=True).exists())
        if invoiced:
            raise PurchaseError(409, "oil_purchase_invoiced", "L'acquisto è in una fattura o autofattura.",
                                oil_purchase_id=purchase.id)
        movements = [movement for movement in (purchase.load_movement, purchase.unload_movement) if movement is not None]
        stock.lock_tanks(*(movement.storage_tank_id for movement in movements))
        before = purchase_snapshot(purchase)
        try:
            stock.reverse_all(stock.live(TM.objects.filter(pk__in=[movement.id for movement in movements])), reason=reason,
                              actor=actor)
        except stock.StockError as exc:
            raise _err(exc) from None
        purchase.voided_at, purchase.voided_by, purchase.void_reason = timezone.now(), user_or_none(actor), reason
        purchase.save(update_fields=["voided_at", "voided_by", "void_reason"])
        audit("purchase.oil_voided", {"oil_purchase_id": purchase.id, "reason": reason}, actor=actor, target=purchase,
              before=before, after=purchase_snapshot(purchase))
        publish(actor, oil_purchase_id=purchase.id, tank_id=purchase.tank_id)
    return purchase


# --- bulk sales -------------------------------------------------------------------------------------


def register_category(tank_id, day) -> str:
    """The category of the mill's oil in a tank for the register (services.sian.ledger: every live
    line, drafts included), else its opening balance's, else "in attesa"."""
    from .sian import ledger

    category = ledger.derived_category(tank_id, None, on=day, exclude_key="", policy=AdminPolicy.get_current())
    if category:
        return category
    opening = (TM.objects.filter(storage_tank_id=tank_id, owner__isnull=True, kind=TM.KIND_OPENING_BALANCE)
               .exclude(opening_category="").order_by("-moved_at", "-id").values_list("opening_category", flat=True).first())
    return oil_categories.normalize(opening) or oil_categories.PENDING


def _sale_lines(raw, *, priced_sale):
    if not isinstance(raw, list) or not raw:
        raise PurchaseError(400, "lines_required", "Indica almeno una botte con i kg.", field="lines")
    lines, tanks = [], set()
    for entry in raw:
        if not isinstance(entry, dict):
            raise PurchaseError(400, "invalid_value", "Riga non valida.", field="lines")
        tank_id = parse_id(entry.get("tank_id"), "lines.tank_id")
        if tank_id in tanks:
            raise PurchaseError(400, "invalid_value", "Una botte compare due volte.", field="lines.tank_id", tank_id=tank_id)
        tanks.add(tank_id)
        unit_price = parse_decimal(entry.get("unit_price"), "lines.unit_price", places=4, minimum=ZERO, maximum=MAX_PRICE,
                                   required=False)
        rate = parse_decimal(entry.get("vat_rate"), "lines.vat_rate", places=2, minimum=ZERO, maximum=Decimal("100"), required=False)
        nature = parse_text(entry.get("vat_nature"), "lines.vat_nature", max_length=6).upper()
        if priced_sale and unit_price is not None and rate is None:
            raise PurchaseError(400, "vat_rate_required", "Indica l'aliquota IVA della riga (esplicita).", field="lines.vat_rate",
                                tank_id=tank_id)
        if rate is not None and rate == 0 and not nature:
            raise PurchaseError(400, "vat_nature_required", "Un'aliquota zero richiede la natura IVA.", field="lines.vat_nature",
                                tank_id=tank_id)
        if rate is not None and rate > 0:
            nature = ""
        analysis_id = parse_id(entry.get("analysis_id"), "lines.analysis_id", required=False)
        lines.append({"tank_id": tank_id, "kg": parse_kg(entry.get("kg"), "lines.kg"), "unit_price": unit_price, "vat_rate": rate,
                      "vat_nature": nature, "analysis_id": analysis_id})
    return lines


def _trade_warnings(party, field) -> list:
    # Reg. (UE) 2022/2104 art. 4 par. 1: the oil for the final consumer only in packages of at most 5 litres
    if party.vat_regime == Customer.VAT_REGIME_PRIVATE or not party.vat_number.strip():
        raise PurchaseError(409, "bulk_to_consumer_forbidden", "L'olio sfuso non si vende a un consumatore finale.",
                            customer_id=party.id, field=field)
    if party.sian_subject_code.strip() or party.is_oil_operator:
        return []
    return [{"code": "bulk_buyer_not_oil_operator", "severity": "warning", "confirm": True, "customer_id": party.id}]


def invoice_suggestion(sale, policy) -> dict | None:
    """The invoice a sale suggests (§1.2 point 9): ``{code: invoice_suggestion, document_type (None to
    choose), td01_due, td24_due}``; None for a transfer without a buyer."""
    if sale.destination != BulkOilSale.DEST_SALE:
        return None
    day = local_day(sale.delivered_at)
    try:
        days = int(thresholds.value(thresholds.INVOICE_ISSUE_DAYS, on=day))
    except thresholds.ThresholdMissing:
        days = 12
    try:
        deferred_day = int(thresholds.value(thresholds.DEFERRED_INVOICE_DAY, on=day))
    except thresholds.ThresholdMissing:
        deferred_day = 15
    month_after = (day.replace(day=1) + timedelta(days=32)).replace(day=1)
    mode = policy.bulk_sale_invoice_mode
    if countries.area_of(sale.buyer.country_code) != countries.AREA_IT:
        # the e-invoices to a customer abroad are not issued here yet: the accountant's program issues it,
        # and it is recorded among the fiscal documents
        return {"code": "invoice_suggestion", "severity": "info", "policy": mode, "document_type": EXTERNAL_INVOICE,
                "td01_due": None, "td24_due": None}
    document_type = {AdminPolicy.INVOICE_TD01: EInvoice.TD01, AdminPolicy.INVOICE_TD24: EInvoice.TD24}.get(mode)
    return {"code": "invoice_suggestion", "severity": "info", "policy": mode, "document_type": document_type,
            "td01_due": (day + timedelta(days=days)).isoformat(), "td24_due": month_after.replace(day=deferred_day).isoformat()}


def sale_snapshot(sale) -> dict:
    return {"sale_id": sale.id, "destination": sale.destination, "buyer_id": sale.buyer_id, "recipient_id": sale.recipient_id,
            "contract_id": sale.contract_id, "delivered_at": timezone.localtime(sale.delivered_at).isoformat(),
            "taxable_amount": text(sale.taxable_amount), "vat_amount": text(sale.vat_amount), "total_amount": text(sale.total_amount),
            "delivery_note_id": sale.delivery_note_id, "voided": sale.voided_at is not None,
            "lines": [{"line_id": line.id, "tank_id": line.tank_id, "kg": text(line.kg), "category": line.category,
                       "unit_price": price_text(line.unit_price), "amount": text(line.amount), "vat_rate": text(line.vat_rate),
                       "movement_id": line.tank_movement_id} for line in sale.lines.all()]}


def sale_keys(sale):
    from .sian import sources

    return [sources.sale_key(line_id) for line_id in sale.lines.order_by("id").values_list("id", flat=True)]


def record_bulk_sale(data, *, actor):
    """Bulk oil sold (module doc): ``(sale, warnings)``."""
    data = data if isinstance(data, dict) else {}
    destination = parse_choice(data.get("destination"), "destination", BulkOilSale.DESTINATION_CHOICES,
                               default=BulkOilSale.DEST_SALE)
    own_site = destination == BulkOilSale.DEST_OWN_SITE
    buyer_id = None if own_site else parse_id(data.get("buyer_id"), "buyer_id")
    recipient_id = parse_id(data.get("recipient_id"), "recipient_id", required=False)
    if recipient_id is not None and destination != BulkOilSale.DEST_SALE:
        raise PurchaseError(400, "invalid_value", "Un destinatario diverso solo per una vendita (triangolazione).",
                            field="recipient_id")
    if recipient_id == buyer_id:
        recipient_id = None
    lines = _sale_lines(data.get("lines"), priced_sale=destination == BulkOilSale.DEST_SALE)
    moment = _moment(data, "delivered_at")
    notes = parse_text(data.get("notes"), "notes")
    codes = acknowledged(data)
    with transaction.atomic():
        parties = {}
        for customer_id in sorted({pk for pk in (buyer_id, recipient_id) if pk}):
            parties[customer_id] = credits.lock_customer(customer_id)
            if parties[customer_id] is None:
                raise PurchaseError(400, "invalid_customer", "Controparte non trovata.",
                                    field="buyer_id" if customer_id == buyer_id else "recipient_id")
        warnings = []
        if destination == BulkOilSale.DEST_SALE:
            for customer_id, field in ((buyer_id, "buyer_id"), (recipient_id, "recipient_id")):
                if customer_id is not None:
                    warnings.extend(_trade_warnings(parties[customer_id], field))
        contract = _contract(data, buyer_id, PurchaseContract.SUBJECT_BULK_OIL_SALE) if buyer_id else None
        tanks = stock.lock_tanks(*(line["tank_id"] for line in lines))
        for line in lines:
            if line["tank_id"] not in tanks:
                raise PurchaseError(400, "invalid_tank", "Botte non trovata.", field="lines.tank_id", tank_id=line["tank_id"])
        policy = AdminPolicy.get_current()
        day = local_day(moment or timezone.now())
        for line in lines:
            line["category"] = register_category(line["tank_id"], day)
            if line["category"] == oil_categories.PENDING:
                # domain fix of wave H (M-5): the oil "in attesa di classificazione" is not put on sale (guida v6
                # §7.7 p. 56), whatever the policy (``bulk_sale_unclassified`` keeps ``block`` only)
                raise PurchaseError(409, "category_unclassified_sale",
                                    "L'olio della botte è in attesa di classificazione: non si vende (guida SIAN v6 p. 56).",
                                    tank_id=line["tank_id"])
        reason = _confirmations(warnings, codes, data)
        from .sian import sources

        sale = BulkOilSale(buyer_id=buyer_id, recipient_id=recipient_id, contract=contract, destination=destination,
                           delivered_at=moment or timezone.now(), notes=notes, warnings=warnings,
                           acknowledged=sorted(warning["code"] for warning in warnings if warning.get("confirm")),
                           confirmation_reason=reason, created_by=user_or_none(actor))
        sale.campaign = Campaign.for_date(local_day(sale.delivered_at))
        sale.save()
        taxable, vat = ZERO, ZERO
        for line in lines:
            keys = stock.owner_origin_keys(line["tank_id"], None)
            group = sources.merged(keys)
            origin = sources.merge_origins(tank_mill_origins(line["tank_id"]))
            try:
                movement, _move_warnings = stock._move(kind=TM.KIND_SALE_UNLOAD, tank=line["tank_id"], owner=None, kg=line["kg"],
                                                       actor=actor, reason="Vendita di olio sfuso", occurred_at=moment)
            except stock.StockError as exc:
                raise _err(exc) from None
            amount = quantize(line["kg"] * line["unit_price"]) if line["unit_price"] is not None else None
            if amount is not None:
                taxable += amount
                vat += quantize(amount * (line["vat_rate"] or ZERO) / 100)
            BulkOilSaleLine.objects.create(
                sale=sale, tank_id=line["tank_id"], kg=line["kg"], category=line["category"], origin_code=origin[0],
                origin_specific=(origin[1] or "")[:60], is_organic=group[0], certification=group[1], certification_name=group[2],
                analysis_id=line["analysis_id"], unit_price=line["unit_price"], amount=amount, vat_rate=line["vat_rate"],
                vat_nature=line["vat_nature"], tank_movement=movement,
            )
        if any(line["unit_price"] is not None for line in lines):
            sale.taxable_amount, sale.vat_amount, sale.total_amount = quantize(taxable), quantize(vat), quantize(taxable + vat)
            sale.save(update_fields=["taxable_amount", "vat_amount", "total_amount"])
        audit("sale.recorded", {**sale_snapshot(sale), "warnings": [warning["code"] for warning in warnings]},
              actor=actor, target=sale)
        sync_sian(sale_keys(sale), actor=actor, reason="Vendita di olio sfuso")
        publish(actor, bulk_sale_id=sale.id)
    suggestion = invoice_suggestion(sale, policy)
    return sale, warnings + ([suggestion] if suggestion else [])


def void_bulk_sale(sale_id, data, *, actor):
    """Void a sale with a reason: its movements reversed. 409 ``sale_voided``, ``sale_in_ddt``,
    ``sale_invoiced``."""
    data = data if isinstance(data, dict) else {}
    reason = reason_text(data.get("reason"))
    with transaction.atomic():
        row = BulkOilSale.objects.filter(pk=sale_id).values("buyer_id", "recipient_id").first()
        if row is None:
            raise PurchaseError(404, "not_found", "Vendita non trovata.")
        for customer_id in sorted({pk for pk in row.values() if pk}):
            credits.lock_customer(customer_id)
        sale = BulkOilSale.objects.select_for_update(of=("self",)).select_related("delivery_note").get(pk=sale_id)
        if sale.voided_at is not None:
            raise PurchaseError(409, "sale_voided", "La vendita è già stornata.", bulk_sale_id=sale.id)
        if sale.delivery_note is not None and sale.delivery_note.status == DeliveryNote.STATUS_ISSUED:
            raise PurchaseError(409, "sale_in_ddt", "La vendita è in un DDT emesso: annulla prima il DDT.", bulk_sale_id=sale.id,
                                note_id=sale.delivery_note_id)
        # an e-invoice reversed by a certifying TD04 bills it no more (einvoicing.drafts.live_invoices)
        einvoice = (EInvoiceLine.objects.filter(bulk_sale_line__sale=sale, einvoice__in=live_invoices())
                    .values_list("einvoice_id", flat=True).first())
        if einvoice is not None:
            raise PurchaseError(409, "sale_invoiced", "La vendita è in una fattura elettronica.", bulk_sale_id=sale.id,
                                einvoice_id=einvoice)
        paid = credits.bulk_sale_allocated(sale)
        if paid > 0:
            raise PurchaseError(409, "sale_paid", "La vendita ha incassi imputati: togli prima le imputazioni.",
                                bulk_sale_id=sale.id, paid=text(paid))
        lines = list(sale.lines.select_related("tank_movement"))
        stock.lock_tanks(*(line.tank_id for line in lines))
        before = sale_snapshot(sale)
        movements = stock.live(TM.objects.filter(pk__in=[line.tank_movement_id for line in lines if line.tank_movement_id]))
        try:
            stock.reverse_all(movements, reason=reason, actor=actor)
        except stock.StockError as exc:
            raise _err(exc) from None
        sale.voided_at, sale.voided_by, sale.void_reason = timezone.now(), user_or_none(actor), reason
        sale.save(update_fields=["voided_at", "voided_by", "void_reason"])
        audit("sale.voided", {"sale_id": sale.id, "reason": reason}, actor=actor, target=sale, before=before,
              after=sale_snapshot(sale))
        sync_sian(sale_keys(sale), actor=actor, reason=f"Vendita stornata: {reason}")
        publish(actor, bulk_sale_id=sale.id)
    return sale


def issue_sale_note(sale_id, data, *, actor):
    """The DDT of a bulk sale (``DeliveryNote`` of kind ``oil_sale``, the same series per year): the
    recipient (the buyer, the recipient of a triangulation, the depositary; the mill's own site for
    S4), one bulk line per tank. The rules of services.delivery_notes for the date, the transport, the
    mill's data and the number; 409 ``sale_voided``, ``sale_in_ddt``. ``(note, warnings)``."""
    from . import delivery_notes as notes_service
    from .bottling import BottlingError

    data = data if isinstance(data, dict) else {}
    try:
        day, backdate_reason, warnings = notes_service.issue_day(data.get("issued_on"), data.get("backdate_reason") or "")
        transport_by, carrier_name = notes_service._transport(data.get("transport_by"), data.get("carrier_name") or "")
        packages_count = notes_service._packages(data.get("packages_count"))
    except BottlingError as exc:
        raise PurchaseError(exc.status, exc.code, str(exc), **exc.extra) from None
    causale = parse_text(data.get("reason"), "reason", max_length=notes_service.REASON_MAX)
    note_text = parse_text(data.get("notes"), "notes", max_length=notes_service.NOTES_MAX)
    config = AppConfiguration.get_current()
    missing = notes_service.missing_mill_fields(config)
    if missing:
        raise PurchaseError(409, "mill_data_missing", "Mancano i dati del frantoio (mittente) nelle impostazioni.", fields=missing)
    with transaction.atomic():
        row = BulkOilSale.objects.filter(pk=sale_id).values("buyer_id", "recipient_id").first()
        if row is None:
            raise PurchaseError(404, "not_found", "Vendita non trovata.")
        for customer_id in sorted({pk for pk in row.values() if pk}):
            credits.lock_customer(customer_id)
        sale = BulkOilSale.objects.select_for_update(of=("self",)).select_related("delivery_note", "buyer", "recipient").get(pk=sale_id)
        if sale.voided_at is not None:
            raise PurchaseError(409, "sale_voided", "La vendita è stornata.", bulk_sale_id=sale.id)
        if sale.delivery_note is not None and sale.delivery_note.status == DeliveryNote.STATUS_ISSUED:
            raise PurchaseError(409, "sale_in_ddt", "La vendita ha già un DDT emesso.", bulk_sale_id=sale.id,
                                note_id=sale.delivery_note_id)
        lines = list(sale.lines.select_related("tank").order_by("id"))
        stock.lock_tanks(*(line.tank_id for line in lines))
        delivered = local_day(sale.delivered_at)
        if day < delivered:
            raise PurchaseError(400, "ddt_before_delivery", f"Il DDT non può precedere la consegna del {delivered:%d/%m/%Y}.",
                                field="issued_on", not_before=delivered.isoformat())
        customer = sale.recipient or sale.buyer
        addressee = notes_service.own_site_recipient(config) if customer is None else notes_service.recipient(customer)
        causale = causale or SALE_REASONS[sale.destination]
        year = day.year
        floor = DeliveryNote.objects.filter(year=year).aggregate(top=Max("number"))["top"] or 0
        number = numbering.allocate(notes_service.key(year), floor=floor)
        previous = DeliveryNote.objects.filter(year=year, number__lt=number).order_by("-number").first()
        if previous is not None and previous.issued_on > day:
            raise PurchaseError(409, "ddt_date_before_previous",
                                f"Il DDT {previous.number}/{year} è del {previous.issued_on:%d/%m/%Y}: la data non può precederlo.",
                                previous_number=previous.number, previous_issued_on=previous.issued_on.isoformat())
        note = DeliveryNote(kind=DeliveryNote.KIND_OIL_SALE, year=year, number=number, issued_on=day, customer=customer,
                            reason=causale, transport_by=transport_by, carrier_name=carrier_name, packages_count=packages_count,
                            notes=note_text, issued_by=user_or_none(actor))
        backdate = {"days": warnings[0]["days"], "reason": backdate_reason} if warnings else None
        snapshot_lines = [{"kind": DeliveryNoteLine.KIND_BULK, "movement_id": line.tank_movement_id, "tank_code": line.tank.code,
                           "kg": text(line.kg),
                           "description": f"{oil_categories.label(line.category) or 'Olio di oliva'} sfuso"
                                          + (", biologico" if line.is_organic else "")
                                          + (f", atto a divenire {line.certification.upper()} {line.certification_name}"
                                             if line.certification else "")}
                          for line in lines]
        total_kg = sum((line.kg for line in lines), ZERO)
        note.snapshot = {
            "version": 1, "kind": DeliveryNote.KIND_OIL_SALE, "number": number, "year": year, "issued_on": day.isoformat(),
            "sender": notes_service.sender(config), "recipient": addressee, "recipient_title": notes_service.RECIPIENT_TITLE,
            "carrier": {"transport_by": transport_by, "name": carrier_name}, "reason": causale, "packages_count": packages_count,
            "notes": note_text, "lines": snapshot_lines, "totals": {"units": 0, "liters": text(ZERO), "kg": text(total_kg)},
            "copies": list(notes_service.COPIES) + (["carrier"] if transport_by == DeliveryNote.TRANSPORT_CARRIER else []),
            "catering_note": False, "backdate": backdate,
        }
        note.save()
        for line in lines:
            DeliveryNoteLine.objects.create(note=note, kind=DeliveryNoteLine.KIND_BULK, tank_movement_id=line.tank_movement_id,
                                            kg=line.kg)
        sale.delivery_note = note
        sale.save(update_fields=["delivery_note"])
        from . import sian_hooks

        sian_hooks.on_delivery_note(note, actor=actor)
        audit("ddt.issued", {"note_id": note.id, "kind": note.kind, "year": year, "number": number, "issued_on": day.isoformat(),
                             "customer_number": customer.customer_number if customer is not None else None,
                             "bulk_sale_id": sale.id, "lines": [{"kind": DeliveryNoteLine.KIND_BULK, "movement_id": line.tank_movement_id,
                                                                 "kg": text(line.kg)} for line in lines],
                             "total_kg": text(total_kg), "transport_by": transport_by, "has_carrier": bool(carrier_name),
                             "backdated_days": backdate["days"] if backdate else 0, "backdate_reason": backdate_reason},
              actor=actor, target=note)
        publish(actor, bulk_sale_id=sale.id, note_id=note.id)
    if customer is not None and not addressee["address"]:
        warnings.append({"code": "recipient_address_missing", "severity": "info", "customer_id": customer.id})
    return note, warnings
