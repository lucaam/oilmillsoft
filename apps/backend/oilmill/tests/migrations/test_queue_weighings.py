"""The migrations of the queue and the weighings, back and forward: the campaigns and their numbering
(0035-0037), the partita of N weighings (0040), the gross weight (0043-0045), the versions (0058)."""

from datetime import UTC, datetime
from decimal import Decimal

import pytest
from django.db import connection
from django.db.migrations.executor import MigrationExecutor
from django.utils import timezone

from oilmill.models import Campaign
from oilmill.tests.migrations.helpers import leaf_migration, migrate, table_columns

NUMBERING_BEFORE = "0035_campaign_counter_audit_fields"
NUMBERING_AFTER = "0037_queue_number_per_campaign"
NUMBERING_ORIGIN = "0034_public_link"


def _old_customer(apps):
    return apps.get_model("oilmill", "Customer").objects.create(
        customer_number="C0007", first_name="Mario", last_name="Rossi", full_name="Mario Rossi",
        street_type="Via", street_name="Roma", street_number="1", city="Bari", province="BA",
    )


@pytest.mark.django_db(transaction=True)
def test_backfill_assigns_campaigns_and_positions_and_the_schema_rolls_back():
    leaf = leaf_migration()
    try:
        apps = migrate(NUMBERING_BEFORE)
        old_ticket_model = apps.get_model("oilmill", "QueueTicket")
        customer = _old_customer(apps)
        last_season = old_ticket_model.objects.create(customer=customer, queue_number=1, status="collected", olives_kg=Decimal("300.00"))
        old_ticket_model.objects.filter(pk=last_season.pk).update(created_at=timezone.make_aware(datetime(2026, 3, 1, 10)))
        this_season = old_ticket_model.objects.create(customer=customer, queue_number=2, status="queued", olives_kg=Decimal("200.00"))

        apps = migrate(NUMBERING_AFTER)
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
        origin_apps = migrate(NUMBERING_ORIGIN)
        numbers = dict(origin_apps.get_model("oilmill", "QueueTicket").objects.values_list("id", "queue_number"))
        assert numbers[last_season.pk] == 1  # the oldest ticket keeps its number
        assert numbers[this_season.pk] == 2  # the duplicate moves past the maximum
    finally:
        migrate(leaf)


@pytest.mark.django_db(transaction=True)
def test_the_partita_migration_moves_the_one_to_one_and_rolls_back():
    before = "0040_partita_weighings_fk"
    leaf = leaf_migration()

    try:
        apps = migrate(before)
        Customer = apps.get_model("oilmill", "Customer")
        customer = Customer.objects.create(customer_number="C0099", first_name="Mario", last_name="Rossi", full_name="Mario Rossi", street_type="Via", street_name="Roma", street_number="1", city="Bari", province="BA")
        Campaign = apps.get_model("oilmill", "Campaign")
        campaign, _ = Campaign.objects.get_or_create(label="2030/31", defaults={"start_date": "2030-07-01", "end_date": "2031-06-30"})
        WeighingOld = apps.get_model("oilmill", "Weighing")
        weighing = WeighingOld.objects.create(customer=customer, source="test", occurred_at=timezone.now(), net_kg=Decimal("200.000"))
        TicketOld = apps.get_model("oilmill", "QueueTicket")
        # historical kilos that differ from the weighing (e.g. corrected by the office)
        ticket = TicketOld.objects.create(customer=customer, campaign=campaign, queue_number=1, position=1, weighing=weighing, status="completed", olives_kg=Decimal("205.00"))

        apps = migrate(leaf)
        assert apps.get_model("oilmill", "Weighing").objects.get(pk=weighing.pk).queue_ticket_id == ticket.pk
        assert apps.get_model("oilmill", "QueueTicket").objects.get(pk=ticket.pk).olives_kg == Decimal("205.00")  # not recomputed
        # a second delivery joins the partita, then roll back to the one-to-one
        second = apps.get_model("oilmill", "Weighing").objects.create(customer_id=customer.pk, source="test", occurred_at=timezone.now(), net_kg=Decimal("10.000"), queue_ticket_id=ticket.pk)

        apps = migrate("0039_scrub_personal_data_from_audit")
        assert apps.get_model("oilmill", "QueueTicket").objects.get(pk=ticket.pk).weighing_id == weighing.pk  # first delivery kept
        assert apps.get_model("oilmill", "Weighing").objects.filter(pk=second.pk).exists()  # no delivery lost
    finally:
        migrate(leaf)


@pytest.mark.django_db(transaction=True)
def test_migrations_backfill_the_gross_weight_and_rename_duplicates():
    leaf = MigrationExecutor(connection).loader.graph.leaf_nodes("oilmill")

    try:
        apps = migrate("0043_weighing_gross_box_protect")
        Weighing_ = apps.get_model("oilmill", "Weighing")
        common = {"source": "scale_device", "source_ref": "same", "occurred_at": datetime(2026, 11, 1, 8, tzinfo=UTC)}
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


VERSIONS_BEFORE = [("oilmill", "0057_sso_identity")]
VERSIONS_AFTER = [("oilmill", "0058_versions_and_idempotency")]


def _tables():
    return set(connection.introspection.table_names())


@pytest.mark.django_db(transaction=True)
def test_existing_rows_get_version_one_and_the_migration_goes_back():
    executor = MigrationExecutor(connection)
    leaf = executor.loader.graph.leaf_nodes("oilmill")
    try:
        executor.migrate(VERSIONS_BEFORE)
        assert "version" not in table_columns("oilmill_customer")
        assert "oilmill_idempotencykey" not in _tables()
        old = executor.loader.project_state(VERSIONS_BEFORE).apps
        customer = old.get_model("oilmill", "Customer").objects.create(customer_number="M0058", full_name="Cliente storico")
        weighing = old.get_model("oilmill", "Weighing").objects.create(
            customer_id=customer.pk, source="legacy", occurred_at=timezone.now(), net_kg="100.000", raw={},
        )

        executor = MigrationExecutor(connection)
        executor.migrate(VERSIONS_AFTER)
        new = executor.loader.project_state(VERSIONS_AFTER).apps
        assert new.get_model("oilmill", "Customer").objects.get(pk=customer.pk).version == 1
        assert new.get_model("oilmill", "Weighing").objects.get(pk=weighing.pk).version == 1
        assert {"version"} <= table_columns("oilmill_millingbatch")
        assert "oilmill_idempotencykey" in _tables()
    finally:
        executor = MigrationExecutor(connection)
        executor.migrate(leaf)  # the rest of the suite runs on the latest schema
