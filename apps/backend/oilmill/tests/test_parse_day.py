"""The dates of the request bodies, module by module: status, code, detail and field of every refusal,
the default, the future and the formats each module accepts. Today is 31/12/2026 (Europe/Rome)."""

from datetime import date, datetime

import pytest
from django.utils import timezone

from oilmill.services import credits, delivery_notes, pomace, purchases, quality_common, retail
from oilmill.services.bottling import BottlingError
from oilmill.services.einvoicing import common as einvoicing

TODAY = date(2026, 12, 31)


@pytest.fixture(autouse=True)
def today(monkeypatch):
    noon = timezone.make_aware(datetime(2026, 12, 31, 12, 0))
    monkeypatch.setattr(timezone, "now", lambda: noon)


def refusal(call, error):
    with pytest.raises(error) as refused:
        call()
    exc = refused.value
    assert type(exc) is error
    return exc.status, exc.code, exc.detail, exc.extra


# --- credits, and pomace that answers with the credits' error ----------------------------------------


@pytest.mark.parametrize("parse", [credits.parse_day, pomace.parse_day], ids=["credits", "pomace"])
def test_the_dates_of_credits_and_pomace(parse):
    assert parse("2026-12-31", "issued_on") == TODAY
    assert parse(" 2026-12-30 ", "issued_on") == date(2026, 12, 30)
    assert parse("2026-1-5", "issued_on") == date(2026, 1, 5)
    assert parse(date(2026, 11, 2), "issued_on") == date(2026, 11, 2)
    assert parse(None, "issued_on", default=date(2026, 6, 1)) == date(2026, 6, 1)
    assert parse("", "issued_on", default=date(2026, 6, 1)) == date(2026, 6, 1)
    assert parse("2027-01-01", "due_date", allow_future=True) == date(2027, 1, 1)
    assert refusal(lambda: parse("", "issued_on"), credits.CreditError) == (
        400, "invalid_date", "Data mancante (issued_on).", {"field": "issued_on"})
    assert refusal(lambda: parse(None, "issued_on"), credits.CreditError) == (
        400, "invalid_date", "Data mancante (issued_on).", {"field": "issued_on"})
    assert refusal(lambda: parse("2027-01-01", "issued_on"), credits.CreditError) == (
        400, "date_in_future", "La data non può essere futura (issued_on).", {"field": "issued_on"})
    for malformed in ("31/12/2026", "2026-02-30", "domani", "2026-12-31T10:00"):
        assert refusal(lambda value=malformed: parse(value, "issued_on"), credits.CreditError) == (
            400, "invalid_date", "Data non valida (issued_on).", {"field": "issued_on"}), malformed


def test_the_dates_of_the_einvoices():
    parse = einvoicing.parse_day
    assert parse("2026-12-31", "issued_on") == TODAY
    assert parse(" 2026-12-30 ", "issued_on") == date(2026, 12, 30)
    assert parse(date(2026, 11, 2), "issued_on") == date(2026, 11, 2)
    assert parse("", "issued_on", default=date(2026, 6, 1)) == date(2026, 6, 1)
    assert parse("2027-01-01", "payment_due_date", allow_future=True) == date(2027, 1, 1)
    assert refusal(lambda: parse("", "issued_on"), einvoicing.EInvoiceError) == (
        400, "invalid_date", "Data mancante.", {"field": "issued_on"})
    assert refusal(lambda: parse("2027-01-01", "issued_on"), einvoicing.EInvoiceError) == (
        400, "date_in_future", "La data non può essere futura.", {"field": "issued_on"})
    assert refusal(lambda: parse("31/12/2026", "issued_on"), einvoicing.EInvoiceError) == (
        400, "invalid_date", "Data non valida (AAAA-MM-GG).", {"field": "issued_on"})


def test_the_dates_of_the_purchases():
    parse = purchases.parse_day
    assert parse("2026-12-31", "signed_on") == TODAY
    assert parse(" 2026-12-30 ", "signed_on") == date(2026, 12, 30)
    assert parse(date(2026, 11, 2), "signed_on") == date(2026, 11, 2)
    assert parse("", "signed_on", required=False) is None
    assert parse(None, "paid_on", default=date(2026, 6, 1)) == date(2026, 6, 1)
    assert parse("2027-01-01", "end_date", allow_future=True) == date(2027, 1, 1)
    assert refusal(lambda: parse("", "issued_on"), purchases.PurchaseError) == (
        400, "invalid_date", "Data mancante (issued_on).", {"field": "issued_on"})
    assert refusal(lambda: parse("2027-01-01", "issued_on"), purchases.PurchaseError) == (
        400, "date_in_future", "La data non può essere futura (issued_on).", {"field": "issued_on"})
    assert refusal(lambda: parse("31/12/2026", "issued_on"), purchases.PurchaseError) == (
        400, "invalid_date", "Data non valida, AAAA-MM-GG (issued_on).", {"field": "issued_on"})


def test_the_dates_of_the_quality():
    parse = quality_common.parse_day
    assert parse("2026-12-31", "report_date") == TODAY
    assert parse("2026-12-30\n", "report_date") == date(2026, 12, 30)
    assert parse(date(2026, 11, 2), "report_date") == date(2026, 11, 2)
    assert parse("", "received_on", required=False) is None
    assert parse(None, "on", required=False, default=date(2026, 6, 1)) == date(2026, 6, 1)
    assert parse("2027-01-01", "review_due_on", not_future=False) == date(2027, 1, 1)
    assert parse("2023-12-29", "report_date") == date(2023, 12, 29)  # 3 × 366 days back: the oldest
    error = quality_common.QualityError
    assert refusal(lambda: parse("", "report_date"), error) == (
        400, "invalid_date", "Data non valida (AAAA-MM-GG).", {"field": "report_date"})
    assert refusal(lambda: parse("2027-01-01", "report_date"), error) == (
        400, "date_in_future", "La data non può essere futura.", {"field": "report_date"})
    assert refusal(lambda: parse("2023-12-28", "report_date"), error) == (
        400, "invalid_date", "Data troppo vecchia.", {"field": "report_date"})
    for malformed in ("31/12/2026", " 2026-12-30", "2026-12-30 ", "2026-02-30"):
        assert refusal(lambda value=malformed: parse(value, "report_date"), error) == (
            400, "invalid_date", "Data non valida (AAAA-MM-GG).", {"field": "report_date"}), malformed


def test_the_day_of_a_delivery_note():
    issue_day = delivery_notes.issue_day
    assert issue_day(None, "") == (TODAY, "", [])
    assert issue_day("", "") == (TODAY, "", [])
    assert issue_day(" 2026-12-31 ", "") == (TODAY, "", [])
    assert issue_day(date(2026, 12, 31), "") == (TODAY, "", [])
    assert issue_day("2026-12-29", "Consegna di ieri l'altro") == (
        date(2026, 12, 29), "Consegna di ieri l'altro", [{"code": "ddt_backdated", "severity": "warning", "days": 2}])
    assert refusal(lambda: issue_day("2027-01-01", ""), BottlingError) == (
        400, "date_in_future", "Il DDT non può avere una data futura.", {"field": "issued_on"})
    assert refusal(lambda: issue_day("2025-12-30", "Un anno e un giorno fa"), BottlingError) == (
        400, "invalid_date", "Il DDT non può essere più vecchio di un anno.", {"field": "issued_on"})
    for malformed in ("31/12/2026", "2026-12-1", "2026-02-30", "oggi"):
        assert refusal(lambda value=malformed: issue_day(value, ""), BottlingError) == (
            400, "invalid_date", "Indica una data AAAA-MM-GG.", {"field": "issued_on"}), malformed


def test_the_day_of_a_daily_close():
    def close(closed_on):
        return refusal(lambda: retail.record_close({"closed_on": closed_on}, actor=None), retail.RetailError)

    # a day the close accepts goes on to the register's serial
    for accepted in (None, "", "2026-12-31", " 2026-12-30 ", "2026-1-5"):
        assert close(accepted)[:2] == (400, "rt_serial_required"), accepted
    assert close("2027-01-01") == (400, "date_in_future", "La data non può essere futura (closed_on).", {"field": "closed_on"})
    assert close("31/12/2026") == (400, "invalid_date", "Data non valida, AAAA-MM-GG (closed_on).", {"field": "closed_on"})
