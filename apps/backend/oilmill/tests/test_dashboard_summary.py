"""GET /dashboard/summary/: quantities as decimal strings quantized like their columns (WP8).

The dashboard used to send kg and litres as floats (499.75, 46.35): the UI formats decimal
strings with src/lib/format.js, and a float total of many weighings drifts from the Decimal sum.
The totals, the period stats and the tank chart were converted first; the ``operations`` block
(services.insights: throughputs, expected kg, the 14-day milling and oil rows) kept floats
until the wave C fixes. Minutes and counts are not quantities and stay numbers.
"""

from datetime import datetime, time, timedelta
from decimal import Decimal

import pytest
from django.utils import timezone

from oilmill.models import AppConfiguration, QueueTicket, StorageTank, TankMovement, UserProfile
from oilmill.tests.factories import (
    CustomerFactory,
    MillingBatchFactory,
    QueueTicketFactory,
    UserFactory,
    WeighingFactory,
)

pytestmark = pytest.mark.django_db

URL = "/api/v1/dashboard/summary/"


def _at(day, hour):
    return timezone.make_aware(datetime.combine(day, time(hour)))


@pytest.fixture
def office(client):
    client.force_login(UserFactory(role=UserProfile.ROLE_OFFICE))
    return client


@pytest.fixture
def mill():
    today = timezone.localdate()
    customer = CustomerFactory()
    WeighingFactory(customer=customer, net_kg=Decimal("312.500"), occurred_at=_at(today, 9))
    WeighingFactory(customer=customer, net_kg=Decimal("187.250"), occurred_at=_at(today, 10))
    WeighingFactory(customer=customer, net_kg=Decimal("999.000"), occurred_at=_at(today, 11), is_validated=False)
    WeighingFactory(customer=customer, net_kg=Decimal("100.000"), occurred_at=_at(today - timedelta(days=1), 9))
    WeighingFactory(customer=customer, net_kg=Decimal("50.000"), occurred_at=_at(today - timedelta(days=8), 9))

    MillingBatchFactory(oil_liters=Decimal("41.25"))
    MillingBatchFactory(oil_liters=Decimal("29.70"))

    north = StorageTank.objects.create(code="T1", name="Botte Nord", capacity_liters=Decimal("1200.00"))
    StorageTank.objects.create(code="T2", name="Botte Sud", capacity_liters=Decimal("900"))
    small = StorageTank.objects.create(code="T3", name="Botte Piccola", capacity_liters=Decimal("400.00"))
    TankMovement.objects.create(storage_tank=north, movement_type=TankMovement.TYPE_LOAD, liters=Decimal("41.25"))
    TankMovement.objects.create(storage_tank=north, movement_type=TankMovement.TYPE_ADJUSTMENT, liters=Decimal("10.10"))
    TankMovement.objects.create(storage_tank=north, movement_type=TankMovement.TYPE_UNLOAD, liters=Decimal("5.00"))
    TankMovement.objects.create(storage_tank=small, movement_type=TankMovement.TYPE_LOAD, liters=Decimal("1.00"))
    return today


def test_totals_and_tanks_are_quantized_decimal_strings(office, mill):
    data = office.get(f"{URL}?period=week").json()

    totals = data["totals"]
    assert totals["olive_kg_today"] == "499.750"  # validated only: the 999 kg pending one is out
    assert totals["oil_liters_total"] == "70.95"
    assert totals["oil_in_tanks_total"] == "47.35"  # 46.35 in T1 + 1.00 in T3
    assert totals["weighings"] == 4
    assert totals["active_tanks"] == 2
    assert totals["storage_tanks"] == 3
    assert totals["queued_tickets"] == 0

    assert data["charts"]["oil_by_tank"] == [
        # 46.35 / 1200 = 3.8625 % -> 3.9
        {"tank": "Botte Nord", "code": "T1", "liters": "46.35", "capacity_liters": "1200.00", "fill_percentage": "3.9", "status": "available"},
        {"tank": "Botte Sud", "code": "T2", "liters": "0.00", "capacity_liters": "900.00", "fill_percentage": "0.0", "status": "available"},
        # 1 / 400 = 0.25 % -> 0.3 (half up, not the banker's 0.2)
        {"tank": "Botte Piccola", "code": "T3", "liters": "1.00", "capacity_liters": "400.00", "fill_percentage": "0.3", "status": "available"},
    ]
    milling = next(row for row in data["charts"]["queue_by_status"] if row["status"] == QueueTicket.STATUS_MILLING)
    assert milling["count"] == 2


def test_period_statistics_per_period(office, mill):
    today = mill
    week = office.get(f"{URL}?period=week").json()
    assert week["period_stats"] == {"total_kg": "599.750", "count": 3, "max_kg": "312.500", "min_kg": "100.000"}
    by_date = {row["date"]: row["kg"] for row in week["charts"]["period_weights"]}
    assert len(by_date) == 7
    assert by_date[today.isoformat()] == "499.750"
    assert by_date[(today - timedelta(days=1)).isoformat()] == "100.000"
    assert by_date[(today - timedelta(days=2)).isoformat()] == "0.000"  # quantized like the column, not "0"
    assert week["charts"]["daily_weights"] == week["charts"]["period_weights"]

    month = office.get(f"{URL}?period=month").json()
    assert month["period_stats"] == {"total_kg": "649.750", "count": 4, "max_kg": "312.500", "min_kg": "50.000"}
    assert len(month["charts"]["period_weights"]) == 30

    day = office.get(f"{URL}?period=day").json()
    assert day["period_stats"] == {"total_kg": "499.750", "count": 2, "max_kg": "312.500", "min_kg": "187.250"}
    hours = {row["label"]: row["kg"] for row in day["charts"]["period_weights"]}
    assert len(hours) == 24
    assert (hours["09:00"], hours["10:00"], hours["11:00"]) == ("312.500", "187.250", "0.000")


def test_an_empty_mill_sends_zeros_and_no_minimum_or_maximum(office):
    data = office.get(URL).json()

    assert data["period"] == "week"
    assert data["totals"]["olive_kg_today"] == "0.000"
    assert data["totals"]["oil_liters_total"] == "0.00"
    assert data["totals"]["oil_in_tanks_total"] == "0.00"
    assert data["totals"]["active_tanks"] == 0
    # no weighing in the period: there is no heaviest or lightest one (it used to say 0 kg)
    assert data["period_stats"] == {"total_kg": "0.000", "count": 0, "max_kg": None, "min_kg": None}
    assert {row["kg"] for row in data["charts"]["period_weights"]} == {"0.000"}
    assert data["charts"]["oil_by_tank"] == []


def test_no_float_left_in_the_quantities(office, mill):
    # a completed milling of 2 hours: 300 kg of olives, 45.50 L of oil (the throughputs are not zero)
    config = AppConfiguration.get_current()
    config.expected_kg_per_hour = Decimal("125.50")
    config.save()
    done = MillingBatchFactory(
        ticket=QueueTicketFactory(status=QueueTicket.STATUS_COMPLETED, olives_kg=Decimal("300.00")),
        started_at=timezone.now() - timedelta(hours=2), completed_at=timezone.now(), oil_liters=Decimal("45.50"),
    )
    assert done.completed_at is not None

    data = office.get(f"{URL}?period=week").json()
    kpis = data["operations"]["kpis"]
    operations_rows = data["operations"]["charts"]["period_milling"]
    quantities = [
        data["totals"]["olive_kg_today"], data["totals"]["oil_liters_total"], data["totals"]["oil_in_tanks_total"],
        data["period_stats"]["total_kg"], data["period_stats"]["max_kg"], data["period_stats"]["min_kg"],
        *[row["kg"] for row in data["charts"]["period_weights"]],
        *[row[key] for row in data["charts"]["oil_by_tank"] for key in ("liters", "capacity_liters", "fill_percentage")],
        *[kpis[key] for key in ("throughput_liters_per_hour", "throughput_liters_per_hour_actual", "throughput_kg_per_hour_actual",
                                "expected_kg_per_hour", "expected_kg_per_day")],
        *[row[key] for row in operations_rows for key in ("kg", "milling_kg", "oil_liters")],
    ]
    assert all(isinstance(value, str) for value in quantities), quantities
    assert all(Decimal(value) >= 0 for value in quantities)
    # quantized like the columns: L/h and kg/h at 2 decimals, kg at 3, L at 2
    assert (kpis["throughput_liters_per_hour_actual"], kpis["throughput_kg_per_hour_actual"]) == ("22.75", "150.00")
    assert (kpis["expected_kg_per_hour"], kpis["expected_kg_per_day"]) == ("125.50", "0.00")
    today_row = next(row for row in operations_rows if row["date"] == timezone.localdate().isoformat())
    assert (today_row["milling_kg"], today_row["oil_liters"], today_row["completed_count"]) == ("300.000", "45.50", 1)
    # the minutes and the counts stay numbers (not quantities)
    assert isinstance(data["operations"]["queue_snapshot"]["queued"], int)
    assert isinstance(kpis["avg_milling_minutes"], (int, float))


# --- who reads the dashboard -----------------------------------------------------------------------

from oilmill.permissions import QUEUE_OPERATORS, STAFF  # noqa: E402
from oilmill.views.settings_dashboard import dashboard_summary, operations_insights  # noqa: E402


def test_the_dashboard_and_the_insights_declare_their_roles():
    assert [set(permission.roles) for permission in dashboard_summary.cls.permission_classes] == [set(STAFF)]
    assert [set(permission.roles) for permission in operations_insights.cls.permission_classes] == [set(QUEUE_OPERATORS)]


@pytest.mark.parametrize("role, status", [
    (UserProfile.ROLE_OFFICE, 200), (UserProfile.ROLE_TABLET, 403), (UserProfile.ROLE_FORKLIFT, 403), (UserProfile.ROLE_VIEWER, 403),
])
def test_the_dashboard_is_the_office_s(client, role, status):
    client.force_login(UserFactory(role=role))
    assert client.get(URL).status_code == status
