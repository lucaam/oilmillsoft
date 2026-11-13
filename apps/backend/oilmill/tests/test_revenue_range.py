"""Step F21: revenue over a date range in Decimal, audited repricing, one definition of kg."""

import json
from datetime import datetime, time, timedelta
from decimal import Decimal

import pytest
from django.utils import timezone

from oilmill.models import AppConfiguration, AuditEvent, UserProfile, Weighing
from oilmill.services.insights import build_operations_insights
from oilmill.tests.factories import CustomerFactory, UserFactory, WeighingFactory

pytestmark = pytest.mark.django_db


def _at(day, hour=9):
    return timezone.make_aware(datetime.combine(day, time(hour)))


@pytest.fixture
def mario():
    config = AppConfiguration.get_current()
    config.member_price_per_kg = Decimal("0.15")
    config.save()
    customer = CustomerFactory(is_member=True)
    today = timezone.localdate()
    WeighingFactory(customer=customer, net_kg=Decimal("312.500"), occurred_at=_at(today), applied_price_per_kg=None)
    WeighingFactory(customer=customer, net_kg=Decimal("187.250"), occurred_at=_at(today, 10), applied_price_per_kg=None)
    WeighingFactory(customer=customer, net_kg=Decimal("100.000"), occurred_at=_at(today - timedelta(days=1)), applied_price_per_kg=Decimal("0.20"))
    WeighingFactory(customer=customer, net_kg=Decimal("999.000"), occurred_at=_at(today), is_validated=False)  # pending: not billed
    return customer


def _get(client, query=""):
    return client.get(f"/api/v1/revenue/customers/{query}")


def test_revenue_is_decimal_and_rounded_per_line(client, mario):
    client.force_login(UserFactory(role=UserProfile.ROLE_OFFICE))
    body = _get(client).json()

    (row,) = body["customers"]
    assert (row["total_kg"], row["price_per_kg"], row["amount_due"]) == ("499.750", "0.15", "74.97")  # 46.88 + 28.09
    assert [line["amount"] for line in row["weighings"]] == ["46.88", "28.09"]
    assert body["totals"] == {"customers": 1, "total_kg": "499.750", "amount_due": "74.97"}


def test_a_date_range_adds_the_previous_days(client, mario):
    client.force_login(UserFactory(role=UserProfile.ROLE_OFFICE))
    today = timezone.localdate()
    body = _get(client, f"?date_from={today - timedelta(days=1)}&date_to={today}").json()

    (row,) = body["customers"]
    assert row["total_kg"] == "599.750"
    assert row["amount_due"] == "94.97"  # + 100 kg x 0.20 of yesterday
    assert _get(client, "?date_from=2026-13-01").status_code == 400
    assert _get(client, f"?date_from={today}&date_to={today - timedelta(days=1)}").status_code == 400
    assert _get(client, f"?date_from={today - timedelta(days=400)}&date_to={today}").status_code == 400
    assert client.get("/api/v1/revenue/today-customers/").json()["customers"][0]["amount_due"] == "74.97"  # former path


def test_repricing_is_for_administrators_and_audited_line_by_line(client, mario):
    client.force_login(UserFactory(role=UserProfile.ROLE_OFFICE))
    url = f"/api/v1/revenue/customers/{mario.id}/"
    assert client.patch(url, json.dumps({"price_per_kg": "0.10"}), content_type="application/json").status_code == 403

    admin = UserFactory(role=UserProfile.ROLE_ADMIN)
    client.force_login(admin)
    response = client.patch(url, json.dumps({"price_per_kg": "0.10"}), content_type="application/json")

    assert response.status_code == 200, response.content
    assert response.json()["amount_due"] == "49.98"  # 31.25 + 18.73 (rounded per line)
    today_lines = Weighing.objects.filter(customer=mario, is_validated=True, occurred_at__date=timezone.localdate())
    assert set(today_lines.values_list("applied_price_per_kg", flat=True)) == {Decimal("0.10")}
    assert Weighing.objects.get(customer=mario, net_kg=Decimal("100.000")).applied_price_per_kg == Decimal("0.20")  # other day
    summary = AuditEvent.objects.get(event_type="revenue.repriced")
    assert summary.actor == admin and summary.payload["price_per_kg"] == "0.1000"  # 4 decimals, as stored
    assert AuditEvent.objects.filter(event_type="weighing.edited", actor=admin).count() == 2


def test_repricing_takes_four_decimals_like_a_price_per_quintal(client, mario):
    # F3: 13.50 €/q.le is exactly 0.1350 €/kg; the amounts stay rounded per line
    client.force_login(UserFactory(role=UserProfile.ROLE_ADMIN))
    url = f"/api/v1/revenue/customers/{mario.id}/"
    response = client.patch(url, json.dumps({"price_per_kg": "0.1350"}), content_type="application/json")

    assert response.status_code == 200, response.content
    row = response.json()
    assert [line["price_per_kg"] for line in row["weighings"]] == ["0.1350", "0.1350"]
    assert [line["amount"] for line in row["weighings"]] == ["42.19", "25.28"]  # 42.1875, 25.27875
    assert row["amount_due"] == "67.47"
    assert row["partita_lines"] == []  # F3 fills it (charge lines other than the milling)
    for value in ("abc", "-0.01", "NaN", "1000000"):
        assert client.patch(url, json.dumps({"price_per_kg": value}), content_type="application/json").status_code == 400


def test_dashboard_statistics_and_revenue_count_the_same_kilos(client, mario):
    # dashboard: validated weighings per day; statistics counted only those already in a partita
    client.force_login(UserFactory(role=UserProfile.ROLE_ADMIN))
    today = timezone.localdate()
    insights_kg = {row["date"]: row["kg"] for row in build_operations_insights()["charts"]["period_weights"]}
    dashboard = client.get("/api/v1/dashboard/summary/?period=week").json()
    dashboard_kg = {row["date"]: row["kg"] for row in dashboard["charts"]["period_weights"]}

    assert insights_kg[today.isoformat()] == dashboard_kg[today.isoformat()] == "499.750"
    assert insights_kg[(today - timedelta(days=1)).isoformat()] == "100.000"


def test_the_row_price_is_the_applied_one_when_every_line_shares_it(client, mario):
    # the default price is 0.15: the row used to say 0.15 for weighings billed at 0.20
    client.force_login(UserFactory(role=UserProfile.ROLE_OFFICE))
    yesterday = timezone.localdate() - timedelta(days=1)

    (row,) = _get(client, f"?date_from={yesterday}&date_to={yesterday}").json()["customers"]

    assert row["mixed_prices"] is False and Decimal(row["price_per_kg"]) == Decimal("0.20")
    assert row["amount_due"] == "20.00"


def test_the_row_price_is_null_and_mixed_when_the_lines_differ(client, mario):
    client.force_login(UserFactory(role=UserProfile.ROLE_OFFICE))
    today = timezone.localdate()

    (row,) = _get(client, f"?date_from={today - timedelta(days=1)}&date_to={today}").json()["customers"]

    assert (row["price_per_kg"], row["mixed_prices"]) == (None, True)  # 0.15 (default) today, 0.20 yesterday
    assert {Decimal(line["price_per_kg"]) for line in row["weighings"]} == {Decimal("0.15"), Decimal("0.20")}


def test_equal_prices_with_different_decimals_are_not_mixed(client, mario):
    client.force_login(UserFactory(role=UserProfile.ROLE_OFFICE))
    today = timezone.localdate()
    yesterday = today - timedelta(days=1)
    Weighing.objects.filter(customer=mario, is_validated=True, occurred_at__date=yesterday).update(applied_price_per_kg=Decimal("0.15"))

    (row,) = _get(client, f"?date_from={yesterday}&date_to={today}").json()["customers"]

    # today: no applied price, the default 0.15; yesterday: 0.15 applied
    assert row["mixed_prices"] is False and Decimal(row["price_per_kg"]) == Decimal("0.15")
