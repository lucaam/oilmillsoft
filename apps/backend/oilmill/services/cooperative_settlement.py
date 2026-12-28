"""The settlement of the cooperative's members (wave H, WH-C; docs/specs/parere-ondata-h.md §2.2 points
4-6, §2.4, §2.5, with the fix round of docs/specs/revisione-dominio-ondata-h.md, "Cooperativa (WH-C)"): the
settlement plans with their pools and lines, the advances and the balances, the payments to the members
with the invoice on their behalf, the ristorni, the member's statement.

**Plans** (``SettlementPlan``, ``cooperative.settlement``, ADMINS): one regular plan per campaign (409
``plan_exists``), its pools (category × organic × certification, a method and the price the board
deliberated: the software never computes the price as an accounting fact) and a line per live
contribution of the campaign (``compute_plan``; the values are previewed while the plan is a draft):

- ``per_kg_olives``: kg × €/kg;
- ``per_yield``: the oil of the member's own partita (kg × its industrial yield, ``oil_kg / olives_kg``,
  2 decimals) × €/kg of oil; 409 ``yield_missing`` before the milling, ``yield_not_individual`` for a
  partita of several suppliers;
- ``per_quality``: the same oil × €/kg × the coefficient of the pool's grid for the free acidity of the
  partita's latest analysis (409 ``analysis_missing_for_price``, ``quality_out_of_grid``);
- ``points``: kg × the grid's coefficient (1 without a grid) × € per point.

A contribution goes to the pool of its organic flag, certification and category (the analysis'
proposed category; a pool of category "" takes any): an organic contribution in a conventional pool asks
a confirmation (``pool_mismatch``), a classified category without its pool is refused
(``pool_category_mismatch``), none at all ``pool_missing``. The approval (409 ``confirmation_required``,
``plan_empty``, the first refusal of the lines with ``errors``; ``plan_members_changed`` when a member came
in while the customers were being locked: retry) freezes the lines: from then on 409
``settlement_approved_immutable``; a correction is an adjustment plan (``create_adjustment``) whose lines
are only the differences against the approved plans, a contribution voided since then a negative line
(``contribution_voided``). The approval writes each member's balance (``MemberSettlement`` ``balance``: the
value − the advances, a member with advances and no line too; negative it is the member's debt,
``negative_balance``, with no invoice: the handling of the difference is to be verified). A contribution
in an approved plan, or of a member with live advances, is never voided (409 ``intake_settled``,
``check_intake_voidable`` from services.purchases).

**Advances** (``create_advance``): flat or per kg contributed, against the member's estimate in the
campaign's draft plan on the contributions it can value (info ``estimate_partial`` for the others; no
estimate at all, no plan or nothing valued, asks a confirmation: ``advance_without_estimate``; 409
``settlement_approved_immutable`` once approved, ``no_contributions``); above ``advance_max_ratio`` of the
estimate (the advances so far included) it asks a confirmation (``advance_exceeds_estimate``). Voided
while unpaid (409 ``settlement_paid``).

**The VAT of the price** (``member_price_vat_mode``, to be verified with the commercialista; frozen on each
settlement, ``vat_mode``: 409 ``vat_mode_mixed`` for a member whose live advances have the other one):
``net`` (the default) the deliberated amount is a taxable, the member is owed amount × (1 + rate); ``gross``
the amount includes the VAT. The rate (``member_rate``): an exempt member always the compensation rate
``AGRI_COMPENSATION_OLIVES`` (art. 34 cc. 1 and 6), a member in the special regime the same while the
cooperative is not ``ordinary`` (``cooperative_vat_regime``: ``unknown`` warns
``cooperative_vat_regime_unknown``), else the product's rate given (``member_vat_rate``: info
``vat_rate_unverified``), which an ordinary member always needs (with ``member_ordinary_effettuazione_unverified``,
art. 34 c. 11); none for a private person (``member_invoice_not_due``); a flat-rate member is refused
(``member_flat_rate_unsupported``: nature N2.2 is to be verified), an unknown regime too
(``member_vat_regime_unknown``). The rate is frozen at the first payment that resolves it
(``vat_terms``), with the taxable and what is owed (``payable_amount``); until then the payable previews it
(``member_vat_rate_pending`` when it cannot). The invoices of the payments total the payments and their
taxables the settled value (each settlement paid in full: the taxable out of the payment is exactly the
settlement's; partial payments take it out each, at the cent).

**Payments** (``SupplierPayment`` of WH-P, ``services.purchases.record_supplier_payment``, with the cash
limit, 409 ``cash_limit``; only for the holders of ``cooperative.settlement``): ``on_member_payment`` runs
in its transaction. With ``member_invoice_mode=cooperative_issues`` each payment is an operation effected
(DPR 633/72 art. 34 c. 7, from 2027 TU IVA art. 133 c. 6) and gets a draft e-invoice on the member's behalf
(``source=member_settlement``: TD01, SoggettoEmittente CC, the member the seller, series ``AS`` shared by
the members, ``member_series_unverified``), one line per settlement paid, VAT included (the payment), the
member's rate, ``ALI-COMP`` on every line of a member in the special regime (AdE guide v1.10 p. 41). An
unverified datum never blocks a payment already made: without the draft the payment is recorded with
``member_invoice_not_created {reason}`` and ``create_payment_invoice`` makes it later (its refusals stay
409). With ``member_issues`` the member's own invoice is linked to each payment (``link_member_invoice``).
``MEMBER_INVOICE_MISSING`` names every payment without its invoice 12 days (``INVOICE_ISSUE_DAYS``) after
it. ``member_payment_terms_198``: a settlement due beyond the 30/60 days of D.Lgs. 198/2021 art. 4 from the
first contribution (whether it applies to the contributions is to be verified). The void of a payment
deletes its draft (409 ``payment_invoiced`` once generated: a credit note first).

**Ristorni** (``Ristorno``): the meeting's resolution, its total and basis (``value`` of the approved
plans, ``kg`` contributed, ``services`` the taxable of the member's partite), the part to capital. The
allocation (automatic by the basis, the cents by the largest remainder, or given) never exceeds the
resolution (409 ``ristorno_exceeds_resolution``) and names only the members active in the campaign (409
``ristorno_member_not_eligible``). The approval writes the ``ristorno_capital`` share movements and the
cash to pay (``MemberSettlement`` ``ristorno``); with ``ristorno_withholding`` the 12.50 % on the capital
part of the members whose ``withholding_eligible`` was confirmed (``COOP_RISTORNO_WITHHOLDING_PERCENT``: DL
63/2002 art. 6 c. 2, from 2027 TU imposte sui redditi art. 266 c. 2; without a rate no withholding);
always the info ``ristorno_vat_unverified``, ``ristorno_capital_vat_unverified`` for a part to capital. A
ristorno of the services is a price reduction, never an invoice on the member's behalf:
``ristorno_service_credit_note`` proposes a TD04 by hand (to be verified); a payment of several settlements
is split by their nature. The deduction's reference (``coop_ristorni_deduction``) follows the financial
year (``social_year_start_month``) of the campaign.

Lock order (docs/specs/amministrazione-sian-pacchetti.md §1.4): the customers FOR NO KEY UPDATE by id
(``credits.lock_customer``), then the plan or the ristorno, the member, the settlements by id; a payment's
void locks its e-invoices on the members' behalf first (``lock_payment_invoices``: the generation takes the
draft's row before the customer), then the customer and the payment. The audit ``cooperative.*`` names
ids, the member's number and amounts, never a name; ``cooperative.updated`` carries ids only.
"""

import logging
from datetime import date, timedelta
from decimal import ROUND_DOWN, ROUND_HALF_UP, Decimal

from django.db import IntegrityError, transaction
from django.db.models import Min, Sum
from django.utils import timezone

from .. import oil_categories
from ..models import (
    AdminPolicy,
    AppConfiguration,
    Customer,
    EInvoice,
    EInvoiceLine,
    EInvoiceSeries,
    Member,
    MemberSettlement,
    MemberShareMovement,
    MillingBatch,
    OilAnalysis,
    OliveIntake,
    PurchaseDocument,
    QueueTicket,
    Ristorno,
    RistornoAllocation,
    SettlementLine,
    SettlementPlan,
    SettlementPool,
    SupplierPayment,
    SupplierPaymentAllocation,
)
from . import credits, thresholds
from .audit import record as audit
from .common import CENT, day_iso, local_day, quantize, text, user_or_none
from .cooperative import (
    CooperativeError,
    _confirm,
    campaign_of,
    parse_amount,
    policy,
    publish,
    require_mode,
)
from .purchases import (
    GRAM,
    MAX_PRICE,
    ZERO,
    PurchaseError,
    kg_text,
    parse_bool,
    parse_choice,
    parse_day,
    parse_decimal,
    parse_id,
    parse_text,
    price_text,
    reason_text,
)

logger = logging.getLogger(__name__)

P = SettlementPlan
POOL = SettlementPool
MS = MemberSettlement
PRICED_CATEGORIES = (oil_categories.EVO, oil_categories.VIRGIN, oil_categories.LAMPANTE)
CERTIFICATIONS = ("", "dop", "igp")
MAX_POOLS = 30
MAX_GRID = 20
COEFFICIENT_STEP = Decimal("0.0001")
MEMBER_SERIES = "AS"
WITHHOLDING_CODE = thresholds.COOP_RISTORNO_WITHHOLDING_PERCENT
YIELD_METHODS = (POOL.METHOD_PER_YIELD, POOL.METHOD_PER_QUALITY)
COMPENSATION_REGIMES = (Customer.VAT_REGIME_AGRI_EXEMPT, Customer.VAT_REGIME_AGRI_SPECIAL)
KIND_TEXT = {MS.KIND_ADVANCE: "acconto di liquidazione", MS.KIND_BALANCE: "saldo di liquidazione",
             MS.KIND_RISTORNO: "ristorno (maggior compenso)"}
MEMBER_PRICE_NET = AdminPolicy.MEMBER_PRICE_NET
MEMBER_PRICE_GROSS = AdminPolicy.MEMBER_PRICE_GROSS
# the nature of what a settlement pays (domain review A-2): the olives contributed (an invoice on the
# member's behalf) or a reduction of the price of the services bought (the ristorno of the services)
CONTRIBUTION = "contribution"
SERVICE = "service"


# --- pools -------------------------------------------------------------------------------------------------


def _grid(raw, field):
    """A quality grid: ``[{acidity_max, coefficient}]``, ascending by acidity and without repeats."""
    if raw in (None, ""):
        return []
    if not isinstance(raw, list) or len(raw) > MAX_GRID:
        raise CooperativeError(400, "invalid_grid", f"La griglia è un elenco di al massimo {MAX_GRID} fasce.", field=field)
    bands = []
    for band in raw:
        if not isinstance(band, dict):
            raise CooperativeError(400, "invalid_grid", "Fascia non valida.", field=field)
        acidity = parse_decimal(band.get("acidity_max"), f"{field}.acidity_max", places=2, minimum=ZERO,
                                maximum=Decimal("100"))
        coefficient = parse_decimal(band.get("coefficient"), f"{field}.coefficient", places=4, minimum=ZERO,
                                    maximum=Decimal("10"), exclusive_minimum=True)
        bands.append((acidity, coefficient))
    bands.sort()
    if len({acidity for acidity, _coefficient in bands}) != len(bands):
        raise CooperativeError(400, "invalid_grid", "Due fasce con la stessa acidità massima.", field=field)
    return [{"acidity_max": text(acidity), "coefficient": str(coefficient.quantize(COEFFICIENT_STEP))}
            for acidity, coefficient in bands]


def parse_pools(raw):
    if not isinstance(raw, list) or not raw or len(raw) > MAX_POOLS:
        raise CooperativeError(400, "pools_required", f"Indica da 1 a {MAX_POOLS} comparti.", field="pools")
    pools, keys = [], set()
    for index, entry in enumerate(raw):
        if not isinstance(entry, dict):
            raise CooperativeError(400, "invalid_pool", "Comparto non valido.", field=f"pools.{index}")
        category = entry.get("category") or ""
        if category not in ("", *PRICED_CATEGORIES):
            raise CooperativeError(400, "invalid_value", "Categoria: evo, virgin, lampante o nessuna.",
                                   field=f"pools.{index}.category", allowed=["", *PRICED_CATEGORIES])
        certification = entry.get("certification") or ""
        if certification not in CERTIFICATIONS:
            raise CooperativeError(400, "invalid_value", "Certificazione: dop, igp o nessuna.",
                                   field=f"pools.{index}.certification")
        organic = parse_bool(entry.get("is_organic"), f"pools.{index}.is_organic")
        method = parse_choice(entry.get("method"), f"pools.{index}.method", POOL.METHOD_CHOICES)
        price = parse_decimal(entry.get("unit_price"), f"pools.{index}.unit_price", places=4, minimum=ZERO,
                              maximum=MAX_PRICE, exclusive_minimum=True)
        grid = _grid(entry.get("quality_grid"), f"pools.{index}.quality_grid")
        if method == POOL.METHOD_PER_QUALITY and not grid:
            raise CooperativeError(400, "grid_required", "Il metodo a qualità richiede la griglia dei coefficienti.",
                                   field=f"pools.{index}.quality_grid")
        key = (category, organic, certification)
        if key in keys:
            raise CooperativeError(400, "duplicate_pool", "Due comparti con la stessa categoria, biologico e certificazione.",
                                   field=f"pools.{index}")
        keys.add(key)
        pools.append({"name": parse_text(entry.get("name"), f"pools.{index}.name", max_length=80), "category": category,
                      "is_organic": organic, "certification": certification, "method": method, "unit_price": price,
                      "quality_grid": grid})
    return pools


def pool_snapshot(pool) -> dict:
    return {"pool_id": pool.id, "category": pool.category or None, "is_organic": pool.is_organic,
            "certification": pool.certification or None, "method": pool.method, "unit_price": price_text(pool.unit_price)}


def _pool_for(pools, intake, category):
    """``(pool, warnings, error)`` of a contribution (module doc)."""
    weighing = intake.weighing
    group = (weighing.is_organic, weighing.certification or "")

    def pick(candidates):
        if category:
            exact = [pool for pool in candidates if pool.category == category]
            if exact:
                return exact[0]
        anything = [pool for pool in candidates if pool.category == ""]
        return anything[0] if anything else None

    same = [pool for pool in pools if (pool.is_organic, pool.certification) == group]
    pool = pick(same)
    if pool is not None:
        return pool, [], None
    pool = pick([pool for pool in pools if (pool.is_organic, pool.certification) != group])
    if pool is not None:
        return pool, [{"code": "pool_mismatch", "severity": "warning", "confirm": True, "intake_id": intake.id,
                       "is_organic": weighing.is_organic, "certification": weighing.certification or None,
                       "pool_id": pool.id}], None
    if pools:
        return None, [], {"code": "pool_category_mismatch", "intake_id": intake.id, "category": category or None,
                          "is_organic": weighing.is_organic, "pool_ids": [pool.id for pool in pools]}
    return None, [], {"code": "pool_missing", "intake_id": intake.id}


# --- lines -------------------------------------------------------------------------------------------------


def _partita(ticket_id, cache):
    """The facts of a partita the methods on the oil read: oil, olives, suppliers, the latest analysis."""
    if ticket_id in cache:
        return cache[ticket_id]
    from .sian.sources import batch_oil_kg

    ticket = QueueTicket.objects.filter(pk=ticket_id).first()
    batch = MillingBatch.objects.filter(ticket_id=ticket_id).first()
    oil = batch_oil_kg(batch) if batch is not None and batch.completed_at is not None else None
    suppliers = set(OliveIntake.objects.filter(weighing__queue_ticket_id=ticket_id, voided_at__isnull=True)
                    .values_list("supplier_id", flat=True))
    analysis = (OilAnalysis.objects.filter(voided_at__isnull=True, sample__ticket_id=ticket_id, sample__voided_at__isnull=True)
                .order_by("-report_date", "-id").first())
    facts = {"ticket": ticket, "oil": oil, "suppliers": suppliers, "analysis": analysis}
    cache[ticket_id] = facts
    return facts


def _category(analysis):
    if analysis is None:
        return ""
    category = oil_categories.normalize(analysis.proposed_category or analysis.lab_category)
    return category if category in PRICED_CATEGORIES else ""


def coefficient_for(grid, acidity):
    """The coefficient of the first band whose ``acidity_max`` is not below ``acidity``, or None."""
    for band in grid or []:
        if Decimal(acidity) <= Decimal(band["acidity_max"]):
            return Decimal(band["coefficient"])
    return None


def _line(intake, pool, facts, warnings):
    """``(fields, error)``: the values of a contribution in ``pool`` (module doc)."""
    from .purchases import industrial_yield

    kg = Decimal(intake.kg).quantize(GRAM)
    analysis = facts["analysis"] if facts else None
    fields = {"kg": kg, "oil_kg": None, "yield_percent": None, "category": _category(analysis), "analysis": None,
              "coefficient": None, "unit_price": pool.unit_price}
    yield_value = None
    if facts and facts["oil"] and facts["oil"] > 0 and facts["ticket"] and facts["ticket"].olives_kg:
        yield_value = industrial_yield(facts["ticket"], facts["oil"])
    if pool.method in YIELD_METHODS:
        if yield_value is None:
            return None, {"code": "yield_missing", "intake_id": intake.id}
        if len(facts["suppliers"]) > 1:
            return None, {"code": "yield_not_individual", "intake_id": intake.id, "ticket_id": facts["ticket"].id,
                          "supplier_count": len(facts["suppliers"])}
    if yield_value is not None and len(facts["suppliers"]) == 1:
        fields["yield_percent"] = yield_value
        fields["oil_kg"] = quantize(kg * yield_value / 100)
    needs_grid = pool.method == POOL.METHOD_PER_QUALITY or (pool.method == POOL.METHOD_POINTS and pool.quality_grid)
    coefficient = Decimal("1.0000") if pool.method == POOL.METHOD_POINTS else None
    if needs_grid:
        if analysis is None or analysis.free_acidity is None:
            return None, {"code": "analysis_missing_for_price", "intake_id": intake.id}
        coefficient = coefficient_for(pool.quality_grid, analysis.free_acidity)
        if coefficient is None:
            return None, {"code": "quality_out_of_grid", "intake_id": intake.id, "free_acidity": text(analysis.free_acidity)}
        fields["analysis"] = analysis
    fields["coefficient"] = coefficient
    price = Decimal(pool.unit_price)
    if pool.method == POOL.METHOD_PER_KG_OLIVES:
        value = quantize(kg * price)
    elif pool.method == POOL.METHOD_PER_YIELD:
        value = quantize(fields["oil_kg"] * price)
    elif pool.method == POOL.METHOD_PER_QUALITY:
        value = quantize(fields["oil_kg"] * price * coefficient)
    else:
        value = quantize(kg * coefficient * price)
    fields["gross_value"] = value
    fields["warnings"] = warnings
    return fields, None


def _chain(plan):
    """The approved plans an adjustment corrects: the regular plan and its approved adjustments."""
    base = plan.adjusts if plan.kind == P.KIND_ADJUSTMENT else plan
    return [base.id, *P.objects.filter(adjusts=base, status=P.STATUS_APPROVED).exclude(pk=plan.pk).values_list("id", flat=True)]


def compute(plan, *, member_ids=None):
    """``(lines, warnings, errors)`` of ``plan`` now: ``lines`` the unsaved SettlementLine rows, ``warnings``
    the confirmations (``pool_mismatch``), ``errors`` the contributions that cannot be valued (their
    codes). An adjustment keeps only the lines whose value changed, and takes back with a negative line the
    value of a contribution the approved plans valued and that is no longer live (code review A1)."""
    pools = list(plan.pools.order_by("id"))
    live = (OliveIntake.objects.filter(kind=OliveIntake.KIND_CONTRIBUTION, campaign=plan.campaign, voided_at__isnull=True)
            .select_related("weighing", "supplier__member").order_by("id"))
    intakes = live.filter(supplier__member__in=member_ids) if member_ids is not None else live
    base = {}
    if plan.kind == P.KIND_ADJUSTMENT:
        for row in (SettlementLine.objects.filter(plan_id__in=_chain(plan)).values("intake_id")
                    .annotate(total=Sum("value"))):
            base[row["intake_id"]] = quantize(row["total"])
    cache, lines, warnings, errors = {}, [], [], []
    if base:
        lines.extend(_taken_back(plan, pools, base, exclude=live.values_list("id", flat=True), member_ids=member_ids))
    for intake in intakes:
        member = getattr(intake.supplier, "member", None)
        if member is None:
            errors.append({"code": "not_a_member", "intake_id": intake.id})
            continue
        if intake.price_status != OliveIntake.PRICE_OPEN:
            # valued from the intakes it is a supplier's payable already: the plan would pay it twice
            errors.append({"code": "contribution_priced_as_purchase", "intake_id": intake.id,
                           "price_status": intake.price_status, "member_number": member.number})
            continue
        facts = _partita(intake.weighing.queue_ticket_id, cache) if intake.weighing.queue_ticket_id else None
        pool, pool_warnings, error = _pool_for(pools, intake, _category(facts["analysis"] if facts else None))
        if error is not None:
            errors.append({**error, "member_number": member.number})
            continue
        fields, error = _line(intake, pool, facts, pool_warnings)
        if error is not None:
            errors.append({**error, "member_number": member.number})
            continue
        warnings.extend(pool_warnings)
        if plan.kind == P.KIND_ADJUSTMENT:
            fields["base_value"] = base.get(intake.id, ZERO)
            fields["value"] = quantize(fields["gross_value"] - fields["base_value"])
            if fields["value"] == 0:
                continue
        else:
            fields["value"] = fields["gross_value"]
        lines.append(SettlementLine(plan=plan, pool=pool, member=member, intake=intake, **fields))
    return lines, warnings, errors


def _taken_back(plan, pools, base, *, exclude, member_ids=None):
    """The negative lines of an adjustment for the contributions the approved plans valued that are no
    longer live (voided, or no longer a contribution): 0 kg at this plan's prices, the value taken back."""
    gone = (OliveIntake.objects.filter(pk__in=[pk for pk, value in base.items() if value != 0]).exclude(pk__in=exclude)
            .select_related("weighing", "supplier__member").order_by("id"))
    if member_ids is not None:
        gone = gone.filter(supplier__member__in=member_ids)
    lines = []
    for intake in gone:
        member = getattr(intake.supplier, "member", None) if intake.supplier_id else None
        if member is None:
            continue
        pool = _pool_for(pools, intake, "")[0] or pools[0]
        lines.append(SettlementLine(
            plan=plan, pool=pool, member=member, intake=intake, kg=ZERO.quantize(GRAM), unit_price=pool.unit_price,
            gross_value=ZERO, base_value=base[intake.id], value=quantize(-base[intake.id]),
            warnings=[{"code": "contribution_voided", "severity": "info", "intake_id": intake.id,
                       "voided": intake.voided_at is not None}],
        ))
    return lines


def _save_lines(plan, lines):
    plan.lines.all().delete()
    SettlementLine.objects.bulk_create(lines)


def approved_values(campaign) -> dict:
    """``{member id: value}`` of the approved plans of ``campaign`` (regular and adjustments)."""
    rows = (SettlementLine.objects.filter(plan__campaign=campaign, plan__status=P.STATUS_APPROVED)
            .values("member_id").annotate(total=Sum("value")))
    return {row["member_id"]: quantize(row["total"]) for row in rows}


def plan_snapshot(plan) -> dict:
    return {"plan_id": plan.id, "campaign": plan.campaign.label, "kind": plan.kind, "adjusts_id": plan.adjusts_id,
            "status": plan.status, "pools": [pool_snapshot(pool) for pool in plan.pools.order_by("id")]}


# --- plans -------------------------------------------------------------------------------------------------


def _create_pools(plan, pools):
    for entry in pools:
        SettlementPool.objects.create(plan=plan, **entry)


def create_plan(data, *, actor):
    """The regular plan of a campaign with its pools (a draft)."""
    data = data if isinstance(data, dict) else {}
    require_mode()
    campaign = campaign_of(data.get("campaign_id"))
    pools = parse_pools(data.get("pools"))
    name = parse_text(data.get("name"), "name", max_length=120)
    notes = parse_text(data.get("notes"), "notes")
    with transaction.atomic():
        existing = P.objects.filter(campaign=campaign, kind=P.KIND_REGULAR).first()
        if existing is not None:
            raise CooperativeError(409, "plan_exists", "La campagna ha già il suo piano: una correzione è un piano di "
                                   "rettifica.", plan_id=existing.id)
        try:
            with transaction.atomic():
                plan = P.objects.create(campaign=campaign, kind=P.KIND_REGULAR, name=name, notes=notes,
                                        created_by=user_or_none(actor))
        except IntegrityError:
            raise CooperativeError(409, "plan_exists", "La campagna ha già il suo piano.") from None
        _create_pools(plan, pools)
        audit("cooperative.plan_created", plan_snapshot(plan), actor=actor, target=plan)
        publish(actor, plan_id=plan.id)
    return plan


def _draft(plan_id):
    plan = P.objects.select_for_update(of=("self",)).select_related("campaign", "adjusts").filter(pk=plan_id).first()
    if plan is None:
        raise CooperativeError(404, "not_found", "Piano di liquidazione non trovato.")
    if plan.status != P.STATUS_DRAFT:
        raise CooperativeError(409, "settlement_approved_immutable", "Il piano è approvato: una correzione è un piano di "
                               "rettifica.", plan_id=plan.id)
    return plan


def update_plan(plan_id, data, *, actor):
    """``PATCH`` a draft: ``name``, ``notes``, ``pools`` (all of them, replaced)."""
    data = data if isinstance(data, dict) else {}
    unknown = sorted(set(data) - {"name", "notes", "pools"})
    if not data or unknown:
        raise CooperativeError(400, "invalid_value", "Campi modificabili: name, notes, pools.", fields=unknown)
    require_mode()
    pools = parse_pools(data.get("pools")) if "pools" in data else None
    with transaction.atomic():
        plan = _draft(plan_id)
        before = plan_snapshot(plan)
        if "name" in data:
            plan.name = parse_text(data.get("name"), "name", max_length=120)
        if "notes" in data:
            plan.notes = parse_text(data.get("notes"), "notes")
        if pools is not None:
            plan.lines.all().delete()
            plan.pools.all().delete()
            _create_pools(plan, pools)
            plan.computed_at, plan.warnings = None, []
        plan.save()
        audit("cooperative.plan_updated", {"plan_id": plan.id, "fields": sorted(data)}, actor=actor, target=plan,
              before=before, after=plan_snapshot(plan))
        publish(actor, plan_id=plan.id)
    return plan


def compute_plan(plan_id, *, actor):
    """The draft's lines computed now and kept (a preview): ``(plan, warnings, errors)``."""
    require_mode()
    with transaction.atomic():
        plan = _draft(plan_id)
        lines, warnings, errors = compute(plan)
        _save_lines(plan, lines)
        plan.computed_at, plan.warnings = timezone.now(), [*warnings, *({**error, "severity": "error"} for error in errors)]
        plan.save(update_fields=["computed_at", "warnings"])
        audit("cooperative.plan_computed", {"plan_id": plan.id, "lines": len(lines),
                                            "total_value": text(sum((line.value for line in lines), ZERO)),
                                            "warnings": sorted({w["code"] for w in warnings}),
                                            "errors": sorted({e["code"] for e in errors})}, actor=actor, target=plan)
        publish(actor, plan_id=plan.id)
    return plan, warnings, errors


def _plan_customers(plan) -> list:
    """The customers whose rows the approval of ``plan`` writes, by id: the members of the live contributions
    of its campaign, those with live advances (a balance without lines, code review A1) and, for an
    adjustment, those of the approved lines it may take back."""
    customers = set(OliveIntake.objects.filter(kind=OliveIntake.KIND_CONTRIBUTION, campaign=plan.campaign,
                                               voided_at__isnull=True).values_list("supplier_id", flat=True))
    customers |= set(MemberSettlement.objects.filter(campaign=plan.campaign, kind=MS.KIND_ADVANCE, voided_at__isnull=True)
                     .values_list("member__customer_id", flat=True))
    if plan.kind == P.KIND_ADJUSTMENT:
        customers |= set(SettlementLine.objects.filter(plan_id__in=_chain(plan)).values_list("member__customer_id", flat=True))
    return sorted(pk for pk in customers if pk is not None)


def lock_customers(customers):
    for customer_id in customers:
        credits.lock_customer(customer_id)


def check_customers(locked, found, **ids):
    """Code review B1: the customers were read before their locks; one more under the locks (a contribution,
    an advance or an allocation recorded in between) is a 409 to retry, never a row written without the
    lock of its customer."""
    missing = sorted(set(found) - set(locked))
    if missing:
        raise CooperativeError(409, "plan_members_changed", "Nel frattempo è cambiato un socio della liquidazione: riprova.",
                               customer_ids=missing, **ids)


def live_advances(member, campaign, *, exclude=None):
    queryset = MemberSettlement.objects.filter(member=member, campaign=campaign, kind=MS.KIND_ADVANCE, voided_at__isnull=True)
    if exclude is not None:
        queryset = queryset.exclude(pk=exclude)
    return quantize(queryset.aggregate(total=Sum("amount"))["total"] or ZERO)


def check_vat_mode(member, campaign, mode):
    """A member's settlements of a campaign share the VAT mode of their price (409 ``vat_mode_mixed``: the
    advances of the other mode are voided first, or the policy set back)."""
    other = list(MemberSettlement.objects.filter(member=member, campaign=campaign, voided_at__isnull=True)
                 .exclude(vat_mode=mode).values_list("id", flat=True)[:20])
    if other:
        raise CooperativeError(409, "vat_mode_mixed", "Il socio ha liquidazioni con l'altro modo dell'IVA del prezzo: "
                               "stornale o ripristina il modo.", member_number=member.number, vat_mode=mode,
                               settlement_ids=other)


def approve_plan(plan_id, data, *, actor):
    """The approval of a plan (module doc): ``(plan, warnings)``."""
    data = data if isinstance(data, dict) else {}
    current = require_mode()
    found = P.objects.select_related("campaign", "adjusts").filter(pk=plan_id).first()
    if found is None:
        raise CooperativeError(404, "not_found", "Piano di liquidazione non trovato.")
    customers = _plan_customers(found)
    with transaction.atomic():
        # §1.4: the members' customers first (by id), then the plan; the set read again under the locks
        lock_customers(customers)
        plan = _draft(plan_id)
        check_customers(customers, _plan_customers(plan), plan_id=plan.id)
        lines, warnings, errors = compute(plan)
        if errors:
            raise CooperativeError(409, errors[0]["code"], "Alcuni conferimenti non si possono liquidare con questo piano.",
                                   errors=errors)
        totals = {}
        for line in lines:
            totals.setdefault(line.member_id, [line.member, ZERO])
            totals[line.member_id][1] += line.value
        if plan.kind == P.KIND_REGULAR:
            # code review A1: a member with live advances and no line gets its balance too (the member's debt)
            advanced = (Member.objects.filter(settlements__campaign=plan.campaign, settlements__kind=MS.KIND_ADVANCE,
                                              settlements__voided_at__isnull=True)
                        .exclude(pk__in=list(totals)).distinct().order_by("id"))
            for member in advanced:
                totals[member.id] = [member, ZERO]
        if not totals:
            raise CooperativeError(409, "plan_empty", "Nessun conferimento da liquidare (o nessuna differenza).", plan_id=plan.id)
        codes, reason = _confirm(data, warnings)
        _save_lines(plan, lines)
        today = timezone.localdate()
        mode = current.member_price_vat_mode
        balances, result_warnings = [], list(warnings)
        for member_id in sorted(totals):
            member, value = totals[member_id]
            advances = live_advances(member, plan.campaign) if plan.kind == P.KIND_REGULAR else ZERO
            amount = quantize(value - advances)
            if amount == 0:
                continue
            check_vat_mode(member, plan.campaign, mode)
            row_warnings = []
            if amount < 0:
                row_warnings.append({"code": "negative_balance", "severity": "warning", "member_id": member.id,
                                     "member_number": member.number, "amount": text(amount)})
            settlement = MemberSettlement.objects.create(
                member=member, campaign=plan.campaign, kind=MS.KIND_BALANCE, plan=plan, amount=amount, due_on=today,
                vat_mode=mode, warnings=row_warnings, created_by=user_or_none(actor),
            )
            result_warnings.extend(row_warnings)
            balances.append({"settlement_id": settlement.id, "member_id": member.id, "member_number": member.number,
                             "value": text(value), "advances": text(advances), "amount": text(amount)})
        plan.status, plan.approved_at, plan.approved_by = P.STATUS_APPROVED, timezone.now(), user_or_none(actor)
        plan.acknowledged, plan.confirmation_reason, plan.computed_at = codes, reason, timezone.now()
        plan.warnings = warnings
        plan.save()
        audit("cooperative.plan_approved", {**plan_snapshot(plan), "lines": len(lines),
                                            "total_value": text(sum((line.value for line in lines), ZERO)),
                                            "balances": balances, "acknowledged": codes,
                                            "invoice_mode": current.member_invoice_mode, "vat_mode": mode},
              actor=actor, target=plan)
        publish(actor, plan_id=plan.id)
    return plan, result_warnings


def create_adjustment(plan_id, data, *, actor):
    """A draft adjustment of an approved regular plan, its pools copied (then editable)."""
    data = data if isinstance(data, dict) else {}
    require_mode()
    with transaction.atomic():
        base = P.objects.select_for_update(of=("self",)).select_related("campaign").filter(pk=plan_id).first()
        if base is None:
            raise CooperativeError(404, "not_found", "Piano di liquidazione non trovato.")
        if base.kind != P.KIND_REGULAR or base.status != P.STATUS_APPROVED:
            raise CooperativeError(409, "plan_not_approved", "Si rettifica il piano della campagna, una volta approvato.",
                                   plan_id=base.id)
        open_draft = P.objects.filter(adjusts=base, status=P.STATUS_DRAFT).values_list("id", flat=True).first()
        if open_draft is not None:
            raise CooperativeError(409, "adjustment_open", "C'è già una rettifica in bozza.", plan_id=open_draft)
        # the prices in force: the latest approved adjustment's pools, else the regular plan's
        latest = P.objects.filter(adjusts=base, status=P.STATUS_APPROVED).order_by("-approved_at", "-id").first() or base
        pools = parse_pools(data["pools"]) if data.get("pools") else [
            {"name": pool.name, "category": pool.category, "is_organic": pool.is_organic, "certification": pool.certification,
             "method": pool.method, "unit_price": pool.unit_price, "quality_grid": pool.quality_grid}
            for pool in latest.pools.order_by("id")]
        plan = P.objects.create(campaign=base.campaign, kind=P.KIND_ADJUSTMENT, adjusts=base,
                                name=parse_text(data.get("name"), "name", max_length=120),
                                notes=parse_text(data.get("notes"), "notes"), created_by=user_or_none(actor))
        _create_pools(plan, pools)
        audit("cooperative.plan_created", plan_snapshot(plan), actor=actor, target=plan)
        publish(actor, plan_id=plan.id)
    return plan


def delete_plan(plan_id, *, actor):
    """A draft deleted (nothing hangs on it but an advance's estimate: 409 ``plan_in_use``)."""
    require_mode()
    with transaction.atomic():
        plan = _draft(plan_id)
        if plan.settlements.exists():
            raise CooperativeError(409, "plan_in_use", "Il piano è la stima di acconti: stornali prima.", plan_id=plan.id)
        snapshot = plan_snapshot(plan)
        plan.lines.all().delete()
        plan.pools.all().delete()
        plan.delete()
        audit("cooperative.plan_deleted", snapshot, actor=actor)
        publish(actor, plan_id=plan_id)


# --- advances and payables -----------------------------------------------------------------------------------


def regular_plan(campaign):
    return P.objects.filter(campaign=campaign, kind=P.KIND_REGULAR).first()


def member_estimate(plan, member):
    """``(estimate, errors)``: the member's value in ``plan`` now on the contributions it can value (domain
    review M-5), None when it values none; ``errors`` the contributions it cannot value (their codes)."""
    lines, _warnings, errors = compute(plan, member_ids=[member.id])
    if not lines:
        return None, errors
    return quantize(sum((line.gross_value for line in lines), ZERO)), errors


def settlement_snapshot(settlement) -> dict:
    return {"settlement_id": settlement.id, "member_id": settlement.member_id, "campaign_id": settlement.campaign_id,
            "kind": settlement.kind, "plan_id": settlement.plan_id, "basis": settlement.basis or None,
            "rate_per_kg": price_text(settlement.rate_per_kg), "kg": kg_text(settlement.kg), "amount": text(settlement.amount),
            "estimate_value": text(settlement.estimate_value), "due_on": settlement.due_on.isoformat(),
            "vat_mode": settlement.vat_mode, "vat_rate": text(settlement.vat_rate),
            "taxable_amount": text(settlement.taxable_amount), "payable_amount": text(settlement.payable_amount),
            "voided": settlement.voided_at is not None}


def _contributed_kg(member, campaign) -> Decimal:
    total = (OliveIntake.objects.filter(supplier_id=member.customer_id, campaign=campaign, kind=OliveIntake.KIND_CONTRIBUTION,
                                        voided_at__isnull=True).aggregate(kg=Sum("kg"))["kg"])
    return Decimal(total or 0).quantize(GRAM)


def create_advance(data, *, actor):
    """An advance to a member (module doc): ``(settlement, warnings)``."""
    data = data if isinstance(data, dict) else {}
    current = require_mode()
    member_id = parse_id(data.get("member_id"), "member_id")
    campaign = campaign_of(data.get("campaign_id"))
    basis = parse_choice(data.get("basis"), "basis", [MS.BASIS_FLAT, MS.BASIS_PER_KG], default=MS.BASIS_FLAT)
    amount = parse_amount(data.get("amount"), required=basis == MS.BASIS_FLAT) if basis == MS.BASIS_FLAT else None
    rate = parse_decimal(data.get("rate_per_kg"), "rate_per_kg", places=4, minimum=ZERO, maximum=MAX_PRICE,
                         exclusive_minimum=True) if basis == MS.BASIS_PER_KG else None
    due_on = parse_day(data.get("due_on"), "due_on", default=timezone.localdate(), allow_future=True)
    plan_id = parse_id(data.get("plan_id"), "plan_id", required=False)
    from .cooperative import _locked_member

    if not Member.objects.filter(pk=member_id).exists():
        raise CooperativeError(400, "invalid_member", "Socio non trovato.", field="member_id")
    with transaction.atomic():
        member = _locked_member(member_id)
        plan = P.objects.filter(pk=plan_id).first() if plan_id else regular_plan(campaign)
        if plan_id and (plan is None or plan.campaign_id != campaign.id or plan.kind != P.KIND_REGULAR):
            raise CooperativeError(400, "invalid_plan", "Il piano non è il piano di liquidazione della campagna.",
                                   field="plan_id")
        if plan is not None and plan.status == P.STATUS_APPROVED:
            raise CooperativeError(409, "settlement_approved_immutable", "Il piano è approvato: il socio riceve il saldo.",
                                   plan_id=plan.id)
        kg = _contributed_kg(member, campaign)
        if kg <= 0:
            raise CooperativeError(409, "no_contributions", "Il socio non ha conferimenti nella campagna.",
                                   member_number=member.number)
        if basis == MS.BASIS_PER_KG:
            amount = quantize(kg * rate)
            if amount <= 0:
                raise CooperativeError(400, "invalid_value", "L'acconto è maggiore di zero.", field="rate_per_kg")
        mode = current.member_price_vat_mode
        check_vat_mode(member, campaign, mode)
        estimate, errors = member_estimate(plan, member) if plan is not None else (None, [])
        before = live_advances(member, campaign)
        warnings, limit = [], None
        if errors and estimate is not None:
            warnings.append({"code": "estimate_partial", "severity": "info", "estimate": text(estimate),
                             "errors": sorted({error["code"] for error in errors}), "intake_ids": [e["intake_id"] for e in errors]})
        if estimate is None:
            # M-5: nothing to estimate on (no plan, or none of the contributions valued): a confirmation
            warnings.append({"code": "advance_without_estimate", "severity": "warning", "confirm": True,
                             "plan_id": plan.id if plan is not None else None, "amount": text(amount), "advances": text(before),
                             "errors": sorted({error["code"] for error in errors})})
        else:
            limit = quantize(estimate * Decimal(current.advance_max_ratio))
            if before + amount > limit:
                warnings.append({"code": "advance_exceeds_estimate", "severity": "warning", "confirm": True,
                                 "estimate": text(estimate), "ratio": str(current.advance_max_ratio), "limit": text(limit),
                                 "advances": text(before), "amount": text(amount)})
        codes, reason = _confirm(data, warnings)
        settlement = MemberSettlement.objects.create(
            member=member, campaign=campaign, kind=MS.KIND_ADVANCE, plan=plan, basis=basis, rate_per_kg=rate,
            kg=kg if basis == MS.BASIS_PER_KG else None, amount=amount, estimate_value=estimate, vat_mode=mode,
            due_on=due_on, warnings=warnings, acknowledged=codes, confirmation_reason=reason, created_by=user_or_none(actor),
        )
        audit("cooperative.advance_recorded", {**settlement_snapshot(settlement), "member_number": member.number,
                                               "advances_before": text(before), "limit": text(limit),
                                               "warnings": [warning["code"] for warning in warnings]},
              actor=actor, target=settlement)
        publish(actor, member_id=member.id, settlement_id=settlement.id)
    return settlement, warnings


# --- the VAT of the operations on the member's behalf (domain review B-1, A-1, M-1, M-3, B-3) ------------------


def parse_member_rate(value):
    """``member_vat_rate`` of a body: the product's rate (percent, above 0, 2 decimals) or None; 400
    ``invalid_decimal`` for anything else (checked before the payment: a typo is not a missing datum)."""
    return parse_decimal(value, "member_vat_rate", places=2, minimum=ZERO, maximum=Decimal("100"), required=False,
                         exclusive_minimum=True)


def nature_of(settlement) -> str:
    """``service`` for the cash of a ristorno on the services basis (a reduction of the price of the services
    the member bought, never an invoice on its behalf: domain review A-2), else ``contribution``."""
    if settlement.kind == MS.KIND_RISTORNO and settlement.ristorno_allocation_id:
        if settlement.ristorno_allocation.ristorno.basis == Ristorno.BASIS_SERVICES:
            return SERVICE
    return CONTRIBUTION


def member_rate(customer, day, *, given=None, current=None):
    """``(rate, warnings, error)`` of an operation of the member ``customer`` on ``day`` (module doc): ``rate``
    a Decimal (0 for a private person: no VAT, no invoice), None with ``error`` ``{code, ...}`` when it cannot
    be resolved now (a datum to complete: the payment goes on, the invoice waits)."""
    from .einvoicing.common import EInvoiceError
    from .einvoicing.drafts import compensation_rate

    current = current or policy()
    regime = customer.vat_regime
    if regime == Customer.VAT_REGIME_PRIVATE:
        return ZERO, [], None
    if regime == Customer.VAT_REGIME_FLAT_RATE:
        # B-3: refused (the nature N2.2 of a flat-rate member is to be verified with the commercialista)
        return None, [], {"code": "member_flat_rate_unsupported", "vat_regime": regime}
    if regime not in (*COMPENSATION_REGIMES, Customer.VAT_REGIME_ORDINARY):
        return None, [], {"code": "member_vat_regime_unknown", "vat_regime": regime}
    warnings = []
    if regime == Customer.VAT_REGIME_AGRI_SPECIAL and current.cooperative_vat_regime == AdminPolicy.COOP_VAT_UNKNOWN:
        warnings.append({"code": "cooperative_vat_regime_unknown", "severity": "warning"})
    # A-1: the exempt member always at the compensation rate (cc. 1 and 6); the member in the special regime
    # only towards a cooperative in the special regime
    compensation = regime == Customer.VAT_REGIME_AGRI_EXEMPT or (
        regime == Customer.VAT_REGIME_AGRI_SPECIAL and current.cooperative_vat_regime != AdminPolicy.COOP_VAT_ORDINARY)
    if compensation:
        try:
            return compensation_rate(day, thresholds.AGRI_COMPENSATION_OLIVES), warnings, None
        except EInvoiceError as exc:
            return None, warnings, {"code": exc.code, **exc.extra}
    if given is None:
        return None, warnings, {"code": "vat_rate_required", "field": "member_vat_rate"}
    warnings.append({"code": "vat_rate_unverified", "severity": "info", "vat_rate": text(given)})
    if regime == Customer.VAT_REGIME_ORDINARY:
        # M-3: is the operation of an ordinary member effected at the payment (art. 34 c. 11)? To be verified
        warnings.append({"code": "member_ordinary_effettuazione_unverified", "severity": "info"})
    return Decimal(given).quantize(CENT), warnings, None


def vat_terms(settlement, *, day=None, given=None, current=None) -> dict:
    """``{rate, taxable, payable, frozen, pending, warnings, error}`` of a settlement: its frozen VAT, else
    the one of ``day`` (default today) previewed (module doc). ``payable`` is what the cooperative owes;
    without a rate (``pending``) the amount itself, no VAT added."""
    from .einvoicing.amounts import scorporo, vat_on

    amount = quantize(settlement.amount)
    if settlement.vat_rate is not None:
        return {"rate": Decimal(settlement.vat_rate), "taxable": quantize(settlement.taxable_amount),
                "payable": quantize(settlement.payable_amount), "frozen": True, "pending": False, "warnings": [], "error": None}
    result = {"frozen": False, "pending": False, "warnings": [], "error": None}
    if amount <= 0 or nature_of(settlement) == SERVICE:
        # a member's debt, or a reduction of the price of the services: no VAT on the member's behalf
        return {**result, "rate": None, "taxable": amount, "payable": amount}
    rate, warnings, error = member_rate(settlement.member.customer, day or timezone.localdate(), given=given, current=current)
    if rate is None:
        return {**result, "rate": None, "taxable": amount if settlement.vat_mode == MEMBER_PRICE_NET else None,
                "payable": amount, "pending": True, "warnings": warnings, "error": error}
    if settlement.vat_mode == MEMBER_PRICE_GROSS:
        taxable, payable = scorporo(amount, rate)[0], amount
    else:
        taxable, payable = amount, amount + vat_on(amount, rate)
    return {**result, "rate": rate, "taxable": taxable, "payable": payable, "warnings": warnings}


def freeze_vat(settlement, terms):
    """The rate resolved at a payment written on the (locked) settlement, once."""
    if settlement.vat_rate is not None or terms["rate"] is None:
        return False
    settlement.vat_rate, settlement.taxable_amount, settlement.payable_amount = terms["rate"], terms["taxable"], terms["payable"]
    settlement.save(update_fields=["vat_rate", "taxable_amount", "payable_amount"])
    return True


def paid_of(settlement) -> Decimal:
    total = settlement.allocations.filter(payment__voided_at__isnull=True).aggregate(total=Sum("amount"))["total"]
    return quantize(total or ZERO)


def _first_delivery(settlement):
    first = (OliveIntake.objects.filter(supplier_id=settlement.member.customer_id, campaign_id=settlement.campaign_id,
                                        kind=OliveIntake.KIND_CONTRIBUTION, voided_at__isnull=True)
             .aggregate(first=Min("received_at"))["first"])
    return local_day(first) if first else None


def _terms_warning(settlement, current, today):
    """``member_payment_terms_198`` (info, to be verified): due beyond the legal days from the first
    contribution of the campaign."""
    from .purchases import legal_terms_days

    if settlement.kind == MS.KIND_RISTORNO:
        return None
    delivered = _first_delivery(settlement)
    if delivered is None:
        return None
    try:
        days = legal_terms_days(olives=True, on=delivered, policy=current)
    except PurchaseError:  # threshold_missing
        return None
    limit = delivered + timedelta(days=days)
    if settlement.due_on <= limit:
        return None
    return {"code": "member_payment_terms_198", "severity": "info", "delivered_on": delivered.isoformat(), "terms_days": days,
            "limit_date": limit.isoformat(), "due_on": settlement.due_on.isoformat()}


def invoices_missing(settlement, current, today) -> list:
    """``MEMBER_INVOICE_MISSING`` for every live payment of the settlement without its invoice
    ``INVOICE_ISSUE_DAYS`` after it (domain review B-2): the member's own (``member_issues``) or the one on
    its behalf (``cooperative_issues``, a payment recorded with ``member_invoice_not_created``). Never for
    a private person nor a ristorno of the services (its TD04 is made by hand)."""
    if settlement.amount <= 0 or nature_of(settlement) == SERVICE:
        return []
    if settlement.member.customer.vat_regime == Customer.VAT_REGIME_PRIVATE:
        return []
    rows = settlement.allocations.filter(payment__voided_at__isnull=True).select_related("payment").order_by("payment__paid_on", "id")
    if current.member_invoice_mode == AdminPolicy.MEMBER_INVOICE_MEMBER:
        rows = rows.filter(member_document__isnull=True)
    else:
        rows = rows.exclude(pk__in=EInvoiceLine.objects.filter(member_allocation__member_settlement=settlement)
                            .exclude(einvoice__status=EInvoice.STATUS_DISCARDED).values("member_allocation_id"))
    warnings = []
    for row in rows:
        paid_on = row.payment.paid_on
        try:
            days = int(thresholds.value(thresholds.INVOICE_ISSUE_DAYS, on=paid_on))
        except thresholds.ThresholdMissing:
            days = 12
        since = paid_on + timedelta(days=days)
        if today > since:
            warnings.append({"code": "MEMBER_INVOICE_MISSING", "severity": "warning", "supplier_payment_id": row.payment_id,
                             "paid_on": paid_on.isoformat(), "since": since.isoformat()})
    return warnings


def member_payable(settlement, *, current=None, today=None, given=None, day=None):
    """The payable of a member's settlement in the shape of ``purchases.payable_of`` (``kind``
    ``member_settlement``; ``amount`` what the cooperative owes, the VAT on the member's behalf included,
    ``settled_value`` the amount as deliberated), or None when voided. ``given``/``day``: the product's rate
    and the day of the payment being recorded (the VAT previewed with them)."""
    if settlement.voided_at is not None:
        return None
    current = current or policy()
    today = today or timezone.localdate()
    terms = vat_terms(settlement, day=day or today, given=given, current=current)
    paid = paid_of(settlement)
    amount = terms["payable"]
    residual = quantize(amount - paid)
    warnings = list(settlement.warnings or [])
    if terms["pending"]:
        warnings.append({"code": "member_vat_rate_pending", "severity": "warning", "reason": (terms["error"] or {}).get("code")})
    for extra in (_terms_warning(settlement, current, today),):
        if extra:
            warnings.append(extra)
    warnings.extend(invoices_missing(settlement, current, today))
    if amount < 0:
        state = "debit"
    elif residual <= 0:
        state = "settled"
    elif today > settlement.due_on:
        state = "overdue"
    else:
        state = "open"
    return {"kind": "member_settlement", "id": settlement.id, "supplier_id": settlement.member.customer_id,
            "settlement_kind": settlement.kind, "member_id": settlement.member_id, "member_number": settlement.member.number,
            "amount": text(amount), "paid": text(paid), "residual": text(max(residual, ZERO)),
            "settled_value": text(settlement.amount), "taxable_amount": text(terms["taxable"]), "vat_rate": text(terms["rate"]),
            "vat_mode": settlement.vat_mode, "vat_frozen": terms["frozen"], "vat_pending": terms["pending"],
            "nature": nature_of(settlement), "vat_regime": settlement.member.customer.vat_regime,
            "delivered_on": None, "amount_fixed_on": None, "base_date": settlement.due_on.isoformat(), "terms_days": None,
            "due_date": settlement.due_on.isoformat(), "state": state, "warnings": warnings}


def void_settlement(settlement_id, data, *, actor):
    """Void an unpaid advance with a reason (a balance or a ristorno follows its approved plan: 409
    ``settlement_approved_immutable``)."""
    data = data if isinstance(data, dict) else {}
    reason = reason_text(data.get("reason"), minimum=3)
    require_mode()
    from .cooperative import _locked_member

    with transaction.atomic():
        member_id = MemberSettlement.objects.filter(pk=settlement_id).values_list("member_id", flat=True).first()
        if member_id is None:
            raise CooperativeError(404, "not_found", "Liquidazione non trovata.")
        member = _locked_member(member_id)
        settlement = MemberSettlement.objects.select_for_update(of=("self",)).get(pk=settlement_id)
        if settlement.voided_at is not None:
            raise CooperativeError(409, "settlement_voided", "La liquidazione è già stornata.", settlement_id=settlement.id)
        if settlement.kind != MS.KIND_ADVANCE or (settlement.plan_id and settlement.plan.status == P.STATUS_APPROVED):
            # a balance, a ristorno, an advance of an approved plan (it is in the member's balance already)
            raise CooperativeError(409, "settlement_approved_immutable", "Il saldo, il ristorno e gli acconti di un piano "
                                   "approvato non si stornano: si corregge con una rettifica.", settlement_id=settlement.id)
        if regular_plan(settlement.campaign) is not None and regular_plan(settlement.campaign).status == P.STATUS_APPROVED:
            raise CooperativeError(409, "settlement_approved_immutable", "Il piano della campagna è approvato: l'acconto è "
                                   "nel saldo del socio.", settlement_id=settlement.id)
        if paid_of(settlement) > 0:
            raise CooperativeError(409, "settlement_paid", "L'acconto ha pagamenti: storna prima i pagamenti.",
                                   settlement_id=settlement.id)
        before = settlement_snapshot(settlement)
        settlement.voided_at, settlement.voided_by, settlement.void_reason = timezone.now(), user_or_none(actor), reason
        settlement.save(update_fields=["voided_at", "voided_by", "void_reason"])
        audit("cooperative.settlement_voided", {**settlement_snapshot(settlement), "member_number": member.number,
                                                "reason": reason}, actor=actor, target=settlement, before=before)
        publish(actor, member_id=member.id, settlement_id=settlement.id)
    return settlement


def link_member_invoice(settlement_id, data, *, actor):
    """The member's own invoice (``member_issues``) of the payments of a settlement: a supplier's document of
    the member, linked to the payment ``supplier_payment_id`` or to every live payment without one
    (domain review B-2: each payment is an operation)."""
    data = data if isinstance(data, dict) else {}
    document_id = parse_id(data.get("document_id"), "document_id")
    payment_id = parse_id(data.get("supplier_payment_id"), "supplier_payment_id", required=False)
    require_mode()
    from .cooperative import _locked_member

    with transaction.atomic():
        member_id = MemberSettlement.objects.filter(pk=settlement_id).values_list("member_id", flat=True).first()
        if member_id is None:
            raise CooperativeError(404, "not_found", "Liquidazione non trovata.")
        member = _locked_member(member_id)
        settlement = MemberSettlement.objects.select_for_update(of=("self",)).get(pk=settlement_id)
        document = PurchaseDocument.objects.filter(pk=document_id, supplier_id=member.customer_id, voided_at__isnull=True).first()
        if document is None:
            raise CooperativeError(400, "invalid_document", "Documento del socio non trovato, o annullato.", field="document_id")
        rows = settlement.allocations.select_for_update(of=("self",)).filter(payment__voided_at__isnull=True).order_by("id")
        rows = rows.filter(payment_id=payment_id) if payment_id is not None else rows.filter(member_document__isnull=True)
        linked = [row.payment_id for row in rows]
        if payment_id is not None and not linked:
            raise CooperativeError(400, "invalid_payment", "Pagamento della liquidazione non trovato.", field="supplier_payment_id")
        SupplierPaymentAllocation.objects.filter(pk__in=[row.pk for row in rows]).update(member_document=document)
        settlement.member_document = document
        settlement.save(update_fields=["member_document"])
        audit("cooperative.member_invoice_linked", {"settlement_id": settlement.id, "member_id": member.id,
                                                    "member_number": member.number, "document_id": document.id,
                                                    "supplier_payment_ids": linked},
              actor=actor, target=settlement)
        publish(actor, member_id=member.id, settlement_id=settlement.id)
    return settlement


def pay_settlement(settlement_id, data, *, actor):
    """``POST /cooperative/settlements/{id}/pay/``: a ``SupplierPayment`` of this settlement (its residual
    by default, the VAT on the member's behalf included): ``(payment, warnings)``."""
    from . import purchases

    data = data if isinstance(data, dict) else {}
    settlement = MemberSettlement.objects.select_related("member__customer").filter(pk=settlement_id).first()
    if settlement is None:
        raise CooperativeError(404, "not_found", "Liquidazione non trovata.")
    amount = data.get("amount")
    if amount in (None, ""):
        given = parse_member_rate(data.get("member_vat_rate"))
        day = parse_day(data.get("paid_on"), "paid_on", default=timezone.localdate())
        payable = member_payable(settlement, given=given, day=day)
        amount = payable["residual"] if payable else "0"
    body = {**data, "supplier_id": settlement.member.customer_id, "amount": amount,
            "allocations": [{"member_settlement_id": settlement.id, "amount": amount}]}
    return purchases.record_supplier_payment(body, actor=actor)


# --- the payment hooks (services.purchases) ------------------------------------------------------------------


def allocation_target(entry_kind):
    return entry_kind == "member_settlement"


def check_payable(settlement, supplier):
    """The checks of an allocation to a member's settlement (the settlement locked)."""
    if settlement.member.customer_id != supplier.id:
        raise CooperativeError(400, "invalid_allocation", "Imputazione non di questo fornitore.",
                               member_settlement_id=settlement.id)
    if settlement.voided_at is not None:
        raise CooperativeError(409, "settlement_voided", "La liquidazione è stornata.", member_settlement_id=settlement.id)
    if settlement.amount <= 0:
        raise CooperativeError(409, "settlement_negative", "Il saldo è a debito del socio: non si paga.",
                               member_settlement_id=settlement.id)
    require_mode()


def check_intake_voidable(intake):
    """services.purchases' void of an intake (the supplier locked): a contribution valued by an approved plan,
    or of a member with live advances in its campaign, stays (code review A1: its advance would drop out of
    the balance, and no adjustment would take its value back): 409 ``intake_settled``."""
    if intake.kind != OliveIntake.KIND_CONTRIBUTION:
        return
    plans = sorted(set(SettlementLine.objects.filter(intake=intake, plan__status=P.STATUS_APPROVED).values_list("plan_id", flat=True)))
    advances = sorted(MemberSettlement.objects.filter(member__customer_id=intake.supplier_id, campaign_id=intake.campaign_id,
                                                      kind=MS.KIND_ADVANCE, voided_at__isnull=True).values_list("id", flat=True))
    if plans or advances:
        raise CooperativeError(409, "intake_settled", "Il conferimento è già liquidato (piano approvato) o il socio ha "
                               "acconti nella campagna: stornali prima, o correggi con una rettifica.", intake_id=intake.id,
                               plan_ids=plans, settlement_ids=advances)


def _invoice_body(payment, given):
    body = {"source": EInvoice.SOURCE_MEMBER_SETTLEMENT, "supplier_payment_id": payment.id,
            "member_vat_rate": str(given) if given is not None else None, "issued_on": payment.paid_on.isoformat()}
    if EInvoiceSeries.objects.filter(code=MEMBER_SERIES, is_active=True, self_invoice=True).exists():
        body["series"] = MEMBER_SERIES
    return body


def _draft_of(payment, given, *, actor):
    """The draft on the member's behalf of ``payment`` (its settlements' VAT frozen): ``(einvoice,
    warnings)``; its refusals as the cooperative's errors."""
    from .einvoicing import drafts
    from .einvoicing.common import EInvoiceError

    try:
        with transaction.atomic():
            einvoice, warnings = drafts.create(_invoice_body(payment, given), actor=actor)
    except EInvoiceError as exc:
        raise CooperativeError(exc.status, exc.code, str(exc), **exc.extra) from None
    result = [{"code": "member_invoice_draft", "severity": "info", "einvoice_id": einvoice.id}, *warnings]
    # M-6: one series for every member (art. 34 c. 7): a series per member is a question for the commercialista
    result.append({"code": "member_series_unverified", "severity": "info", "series": einvoice.series.code})
    return einvoice, result


def _resolve(allocations, payment, given, current):
    """The settlements of ``allocations`` (locked by the caller) with their VAT frozen when it resolves on the
    payment's day: the warnings of the resolution, once each."""
    warnings, seen = [], set()
    for row in allocations:
        settlement = row.member_settlement
        if nature_of(settlement) == SERVICE:
            continue
        terms = vat_terms(settlement, day=payment.paid_on, given=given, current=current)
        freeze_vat(settlement, terms)
        for warning in terms["warnings"]:
            if warning["code"] not in seen:
                seen.add(warning["code"])
                warnings.append(warning)
    return warnings


def on_member_payment(payment, allocations, data, *, actor):
    """services.purchases.record_supplier_payment, in its transaction (the settlements locked by its plan):
    the allocations to members' settlements (``SupplierPaymentAllocation`` rows), their VAT frozen and the
    invoice on the member's behalf. Returns the warnings; an unverified datum never refuses the payment
    (domain review M-2: ``member_invoice_not_created {reason}``)."""
    allocations = [row for row in allocations if row.member_settlement_id]
    if not allocations:
        return []
    current = policy()
    given = parse_member_rate(data.get("member_vat_rate"))
    result = []
    goods = []
    for row in allocations:
        if nature_of(row.member_settlement) == SERVICE:
            # A-2: a price reduction of the services: no invoice on the member's behalf, a TD04 by hand
            result.append({"code": "ristorno_service_credit_note", "severity": "warning", "member_settlement_id":
                           row.member_settlement_id, "amount": text(row.amount),
                           "proposal": "nota di variazione TD04 sulle fatture dei servizi (da verificare)"})
        else:
            goods.append(row)
    result.extend(_resolve(goods, payment, given, current))
    if any(row.member_settlement.kind == MS.KIND_RISTORNO for row in goods):
        result.append({"code": "ristorno_vat_unverified", "severity": "info"})
    if not goods:
        return result
    if current.member_invoice_mode != AdminPolicy.MEMBER_INVOICE_COOPERATIVE:
        return [*result, {"code": "member_invoice_expected", "severity": "info", "supplier_payment_id": payment.id}]
    if payment.supplier.vat_regime == Customer.VAT_REGIME_PRIVATE:
        return [*result, {"code": "member_invoice_not_due", "severity": "info", "vat_regime": payment.supplier.vat_regime}]
    try:
        _einvoice, warnings = _draft_of(payment, given, actor=actor)
    except PurchaseError as exc:
        return [*result, {"code": "member_invoice_not_created", "severity": "warning", "reason": exc.code,
                          "supplier_payment_id": payment.id,
                          **{key: value for key, value in exc.extra.items() if key in ("threshold", "vat_regime", "field")}}]
    return [*result, *warnings]


def create_payment_invoice(payment_id, data, *, actor):
    """``POST /cooperative/payments/{id}/member-invoice/`` ``{member_vat_rate?}`` (domain review M-2): the
    invoice on the member's behalf of a payment recorded without it (``member_invoice_not_created``). Its
    refusals are the draft's 409 (``compensation_rate_missing``, ``member_vat_regime_unknown``,
    ``vat_rate_required``, ``member_flat_rate_unsupported``), 409 ``already_invoiced``, ``payment_voided``,
    ``member_invoice_mode_member``, ``member_invoice_not_due``. ``(einvoice, warnings)``."""
    data = data if isinstance(data, dict) else {}
    current = require_mode()
    given = parse_member_rate(data.get("member_vat_rate"))
    if current.member_invoice_mode != AdminPolicy.MEMBER_INVOICE_COOPERATIVE:
        raise CooperativeError(409, "member_invoice_mode_member", "Con la politica «il socio fattura» la fattura è del socio.")
    supplier_id = SupplierPayment.objects.filter(pk=payment_id).values_list("supplier_id", flat=True).first()
    if supplier_id is None:
        raise CooperativeError(404, "not_found", "Pagamento non trovato.")
    with transaction.atomic():
        # §1.4: the customer, the payment, its settlements by id; the draft is new
        customer = credits.lock_customer(supplier_id)
        payment = SupplierPayment.objects.select_for_update(of=("self",)).select_related("supplier").get(pk=payment_id)
        if payment.voided_at is not None:
            raise CooperativeError(409, "payment_voided", "Il pagamento è stornato.", supplier_payment_id=payment.id)
        if customer.vat_regime == Customer.VAT_REGIME_PRIVATE:
            raise CooperativeError(409, "member_invoice_not_due", "Socio privato: nessuna fattura.", supplier_payment_id=payment.id)
        rows = list(payment.allocations.filter(member_settlement__isnull=False).order_by("id"))
        if not rows:
            raise CooperativeError(400, "lines_required", "Il pagamento non paga liquidazioni di soci.",
                                   supplier_payment_id=payment.id)
        busy = (EInvoiceLine.objects.filter(member_allocation__in=rows).exclude(einvoice__status=EInvoice.STATUS_DISCARDED)
                .values_list("einvoice_id", flat=True).first())
        if busy is not None:
            raise CooperativeError(409, "already_invoiced", "Il pagamento ha già la sua fattura per conto del socio.",
                                   einvoice_id=busy, supplier_payment_id=payment.id)
        settlements = {row.id: row for row in MemberSettlement.objects.select_for_update(of=("self",)).select_related(
            "member__customer", "ristorno_allocation__ristorno").filter(pk__in=[row.member_settlement_id for row in rows]).order_by("id")}
        for row in rows:
            row.member_settlement = settlements[row.member_settlement_id]
        warnings = _resolve(rows, payment, given, current)
        einvoice, created = _draft_of(payment, given, actor=actor)
        audit("cooperative.member_invoice_created", {"supplier_payment_id": payment.id, "einvoice_id": einvoice.id,
                                                     "member_settlement_ids": sorted(settlements),
                                                     "member_number": settlements[rows[0].member_settlement_id].member.number,
                                                     "total_amount": text(einvoice.total_amount)},
              actor=actor, target=payment)
        publish(actor, supplier_payment_id=payment.id, einvoice_id=einvoice.id)
    return einvoice, [*warnings, *created]


def member_invoice_lines(einvoice, data):
    """The lines of an invoice on a member's behalf (``drafts._build_source``): one per allocation of the
    payment ``supplier_payment_id`` to a member's settlement of the goods (module doc), the payment VAT
    included. A draft's refresh never locks the payment (code review A3: the void of the payment holds it
    and waits for the draft): it reads it."""
    from .einvoicing.drafts import compensation_rate
    from .einvoicing.parties import latin

    existing = None
    if einvoice.pk is not None:
        existing = list(einvoice.lines.exclude(member_allocation__isnull=True).values_list("member_allocation_id", flat=True))
    if existing:
        payment_id = SupplierPaymentAllocation.objects.filter(pk=existing[0]).values_list("payment_id", flat=True).first()
    else:
        payment_id = parse_id(data.get("supplier_payment_id"), "supplier_payment_id")
    payments = SupplierPayment.objects.select_related("supplier", "campaign").filter(pk=payment_id)
    payment = (payments if einvoice.pk is not None else payments.select_for_update(of=("self",))).first()
    if payment is None:
        raise CooperativeError(400, "invalid_payment", "Pagamento non trovato.", field="supplier_payment_id")
    if payment.voided_at is not None:
        raise CooperativeError(409, "payment_voided", "Il pagamento è stornato.", supplier_payment_id=payment.id)
    allocations = [row for row in payment.allocations.filter(member_settlement__isnull=False)
                   .select_related("member_settlement__member", "member_settlement__campaign",
                                   "member_settlement__ristorno_allocation__ristorno").order_by("id")
                   if nature_of(row.member_settlement) != SERVICE]
    if not allocations:
        raise CooperativeError(400, "lines_required", "Il pagamento non paga liquidazioni di soci (un ristorno dei servizi "
                               "si rettifica con una nota di variazione).", supplier_payment_id=payment.id)
    customer = payment.supplier
    member = getattr(customer, "member", None)
    if member is None:
        raise CooperativeError(409, "not_a_member", "Il fornitore non è socio.", customer_id=customer.id)
    day = payment.paid_on
    given = parse_member_rate(data.get("member_vat_rate"))
    other = []
    if customer.vat_regime == Customer.VAT_REGIME_AGRI_SPECIAL:
        # M-1: ALI-COMP on every line of a member in the special regime (AdE guide v1.10 p. 41)
        other = [{"type": "ALI-COMP", "text": "Aliquota di compensazione",
                  "number": str(compensation_rate(day, thresholds.AGRI_COMPENSATION_OLIVES))}]
    lines = []
    for allocation in allocations:
        busy = (EInvoiceLine.objects.filter(member_allocation=allocation).exclude(einvoice__status=EInvoice.STATUS_DISCARDED)
                .exclude(einvoice_id=einvoice.pk).select_related("einvoice").first())
        if busy is not None:
            raise CooperativeError(409, "already_invoiced", "Il pagamento è già in una fattura per conto del socio.",
                                   einvoice_id=busy.einvoice_id, einvoice_status=busy.einvoice.status)
        settlement = allocation.member_settlement
        terms = vat_terms(settlement, day=day, given=given)
        if terms["error"] is not None:
            error = dict(terms["error"])
            code = error.pop("code")
            raise CooperativeError(400 if code == "vat_rate_required" else 409, code,
                                   "La fattura per conto del socio non si può fare: completa il dato.", **error)
        if not terms["rate"]:
            raise CooperativeError(409, "member_invoice_not_due", "Socio privato: nessuna fattura per suo conto.",
                                   customer_id=customer.id)
        description = (f"Conferimento di olive, campagna {settlement.campaign.label}: {KIND_TEXT[settlement.kind]} "
                       f"(socio n. {member.number}, versamento del {day.strftime('%d/%m/%Y')})")
        amount = quantize(allocation.amount)
        lines.append(EInvoiceLine(
            kind=EInvoiceLine.KIND_MEMBER_SETTLEMENT, description=latin(description, 1000), quantity=None, unit_of_measure="",
            unit_price=None, total_price=ZERO, amount_gross=amount, vat_rate=terms["rate"], vat_nature="",
            member_allocation=allocation, other_data=list(other),
        ))
    einvoice.customer = customer
    # the payment includes the VAT (B-1): the invoice totals the payment and takes its VAT out
    einvoice.prices_include_vat = True
    return lines


def payment_invoice_ids(payment_id) -> list:
    """The e-invoices on the members' behalf of a payment, not discarded, by id."""
    return sorted(set(EInvoiceLine.objects.filter(member_allocation__payment_id=payment_id)
                      .exclude(einvoice__status=EInvoice.STATUS_DISCARDED).values_list("einvoice_id", flat=True)))


def lock_payment_invoices(payment_id) -> list:
    """services.purchases.void_supplier_payment, before the customer: the payment's e-invoices on the
    members' behalf locked by id (the generation takes the draft's row and then the customer, §1.4; the
    void took the customer, the payment and then the draft, and the two went in deadlock: code review A3,
    B5). Returns their ids."""
    ids = payment_invoice_ids(payment_id)
    if ids:
        list(EInvoice.objects.select_for_update(of=("self",)).filter(pk__in=ids).order_by("id").values_list("id", flat=True))
    return ids


def on_payment_voided(payment, *, actor, locked=()):
    """services.purchases.void_supplier_payment (its e-invoices on the members' behalf locked first, then the
    customer and the payment): the payment of a member's settlement needs ``cooperative.settlement`` (403);
    its drafts are deleted, their status read under the lock (code review M1); a generated one refuses the
    void (409 ``payment_invoiced``: a credit note first); an e-invoice born after the locks a 409 to retry
    (``payment_changed``)."""
    from ..permissions import has_capability

    if not payment.allocations.filter(member_settlement__isnull=False).exists():
        return
    if not has_capability(actor, "cooperative.settlement"):
        raise CooperativeError(403, "permission_denied", "Il pagamento liquida un socio: serve la liquidazione della "
                               "cooperativa.", capability="cooperative.settlement")
    ids = payment_invoice_ids(payment.id)
    if set(ids) - set(locked):
        raise CooperativeError(409, "payment_changed", "Il pagamento ha una fattura per conto del socio appena creata: riprova.",
                               supplier_payment_id=payment.id)
    invoices = list(EInvoice.objects.select_for_update(of=("self",)).filter(pk__in=ids).order_by("id"))
    issued = [row for row in invoices if row.status not in (EInvoice.STATUS_DRAFT, EInvoice.STATUS_DISCARDED)]
    if issued:
        raise CooperativeError(409, "payment_invoiced", "Il pagamento è in una fattura per conto del socio già generata: "
                               "emetti prima la nota di credito.", einvoice_id=issued[0].id, einvoice_status=issued[0].status)
    from .einvoicing import drafts
    from .einvoicing.common import EInvoiceError

    for einvoice in invoices:
        if einvoice.status != EInvoice.STATUS_DRAFT:
            continue
        try:
            drafts.delete(einvoice.id, actor=actor)
        except EInvoiceError as exc:
            raise CooperativeError(409, "payment_invoiced", "La fattura per conto del socio non è più una bozza.",
                                   einvoice_id=einvoice.id, einvoice_status=exc.extra.get("status")) from None


# --- ristorni ------------------------------------------------------------------------------------------------


def ristorno_snapshot(ristorno) -> dict:
    return {"ristorno_id": ristorno.id, "campaign": ristorno.campaign.label, "resolution_date": ristorno.resolution_date.isoformat(),
            "total_amount": text(ristorno.total_amount), "basis": ristorno.basis, "capital_percent": text(ristorno.capital_percent),
            "status": ristorno.status}


def legal_note(day) -> str | None:
    """The deduction's reference in force on ``day`` (C-10)."""
    from .einvoicing import tables

    return tables.legal_reference(tables.COOP_RISTORNI_DEDUCTION, day)


def ristorno_legal_note(ristorno, current=None) -> str | None:
    """The deduction's reference of a ristorno by the financial year it belongs to (domain review B-1: the
    start of the cooperative's year, ``social_year_start_month``, that holds the campaign's start), never by
    the date of the resolution. Which year the TU of 2027 starts from (its transitional rules were not read)
    is to be verified."""
    from .cooperative import social_year

    start, _end = social_year(ristorno.campaign.start_date, current)
    return legal_note(start)


def create_ristorno(data, *, actor):
    data = data if isinstance(data, dict) else {}
    require_mode()
    campaign = campaign_of(data.get("campaign_id"))
    resolution_date = parse_day(data.get("resolution_date"), "resolution_date")
    resolution_ref = parse_text(data.get("resolution_ref"), "resolution_ref", max_length=120, required=True)
    total = parse_amount(data.get("total_amount"), "total_amount")
    basis = parse_choice(data.get("basis"), "basis", Ristorno.BASIS_CHOICES, default=Ristorno.BASIS_VALUE)
    capital = parse_decimal(data.get("capital_percent"), "capital_percent", places=2, minimum=ZERO, maximum=Decimal("100"),
                            required=False) or ZERO
    notes = parse_text(data.get("notes"), "notes")
    with transaction.atomic():
        ristorno = Ristorno.objects.create(campaign=campaign, resolution_date=resolution_date, resolution_ref=resolution_ref,
                                           total_amount=total, basis=basis, capital_percent=capital, notes=notes,
                                           created_by=user_or_none(actor))
        audit("cooperative.ristorno_created", ristorno_snapshot(ristorno), actor=actor, target=ristorno)
        publish(actor, ristorno_id=ristorno.id)
    return ristorno


def _draft_ristorno(ristorno_id):
    ristorno = Ristorno.objects.select_for_update(of=("self",)).select_related("campaign").filter(pk=ristorno_id).first()
    if ristorno is None:
        raise CooperativeError(404, "not_found", "Ristorno non trovato.")
    if ristorno.status != Ristorno.STATUS_DRAFT:
        raise CooperativeError(409, "settlement_approved_immutable", "Il ristorno è approvato.", ristorno_id=ristorno.id)
    return ristorno


def eligible(member, campaign) -> bool:
    """A member active at some time of the campaign (ristorno_member_not_eligible otherwise)."""
    return member.admission_date <= campaign.end_date and (member.exit_date is None or member.exit_date > campaign.start_date)


def _services_values(campaign, members):
    from . import pricing

    vat, catalog, config = pricing.VatContext(eager=True), pricing.PriceCatalog(), AppConfiguration.get_current()
    by_customer = {member.customer_id: member.id for member in members}
    values = {}
    tickets = (QueueTicket.objects.filter(campaign=campaign, customer_id__in=list(by_customer), account=QueueTicket.ACCOUNT_THIRD_PARTY,
                                          charges_closed_at__isnull=False)
               .select_related("campaign", "customer").prefetch_related("weighings", "charges__item"))
    for ticket in tickets:
        # domain review B-5: the services are split on their taxable, never on the gross
        total = pricing.taxable_total(ticket, vat=vat, catalog=catalog, config=config)
        if total:
            member_id = by_customer[ticket.customer_id]
            values[member_id] = values.get(member_id, ZERO) + Decimal(total)
    return values


def bases(ristorno, members) -> dict:
    """``{member id: basis}`` of the members by the ristorno's basis (value, kg, services)."""
    campaign = ristorno.campaign
    if ristorno.basis == Ristorno.BASIS_VALUE:
        return {key: value for key, value in approved_values(campaign).items() if value > 0}
    if ristorno.basis == Ristorno.BASIS_KG:
        from .cooperative import contributed

        by_customer = {member.customer_id: member.id for member in members}
        return {by_customer[customer]: Decimal(kg) for customer, kg in contributed(campaign=campaign).items()
                if customer in by_customer and kg > 0}
    return _services_values(campaign, members)


def split(total, weights) -> dict:
    """``total`` split by ``weights`` (``{key: weight}``) at the cent, the remaining cents to the largest
    remainders (ties by key): the parts always sum to ``total``."""
    whole = sum(weights.values(), ZERO)
    if whole <= 0:
        return {}
    parts, remainders = {}, []
    for key in sorted(weights):
        raw = Decimal(total) * Decimal(weights[key]) / whole
        part = raw.quantize(CENT, rounding=ROUND_DOWN)
        parts[key] = part
        remainders.append((raw - part, key))
    cents = int(((Decimal(total) - sum(parts.values(), ZERO)) / CENT).to_integral_value(rounding=ROUND_HALF_UP))
    for _remainder, key in sorted(remainders, key=lambda item: (-item[0], item[1]))[:max(cents, 0)]:
        parts[key] += CENT
    return {key: part for key, part in parts.items() if part > 0}


def _capital_part(amount, percent):
    return quantize(Decimal(amount) * Decimal(percent) / 100)


def allocate_ristorno(ristorno_id, data, *, actor):
    """The allocation of a draft ristorno: automatic by its basis, or ``allocations`` given
    (``[{member_id, amount}]``): ``(ristorno, warnings)``."""
    data = data if isinstance(data, dict) else {}
    require_mode()
    raw = data.get("allocations")
    with transaction.atomic():
        ristorno = _draft_ristorno(ristorno_id)
        campaign = ristorno.campaign
        members = {member.id: member for member in Member.objects.select_related("customer")}
        if raw not in (None, ""):
            if not isinstance(raw, list) or not raw:
                raise CooperativeError(400, "invalid_allocation", "Le assegnazioni sono un elenco.", field="allocations")
            amounts = {}
            for entry in raw:
                if not isinstance(entry, dict):
                    raise CooperativeError(400, "invalid_allocation", "Assegnazione non valida.", field="allocations")
                member_id = parse_id(entry.get("member_id"), "allocations.member_id")
                if member_id in amounts:
                    raise CooperativeError(400, "invalid_allocation", "Un socio compare due volte.", member_id=member_id)
                member = members.get(member_id)
                if member is None:
                    raise CooperativeError(400, "invalid_member", "Socio non trovato.", member_id=member_id)
                if not eligible(member, campaign):
                    raise CooperativeError(409, "ristorno_member_not_eligible", "Il socio non era attivo nell'esercizio.",
                                           member_id=member.id, member_number=member.number)
                amounts[member_id] = parse_amount(entry.get("amount"), "allocations.amount")
            weights = bases(ristorno, list(members.values()))
        else:
            weights = {key: value for key, value in bases(ristorno, list(members.values())).items()
                       if key in members and eligible(members[key], campaign)}
            amounts = split(ristorno.total_amount, weights)
            if not amounts:
                raise CooperativeError(409, "ristorno_empty", "Nessun socio con una base di riparto nella campagna.",
                                       basis=ristorno.basis)
        allocated = quantize(sum(amounts.values(), ZERO))
        if allocated > ristorno.total_amount:
            raise CooperativeError(409, "ristorno_exceeds_resolution", "L'assegnato supera il ristorno deliberato.",
                                   total_amount=text(ristorno.total_amount), allocated=text(allocated))
        ristorno.allocations.all().delete()
        for member_id in sorted(amounts):
            amount = amounts[member_id]
            capital = _capital_part(amount, ristorno.capital_percent)
            RistornoAllocation.objects.create(ristorno=ristorno, member=members[member_id],
                                              basis_amount=Decimal(weights.get(member_id, ZERO)).quantize(GRAM), amount=amount,
                                              capital_amount=capital, cash_amount=quantize(amount - capital))
        audit("cooperative.ristorno_allocated", {"ristorno_id": ristorno.id, "members": len(amounts), "allocated": text(allocated),
                                                 "total_amount": text(ristorno.total_amount), "given": raw not in (None, "")},
              actor=actor, target=ristorno)
        publish(actor, ristorno_id=ristorno.id)
    warnings = []
    if allocated < ristorno.total_amount:
        warnings.append({"code": "ristorno_not_fully_allocated", "severity": "info", "allocated": text(allocated),
                         "total_amount": text(ristorno.total_amount)})
    return ristorno, warnings


def withholding_due(day) -> date:
    """The 16th of the month after the quarter of ``day`` (TU imposte sui redditi art. 266 c. 2)."""
    quarter_end = ((day.month - 1) // 3 + 1) * 3
    year, month = (day.year + 1, 1) if quarter_end == 12 else (day.year, quarter_end + 1)
    return date(year, month, 16)


def capital_credited(allocation) -> Decimal:
    return quantize(allocation.capital_amount - (allocation.withholding_amount or ZERO))


def withholding_debt(ristorno, allocations) -> dict:
    """What the cooperative owes the Erario for the ristorno: the withholdings and the day to pay them by."""
    withheld = [row.withholding_amount for row in allocations if row.withholding_amount]
    if not withheld:
        return {"withholding_total": None, "withholding_due_on": None}
    return {"withholding_total": text(sum(withheld, ZERO)),
            "withholding_due_on": withholding_due(ristorno.resolution_date).isoformat()}


def withholding_reference(day) -> dict | None:
    """The source of the withholding's rate in force on ``day`` (its threshold row), for the help and the audit."""
    try:
        row = thresholds.in_force(WITHHOLDING_CODE, on=day)
    except thresholds.ThresholdMissing:
        return None
    return {"source_title": row.source_title, "source_url": row.source_url, "rate": text(row.value),
            "valid_from": day_iso(row.valid_from), "valid_to": day_iso(row.valid_to)}


def approve_ristorno(ristorno_id, data, *, actor):
    """The approval: the ristorni to capital and the cash to pay (module doc): ``(ristorno, warnings)``."""
    data = data if isinstance(data, dict) else {}
    current = require_mode()

    def customers_of(pk):
        return sorted(set(RistornoAllocation.objects.filter(ristorno_id=pk).values_list("member__customer_id", flat=True)))

    customers = customers_of(ristorno_id)
    with transaction.atomic():
        lock_customers(customers)
        ristorno = _draft_ristorno(ristorno_id)
        # code review B1: an allocation written in between (its draft is not locked before the customers)
        check_customers(customers, customers_of(ristorno.id), ristorno_id=ristorno.id)
        allocations = list(ristorno.allocations.select_related("member__customer").order_by("member_id"))
        if not allocations:
            raise CooperativeError(409, "ristorno_empty", "Ripartisci prima il ristorno.", ristorno_id=ristorno.id)
        allocated = quantize(sum((row.amount for row in allocations), ZERO))
        if allocated > ristorno.total_amount:
            raise CooperativeError(409, "ristorno_exceeds_resolution", "L'assegnato supera il ristorno deliberato.",
                                   total_amount=text(ristorno.total_amount), allocated=text(allocated))
        services = ristorno.basis == Ristorno.BASIS_SERVICES
        warnings = [{"code": "ristorno_vat_unverified", "severity": "info",
                     "proposal": "maggior compenso con fattura per conto del socio; nota di variazione (TD04) per il socio "
                                 "del servizio"}]
        if services:
            # A-2: a reduction of the price of the services bought, never an invoice on the member's behalf
            warnings.append({"code": "ristorno_service_credit_note", "severity": "warning",
                             "proposal": "nota di variazione TD04 sulle fatture dei servizi, a mano (da verificare)"})
        if any(row.capital_amount > 0 for row in allocations):
            # M-7: the VAT of the part to capital (and its withholding) is to be verified
            warnings.append({"code": "ristorno_capital_vat_unverified", "severity": "info",
                             "capital": text(sum((row.capital_amount for row in allocations), ZERO))})
        withholding = current.ristorno_withholding == AdminPolicy.ON
        rate = source = None
        if withholding:
            try:
                row = thresholds.in_force(WITHHOLDING_CODE, on=ristorno.resolution_date)
                rate, source = row.value, row.source_title
            except thresholds.ThresholdMissing:
                warnings.append({"code": "ristorno_withholding_rate_missing", "severity": "warning",
                                 "threshold": WITHHOLDING_CODE, "resolution_date": ristorno.resolution_date.isoformat()})
                withholding = False  # A-3: no rate, no withholding
        unconfirmed = sorted(row.member.number for row in allocations
                             if withholding and row.capital_amount > 0 and row.member.withholding_eligible is None)
        if unconfirmed:
            warnings.append({"code": "withholding_eligibility_unconfirmed", "severity": "warning", "member_numbers": unconfirmed})
        today = timezone.localdate()
        mode = current.member_price_vat_mode
        rows = []
        for allocation in allocations:
            member = allocation.member
            if allocation.capital_amount > 0:
                # A-3: only the members whose eligibility was confirmed (natural persons, not entrepreneurs of art. 65
                # c. 1 TUIR), never by the VAT regime
                if withholding and member.withholding_eligible is True:
                    allocation.withholding_amount = quantize(allocation.capital_amount * rate / 100)
                # DL 63/2002 art. 6 c. 2: withheld at the attribution to capital, which grows by the net
                allocation.share_movement = MemberShareMovement.objects.create(
                    member=member, kind=MemberShareMovement.KIND_RISTORNO_CAPITAL, occurred_on=ristorno.resolution_date,
                    amount=capital_credited(allocation), reference=ristorno.resolution_ref[:64], created_by=user_or_none(actor),
                )
            allocation.save(update_fields=["share_movement", "withholding_amount"])
            settlement = None
            if allocation.cash_amount > 0:
                if not services:
                    check_vat_mode(member, ristorno.campaign, mode)
                settlement = MemberSettlement.objects.create(
                    member=member, campaign=ristorno.campaign, kind=MS.KIND_RISTORNO, ristorno_allocation=allocation,
                    amount=allocation.cash_amount, due_on=max(ristorno.resolution_date, today), vat_mode=mode,
                    created_by=user_or_none(actor),
                )
            rows.append({"member_id": member.id, "member_number": member.number, "amount": text(allocation.amount),
                         "capital": text(allocation.capital_amount), "cash": text(allocation.cash_amount),
                         "withholding": text(allocation.withholding_amount),
                         "capital_credited": text(capital_credited(allocation)),
                         "settlement_id": settlement.id if settlement else None})
        debt = withholding_debt(ristorno, allocations)
        if debt["withholding_total"] is not None:
            warnings.append({"code": "ristorno_withholding_due", "severity": "info", "due_on": debt["withholding_due_on"],
                             "rate": text(rate), "amount": debt["withholding_total"], "source_title": source})
        ristorno.status, ristorno.approved_at, ristorno.approved_by = Ristorno.STATUS_APPROVED, timezone.now(), user_or_none(actor)
        ristorno.withholding = withholding
        ristorno.save(update_fields=["status", "approved_at", "approved_by", "withholding"])
        audit("cooperative.ristorno_approved", {**ristorno_snapshot(ristorno), "allocated": text(allocated), "members": rows,
                                                **debt, "withholding_source": source if withholding else None,
                                                "warnings": [warning["code"] for warning in warnings]},
              actor=actor, target=ristorno)
        publish(actor, ristorno_id=ristorno.id)
    return ristorno, warnings


def delete_ristorno(ristorno_id, *, actor):
    require_mode()
    with transaction.atomic():
        ristorno = _draft_ristorno(ristorno_id)
        snapshot = ristorno_snapshot(ristorno)
        ristorno.allocations.all().delete()
        ristorno.delete()
        audit("cooperative.ristorno_deleted", snapshot, actor=actor)
        publish(actor, ristorno_id=ristorno_id)


# --- the member's statement ----------------------------------------------------------------------------------


def statement(member, campaign) -> dict:
    """The member's statement of a campaign (prospetto, §2.2 point 4): the contributions with their
    values in the approved plans, the advances, balances and ristorni, the payments and their invoices."""
    lines = (SettlementLine.objects.filter(member=member, plan__campaign=campaign, plan__status=P.STATUS_APPROVED)
             .select_related("pool", "plan", "intake").order_by("intake__received_at", "plan_id"))
    settlements = list(MemberSettlement.objects.filter(member=member, campaign=campaign, voided_at__isnull=True).order_by("due_on", "id"))
    payments = (SupplierPaymentAllocation.objects.filter(member_settlement__in=settlements, payment__voided_at__isnull=True)
                .select_related("payment").order_by("payment__paid_on", "id"))
    invoices, invoice_lines = {}, {}
    for line in EInvoiceLine.objects.filter(member_allocation__in=payments).exclude(
            einvoice__status=EInvoice.STATUS_DISCARDED).select_related("einvoice__series"):
        invoices[line.member_allocation_id] = line.einvoice
        invoice_lines[line.member_allocation_id] = line
    value = quantize(sum((line.value for line in lines), ZERO))
    advances = quantize(sum((row.amount for row in settlements if row.kind == MS.KIND_ADVANCE), ZERO))
    ristorni = quantize(sum((row.amount for row in settlements if row.kind == MS.KIND_RISTORNO), ZERO))
    paid = quantize(sum((row.amount for row in payments), ZERO))
    terms = {row.id: vat_terms(row) for row in settlements}
    payable = quantize(sum((terms[row.id]["payable"] for row in settlements), ZERO))
    invoiced = [invoices[row.id] for row in payments if row.id in invoices]
    unique = {einvoice.id: einvoice for einvoice in invoiced}
    return {
        "member_number": member.number, "campaign": campaign.label,
        "contributions": [{"intake_id": line.intake_id, "plan_id": line.plan_id, "plan_kind": line.plan.kind,
                           "received_on": local_day(line.intake.received_at).isoformat(), "kg": kg_text(line.kg),
                           "yield_percent": text(line.yield_percent), "oil_kg": text(line.oil_kg),
                           "category": line.category or None,
                           "coefficient": str(line.coefficient) if line.coefficient is not None else None,
                           "method": line.pool.method, "unit_price": price_text(line.unit_price), "value": text(line.value)}
                          for line in lines],
        "value": text(value), "advances": text(advances), "ristorni_cash": text(ristorni),
        "vat_mode": settlements[0].vat_mode if settlements else policy().member_price_vat_mode,
        "settlements": [{"id": row.id, "kind": row.kind, "amount": text(row.amount), "due_on": row.due_on.isoformat(),
                         "vat_mode": row.vat_mode, "vat_rate": text(terms[row.id]["rate"]),
                         "taxable_amount": text(terms[row.id]["taxable"]), "payable_amount": text(terms[row.id]["payable"]),
                         "vat_pending": terms[row.id]["pending"], "nature": nature_of(row)}
                        for row in settlements],
        "invoiced_taxable": text(sum((einvoice.taxable_amount or ZERO for einvoice in unique.values()), ZERO)),
        "invoiced_total": text(sum((einvoice.total_amount or ZERO for einvoice in unique.values()), ZERO)),
        "payments": [{"supplier_payment_id": row.payment_id, "paid_on": row.payment.paid_on.isoformat(),
                      "amount": text(row.amount), "member_settlement_id": row.member_settlement_id,
                      "einvoice_id": invoices[row.id].id if row.id in invoices else None,
                      "einvoice_status": invoices[row.id].status if row.id in invoices else None,
                      "einvoice_number": (f"{invoices[row.id].series.code}/{invoices[row.id].number}"
                                          if row.id in invoices and invoices[row.id].number else None),
                      "einvoice_vat": text(invoices[row.id].vat_amount) if row.id in invoices else None,
                      # the payment's own line of the invoice: its taxable and VAT (the payment, VAT included)
                      "taxable_amount": text(invoice_lines[row.id].total_price) if row.id in invoice_lines else None,
                      "vat_amount": (text(quantize(invoice_lines[row.id].amount_gross - invoice_lines[row.id].total_price))
                                     if row.id in invoice_lines else None),
                      "member_document_id": row.member_document_id}
                     for row in payments],
        "paid": text(paid), "payable": text(payable), "to_pay": text(quantize(payable - paid)),
    }


def statement_pdf(member, campaign) -> bytes:
    """The statement as a PDF (A4; personal data: served ``no-store`` to the ADMINS only)."""
    from io import BytesIO

    from reportlab.lib.units import mm

    from . import pdf

    data = statement(member, campaign)
    config = AppConfiguration.get_current()
    buffer = BytesIO()
    canvas = pdf.new_canvas(buffer, title=f"Prospetto di liquidazione socio n. {member.number}", author=config.mill_name or "")
    page_w, _page_h = canvas._pagesize
    margin = 18 * mm
    usable = page_w - 2 * margin
    y = pdf.mill_header(canvas, config, title=f"Prospetto di liquidazione - campagna {campaign.label}")
    y = pdf.draw_table(canvas, [("Socio", f"n. {member.number} - {member.customer.full_name}")], x=margin, y=y,
                       widths=[40 * mm, usable - 40 * mm]) - 3 * mm
    rows = [("Data", "Kg olive", "Resa %", "Kg olio", "Categoria", "Coeff.", "Prezzo", "Valore €")]
    for row in data["contributions"]:
        rows.append((row["received_on"], row["kg"], row["yield_percent"] or "", row["oil_kg"] or "", row["category"] or "",
                     row["coefficient"] or "", row["unit_price"], row["value"]))
    y = pdf.draw_table(canvas, rows, x=margin, y=y, widths=[usable / 8] * 8, header=True) - 3 * mm
    mode = "imponibile, IVA in aggiunta" if data["vat_mode"] == MEMBER_PRICE_NET else "IVA compresa"
    totals = [("Valore dei conferimenti", data["value"]), ("Prezzo deliberato", f"{mode} (da verificare)"),
              ("Acconti", data["advances"]), ("Ristorni in denaro", data["ristorni_cash"]),
              ("Dovuto (IVA per conto del socio compresa)", data["payable"]), ("Pagato", data["paid"]),
              ("Da pagare", data["to_pay"]), ("Imponibile fatturato", data["invoiced_taxable"])]
    y = pdf.draw_table(canvas, totals, x=margin, y=y, widths=[usable / 2, usable / 2]) - 3 * mm
    payments = [("Versamento", "Importo €", "Fattura", "Imponibile €", "IVA €")]
    for row in data["payments"]:
        payments.append((row["paid_on"], row["amount"], row["einvoice_number"] or (row["einvoice_status"] or ""),
                         row["taxable_amount"] or "", row["vat_amount"] or ""))
    if len(payments) > 1:
        pdf.draw_table(canvas, payments, x=margin, y=y, widths=[usable / 5] * 5, header=True)
    canvas.showPage()
    canvas.save()
    return buffer.getvalue()
