from datetime import datetime
from datetime import timezone as dt_timezone
from zoneinfo import ZoneInfo

import pytest
from django.utils import timezone

from oilmill.models import UserProfile
from oilmill.tests.factories import UserFactory, WeighingFactory

pytestmark = pytest.mark.django_db
ROME = ZoneInfo("Europe/Rome")


def test_revenue_today_uses_the_local_date_right_after_midnight(client, monkeypatch):
    # 23:30 UTC on Nov 11 is already 00:30 of Nov 12 in Rome.
    monkeypatch.setattr(timezone, "now", lambda: datetime(2026, 11, 11, 23, 30, tzinfo=dt_timezone.utc))
    todays = WeighingFactory(occurred_at=datetime(2026, 11, 12, 0, 10, tzinfo=ROME))
    WeighingFactory(occurred_at=datetime(2026, 11, 11, 20, 0, tzinfo=ROME))  # yesterday (local)

    client.force_login(UserFactory(role=UserProfile.ROLE_OFFICE))
    data = client.get("/api/v1/revenue/today-customers/").json()

    customer_ids = [row["customer_id"] for row in data["customers"]]
    assert customer_ids == [todays.customer_id]
