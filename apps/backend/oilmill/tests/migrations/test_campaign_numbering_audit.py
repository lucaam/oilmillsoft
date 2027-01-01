"""Migrations: moved from test_campaign_numbering_audit.py."""

from datetime import datetime
from decimal import Decimal

import pytest
from django.db import connection
from django.db.migrations.executor import MigrationExecutor
from django.utils import timezone

from oilmill.models import Campaign

BEFORE = [("oilmill", "0035_campaign_counter_audit_fields")]

AFTER = [("oilmill", "0037_queue_number_per_campaign")]

ORIGIN = [("oilmill", "0034_public_link")]


def _migrate(targets):
    executor = MigrationExecutor(connection)
    executor.migrate(targets)
    return MigrationExecutor(connection).loader.project_state(targets).apps


def _old_customer(apps):
    return apps.get_model("oilmill", "Customer").objects.create(
        customer_number="C0007", first_name="Mario", last_name="Rossi", full_name="Mario Rossi",
        street_type="Via", street_name="Roma", street_number="1", city="Bari", province="BA",
    )


@pytest.mark.django_db(transaction=True)
def test_backfill_assigns_campaigns_and_positions_and_the_schema_rolls_back():
    leaf = MigrationExecutor(connection).loader.graph.leaf_nodes("oilmill")
    try:
        apps = _migrate(BEFORE)
        old_ticket_model = apps.get_model("oilmill", "QueueTicket")
        customer = _old_customer(apps)
        last_season = old_ticket_model.objects.create(customer=customer, queue_number=1, status="collected", olives_kg=Decimal("300.00"))
        old_ticket_model.objects.filter(pk=last_season.pk).update(created_at=timezone.make_aware(datetime(2026, 3, 1, 10)))
        this_season = old_ticket_model.objects.create(customer=customer, queue_number=2, status="queued", olives_kg=Decimal("200.00"))

        apps = _migrate(AFTER)
        ticket_model = apps.get_model("oilmill", "QueueTicket")
        migrated = {t.pk: t for t in ticket_model.objects.select_related("campaign")}
        assert migrated[last_season.pk].campaign.label == "2025/26"
        assert migrated[this_season.pk].campaign.label == Campaign.bounds_for(timezone.localdate())[0]
        assert [migrated[last_season.pk].position, migrated[this_season.pk].position] == [1, 2]  # order kept
        counters = dict(apps.get_model("oilmill", "Counter").objects.values_list("key", "value"))
        assert counters["queue:2025/26"] == 1
        assert counters[f"queue:{migrated[this_season.pk].campaign.label}"] == 2
        assert counters["queue-position"] == 2
        assert counters["customer"] == 7

        # the new campaign restarts at #1: rolling back must still restore globally unique numbers
        ticket_model.objects.filter(pk=this_season.pk).update(queue_number=1)
        origin_apps = _migrate(ORIGIN)
        numbers = dict(origin_apps.get_model("oilmill", "QueueTicket").objects.values_list("id", "queue_number"))
        assert numbers[last_season.pk] == 1  # the oldest ticket keeps its number
        assert numbers[this_season.pk] == 2  # the duplicate moves past the maximum
    finally:
        _migrate(leaf)
