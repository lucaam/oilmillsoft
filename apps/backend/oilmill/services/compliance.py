"""Customer position, self-use threshold and oil corrections (ADM-1,
docs/specs/amministrazione-sian-pacchetti.md §3; the rules and their sources in
docs/specs/amministrazione-sian.md §1.2 and §1.4).

Seams of §1.5 (signatures fixed by E0):
- ``guard_milling_start(ticket, *, actor, reason=None) -> list[dict]``: called by
  ``queue.transition`` (queued → milling, inside its transaction, after its checks and before
  its writes) and by ``queue.advance`` (for every partita it would start, without a reason).
  It is the only point that stops anything: weighings, queue and profile only show badges.
  With ``FASCICOLO_REQUIRED`` the policy decides: ``warn`` lets the milling start with the
  warning, ``confirm`` asks a reason (409 ``fascicolo_required`` until one of 10-200
  characters comes), ``block`` refuses whatever the reason (409, ``overridable: false``).
- ``oil_edit_allowed(batch) -> (allowed, code)``: the free edit of the oil (PATCH of the batch,
  reopening completed → milling) stops at the delivery, a tank movement or, with the policy
  ``completion``, at the completion (``oil_locked``), and while a correction waits for its second
  approval (``correction_pending``). Afterwards the oil changes only by a correction.
- ``badges(customer_ids, *, campaign=None)``: ``{customer_id: [{code, severity, ...}]}`` of the
  customers with a code, for the weighing and queue lists (STAFF only), constant queries.
- ``advisories_for_oil_transfer(customer, *, kind)``: the notes of an oil transfer (molenda,
  payment in oil): self-invoice, document, no sale without a fascicolo.

The position of a customer (``evaluate_many``), for a campaign:
- the threshold is per producer: the customers with the same effective CUAA (``cuaa``, else the
  tax code, else the VAT number, upper case without spaces) are one group, and every total is
  the group's;
- loaded = the oil of the group's batches completed in the campaign (kg; litres × the batch's
  density for the older batches without kg), elsewhere = the oil the profiles declare, forecast
  (current campaign only) = the olives of the open partite and of the validated weighings not
  yet in a partita × the prudent yield; a pending correction does not count, the applied oil does;
- the prudent (high) yield is the first of: the customer's profile, the campaign, the history
  (``history`` mode: the group's best yield of the last two campaigns with 2 batches at least,
  else the mill's 90th percentile with 20 at least), the policy's manual value, the fallback.
  It is a warning only and never reaches the SIAN;
- the threshold is the policy's cap when set (never above the law), else the legal value
  ``FASCICOLO_SELF_USE_MAX`` in force at the campaign's end (or today).

The correction of the measured oil (owner's decision, amministrazione-sian.md §4.1): a request
with the corrected value (kg or litres, through the batch's own density) and a reason; above the
four-eyes threshold it waits for another user of the policy's roles. Applied under the lock order
of §1.4 (ticket, batch, correction, then the tanks through ``stock.on_oil_corrected``): the oil of
the batch, the audit with before and after, the stock and SIAN hooks, the reconciliation, the
events. Nothing is deleted: the original stays in the first correction's ``before_*`` and in the
audit; a wrong correction is corrected by another one.

Never personal data (name, CF/CUAA, VAT number, notes) in the errors, warnings, badges, audit or
events: codes, ids, ``customer_number``, kg, policies and the reasons the users typed.
"""

import logging
import math
from dataclasses import dataclass, field
from datetime import date, datetime, time, timedelta
from decimal import ROUND_HALF_UP, Decimal, InvalidOperation

from django.db import IntegrityError, transaction
from django.db.models import F, Value
from django.db.models.functions import Coalesce, NullIf, Replace, Upper
from django.utils import timezone
from django.utils.dateparse import parse_date

from ..models import (
    AdminPolicy,
    AppConfiguration,
    Campaign,
    Customer,
    CustomerCampaignProfile,
    MillingBatch,
    OilCorrection,
    OilSettlement,
    QueueTicket,
    RegulatoryThreshold,
    TankMovement,
    Weighing,
)
from ..permissions import ADMINS, STAFF, user_role
from ..preconditions import check_version
from . import oil as oil_service
from . import reconciliation, sian_hooks, staff_alerts, stock, thresholds
from .audit import record as audit

logger = logging.getLogger(__name__)

TRANSFER_KINDS = ("molenda", "oil_payment")
CENT = Decimal("0.01")
ZERO = Decimal("0.00")
HUNDRED = Decimal("100")
MAX_KG = Decimal("99999999.99")  # Decimal(10, 2)
MAX_YIELD = Decimal("60.00")  # CustomerCampaignProfile.forecast_yield_percent CHECK
MAX_PERCENT = Decimal("100.00")

# codes of a position (§3.3), with their severity
FASCICOLO_REQUIRED = "FASCICOLO_REQUIRED"
FASCICOLO_NEAR_LIMIT = "FASCICOLO_NEAR_LIMIT"
COMPLIANCE_PROFILE_MISSING = "COMPLIANCE_PROFILE_MISSING"
CUSTOMER_REGISTER_REQUIRED = "CUSTOMER_REGISTER_REQUIRED"
MONTHLY_REGISTRATION_EXCEEDED = "MONTHLY_REGISTRATION_EXCEEDED"
SELF_INVOICE_REQUIRED = "SELF_INVOICE_REQUIRED"
OIL_PAYMENT_DOCUMENT = "OIL_PAYMENT_DOCUMENT"
FASCICOLO_NO_SALE = "FASCICOLO_NO_SALE"
SEVERITY = {
    FASCICOLO_REQUIRED: "danger",
    FASCICOLO_NEAR_LIMIT: "warning",
    COMPLIANCE_PROFILE_MISSING: "info",
    CUSTOMER_REGISTER_REQUIRED: "info",
    MONTHLY_REGISTRATION_EXCEEDED: "info",
}
GREEN, YELLOW, RED = "green", "yellow", "red"
STATUSES = (GREEN, YELLOW, RED)
STATUS_RANK = {RED: 0, YELLOW: 1, GREEN: 2}

P = CustomerCampaignProfile
FASCICOLO_OK = (P.FASCICOLO_PRESENT, P.FASCICOLO_VERIFIED)
SALE_DESTINATIONS = (P.DESTINATION_SALE_OWN, P.DESTINATION_SOLD_TO_MILL, P.DESTINATION_MIXED)
REGISTER_DESTINATIONS = (P.DESTINATION_SALE_OWN, P.DESTINATION_MIXED)
DESTINATIONS = tuple(choice for choice, _label in P.DESTINATION_CHOICES)
FASCICOLO_STATUSES = tuple(choice for choice, _label in P.FASCICOLO_CHOICES)
OPEN_TICKET_STATUSES = (
    QueueTicket.STATUS_REGISTERED, QueueTicket.STATUS_ACCEPTED, QueueTicket.STATUS_QUEUED, QueueTicket.STATUS_MILLING,
)
MILLED_STATUSES = (QueueTicket.STATUS_MILLING, QueueTicket.STATUS_COMPLETED, QueueTicket.STATUS_COLLECTED)
CORRECTABLE_STATUSES = (QueueTicket.STATUS_COMPLETED, QueueTicket.STATUS_COLLECTED)
# the tank movements of a milling's own oil (its T0B load and the corrections of it): they never
# lock the oil, the stock follows a reopening or a correction (ADM2-P11, ADM2-P12)
OWN_MOVEMENT_KINDS = (TankMovement.KIND_MILLING_LOAD, TankMovement.KIND_CORRECTION)

# reasons: a start over the threshold (10-200 characters), a correction and its decisions (10-300)
MIN_REASON = 10
MAX_GUARD_REASON = 200
MAX_REASON = 300
MAX_NOTES = 2000
MAX_DOCUMENT_NUMBER = 40
DOCUMENT_MAX_AGE_DAYS = 365
MIN_HISTORY_BATCHES_GROUP = 2
MIN_HISTORY_BATCHES_MILL = 20
HISTORY_PERCENTILE = 90
CUAA_CHARS = frozenset("ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789")

YIELD_CUSTOMER = "customer"
YIELD_CAMPAIGN = "campaign"
YIELD_GROUP_HISTORY = "group_history"
YIELD_MILL_HISTORY = "mill_history"
YIELD_POLICY = "policy"
YIELD_FALLBACK = "fallback"
MANUAL_YIELD_SOURCES = (YIELD_CUSTOMER, YIELD_CAMPAIGN, YIELD_POLICY)

PROFILE_FIELDS = (
    "oil_destination", "fascicolo_status", "fascicolo_checked_on", "external_oil_kg", "forecast_yield_percent", "notes",
)
POLICY_FIELDS = AdminPolicy.SECTIONS["compliance"]
THRESHOLD_TEXT_FIELDS = ("source_title", "source_url", "notes")


class ComplianceError(Exception):
    """A start, an edit or a correction refused by the compliance rules: HTTP ``status``, a
    stable ``code`` and ``extra`` data (ids, kg as strings, codes and flags only). The queue
    view answers ``{"detail", "code", **extra}`` with ``status``."""

    def __init__(self, status, code, detail=None, **extra):
        super().__init__(detail or "Operazione non consentita dalle regole di conformità.")
        self.status = status
        self.code = code
        self.extra = extra

    def as_dict(self):
        return {"detail": str(self), "code": self.code, **self.extra}


def current_policy():
    """The AdminPolicy for a read: the row, or its defaults while it was never saved (a read
    never writes; the PATCH creates the row)."""
    return AdminPolicy.objects.filter(pk=1).first() or AdminPolicy(pk=1)


def read_density():
    """The configured oil density for a read (the default while the configuration was never
    saved: a read never creates the row)."""
    config = AppConfiguration.objects.first()
    return oil_service.configured_density(config) if config is not None else oil_service.DEFAULT_DENSITY


# --- numbers and dates ------------------------------------------------------------------------


def q2(value) -> Decimal:
    return Decimal(value).quantize(CENT, rounding=ROUND_HALF_UP)


def text(value):
    return None if value is None else str(value)


def _kg_text(value):
    return None if value is None else str(q2(value))


class FieldErrors(dict):
    """The errors of a body per field; ``decimals``: a number had more decimals than its column
    (the 400 is then ``invalid_decimal``, §1.1)."""

    decimals = False

    def code(self, default):
        return "invalid_decimal" if self.decimals else default


def parse_amount(value, field_name, *, errors, minimum=None, maximum=MAX_KG, allow_null=False, exclusive_minimum=False,
                 places=CENT):
    """A user number (string or number) with at most the column's decimals: None when absent
    and ``allow_null``; otherwise a Decimal, or the error in ``errors[field_name]``."""
    if value is None or (isinstance(value, str) and not value.strip()):
        if allow_null:
            return None
        errors[field_name] = "Obbligatorio."
        return None
    if isinstance(value, bool) or not isinstance(value, (str, int, float, Decimal)):
        errors[field_name] = "Serve un numero."
        return None
    try:
        number = Decimal(str(value).strip().replace(",", "."))
    except (InvalidOperation, ValueError):
        errors[field_name] = "Serve un numero."
        return None
    if not number.is_finite():
        errors[field_name] = "Serve un numero."
        return None
    if maximum is not None and abs(number) > maximum:
        errors[field_name] = f"Al massimo {maximum}."
        return None
    if number != number.quantize(places):
        errors[field_name] = f"Al massimo {abs(places.as_tuple().exponent)} decimali."
        if isinstance(errors, FieldErrors):
            errors.decimals = True
        return None
    number = number.quantize(places)
    if minimum is not None and (number <= minimum if exclusive_minimum else number < minimum):
        errors[field_name] = f"Deve essere {'maggiore di' if exclusive_minimum else 'almeno'} {minimum}."
        return None
    return number


def campaign_range(campaign):
    """``[start, end)`` of a campaign as aware datetimes of the mill's day (Europe/Rome)."""
    start = timezone.make_aware(datetime.combine(campaign.start_date, time.min))
    end = timezone.make_aware(datetime.combine(campaign.end_date + timedelta(days=1), time.min))
    return start, end


def _previous_campaign_start(campaign):
    return date(campaign.start_date.year - 1, 7, 1)


def _batch_kg(oil_kg, oil_liters, density, configured):
    """The kg of a batch: its kg, else its litres × its density (the configured one for the
    batches without one); None without oil."""
    if oil_kg is not None and Decimal(oil_kg) > 0:
        return q2(oil_kg)
    liters = Decimal(oil_liters or 0)
    if liters <= 0:
        return None
    return q2(liters * Decimal(density if density is not None else configured))


def _yield(kg, olives_kg):
    if kg is None or not olives_kg or Decimal(olives_kg) <= 0:
        return None
    return q2(kg / Decimal(olives_kg) * HUNDRED)


def percentile(values, rank_percent=HISTORY_PERCENTILE):
    """The nearest-rank percentile of ``values`` (None when empty)."""
    ordered = sorted(values)
    if not ordered:
        return None
    rank = max(1, math.ceil(rank_percent / 100 * len(ordered)))
    return ordered[rank - 1]


# --- CUAA and groups --------------------------------------------------------------------------


def normalize_cuaa(value) -> str:
    return (value or "").replace(" ", "").upper()


def effective_cuaa(customer) -> str:
    """The CUAA the threshold counts on: ``cuaa``, else the tax code, else the VAT number, upper
    case without spaces; "" when the customer has none of them."""
    for value in (customer.cuaa, customer.tax_code, customer.vat_number):
        normalized = normalize_cuaa(value)
        if normalized:
            return normalized
    return ""


def cuaa_source(customer) -> str:
    for name in ("cuaa", "tax_code", "vat_number"):
        if normalize_cuaa(getattr(customer, name)):
            return name
    return "none"


def _effective_cuaa_expression():
    def normalized(name):
        return NullIf(Upper(Replace(F(name), Value(" "), Value(""))), Value(""))

    return Coalesce(normalized("cuaa"), normalized("tax_code"), normalized("vat_number"))


# --- the evaluation context and the positions ---------------------------------------------------


class Context:
    """What every position of one evaluation shares: the campaign, the policy, the density, the
    thresholds (read once), and the mill's history yield (read only when a customer needs it)."""

    def __init__(self, campaign=None, *, policy=None):
        self.today = timezone.localdate()
        self.current = Campaign.current()
        self.campaign = campaign or self.current
        self.is_current = self.campaign.pk == self.current.pk
        self.policy = policy or current_policy()
        self.density = read_density()
        self.start, self.end = campaign_range(self.campaign)
        self.history_start = timezone.make_aware(datetime.combine(_previous_campaign_start(self.campaign), time.min))
        self.on = min(self.today, self.campaign.end_date)
        self.legal_row = thresholds.in_force(thresholds.FASCICOLO_SELF_USE_MAX, on=self.on)
        self.legal_kg = q2(self.legal_row.value)
        cap = self.policy.self_use_cap_kg
        # a policy may be stricter than the law, never looser (also when the law changes later)
        self.threshold_kg = min(q2(cap), self.legal_kg) if cap is not None else self.legal_kg
        self.threshold_source = "policy" if cap is not None and q2(cap) < self.legal_kg else "law"
        self.ratio = Decimal(self.policy.self_use_prewarning_ratio)
        self.prewarning_kg = q2(self.threshold_kg * self.ratio)
        try:
            self.monthly_row = thresholds.in_force(thresholds.MONTHLY_REG_MAX, on=self.on)
            self.monthly_kg = q2(self.monthly_row.value)
        except thresholds.ThresholdMissing:  # R3 is an information: its absence never stops anything
            self.monthly_row, self.monthly_kg = None, None
        self._mill_history = None

    def mill_history(self):
        """``(p90 yield, batches)`` of the mill in the last two campaigns: the p90 only with 20
        batches at least (one query, the first time it is needed)."""
        if self._mill_history is None:
            rows = MillingBatch.objects.filter(
                completed_at__gte=self.history_start, completed_at__lt=self.end,
            ).values_list("oil_kg", "oil_liters", "oil_density_kg_per_l", "ticket__olives_kg")
            yields = [y for y in (_yield(_batch_kg(kg, liters, density, self.density), olives) for kg, liters, density, olives in rows)
                      if y is not None]
            value = percentile(yields) if len(yields) >= MIN_HISTORY_BATCHES_MILL else None
            self._mill_history = (value, len(yields))
        return self._mill_history

    def threshold_sources(self):
        rows = [self.legal_row] + ([self.monthly_row] if self.monthly_row is not None else [])
        return [threshold_body(row, today=self.today) for row in rows]


@dataclass
class Position:
    customer_id: int
    customer_number: str
    display_name: str
    group_ids: tuple
    oil_destination: str
    fascicolo_status: str
    fascicolo_checked_on: object
    has_profile: bool
    loaded_kg: Decimal
    external_kg: Decimal
    forecast_kg: Decimal
    total_kg: Decimal
    threshold_kg: Decimal
    prewarning_kg: Decimal
    residual_kg: Decimal
    status: str
    fascicolo_ok: bool
    required_reason: str | None
    codes: list = field(default_factory=list)
    yield_percent: Decimal | None = None
    yield_source: str = ""
    history_yield_percent: Decimal | None = None
    warnings: list = field(default_factory=list)

    @property
    def required(self):
        return self.required_reason is not None

    @property
    def group_size(self):
        return len(self.group_ids)

    def badges(self):
        return [dict(code) for code in self.codes]


def _resolve_yield(ctx, profile, group_history):
    """``(yield %, source, history %)`` for one customer: the first value of §3.3, and the
    history (point 3) it is compared with."""
    history = None
    history_source = ""
    if ctx.policy.forecast_yield_mode == AdminPolicy.FORECAST_HISTORY:
        if group_history is not None:
            history, history_source = group_history, YIELD_GROUP_HISTORY
        else:
            mill, _count = ctx.mill_history()
            if mill is not None:
                history, history_source = mill, YIELD_MILL_HISTORY
    if profile is not None and profile.forecast_yield_percent is not None:
        return q2(profile.forecast_yield_percent), YIELD_CUSTOMER, history
    if ctx.campaign.forecast_yield_percent is not None:
        return q2(ctx.campaign.forecast_yield_percent), YIELD_CAMPAIGN, history
    if history is not None:
        return history, history_source, history
    if ctx.policy.forecast_yield_percent is not None:
        return q2(ctx.policy.forecast_yield_percent), YIELD_POLICY, history
    return q2(ctx.policy.forecast_yield_fallback_percent), YIELD_FALLBACK, history


def _code(code, **extra):
    return {"code": code, "severity": SEVERITY[code], **extra}


def evaluate_many(customer_ids, *, campaign=None, ctx=None) -> dict:
    """``{customer_id: Position}`` of ``customer_ids`` for ``campaign`` (default: the current
    one), with a constant number of queries whatever their number. Raises
    ``thresholds.ThresholdMissing`` when the legal threshold is missing."""
    ids = sorted({int(customer_id) for customer_id in customer_ids if customer_id is not None})
    if not ids:
        return {}
    ctx = ctx or Context(campaign)
    customers = {
        customer.id: customer
        for customer in Customer.objects.filter(pk__in=ids).only(
            "id", "customer_number", "full_name", "cuaa", "tax_code", "vat_number",
        )
    }
    if not customers:
        return {}
    cuaas = {effective_cuaa(customer) for customer in customers.values()} - {""}
    members_of = {}  # effective CUAA -> member ids
    if cuaas:
        rows = Customer.objects.annotate(effective=_effective_cuaa_expression()).filter(effective__in=cuaas).values_list(
            "id", "effective",
        )
        for member_id, effective in rows:
            members_of.setdefault(effective, set()).add(member_id)
    groups = {}
    for customer_id, customer in customers.items():
        effective = effective_cuaa(customer)
        groups[customer_id] = tuple(sorted(members_of.get(effective, {customer_id}) if effective else {customer_id}))
    all_ids = sorted({member for group in groups.values() for member in group})

    profiles = {profile.customer_id: profile for profile in P.objects.filter(customer_id__in=all_ids, campaign=ctx.campaign)}
    loaded = {}
    history = {}  # member -> yields of the last two campaigns
    batches = MillingBatch.objects.filter(
        ticket__customer_id__in=all_ids, completed_at__gte=ctx.history_start, completed_at__lt=ctx.end,
    ).values_list("ticket__customer_id", "completed_at", "oil_kg", "oil_liters", "oil_density_kg_per_l", "ticket__olives_kg")
    for member_id, completed_at, kg, liters, density, olives in batches:
        batch_kg = _batch_kg(kg, liters, density, ctx.density)
        if batch_kg is None:
            continue
        if completed_at >= ctx.start:
            loaded[member_id] = loaded.get(member_id, ZERO) + batch_kg
        batch_yield = _yield(batch_kg, olives)
        if batch_yield is not None:
            history.setdefault(member_id, []).append(batch_yield)

    open_olives = {}
    if ctx.is_current:
        # every open partita, whatever campaign numbered it: its olives are milled now (prudent);
        # the free weighings only of this campaign (an old one never enqueued is no forecast)
        tickets = QueueTicket.objects.filter(customer_id__in=all_ids, status__in=OPEN_TICKET_STATUSES).values_list(
            "customer_id", "olives_kg",
        )
        for member_id, olives in tickets:
            open_olives[member_id] = open_olives.get(member_id, ZERO) + Decimal(olives or 0)
        free = Weighing.objects.filter(
            customer_id__in=all_ids, is_validated=True, queue_ticket__isnull=True,
            occurred_at__gte=ctx.start, occurred_at__lt=ctx.end,
        ).values_list("customer_id", "net_kg")
        for member_id, net_kg in free:
            open_olives[member_id] = open_olives.get(member_id, ZERO) + Decimal(net_kg or 0)
    weighed = set(
        Weighing.objects.filter(
            customer_id__in=list(customers), is_validated=True, occurred_at__gte=ctx.start, occurred_at__lt=ctx.end,
        ).values_list("customer_id", flat=True).distinct()
    )

    group_history = {}
    for group in set(groups.values()):
        yields = [y for member in group for y in history.get(member, [])]
        group_history[group] = max(yields) if len(yields) >= MIN_HISTORY_BATCHES_GROUP else None

    member_yield = {}
    member_forecast = {}
    for group in groups.values():
        for member in group:
            if member in member_yield:
                continue
            resolved = _resolve_yield(ctx, profiles.get(member), group_history[group])
            member_yield[member] = resolved
            olives = open_olives.get(member, ZERO)
            member_forecast[member] = q2(olives * resolved[0] / HUNDRED) if olives > 0 else ZERO

    positions = {}
    for customer_id, customer in customers.items():
        group = groups[customer_id]
        profile = profiles.get(customer_id)
        loaded_kg = q2(sum((loaded.get(member, ZERO) for member in group), ZERO))
        external_kg = q2(sum((profiles[member].external_oil_kg for member in group if member in profiles), ZERO))
        forecast_kg = q2(sum((member_forecast[member] for member in group), ZERO)) if ctx.is_current else ZERO
        total_kg = loaded_kg + external_kg + forecast_kg
        destination = profile.oil_destination if profile else P.DESTINATION_UNKNOWN
        fascicolo = profile.fascicolo_status if profile else P.FASCICOLO_UNKNOWN
        kg = {"total_kg": str(total_kg), "threshold_kg": str(ctx.threshold_kg)}
        codes = []
        required_reason = None
        fascicolo_ok = fascicolo in FASCICOLO_OK
        if fascicolo_ok:
            status = GREEN
        elif destination in SALE_DESTINATIONS:
            status, required_reason = RED, "destination"
        elif total_kg > ctx.threshold_kg:
            status, required_reason = RED, "threshold"
        elif total_kg >= ctx.prewarning_kg:
            status = YELLOW
            codes.append(_code(FASCICOLO_NEAR_LIMIT, **kg))
        else:
            status = GREEN
        if required_reason:
            codes.append(_code(FASCICOLO_REQUIRED, reason=required_reason, **kg))
        if (destination == P.DESTINATION_UNKNOWN or fascicolo == P.FASCICOLO_UNKNOWN) and customer_id in weighed:
            codes.append(_code(COMPLIANCE_PROFILE_MISSING))
        if destination in REGISTER_DESTINATIONS:
            codes.append(_code(CUSTOMER_REGISTER_REQUIRED))
        if (destination == P.DESTINATION_SALE_OWN and ctx.monthly_kg is not None
                and loaded_kg + external_kg > ctx.monthly_kg):
            codes.append(_code(MONTHLY_REGISTRATION_EXCEEDED, loaded_kg=str(loaded_kg + external_kg),
                               limit_kg=str(ctx.monthly_kg)))
        yield_percent, yield_source, history_percent = member_yield[customer_id]
        warnings = []
        if yield_source in MANUAL_YIELD_SOURCES and history_percent is not None and yield_percent < history_percent:
            warnings.append({"code": "forecast_below_history", "yield_percent": str(yield_percent),
                             "history_yield_percent": str(history_percent)})
        positions[customer_id] = Position(
            customer_id=customer_id,
            customer_number=customer.customer_number,
            display_name=customer.full_name,
            group_ids=group,
            oil_destination=destination,
            fascicolo_status=fascicolo,
            fascicolo_checked_on=profile.fascicolo_checked_on if profile else None,
            has_profile=profile is not None,
            loaded_kg=loaded_kg,
            external_kg=external_kg,
            forecast_kg=forecast_kg,
            total_kg=total_kg,
            threshold_kg=ctx.threshold_kg,
            prewarning_kg=ctx.prewarning_kg,
            residual_kg=ctx.threshold_kg - total_kg,
            status=status,
            fascicolo_ok=fascicolo_ok,
            required_reason=required_reason,
            codes=codes,
            yield_percent=yield_percent,
            yield_source=yield_source,
            history_yield_percent=history_percent,
            warnings=warnings,
        )
    return positions


def evaluate(customer_id, *, campaign=None, ctx=None):
    """The Position of one customer (None when it does not exist)."""
    return evaluate_many([customer_id], campaign=campaign, ctx=ctx).get(int(customer_id))


def position_body(position, ctx):
    """The evaluation of a customer for the API (STAFF): kg as strings, codes and sources."""
    return {
        "status": position.status,
        "fascicolo_ok": position.fascicolo_ok,
        "required_reason": position.required_reason,
        "loaded_kg": str(position.loaded_kg),
        "external_kg": str(position.external_kg),
        "forecast_kg": str(position.forecast_kg),
        "total_kg": str(position.total_kg),
        "threshold_kg": str(position.threshold_kg),
        "threshold_source": ctx.threshold_source,
        "legal_threshold_kg": str(ctx.legal_kg),
        "prewarning_kg": str(position.prewarning_kg),
        "prewarning_ratio": str(ctx.ratio),
        "residual_kg": str(position.residual_kg),
        "monthly_reg_max_kg": _kg_text(ctx.monthly_kg),
        "forecast_yield_percent": text(position.yield_percent),
        "forecast_yield_source": position.yield_source,
        "history_yield_percent": text(position.history_yield_percent),
        "codes": position.badges(),
        "warnings": list(position.warnings),
        "group_size": position.group_size,
        "policy": ctx.policy.self_use_policy,
        "is_current_campaign": ctx.is_current,
    }


# --- the seams of §1.5 ------------------------------------------------------------------------


def _guard_data(ticket, position, ctx):
    return {
        "ticket_id": ticket.id,
        "reason_code": position.required_reason,
        "loaded_kg": str(position.loaded_kg),
        "external_kg": str(position.external_kg),
        "forecast_kg": str(position.forecast_kg),
        "total_kg": str(position.total_kg),
        "threshold_kg": str(position.threshold_kg),
        "policy": ctx.policy.self_use_policy,
    }


def guard_milling_start(ticket, *, actor, reason=None) -> list:
    """The start of the milling of ``ticket`` (queued → milling) against the fascicolo rule:
    ``[]`` (or the warnings of a start that goes ahead) or ``ComplianceError`` 409
    ``fascicolo_required``. Writes its audit (``compliance.milling_warned``,
    ``compliance.override``) and the staff event of an override in the caller's transaction."""
    try:
        ctx = Context()
        position = evaluate(ticket.customer_id, ctx=ctx)
    except thresholds.ThresholdMissing:
        logger.error("Self-use threshold missing: the milling of ticket %s starts unchecked", ticket.id)
        return [{"code": "threshold_missing"}]
    if position is None or not position.required:
        return []
    data = _guard_data(ticket, position, ctx)
    policy = ctx.policy.self_use_policy
    payload = {"ticket_id": ticket.id, "customer_number": position.customer_number, "codes": [FASCICOLO_REQUIRED],
               "reason_code": position.required_reason, "total_kg": data["total_kg"], "forecast_kg": data["forecast_kg"],
               "threshold_kg": data["threshold_kg"], "policy": policy}
    warning = {"code": FASCICOLO_REQUIRED, "reason": position.required_reason, "total_kg": data["total_kg"],
               "threshold_kg": data["threshold_kg"]}
    if policy == AdminPolicy.SELF_USE_WARN:
        audit("compliance.milling_warned", payload, actor=actor, target=ticket)
        return [warning]
    given = (reason or "").strip() if isinstance(reason, str) else ""
    if policy == AdminPolicy.SELF_USE_CONFIRM:
        if MIN_REASON <= len(given) <= MAX_GUARD_REASON:
            audit("compliance.override", {**payload, "reason": given}, actor=actor, target=ticket)
            staff_alerts.publish("compliance.override", actor=actor, ticket_id=ticket.id)
            return [{**warning, "overridden": True}]
        raise ComplianceError(
            409, "fascicolo_required",
            "Fascicolo richiesto prima della molitura: indica il motivo dell'avvio (da 10 a 200 caratteri).",
            reason_required=True, overridable=True, reason_invalid=bool(given), **data,
        )
    raise ComplianceError(
        409, "fascicolo_required",
        "Fascicolo richiesto prima della molitura: la molitura è bloccata finché il profilo del cliente non è aggiornato.",
        reason_required=False, overridable=False, reason_invalid=False, **data,
    )


def _has_oil(batch):
    return (batch.oil_liters or Decimal("0")) > 0 or (batch.oil_kg or Decimal("0")) > 0


def oil_edit_allowed(batch) -> tuple:
    """``(True, "")`` while the operator may still edit the oil of ``batch`` freely; otherwise
    ``(False, "correction_pending")`` or ``(False, "oil_locked")``."""
    if batch is None or batch.pk is None:
        return True, ""
    if OilCorrection.objects.filter(batch_id=batch.pk, status=OilCorrection.STATUS_PENDING).exists():
        return False, "correction_pending"
    ticket = batch.ticket
    if ticket.status == QueueTicket.STATUS_COLLECTED:
        return False, "oil_locked"
    if OilSettlement.objects.filter(ticket_id=ticket.pk).exists():
        return False, "oil_locked"
    moved = TankMovement.objects.filter(milling_batch_id=batch.pk, reverses__isnull=True, reversed_by__isnull=True).exclude(
        kind__in=OWN_MOVEMENT_KINDS,
    )
    if moved.exists():
        return False, "oil_locked"  # the oil left the milling's own load (molenda, a withdrawal, a transfer)
    if ticket.status == QueueTicket.STATUS_COMPLETED and current_policy().oil_edit_lock == AdminPolicy.OIL_LOCK_COMPLETION:
        return False, "oil_locked"
    return True, ""


def badges(customer_ids, *, campaign=None) -> dict:
    """``{customer_id: [{code, severity, ...}]}`` of the customers with at least one code."""
    try:
        positions = evaluate_many(customer_ids, campaign=campaign)
    except thresholds.ThresholdMissing:
        logger.error("Self-use threshold missing: no compliance badge")
        return {}
    return {customer_id: position.badges() for customer_id, position in positions.items() if position.codes}


def advisories_for_oil_transfer(customer, *, kind) -> list:
    """The notes of an oil transfer of ``customer`` (``kind`` ``molenda`` or ``oil_payment``):
    R8 self-invoice of an exempt agricultural producer, R9 the document, and no sale of oil by a
    producer without a fascicolo."""
    if kind not in TRANSFER_KINDS:
        raise ValueError(f"unknown oil transfer kind {kind!r}")
    if customer is None:
        return []
    advisories = []
    if customer.vat_regime == Customer.VAT_REGIME_AGRI_EXEMPT:
        # info, as payments §1.4 (R8): a note for the office's self-invoice, never a confirmation
        advisories.append({"code": SELF_INVOICE_REQUIRED, "severity": "info", "kind": kind})
    advisories.append({"code": OIL_PAYMENT_DOCUMENT, "severity": "info", "kind": kind})
    profile = P.objects.filter(customer_id=customer.pk, campaign=Campaign.current()).only("fascicolo_status").first()
    if profile is None or profile.fascicolo_status not in FASCICOLO_OK:
        advisories.append({"code": FASCICOLO_NO_SALE, "severity": "warning", "kind": kind})
    return advisories


# --- the "Autoconsumo" view -------------------------------------------------------------------


def active_customer_ids(ctx):
    """The customers of a campaign: a profile, a batch completed in it, a validated weighing in
    it, or (current campaign) an open partita."""
    ids = set(P.objects.filter(campaign=ctx.campaign).values_list("customer_id", flat=True))
    ids |= set(MillingBatch.objects.filter(completed_at__gte=ctx.start, completed_at__lt=ctx.end).values_list(
        "ticket__customer_id", flat=True))
    ids |= set(Weighing.objects.filter(
        is_validated=True, customer__isnull=False, occurred_at__gte=ctx.start, occurred_at__lt=ctx.end,
    ).values_list("customer_id", flat=True))
    if ctx.is_current:
        ids |= set(QueueTicket.objects.filter(status__in=OPEN_TICKET_STATUSES).values_list("customer_id", flat=True))
    return ids


def self_use_row(position):
    return {
        "customer_id": position.customer_id,
        "customer_number": position.customer_number,
        "display_name": position.display_name,
        "group_size": position.group_size,
        "oil_destination": position.oil_destination,
        "fascicolo_status": position.fascicolo_status,
        "fascicolo_checked_on": position.fascicolo_checked_on.isoformat() if position.fascicolo_checked_on else None,
        "fascicolo_ok": position.fascicolo_ok,
        "loaded_kg": str(position.loaded_kg),
        "external_kg": str(position.external_kg),
        "forecast_kg": str(position.forecast_kg),
        "total_kg": str(position.total_kg),
        "threshold_kg": str(position.threshold_kg),
        "residual_kg": str(position.residual_kg),
        "status": position.status,
        "codes": position.badges(),
    }


ORDERINGS = {
    "residual_kg": lambda p: (p.residual_kg, p.customer_number),
    "total_kg": lambda p: (p.total_kg, p.customer_number),
    "loaded_kg": lambda p: (p.loaded_kg, p.customer_number),
    "forecast_kg": lambda p: (p.forecast_kg, p.customer_number),
    "customer_number": lambda p: (p.customer_number,),
    "display_name": lambda p: (p.display_name.lower(), p.customer_number),
    "status": lambda p: (STATUS_RANK[p.status], p.residual_kg, p.customer_number),
}
DEFAULT_ORDERING = "status"  # red first, then the lowest residual


def self_use_filters(params):
    """The filters of the view from the query string, validated (ComplianceError 400)."""
    errors = {}
    status = (params.get("status") or "").strip()
    if status and status not in STATUSES:
        errors["status"] = "green, yellow o red."
    fascicolo = (params.get("fascicolo") or "").strip()
    if fascicolo and fascicolo not in FASCICOLO_STATUSES:
        errors["fascicolo"] = "Stato del fascicolo non valido."
    destination = (params.get("destination") or "").strip()
    if destination and destination not in DESTINATIONS:
        errors["destination"] = "Destinazione non valida."
    ordering = (params.get("ordering") or DEFAULT_ORDERING).strip()
    if ordering.lstrip("-") not in ORDERINGS:
        errors["ordering"] = "Ordinamento non valido."
    campaign = None
    raw_campaign = (params.get("campaign") or "").strip()
    if raw_campaign:
        campaign = Campaign.objects.filter(pk=int(raw_campaign)).first() if raw_campaign.isdigit() else None
        if campaign is None:
            errors["campaign"] = "Campagna non trovata."
    if errors:
        raise ComplianceError(400, "invalid_filters", "Filtri non validi.", errors=errors)
    return {"status": status, "fascicolo": fascicolo, "destination": destination, "ordering": ordering,
            "q": (params.get("q") or "").strip(), "campaign": campaign}


def self_use_positions(filters):
    """``(ctx, positions before the status filter, positions after every filter, sorted)``."""
    ctx = Context(filters["campaign"])
    positions = list(evaluate_many(active_customer_ids(ctx), ctx=ctx).values())
    needle = filters["q"].lower()
    if needle:
        positions = [p for p in positions if needle in p.customer_number.lower() or needle in (p.display_name or "").lower()]
    if filters["fascicolo"]:
        positions = [p for p in positions if p.fascicolo_status == filters["fascicolo"]]
    if filters["destination"]:
        positions = [p for p in positions if p.oil_destination == filters["destination"]]
    unfiltered = positions
    if filters["status"]:
        positions = [p for p in positions if p.status == filters["status"]]
    ordering = filters["ordering"]
    positions.sort(key=ORDERINGS[ordering.lstrip("-")], reverse=ordering.startswith("-"))
    return ctx, unfiltered, positions


def campaign_body(campaign, current=None):
    return {"id": campaign.id, "label": campaign.label, "start_date": campaign.start_date.isoformat(),
            "end_date": campaign.end_date.isoformat(),
            "is_current": current is not None and campaign.pk == current.pk,
            "forecast_yield_percent": text(campaign.forecast_yield_percent)}


def campaigns_body(ctx, limit=6):
    campaigns = list(Campaign.objects.order_by("-start_date")[:limit])
    if ctx.campaign.pk not in {c.pk for c in campaigns}:
        campaigns.append(ctx.campaign)
    return [campaign_body(campaign, ctx.current) for campaign in campaigns]


def export_audit(filters, rows, *, actor):
    audit("compliance.exported", {
        "filters": {"campaign_id": filters["campaign"].id if filters["campaign"] else None, "status": filters["status"],
                    "fascicolo": filters["fascicolo"], "destination": filters["destination"],
                    "ordering": filters["ordering"], "search": bool(filters["q"])},  # the searched text may be a name
        "rows": rows,
    }, actor=actor)


# --- the customer's profile -------------------------------------------------------------------


def profile_snapshot(profile):
    """The profile's fields for the audit: no notes text, no CUAA (personal data)."""
    if profile is None:
        return None
    return {
        "oil_destination": profile.oil_destination,
        "fascicolo_status": profile.fascicolo_status,
        "fascicolo_checked_on": profile.fascicolo_checked_on.isoformat() if profile.fascicolo_checked_on else None,
        "external_oil_kg": str(profile.external_oil_kg),
        "forecast_yield_percent": text(profile.forecast_yield_percent),
    }


def profile_body(profile, customer):
    return {
        "exists": profile is not None,
        "oil_destination": profile.oil_destination if profile else P.DESTINATION_UNKNOWN,
        "fascicolo_status": profile.fascicolo_status if profile else P.FASCICOLO_UNKNOWN,
        "fascicolo_checked_on": profile.fascicolo_checked_on.isoformat() if profile and profile.fascicolo_checked_on else None,
        "external_oil_kg": str(profile.external_oil_kg) if profile else "0.00",
        "forecast_yield_percent": text(profile.forecast_yield_percent) if profile else None,
        "notes": profile.notes if profile else "",
        "collected_at": profile.collected_at.isoformat() if profile and profile.collected_at else None,
        "updated_at": profile.updated_at.isoformat() if profile and profile.updated_at else None,
    }


def customer_compliance(customer, *, campaign=None, warnings=None):
    """The body of GET/PATCH /customers/{id}/compliance/ (STAFF)."""
    ctx = Context(campaign)
    position = evaluate(customer.id, ctx=ctx)
    profile = P.objects.filter(customer=customer, campaign=ctx.campaign).first()
    return {
        "customer_id": customer.id,
        "customer_number": customer.customer_number,
        "campaign": campaign_body(ctx.campaign, ctx.current),
        "campaigns": campaigns_body(ctx),
        "cuaa": customer.cuaa,
        "cuaa_source": cuaa_source(customer),
        "profile": profile_body(profile, customer),
        "evaluation": position_body(position, ctx),
        "sources": ctx.threshold_sources(),
        "warnings": list(warnings or []),
    }


def _date_value(value, name, errors):
    if value in (None, ""):
        return None
    parsed = parse_date(value) if isinstance(value, str) else None
    if parsed is None:
        errors[name] = "Data non valida (AAAA-MM-GG)."
    return parsed


def clean_profile(data):
    """The fields of a profile PATCH present in ``data`` (and ``cuaa``), validated:
    ComplianceError 400 ``invalid_profile`` with ``errors`` per field."""
    if not isinstance(data, dict):
        raise ComplianceError(400, "invalid_profile", "Dati del profilo non validi.", errors={})
    errors, values = FieldErrors(), {}
    unknown = sorted(set(data) - set(PROFILE_FIELDS) - {"cuaa"})
    for name in unknown:
        errors[name] = "Campo sconosciuto."
    if "oil_destination" in data:
        if data["oil_destination"] not in DESTINATIONS:
            errors["oil_destination"] = "Destinazione non valida."
        values["oil_destination"] = data["oil_destination"]
    if "fascicolo_status" in data:
        if data["fascicolo_status"] not in FASCICOLO_STATUSES:
            errors["fascicolo_status"] = "Stato del fascicolo non valido."
        values["fascicolo_status"] = data["fascicolo_status"]
    if "fascicolo_checked_on" in data:
        day = _date_value(data["fascicolo_checked_on"], "fascicolo_checked_on", errors)
        if day is not None and day > timezone.localdate():
            errors["fascicolo_checked_on"] = "La data non può essere futura."
        values["fascicolo_checked_on"] = day
    if "external_oil_kg" in data:
        values["external_oil_kg"] = parse_amount(data["external_oil_kg"], "external_oil_kg", errors=errors, minimum=ZERO)
    if "forecast_yield_percent" in data:
        values["forecast_yield_percent"] = parse_amount(
            data["forecast_yield_percent"], "forecast_yield_percent", errors=errors, minimum=ZERO, exclusive_minimum=True,
            maximum=MAX_YIELD, allow_null=True,
        )
    if "notes" in data:
        notes = data["notes"]
        if notes is None:
            notes = ""
        if not isinstance(notes, str) or len(notes) > MAX_NOTES:
            errors["notes"] = f"Testo di al massimo {MAX_NOTES} caratteri."
        values["notes"] = notes if isinstance(notes, str) else ""
    if "cuaa" in data:
        cuaa = normalize_cuaa(data["cuaa"] if isinstance(data["cuaa"], str) else "")
        if data["cuaa"] not in (None, "") and not isinstance(data["cuaa"], str):
            errors["cuaa"] = "Testo non valido."
        elif cuaa and (not 11 <= len(cuaa) <= 16 or not set(cuaa) <= CUAA_CHARS):
            errors["cuaa"] = "Il CUAA ha da 11 a 16 lettere o cifre (vuoto: il codice fiscale)."
        values["cuaa"] = cuaa
    if errors:
        raise ComplianceError(400, errors.code("invalid_profile"), "Dati del profilo non validi.", errors=dict(errors))
    return values


def update_profile(customer_id, data, *, campaign=None, actor):
    """PATCH of the profile of a customer for a campaign (created when missing) and of its
    ``cuaa``. Returns ``(customer, warnings)``."""
    values = clean_profile(data)
    with transaction.atomic():
        customer = Customer.objects.select_for_update().filter(pk=customer_id).first()
        if customer is None:
            raise ComplianceError(404, "not_found", "Cliente non trovato.")
        campaign = campaign or Campaign.current()
        try:
            with transaction.atomic():
                profile, created = P.objects.get_or_create(
                    customer=customer, campaign=campaign,
                    defaults={"collected_at": timezone.now(), "collected_by": actor if getattr(actor, "is_authenticated", False) else None},
                )
        except IntegrityError:  # created by a concurrent request: lock it below
            profile, created = P.objects.get(customer=customer, campaign=campaign), False
        profile = P.objects.select_for_update().get(pk=profile.pk)
        before = None if created else profile_snapshot(profile)
        notes_changed = "notes" in values and values["notes"] != profile.notes
        changed = [name for name in PROFILE_FIELDS if name in values and getattr(profile, name) != values[name]]
        for name in changed:
            setattr(profile, name, values[name])
        cuaa_changed = "cuaa" in values and values["cuaa"] != normalize_cuaa(customer.cuaa)
        if changed or created:
            profile.updated_by = actor if getattr(actor, "is_authenticated", False) else None
            profile.save()
        if cuaa_changed:
            customer.cuaa = values["cuaa"]
            customer.save(update_fields=["cuaa"])
        if changed or created or cuaa_changed:
            audit("compliance.profile_changed", {
                "customer_id": customer.id, "customer_number": customer.customer_number, "campaign_id": campaign.id,
                "fields": [name for name in changed if name != "notes"], "notes_changed": notes_changed,
                "cuaa_changed": cuaa_changed, "created": created,
            }, actor=actor, target=customer, before=before, after={**profile_snapshot(profile), "cuaa_changed": cuaa_changed})
            staff_alerts.publish("compliance.updated", customer_id=customer.id, campaign_id=campaign.id)
    warnings = []
    if "forecast_yield_percent" in changed and profile.forecast_yield_percent is not None:
        position = evaluate(customer.id, campaign=campaign)
        warnings = [w for w in position.warnings if w["code"] == "forecast_below_history"]
    return customer, warnings


# --- the policy and the campaign's yield --------------------------------------------------------


def policy_body(policy=None):
    policy = policy or current_policy()
    ctx = Context(policy=policy)
    mill, batches = ctx.mill_history()
    return {
        "self_use_cap_kg": text(policy.self_use_cap_kg),
        "self_use_prewarning_ratio": str(policy.self_use_prewarning_ratio),
        "self_use_policy": policy.self_use_policy,
        "forecast_yield_mode": policy.forecast_yield_mode,
        "forecast_yield_percent": text(policy.forecast_yield_percent),
        "forecast_yield_fallback_percent": str(policy.forecast_yield_fallback_percent),
        "oil_correction_roles": policy.oil_correction_roles,
        "oil_correction_four_eyes_percent": text(policy.oil_correction_four_eyes_percent),
        "oil_edit_lock": policy.oil_edit_lock,
        "legal_threshold_kg": str(ctx.legal_kg),
        "threshold_kg": str(ctx.threshold_kg),
        "mill_history_yield_percent": text(mill),
        "mill_history_batches": batches,
        "campaigns": campaigns_body(ctx),
        "updated_at": policy.updated_at.isoformat() if policy.updated_at else None,
        "updated_by": policy.updated_by.get_username() if policy.updated_by_id else None,
    }


def _policy_snapshot(policy):
    return {name: text(getattr(policy, name)) for name in POLICY_FIELDS}


def _choice(data, name, choices, values, errors):
    if name in data:
        if data[name] not in choices:
            errors[name] = "Valore non valido."
        values[name] = data[name]


def clean_policy(data):
    """The fields of the ``compliance`` section in ``data``, validated. A field of another
    section, or an unknown one: 400 ``invalid_policy``; a cap above the law: 400
    ``cap_above_legal``."""
    if not isinstance(data, dict):
        raise ComplianceError(400, "invalid_policy", "Regole non valide.", errors={})
    errors, values = FieldErrors(), {}
    sections = {name: section for section, names in AdminPolicy.SECTIONS.items() for name in names}
    for name in sorted(set(data) - set(POLICY_FIELDS)):
        errors[name] = (f"Campo della sezione «{sections[name]}»: si modifica nella sua scheda."
                        if name in sections else "Campo sconosciuto.")
    if "self_use_cap_kg" in data:
        values["self_use_cap_kg"] = parse_amount(data["self_use_cap_kg"], "self_use_cap_kg", errors=errors, minimum=ZERO,
                                                 exclusive_minimum=True, maximum=Decimal("999999.99"), allow_null=True)
    if "self_use_prewarning_ratio" in data:
        values["self_use_prewarning_ratio"] = parse_amount(
            data["self_use_prewarning_ratio"], "self_use_prewarning_ratio", errors=errors, minimum=Decimal("0.50"),
            maximum=Decimal("0.99"),
        )
    _choice(data, "self_use_policy", dict(AdminPolicy.SELF_USE_POLICY_CHOICES), values, errors)
    _choice(data, "forecast_yield_mode", dict(AdminPolicy.FORECAST_MODE_CHOICES), values, errors)
    _choice(data, "oil_correction_roles", dict(AdminPolicy.ROLE_GROUP_CHOICES), values, errors)
    _choice(data, "oil_edit_lock", dict(AdminPolicy.OIL_LOCK_CHOICES), values, errors)
    if "forecast_yield_percent" in data:
        values["forecast_yield_percent"] = parse_amount(
            data["forecast_yield_percent"], "forecast_yield_percent", errors=errors, minimum=ZERO, exclusive_minimum=True,
            maximum=MAX_YIELD, allow_null=True,
        )
    if "forecast_yield_fallback_percent" in data:
        values["forecast_yield_fallback_percent"] = parse_amount(
            data["forecast_yield_fallback_percent"], "forecast_yield_fallback_percent", errors=errors, minimum=ZERO,
            exclusive_minimum=True, maximum=MAX_YIELD,
        )
    if "oil_correction_four_eyes_percent" in data:
        values["oil_correction_four_eyes_percent"] = parse_amount(
            data["oil_correction_four_eyes_percent"], "oil_correction_four_eyes_percent", errors=errors, minimum=ZERO,
            maximum=MAX_PERCENT, allow_null=True,
        )
    if errors:
        raise ComplianceError(400, errors.code("invalid_policy"), "Regole non valide.", errors=dict(errors))
    return values


def update_policy(data, *, actor):
    """PATCH of the ``compliance`` section: ``(policy, warnings)``; audit ``policy.changed``."""
    values = clean_policy(data)
    with transaction.atomic():
        AdminPolicy.get_current()
        policy = AdminPolicy.objects.select_for_update().get(pk=1)
        cap = values.get("self_use_cap_kg", policy.self_use_cap_kg)
        if "self_use_cap_kg" in values and cap is not None:
            legal = q2(thresholds.value(thresholds.FASCICOLO_SELF_USE_MAX))
            if cap > legal:
                raise ComplianceError(400, "cap_above_legal",
                                      f"Il tetto non può superare la soglia di legge ({legal} kg).", legal_threshold_kg=str(legal))
        before = _policy_snapshot(policy)
        changed = [name for name, value in values.items() if getattr(policy, name) != value]
        for name in changed:
            setattr(policy, name, values[name])
        if changed:
            policy.updated_by = actor if getattr(actor, "is_authenticated", False) else None
            policy.save()
            audit("policy.changed", {"section": "compliance", "fields": changed}, actor=actor, target=policy,
                  before=before, after=_policy_snapshot(policy))
    warnings = []
    manual = policy.forecast_yield_percent
    if "forecast_yield_percent" in changed and manual is not None:
        mill, _count = Context(policy=policy).mill_history()
        if mill is not None and manual < mill:
            warnings.append({"code": "forecast_below_history", "yield_percent": str(manual), "history_yield_percent": str(mill)})
    return policy, warnings


def update_campaign_yield(campaign_id, data, *, actor):
    """PATCH of a campaign's prudent yield (``{forecast_yield_percent}``, null = none):
    ``(campaign, warnings)``; audit ``compliance.campaign_changed``."""
    errors = FieldErrors()
    if not isinstance(data, dict) or "forecast_yield_percent" not in data:
        raise ComplianceError(400, "invalid_campaign", "Indica forecast_yield_percent.",
                              errors={"forecast_yield_percent": "Obbligatorio."})
    for name in sorted(set(data) - {"forecast_yield_percent"}):
        errors[name] = "Campo sconosciuto."
    value = parse_amount(data["forecast_yield_percent"], "forecast_yield_percent", errors=errors, minimum=ZERO,
                         exclusive_minimum=True, maximum=MAX_YIELD, allow_null=True)
    if errors:
        raise ComplianceError(400, errors.code("invalid_campaign"), "Resa non valida.", errors=dict(errors))
    with transaction.atomic():
        campaign = Campaign.objects.select_for_update().filter(pk=campaign_id).first()
        if campaign is None:
            raise ComplianceError(404, "not_found", "Campagna non trovata.")
        before = text(campaign.forecast_yield_percent)
        if campaign.forecast_yield_percent != value:
            campaign.forecast_yield_percent = value
            campaign.save(update_fields=["forecast_yield_percent"])
            audit("compliance.campaign_changed", {"campaign_id": campaign.id, "label": campaign.label},
                  actor=actor, target=campaign, before={"forecast_yield_percent": before},
                  after={"forecast_yield_percent": text(value)})
            staff_alerts.publish("compliance.updated", campaign_id=campaign.id)
    warnings = []
    if value is not None:
        mill, _count = Context(campaign).mill_history()
        if mill is not None and value < mill:
            warnings.append({"code": "forecast_below_history", "yield_percent": str(value), "history_yield_percent": str(mill)})
    return campaign, warnings


# --- the legal thresholds -------------------------------------------------------------------------


def threshold_body(row, *, today=None):
    today = today or timezone.localdate()
    return {
        "id": row.id,
        "code": row.code,
        "value": format(row.value.normalize(), "f"),
        "unit": row.unit,
        "period": row.period,
        "valid_from": row.valid_from.isoformat(),
        "valid_to": row.valid_to.isoformat() if row.valid_to else None,
        "source_title": row.source_title,
        "source_url": row.source_url,
        "notes": row.notes,
        "in_force": row.valid_from <= today and (row.valid_to is None or row.valid_to >= today),
        "editable_value": row.valid_from > today,
    }


def thresholds_body():
    today = timezone.localdate()
    rows = list(RegulatoryThreshold.objects.order_by("code", "-valid_from"))
    in_force = {}
    for row in rows:  # the row of each code in force today: the latest started one still valid
        if row.code not in in_force and row.valid_from <= today and (row.valid_to is None or row.valid_to >= today):
            in_force[row.code] = row.id
    bodies = []
    for row in rows:
        body = threshold_body(row, today=today)
        body["in_force"] = in_force.get(row.code) == row.id
        bodies.append(body)
    return bodies


def _threshold_texts(data, errors):
    values = {}
    for name, limit in (("source_title", 200), ("source_url", 500), ("notes", 2000)):
        if name in data:
            value = data[name] if data[name] is not None else ""
            if not isinstance(value, str) or len(value) > limit:
                errors[name] = f"Testo di al massimo {limit} caratteri."
                continue
            value = value.strip()
            if name == "source_url" and value and not value.lower().startswith(("http://", "https://")):
                errors[name] = "Indirizzo http(s) non valido."
            values[name] = value
    return values


def _threshold_value(data, errors):
    return parse_amount(data.get("value"), "value", errors=errors, minimum=ZERO, maximum=Decimal("9999999999.9999"),
                        places=Decimal("0.0001"))


def create_threshold(data, *, actor):
    """A new dated version of a legal threshold (superuser): ``{code, value, valid_from,
    source_title, source_url, notes}``; unit and period come from the code's other versions."""
    if not isinstance(data, dict):
        raise ComplianceError(400, "invalid_threshold", "Soglia non valida.", errors={})
    errors = FieldErrors()
    code = data.get("code") if isinstance(data.get("code"), str) else ""
    code = code.strip().upper()
    template = RegulatoryThreshold.objects.filter(code=code).order_by("-valid_from").first() if code else None
    if not code:
        errors["code"] = "Obbligatorio."
    elif template is None and code not in thresholds.CODES:
        errors["code"] = "Codice di soglia sconosciuto."
    value = _threshold_value(data, errors)
    valid_from = _date_value(data.get("valid_from"), "valid_from", errors)
    if valid_from is None and "valid_from" not in errors:
        errors["valid_from"] = "Obbligatorio."
    elif valid_from is not None and valid_from < timezone.localdate():
        # a version dated in the past would change what was already checked (and around the
        # PATCH's threshold_in_force): the law of a past day stays as it was recorded
        errors["valid_from"] = "Una nuova versione parte da oggi o da una data futura."
    texts = _threshold_texts(data, errors)
    if template is None and code in thresholds.CODES and "code" not in errors:
        errors["code"] = "Nessuna versione di questa soglia da cui ricavare unità e periodo."
    if errors:
        raise ComplianceError(400, errors.code("invalid_threshold"), "Soglia non valida.", errors=dict(errors))
    exists = ComplianceError(409, "threshold_exists", "Esiste già una versione di questa soglia con la stessa data.")
    try:
        with transaction.atomic():
            if RegulatoryThreshold.objects.filter(code=code, valid_from=valid_from).exists():
                raise exists
            row = RegulatoryThreshold.objects.create(code=code, value=value, unit=template.unit, period=template.period,
                                                     valid_from=valid_from, **texts)
            audit("threshold.changed", {"threshold_id": row.id, "code": code, "action": "created"}, actor=actor, target=row,
                  before=None, after=_threshold_snapshot(row))
    except IntegrityError:  # a concurrent POST of the same version (uq_threshold_code_valid_from)
        raise exists from None
    return row


def _threshold_snapshot(row):
    return {"code": row.code, "value": str(row.value), "valid_from": row.valid_from.isoformat(),
            "valid_to": row.valid_to.isoformat() if row.valid_to else None, "source_title": row.source_title,
            "source_url": row.source_url}


def update_threshold(threshold_id, data, *, actor):
    """PATCH of a version (superuser): the value only while it is not in force yet
    (``valid_from`` after today; otherwise 409 ``threshold_in_force``), source and notes always."""
    if not isinstance(data, dict):
        raise ComplianceError(400, "invalid_threshold", "Soglia non valida.", errors={})
    errors = FieldErrors()
    for name in sorted(set(data) - {"value", *THRESHOLD_TEXT_FIELDS}):
        errors[name] = "Campo non modificabile."
    value = _threshold_value(data, errors) if "value" in data else None
    texts = _threshold_texts(data, errors)
    if errors:
        raise ComplianceError(400, errors.code("invalid_threshold"), "Soglia non valida.", errors=dict(errors))
    with transaction.atomic():
        row = RegulatoryThreshold.objects.select_for_update().filter(pk=threshold_id).first()
        if row is None:
            raise ComplianceError(404, "not_found", "Soglia non trovata.")
        before = _threshold_snapshot(row)
        changed = []
        if value is not None and value != row.value:
            if row.valid_from <= timezone.localdate():
                raise ComplianceError(409, "threshold_in_force",
                                      "La soglia è già in vigore: per cambiarne il valore crea una nuova versione datata.")
            row.value = value
            changed.append("value")
        for name, value_text in texts.items():
            if getattr(row, name) != value_text:
                setattr(row, name, value_text)
                changed.append(name)
        if changed:
            row.save(update_fields=changed)
            audit("threshold.changed", {"threshold_id": row.id, "code": row.code, "action": "updated", "fields": changed},
                  actor=actor, target=row, before=before, after=_threshold_snapshot(row))
    return row


# --- the customer's transport document on a weighing (R12) ---------------------------------------


def customer_document_body(weighing, *, changed=None):
    body = {
        "weighing_id": weighing.id,
        "version": weighing.version,
        "customer_document": {
            "number": weighing.customer_document_number,
            "date": weighing.customer_document_date.isoformat() if weighing.customer_document_date else None,
        },
    }
    if changed is not None:
        body["changed"] = changed
    return body


def _document_role_check(weighing, ticket, role):
    """Who edits the document: intake before the validation, the office until the milling, then
    the administrators (the rules of the F2 provenance)."""
    if weighing.is_validated and role not in STAFF:
        raise ComplianceError(403, "weighing_validated", "Pesata validata: il documento del cliente lo corregge l'ufficio.")
    if ticket is not None and ticket.status in MILLED_STATUSES and role not in ADMINS:
        raise ComplianceError(409, "partita_milling",
                              "La partita è già in molitura: il documento del cliente lo corregge un amministratore.",
                              queue_ticket_id=ticket.id, current_status=ticket.status)


def update_customer_document(weighing_id, data, *, actor, expected_version=None):
    """PUT of ``{number, date}`` of a weighing: ``(weighing, changed)``; audit
    ``weighing.customer_document_changed``. The date is not in the future and at most 365 days
    old; a date needs a number."""
    errors = {}
    if not isinstance(data, dict):
        raise ComplianceError(400, "invalid_document", "Documento non valido.", errors={})
    for name in sorted(set(data) - {"number", "date"}):
        errors[name] = "Campo sconosciuto."
    number = data.get("number")
    if number is None:
        number = ""
    if not isinstance(number, str) or len(number.strip()) > MAX_DOCUMENT_NUMBER:
        errors["number"] = f"Testo di al massimo {MAX_DOCUMENT_NUMBER} caratteri."
        number = ""
    number = number.strip()
    day = _date_value(data.get("date"), "date", errors)
    today = timezone.localdate()
    if day is not None:
        if day > today:
            errors["date"] = "La data non può essere futura."
        elif day < today - timedelta(days=DOCUMENT_MAX_AGE_DAYS):
            errors["date"] = f"Data più vecchia di {DOCUMENT_MAX_AGE_DAYS} giorni."
        if not number and "number" not in errors:
            errors["number"] = "Indica il numero del documento."
    if errors:
        raise ComplianceError(400, "invalid_document", "Documento non valido.", errors=errors)
    with transaction.atomic():
        weighing = Weighing.objects.select_for_update(of=("self",)).filter(pk=weighing_id).first()
        if weighing is None:
            raise ComplianceError(404, "not_found", "Pesata non trovata.")
        ticket = QueueTicket.objects.select_for_update().get(pk=weighing.queue_ticket_id) if weighing.queue_ticket_id else None
        _document_role_check(weighing, ticket, user_role(actor))
        check_version(weighing, expected_version)
        before = {"number": weighing.customer_document_number,
                  "date": weighing.customer_document_date.isoformat() if weighing.customer_document_date else None}
        if weighing.customer_document_number == number and weighing.customer_document_date == day:
            return weighing, False
        weighing.customer_document_number = number
        weighing.customer_document_date = day
        weighing.save(update_fields=["customer_document_number", "customer_document_date"])
        audit("weighing.customer_document_changed", {
            "weighing_id": weighing.id, "customer_id": weighing.customer_id, "queue_ticket_id": weighing.queue_ticket_id,
        }, actor=actor, target=weighing, before=before,
            after={"number": number, "date": day.isoformat() if day else None})
        return weighing, True


# --- oil corrections ------------------------------------------------------------------------------


def _reason(value, *, maximum=MAX_REASON):
    reason = value.strip() if isinstance(value, str) else ""
    if not MIN_REASON <= len(reason) <= maximum:
        raise ComplianceError(400, "reason_required", f"Indica il motivo (da {MIN_REASON} a {maximum} caratteri).",
                              errors={"reason": f"Da {MIN_REASON} a {maximum} caratteri."})
    return reason


def _correction_quantity(data):
    """``(oil_kg, oil_liters)`` of a request: exactly one, a positive number (400 ``invalid_oil``)."""
    try:
        oil_kg = oil_service.parse_decimal(data.get("oil_kg"), "oil_kg")
        oil_liters = oil_service.parse_decimal(data.get("oil_liters"), "oil_liters")
    except oil_service.OilError as exc:
        raise ComplianceError(400, "invalid_oil", str(exc)) from None
    if (oil_kg is None) == (oil_liters is None):
        raise ComplianceError(400, "invalid_oil", "Indica l'olio corretto in kg oppure in litri.")
    if (oil_kg if oil_kg is not None else oil_liters) <= 0:
        raise ComplianceError(400, "invalid_oil", "L'olio corretto deve essere maggiore di zero.")
    return oil_kg, oil_liters


def _locked_batch(batch_id):
    """The ticket and the batch of ``batch_id`` locked in the order of §1.4 (ticket, batch)."""
    ticket_id = MillingBatch.objects.filter(pk=batch_id).values_list("ticket_id", flat=True).first()
    if ticket_id is None:
        raise ComplianceError(404, "not_found", "Molitura non trovata.")
    ticket = QueueTicket.objects.select_for_update(of=("self",)).select_related("customer").get(pk=ticket_id)
    batch = MillingBatch.objects.select_for_update().get(pk=batch_id)
    batch.ticket = ticket
    return ticket, batch


def _locked_correction(correction_id):
    row = OilCorrection.objects.filter(pk=correction_id).values_list("batch_id", flat=True).first()
    if row is None:
        raise ComplianceError(404, "not_found", "Correzione non trovata.")
    ticket, batch = _locked_batch(row)
    correction = OilCorrection.objects.select_for_update().get(pk=correction_id)
    return ticket, batch, correction


def _batch_kg_now(batch):
    density = batch.oil_density_kg_per_l or oil_service.configured_density()
    return _batch_kg(batch.oil_kg, batch.oil_liters, density, density) or ZERO


def _correction_payload(correction, ticket, **extra):
    return {"correction_id": correction.id, "batch_id": correction.batch_id, "ticket_id": ticket.id,
            "queue_number": ticket.queue_number, "customer_number": ticket.customer.customer_number,
            "deviation_percent": str(correction.deviation_percent),
            "requires_second_approval": correction.requires_second_approval, **extra}


def _correction_values(correction, side):
    return {"oil_kg": str(getattr(correction, f"{side}_kg")), "oil_liters": str(getattr(correction, f"{side}_liters")),
            "unit": correction.measured_unit if side == "after" else correction.before_unit,
            "density": str(correction.density)}


def _actor(actor):
    return actor if getattr(actor, "is_authenticated", False) else None


def _apply(correction, ticket, batch, *, actor):
    """Apply ``correction`` (locked, with its ticket and batch): the oil, the audit, the hooks,
    the reconciliation and the events. Returns the warnings."""
    before = oil_service.snapshot(batch)
    quantity = oil_service.OilQuantity(oil_kg=correction.after_kg, oil_liters=correction.after_liters,
                                       density=correction.density, unit=correction.measured_unit)
    fields = oil_service.apply(batch, quantity, ticket.olives_kg)
    batch.save(update_fields=fields)
    correction.status = OilCorrection.STATUS_APPLIED
    correction.decided_at = timezone.now()
    correction.save(update_fields=["status", "decided_by", "decided_at", "decision_note"])
    audit("milling.oil_corrected", {
        "batch_id": batch.id, "ticket_id": ticket.id, "correction_id": correction.id,
        "deviation_percent": str(correction.deviation_percent), "reason": correction.reason,
    }, actor=actor, target=ticket, before=before, after=oil_service.snapshot(batch))
    stock.on_oil_corrected(batch, correction, actor=actor)
    sian_hooks.on_oil_corrected(batch, correction, actor=actor)
    reconciliation.refresh(ticket=ticket)
    from .queue import publish_ticket_updated  # queue imports this module

    publish_ticket_updated(ticket, actor=actor, batch_id=batch.id)
    staff_alerts.publish("oil_correction.decided", actor=actor, id=correction.id, status=correction.status, ticket_id=ticket.id)
    if OilSettlement.objects.filter(ticket_id=ticket.id).exists():
        return [{"code": "settlement_unchanged"}]
    return []


def request_correction(batch_id, data, *, actor):
    """POST /milling-batches/{id}/oil-corrections/: ``(correction, applied, warnings)``."""
    if not isinstance(data, dict):
        raise ComplianceError(400, "invalid_oil", "Indica l'olio corretto e il motivo.")
    reason = _reason(data.get("reason"))
    oil_kg, oil_liters = _correction_quantity(data)
    with transaction.atomic():
        ticket, batch = _locked_batch(batch_id)
        if ticket.status not in CORRECTABLE_STATUSES or not _has_oil(batch):
            raise ComplianceError(409, "correction_not_allowed",
                                  "Si corregge solo l'olio di una molitura completata, con l'olio registrato.",
                                  current_status=ticket.status, batch_id=batch.id)
        pending = OilCorrection.objects.select_for_update().filter(batch=batch, status=OilCorrection.STATUS_PENDING).first()
        if pending is not None:
            raise ComplianceError(409, "correction_pending", "C'è già una correzione in attesa della seconda conferma.",
                                  correction_id=pending.id, batch_id=batch.id)
        density = Decimal(batch.oil_density_kg_per_l or oil_service.configured_density())
        try:
            after = oil_service.normalize(oil_kg=oil_kg, oil_liters=oil_liters, density=density)
            oil_service.liters_per_kg(after.oil_liters, ticket.olives_kg)
        except oil_service.OilError as exc:
            raise ComplianceError(400, "invalid_oil", str(exc)) from None
        before_kg = _batch_kg_now(batch)
        before_liters = q2(batch.oil_liters or 0)
        if after.oil_kg == before_kg and after.oil_liters == before_liters:
            raise ComplianceError(400, "same_value", "L'olio indicato è uguale a quello registrato.")
        deviation = q2(abs(after.oil_kg - before_kg) / before_kg * HUNDRED)
        policy = current_policy()
        threshold = policy.oil_correction_four_eyes_percent
        requires = threshold is not None and deviation > threshold
        correction = OilCorrection.objects.create(
            batch=batch, status=OilCorrection.STATUS_PENDING, reason=reason, measured_unit=after.unit,
            before_kg=before_kg, before_liters=before_liters, before_unit=batch.oil_measured_unit or "",
            density=after.density, after_kg=after.oil_kg, after_liters=after.oil_liters, deviation_percent=deviation,
            requires_second_approval=requires, requested_by=_actor(actor),
            requested_by_username=actor.get_username() if _actor(actor) else "",
        )
        audit("oil_correction.requested", _correction_payload(correction, ticket, reason=reason), actor=actor,
              target=ticket, before=_correction_values(correction, "before"), after=_correction_values(correction, "after"))
        if requires:
            staff_alerts.publish("oil_correction.requested", actor=actor, id=correction.id, batch_id=batch.id, ticket_id=ticket.id)
            return correction, False, []
        correction.decided_by = _actor(actor)
        warnings = _apply(correction, ticket, batch, actor=actor)
        return correction, True, warnings


def _same_user(correction, actor):
    if correction.requested_by_id is not None:
        return correction.requested_by_id == getattr(actor, "id", None)
    return bool(correction.requested_by_username) and correction.requested_by_username == actor.get_username()


def _pending(correction):
    if correction.status != OilCorrection.STATUS_PENDING:
        raise ComplianceError(409, "correction_not_pending", "La correzione non è più in attesa.",
                              correction_id=correction.id, current_status=correction.status)


def approve_correction(correction_id, *, actor):
    """The second approval (another user of the policy's roles): ``(correction, warnings)``."""
    with transaction.atomic():
        ticket, batch, correction = _locked_correction(correction_id)
        _pending(correction)
        if _same_user(correction, actor):
            raise ComplianceError(409, "four_eyes_same_user", "La seconda conferma spetta a un altro utente.",
                                  correction_id=correction.id)
        # the batch's kg through the density the request used (never the configuration of now)
        now_kg = _batch_kg(batch.oil_kg, batch.oil_liters, batch.oil_density_kg_per_l or correction.density, correction.density) or ZERO
        if now_kg != correction.before_kg or q2(batch.oil_liters or 0) != correction.before_liters:
            raise ComplianceError(409, "correction_stale",
                                  "L'olio della molitura è cambiato dopo la richiesta: annullala e chiedine una nuova.",
                                  correction_id=correction.id, batch_id=batch.id)
        correction.decided_by = _actor(actor)
        audit("oil_correction.approved", _correction_payload(correction, ticket), actor=actor, target=ticket)
        warnings = _apply(correction, ticket, batch, actor=actor)
        return correction, warnings


def reject_correction(correction_id, data, *, actor):
    reason = _reason((data or {}).get("reason") if isinstance(data, dict) else None)
    with transaction.atomic():
        ticket, _batch, correction = _locked_correction(correction_id)
        _pending(correction)
        if _same_user(correction, actor):
            raise ComplianceError(409, "four_eyes_same_user",
                                  "Chi ha chiesto la correzione la annulla, non la respinge.", correction_id=correction.id)
        correction.status = OilCorrection.STATUS_REJECTED
        correction.decided_by = _actor(actor)
        correction.decided_at = timezone.now()
        correction.decision_note = reason
        correction.save(update_fields=["status", "decided_by", "decided_at", "decision_note"])
        audit("oil_correction.rejected", _correction_payload(correction, ticket, reason=reason), actor=actor, target=ticket)
        staff_alerts.publish("oil_correction.decided", actor=actor, id=correction.id, status=correction.status, ticket_id=ticket.id)
        return correction


def cancel_correction(correction_id, data, *, actor):
    """The requester (or an administrator) withdraws a pending correction."""
    note = (data or {}).get("reason") if isinstance(data, dict) else None
    note = note.strip()[:MAX_REASON] if isinstance(note, str) else ""
    with transaction.atomic():
        ticket, _batch, correction = _locked_correction(correction_id)
        same = _same_user(correction, actor)
        if not same and user_role(actor) not in ADMINS:
            raise ComplianceError(403, "not_requester", "Annulla la correzione chi l'ha chiesta, o un amministratore.")
        _pending(correction)
        correction.status = OilCorrection.STATUS_CANCELLED
        # the requester never "decides" its own correction (CHECK oil_correction_four_eyes): the audit keeps the actor
        correction.decided_by = None if same else _actor(actor)
        correction.decided_at = timezone.now()
        correction.decision_note = note
        correction.save(update_fields=["status", "decided_by", "decided_at", "decision_note"])
        audit("oil_correction.cancelled", _correction_payload(correction, ticket), actor=actor, target=ticket)
        staff_alerts.publish("oil_correction.decided", actor=actor, id=correction.id, status=correction.status, ticket_id=ticket.id)
        return correction


def correction_body(correction, *, user=None, role=None, policy_roles=None):
    """A correction for the API (STAFF): kg and litres as strings, who and when, and what
    ``user`` may do with it (``can_approve``, ``can_cancel``)."""
    ticket = correction.batch.ticket
    body = {
        "id": correction.id,
        "batch_id": correction.batch_id,
        "ticket_id": ticket.id,
        "queue_number": ticket.queue_number,
        "customer_number": ticket.customer.customer_number,
        "status": correction.status,
        "reason": correction.reason,
        "measured_unit": correction.measured_unit,
        "before_kg": str(correction.before_kg),
        "before_liters": str(correction.before_liters),
        "before_unit": correction.before_unit,
        "density": str(correction.density),
        "after_kg": str(correction.after_kg),
        "after_liters": str(correction.after_liters),
        "deviation_percent": str(correction.deviation_percent),
        "requires_second_approval": correction.requires_second_approval,
        "requested_by_id": correction.requested_by_id,
        "requested_by_username": correction.requested_by_username,
        "requested_at": timezone.localtime(correction.requested_at).isoformat() if correction.requested_at else None,
        "decided_by_id": correction.decided_by_id,
        "decided_by_username": correction.decided_by.get_username() if correction.decided_by_id else None,
        "decided_at": timezone.localtime(correction.decided_at).isoformat() if correction.decided_at else None,
        "decision_note": correction.decision_note,
    }
    if user is not None:
        pending = correction.status == OilCorrection.STATUS_PENDING
        same = _same_user(correction, user)
        body["can_approve"] = pending and not same and role in (policy_roles or ())
        body["can_cancel"] = pending and (same or role in ADMINS)
    return body
