"""Migrations: moved from test_ingest_v2.py."""

from datetime import datetime, timezone
from decimal import Decimal

import pytest
from django.db import connection
from django.db.migrations.executor import MigrationExecutor


@pytest.mark.django_db(transaction=True)
def test_migrations_backfill_the_gross_weight_and_rename_duplicates():
    leaf = MigrationExecutor(connection).loader.graph.leaf_nodes("oilmill")

    def migrate(target):
        MigrationExecutor(connection).migrate([("oilmill", target)])
        return MigrationExecutor(connection).loader.project_state([("oilmill", target)]).apps

    try:
        apps = migrate("0043_weighing_gross_box_protect")
        Weighing_ = apps.get_model("oilmill", "Weighing")
        common = {"source": "scale_device", "source_ref": "same", "occurred_at": datetime(2026, 11, 1, 8, tzinfo=timezone.utc)}
        pending = Weighing_.objects.create(net_kg=Decimal("100.000"), tare_kg=Decimal("10.000"), **common)
        validated = Weighing_.objects.create(net_kg=Decimal("100.000"), tare_kg=None, is_validated=True, **common)

        apps = migrate("0045_weighing_unique_source_ref")
        Weighing_ = apps.get_model("oilmill", "Weighing")
        pending_now, validated_now = Weighing_.objects.get(pk=pending.pk), Weighing_.objects.get(pk=validated.pk)
        assert pending_now.gross_kg == Decimal("110.000")  # net + tare
        assert validated_now.gross_kg == Decimal("100.000")  # no tare
        assert validated_now.source_ref == "same"  # the validated one is kept
        assert pending_now.source_ref == f"same#dup-{pending.pk}"

        migrate("0042_remove_queueticket_weighing")  # and back
    finally:
        migrate(leaf[0][1])
