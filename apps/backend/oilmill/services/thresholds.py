"""Legal thresholds in force on a day (wave E, E0; docs/specs/amministrazione-sian-pacchetti.md §1.3
and §2 E0, fase-2-pagamenti-e-limiti.md §2.3).

``value(code, on=None)`` is the ``Decimal`` of the ``RegulatoryThreshold`` row of ``code`` with
the latest ``valid_from`` not after ``on`` (default: today, Europe/Rome), among the rows still
valid on that day (``valid_to`` empty or not before it). No row: ``ThresholdMissing``, never a
silent default. The rows are seeded by migration 0061 and versioned by the superuser (ADM-1's
API): a change of the law is a new row with its date, so a past operation keeps the value it
was checked against.

The callers (ADM-1, WP-PAG+ADM-5, ADM-4, ADM-6) quantize the value for their quantity; a
policy may be stricter than the law (``AdminPolicy``), never looser.
"""

from datetime import datetime
from decimal import Decimal

from django.db.models import Q
from django.utils import timezone

from ..models import RegulatoryThreshold

CASH_LIMIT = "CASH_LIMIT"
FASCICOLO_SELF_USE_MAX = "FASCICOLO_SELF_USE_MAX"
MONTHLY_REG_MAX = "MONTHLY_REG_MAX"
AGRI_EXEMPT_TURNOVER = "AGRI_EXEMPT_TURNOVER"
SIAN_REG_DAYS = "SIAN_REG_DAYS"
# the term for the mills in an area without broadband (guida v6 §7.3; AdminPolicy.sian_no_broadband,
# domain review B3, seeded by migration 0072)
SIAN_REG_DAYS_NO_BROADBAND = "SIAN_REG_DAYS_NO_BROADBAND"
B2B_TERMS_DAYS = "B2B_TERMS_DAYS"
B2B_TERMS_AGREEMENT_OVER = "B2B_TERMS_AGREEMENT_OVER"
# the VAT rate of a price list item without its own (review C2, percent): the rate of the good
# produced (DPR 633/72 art. 16 c. 3), seeded at 4 % by migration 0077, to be confirmed by the
# commercialista
DEFAULT_VAT_RATE = "DEFAULT_VAT_RATE"
# wave G (docs/specs/parere-ondata-g.md §0 G0-1): the "a freddo" limit, 27.0 °C, compared strictly
# (Reg. UE 2022/2104 art. 10; migration 0089)
COLD_EXTRACTION_MAX_C = "COLD_EXTRACTION_MAX_C"
# the national spreading rules of L. 574/1996 (migration 0091): m³/ha/year of vegetation water from a
# traditional and a continuous plant (art. 2), the days of notice (art. 3) and of storage (art. 6)
SPREADING_AV_TRADITIONAL_M3_HA = "SPREADING_AV_TRADITIONAL_M3_HA"
SPREADING_AV_CONTINUOUS_M3_HA = "SPREADING_AV_CONTINUOUS_M3_HA"
SPREADING_NOTICE_LEAD_DAYS = "SPREADING_NOTICE_LEAD_DAYS"
AV_STORAGE_MAX_DAYS = "AV_STORAGE_MAX_DAYS"
# the e-invoices (migration 0093): the days to issue an immediate invoice, the day of the next month
# of a deferred one, the stamp duty's threshold and amount
INVOICE_ISSUE_DAYS = "INVOICE_ISSUE_DAYS"
DEFERRED_INVOICE_DAY = "DEFERRED_INVOICE_DAY"
BOLLO_THRESHOLD = "BOLLO_THRESHOLD"
BOLLO_AMOUNT = "BOLLO_AMOUNT"
# the compensation rate of the olive oil for the self-invoice of art. 34 c. 6 (percent): named, NOT
# seeded (the table was not read, a question for the commercialista), so not in CODES: until a row
# exists, ``value`` raises ThresholdMissing (``compensation_rate_missing``, WG-F)
AGRI_COMPENSATION_OLIVE_OIL = "AGRI_COMPENSATION_OLIVE_OIL"
# wave H (docs/specs/parere-ondata-h.md §0 H0-6; migration 0112): the six hours of the olive traders
# (DM MASAF 18/9/2024 art. 1 c. 2, from 1/7/2025: a warning for the mill), the payment terms of the
# agricultural products and the extra points of the late interest (D.Lgs. 198/2021 art. 4 cc. 1-2), the
# minimum length of a contract (art. 3 c. 4), the x-height of the origin on the label (L. 9/2013 art. 1
# c. 2). AGRI_COMPENSATION_OLIVES, the compensation rate of the olives for the self-invoice of a
# purchase (WH-P), is named and NOT seeded, as AGRI_COMPENSATION_OLIVE_OIL
OLIVE_TRADER_DELIVERY_HOURS = "OLIVE_TRADER_DELIVERY_HOURS"
AGRI_PAYMENT_DAYS_PERISHABLE = "AGRI_PAYMENT_DAYS_PERISHABLE"
AGRI_PAYMENT_DAYS_NON_PERISHABLE = "AGRI_PAYMENT_DAYS_NON_PERISHABLE"
AGRI_LATE_PAYMENT_EXTRA_POINTS = "AGRI_LATE_PAYMENT_EXTRA_POINTS"
AGRI_CONTRACT_MIN_MONTHS = "AGRI_CONTRACT_MIN_MONTHS"
LABEL_ORIGIN_MIN_X_HEIGHT_MM = "LABEL_ORIGIN_MIN_X_HEIGHT_MM"
AGRI_COMPENSATION_OLIVES = "AGRI_COMPENSATION_OLIVES"
# WH-C (migrations 0122 and 0124): the optional withholding on the ristorni to capital of the members who are
# natural persons, 12.50 %: DL 63/2002 art. 6 c. 2 from 2021-01-01 to 2026-12-31 (0124, the domain review's
# A-3), TU imposte sui redditi (D.Lgs. 117/2026) art. 266 c. 2 from 1/1/2027 (0122). Not in CODES (it is the
# cooperative's, read only by a ristorno's approval)
COOP_RISTORNO_WITHHOLDING_PERCENT = "COOP_RISTORNO_WITHHOLDING_PERCENT"
WAVE_H_CODES = (
    OLIVE_TRADER_DELIVERY_HOURS,
    AGRI_PAYMENT_DAYS_PERISHABLE,
    AGRI_PAYMENT_DAYS_NON_PERISHABLE,
    AGRI_LATE_PAYMENT_EXTRA_POINTS,
    AGRI_CONTRACT_MIN_MONTHS,
    LABEL_ORIGIN_MIN_X_HEIGHT_MM,
)
WAVE_G_CODES = (
    COLD_EXTRACTION_MAX_C,
    SPREADING_AV_TRADITIONAL_M3_HA,
    SPREADING_AV_CONTINUOUS_M3_HA,
    SPREADING_NOTICE_LEAD_DAYS,
    AV_STORAGE_MAX_DAYS,
    INVOICE_ISSUE_DAYS,
    DEFERRED_INVOICE_DAY,
    BOLLO_THRESHOLD,
    BOLLO_AMOUNT,
)
CODES = (
    CASH_LIMIT,
    FASCICOLO_SELF_USE_MAX,
    MONTHLY_REG_MAX,
    AGRI_EXEMPT_TURNOVER,
    SIAN_REG_DAYS,
    SIAN_REG_DAYS_NO_BROADBAND,
    B2B_TERMS_DAYS,
    B2B_TERMS_AGREEMENT_OVER,
    DEFAULT_VAT_RATE,
    *WAVE_G_CODES,
    *WAVE_H_CODES,
)


# the codes the law names without a value we could verify: never seeded, the ADMINS create their first
# version with its source (unit and period from here, as the other codes take them from their versions)
UNSEEDED = {
    AGRI_COMPENSATION_OLIVES: ("PERCENT", "operation"),
    AGRI_COMPENSATION_OLIVE_OIL: ("PERCENT", "operation"),
}


class ThresholdMissing(LookupError):
    """No threshold ``code`` in force on ``day``: a configuration error to fix, never a 0."""

    def __init__(self, code, day):
        super().__init__(f"Soglia normativa {code} non definita al {day.isoformat()}.")
        self.code = code
        self.day = day


def _day(on):
    if on is None:
        return timezone.localdate()
    if isinstance(on, datetime):
        return timezone.localtime(on).date() if timezone.is_aware(on) else on.date()
    return on


def in_force(code, *, on=None):
    """The ``RegulatoryThreshold`` row of ``code`` in force on ``on`` (date or datetime;
    default today), or ``ThresholdMissing``."""
    day = _day(on)
    row = (
        RegulatoryThreshold.objects.filter(code=code, valid_from__lte=day)
        .filter(Q(valid_to__isnull=True) | Q(valid_to__gte=day))
        .order_by("-valid_from")
        .first()
    )
    if row is None:
        raise ThresholdMissing(code, day)
    return row


def value(code, *, on=None) -> Decimal:
    """The value of threshold ``code`` in force on ``on`` (default today), as stored
    (4 decimals); ``ThresholdMissing`` when there is none."""
    return in_force(code, on=on).value
