"""Migrations: moved from test_oil_kg.py."""

from datetime import date
from decimal import Decimal

import pytest
from django.db import connection
from django.db.migrations.executor import MigrationExecutor

pytestmark = pytest.mark.django_db


def _migrate(target):
    MigrationExecutor(connection).migrate([("oilmill", target)])
    return MigrationExecutor(connection).loader.project_state([("oilmill", target)]).apps


@pytest.mark.django_db(transaction=True)
def test_migration_0049_gives_kilos_to_the_batches_recorded_in_litres():
    leaf = MigrationExecutor(connection).loader.graph.leaf_nodes("oilmill")
    try:
        apps = _migrate("0048_oil_kg_density")
        customer = apps.get_model("oilmill", "Customer").objects.create(customer_number="M49", full_name="Mario Rossi")
        campaign, _ = apps.get_model("oilmill", "Campaign").objects.get_or_create(  # 0036 opens the current one
            label="2026/27", defaults={"start_date": date(2026, 7, 1), "end_date": date(2027, 6, 30)}
        )
        ticket_model = apps.get_model("oilmill", "QueueTicket")
        batch_model = apps.get_model("oilmill", "MillingBatch")
        with_oil, without_oil = (
            batch_model.objects.create(
                ticket=ticket_model.objects.create(customer=customer, campaign=campaign, queue_number=n, position=n, olives_kg=Decimal("275.00")),
                oil_liters=Decimal(liters),
            )
            for n, liters in ((1, "41.25"), (2, "0.00"))
        )

        apps = _migrate("0049_backfill_oil_kg")
        batch_model = apps.get_model("oilmill", "MillingBatch")
        migrated = batch_model.objects.get(pk=with_oil.pk)
        assert (migrated.oil_kg, migrated.oil_density_kg_per_l, migrated.oil_measured_unit) == (Decimal("37.79"), Decimal("0.9160"), "l")
        empty = batch_model.objects.get(pk=without_oil.pk)
        assert (empty.oil_kg, empty.oil_density_kg_per_l, empty.oil_measured_unit) == (None, None, "")

        _migrate("0048_oil_kg_density")  # the reverse is a no-op
        assert apps.get_model("oilmill", "MillingBatch").objects.get(pk=with_oil.pk).oil_liters == Decimal("41.25")
    finally:
        _migrate(leaf[0][1])
