"""The own account (conto proprio): the olives that become the mill's, their contracts and valuation,
the mill's own partite and millings, the suppliers' documents and the payments to the suppliers
(wave H, WH-P; docs/specs/parere-ondata-h.md §1.2-§1.5). The bulk oil bought and sold is in
services.bulk_oil.

**Contracts** (``PurchaseContract``, ADMINS: ``purchases.prices``): counterparty, subject (``olives``,
``bulk_oil``, ``bulk_oil_sale``), dates, quantities, characteristics, the price mode and its prices
versioned by day (``PurchaseContractPrice``: base per category for ``per_quality``, premiums for
organic, DOP/IGP, a cultivar), payment and delivery terms, the signed copy (``contract`` in the
protected archive). A duration below ``AGRI_CONTRACT_MIN_MONTHS`` (D.Lgs. 198/2021 art. 3 c. 4) warns
``contract_duration_below_minimum``: with a ``derogation_reason`` (the motivated derogation) the contract
keeps its end; without one it asks a confirmation (409 ``confirmation_required {warnings}``, domain fix of
wave H B-6) and lasts by law the minimum, ``conventional_end_date`` (art. 3 c. 4: "si considera comunque
pari a dodici mesi").
Voided with a reason while nothing uses it (409 ``contract_in_use``).

**Intakes** (``OliveIntake``), born at the validation of a weighing of account ``own``
(``on_weighing_validated``, or ``record_intake`` for one validated earlier): the supplier (the
weighing's customer; none for the own harvest, ``own_harvest`` → AP), its contract (the active
olive contract covering the delivery day), the kg and ``received_at`` of the weighing, the weighing
receipt (numbered now: the document of the A1), the SIAN key (``a1_aggregation``: ``intake:<id>``
or ``intake_day:<supplier>:<aaaammgg>``, kept for ever) and its draft. The warnings found are kept
on the intake: ``contract_missing`` (policy ``purchase_contract_required``: ``warn`` informative,
``confirm`` the default, a confirmation with a reason before the valuation; ``block`` refuses the
validation, 409 ``contract_missing``), ``contract_signed_after_delivery``, ``contract_quantity_exceeded``,
``FASCICOLO_REQUIRED`` (a confirmation: who sells has no self-use exemption), and for an olive trader
``olive_trader_delivery_late {hours}`` (the delivery after ``ceil_hour(trader_acquired_at)`` +
``OLIVE_TRADER_DELIVERY_HOURS``, DM MASAF 18/9/2024) or ``trader_time_missing``, never a block. An edit of the validated weighing (services.weighings,
services.provenance) re-syncs the intake (``on_weighing_edited``: kg, ``received_at``, the daily A1's
key, the warnings, the valuation back to open, the A1 drafts), refused 409 ``weighing_has_intake``
while it is approved, paid or invoiced (``check_intake_editable``).
``confirm_intake`` records the confirmation (409 ``confirmation_required {warnings}`` while one is
missing). ``void_intake`` (and the weighing's invalidation): 409 ``intake_in_partita`` (in a partita
still queued: take it out first), ``intake_in_use`` (its partita milled: the B3 rests on it),
``intake_paid``, ``intake_invoiced``.

**Valuation** (``price_intake``, STAFF; ``approve_intake``, ADMINS): by the contract's mode on the
delivery day: ``per_kg_olives`` kg × price; ``per_yield`` kg × yield points × price; ``per_kg_oil``
the intake's oil × price; ``per_quality`` the intake's oil × the price of the category the analysis
proposes (409 ``analysis_missing_for_price``, 400 ``price_missing``); ``to_be_fixed`` the price fixed
later (a base price row) or given (400 ``price_required``); plus the premiums. The yield: the
partita's industrial one (``oil_kg / olives_kg``, 2 decimals; 409 ``yield_missing`` before the
milling, ``yield_not_individual`` when the partita holds the olives of several suppliers), a
laboratory's (``yield_percent``), or the contract's conventional one (warning
``price_yield_differs_from_register``): the yield of the price never touches the batch nor the B3.
``yield_out_of_range`` (info) against ``AppConfiguration.expected_yield_percent`` ± 5 points. The day
the amount is established (``amount_fixed_on``: the delivery, the milling, the analysis or the price
fixing) starts the payment term. An approved valuation is immutable (409 ``price_approved_immutable``):
an administrator revokes the approval (not once paid) and values again.

**Own partite** (``create_own_partita``, ``attach_to_own_partita``): validated own weighings with their
live intakes, of one supplier with ``own_milling_pooling=per_supplier`` (409
``own_partita_mixed_supplier``), never mixing organic or DOP/IGP with other olives; queued as any
partita (the queue's undo of ``queue.enqueued`` removes it). Their milling (``on_own_milling_completed``,
from the queue's completion): the mill's tank (400 ``tank_required``, ``invalid_tank``,
``invalid_destination``; ``tank_reserved_mismatch`` a warning for a tank reserved to the customers),
the ``own_milling_load`` (owner null), ``sian_mode`` ``own`` and the codes (``own_milling_codes``: B3,
or B0 + B2; a DOP/IGP provenance always B3, info ``dop_requires_b3``); its reopening reverses the load.

**Suppliers' documents** (``PurchaseDocument``): the invoices received (TD01, TD24...), linked to the
intakes and oil purchases they bill; ``missing_documents`` lists ``PURCHASE_DOCUMENT_MISSING`` from the
16th of the month after the delivery + ``document_unmatched_grace_days`` (never for an exempt producer,
whose self-invoice is the mill's AF e-invoice, nor for a private person or the own harvest).

**Supplier payments** (``SupplierPayment``): allocations to approved intakes and priced oil purchases
and, for WH-C, to the members' settlements (advances, balances, ristorni: ``member_settlement_id``,
services.cooperative_settlement, whose ``on_member_payment`` drafts the invoice on the member's behalf
in the payment's transaction and ``on_payment_voided`` deletes it; only for the holders of ``cooperative.settlement``, the
others never see nor pay them, nor void their payments) (within their residual), 409 ``cash_limit`` at or above ``CASH_LIMIT`` (D.Lgs. 231/2007 art. 49, also
for the cash already paid on the same target); ``payables`` gives each due date: the later of the
delivery and ``amount_fixed_on`` + 30 days (olives, ``perishable_olives``) or 60 (oil), the contract's
days when shorter (D.Lgs. 198/2021 art. 4), with ``supplier_payment_due_soon`` /
``supplier_payment_overdue`` and the late interest points (+``AGRI_LATE_PAYMENT_EXTRA_POINTS``, only
indicated). The void follows ``supplier_payment_void_roles`` (the view).

Lock order (docs/specs/amministrazione-sian-pacchetti.md §1.4): the weighing (when the path holds
one), the supplier FOR NO KEY UPDATE (``credits.lock_customer``), the intakes and oil purchases by id,
the partita, the batch, the tanks by id (services.stock), the SIAN lines. Every write audits with the
actor (ids, kg, codes, amounts, never a name) and publishes ``purchases.updated`` with ids only after
the commit.
"""

import calendar
import logging
from datetime import date, datetime, timedelta
from decimal import ROUND_HALF_UP, Decimal, InvalidOperation

from django.db import transaction
from django.db.models import Sum
from django.utils import timezone
from django.utils.dateparse import parse_date, parse_datetime

from .. import oil_categories
from ..errors import DomainError
from ..models import (
    VOID_KIND_CHOICES,
    AdminPolicy,
    AppConfiguration,
    Campaign,
    Cultivar,
    Customer,
    DeliveryReceipt,
    EInvoiceLine,
    MemberSettlement,
    MillingBatch,
    OilAnalysis,
    OilPurchase,
    OliveIntake,
    PurchaseContract,
    PurchaseContractPrice,
    PurchaseDocument,
    PurchaseDocumentLink,
    QueueTicket,
    StorageTank,
    SupplierPayment,
    SupplierPaymentAllocation,
    Weighing,
)
from . import credits, numbering, staff_alerts, thresholds
from .audit import record as audit
from .common import CENT, local_day, quantize, text, user_or_none
from .partita import KG, partita_group_key

logger = logging.getLogger(__name__)

GRAM = Decimal("0.001")
PRICE_STEP = Decimal("0.0001")
ZERO = Decimal("0.00")
MAX_KG = Decimal("9999999.999")
MAX_PRICE = Decimal("999999.9999")
MAX_AMOUNT = Decimal("99999999.99")
REASON_MIN, REASON_MAX = 10, 200
TEXT_MAX = 2000
MOMENT_AHEAD = timedelta(minutes=2)
YIELD_TOLERANCE_POINTS = Decimal("5.00")
EVENT = "purchases.updated"

C = PurchaseContract
OI = OliveIntake

# the warnings an intake keeps, and those the policy turns into a confirmation
CONTRACT_MISSING = "contract_missing"
FASCICOLO_REQUIRED = "FASCICOLO_REQUIRED"
PURCHASE_DOCUMENT_MISSING = "PURCHASE_DOCUMENT_MISSING"
DUE_SOON = "supplier_payment_due_soon"
OVERDUE = "supplier_payment_overdue"


class PurchaseError(DomainError):
    """A refused operation of the own account: HTTP ``status``, a stable ``code`` and ``extra`` data
    (ids, kg, codes and amounts as strings). The views answer ``{"detail", "code", **extra}``."""

    default_detail = "Operazione del conto proprio non consentita."


# --- values ----------------------------------------------------------------------------------------


def kg_text(value):
    return text(value, GRAM)


def price_text(value):
    return text(value, PRICE_STEP)


def parse_decimal(value, field, *, places, minimum=None, maximum=None, required=True, exclusive_minimum=False):
    """A decimal of at most ``places`` decimals within its bounds: 400 ``invalid_decimal`` (not a
    number, too many decimals), ``invalid_value`` (out of range, missing)."""
    if value is None or value == "":
        if required:
            raise PurchaseError(400, "invalid_value", f"Valore mancante ({field}).", field=field)
        return None
    if isinstance(value, bool) or not isinstance(value, (str, int, float, Decimal)):
        raise PurchaseError(400, "invalid_decimal", f"Numero non valido ({field}).", field=field)
    try:
        number = Decimal(str(value).strip().replace(",", "."))
    except (InvalidOperation, ValueError):
        raise PurchaseError(400, "invalid_decimal", f"Numero non valido ({field}).", field=field) from None
    if not number.is_finite():
        raise PurchaseError(400, "invalid_decimal", f"Numero non valido ({field}).", field=field)
    step = Decimal(1).scaleb(-places)
    try:
        rounded = number.quantize(step)
    except InvalidOperation:
        raise PurchaseError(400, "invalid_value", f"Valore troppo grande ({field}).", field=field) from None
    if rounded != number:
        raise PurchaseError(400, "invalid_decimal", f"Al massimo {places} decimali ({field}).", field=field)
    low = minimum is not None and (rounded <= minimum if exclusive_minimum else rounded < minimum)
    if low or (maximum is not None and rounded > maximum):
        raise PurchaseError(400, "invalid_value", f"Valore fuori dall'intervallo ammesso ({field}).", field=field)
    return rounded


def parse_kg(value, field="kg", *, required=True, places=2):
    return parse_decimal(value, field, places=places, minimum=ZERO, maximum=MAX_KG, required=required, exclusive_minimum=True)


def parse_id(value, field, *, required=True):
    if value in (None, ""):
        if required:
            raise PurchaseError(400, "invalid_value", f"Identificativo mancante ({field}).", field=field)
        return None
    if isinstance(value, str) and value.strip().isdigit():
        value = int(value.strip())
    if not isinstance(value, int) or isinstance(value, bool) or value <= 0:
        raise PurchaseError(400, "invalid_value", f"Identificativo non valido ({field}).", field=field)
    return value


def parse_ids(value, field):
    if not isinstance(value, list) or not value:
        raise PurchaseError(400, "invalid_value", f"Indica almeno un elemento ({field}).", field=field)
    ids = [parse_id(item, field) for item in value]
    if len(set(ids)) != len(ids):
        raise PurchaseError(400, "invalid_value", f"Un elemento compare due volte ({field}).", field=field)
    return ids


def parse_day(value, field, *, default=None, allow_future=False, required=True):
    if value in (None, ""):
        if default is not None or not required:
            return default
        raise PurchaseError(400, "invalid_date", f"Data mancante ({field}).", field=field)
    if isinstance(value, date) and not isinstance(value, datetime):
        day = value
    else:
        try:
            day = parse_date(str(value).strip())
        except ValueError:
            day = None
    if day is None:
        raise PurchaseError(400, "invalid_date", f"Data non valida, AAAA-MM-GG ({field}).", field=field)
    if not allow_future and day > timezone.localdate():
        raise PurchaseError(400, "invalid_date", f"La data non può essere futura ({field}).", field=field)
    return day


def parse_moment(value, field, *, default=None):
    """An ISO date-time (a naive one is local), never more than two minutes ahead."""
    if value in (None, ""):
        if default is not None:
            return default
        raise PurchaseError(400, "invalid_date", f"Data e ora mancanti ({field}).", field=field)
    try:
        moment = parse_datetime(str(value).strip()) if not isinstance(value, datetime) else value
    except ValueError:
        moment = None
    if moment is None:
        raise PurchaseError(400, "invalid_date", f"Data e ora non valide, ISO 8601 ({field}).", field=field)
    if timezone.is_naive(moment):
        moment = timezone.make_aware(moment)
    if moment > timezone.now() + MOMENT_AHEAD:
        raise PurchaseError(400, "invalid_date", f"La data non può essere futura ({field}).", field=field)
    return moment


def parse_text(value, field, *, max_length=TEXT_MAX, required=False):
    if value is None:
        value = ""
    if not isinstance(value, str):
        raise PurchaseError(400, "invalid_value", f"Serve un testo ({field}).", field=field)
    value = value.strip()
    if required and not value:
        raise PurchaseError(400, "invalid_value", f"Obbligatorio ({field}).", field=field)
    if len(value) > max_length:
        raise PurchaseError(400, "invalid_value", f"Al massimo {max_length} caratteri ({field}).", field=field)
    return value


def parse_bool(value, field, *, default=False):
    if value is None:
        return default
    if not isinstance(value, bool):
        raise PurchaseError(400, "invalid_value", f"Vero o falso ({field}).", field=field)
    return value


def parse_choice(value, field, choices, *, default=None):
    allowed = [choice[0] if isinstance(choice, (list, tuple)) else choice for choice in choices]
    if value in (None, "") and default is not None:
        return default
    if not isinstance(value, str) or value not in allowed:
        raise PurchaseError(400, "invalid_value", f"Valori ammessi ({field}): {', '.join(item or '«»' for item in allowed)}.",
                            field=field, allowed=allowed)
    return value


def reason_text(value, *, field="reason", code="reason_required", minimum=REASON_MIN):
    reason = value.strip() if isinstance(value, str) else ""
    if len(reason) < minimum or len(reason) > REASON_MAX:
        raise PurchaseError(400, code, f"Indica un motivo da {minimum} a {REASON_MAX} caratteri.", field=field,
                            min_length=minimum, max_length=REASON_MAX)
    return reason


def acknowledged(data) -> set:
    raw = data.get("acknowledge") if isinstance(data, dict) else None
    return {code for code in raw if isinstance(code, str)} if isinstance(raw, list) else set()


def threshold(code, *, on):
    """The legal threshold ``code`` in force on ``on``: 409 ``threshold_missing {threshold}`` without one."""
    try:
        return thresholds.value(code, on=on)
    except thresholds.ThresholdMissing as exc:
        raise PurchaseError(409, "threshold_missing", str(exc), threshold=code) from None


def add_months(day, months) -> date:
    years, month = divmod(day.month - 1 + months, 12)
    year = day.year + years
    return date(year, month + 1, min(day.day, calendar.monthrange(year, month + 1)[1]))


def publish(actor=None, **ids):
    staff_alerts.publish(EVENT, actor=actor, **ids)


def sync_sian(keys, *, actor, reason):
    """The drafts of ``keys`` follow their facts (services.sian.register), never raising for data."""
    keys = [key for key in dict.fromkeys(keys) if key]
    if not keys:
        return []
    from .sian import register

    return register.sync_keys(keys, actor=actor, reason=reason[:300])


def _customer(customer_id, field):
    customer = Customer.objects.filter(pk=customer_id).first()
    if customer is None:
        raise PurchaseError(400, "invalid_customer", "Controparte non trovata.", field=field)
    return customer


# --- contracts ---------------------------------------------------------------------------------------


OLIVE_MODES = (C.PRICE_PER_KG_OLIVES, C.PRICE_PER_YIELD, C.PRICE_PER_KG_OIL, C.PRICE_PER_QUALITY, C.PRICE_TO_BE_FIXED)
OIL_MODES = (C.PRICE_PER_KG_OIL, C.PRICE_PER_QUALITY, C.PRICE_TO_BE_FIXED)
PRICED_CATEGORIES = (oil_categories.EVO, oil_categories.VIRGIN, oil_categories.LAMPANTE)
CONTRACT_EDITABLE = ("end_date", "expected_kg", "max_kg", "payment_terms_days", "payment_terms", "delivery_terms",
                     "signed_on", "derogation_reason", "notes", "price_criterion", "price_fixing_date",
                     "conventional_yield_percent")


DURATION_WARNING = "contract_duration_below_minimum"


def duration_warning(start, end, derogation_reason="") -> dict | None:
    """``contract_duration_below_minimum {days, minimum_months, conventional_end_date, derogation}`` when the
    contract lasts less than ``AGRI_CONTRACT_MIN_MONTHS`` (art. 3 c. 4), else None. Without a derogation the
    law counts the minimum: ``conventional_end_date`` is the day before the start plus the months."""
    months = int(threshold(thresholds.AGRI_CONTRACT_MIN_MONTHS, on=start))
    conventional = add_months(start, months) - timedelta(days=1)
    if end >= conventional:
        return None
    derogation = bool((derogation_reason or "").strip())
    return {"code": DURATION_WARNING, "severity": "warning", "days": (end - start).days + 1, "minimum_months": months,
            "conventional_end_date": None if derogation else conventional.isoformat(), "derogation": derogation,
            **({} if derogation else {"confirm": True})}


def conventional_end(contract):
    """The end the law gives a short contract without a derogation (art. 3 c. 4), else None."""
    if contract.start_date is None or contract.end_date is None:
        return None
    warning = duration_warning(contract.start_date, contract.end_date, contract.derogation_reason)
    return date.fromisoformat(warning["conventional_end_date"]) if warning and warning["conventional_end_date"] else None


def _contract_fields(data, contract, *, creating):
    """The validated fields of a contract body (all of them at the creation, the editable ones after)."""
    values = {}
    if creating:
        values["counterparty"] = _customer(parse_id(data.get("counterparty_id"), "counterparty_id"), "counterparty_id")
        values["subject"] = parse_choice(data.get("subject"), "subject", C.SUBJECT_CHOICES)
        values["price_mode"] = parse_choice(data.get("price_mode"), "price_mode", C.PRICE_MODE_CHOICES)
        allowed = OLIVE_MODES if values["subject"] == C.SUBJECT_OLIVES else OIL_MODES
        if values["price_mode"] not in allowed:
            raise PurchaseError(400, "invalid_price_mode", "Modo del prezzo non ammesso per questo oggetto.", field="price_mode",
                                allowed=list(allowed))
        values["start_date"] = parse_day(data.get("start_date"), "start_date", allow_future=True)
        cultivar_id = parse_id(data.get("cultivar_id"), "cultivar_id", required=False)
        if cultivar_id is not None:
            values["cultivar"] = Cultivar.objects.filter(pk=cultivar_id).first()
            if values["cultivar"] is None:
                raise PurchaseError(400, "invalid_value", "Cultivar non trovata.", field="cultivar_id")
        values["is_organic"] = parse_bool(data.get("is_organic"), "is_organic")
        values["certification"] = parse_choice(data.get("certification") or "", "certification", ["", "dop", "igp"])
        values["certification_name"] = parse_text(data.get("certification_name"), "certification_name", max_length=120)
        if values["certification"] and not values["certification_name"]:
            raise PurchaseError(400, "invalid_value", "Indica la denominazione DOP/IGP.", field="certification_name")
        values["harvest_method"] = parse_choice(data.get("harvest_method") or "", "harvest_method",
                                                [""] + [code for code, _label in Weighing.HARVEST_METHOD_CHOICES])
        days = data.get("max_days_harvest_to_delivery")
        values["max_days_harvest_to_delivery"] = None if days in (None, "") else int(
            parse_decimal(days, "max_days_harvest_to_delivery", places=0, minimum=ZERO, maximum=Decimal("365")))
        values["yield_basis"] = parse_choice(data.get("yield_basis"), "yield_basis", C.YIELD_BASIS_CHOICES,
                                             default=C.YIELD_INDUSTRIAL)
    fields = set(data) if not creating else set(CONTRACT_EDITABLE) | {"end_date"}
    if "end_date" in fields:
        values["end_date"] = parse_day(data.get("end_date"), "end_date", allow_future=True)
    for name in ("expected_kg", "max_kg"):
        if name in fields:
            values[name] = parse_kg(data.get(name), name, required=False, places=3)
    if "payment_terms_days" in fields:
        days = data.get("payment_terms_days")
        values["payment_terms_days"] = None if days in (None, "") else int(
            parse_decimal(days, "payment_terms_days", places=0, minimum=ZERO, maximum=Decimal("365")))
    for name in ("payment_terms", "delivery_terms", "notes", "price_criterion"):
        if name in fields:
            values[name] = parse_text(data.get(name), name)
    if "signed_on" in fields:
        values["signed_on"] = parse_day(data.get("signed_on"), "signed_on", required=False)
    if "price_fixing_date" in fields:
        values["price_fixing_date"] = parse_day(data.get("price_fixing_date"), "price_fixing_date", required=False,
                                                allow_future=True)
    if "conventional_yield_percent" in fields:
        values["conventional_yield_percent"] = parse_decimal(data.get("conventional_yield_percent"), "conventional_yield_percent",
                                                             places=2, minimum=ZERO, maximum=Decimal("100"), required=False,
                                                             exclusive_minimum=True)
    if "derogation_reason" in fields:
        reason = data.get("derogation_reason")
        values["derogation_reason"] = "" if reason in (None, "") else reason_text(reason, field="derogation_reason",
                                                                                 code="derogation_reason_required")
    unknown = sorted(set(data) - set(CONTRACT_EDITABLE) - {"acknowledge"}) if not creating else []
    if unknown:
        raise PurchaseError(400, "invalid_value", "Campi non modificabili: " + ", ".join(unknown) + ".", fields=unknown)
    return values


def _check_contract(contract, codes=frozenset()):
    """The rules across the fields: the dates in order, the criterion of a price to be fixed, the
    duration of a short contract (``codes``: the warnings acknowledged). Returns the warnings."""
    if contract.end_date < contract.start_date:
        raise PurchaseError(400, "invalid_dates", "La fine del contratto non precede l'inizio.", field="end_date")
    if contract.price_mode == C.PRICE_TO_BE_FIXED and not contract.price_criterion:
        raise PurchaseError(400, "price_criterion_required", "Un prezzo da determinare indica il criterio (art. 3 c. 2).",
                            field="price_criterion")
    warnings = []
    warning = duration_warning(contract.start_date, contract.end_date, contract.derogation_reason)
    if warning is not None:
        if warning.get("confirm") and DURATION_WARNING not in codes:
            # B-6 (art. 3 c. 4): not a refusal, the law counts the minimum length; the office confirms it
            raise PurchaseError(409, "confirmation_required",
                                "Il contratto dura meno del minimo di legge: senza il motivo della deroga si considera di "
                                f"{warning['minimum_months']} mesi, fino al {warning['conventional_end_date']}.",
                                warnings=[warning])
        warnings.append(warning)
    return warnings


def contract_snapshot(contract) -> dict:
    """What the audit keeps of a contract: ids, codes, dates, kg and prices; never a name."""
    return {
        "contract_id": contract.id, "number": contract.number, "year": contract.year, "counterparty_id": contract.counterparty_id,
        "subject": contract.subject, "price_mode": contract.price_mode, "start_date": contract.start_date.isoformat(),
        "end_date": contract.end_date.isoformat(), "expected_kg": kg_text(contract.expected_kg), "max_kg": kg_text(contract.max_kg),
        "signed_on": contract.signed_on.isoformat() if contract.signed_on else None,
        "payment_terms_days": contract.payment_terms_days, "derogation": bool(contract.derogation_reason),
        "voided": contract.voided_at is not None,
    }


def create_contract(data, *, actor):
    """A new contract (ADMINS): ``(contract, warnings)``; ``prices`` in the body are its first prices."""
    data = data if isinstance(data, dict) else {}
    values = _contract_fields(data, None, creating=True)
    contract = PurchaseContract(**values, created_by=user_or_none(actor))
    warnings = _check_contract(contract, acknowledged(data))
    prices = data.get("prices") or []
    if not isinstance(prices, list):
        raise PurchaseError(400, "invalid_value", "I prezzi sono un elenco.", field="prices")
    with transaction.atomic():
        credits.lock_customer(contract.counterparty_id)
        contract.campaign = Campaign.for_date(contract.start_date)
        contract.year = contract.start_date.year
        floor = PurchaseContract.objects.filter(year=contract.year).order_by("-number").values_list("number", flat=True).first()
        contract.number = numbering.allocate(f"contract:{contract.year}", floor=floor or 0)
        contract.save()
        for entry in prices:
            _add_price(contract, entry if isinstance(entry, dict) else {}, actor=actor)
        audit("purchase.contract_created", {**contract_snapshot(contract), "warnings": [w["code"] for w in warnings]},
              actor=actor, target=contract, after=contract_snapshot(contract))
        publish(actor, contract_id=contract.id)
    return contract, warnings


def _locked_contract(contract_id):
    contract = PurchaseContract.objects.select_for_update(of=("self",)).filter(pk=contract_id).first()
    if contract is None:
        raise PurchaseError(404, "not_found", "Contratto non trovato.")
    return contract


def update_contract(contract_id, data, *, actor):
    """The editable fields of a contract (ADMINS): ``(contract, warnings)``; 409 ``contract_voided``."""
    data = data if isinstance(data, dict) else {}
    if not data:
        raise PurchaseError(400, "invalid_value", "Niente da modificare.")
    with transaction.atomic():
        contract = _locked_contract(contract_id)
        if contract.voided_at is not None:
            raise PurchaseError(409, "contract_voided", "Il contratto è annullato.", contract_id=contract.id)
        before = contract_snapshot(contract)
        for field, value in _contract_fields(data, contract, creating=False).items():
            setattr(contract, field, value)
        codes = acknowledged(data)
        if not {"end_date", "derogation_reason"} & set(data):
            codes.add(DURATION_WARNING)  # its length unchanged: confirmed when it was set
        warnings = _check_contract(contract, codes)
        contract.save()
        audit("purchase.contract_updated", {"contract_id": contract.id, "fields": sorted(data)}, actor=actor, target=contract,
              before=before, after=contract_snapshot(contract))
        publish(actor, contract_id=contract.id)
    return contract, warnings


def _add_price(contract, data, *, actor):
    valid_from = parse_day(data.get("valid_from") or contract.start_date.isoformat(), "valid_from", allow_future=True)
    kind = parse_choice(data.get("kind"), "kind", PurchaseContractPrice.KIND_CHOICES, default=PurchaseContractPrice.KIND_BASE)
    category = oil_categories.normalize(data.get("category") or "")
    premium = data.get("premium") or ""
    cultivar = None
    if kind == PurchaseContractPrice.KIND_BASE:
        premium = ""
        if contract.price_mode == C.PRICE_PER_QUALITY:
            if category not in PRICED_CATEGORIES:
                raise PurchaseError(400, "invalid_category", "Un prezzo a qualità indica la categoria (evo, virgin, lampante).",
                                    field="category", allowed=list(PRICED_CATEGORIES))
        elif category:
            raise PurchaseError(400, "invalid_category", "La categoria vale solo per un prezzo a qualità.", field="category")
    else:
        if category:
            raise PurchaseError(400, "invalid_category", "Una maggiorazione non ha una categoria.", field="category")
        premium = parse_choice(premium, "premium", [choice for choice in PurchaseContractPrice.PREMIUM_CHOICES if choice[0]])
        if premium == PurchaseContractPrice.PREMIUM_CULTIVAR:
            cultivar = Cultivar.objects.filter(pk=parse_id(data.get("cultivar_id"), "cultivar_id")).first()
            if cultivar is None:
                raise PurchaseError(400, "invalid_value", "Cultivar non trovata.", field="cultivar_id")
    unit_price = parse_decimal(data.get("unit_price"), "unit_price", places=4, minimum=ZERO, maximum=MAX_PRICE)
    duplicate = contract.prices.filter(valid_from=valid_from, kind=kind, category=category, premium=premium,
                                       cultivar=cultivar).exists()
    if duplicate:
        raise PurchaseError(409, "price_exists", "Esiste già questo prezzo dalla stessa data.", contract_id=contract.id,
                            valid_from=valid_from.isoformat())
    row = PurchaseContractPrice.objects.create(contract=contract, valid_from=valid_from, kind=kind, category=category,
                                               premium=premium, cultivar=cultivar, unit_price=unit_price,
                                               created_by=user_or_none(actor))
    audit("purchase.contract_price_added", {"contract_id": contract.id, "price_id": row.id, "valid_from": valid_from.isoformat(),
                                            "kind": kind, "category": category, "premium": premium,
                                            "cultivar_id": cultivar.id if cultivar else None, "unit_price": price_text(unit_price)},
          actor=actor, target=contract)
    return row


def add_price(contract_id, data, *, actor):
    """A price of a contract from a day (ADMINS): 409 ``contract_voided``, ``price_exists``."""
    with transaction.atomic():
        contract = _locked_contract(contract_id)
        if contract.voided_at is not None:
            raise PurchaseError(409, "contract_voided", "Il contratto è annullato.", contract_id=contract.id)
        row = _add_price(contract, data if isinstance(data, dict) else {}, actor=actor)
        publish(actor, contract_id=contract.id)
    return row


def void_contract(contract_id, data, *, actor):
    """Void a contract nothing uses (ADMINS, with a reason): 409 ``contract_in_use``."""
    data = data if isinstance(data, dict) else {}
    reason = reason_text(data.get("reason"))
    with transaction.atomic():
        contract = _locked_contract(contract_id)
        if contract.voided_at is not None:
            raise PurchaseError(409, "contract_voided", "Il contratto è già annullato.", contract_id=contract.id)
        intakes = contract.intakes.filter(voided_at__isnull=True).count()
        purchases = contract.oil_purchases.filter(voided_at__isnull=True).count()
        sales = contract.bulk_sales.filter(voided_at__isnull=True).count()
        if intakes or purchases or sales:
            raise PurchaseError(409, "contract_in_use", "Il contratto è usato da assunzioni, acquisti o vendite.",
                                contract_id=contract.id, intakes=intakes, oil_purchases=purchases, bulk_sales=sales)
        before = contract_snapshot(contract)
        contract.voided_at, contract.voided_by, contract.void_reason = timezone.now(), user_or_none(actor), reason
        contract.save(update_fields=["voided_at", "voided_by", "void_reason", "updated_at"])
        audit("purchase.contract_voided", {"contract_id": contract.id, "reason": reason}, actor=actor, target=contract,
              before=before, after=contract_snapshot(contract))
        publish(actor, contract_id=contract.id)
    return contract


def attach_signed_file(contract_id, upload, *, actor):
    """The signed copy of a contract (ADMINS), in the protected archive (``contract``)."""
    from . import archive

    if upload is None:
        raise PurchaseError(400, "file_required", "Allega il file del contratto firmato.", field="file")
    with transaction.atomic():
        contract = _locked_contract(contract_id)
        if contract.voided_at is not None:
            raise PurchaseError(409, "contract_voided", "Il contratto è annullato.", contract_id=contract.id)
        try:
            stored = archive.store(upload, kind="contract", filename=getattr(upload, "name", ""), actor=actor)
        except archive.ArchiveError as exc:
            raise PurchaseError(exc.status, exc.code, str(exc), **exc.extra) from None
        contract.signed_file = stored
        contract.save(update_fields=["signed_file", "updated_at"])
        audit("purchase.contract_file_attached", {"contract_id": contract.id, "file_id": stored.id}, actor=actor, target=contract)
        publish(actor, contract_id=contract.id)
    return contract


def legal_end(contract):
    """The last day of ``contract``: its end, or the conventional end of a short one without a derogation."""
    try:
        conventional = conventional_end(contract)
    except PurchaseError:  # no AGRI_CONTRACT_MIN_MONTHS: the end written
        conventional = None
    return max(contract.end_date, conventional) if conventional else contract.end_date


def active_contract(supplier_id, day, subject=C.SUBJECT_OLIVES):
    """The contract of ``supplier_id`` for ``subject`` covering ``day`` (the latest started), or None."""
    if supplier_id is None:
        return None
    started = (PurchaseContract.objects.filter(counterparty_id=supplier_id, subject=subject, voided_at__isnull=True,
                                               start_date__lte=day).order_by("-start_date", "-id"))
    return next((contract for contract in started if legal_end(contract) >= day), None)


def price_rows(contract, day):
    """The prices of ``contract`` in force on ``day``: ``{(kind, category, premium, cultivar_id): row}``,
    the latest ``valid_from`` of each."""
    rows = {}
    for row in contract.prices.filter(valid_from__lte=day).order_by("valid_from", "id"):
        rows[(row.kind, row.category, row.premium, row.cultivar_id)] = row
    return rows


# --- the weighings of the own account --------------------------------------------------------------


def ceil_hour(moment):
    """``moment`` (local) rounded up to the hour (DM MASAF 18/9/2024, allegato 1)."""
    local = timezone.localtime(moment)
    floor = local.replace(minute=0, second=0, microsecond=0)
    return floor if floor == local else floor + timedelta(hours=1)


def trader_warnings(weighing, supplier) -> list:
    """The six hours of an olive trader (DM MASAF 18/9/2024 art. 1 c. 2, a warning for the mill): the
    delivery after ``ceil_hour(trader_acquired_at)`` + ``OLIVE_TRADER_DELIVERY_HOURS``
    (``olive_trader_delivery_late {hours, limit_hours}``), or ``trader_time_missing``. Also for a
    third-party delivery of a trader. Nothing before the threshold is in force (1/7/2025)."""
    if supplier is None or not supplier.is_olive_trader:
        return []
    acquired = weighing.trader_acquired_at
    if acquired is None:
        return [{"code": "trader_time_missing", "severity": "warning", "weighing_id": weighing.id}]
    try:
        limit = thresholds.value(thresholds.OLIVE_TRADER_DELIVERY_HOURS, on=weighing.occurred_at)
    except thresholds.ThresholdMissing:
        return []
    start = ceil_hour(acquired)
    hours = Decimal((weighing.occurred_at - start).total_seconds()) / Decimal(3600)
    if hours <= limit:
        return []
    return [{"code": "olive_trader_delivery_late", "severity": "warning", "weighing_id": weighing.id,
             "hours": str(hours.quantize(Decimal("0.1"), rounding=ROUND_HALF_UP)), "limit_hours": str(limit.normalize()),
             "acquired_rounded_at": start.isoformat()}]


def set_weighing_account(weighing_id, data, *, actor):
    """``POST /purchases/weighings/{id}/account/``: a delivery not validated and in no partita becomes the
    mill's (``own``) or the customer's again (``third_party``); ``trader_acquired_at`` (or
    ``trader_acquisitions``, the first counts: allegato 1, punto 3) for an olive trader. 409
    ``weighing_validated``, ``weighing_in_partita``."""
    data = data if isinstance(data, dict) else {}
    account = parse_choice(data.get("account"), "account", [Weighing.ACCOUNT_THIRD_PARTY, Weighing.ACCOUNT_OWN])
    with transaction.atomic():
        weighing = Weighing.objects.select_for_update(of=("self",)).filter(pk=weighing_id).first()
        if weighing is None:
            raise PurchaseError(404, "not_found", "Pesata non trovata.")
        if weighing.is_validated:
            raise PurchaseError(409, "weighing_validated", "La pesata è già validata: il conto si sceglie prima.",
                                weighing_id=weighing.id)
        if weighing.queue_ticket_id is not None:
            raise PurchaseError(409, "weighing_in_partita", "La pesata è in una partita: toglila dalla coda prima.",
                                weighing_id=weighing.id, queue_ticket_id=weighing.queue_ticket_id)
        fields = ["account"]
        before = {"account": weighing.account, "trader_time": weighing.trader_acquired_at is not None}
        weighing.account = account
        acquired = _trader_time(data, weighing)
        if acquired is not False:
            weighing.trader_acquired_at = acquired
            fields.append("trader_acquired_at")
        weighing.save(update_fields=fields)
        audit("purchase.weighing_account_set", {"weighing_id": weighing.id, "account": account,
                                                "trader_time": weighing.trader_acquired_at is not None},
              actor=actor, target=weighing, before=before,
              after={"account": account, "trader_time": weighing.trader_acquired_at is not None})
        publish(actor, weighing_id=weighing.id)
    return weighing


def _trader_time(data, weighing):
    """The trader's first acquisition from the body (False: not given): one moment, or the earliest
    of ``trader_acquisitions``; never after the delivery."""
    if "trader_acquisitions" in data:
        raw = data.get("trader_acquisitions")
        if not isinstance(raw, list):
            raise PurchaseError(400, "invalid_value", "Le acquisizioni sono un elenco.", field="trader_acquisitions")
        moments = [parse_moment(value, "trader_acquisitions") for value in raw]
        acquired = min(moments) if moments else None
    elif "trader_acquired_at" in data:
        raw = data.get("trader_acquired_at")
        acquired = None if raw in (None, "") else parse_moment(raw, "trader_acquired_at")
    else:
        return False
    if acquired is not None and acquired > weighing.occurred_at:
        raise PurchaseError(400, "invalid_value", "L'acquisto del commerciante precede la consegna al frantoio.",
                            field="trader_acquired_at")
    return acquired


def weighing_checks(weighing_id):
    """The checks of the own account on a delivery, of either account (``GET
    /purchases/weighings/{id}/checks/``): the olive trader's six hours."""
    weighing = Weighing.objects.select_related("customer").filter(pk=weighing_id).first()
    if weighing is None:
        raise PurchaseError(404, "not_found", "Pesata non trovata.")
    return trader_warnings(weighing, weighing.customer)


# --- intakes -------------------------------------------------------------------------------------------


def intake_key_for(intake, policy):
    from .sian import sources

    if intake.supplier_id is None or policy.a1_aggregation != AdminPolicy.A1_DAILY_PER_SUPPLIER:
        return sources.intake_key(intake.id)
    return sources.intake_day_key(intake.supplier_id, local_day(intake.received_at))


def ensure_receipt(weighing):
    """The weighing receipt of an own delivery, numbered when the intake is recorded (the A1's
    document, P-01): the same series as the printed receipts (services.receipts), printed later
    with the same number."""
    from .receipts import campaign_of, receipt_key

    receipt = DeliveryReceipt.objects.select_for_update().filter(weighing=weighing).first()
    if receipt is not None:
        return receipt
    campaign = campaign_of(weighing)
    floor = DeliveryReceipt.objects.filter(campaign=campaign).order_by("-number").values_list("number", flat=True).first()
    return DeliveryReceipt.objects.create(weighing=weighing, campaign=campaign,
                                          number=numbering.allocate(receipt_key(campaign), floor=floor or 0), print_count=0)


def contract_warnings(kind, supplier, contract, day, kg, policy, *, exclude_intake=None) -> list:
    """The contract's warnings of a purchase (§1.4): ``contract_missing`` (the policy says whether it
    asks a confirmation; ``block`` raises 409), ``contract_signed_after_delivery``,
    ``contract_quantity_exceeded``."""
    if kind != OI.KIND_PURCHASE or supplier is None:
        return []
    if contract is None:
        mode = policy.purchase_contract_required
        if mode == AdminPolicy.CONTRACT_BLOCK:
            raise PurchaseError(409, CONTRACT_MISSING, "Nessun contratto scritto con il fornitore per questa consegna "
                                "(D.Lgs. 198/2021 art. 3): la regola del frantoio la blocca.", supplier_id=supplier.id)
        return [{"code": CONTRACT_MISSING, "severity": "warning", "confirm": mode == AdminPolicy.CONTRACT_CONFIRM,
                 "policy": mode}]
    warnings = []
    if contract.signed_on is None or contract.signed_on > day:
        warnings.append({"code": "contract_signed_after_delivery", "severity": "warning", "contract_id": contract.id,
                         "signed_on": contract.signed_on.isoformat() if contract.signed_on else None})
    if contract.max_kg:
        used = OliveIntake.objects.filter(contract=contract, voided_at__isnull=True)
        if exclude_intake is not None:
            used = used.exclude(pk=exclude_intake)
        total = (used.aggregate(total=Sum("kg"))["total"] or ZERO) + kg
        if total > contract.max_kg:
            warnings.append({"code": "contract_quantity_exceeded", "severity": "warning", "contract_id": contract.id,
                             "max_kg": kg_text(contract.max_kg), "total_kg": kg_text(total)})
    return warnings


def fascicolo_warnings(kind, supplier, day) -> list:
    """``FASCICOLO_REQUIRED`` (a confirmation, decision D4 of wave E) for a supplier without a valid
    fascicolo in the campaign of the delivery: who sells has no self-use exemption."""
    if kind == OI.KIND_OWN_HARVEST or supplier is None:
        return []
    from .compliance import group_fascicolo_ok

    campaign = Campaign.for_date(day)
    if group_fascicolo_ok(supplier, campaign=campaign):
        return []
    return [{"code": FASCICOLO_REQUIRED, "severity": "warning", "confirm": True, "campaign_id": campaign.id}]


def pending_confirmations(intake) -> list:
    """The warnings of ``intake`` that still ask a confirmation."""
    done = set(intake.acknowledged or [])
    return [warning for warning in (intake.warnings or []) if warning.get("confirm") and warning.get("code") not in done]


def intake_snapshot(intake) -> dict:
    return {
        "intake_id": intake.id, "weighing_id": intake.weighing_id, "kind": intake.kind, "supplier_id": intake.supplier_id,
        "contract_id": intake.contract_id, "kg": kg_text(intake.kg), "price_status": intake.price_status,
        "price_mode": intake.price_mode or None, "yield_percent": text(intake.yield_percent), "category": intake.category or None,
        "unit_price": price_text(intake.unit_price), "amount": text(intake.amount), "sian_key": intake.sian_key,
        "voided": intake.voided_at is not None,
    }


def on_weighing_validated(weighing, *, actor):
    """services.weighings.validate, in its transaction (the weighing locked): the intake of a weighing
    of account ``own``; nothing for the others."""
    if weighing.account != Weighing.ACCOUNT_OWN:
        return None
    from . import cooperative

    # WH-C: an active member's contribution (chosen, or by the member's default of the campaign)
    return record_intake(weighing, actor=actor, kind=cooperative.intake_kind(weighing))


def record_intake(weighing, *, actor, kind=None, supplier=None):
    """The ``OliveIntake`` of a validated own weighing (a ``Weighing`` or its id), idempotent: a live
    intake is returned as it is, a voided one comes back with the weighing's kg. ``kind``: default
    ``purchase`` with a supplier, ``own_harvest`` without (WH-C passes ``contribution``). 409
    ``weighing_not_own``, ``weighing_not_validated``, ``contract_missing`` (policy ``block``)."""
    weighing_id = getattr(weighing, "pk", weighing)
    with transaction.atomic():
        weighing = Weighing.objects.select_for_update(of=("self",)).select_related("customer").filter(pk=weighing_id).first()
        if weighing is None:
            raise PurchaseError(404, "not_found", "Pesata non trovata.")
        if weighing.account != Weighing.ACCOUNT_OWN:
            raise PurchaseError(409, "weighing_not_own", "La pesata è conto terzi.", weighing_id=weighing.id)
        if not weighing.is_validated:
            raise PurchaseError(409, "weighing_not_validated", "La pesata non è validata.", weighing_id=weighing.id)
        supplier = supplier or weighing.customer
        kind = kind or (OI.KIND_PURCHASE if supplier is not None else OI.KIND_OWN_HARVEST)
        if kind not in dict(OI.KIND_CHOICES):
            raise PurchaseError(400, "invalid_value", "Tipo di assunzione non valido.", field="kind")
        if (kind == OI.KIND_OWN_HARVEST) != (supplier is None):
            raise PurchaseError(400, "supplier_required" if supplier is None else "invalid_value",
                                "Olive proprie senza fornitore; acquisto e conferimento con il fornitore.", field="kind")
        if supplier is not None:
            credits.lock_customer(supplier.id)  # the supplier's intakes of the day and its payments, serialized
        contributor_warnings = []
        if kind == OI.KIND_CONTRIBUTION:
            from . import cooperative

            # WH-C (§2.2 point 1): the mode on, an active member on the delivery day (409 not_a_member,
            # member_not_active, cooperative_mode_off); a socio sovventore warns (investor_contribution)
            member = cooperative.check_contributor(supplier, local_day(weighing.occurred_at))
            contributor_warnings = cooperative.contribution_warnings(member)
        existing = OliveIntake.objects.select_for_update(of=("self",)).filter(weighing=weighing).first()
        if existing is not None and existing.voided_at is None:
            return existing
        policy = AdminPolicy.get_current()
        day = local_day(weighing.occurred_at)
        kg = Decimal(weighing.net_kg).quantize(GRAM)
        if kg <= 0:
            raise PurchaseError(409, "invalid_quantity", "La pesata non ha un netto positivo.", weighing_id=weighing.id)
        contract = active_contract(supplier.id if supplier else None, day) if kind == OI.KIND_PURCHASE else None
        warnings = (contract_warnings(kind, supplier, contract, day, kg, policy, exclude_intake=existing.pk if existing else None)
                    + fascicolo_warnings(kind, supplier, day) + trader_warnings(weighing, supplier) + contributor_warnings)
        ensure_receipt(weighing)
        old_key = existing.sian_key if existing is not None else ""
        intake = existing or OliveIntake(weighing=weighing)
        intake.kind, intake.supplier, intake.contract = kind, supplier, contract
        intake.kg, intake.received_at = kg, weighing.occurred_at
        intake.campaign = Campaign.for_date(day)
        intake.price_status, intake.price_mode, intake.yield_percent, intake.yield_basis = OI.PRICE_OPEN, "", None, ""
        intake.category, intake.unit_price, intake.amount, intake.oil_kg, intake.analysis = "", None, None, None, None
        intake.priced_at = intake.approved_at = intake.amount_fixed_on = None
        intake.approved_by = None
        intake.price_lines, intake.warnings, intake.acknowledged, intake.confirmation_reason = [], warnings, [], ""
        intake.voided_at, intake.voided_by, intake.void_reason = None, None, ""
        if existing is None:
            intake.created_by = user_or_none(actor)
        intake.save()
        intake.sian_key = intake_key_for(intake, policy)
        intake.save(update_fields=["sian_key"])
        audit("purchase.intake_recorded", {**intake_snapshot(intake), "warnings": [w["code"] for w in warnings],
                                           "restored": existing is not None}, actor=actor, target=intake,
              after=intake_snapshot(intake))
        sync_sian([old_key, intake.sian_key], actor=actor, reason="Olive assunte dal frantoio")
        publish(actor, intake_id=intake.id, weighing_id=weighing.id)
    return intake


def _locked_intake(intake_id, *, lock_weighing=False):
    """An intake locked after its weighing (when asked) and its supplier (§1.4: W, S, I)."""
    row = OliveIntake.objects.filter(pk=intake_id).values("weighing_id", "supplier_id").first()
    if row is None:
        raise PurchaseError(404, "not_found", "Assunzione non trovata.")
    if lock_weighing:
        Weighing.objects.select_for_update(of=("self",)).filter(pk=row["weighing_id"]).values_list("id", flat=True).first()
    credits.lock_customer(row["supplier_id"])
    return (OliveIntake.objects.select_for_update(of=("self",))
            .select_related("weighing", "supplier", "contract", "campaign").get(pk=intake_id))


def _live(intake):
    if intake.voided_at is not None:
        raise PurchaseError(409, "intake_voided", "L'assunzione è stornata.", intake_id=intake.id)
    return intake


def _purchase(intake):
    # a member's contribution is valued and paid by the cooperative's settlement, the own harvest has no
    # supplier: valued or paid here too, a contribution would be paid twice
    if intake.kind != OI.KIND_PURCHASE:
        raise PurchaseError(409, "intake_not_purchase", "Si valorizzano e si pagano solo le olive acquistate.",
                            intake_id=intake.id, kind=intake.kind)
    return intake


def live_allocations(intake) -> Decimal:
    total = intake.allocations.filter(payment__voided_at__isnull=True).aggregate(total=Sum("amount"))["total"]
    return quantize(total or ZERO)


def live_self_invoice_lines(**target):
    """The lines of a self-invoice not discarded nor credited that bill ``target`` (an intake or an oil
    purchase): ``drafts.live_invoices`` (a certifying TD04 frees what the invoice billed)."""
    from .einvoicing.drafts import live_invoices

    return EInvoiceLine.objects.filter(**target, einvoice__in=live_invoices())


def _check_voidable(intake):
    ticket = intake.weighing.queue_ticket if intake.weighing.queue_ticket_id else None
    if ticket is not None:
        if ticket.status in (QueueTicket.STATUS_REGISTERED, QueueTicket.STATUS_ACCEPTED, QueueTicket.STATUS_QUEUED):
            raise PurchaseError(409, "intake_in_partita", "La pesata è in una partita in coda: toglila dalla partita prima.",
                                intake_id=intake.id, ticket_id=ticket.id)
        raise PurchaseError(409, "intake_in_use", "Le olive sono già state molite (B3): l'assunzione non si storna.",
                            intake_id=intake.id, ticket_id=ticket.id)
    if live_allocations(intake) > 0:
        raise PurchaseError(409, "intake_paid", "L'assunzione ha pagamenti: storna prima i pagamenti.", intake_id=intake.id)
    invoiced = live_self_invoice_lines(olive_intake=intake).values_list("einvoice_id", flat=True).first()
    if invoiced is not None or intake.document_links.filter(document__voided_at__isnull=True).exists():
        raise PurchaseError(409, "intake_invoiced", "L'assunzione è in una fattura o autofattura.", intake_id=intake.id,
                            einvoice_id=invoiced)
    if intake.kind == OI.KIND_CONTRIBUTION:
        from .cooperative_settlement import check_intake_voidable

        # WH-C (code review A1): a contribution in an approved plan, or of a member with live advances, stays
        check_intake_voidable(intake)


def _void(intake, reason, *, actor):
    _check_voidable(intake)
    before = intake_snapshot(intake)
    intake.voided_at, intake.voided_by, intake.void_reason = timezone.now(), user_or_none(actor), reason[:200]
    intake.save(update_fields=["voided_at", "voided_by", "void_reason"])
    audit("purchase.intake_voided", {"intake_id": intake.id, "weighing_id": intake.weighing_id, "reason": intake.void_reason,
                                     "kg": kg_text(intake.kg), "sian_key": intake.sian_key},
          actor=actor, target=intake, before=before, after=intake_snapshot(intake))
    # the A1 sent gets its cancellation with the original kg (register._gone), a draft is cancelled
    sync_sian([intake.sian_key], actor=actor, reason=f"Assunzione stornata: {intake.void_reason}")
    publish(actor, intake_id=intake.id, weighing_id=intake.weighing_id)
    return intake


def void_intake(intake_id, data, *, actor):
    """Void an intake with a reason (``purchases.write``): its A1 cancelled (P-17)."""
    data = data if isinstance(data, dict) else {}
    reason = reason_text(data.get("reason"))
    with transaction.atomic():
        intake = _live(_locked_intake(intake_id, lock_weighing=True))
        return _void(intake, reason, actor=actor)


def on_weighing_invalidated(weighing, *, actor):
    """services.weighings.invalidate (the weighing locked, out of its partita already): its intake voided
    ("Pesata invalidata"); a paid or invoiced intake refuses the invalidation (409)."""
    intake = OliveIntake.objects.filter(weighing_id=weighing.pk, voided_at__isnull=True).values_list("pk", flat=True).first()
    if intake is None:
        return None
    with transaction.atomic():
        return _void(_locked_intake(intake), "Pesata invalidata", actor=actor)


# the fields of an own weighing its intake copies (kg, ``received_at``) or its A1 and its valuation read
# (provenance, the supplier's document): an edit of a validated own weighing follows ``on_weighing_edited``
INTAKE_WEIGHING_FIELDS = frozenset({
    "net_kg", "tare_kg", "gross_kg", "occurred_at", "cultivar", "harvest_date", "harvest_method", "is_organic",
    "certification", "certification_name", "parcels", "customer_document_number", "customer_document_date",
})


def lock_intake_of(weighing):
    """The live intake of the own weighing ``weighing`` (locked by the caller), locked after its supplier
    (§1.4: weighing, supplier, intake), or None. The intake cannot be voided meanwhile: every void holds
    the weighing first."""
    if weighing.account != Weighing.ACCOUNT_OWN:
        return None
    row = OliveIntake.objects.filter(weighing_id=weighing.pk, voided_at__isnull=True).values("id", "supplier_id").first()
    if row is None:
        return None
    credits.lock_customer(row["supplier_id"])
    return (OliveIntake.objects.select_for_update(of=("self",)).select_related("supplier", "contract", "campaign")
            .filter(pk=row["id"], voided_at__isnull=True).first())


def check_intake_editable(intake):
    """409 ``weighing_has_intake`` when the weighing's intake is approved, paid or invoiced: the
    self-invoice, the payables and the register rest on its kg and date (an administrator revokes the
    approval, voids the payment or the document first)."""
    reasons = []
    if intake.price_status == OI.PRICE_APPROVED:
        reasons.append("approved")
    if live_allocations(intake) > 0:
        reasons.append("paid")
    if live_self_invoice_lines(olive_intake=intake).exists() or intake.document_links.filter(document__voided_at__isnull=True).exists():
        reasons.append("invoiced")
    if reasons:
        raise PurchaseError(409, "weighing_has_intake",
                            "La pesata ha un'assunzione di olive approvata, pagata o fatturata: revoca prima l'approvazione, "
                            "il pagamento o il documento.", intake_id=intake.id, weighing_id=intake.weighing_id,
                            reasons=reasons)


def on_weighing_edited(intake, weighing, fields, *, actor):
    """services.weighings.edit and services.provenance.update of a validated own weighing (locked, with
    ``intake`` from ``lock_intake_of``, checked by ``check_intake_editable``), after its save: the
    intake takes the weighing's kg and ``received_at`` again (and its campaign; a daily A1 key the new
    day's), its warnings are recomputed, its valuation goes back to ``open`` and the A1 drafts of the
    old and the new key follow (a line sent gets its rectification). Nothing when ``fields`` touch
    nothing the intake reads."""
    fields = set(fields) & INTAKE_WEIGHING_FIELDS
    if intake is None or not fields:
        return None
    kg = Decimal(weighing.net_kg).quantize(GRAM)
    if kg <= 0:
        raise PurchaseError(409, "invalid_quantity", "La pesata non ha un netto positivo.", weighing_id=weighing.id)
    before = intake_snapshot(intake)
    old_key = intake.sian_key
    day = local_day(weighing.occurred_at)
    policy = AdminPolicy.get_current()
    intake.kg, intake.received_at, intake.campaign = kg, weighing.occurred_at, Campaign.for_date(day)
    if intake.kind == OI.KIND_PURCHASE and (intake.contract is None or not (
            intake.contract.start_date <= day <= legal_end(intake.contract))):
        intake.contract = active_contract(intake.supplier_id, day)
    if old_key.startswith("intake_day:") and intake.supplier_id is not None:
        from .sian import sources

        intake.sian_key = sources.intake_day_key(intake.supplier_id, day)
    warnings = (contract_warnings(intake.kind, intake.supplier, intake.contract, day, kg, policy, exclude_intake=intake.pk)
                + fascicolo_warnings(intake.kind, intake.supplier, day) + trader_warnings(weighing, intake.supplier))
    codes = {warning["code"] for warning in warnings}
    intake.warnings = warnings
    intake.acknowledged = [code for code in (intake.acknowledged or []) if code in codes]
    # the valuation of the old kg, day or provenance is gone: priced again from open
    intake.price_status, intake.price_mode, intake.yield_percent, intake.yield_basis = OI.PRICE_OPEN, "", None, ""
    intake.category, intake.unit_price, intake.amount, intake.oil_kg, intake.analysis = "", None, None, None, None
    intake.priced_at = intake.amount_fixed_on = None
    intake.price_lines = []
    intake.save()
    audit("purchase.intake_resynced", {"intake_id": intake.id, "weighing_id": weighing.id, "fields": sorted(fields),
                                       "kg": kg_text(kg), "sian_key": intake.sian_key, "warnings": sorted(codes)},
          actor=actor, target=intake, before=before, after=intake_snapshot(intake))
    sync_sian([old_key, intake.sian_key], actor=actor, reason="Pesata dell'assunzione modificata")
    publish(actor, intake_id=intake.id, weighing_id=weighing.id)
    return intake


def update_intake(intake_id, data, *, actor):
    """``PATCH /purchases/intakes/{id}/``: ``contract_id`` (the supplier's olive contract, or null) and
    ``trader_acquired_at`` / ``trader_acquisitions`` (the weighing's); the warnings recomputed, the
    valuation back to open. 409 ``price_approved_immutable``, ``contract_supplier_mismatch``,
    ``contract_voided``; 400 ``invalid_contract``."""
    data = data if isinstance(data, dict) else {}
    unknown = sorted(set(data) - {"contract_id", "trader_acquired_at", "trader_acquisitions"})
    if not data or unknown:
        raise PurchaseError(400, "invalid_value", "Campi modificabili: contract_id, trader_acquired_at.", fields=unknown)
    with transaction.atomic():
        intake = _live(_locked_intake(intake_id, lock_weighing=True))
        if intake.price_status == OI.PRICE_APPROVED:
            raise PurchaseError(409, "price_approved_immutable", "La valorizzazione è approvata: revocala prima.",
                                intake_id=intake.id)
        before = intake_snapshot(intake)
        weighing = intake.weighing
        if "contract_id" in data:
            contract = None
            contract_id = parse_id(data.get("contract_id"), "contract_id", required=False)
            if contract_id is not None:
                contract = PurchaseContract.objects.filter(pk=contract_id).first()
                if contract is None or contract.subject != C.SUBJECT_OLIVES:
                    raise PurchaseError(400, "invalid_contract", "Contratto di acquisto di olive non trovato.", field="contract_id")
                if contract.voided_at is not None:
                    raise PurchaseError(409, "contract_voided", "Il contratto è annullato.", contract_id=contract.id)
                if contract.counterparty_id != intake.supplier_id:
                    raise PurchaseError(409, "contract_supplier_mismatch", "Il contratto è di un'altra controparte.",
                                        contract_id=contract.id, intake_id=intake.id)
            intake.contract = contract
        acquired = _trader_time(data, weighing)
        if acquired is not False:
            weighing.trader_acquired_at = acquired
            weighing.save(update_fields=["trader_acquired_at"])
        policy = AdminPolicy.get_current()
        day = local_day(intake.received_at)
        warnings = (contract_warnings(intake.kind, intake.supplier, intake.contract, day, intake.kg, policy, exclude_intake=intake.pk)
                    + fascicolo_warnings(intake.kind, intake.supplier, day) + trader_warnings(weighing, intake.supplier))
        codes = {warning["code"] for warning in warnings}
        intake.warnings = warnings
        intake.acknowledged = [code for code in (intake.acknowledged or []) if code in codes]
        if intake.price_status == OI.PRICE_PRICED:
            intake.price_status, intake.priced_at = OI.PRICE_OPEN, None
        intake.save()
        audit("purchase.intake_updated", {"intake_id": intake.id, "fields": sorted(data), "warnings": sorted(codes)},
              actor=actor, target=intake, before=before, after=intake_snapshot(intake))
        publish(actor, intake_id=intake.id)
    return intake


def confirm_intake(intake_id, data, *, actor):
    """The confirmation of an intake's warnings (``{acknowledge: [codes], reason}``): 409
    ``nothing_to_confirm``, ``confirmation_required {warnings}`` for those not acknowledged."""
    data = data if isinstance(data, dict) else {}
    codes = acknowledged(data)
    with transaction.atomic():
        intake = _live(_locked_intake(intake_id))
        pending = pending_confirmations(intake)
        if not pending:
            raise PurchaseError(409, "nothing_to_confirm", "Nessun avviso da confermare.", intake_id=intake.id)
        missing = [warning for warning in pending if warning["code"] not in codes]
        if missing:
            raise PurchaseError(409, "confirmation_required", "Conferma gli avvisi dell'assunzione.", warnings=missing)
        reason = reason_text(data.get("reason"))
        intake.acknowledged = sorted(set(intake.acknowledged or []) | {warning["code"] for warning in pending})
        intake.confirmation_reason = reason
        intake.save(update_fields=["acknowledged", "confirmation_reason"])
        audit("purchase.intake_confirmed", {"intake_id": intake.id, "codes": intake.acknowledged, "reason": reason},
              actor=actor, target=intake)
        publish(actor, intake_id=intake.id)
    return intake


# --- valuation -------------------------------------------------------------------------------------------


def _partita_facts(intake):
    """``(ticket, batch, intakes of the partita)`` of the intake's milling: 409 ``yield_missing`` before
    a completed milling with oil."""
    weighing = intake.weighing
    ticket = QueueTicket.objects.filter(pk=weighing.queue_ticket_id).first() if weighing.queue_ticket_id else None
    batch = MillingBatch.objects.filter(ticket=ticket).first() if ticket is not None else None
    from .sian.sources import batch_oil_kg

    oil = batch_oil_kg(batch) if batch is not None and batch.completed_at is not None else None
    if ticket is None or oil is None or oil <= 0 or not ticket.olives_kg:
        raise PurchaseError(409, "yield_missing", "La resa non c'è: le olive non sono ancora state molite con olio.",
                            intake_id=intake.id)
    intakes = list(OliveIntake.objects.filter(weighing__queue_ticket=ticket, voided_at__isnull=True))
    return ticket, batch, oil, intakes


def industrial_yield(ticket, oil) -> Decimal:
    """The partita's industrial yield, ``oil_kg / olives_kg`` in percent with 2 decimals (§1.2 point 3)."""
    return (Decimal(oil) / Decimal(ticket.olives_kg) * 100).quantize(CENT, rounding=ROUND_HALF_UP)


def _yield_for(intake, contract, data, warnings):
    """``(yield_percent, basis, oil_kg, milled_on)`` of the price: the industrial yield of a partita of
    one supplier (409 ``yield_not_individual`` otherwise), a laboratory's, or the contract's."""
    basis = parse_choice(data.get("yield_basis"), "yield_basis", [OI.YIELD_INDUSTRIAL, OI.YIELD_LAB, OI.YIELD_CONVENTIONAL],
                         default=contract.yield_basis if contract is not None else OI.YIELD_INDUSTRIAL)
    ticket, batch, oil, intakes = _partita_facts(intake)
    suppliers = {row.supplier_id for row in intakes}
    register_yield = industrial_yield(ticket, oil)
    milled_on = local_day(batch.completed_at)
    if basis == OI.YIELD_INDUSTRIAL:
        if len(suppliers) > 1:
            raise PurchaseError(409, "yield_not_individual",
                                "La partita è cumulativa: la resa del singolo fornitore non esiste.",
                                intake_id=intake.id, ticket_id=ticket.id, supplier_count=len(suppliers))
        total = sum((row.kg for row in intakes), ZERO) or intake.kg
        return register_yield, basis, quantize(Decimal(oil) * intake.kg / total), milled_on
    if basis == OI.YIELD_LAB:
        value = parse_decimal(data.get("yield_percent"), "yield_percent", places=2, minimum=ZERO, maximum=Decimal("100"),
                              required=False, exclusive_minimum=True)
        if value is None:
            raise PurchaseError(409, "yield_missing", "Indica la resa di laboratorio.", intake_id=intake.id, field="yield_percent")
    else:
        value = contract.conventional_yield_percent if contract is not None else None
        if value is None:
            raise PurchaseError(409, "yield_missing", "Il contratto non ha una resa convenzionale.", intake_id=intake.id)
    if value != register_yield:
        warnings.append({"code": "price_yield_differs_from_register", "severity": "info", "yield_percent": text(value),
                         "register_yield_percent": text(register_yield)})
    return value, basis, quantize(intake.kg * value / 100), milled_on


def _analysis_for(intake, data):
    """The analysis of a ``per_quality`` price: the one given, else the latest of the partita's samples."""
    analysis_id = parse_id(data.get("analysis_id"), "analysis_id", required=False)
    queryset = OilAnalysis.objects.filter(voided_at__isnull=True).select_related("sample")
    if analysis_id is not None:
        analysis = queryset.filter(pk=analysis_id).first()
        if analysis is None:
            raise PurchaseError(400, "invalid_value", "Analisi non trovata.", field="analysis_id")
        return analysis
    ticket_id = intake.weighing.queue_ticket_id
    analysis = queryset.filter(sample__ticket_id=ticket_id, sample__voided_at__isnull=True).order_by(
        "-report_date", "-id").first() if ticket_id else None
    if analysis is None:
        raise PurchaseError(409, "analysis_missing_for_price", "Il prezzo a qualità richiede l'analisi dell'olio della partita.",
                            intake_id=intake.id)
    return analysis


def _premiums(rows, weighing, basis_kg):
    lines = []
    for (kind, _category, premium, cultivar_id), row in sorted(rows.items(), key=lambda item: item[1].id):
        if kind != PurchaseContractPrice.KIND_PREMIUM:
            continue
        applies = ((premium == PurchaseContractPrice.PREMIUM_ORGANIC and weighing.is_organic)
                   or (premium == PurchaseContractPrice.PREMIUM_CERTIFIED and bool(weighing.certification))
                   or (premium == PurchaseContractPrice.PREMIUM_CULTIVAR and cultivar_id == weighing.cultivar_id))
        if applies:
            lines.append({"kind": "premium", "premium": premium, "cultivar_id": cultivar_id, "basis_kg": text(basis_kg),
                          "unit_price": price_text(row.unit_price), "amount": text(quantize(basis_kg * row.unit_price)),
                          "price_id": row.id})
    return lines


def _expected_yield_warning(value):
    expected = AppConfiguration.get_current().expected_yield_percent
    if expected is None or value is None or abs(Decimal(value) - Decimal(expected)) <= YIELD_TOLERANCE_POINTS:
        return []
    return [{"code": "yield_out_of_range", "severity": "info", "yield_percent": text(value),
             "expected_yield_percent": text(expected), "tolerance_points": text(YIELD_TOLERANCE_POINTS)}]


def price_intake(intake_id, data, *, actor):
    """The valuation of an intake (module doc): ``(intake, warnings)``."""
    data = data if isinstance(data, dict) else {}
    with transaction.atomic():
        intake = _purchase(_live(_locked_intake(intake_id)))
        if intake.price_status == OI.PRICE_APPROVED:
            raise PurchaseError(409, "price_approved_immutable", "La valorizzazione è approvata: si revoca e si rifà.",
                                intake_id=intake.id)
        pending = pending_confirmations(intake)
        if pending:
            raise PurchaseError(409, "confirmation_required", "Conferma prima gli avvisi dell'assunzione.", warnings=pending)
        policy = AdminPolicy.get_current()
        contract = intake.contract
        if contract is None and intake.kind == OI.KIND_PURCHASE and policy.purchase_contract_required == AdminPolicy.CONTRACT_BLOCK:
            raise PurchaseError(409, CONTRACT_MISSING, "Senza contratto l'assunzione non si valorizza.", intake_id=intake.id)
        delivered = local_day(intake.received_at)
        warnings, lines = [], []
        mode = contract.price_mode if contract is not None else C.PRICE_PER_KG_OLIVES
        rows = price_rows(contract, delivered) if contract is not None else {}
        weighing = intake.weighing
        yield_value = basis = category = analysis = None
        oil_kg, fixed_on = None, delivered
        given = parse_decimal(data.get("unit_price"), "unit_price", places=4, minimum=ZERO, maximum=MAX_PRICE, required=False)
        base_row = rows.get((PurchaseContractPrice.KIND_BASE, "", "", None))
        if mode in (C.PRICE_PER_KG_OLIVES, C.PRICE_TO_BE_FIXED):
            price = base_row.unit_price if base_row is not None else given
            if contract is not None and mode == C.PRICE_PER_KG_OLIVES and base_row is not None and given is not None:
                price = base_row.unit_price  # the contract's price, never typed over
            if price is None:
                raise PurchaseError(400, "price_required", "Indica il prezzo al kg delle olive.", field="unit_price",
                                    intake_id=intake.id)
            if contract is None or mode == C.PRICE_TO_BE_FIXED:
                fixed_on = (contract.price_fixing_date if contract is not None and contract.price_fixing_date else
                            timezone.localdate())
            basis_kg = intake.kg
            lines.append({"kind": "base", "basis": "olives_kg", "basis_kg": kg_text(basis_kg), "unit_price": price_text(price),
                          "amount": text(quantize(basis_kg * price))})
        elif mode == C.PRICE_PER_YIELD:
            yield_value, basis, oil_kg, fixed_on = _yield_for(intake, contract, data, warnings)
            price = base_row.unit_price if base_row is not None else None
            if price is None:
                raise PurchaseError(400, "price_missing", "Il contratto non ha il prezzo per punto di resa.", contract_id=contract.id)
            basis_kg = intake.kg
            lines.append({"kind": "base", "basis": "olives_kg_x_yield", "basis_kg": kg_text(basis_kg),
                          "yield_percent": text(yield_value), "unit_price": price_text(price),
                          "amount": text(quantize(basis_kg * yield_value * price))})
        else:  # per_kg_oil, per_quality: the intake's oil
            yield_value, basis, oil_kg, fixed_on = _yield_for(intake, contract, data, warnings)
            basis_kg = oil_kg
            if mode == C.PRICE_PER_QUALITY:
                analysis = _analysis_for(intake, data)
                category = oil_categories.normalize(analysis.proposed_category or analysis.lab_category)
                if category not in PRICED_CATEGORIES:
                    raise PurchaseError(409, "analysis_missing_for_price", "L'analisi non propone una categoria dell'olio.",
                                        intake_id=intake.id, analysis_id=analysis.id)
                base_row = rows.get((PurchaseContractPrice.KIND_BASE, category, "", None))
                fixed_on = max(fixed_on, analysis.report_date)
            if base_row is None:
                raise PurchaseError(400, "price_missing", "Il contratto non ha il prezzo per questa categoria.",
                                    contract_id=contract.id, category=category or None)
            price = base_row.unit_price
            lines.append({"kind": "base", "basis": "oil_kg", "basis_kg": text(basis_kg), "category": category,
                          "unit_price": price_text(price), "amount": text(quantize(basis_kg * price))})
        lines.extend(_premiums(rows, weighing, basis_kg))
        warnings.extend(_expected_yield_warning(yield_value))
        before = intake_snapshot(intake)
        intake.price_mode = mode
        intake.yield_percent, intake.yield_basis = yield_value, basis or ""
        intake.oil_kg, intake.analysis, intake.category = oil_kg, analysis, category or ""
        intake.unit_price = price
        intake.amount = quantize(sum((Decimal(line["amount"]) for line in lines), ZERO))
        intake.amount_fixed_on, intake.price_lines = fixed_on, lines
        intake.price_status, intake.priced_at = OI.PRICE_PRICED, timezone.now()
        intake.save()
        audit("purchase.intake_priced", {**intake_snapshot(intake), "lines": lines,
                                         "amount_fixed_on": fixed_on.isoformat(), "warnings": [w["code"] for w in warnings]},
              actor=actor, target=intake, before=before, after=intake_snapshot(intake))
        publish(actor, intake_id=intake.id)
    return intake, warnings


def approve_intake(intake_id, *, actor):
    """The approval of a valuation (ADMINS): frozen from now on. 409 ``intake_not_priced``,
    ``price_approved_immutable`` (already approved)."""
    with transaction.atomic():
        intake = _purchase(_live(_locked_intake(intake_id)))
        if intake.price_status == OI.PRICE_APPROVED:
            raise PurchaseError(409, "price_approved_immutable", "La valorizzazione è già approvata.", intake_id=intake.id)
        if intake.price_status != OI.PRICE_PRICED or intake.amount is None:
            raise PurchaseError(409, "intake_not_priced", "Valorizza prima l'assunzione.", intake_id=intake.id)
        intake.price_status, intake.approved_at, intake.approved_by = OI.PRICE_APPROVED, timezone.now(), user_or_none(actor)
        intake.save(update_fields=["price_status", "approved_at", "approved_by"])
        audit("purchase.intake_approved", intake_snapshot(intake), actor=actor, target=intake)
        publish(actor, intake_id=intake.id)
    return intake


def revoke_approval(intake_id, data, *, actor):
    """An approved valuation back to ``priced`` (ADMINS, with a reason), never once paid or invoiced:
    409 ``intake_not_approved``, ``intake_paid``, ``intake_invoiced``."""
    data = data if isinstance(data, dict) else {}
    reason = reason_text(data.get("reason"))
    with transaction.atomic():
        intake = _live(_locked_intake(intake_id))
        if intake.price_status != OI.PRICE_APPROVED:
            raise PurchaseError(409, "intake_not_approved", "La valorizzazione non è approvata.", intake_id=intake.id)
        if live_allocations(intake) > 0:
            raise PurchaseError(409, "intake_paid", "L'assunzione ha pagamenti: storna prima i pagamenti.", intake_id=intake.id)
        if (live_self_invoice_lines(olive_intake=intake).exists()
                or intake.document_links.filter(document__voided_at__isnull=True).exists()):
            raise PurchaseError(409, "intake_invoiced", "L'assunzione è in una fattura o autofattura.", intake_id=intake.id)
        intake.price_status, intake.approved_at, intake.approved_by = OI.PRICE_PRICED, None, None
        intake.save(update_fields=["price_status", "approved_at", "approved_by"])
        audit("purchase.intake_approval_revoked", {"intake_id": intake.id, "reason": reason}, actor=actor, target=intake)
        publish(actor, intake_id=intake.id)
    return intake


# --- own partite ------------------------------------------------------------------------------------------


def pooling_check(intakes, policy):
    suppliers = sorted({intake.supplier_id for intake in intakes}, key=lambda value: (value is None, value or 0))
    if policy.own_milling_pooling == AdminPolicy.POOLING_PER_SUPPLIER and len(suppliers) > 1:
        raise PurchaseError(409, "own_partita_mixed_supplier",
                            "Una partita conto proprio raccoglie le olive di un solo fornitore (regola del frantoio).",
                            supplier_ids=suppliers)


def _own_weighings(ids, *, ticket=None):
    """The weighings ``ids`` locked by id, each own, validated, free (or of ``ticket``), with its live
    intake (locked by id after them)."""
    weighings = list(Weighing.objects.select_for_update(of=("self",)).filter(pk__in=ids).order_by("id"))
    if len(weighings) != len(ids):
        raise PurchaseError(400, "invalid_weighing", "Pesata non trovata.", weighing_ids=sorted(set(ids) - {w.id for w in weighings}))
    for weighing in weighings:
        if weighing.account != Weighing.ACCOUNT_OWN:
            raise PurchaseError(409, "own_partita_account_mismatch", "Una pesata conto terzi non entra in una partita conto proprio.",
                                weighing_id=weighing.id)
        if not weighing.is_validated:
            raise PurchaseError(409, "weighing_not_validated", "Solo le pesate validate entrano in partita.", weighing_id=weighing.id)
        if weighing.queue_ticket_id is not None and (ticket is None or weighing.queue_ticket_id != ticket):
            raise PurchaseError(409, "already_enqueued", "La pesata è già in una partita.", weighing_id=weighing.id,
                                queue_ticket_id=weighing.queue_ticket_id)
    intakes = {row.weighing_id: row for row in OliveIntake.objects.select_for_update(of=("self",))
               .filter(weighing_id__in=ids, voided_at__isnull=True).order_by("id")}
    missing = [weighing.id for weighing in weighings if weighing.id not in intakes]
    if missing:
        raise PurchaseError(409, "intake_missing", "La pesata non ha un'assunzione di olive attiva.", weighing_ids=missing)
    return weighings, list(intakes.values())


def _check_groups(weighings):
    if len({partita_group_key(weighing) for weighing in weighings}) > 1:
        raise PurchaseError(400, "invalid_partita", "Una partita non mescola olive biologiche e convenzionali, né DOP/IGP con altre.")


def _weighing_ids(data):
    data = data if isinstance(data, dict) else {}
    if data.get("intake_ids") not in (None, ""):
        ids = parse_ids(data.get("intake_ids"), "intake_ids")
        rows = dict(OliveIntake.objects.filter(pk__in=ids).values_list("id", "weighing_id"))
        if len(rows) != len(ids):
            raise PurchaseError(400, "invalid_intake", "Assunzione non trovata.", intake_ids=sorted(set(ids) - set(rows)))
        return sorted(rows.values())
    return parse_ids(data.get("weighing_ids"), "weighing_ids")


def create_own_partita(data, *, actor):
    """An own partita queued with the weighings (``weighing_ids``) or intakes (``intake_ids``) given:
    ``(ticket, event)``; the event ``queue.enqueued`` is undoable from the queue."""
    from .queue import _snapshot as ticket_snapshot
    from .queue import milling_due_date

    ids = _weighing_ids(data)
    with transaction.atomic():
        weighings, intakes = _own_weighings(ids)
        pooling_check(intakes, AdminPolicy.get_current())
        _check_groups(weighings)
        ticket = QueueTicket.objects.create(
            customer=None, account=QueueTicket.ACCOUNT_OWN, status=QueueTicket.STATUS_QUEUED,
            olives_kg=sum((weighing.net_kg for weighing in weighings), Decimal("0")).quantize(KG, rounding=ROUND_HALF_UP),
            milling_due_date=milling_due_date(weighings),
        )
        for weighing in weighings:
            weighing.queue_ticket = ticket
            weighing.save(update_fields=["queue_ticket"])
        event = audit("queue.enqueued", {
            "ticket_id": ticket.id, "customer_number": None, "account": ticket.account, "queue_number": ticket.queue_number,
            "weighing_ids": [weighing.id for weighing in weighings], "intake_ids": sorted(intake.id for intake in intakes),
            "supplier_ids": sorted({intake.supplier_id for intake in intakes if intake.supplier_id}), "auto_enqueue": False,
        }, actor=actor, target=ticket, after=ticket_snapshot(ticket), undoable=True)
        publish(actor, ticket_id=ticket.id)
    return ticket, event


def attach_to_own_partita(ticket_id, data, *, actor):
    """More own weighings in an own partita still queued (409 ``own_partita_account_mismatch`` for a
    third-party one, ``not_editable`` once milling started)."""
    from .partita import total_kg

    ids = _weighing_ids(data)
    with transaction.atomic():
        weighings, intakes = _own_weighings(ids, ticket=ticket_id)
        ticket = QueueTicket.objects.select_for_update(of=("self",)).filter(pk=ticket_id).first()
        if ticket is None:
            raise PurchaseError(404, "not_found", "Partita non trovata.")
        if ticket.account != QueueTicket.ACCOUNT_OWN:
            raise PurchaseError(409, "own_partita_account_mismatch", "La partita è conto terzi.", ticket_id=ticket.id)
        if ticket.status != QueueTicket.STATUS_QUEUED:
            raise PurchaseError(409, "not_editable", "Si aggiungono pesate solo a una partita in coda.", ticket_id=ticket.id,
                                current_status=ticket.status)
        current = list(Weighing.objects.filter(queue_ticket=ticket).exclude(pk__in=ids))
        current_intakes = list(OliveIntake.objects.filter(weighing__in=current, voided_at__isnull=True))
        pooling_check([*intakes, *current_intakes], AdminPolicy.get_current())
        _check_groups([*weighings, *current])
        for weighing in weighings:
            if weighing.queue_ticket_id != ticket.id:
                weighing.queue_ticket = ticket
                weighing.save(update_fields=["queue_ticket"])
        ticket.olives_kg = total_kg(ticket)
        ticket.save(update_fields=["olives_kg", "updated_at"])
        audit("purchase.partita_extended", {"ticket_id": ticket.id, "weighing_ids": ids, "olives_kg": str(ticket.olives_kg)},
              actor=actor, target=ticket)
        publish(actor, ticket_id=ticket.id)
    return ticket


# --- own millings ------------------------------------------------------------------------------------


def on_own_milling_completed(batch, *, destination=None, tank_id=None, actor):
    """services.stock.on_milling_completed for an own partita (module doc): ``(movements, warnings)``.
    Raises ``stock.StockError`` (the queue's seam errors): 400 ``invalid_destination``, ``tank_required``,
    ``invalid_tank``; the load's own refusals (``tank_retired``, ``tank_capacity_exceeded``...)."""
    from . import stock
    from .sian.sources import ticket_origin

    if destination not in (None, MillingBatch.SIAN_MODE_OWN):
        raise stock.StockError(400, "invalid_destination", "La molitura conto proprio va in una botte del frantoio ('own').")
    tank_id = tank_id or batch.storage_tank_id
    if tank_id is None:
        raise stock.StockError(400, "tank_required", "Indica la botte del frantoio per l'olio della molitura conto proprio.")
    tank = StorageTank.objects.filter(pk=tank_id).first()
    if tank is None:
        raise stock.StockError(400, "invalid_tank", "Botte non trovata.", tank_id=tank_id)
    warnings = []
    if tank.reserved_for == StorageTank.RESERVED_THIRD_PARTY:
        warnings.append({"code": "tank_reserved_mismatch", "severity": "warning", "tank_id": tank.id,
                         "reserved_for": tank.reserved_for})
    policy = AdminPolicy.get_current()
    codes = batch.own_codes
    if not codes:
        codes = MillingBatch.OWN_CODES_B3 if policy.own_milling_codes == AdminPolicy.OWN_CODES_B3 else MillingBatch.OWN_CODES_B0_B2
    if ticket_origin(batch.ticket_id)[1] and codes != MillingBatch.OWN_CODES_B3:
        codes = MillingBatch.OWN_CODES_B3  # guida v6 p. 64: B0, B1 and B2 are not active for the DOP/IGP oil
        warnings.append({"code": "dop_requires_b3", "severity": "info"})
    movements, load_warnings = stock.load_milling(batch, tank, actor=actor)
    warnings.extend(load_warnings)
    batch.sian_mode, batch.storage_tank, batch.own_codes = MillingBatch.SIAN_MODE_OWN, tank, codes
    MillingBatch.objects.filter(pk=batch.pk).update(sian_mode=MillingBatch.SIAN_MODE_OWN, storage_tank=tank, own_codes=codes)
    audit("purchase.own_milling_completed", {"batch_id": batch.id, "ticket_id": batch.ticket_id, "tank_id": tank.id,
                                             "own_codes": codes, "movement_ids": [movement.id for movement in movements],
                                             "warnings": [warning["code"] for warning in warnings]},
          actor=actor, target=batch)
    publish(actor, ticket_id=batch.ticket_id, batch_id=batch.id)
    return movements, warnings


def on_own_milling_reopened(batch, *, actor):
    """The reversal of the own milling's live load and corrections ("Molitura riaperta"); the batch
    keeps its tank and codes for the next completion."""
    from . import stock

    movements = stock.live(stock.TM.objects.filter(ticket_id=batch.ticket_id, kind__in=stock.BATCH_KINDS))
    if not movements:
        return []
    stock.lock_tanks(*(movement.storage_tank_id for movement in movements))
    return stock.reverse_all(movements, reason=stock.REASON_REOPENED, actor=actor)


# --- suppliers' documents ----------------------------------------------------------------------------


def _document_snapshot(document):
    return {"document_id": document.id, "supplier_id": document.supplier_id, "document_type": document.document_type,
            "number": document.number, "issued_on": document.issued_on.isoformat(),
            "taxable_amount": text(document.taxable_amount), "vat_amount": text(document.vat_amount),
            "total_amount": text(document.total_amount), "file_id": document.file_id, "voided": document.voided_at is not None,
            "intake_ids": sorted(link.intake_id for link in document.links.all() if link.intake_id),
            "oil_purchase_ids": sorted(link.oil_purchase_id for link in document.links.all() if link.oil_purchase_id)}


def record_purchase_document(data, *, actor, upload=None):
    """A supplier's document received (``purchases.write``): its amounts (``total = taxable + vat``, 400
    ``amounts_mismatch``), the intakes and oil purchases of the supplier it bills (400
    ``invalid_intake``, ``invalid_oil_purchase``), the file (``purchase_document``). 409
    ``document_exists`` for the same number and date of the supplier. Returns ``(document, warnings)``."""
    from . import archive

    data = data if isinstance(data, dict) else {}
    supplier_id = parse_id(data.get("supplier_id"), "supplier_id")
    document_type = parse_choice(data.get("document_type"), "document_type", PurchaseDocument.TYPE_CHOICES, default="TD01")
    number = parse_text(data.get("number"), "number", max_length=40, required=True)
    issued_on = parse_day(data.get("issued_on"), "issued_on")
    received_on = parse_day(data.get("received_on"), "received_on", required=False)
    taxable = parse_decimal(data.get("taxable_amount"), "taxable_amount", places=2, minimum=ZERO, maximum=MAX_AMOUNT)
    vat = parse_decimal(data.get("vat_amount"), "vat_amount", places=2, minimum=ZERO, maximum=MAX_AMOUNT, required=False) or ZERO
    total = parse_decimal(data.get("total_amount"), "total_amount", places=2, minimum=ZERO, maximum=MAX_AMOUNT,
                          exclusive_minimum=True)
    if quantize(taxable + vat) != total:
        raise PurchaseError(400, "amounts_mismatch", "Il totale è imponibile più IVA.", field="total_amount")
    intake_ids = parse_ids(data["intake_ids"], "intake_ids") if data.get("intake_ids") else []
    purchase_ids = parse_ids(data["oil_purchase_ids"], "oil_purchase_ids") if data.get("oil_purchase_ids") else []
    notes = parse_text(data.get("notes"), "notes")
    with transaction.atomic():
        supplier = credits.lock_customer(supplier_id)
        if supplier is None:
            raise PurchaseError(400, "invalid_customer", "Fornitore non trovato.", field="supplier_id")
        intakes = list(OliveIntake.objects.select_for_update(of=("self",)).filter(pk__in=intake_ids).order_by("id"))
        purchases = list(OilPurchase.objects.select_for_update(of=("self",)).filter(pk__in=purchase_ids).order_by("id"))
        wrong = sorted(set(intake_ids) - {row.id for row in intakes if row.supplier_id == supplier.id and row.voided_at is None})
        if wrong:
            raise PurchaseError(400, "invalid_intake", "Assunzione non del fornitore, o stornata.", intake_ids=wrong)
        wrong = sorted(set(purchase_ids) - {row.id for row in purchases if row.supplier_id == supplier.id and row.voided_at is None})
        if wrong:
            raise PurchaseError(400, "invalid_oil_purchase", "Acquisto di olio non del fornitore, o stornato.", oil_purchase_ids=wrong)
        if PurchaseDocument.objects.filter(supplier=supplier, number=number, issued_on=issued_on, voided_at__isnull=True).exists():
            raise PurchaseError(409, "document_exists", "Il documento del fornitore è già registrato.", number=number,
                                issued_on=issued_on.isoformat())
        stored = None
        if upload is not None:
            try:
                stored = archive.store(upload, kind="purchase_document", filename=getattr(upload, "name", ""), actor=actor)
            except archive.ArchiveError as exc:
                raise PurchaseError(exc.status, exc.code, str(exc), **exc.extra) from None
        document = PurchaseDocument.objects.create(
            supplier=supplier, document_type=document_type, number=number, issued_on=issued_on, received_on=received_on,
            taxable_amount=taxable, vat_amount=vat, total_amount=total, file=stored, notes=notes, created_by=user_or_none(actor),
        )
        for intake in intakes:
            PurchaseDocumentLink.objects.create(document=document, intake=intake)
        for purchase in purchases:
            PurchaseDocumentLink.objects.create(document=document, oil_purchase=purchase)
        audit("purchase.document_recorded", _document_snapshot(document), actor=actor, target=document)
        publish(actor, document_id=document.id)
    warnings = []
    if supplier.vat_regime == Customer.VAT_REGIME_AGRI_EXEMPT:
        warnings.append({"code": "supplier_exempt_self_invoice", "severity": "info", "supplier_id": supplier.id})
    return document, warnings


def void_purchase_document(document_id, data, *, actor):
    """Void a supplier's document with a reason: its links stop counting."""
    data = data if isinstance(data, dict) else {}
    reason = reason_text(data.get("reason"), minimum=3)
    with transaction.atomic():
        supplier_id = PurchaseDocument.objects.filter(pk=document_id).values_list("supplier_id", flat=True).first()
        if supplier_id is None:
            raise PurchaseError(404, "not_found", "Documento non trovato.")
        credits.lock_customer(supplier_id)
        document = PurchaseDocument.objects.select_for_update(of=("self",)).get(pk=document_id)
        if document.voided_at is not None:
            raise PurchaseError(409, "document_voided", "Il documento è già annullato.", document_id=document.id)
        document.voided_at, document.voided_by, document.void_reason = timezone.now(), user_or_none(actor), reason
        document.save(update_fields=["voided_at", "voided_by", "void_reason"])
        audit("purchase.document_voided", {"document_id": document.id, "reason": reason}, actor=actor, target=document)
        publish(actor, document_id=document.id)
    return document


def document_due_day(delivered, policy) -> date:
    """The day ``PURCHASE_DOCUMENT_MISSING`` opens: the 16th of the month after the delivery plus the
    policy's ``document_unmatched_grace_days`` (§1.2 point 8)."""
    first_next = add_months(delivered.replace(day=1), 1)
    return first_next.replace(day=16) + timedelta(days=policy.document_unmatched_grace_days)


def needs_purchase_document(supplier) -> bool:
    """A supplier who invoices the mill: not an exempt producer (the mill self-invoices), not a private
    person (an internal receipt only), not unknown."""
    return supplier is not None and supplier.vat_regime in (
        Customer.VAT_REGIME_ORDINARY, Customer.VAT_REGIME_AGRI_SPECIAL, Customer.VAT_REGIME_FLAT_RATE)


def document_missing(target, *, kind, supplier, delivered, policy, today) -> dict | None:
    """``PURCHASE_DOCUMENT_MISSING`` of an intake or an oil purchase (a warning), or None."""
    if not needs_purchase_document(supplier):
        return None
    if target.document_links.filter(document__voided_at__isnull=True).exists():
        return None
    since = document_due_day(delivered, policy)
    if today < since:
        return None
    return {"code": PURCHASE_DOCUMENT_MISSING, "severity": "warning", kind: target.id, "supplier_id": supplier.id,
            "delivered_on": delivered.isoformat(), "since": since.isoformat()}


def missing_documents(*, today=None, supplier_id=None) -> list:
    """Every ``PURCHASE_DOCUMENT_MISSING`` open on ``today`` (intakes bought and oil bought from a
    supplier), oldest first."""
    today = today or timezone.localdate()
    policy = AdminPolicy.get_current()
    items = []
    intakes = OliveIntake.objects.filter(kind=OI.KIND_PURCHASE, voided_at__isnull=True).select_related("supplier")
    purchases = OilPurchase.objects.filter(source=OilPurchase.SOURCE_SUPPLIER, voided_at__isnull=True).select_related("supplier")
    if supplier_id is not None:
        intakes, purchases = intakes.filter(supplier_id=supplier_id), purchases.filter(supplier_id=supplier_id)
    for intake in intakes:
        item = document_missing(intake, kind="intake_id", supplier=intake.supplier, delivered=local_day(intake.received_at),
                                policy=policy, today=today)
        if item:
            items.append(item)
    for purchase in purchases:
        item = document_missing(purchase, kind="oil_purchase_id", supplier=purchase.supplier,
                                delivered=local_day(purchase.purchased_at), policy=policy, today=today)
        if item:
            items.append(item)
    return sorted(items, key=lambda item: (item["since"], item.get("intake_id") or 0, item.get("oil_purchase_id") or 0))


# --- payables and supplier payments -----------------------------------------------------------------


def legal_terms_days(*, olives, on, policy) -> int:
    """30 days for the perishable products, 60 for the others (D.Lgs. 198/2021 art. 4 c. 1): the olives
    are perishable by the policy ``perishable_olives`` (to be verified), the oil is not."""
    code = (thresholds.AGRI_PAYMENT_DAYS_PERISHABLE if olives and policy.perishable_olives
            else thresholds.AGRI_PAYMENT_DAYS_NON_PERISHABLE)
    return int(threshold(code, on=on))


def payable_of(target, *, policy, today, member_rate=None, paid_on=None):
    """The payable of an approved intake or of an oil purchase with its amount: ``{kind, id,
    supplier_id, amount, paid, residual, delivered_on, amount_fixed_on, base_date, terms_days,
    due_date, state, warnings}``; None when nothing is due (not approved, voided, no amount).
    ``member_rate``/``paid_on``: the product's rate and the day of a payment being recorded, for the VAT
    on a member's behalf (WH-C)."""
    if isinstance(target, MemberSettlement):  # WH-C: an advance, a balance, a ristorno of a member
        from .cooperative_settlement import member_payable

        return member_payable(target, current=policy, today=today, given=member_rate, day=paid_on)
    olives = isinstance(target, OliveIntake)
    if target.voided_at is not None or target.amount is None:
        return None
    if olives and (target.price_status != OI.PRICE_APPROVED or target.kind != OI.KIND_PURCHASE):
        return None
    delivered = local_day(target.received_at if olives else target.purchased_at)
    base = max(delivered, target.amount_fixed_on or delivered)
    days = legal_terms_days(olives=olives, on=delivered, policy=policy)
    contract = target.contract
    if contract is not None and contract.payment_terms_days is not None:
        days = min(days, contract.payment_terms_days)
    due = base + timedelta(days=days)
    paid = quantize(target.allocations.filter(payment__voided_at__isnull=True).aggregate(total=Sum("amount"))["total"] or ZERO)
    residual = quantize(target.amount - paid)
    warnings, state = [], "settled" if residual <= 0 else "open"
    if residual > 0 and today > due:
        state = "overdue"
        points = None
        try:
            points = text(thresholds.value(thresholds.AGRI_LATE_PAYMENT_EXTRA_POINTS, on=due))
        except thresholds.ThresholdMissing:
            pass
        warnings.append({"code": OVERDUE, "severity": "warning", "due_date": due.isoformat(), "days_late": (today - due).days,
                         "late_interest_extra_points": points})
    elif residual > 0 and today >= due - timedelta(days=policy.supplier_payment_due_warning_days):
        state = "due_soon"
        warnings.append({"code": DUE_SOON, "severity": "info", "due_date": due.isoformat(), "days_left": (due - today).days})
    return {"kind": "intake" if olives else "oil_purchase", "id": target.id, "supplier_id": target.supplier_id,
            "amount": text(target.amount), "paid": text(paid), "residual": text(max(residual, ZERO)),
            "delivered_on": delivered.isoformat(), "amount_fixed_on": target.amount_fixed_on.isoformat() if target.amount_fixed_on else None,
            "base_date": base.isoformat(), "terms_days": days, "due_date": due.isoformat(), "state": state, "warnings": warnings}


def payables(*, supplier_id=None, today=None, include_settled=False, include_members=False) -> list:
    """The payables of the suppliers (``payable_of``) by due date; the members' settlements only with
    ``include_members`` (WH-C code review M2: they are ``cooperative.settlement``'s, the ADMINS')."""
    today = today or timezone.localdate()
    policy = AdminPolicy.get_current()
    intakes = OliveIntake.objects.filter(kind=OI.KIND_PURCHASE, price_status=OI.PRICE_APPROVED,
                                         voided_at__isnull=True).select_related("contract")
    purchases = OilPurchase.objects.filter(amount__isnull=False, voided_at__isnull=True).select_related("contract")
    # WH-C: what the cooperative owes its members (a negative balance is the member's debt, never payable)
    settlements = MemberSettlement.objects.filter(voided_at__isnull=True, amount__gt=0).select_related(
        "member__customer", "ristorno_allocation__ristorno")
    if not include_members:
        settlements = settlements.none()
    if supplier_id is not None:
        intakes, purchases = intakes.filter(supplier_id=supplier_id), purchases.filter(supplier_id=supplier_id)
        settlements = settlements.filter(member__customer_id=supplier_id)
    rows = [row for row in (payable_of(target, policy=policy, today=today) for target in [*intakes, *purchases, *settlements])
            if row]
    if not include_settled:
        rows = [row for row in rows if row["state"] != "settled"]
    return sorted(rows, key=lambda row: (row["due_date"], row["kind"], row["id"]))


def _allocation_entries(raw):
    if raw in (None, ""):
        return None
    if not isinstance(raw, list):
        raise PurchaseError(400, "invalid_allocation", "Le imputazioni sono un elenco.")
    entries = []
    for entry in raw:
        if not isinstance(entry, dict):
            raise PurchaseError(400, "invalid_allocation", "Imputazione non valida.")
        intake_id = parse_id(entry.get("intake_id"), "allocations.intake_id", required=False)
        purchase_id = parse_id(entry.get("oil_purchase_id"), "allocations.oil_purchase_id", required=False)
        # WH-C: a member's settlement (an advance, a balance, a ristorno)
        settlement_id = parse_id(entry.get("member_settlement_id"), "allocations.member_settlement_id", required=False)
        given = [(kind, pk) for kind, pk in (("intake", intake_id), ("oil_purchase", purchase_id),
                                             ("member_settlement", settlement_id)) if pk is not None]
        if len(given) != 1:
            raise PurchaseError(400, "invalid_allocation", "Ogni imputazione indica un'assunzione, un acquisto di olio oppure "
                                "una liquidazione di un socio.")
        entries.append((*given[0], parse_decimal(entry.get("amount"), "allocations.amount", places=2, minimum=ZERO,
                                                 maximum=MAX_AMOUNT, exclusive_minimum=True)))
    if len({(kind, pk) for kind, pk, _amount in entries}) != len(entries):
        raise PurchaseError(400, "invalid_allocation", "Un'imputazione compare due volte.")
    return entries


def _target_field(target) -> str:
    """The allocation's field of ``target``: ``intake``, ``oil_purchase`` or ``member_settlement`` (WH-C)."""
    if isinstance(target, OliveIntake):
        return "intake"
    if isinstance(target, MemberSettlement):
        return "member_settlement"
    return "oil_purchase"


def _cash_on(target, *, exclude_payment=None) -> Decimal:
    queryset = target.allocations.filter(payment__method=SupplierPayment.METHOD_CASH, payment__voided_at__isnull=True)
    if exclude_payment is not None:
        queryset = queryset.exclude(payment_id=exclude_payment)
    return quantize(queryset.aggregate(total=Sum("amount"))["total"] or ZERO)


def _plan(supplier, amount, entries, *, auto, policy, today, members=False, member_rate=None, paid_on=None):
    """``[(target, amount)]``: the allocations asked (each within its target's residual, their sum
    within the payment), or the automatic ones on the supplier's payables by due date. The targets
    are locked by id (the intakes, then the oil purchases, then the members' settlements). WH-C (code
    review M2): a member's settlement only with ``members`` (403 otherwise), checked as an asked one on the
    automatic path too (``check_payable``: the cooperative's mode)."""
    from .cooperative_settlement import check_payable

    intake_ids = [pk for kind, pk, _amount in entries or [] if kind == "intake"]
    purchase_ids = [pk for kind, pk, _amount in entries or [] if kind == "oil_purchase"]
    settlement_ids = [pk for kind, pk, _amount in entries or [] if kind == "member_settlement"]
    if settlement_ids and not members:
        raise PurchaseError(403, "permission_denied", "Le liquidazioni dei soci si pagano con la liquidazione della "
                            "cooperativa.", capability="cooperative.settlement", member_settlement_id=settlement_ids[0])
    if entries is None and auto:
        intake_ids = list(OliveIntake.objects.filter(supplier=supplier, kind=OI.KIND_PURCHASE, price_status=OI.PRICE_APPROVED,
                                                     voided_at__isnull=True).values_list("id", flat=True))
        purchase_ids = list(OilPurchase.objects.filter(supplier=supplier, amount__isnull=False, voided_at__isnull=True)
                            .values_list("id", flat=True))
        settlement_ids = list(MemberSettlement.objects.filter(member__customer=supplier, amount__gt=0, voided_at__isnull=True)
                              .values_list("id", flat=True)) if members else []
    intakes = {row.id: row for row in OliveIntake.objects.select_for_update(of=("self",)).select_related("contract")
               .filter(pk__in=intake_ids).order_by("id")}
    purchases = {row.id: row for row in OilPurchase.objects.select_for_update(of=("self",)).select_related("contract")
                 .filter(pk__in=purchase_ids).order_by("id")}
    # WH-C: the members' settlements, by id after the intakes and the oil purchases
    settlements = {row.id: row for row in MemberSettlement.objects.select_for_update(of=("self",)).select_related(
        "member__customer", "ristorno_allocation__ristorno").filter(pk__in=settlement_ids).order_by("id")}

    def payable(target):
        return payable_of(target, policy=policy, today=today, member_rate=member_rate, paid_on=paid_on)

    if entries is None:
        if not auto:
            return []
        candidates = [(payable(target), target) for target in [*intakes.values(), *purchases.values(), *settlements.values()]]
        candidates = sorted(((row, target) for row, target in candidates if row and Decimal(row["residual"]) > 0),
                            key=lambda item: (item[0]["due_date"], item[0]["kind"], item[0]["id"]))
        plan, remaining = [], amount
        for row, target in candidates:
            if remaining <= 0:
                break
            if isinstance(target, MemberSettlement):
                check_payable(target, supplier)  # WH-C (M2): the cooperative's mode, as for an asked allocation
            share = min(Decimal(row["residual"]), remaining)
            plan.append((target, share))
            remaining -= share
        return plan
    plan = []
    for kind, pk, share in entries:
        if kind == "member_settlement":
            target = settlements.get(pk)
            if target is None:
                raise PurchaseError(400, "invalid_allocation", "Liquidazione del socio non trovata.", member_settlement_id=pk)
            check_payable(target, supplier)
            row = payable(target)
            if share > Decimal(row["residual"]):
                raise PurchaseError(400, "allocation_exceeds_residual", "L'imputazione supera il residuo.",
                                    residual=row["residual"], member_settlement_id=pk)
            plan.append((target, share))
            continue
        target = (intakes if kind == "intake" else purchases).get(pk)
        if target is None or target.supplier_id != supplier.id:
            raise PurchaseError(400, "invalid_allocation", "Imputazione non di questo fornitore.", **{f"{kind}_id": pk})
        if target.voided_at is not None:
            raise PurchaseError(409, "intake_voided" if kind == "intake" else "oil_purchase_voided", "Imputazione stornata.",
                                **{f"{kind}_id": pk})
        if kind == "intake":
            _purchase(target)
        if kind == "intake" and target.price_status != OI.PRICE_APPROVED:
            raise PurchaseError(409, "intake_not_approved", "Si paga un'assunzione con la valorizzazione approvata.",
                                intake_id=pk)
        row = payable_of(target, policy=policy, today=today)
        if row is None:
            raise PurchaseError(409, "amount_missing", "L'acquisto non ha un importo.", **{f"{kind}_id": pk})
        if share > Decimal(row["residual"]):
            raise PurchaseError(400, "allocation_exceeds_residual", "L'imputazione supera il residuo.", residual=row["residual"],
                                **{f"{kind}_id": pk})
        plan.append((target, share))
    if sum((share for _target, share in plan), ZERO) > amount:
        raise PurchaseError(400, "allocation_exceeds_payment", "Le imputazioni superano l'importo del pagamento.")
    return plan


def _payment_snapshot(payment):
    return {"payment_id": payment.id, "supplier_id": payment.supplier_id, "paid_on": payment.paid_on.isoformat(),
            "amount": text(payment.amount), "method": payment.method, "voided": payment.voided_at is not None,
            "void_kind": payment.void_kind or None}


def record_supplier_payment(data, *, actor):
    """A payment to a supplier (``supplier_payments.write``): ``(payment, warnings)``. 400
    ``invalid_customer``, ``invalid_method`` (never ``oil``), ``invalid_allocation``,
    ``allocation_exceeds_residual``, ``allocation_exceeds_payment``; 409 ``cash_limit {limit, amount}``
    (the payment, or the cash already paid on one target, at or above ``CASH_LIMIT``),
    ``intake_not_approved``, ``threshold_missing``. WH-C: a member's settlement only for the holders of
    ``cooperative.settlement`` (403 ``permission_denied``; the automatic allocation leaves them out for the
    others), ``member_vat_rate`` the product's rate of an ordinary member (400 ``invalid_decimal``)."""
    from ..permissions import has_capability
    from .cooperative_settlement import parse_member_rate

    data = data if isinstance(data, dict) else {}
    supplier_id = parse_id(data.get("supplier_id"), "supplier_id")
    method = data.get("method")
    if not isinstance(method, str) or method not in dict(SupplierPayment.METHOD_CHOICES):
        raise PurchaseError(400, "invalid_method", "Metodo di pagamento non valido (mai in olio).", field="method",
                            allowed=[code for code, _label in SupplierPayment.METHOD_CHOICES])
    amount = parse_decimal(data.get("amount"), "amount", places=2, minimum=ZERO, maximum=MAX_AMOUNT, exclusive_minimum=True)
    paid_on = parse_day(data.get("paid_on"), "paid_on", default=timezone.localdate())
    reference = parse_text(data.get("reference"), "reference", max_length=64)
    notes = parse_text(data.get("notes"), "notes")
    entries = _allocation_entries(data.get("allocations"))
    auto = data.get("auto_allocate", True) is not False
    member_rate = parse_member_rate(data.get("member_vat_rate"))
    members = has_capability(actor, "cooperative.settlement")
    with transaction.atomic():
        # §1.4: the supplier first (FOR NO KEY UPDATE), then the intakes and the oil purchases by id
        supplier = credits.lock_customer(supplier_id)
        if supplier is None:
            raise PurchaseError(400, "invalid_customer", "Fornitore non trovato.", field="supplier_id")
        policy = AdminPolicy.get_current()
        today = timezone.localdate()
        plan = _plan(supplier, amount, entries, auto=auto, policy=policy, today=today, members=members,
                     member_rate=member_rate, paid_on=paid_on)
        if method == SupplierPayment.METHOD_CASH:
            limit = quantize(threshold(thresholds.CASH_LIMIT, on=paid_on))
            if amount >= limit:
                raise PurchaseError(409, "cash_limit", f"Pagamento in contanti non ammesso da {limit} € in su.", limit=text(limit),
                                    amount=text(amount))
            for target, share in plan:
                if _cash_on(target) + share >= limit:
                    kind = _target_field(target) + "_id"
                    raise PurchaseError(409, "cash_limit", f"I contanti pagati sullo stesso acquisto raggiungerebbero {limit} €.",
                                        limit=text(limit), amount=text(amount), **{kind: target.id})
        payment = SupplierPayment.objects.create(
            supplier=supplier, campaign=Campaign.for_date(paid_on), paid_on=paid_on, amount=amount, method=method,
            reference=reference, notes=notes, recorded_by=user_or_none(actor),
        )
        allocations, rows = [], []
        for target, share in plan:
            allocation = SupplierPaymentAllocation.objects.create(payment=payment, amount=share, created_by=user_or_none(actor),
                                                                  **{_target_field(target): target})
            rows.append(allocation)
            allocations.append({"allocation_id": allocation.id, "intake_id": allocation.intake_id,
                                "oil_purchase_id": allocation.oil_purchase_id,
                                "member_settlement_id": allocation.member_settlement_id, "amount": text(share)})
        audit("supplier_payment.recorded", {**_payment_snapshot(payment), "allocations": allocations,
                                            "allocated": text(sum((share for _target, share in plan), ZERO))},
              actor=actor, target=payment)
        # WH-C: a payment to a member is an operation effected (art. 34 c. 7): its invoice on the member's behalf
        from .cooperative_settlement import on_member_payment

        member_warnings = on_member_payment(payment, rows, data, actor=actor)
        publish(actor, supplier_payment_id=payment.id, supplier_id=supplier.id)
    warnings = list(member_warnings)
    residual = quantize(amount - sum((share for _target, share in plan), ZERO))
    if residual > 0:
        warnings.append({"code": "payment_unallocated", "severity": "info", "residual": text(residual)})
    return payment, warnings


def void_supplier_payment(payment_id, data, *, actor):
    """Void a supplier payment (``supplier_payment_void_roles``): ``void_kind`` (``entry_error``,
    ``fiscal_cancellation``) and a reason (3-200 characters); its allocations stop counting. 409
    ``payment_voided``."""
    data = data if isinstance(data, dict) else {}
    void_kind = data.get("void_kind")
    if not isinstance(void_kind, str) or void_kind not in dict(VOID_KIND_CHOICES):
        raise PurchaseError(400, "void_kind_required", "Indica se è un errore di inserimento o un annullamento.", field="void_kind")
    reason = reason_text(data.get("reason"), minimum=3)
    from . import cooperative_settlement

    with transaction.atomic():
        supplier_id = SupplierPayment.objects.filter(pk=payment_id).values_list("supplier_id", flat=True).first()
        if supplier_id is None:
            raise PurchaseError(404, "not_found", "Pagamento non trovato.")
        # WH-C (code review A3, B5): the payment's e-invoices on the members' behalf first, as their generation
        # (the draft's row, then the customer): then the supplier and the payment
        invoices = cooperative_settlement.lock_payment_invoices(payment_id)
        credits.lock_customer(supplier_id)
        payment = SupplierPayment.objects.select_for_update(of=("self",)).get(pk=payment_id)
        if payment.voided_at is not None:
            raise PurchaseError(409, "payment_voided", "Il pagamento è già stornato.", supplier_payment_id=payment.id)
        # WH-C: the draft on the member's behalf goes with it (409 payment_invoiced once generated)
        cooperative_settlement.on_payment_voided(payment, actor=actor, locked=invoices)
        before = _payment_snapshot(payment)
        payment.voided_at, payment.voided_by = timezone.now(), user_or_none(actor)
        payment.void_reason, payment.void_kind = reason, void_kind
        payment.save(update_fields=["voided_at", "voided_by", "void_reason", "void_kind"])
        audit("supplier_payment.voided", {**_payment_snapshot(payment), "reason": reason}, actor=actor, target=payment,
              before=before, after=_payment_snapshot(payment))
        publish(actor, supplier_payment_id=payment.id, supplier_id=payment.supplier_id)
    return payment
