"""Legal thresholds in force on a day: the ``RegulatoryThreshold`` row of a code with the latest
``valid_from`` not after it, among those still valid. A change of the law is a new dated row, so a
past operation keeps the value it was checked against; no row is ``ThresholdMissing``, never a
silent default. A policy (``AdminPolicy``) may be stricter than the law, never looser.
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
# the term for the mills in an area without broadband (guida SIAN v6 §7.3, AdminPolicy.sian_no_broadband)
SIAN_REG_DAYS_NO_BROADBAND = "SIAN_REG_DAYS_NO_BROADBAND"
B2B_TERMS_DAYS = "B2B_TERMS_DAYS"
B2B_TERMS_AGREEMENT_OVER = "B2B_TERMS_AGREEMENT_OVER"
# the VAT rate of a price list item without its own: the rate of the good produced (DPR 633/72
# art. 16 c. 3), 4 % to be confirmed by the commercialista
DEFAULT_VAT_RATE = "DEFAULT_VAT_RATE"
# the "a freddo" limit, 27.0 °C, compared strictly (Reg. UE 2022/2104 art. 10)
COLD_EXTRACTION_MAX_C = "COLD_EXTRACTION_MAX_C"
# the national spreading rules of L. 574/1996: m³/ha/year of vegetation water from a traditional and a
# continuous plant (art. 2), the days of notice (art. 3) and of storage (art. 6)
SPREADING_AV_TRADITIONAL_M3_HA = "SPREADING_AV_TRADITIONAL_M3_HA"
SPREADING_AV_CONTINUOUS_M3_HA = "SPREADING_AV_CONTINUOUS_M3_HA"
SPREADING_NOTICE_LEAD_DAYS = "SPREADING_NOTICE_LEAD_DAYS"
AV_STORAGE_MAX_DAYS = "AV_STORAGE_MAX_DAYS"
# the e-invoices: the days to issue an immediate invoice, the day of the next month of a deferred one,
# the stamp duty's threshold and amount
INVOICE_ISSUE_DAYS = "INVOICE_ISSUE_DAYS"
DEFERRED_INVOICE_DAY = "DEFERRED_INVOICE_DAY"
BOLLO_THRESHOLD = "BOLLO_THRESHOLD"
BOLLO_AMOUNT = "BOLLO_AMOUNT"
# the compensation rates of the olive oil and of the olives (art. 34 c. 6 DPR 633/72, percent): not
# seeded, the values are a question for the commercialista (UNSEEDED)
AGRI_COMPENSATION_OLIVE_OIL = "AGRI_COMPENSATION_OLIVE_OIL"
# the six hours of the olive traders (DM MASAF 18/9/2024 art. 1 c. 2: a warning for the mill), the
# payment terms of the agricultural products and the extra points of the late interest (D.Lgs.
# 198/2021 art. 4 cc. 1-2), the minimum length of a contract (art. 3 c. 4), the x-height of the origin
# on the label (L. 9/2013 art. 1 c. 2)
OLIVE_TRADER_DELIVERY_HOURS = "OLIVE_TRADER_DELIVERY_HOURS"
AGRI_PAYMENT_DAYS_PERISHABLE = "AGRI_PAYMENT_DAYS_PERISHABLE"
AGRI_PAYMENT_DAYS_NON_PERISHABLE = "AGRI_PAYMENT_DAYS_NON_PERISHABLE"
AGRI_LATE_PAYMENT_EXTRA_POINTS = "AGRI_LATE_PAYMENT_EXTRA_POINTS"
AGRI_CONTRACT_MIN_MONTHS = "AGRI_CONTRACT_MIN_MONTHS"
LABEL_ORIGIN_MIN_X_HEIGHT_MM = "LABEL_ORIGIN_MIN_X_HEIGHT_MM"
AGRI_COMPENSATION_OLIVES = "AGRI_COMPENSATION_OLIVES"
# the optional withholding on the ristorni to capital of the members who are natural persons, 12.50 %:
# DL 63/2002 art. 6 c. 2 until 31/12/2026, then D.Lgs. 117/2026; read only by a ristorno's approval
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


# the codes without a verified value: never seeded, the ADMINS create their first version with its source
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
    """The row of ``code`` in force on ``on`` (a date or a datetime, default today)."""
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
    """The value in force, as stored (4 decimals): the caller quantizes it for its quantity."""
    return in_force(code, on=on).value
