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

Domain review of wave E (docs/specs/amministrazione-revisione-ondata-e.md):
- A1: the molenda of a producer without a fascicolo follows ``self_use_policy`` (a structured
  reason and ``compliance.override`` with ``kind: molenda``, or a refusal), evaluated on the CUAA
  group in the campaign of the milling; the start of a milling whose price list has a molenda
  warns ``MOLENDA_WITHOUT_FASCICOLO``;
- A2, A3: the four eyes on the deviation from the oil measured at the completion (cumulative) and
  on any correction across the fascicolo threshold of a producer without one;
- A4: ``oil_edit_lock`` defaults to ``completion`` (a milling completed without oil still gets
  its first measure);
- A5: the group's state (one member's fascicolo, the most restrictive destination,
  ``COMPLIANCE_PROFILE_CONFLICT``); A6: without the legal threshold the guard follows the policy;
  A7: the guard's manual yield never below the history; A8: structured reasons and the fascicolo
  carried to the next campaign as ``to_reconfirm``; A9: the free weighings of the previous
  campaign's last days; A10: the customer's document never after the weighing; A11: the monthly
  registration of the mixed destination; A12: a past threshold version with a reason.

Wave H (H0-1): the fascicolo rule is the customer's: an own partita (conto proprio, no customer) is
not guarded at its start (``guard_milling_start`` gives no warning; the suppliers' fascicolo is
checked at the intake by WH-P) and an oil correction of its batch never crosses a customer's
threshold; the audit of its corrections carries ``customer_number`` null.
"""

import logging
import math
from dataclasses import dataclass, field
from datetime import date, datetime, time, timedelta
from decimal import Decimal, InvalidOperation

from django.db import IntegrityError, transaction
from django.db.models import F, Value
from django.db.models.functions import Coalesce, NullIf, Replace, Upper
from django.utils import timezone
from django.utils.dateparse import parse_date

from ..errors import DomainError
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
from .common import CENT, quantize
from .partita import customer_number_of, is_third_party

logger = logging.getLogger(__name__)

TRANSFER_KINDS = ("molenda", "oil_payment")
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
# domain review (amministrazione-revisione-ondata-e.md): A8, A5 and A1
FASCICOLO_TO_RECONFIRM = "FASCICOLO_TO_RECONFIRM"
COMPLIANCE_PROFILE_CONFLICT = "COMPLIANCE_PROFILE_CONFLICT"
MOLENDA_WITHOUT_FASCICOLO = "MOLENDA_WITHOUT_FASCICOLO"
THRESHOLD_MISSING = "threshold_missing"
SEVERITY = {
    FASCICOLO_REQUIRED: "danger",
    FASCICOLO_NEAR_LIMIT: "warning",
    FASCICOLO_TO_RECONFIRM: "warning",
    COMPLIANCE_PROFILE_CONFLICT: "warning",
    COMPLIANCE_PROFILE_MISSING: "info",
    CUSTOMER_REGISTER_REQUIRED: "info",
    MONTHLY_REGISTRATION_EXCEEDED: "info",
}
GREEN, YELLOW, RED = "green", "yellow", "red"
STATUSES = (GREEN, YELLOW, RED)
STATUS_RANK = {RED: 0, YELLOW: 1, GREEN: 2}

P = CustomerCampaignProfile
# a fascicolo of the previous campaign not confirmed again yet still counts (A8), with its code
FASCICOLO_OK = (P.FASCICOLO_PRESENT, P.FASCICOLO_VERIFIED, P.FASCICOLO_TO_RECONFIRM)
# the states that carry over to the next campaign as "to be confirmed again" (A8)
FASCICOLO_CARRIED = (P.FASCICOLO_PRESENT, P.FASCICOLO_VERIFIED)
SALE_DESTINATIONS = (P.DESTINATION_SALE_OWN, P.DESTINATION_SOLD_TO_MILL, P.DESTINATION_MIXED)
REGISTER_DESTINATIONS = (P.DESTINATION_SALE_OWN, P.DESTINATION_MIXED)
# the monthly registration (R3) also for the mixed destination (A11)
MONTHLY_DESTINATIONS = (P.DESTINATION_SALE_OWN, P.DESTINATION_MIXED)
DESTINATIONS = tuple(choice for choice, _label in P.DESTINATION_CHOICES)
FASCICOLO_STATUSES = tuple(choice for choice, _label in P.FASCICOLO_CHOICES)
# the destination of a CUAA group is its most restrictive one (A5): the higher, the more duties
DESTINATION_RANK = {
    P.DESTINATION_UNKNOWN: 0, P.DESTINATION_SELF_USE: 1, P.DESTINATION_SOLD_TO_MILL: 2, P.DESTINATION_SALE_OWN: 3,
    P.DESTINATION_MIXED: 4,
}
OPEN_TICKET_STATUSES = (
    QueueTicket.STATUS_REGISTERED, QueueTicket.STATUS_ACCEPTED, QueueTicket.STATUS_QUEUED, QueueTicket.STATUS_MILLING,
)
MILLED_STATUSES = (QueueTicket.STATUS_MILLING, QueueTicket.STATUS_COMPLETED, QueueTicket.STATUS_COLLECTED)
CORRECTABLE_STATUSES = (QueueTicket.STATUS_COMPLETED, QueueTicket.STATUS_COLLECTED)
# the tank movements of a milling's own oil (its T0B load and the corrections of it): they never
# lock the oil, the stock follows a reopening or a correction (ADM2-P11, ADM2-P12)
# the movements of the milling's own oil (WH-P: the load of an own milling into the mill's tank)
OWN_MOVEMENT_KINDS = (TankMovement.KIND_MILLING_LOAD, TankMovement.KIND_CORRECTION, TankMovement.KIND_OWN_MILLING_LOAD)

# reasons: a start over the threshold (10-200 characters), a correction and its decisions (10-300)
MIN_REASON = 10
MAX_GUARD_REASON = 200
# the structured reasons of an override (A8): the fascicolo is being set up at the CAA (with the
# date of the request), checked on the SIAN, or another reason (its text required)
REASON_CAA_PENDING = "caa_pending"
REASON_SIAN_VERIFIED = "sian_verified"
REASON_OTHER = "other"
OVERRIDE_REASON_CODES = (REASON_CAA_PENDING, REASON_SIAN_VERIFIED, REASON_OTHER)
REASON_TEXTS = {
    REASON_CAA_PENDING: "Fascicolo in costituzione presso il CAA",
    REASON_SIAN_VERIFIED: "Fascicolo verificato sul SIAN",
}
REASON_DATE_MAX_AGE_DAYS = 365
# a customer transport document older than the weighing by more than this many days: a warning
# (DPR 472/1996 art. 1 c. 3, A10)
DOCUMENT_EARLY_DAYS = 3
MAX_PREVIOUS_WEIGHINGS_DAYS = 120  # A9: the policy's days before the previous campaign's close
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


class ComplianceError(DomainError):
    """A start, an edit or a correction refused by the compliance rules: HTTP ``status``, a
    stable ``code`` and ``extra`` data (ids, kg as strings, codes and flags only). The queue
    view answers ``{"detail", "code", **extra}`` with ``status``."""

    default_detail = "Operazione non consentita dalle regole di conformità."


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


def text(value):
    return None if value is None else str(value)


def _kg_text(value):
    return None if value is None else str(quantize(value))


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


def previous_campaign(campaign):
    """The campaign before ``campaign`` (None when it was never opened)."""
    return Campaign.objects.filter(end_date__lt=campaign.start_date).order_by("-start_date").first()


def batch_campaign(batch):
    """The campaign the oil of ``batch`` counts in: the local date of its completion (§1.1),
    or today for a batch not completed."""
    moment = batch.completed_at if batch is not None and batch.completed_at else None
    return Campaign.for_date(timezone.localtime(moment).date() if moment else timezone.localdate())


def _batch_kg(oil_kg, oil_liters, density, configured):
    """The kg of a batch: its kg, else its litres × its density (the configured one for the
    batches without one); None without oil."""
    if oil_kg is not None and Decimal(oil_kg) > 0:
        return quantize(oil_kg)
    liters = Decimal(oil_liters or 0)
    if liters <= 0:
        return None
    return quantize(liters * Decimal(density if density is not None else configured))


def _yield(kg, olives_kg):
    if kg is None or not olives_kg or Decimal(olives_kg) <= 0:
        return None
    return quantize(kg / Decimal(olives_kg) * HUNDRED)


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

    def __init__(self, campaign=None, *, policy=None, guard=False):
        self.today = timezone.localdate()
        self.current = Campaign.current()
        self.campaign = campaign or self.current
        self.is_current = self.campaign.pk == self.current.pk
        self.policy = policy or current_policy()
        # the milling start guard: a manual yield never below the history's (A7)
        self.guard = guard
        self.density = read_density()
        self.start, self.end = campaign_range(self.campaign)
        self.history_start = timezone.make_aware(datetime.combine(_previous_campaign_start(self.campaign), time.min))
        # the free validated weighings of the last days of the previous campaign count too (A9)
        late_days = self.policy.self_use_previous_weighings_days
        self.free_start = self.start - timedelta(days=int(late_days if late_days is not None else 30))
        # the campaign whose fascicolo carries over as "to be confirmed again" (A8)
        self.previous = previous_campaign(self.campaign)
        self.on = min(self.today, self.campaign.end_date)
        self.legal_row = thresholds.in_force(thresholds.FASCICOLO_SELF_USE_MAX, on=self.on)
        self.legal_kg = quantize(self.legal_row.value)
        cap = self.policy.self_use_cap_kg
        # a policy may be stricter than the law, never looser (also when the law changes later)
        self.threshold_kg = min(quantize(cap), self.legal_kg) if cap is not None else self.legal_kg
        self.threshold_source = "policy" if cap is not None and quantize(cap) < self.legal_kg else "law"
        self.ratio = Decimal(self.policy.self_use_prewarning_ratio)
        self.prewarning_kg = quantize(self.threshold_kg * self.ratio)
        try:
            self.monthly_row = thresholds.in_force(thresholds.MONTHLY_REG_MAX, on=self.on)
            self.monthly_kg = quantize(self.monthly_row.value)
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
    # A5: the group's most restrictive destination; A12: the customer number of the group's first
    # member (the CSV's group column, "" alone); the members with their own profile and oil
    group_destination: str = ""
    group_key: str = ""
    members: list = field(default_factory=list)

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
        resolved = quantize(profile.forecast_yield_percent), YIELD_CUSTOMER
    elif ctx.campaign.forecast_yield_percent is not None:
        resolved = quantize(ctx.campaign.forecast_yield_percent), YIELD_CAMPAIGN
    elif history is not None:
        return history, history_source, history
    elif ctx.policy.forecast_yield_percent is not None:
        resolved = quantize(ctx.policy.forecast_yield_percent), YIELD_POLICY
    else:
        return quantize(ctx.policy.forecast_yield_fallback_percent), YIELD_FALLBACK, history
    if ctx.guard and history is not None and history > resolved[0]:
        # the guard never trusts a manual yield below the history (A7): the view keeps the manual
        # one with its warning, the SIAN never sees either
        return history, history_source, history
    return resolved[0], resolved[1], history


def _code(code, **extra):
    return {"code": code, "severity": SEVERITY[code], **extra}


def _cuaa_groups(customers):
    """``(groups, members)`` of ``customers`` (``{id: Customer}``): ``groups`` ``{customer_id:
    (member ids, sorted)}`` (the customers with the same effective CUAA; alone without one), and
    ``members`` ``{member_id: (customer_number, full_name)}`` of every member. One query."""
    cuaas = {effective_cuaa(customer) for customer in customers.values()} - {""}
    members_of = {}  # effective CUAA -> member ids
    members = {customer_id: (customer.customer_number, customer.full_name) for customer_id, customer in customers.items()}
    if cuaas:
        rows = Customer.objects.annotate(effective=_effective_cuaa_expression()).filter(effective__in=cuaas).values_list(
            "id", "effective", "customer_number", "full_name",
        )
        for member_id, effective, number, name in rows:
            members_of.setdefault(effective, set()).add(member_id)
            members[member_id] = (number, name)
    groups = {}
    for customer_id, customer in customers.items():
        effective = effective_cuaa(customer)
        groups[customer_id] = tuple(sorted(members_of.get(effective, {customer_id}) if effective else {customer_id}))
    return groups, members


@dataclass
class MemberProfile:
    """The profile of a member for a campaign as the evaluation reads it: the stored one, or the
    fascicolo carried over from the previous campaign (A8, ``carried``), or the defaults."""

    oil_destination: str = P.DESTINATION_UNKNOWN
    fascicolo_status: str = P.FASCICOLO_UNKNOWN
    fascicolo_checked_on: object = None
    external_oil_kg: Decimal = ZERO
    forecast_yield_percent: Decimal | None = None
    stored: bool = False
    carried: bool = False


def member_profiles(member_ids, campaign, previous=None) -> dict:
    """``{member_id: MemberProfile}`` of ``member_ids`` for ``campaign``: a member without a
    profile whose fascicolo was present or verified in ``previous`` shows it as
    ``to_reconfirm`` (A8). Two queries at most."""
    ids = list(member_ids)
    stored = {profile.customer_id: profile for profile in P.objects.filter(customer_id__in=ids, campaign=campaign)}
    result = {}
    for member_id, profile in stored.items():
        result[member_id] = MemberProfile(
            oil_destination=profile.oil_destination, fascicolo_status=profile.fascicolo_status,
            fascicolo_checked_on=profile.fascicolo_checked_on, external_oil_kg=quantize(profile.external_oil_kg),
            forecast_yield_percent=profile.forecast_yield_percent, stored=True,
            carried=profile.fascicolo_status == P.FASCICOLO_TO_RECONFIRM,
        )
    missing = [member_id for member_id in ids if member_id not in stored]
    if missing and previous is not None:
        rows = P.objects.filter(customer_id__in=missing, campaign=previous, fascicolo_status__in=FASCICOLO_CARRIED).values_list(
            "customer_id", "fascicolo_checked_on",
        )
        for member_id, checked_on in rows:
            result[member_id] = MemberProfile(fascicolo_status=P.FASCICOLO_TO_RECONFIRM, fascicolo_checked_on=checked_on,
                                              carried=True)
    for member_id in ids:
        result.setdefault(member_id, MemberProfile())
    return result


def group_state(group, profiles):
    """``(fascicolo_ok, destination, conflict_fields)`` of a CUAA group (A5): the fascicolo is
    valid when at least one member's is present or verified (or carried over), the destination
    is the most restrictive of the members', and the fields on which the members disagree
    (a fascicolo valid for some and not for others, two known destinations)."""
    states = [profiles[member] for member in group]
    fascicolo_ok = any(state.fascicolo_status in FASCICOLO_OK for state in states)
    destination = max((state.oil_destination for state in states), key=lambda value: DESTINATION_RANK.get(value, 0))
    conflicts = []
    if len(group) > 1:
        known = {state.fascicolo_status in FASCICOLO_OK for state in states if state.fascicolo_status != P.FASCICOLO_UNKNOWN}
        if len(known) > 1:
            conflicts.append("fascicolo_status")
        if len({state.oil_destination for state in states if state.oil_destination != P.DESTINATION_UNKNOWN}) > 1:
            conflicts.append("oil_destination")
    return fascicolo_ok, destination, conflicts


def group_fascicolo_ok(customer, *, campaign=None) -> bool:
    """Whether the CUAA group of ``customer`` has a valid fascicolo in ``campaign`` (default the
    current one), without any threshold (A1, A6). Four queries at most."""
    campaign = campaign or Campaign.current()
    groups, _members = _cuaa_groups({customer.pk: customer})
    group = groups[customer.pk]
    profiles = member_profiles(group, campaign, previous_campaign(campaign))
    return group_state(group, profiles)[0]


def evaluate_many(customer_ids, *, campaign=None, ctx=None) -> dict:
    """``{customer_id: Position}`` of ``customer_ids`` for ``campaign`` (default: the current
    one), with a constant number of queries whatever their number. Raises
    ``thresholds.ThresholdMissing`` when the legal threshold is missing.

    The state is the CUAA group's (A5): its fascicolo (one member's is enough), its most
    restrictive destination, its totals; ``COMPLIANCE_PROFILE_CONFLICT`` when its members
    disagree. A fascicolo of the previous campaign not confirmed again counts, with
    ``FASCICOLO_TO_RECONFIRM`` (A8)."""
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
    groups, members = _cuaa_groups(customers)
    all_ids = sorted({member for group in groups.values() for member in group})

    profiles = member_profiles(all_ids, ctx.campaign, ctx.previous)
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
        # the free weighings of this campaign and of the last days of the previous one (A9): an
        # older one never enqueued is no forecast
        tickets = QueueTicket.objects.filter(customer_id__in=all_ids, status__in=OPEN_TICKET_STATUSES).values_list(
            "customer_id", "olives_kg",
        )
        for member_id, olives in tickets:
            open_olives[member_id] = open_olives.get(member_id, ZERO) + Decimal(olives or 0)
        free = Weighing.objects.filter(
            customer_id__in=all_ids, is_validated=True, queue_ticket__isnull=True,
            occurred_at__gte=ctx.free_start, occurred_at__lt=ctx.end,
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
            resolved = _resolve_yield(ctx, profiles[member], group_history[group])
            member_yield[member] = resolved
            olives = open_olives.get(member, ZERO)
            member_forecast[member] = quantize(olives * resolved[0] / HUNDRED) if olives > 0 else ZERO

    positions = {}
    for customer_id, customer in customers.items():
        group = groups[customer_id]
        profile = profiles[customer_id]
        loaded_kg = quantize(sum((loaded.get(member, ZERO) for member in group), ZERO))
        external_kg = quantize(sum((profiles[member].external_oil_kg for member in group), ZERO))
        forecast_kg = quantize(sum((member_forecast[member] for member in group), ZERO)) if ctx.is_current else ZERO
        total_kg = loaded_kg + external_kg + forecast_kg
        fascicolo_ok, destination, conflicts = group_state(group, profiles)
        kg = {"total_kg": str(total_kg), "threshold_kg": str(ctx.threshold_kg)}
        codes = []
        required_reason = None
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
        carried = [member for member in group if profiles[member].carried]
        if fascicolo_ok and carried and not any(profiles[member].fascicolo_status in FASCICOLO_CARRIED for member in group):
            # valid only through a fascicolo of the previous campaign: the office confirms it again
            codes.append(_code(FASCICOLO_TO_RECONFIRM, customer_ids=carried))
        if conflicts:
            codes.append(_code(COMPLIANCE_PROFILE_CONFLICT, fields=conflicts))
        if ((profile.oil_destination == P.DESTINATION_UNKNOWN or profile.fascicolo_status == P.FASCICOLO_UNKNOWN)
                and customer_id in weighed):
            codes.append(_code(COMPLIANCE_PROFILE_MISSING))
        if destination in REGISTER_DESTINATIONS:
            codes.append(_code(CUSTOMER_REGISTER_REQUIRED))
        if (destination in MONTHLY_DESTINATIONS and ctx.monthly_kg is not None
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
            oil_destination=profile.oil_destination,
            fascicolo_status=profile.fascicolo_status,
            fascicolo_checked_on=profile.fascicolo_checked_on,
            has_profile=profile.stored,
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
            group_destination=destination,
            group_key=members[group[0]][0] if len(group) > 1 else "",
            members=[
                {"customer_id": member, "customer_number": members[member][0], "display_name": members[member][1],
                 "oil_destination": profiles[member].oil_destination, "fascicolo_status": profiles[member].fascicolo_status,
                 "fascicolo_ok": profiles[member].fascicolo_status in FASCICOLO_OK,
                 "fascicolo_carried_over": profiles[member].carried,
                 "loaded_kg": str(quantize(loaded.get(member, ZERO))), "external_kg": str(profiles[member].external_oil_kg),
                 "forecast_kg": str(member_forecast[member] if ctx.is_current else ZERO)}
                for member in group
            ],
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
        # A5: the state is the CUAA group's; the members with their own profile (STAFF only: the
        # office's form, never a CF, CUAA or VAT number)
        "group_destination": position.group_destination,
        "group_key": position.group_key,
        "members": [dict(member) for member in position.members] if position.group_size > 1 else [],
        "fascicolo_status": position.fascicolo_status,
        "fascicolo_carried_over": position.fascicolo_status == P.FASCICOLO_TO_RECONFIRM,
        "policy": ctx.policy.self_use_policy,
        "reason_codes": list(OVERRIDE_REASON_CODES),
        "is_current_campaign": ctx.is_current,
    }


# --- the structured reasons of an override (A8) -----------------------------------------------


def structured_reason(value, *, reason_code=None, reason_date=None):
    """The reason of an override (a start over the threshold, a molenda without a fascicolo):
    ``(reason, given)`` where ``reason`` is ``{reason_code, reason_date, note, reason}`` or None
    when it is missing or not valid, and ``given`` whether the request carried one at all.

    ``value``: the free text, or a dict ``{reason_code, reason_date, reason}`` (the delivery's
    confirmation item, the set-status body). The codes (A8): ``caa_pending`` (the fascicolo is
    being set up at the CAA: ``reason_date``, the day of the request, required, not in the future
    nor more than a year back), ``sian_verified`` (checked on the SIAN), ``other`` (the text of
    10 to 200 characters required). A text without a code is ``other`` (the clients before the
    structured reasons). ``reason`` is the text for the audit: the code's text, its date and the
    note, or the free text."""
    if isinstance(value, dict):
        reason_code = value.get("reason_code", reason_code)
        reason_date = value.get("reason_date", reason_date)
        value = value.get("reason")
    note = value.strip() if isinstance(value, str) else ""
    code = reason_code.strip() if isinstance(reason_code, str) else ""
    raw_date = reason_date.strip() if isinstance(reason_date, str) else ""
    given = bool(note or code or raw_date)
    if not given:
        return None, False
    if not code:
        code = REASON_OTHER
    if code not in OVERRIDE_REASON_CODES or len(note) > MAX_GUARD_REASON:
        return None, True
    day = parse_date(raw_date) if raw_date else None
    if raw_date and day is None:
        return None, True
    today = timezone.localdate()
    if day is not None and (day > today or day < today - timedelta(days=REASON_DATE_MAX_AGE_DAYS)):
        return None, True
    if code == REASON_OTHER:
        if len(note) < MIN_REASON:
            return None, True
        text_value = note
    else:
        if code == REASON_CAA_PENDING and day is None:
            return None, True
        text_value = REASON_TEXTS[code]
        if day is not None:
            text_value += f" (dal {day.strftime('%d/%m/%Y')})"
        if note:
            text_value += f": {note}"
    return {"reason_code": code, "reason_date": day.isoformat() if day else None, "note": note,
            "reason": text_value[:MAX_REASON]}, True


def reason_payload(reason):
    """The structured reason for an audit payload: the code, the date and the text typed."""
    return {"reason": reason["reason"], "reason_code": reason["reason_code"], "reason_date": reason["reason_date"]}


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
        "forecast_yield_percent": text(position.yield_percent),
        "policy": ctx.policy.self_use_policy,
    }


def _molenda_start_warnings(ticket, *, fascicolo_ok, policy):
    """A1: the warning at the start of a milling whose price list has a molenda, for a producer
    whose CUAA group has no fascicolo: the molenda would then follow ``self_use_policy`` at the
    delivery (a reason, or a refusal). Never a stop here."""
    if fascicolo_ok:
        return []
    from . import pricing  # pricing is read only here: no import cycle at load

    price_list = pricing.applicable_price_list(pricing.partita_day(ticket))
    if price_list is None or not price_list.molenda_mode:
        return []
    return [{"code": MOLENDA_WITHOUT_FASCICOLO, "severity": "warning", "ticket_id": ticket.id, "policy": policy,
             "molenda_mode": price_list.molenda_mode}]


def _reason_refusal(code, detail, *, given, data):
    return ComplianceError(409, code, detail, reason_required=True, overridable=True, reason_invalid=given,
                           reason_codes=list(OVERRIDE_REASON_CODES), **data)


def _guard_threshold_missing(ticket, exc, policy_row, *, actor, reason):
    """A6: without the legal threshold the guard cannot weigh the totals. A producer whose group
    has a fascicolo starts; otherwise ``self_use_policy`` decides: ``warn`` starts with the
    warning, ``confirm`` asks a reason (409 ``threshold_missing`` until a valid one), ``block``
    refuses (409, ``overridable: false``)."""
    logger.error("Self-use threshold %s missing: the milling of ticket %s is checked by the policy", exc.code, ticket.id)
    customer = ticket.customer
    fascicolo_ok = group_fascicolo_ok(customer)
    policy = policy_row.self_use_policy
    if fascicolo_ok:
        return []
    extra = _molenda_start_warnings(ticket, fascicolo_ok=False, policy=policy)
    data = {"ticket_id": ticket.id, "threshold": exc.code, "policy": policy}
    payload = {"ticket_id": ticket.id, "customer_number": customer.customer_number, "codes": [THRESHOLD_MISSING],
               "threshold": exc.code, "policy": policy}
    warning = {"code": THRESHOLD_MISSING, "severity": "warning", "threshold": exc.code}
    if policy == AdminPolicy.SELF_USE_WARN:
        audit("compliance.milling_warned", payload, actor=actor, target=ticket)
        return [warning] + extra
    if policy == AdminPolicy.SELF_USE_CONFIRM:
        parsed, given = structured_reason(reason)
        if parsed is not None:
            audit("compliance.override", {**payload, **reason_payload(parsed)}, actor=actor, target=ticket)
            staff_alerts.publish("compliance.override", actor=actor, ticket_id=ticket.id)
            return [{**warning, "overridden": True}] + extra
        raise _reason_refusal(THRESHOLD_MISSING, "Soglia di legge dell'autoconsumo non configurata: indica il motivo dell'avvio "
                              "o chiedi all'amministratore di registrarla.", given=given, data=data)
    raise ComplianceError(409, THRESHOLD_MISSING, "Soglia di legge dell'autoconsumo non configurata: la molitura è bloccata.",
                          reason_required=False, overridable=False, reason_invalid=False, **data)


def guard_milling_start(ticket, *, actor, reason=None) -> list:
    """The start of the milling of ``ticket`` (queued → milling) against the fascicolo rule:
    ``[]`` (or the warnings of a start that goes ahead) or ``ComplianceError`` 409
    ``fascicolo_required`` (``threshold_missing`` without the legal threshold, A6). Writes its
    audit (``compliance.milling_warned``, ``compliance.override``) and the staff event of an
    override in the caller's transaction.

    The evaluation is the group's (A5) with the prudent yield of the guard: a manual yield below
    the history counts as the history (A7). ``reason``: a text (``other``) or a structured reason
    ``{reason_code, reason_date, reason}`` (A8, ``structured_reason``). A producer without a
    fascicolo whose price list has a molenda also gets ``MOLENDA_WITHOUT_FASCICOLO`` (A1). An own
    partita (H0-1) has no customer to guard: ``[]``."""
    if not is_third_party(ticket):
        return []
    policy_row = current_policy()
    try:
        ctx = Context(policy=policy_row, guard=True)
        position = evaluate(ticket.customer_id, ctx=ctx)
    except thresholds.ThresholdMissing as exc:
        return _guard_threshold_missing(ticket, exc, policy_row, actor=actor, reason=reason)
    if position is None:
        return []
    policy = ctx.policy.self_use_policy
    extra = _molenda_start_warnings(ticket, fascicolo_ok=position.fascicolo_ok, policy=policy)
    if not position.required:
        return extra
    data = _guard_data(ticket, position, ctx)
    payload = {"ticket_id": ticket.id, "customer_number": position.customer_number, "codes": [FASCICOLO_REQUIRED],
               "reason_code": position.required_reason, "total_kg": data["total_kg"], "forecast_kg": data["forecast_kg"],
               "threshold_kg": data["threshold_kg"], "policy": policy, "group_size": position.group_size}
    warning = {"code": FASCICOLO_REQUIRED, "reason": position.required_reason, "total_kg": data["total_kg"],
               "threshold_kg": data["threshold_kg"]}
    if policy == AdminPolicy.SELF_USE_WARN:
        audit("compliance.milling_warned", payload, actor=actor, target=ticket)
        return [warning] + extra
    if policy == AdminPolicy.SELF_USE_CONFIRM:
        parsed, given = structured_reason(reason)
        if parsed is not None:
            audit("compliance.override", {**payload, **reason_payload(parsed)}, actor=actor, target=ticket)
            staff_alerts.publish("compliance.override", actor=actor, ticket_id=ticket.id)
            return [{**warning, "overridden": True}] + extra
        raise _reason_refusal("fascicolo_required",
                              "Fascicolo richiesto prima della molitura: indica il motivo dell'avvio (da 10 a 200 caratteri).",
                              given=given, data=data)
    raise ComplianceError(
        409, "fascicolo_required",
        "Fascicolo richiesto prima della molitura: la molitura è bloccata finché il profilo del cliente non è aggiornato.",
        reason_required=False, overridable=False, reason_invalid=False, **data,
    )


def _has_oil(batch):
    return (batch.oil_liters or Decimal("0")) > 0 or (batch.oil_kg or Decimal("0")) > 0


def oil_edit_allowed(batch) -> tuple:
    """``(True, "")`` while the operator may still edit the oil of ``batch`` freely; otherwise
    ``(False, "correction_pending")`` or ``(False, "oil_locked")``.

    With the policy ``completion`` (the default since the domain review, A4) a completed milling
    is locked once its oil is recorded: a milling completed without oil still gets its first
    measure (the PATCH, or a reopening), afterwards only a correction changes it."""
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
    if (ticket.status == QueueTicket.STATUS_COMPLETED and _has_oil(batch)
            and current_policy().oil_edit_lock == AdminPolicy.OIL_LOCK_COMPLETION):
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


def advisories_for_oil_transfer(customer, *, kind, campaign=None) -> list:
    """The notes of an oil transfer of ``customer`` (``kind`` ``molenda`` or ``oil_payment``):
    R8 self-invoice of an exempt agricultural producer, R9 the document, and no sale of oil by a
    producer without a fascicolo.

    The fascicolo is the CUAA group's (A5) in ``campaign`` (the molenda passes the campaign of
    the milling, ``batch_campaign``; default the current one). For a molenda ``FASCICOLO_NO_SALE``
    follows ``self_use_policy`` (A1): ``warn`` a warning to acknowledge, ``confirm`` (default) a
    warning confirmed only with a structured reason (``reason_required``, ``reason_codes``; the
    delivery then calls ``record_transfer_override``), ``block`` a refusal: ComplianceError 409
    ``fascicolo_no_sale`` (``overridable: false``)."""
    if kind not in TRANSFER_KINDS:
        raise ValueError(f"unknown oil transfer kind {kind!r}")
    if customer is None:
        return []
    advisories = []
    if customer.vat_regime == Customer.VAT_REGIME_AGRI_EXEMPT:
        # info, as payments §1.4 (R8): a note for the office's self-invoice, never a confirmation
        advisories.append({"code": SELF_INVOICE_REQUIRED, "severity": "info", "kind": kind})
    advisories.append({"code": OIL_PAYMENT_DOCUMENT, "severity": "info", "kind": kind})
    campaign = campaign or Campaign.current()
    if group_fascicolo_ok(customer, campaign=campaign):
        return advisories
    advisory = {"code": FASCICOLO_NO_SALE, "severity": "warning", "kind": kind, "campaign_id": campaign.id}
    if kind == "molenda":
        policy = current_policy().self_use_policy
        advisory["policy"] = policy
        if policy == AdminPolicy.SELF_USE_BLOCK:
            raise ComplianceError(409, "fascicolo_no_sale",
                                  "Molenda non consentita: il produttore non ha il fascicolo aziendale. Registra la consegna "
                                  "con il pagamento in denaro o aggiorna il profilo del cliente.",
                                  kind=kind, policy=policy, overridable=False, campaign_id=campaign.id)
        if policy == AdminPolicy.SELF_USE_CONFIRM:
            advisory.update(reason_required=True, reason_codes=list(OVERRIDE_REASON_CODES))
    advisories.append(advisory)
    return advisories


def record_transfer_override(ticket, reason, *, kind, actor, policy=None, **data):
    """The audit ``compliance.override`` (``kind``: ``molenda``) of an oil transfer confirmed for a
    producer without a fascicolo (A1), with the structured reason, and the staff event. ``data``:
    ids and kg only."""
    audit("compliance.override", {
        "ticket_id": ticket.id, "customer_number": ticket.customer.customer_number, "codes": [FASCICOLO_NO_SALE],
        "kind": kind, "policy": policy or current_policy().self_use_policy, **data, **reason_payload(reason),
    }, actor=actor, target=ticket)
    staff_alerts.publish("compliance.override", actor=actor, ticket_id=ticket.id)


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
        "group_key": position.group_key,
        "group_destination": position.group_destination,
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


def profile_body(profile, customer, position=None):
    """The stored profile of the campaign; without one, the fascicolo carried over from the
    previous campaign (``to_reconfirm``, A8) as the evaluation (``position``) reads it."""
    carried = profile is None and position is not None and position.fascicolo_status == P.FASCICOLO_TO_RECONFIRM
    checked_on = profile.fascicolo_checked_on if profile else (position.fascicolo_checked_on if carried else None)
    return {
        "exists": profile is not None,
        "oil_destination": profile.oil_destination if profile else P.DESTINATION_UNKNOWN,
        "fascicolo_status": profile.fascicolo_status if profile else (P.FASCICOLO_TO_RECONFIRM if carried else P.FASCICOLO_UNKNOWN),
        "fascicolo_checked_on": checked_on.isoformat() if checked_on else None,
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
        "profile": profile_body(profile, customer, position),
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
        # "to_reconfirm" is the service's (update_profile accepts it only unchanged): the office
        # confirms it with present or verified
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


def _carried_fascicolo(customer, campaign):
    """``(fascicolo_checked_on,)`` of the fascicolo present or verified in the campaign before
    ``campaign`` when ``customer`` has no profile for ``campaign`` yet, else None (A8)."""
    if P.objects.filter(customer=customer, campaign=campaign).exists():
        return None
    previous = previous_campaign(campaign)
    if previous is None:
        return None
    rows = P.objects.filter(customer=customer, campaign=previous, fascicolo_status__in=FASCICOLO_CARRIED).values_list(
        "fascicolo_checked_on", flat=True)[:1]
    return (rows[0],) if rows else None


def update_profile(customer_id, data, *, campaign=None, actor):
    """PATCH of the profile of a customer for a campaign (created when missing) and of its
    ``cuaa``. Returns ``(customer, warnings)``."""
    values = clean_profile(data)
    with transaction.atomic():
        customer = Customer.objects.select_for_update().filter(pk=customer_id).first()
        if customer is None:
            raise ComplianceError(404, "not_found", "Cliente non trovato.")
        campaign = campaign or Campaign.current()
        defaults = {"collected_at": timezone.now(), "collected_by": actor if getattr(actor, "is_authenticated", False) else None}
        carried = _carried_fascicolo(customer, campaign)
        if carried is not None:
            # A8: the new campaign's profile starts from the previous fascicolo, to be confirmed again
            defaults.update(fascicolo_status=P.FASCICOLO_TO_RECONFIRM, fascicolo_checked_on=carried[0])
        try:
            with transaction.atomic():
                profile, created = P.objects.get_or_create(customer=customer, campaign=campaign, defaults=defaults)
        except IntegrityError:  # created by a concurrent request: lock it below
            profile, created = P.objects.get(customer=customer, campaign=campaign), False
        profile = P.objects.select_for_update().get(pk=profile.pk)
        if values.get("fascicolo_status") == P.FASCICOLO_TO_RECONFIRM and profile.fascicolo_status != P.FASCICOLO_TO_RECONFIRM:
            raise ComplianceError(400, "invalid_profile", "Dati del profilo non validi.", errors={
                "fascicolo_status": "«Da riconfermare» lo assegna il sistema: indica presente, verificato o assente."})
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
        "self_use_previous_weighings_days": policy.self_use_previous_weighings_days,
        "reason_codes": list(OVERRIDE_REASON_CODES),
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
    if "self_use_previous_weighings_days" in data:
        days = data["self_use_previous_weighings_days"]
        if isinstance(days, bool) or not isinstance(days, int) or not 0 <= days <= MAX_PREVIOUS_WEIGHINGS_DAYS:
            errors["self_use_previous_weighings_days"] = f"Un numero intero di giorni da 0 a {MAX_PREVIOUS_WEIGHINGS_DAYS}."
        values["self_use_previous_weighings_days"] = days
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
            legal = quantize(thresholds.value(thresholds.FASCICOLO_SELF_USE_MAX))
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


def thresholds_to_set():
    """The known codes without a version yet (``thresholds.UNSEEDED``): the page shows them to set."""
    present = set(RegulatoryThreshold.objects.filter(code__in=list(thresholds.UNSEEDED)).values_list("code", flat=True))
    return [{"code": code, "unit": unit, "period": period}
            for code, (unit, period) in sorted(thresholds.UNSEEDED.items()) if code not in present]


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
    """A new dated version of a legal threshold (ADMINS, A12): ``{code, value, valid_from,
    source_title, source_url, notes, reason?}``; unit and period come from the code's other
    versions. A ``valid_from`` in the past (a law already in force, recorded late) needs a
    ``reason`` of 10 to 300 characters: the audit marks it ``retroactive`` with the reason."""
    if not isinstance(data, dict):
        raise ComplianceError(400, "invalid_threshold", "Soglia non valida.", errors={})
    errors = FieldErrors()
    code = data.get("code") if isinstance(data.get("code"), str) else ""
    code = code.strip().upper()
    template = RegulatoryThreshold.objects.filter(code=code).order_by("-valid_from").first() if code else None
    unseeded = code in thresholds.UNSEEDED
    if not code:
        errors["code"] = "Obbligatorio."
    elif template is None and code not in thresholds.CODES and not unseeded:
        errors["code"] = "Codice di soglia sconosciuto."
    value = _threshold_value(data, errors)
    if unseeded and value is not None and not ZERO < value <= HUNDRED:
        errors["value"] = "Una percentuale maggiore di 0 e al massimo 100."
    valid_from = _date_value(data.get("valid_from"), "valid_from", errors)
    if valid_from is None and "valid_from" not in errors:
        errors["valid_from"] = "Obbligatorio."
    retroactive = valid_from is not None and valid_from < timezone.localdate()
    reason = ""
    if retroactive:
        # a version dated in the past changes what is checked from that day on: only with a reason
        reason = data.get("reason").strip() if isinstance(data.get("reason"), str) else ""
        if not MIN_REASON <= len(reason) <= MAX_REASON:
            errors["reason"] = f"Una versione con una data passata richiede il motivo (da {MIN_REASON} a {MAX_REASON} caratteri)."
    texts = _threshold_texts(data, errors)
    if unseeded:
        # a value nobody verified before us: the source is what the next reader checks
        for name in ("source_title", "source_url"):
            if not texts.get(name) and name not in errors:
                errors[name] = "Obbligatorio."
    if template is None and code in thresholds.CODES and "code" not in errors:
        errors["code"] = "Nessuna versione di questa soglia da cui ricavare unità e periodo."
    if errors:
        raise ComplianceError(400, errors.code("invalid_threshold"), "Soglia non valida.", errors=dict(errors))
    unit, period = (template.unit, template.period) if template is not None else thresholds.UNSEEDED[code]
    exists = ComplianceError(409, "threshold_exists", "Esiste già una versione di questa soglia con la stessa data.")
    try:
        with transaction.atomic():
            if RegulatoryThreshold.objects.filter(code=code, valid_from=valid_from).exists():
                raise exists
            row = RegulatoryThreshold.objects.create(code=code, value=value, unit=unit, period=period,
                                                     valid_from=valid_from, **texts)
            payload = {"threshold_id": row.id, "code": code, "action": "created", "retroactive": retroactive}
            if retroactive:
                payload["reason"] = reason
            audit("threshold.changed", payload, actor=actor, target=row, before=None, after=_threshold_snapshot(row))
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


def customer_document_body(weighing, *, changed=None, warnings=None):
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
    if warnings:
        body["warnings"] = list(warnings)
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
    """PUT of ``{number, date}`` of a weighing: ``(weighing, changed, warnings)``; audit
    ``weighing.customer_document_changed``. The date is not in the future, at most 365 days old
    and not after the weighing's local date (A10); more than 3 days before it, the warning
    ``document_date_early {days}`` (DPR 472/1996 art. 1 c. 3: the transport document goes with the
    goods). A date needs a number."""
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
        weighed_on = timezone.localtime(weighing.occurred_at).date() if weighing.occurred_at else today
        warnings = []
        if day is not None:
            if day > weighed_on:
                raise ComplianceError(400, "invalid_document", "Documento non valido.",
                                      errors={"date": "La data del documento non può essere successiva alla pesata."})
            if (weighed_on - day).days > DOCUMENT_EARLY_DAYS:
                warnings.append({"code": "document_date_early", "severity": "warning", "days": (weighed_on - day).days})
        before = {"number": weighing.customer_document_number,
                  "date": weighing.customer_document_date.isoformat() if weighing.customer_document_date else None}
        if weighing.customer_document_number == number and weighing.customer_document_date == day:
            return weighing, False, warnings
        weighing.customer_document_number = number
        weighing.customer_document_date = day
        weighing.save(update_fields=["customer_document_number", "customer_document_date"])
        audit("weighing.customer_document_changed", {
            "weighing_id": weighing.id, "customer_id": weighing.customer_id, "queue_ticket_id": weighing.queue_ticket_id,
        }, actor=actor, target=weighing, before=before,
            after={"number": number, "date": day.isoformat() if day else None})
        return weighing, True, warnings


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
            "queue_number": ticket.queue_number, "customer_number": customer_number_of(ticket),
            "deviation_percent": str(correction.deviation_percent),
            "cumulative_deviation_percent": text(correction.cumulative_deviation_percent),
            "crosses_fascicolo_threshold": correction.crosses_fascicolo_threshold,
            "requires_second_approval": correction.requires_second_approval, **extra}


def _baseline_kg(batch, before_kg):
    """The oil measured at the completion (A2): the baseline of the batch's first applied
    correction (its ``before_kg`` for the corrections before the domain review), else the oil
    the batch has now (no correction yet)."""
    first = (OilCorrection.objects.filter(batch_id=batch.pk, status=OilCorrection.STATUS_APPLIED).order_by("id")
             .values_list("baseline_kg", "before_kg").first())
    if first is None:
        return before_kg
    return quantize(first[0] if first[0] is not None else first[1])


def _threshold_crossing(ticket, batch, before_kg, after_kg):
    """A3: whether a correction of ``batch`` from ``before_kg`` to ``after_kg`` moves the total of
    the CUAA group across the fascicolo threshold (either way) in the campaign of the milling,
    for a producer without a fascicolo and without a sale destination (which needs one anyway).
    ``{"crosses", "data"}``, ``data`` for the audit (kg as strings). Without the legal threshold
    the crossing cannot be ruled out: it counts as one (``threshold_missing``). An own partita has
    no customer, hence no threshold (H0-1)."""
    if not is_third_party(ticket):
        return {"crosses": False, "data": {}}
    try:
        ctx = Context(batch_campaign(batch))
        position = evaluate(ticket.customer_id, ctx=ctx)
    except thresholds.ThresholdMissing:
        logger.error("Self-use threshold missing: the correction of batch %s needs a second approval", batch.pk)
        return {"crosses": True, "data": {"threshold_missing": True}}
    if position is None or position.fascicolo_ok or position.group_destination in SALE_DESTINATIONS:
        return {"crosses": False, "data": {}}
    total_before = position.total_kg
    total_after = total_before - quantize(before_kg) + quantize(after_kg)
    crosses = (total_before > ctx.threshold_kg) != (total_after > ctx.threshold_kg)
    data = {"total_before_kg": str(total_before), "total_after_kg": str(total_after), "threshold_kg": str(ctx.threshold_kg)}
    return {"crosses": crosses, "data": data if crosses else {}}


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
        before_liters = quantize(batch.oil_liters or 0)
        if after.oil_kg == before_kg and after.oil_liters == before_liters:
            raise ComplianceError(400, "same_value", "L'olio indicato è uguale a quello registrato.")
        deviation = quantize(abs(after.oil_kg - before_kg) / before_kg * HUNDRED)
        # A2: the deviation from the oil measured at the completion, whatever the corrections in
        # between (several small ones never add up to a large one with no second user); a single
        # step above the threshold needs it too (back to the measure after an approved correction)
        baseline = _baseline_kg(batch, before_kg)
        cumulative = quantize(abs(after.oil_kg - baseline) / baseline * HUNDRED) if baseline > 0 else deviation
        policy = current_policy()
        threshold = policy.oil_correction_four_eyes_percent
        crossing = _threshold_crossing(ticket, batch, before_kg, after.oil_kg)
        # A3: a correction across the fascicolo threshold of a producer without one: always two users
        requires = (threshold is not None and max(deviation, cumulative) > threshold) or crossing["crosses"]
        correction = OilCorrection.objects.create(
            batch=batch, status=OilCorrection.STATUS_PENDING, reason=reason, measured_unit=after.unit,
            before_kg=before_kg, before_liters=before_liters, before_unit=batch.oil_measured_unit or "",
            density=after.density, after_kg=after.oil_kg, after_liters=after.oil_liters, deviation_percent=deviation,
            baseline_kg=baseline, cumulative_deviation_percent=cumulative,
            crosses_fascicolo_threshold=crossing["crosses"],
            requires_second_approval=requires, requested_by=_actor(actor),
            requested_by_username=actor.get_username() if _actor(actor) else "",
        )
        audit("oil_correction.requested",
              _correction_payload(correction, ticket, reason=reason, **crossing["data"]), actor=actor,
              target=ticket, before=_correction_values(correction, "before"), after=_correction_values(correction, "after"))
        if crossing["crosses"]:
            staff_alerts.publish("oil_correction.threshold_crossed", actor=actor, id=correction.id, batch_id=batch.id,
                                 ticket_id=ticket.id, customer_id=ticket.customer_id)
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
        if now_kg != correction.before_kg or quantize(batch.oil_liters or 0) != correction.before_liters:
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
        "customer_number": customer_number_of(ticket),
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
        "baseline_kg": text(correction.baseline_kg),
        "cumulative_deviation_percent": text(correction.cumulative_deviation_percent),
        "crosses_fascicolo_threshold": correction.crosses_fascicolo_threshold,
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
