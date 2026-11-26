"""services.thresholds (wave E, E0; docs/specs/amministrazione-sian-pacchetti.md §2 E0 point 3):
the legal value in force on a day, versioned by ``valid_from``, never a silent default.
AC-08 of fase-2-pagamenti-e-limiti.md §4.1 (the service part; the superuser's API is ADM-1's,
ADM1-P21)."""

import importlib
from datetime import date, datetime
from decimal import Decimal
from zoneinfo import ZoneInfo

import pytest
from django.apps import apps as django_apps
from django.db import IntegrityError, transaction

from oilmill.models import RegulatoryThreshold
from oilmill.services import thresholds
from oilmill.tests.factories import RegulatoryThresholdFactory

pytestmark = pytest.mark.django_db
ROME = ZoneInfo("Europe/Rome")
SEED = importlib.import_module("oilmill.migrations.0061_e0_seed_thresholds")
SEED_NO_BROADBAND = importlib.import_module("oilmill.migrations.0072_seed_sian_reg_days_no_broadband")
VAT_SEED = importlib.import_module("oilmill.migrations.0077_fiscal_review_seed_vat_rate")


WAVE_G_SEEDS = tuple(importlib.import_module(f"oilmill.migrations.{name}") for name in (
    "0089_g0_seed_line_cold_quality_limits", "0091_g0_seed_pomace_codes_spreading", "0093_g0_seed_einvoicing"))


@pytest.fixture(autouse=True)
def seeded():
    """The rows of migrations 0061, 0072, 0077 and of wave G (0089, 0091, 0093): a transactional test
    elsewhere may have flushed them."""
    SEED.seed_thresholds(django_apps, None)
    SEED_NO_BROADBAND.seed(django_apps, None)
    VAT_SEED.seed(django_apps, None)
    for seed in WAVE_G_SEEDS:
        seed.seed(django_apps, None)


def test_the_seeded_thresholds_are_in_force_today():
    expected = {
        "CASH_LIMIT": "5000",
        "FASCICOLO_SELF_USE_MAX": "350",
        "MONTHLY_REG_MAX": "700",
        "AGRI_EXEMPT_TURNOVER": "7000",
        "SIAN_REG_DAYS": "6",
        "SIAN_REG_DAYS_NO_BROADBAND": "7",  # the domain review B3 (0072)
        "B2B_TERMS_DAYS": "30",
        "B2B_TERMS_AGREEMENT_OVER": "60",
        "DEFAULT_VAT_RATE": "4",  # 0077 (review C2), to be confirmed by the commercialista
        # wave G (G0-1): the "a freddo" limit (0089), the spreading rules of L. 574/1996 (0091), the
        # e-invoices (0093); AGRI_COMPENSATION_OLIVE_OIL is named but not seeded, not in CODES
        "COLD_EXTRACTION_MAX_C": "27",
        "SPREADING_AV_TRADITIONAL_M3_HA": "50",
        "SPREADING_AV_CONTINUOUS_M3_HA": "80",
        "SPREADING_NOTICE_LEAD_DAYS": "30",
        "AV_STORAGE_MAX_DAYS": "30",
        "INVOICE_ISSUE_DAYS": "12",
        "DEFERRED_INVOICE_DAY": "15",
        "BOLLO_THRESHOLD": "77.47",
        "BOLLO_AMOUNT": "2",
        # wave H (H0-6, 0112): AGRI_COMPENSATION_OLIVES is named but not seeded, not in CODES
        "OLIVE_TRADER_DELIVERY_HOURS": "6",
        "AGRI_PAYMENT_DAYS_PERISHABLE": "30",
        "AGRI_PAYMENT_DAYS_NON_PERISHABLE": "60",
        "AGRI_LATE_PAYMENT_EXTRA_POINTS": "4",
        "AGRI_CONTRACT_MIN_MONTHS": "12",
        "LABEL_ORIGIN_MIN_X_HEIGHT_MM": "1.2",
    }
    assert set(thresholds.CODES) == set(expected)
    for code, value in expected.items():
        found = thresholds.value(code)
        assert isinstance(found, Decimal) and found == Decimal(value), code
    # one source for the density: AppConfiguration (F1), never a threshold
    with pytest.raises(thresholds.ThresholdMissing):
        thresholds.value("OIL_DENSITY")


def test_ac08_a_versioned_threshold_follows_the_date():
    RegulatoryThresholdFactory(code="CASH_LIMIT", value=Decimal("2000"), unit="EUR", period="operation",
                               valid_from=date(2020, 1, 1))  # the seeded 5000 is from 2023-01-01

    assert thresholds.value("CASH_LIMIT", on=date(2022, 12, 31)) == Decimal("2000")
    assert thresholds.value("CASH_LIMIT", on=date(2023, 1, 1)) == Decimal("5000")
    assert str(thresholds.value("CASH_LIMIT", on=date(2023, 1, 1))) == "5000.0000"  # as stored, 4 decimals
    # a moment is read in Europe/Rome: 23:30 UTC of 31/12/2022 is already 1/1/2023 in Rome
    assert thresholds.value("CASH_LIMIT", on=datetime(2022, 12, 31, 23, 30, tzinfo=ZoneInfo("UTC"))) == Decimal("5000")
    assert thresholds.value("CASH_LIMIT", on=datetime(2022, 12, 31, 23, 30, tzinfo=ROME)) == Decimal("2000")


def test_ac08_a_missing_code_or_day_raises_without_a_default():
    with pytest.raises(thresholds.ThresholdMissing) as missing:
        thresholds.value("NOT_A_THRESHOLD", on=date(2026, 11, 18))
    assert (missing.value.code, missing.value.day) == ("NOT_A_THRESHOLD", date(2026, 11, 18))
    # before the first version the law did not say it yet
    with pytest.raises(thresholds.ThresholdMissing):
        thresholds.value("CASH_LIMIT", on=date(2022, 12, 31))


def test_an_expired_version_is_not_in_force_after_its_end():
    RegulatoryThresholdFactory(code="TEST_EXPIRING", value=Decimal("10"), valid_from=date(2025, 1, 1),
                               valid_to=date(2025, 12, 31))
    assert thresholds.value("TEST_EXPIRING", on=date(2025, 12, 31)) == Decimal("10")
    with pytest.raises(thresholds.ThresholdMissing):
        thresholds.value("TEST_EXPIRING", on=date(2026, 1, 1))


def test_today_is_the_local_date(monkeypatch):
    RegulatoryThresholdFactory(code="TEST_TODAY", value=Decimal("1"), valid_from=date(2026, 1, 1))
    RegulatoryThresholdFactory(code="TEST_TODAY", value=Decimal("2"), valid_from=date(2026, 11, 18))
    monkeypatch.setattr(thresholds.timezone, "localdate", lambda: date(2026, 11, 17))
    assert thresholds.value("TEST_TODAY") == Decimal("1")
    monkeypatch.setattr(thresholds.timezone, "localdate", lambda: date(2026, 11, 18))
    assert thresholds.value("TEST_TODAY") == Decimal("2")
    assert thresholds.in_force("TEST_TODAY").valid_from == date(2026, 11, 18)


def test_on_is_keyword_only():
    with pytest.raises(TypeError):
        thresholds.value("CASH_LIMIT", date(2024, 1, 1))


def test_a_code_has_one_version_per_day_and_a_coherent_period():
    with pytest.raises(IntegrityError), transaction.atomic():
        RegulatoryThresholdFactory(code="CASH_LIMIT", valid_from=date(2023, 1, 1))
    with pytest.raises(IntegrityError), transaction.atomic():
        RegulatoryThresholdFactory(code="TEST_PERIOD", valid_from=date(2025, 6, 1), valid_to=date(2025, 5, 31))
    RegulatoryThresholdFactory(code="TEST_PERIOD", valid_from=date(2025, 6, 1), valid_to=date(2025, 6, 1))


def test_the_seed_carries_its_sources():
    rows = {row.code: row for row in RegulatoryThreshold.objects.filter(code__in=thresholds.CODES)}
    assert set(rows) == set(thresholds.CODES)
    assert all(row.source_title and row.source_url.startswith("https://") for row in rows.values())
    assert rows["FASCICOLO_SELF_USE_MAX"].valid_from == date(2016, 8, 25)
    assert (rows["FASCICOLO_SELF_USE_MAX"].unit, rows["FASCICOLO_SELF_USE_MAX"].period) == ("KG", "campaign")
    assert (rows["AGRI_EXEMPT_TURNOVER"].unit, rows["AGRI_EXEMPT_TURNOVER"].period) == ("EUR", "year")
