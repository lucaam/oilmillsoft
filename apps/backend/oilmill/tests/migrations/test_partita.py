"""Migrations: moved from test_partita.py."""

from decimal import Decimal

import pytest
from django.db import connection
from django.db.migrations.executor import MigrationExecutor
from django.utils import timezone


@pytest.mark.django_db(transaction=True)
def test_the_partita_migration_moves_the_one_to_one_and_rolls_back():
    before = [("oilmill", "0040_partita_weighings_fk")]
    leaf = MigrationExecutor(connection).loader.graph.leaf_nodes("oilmill")

    def migrate(targets):
        MigrationExecutor(connection).migrate(targets)
        return MigrationExecutor(connection).loader.project_state(targets).apps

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

        apps = migrate([("oilmill", "0039_scrub_personal_data_from_audit")])
        assert apps.get_model("oilmill", "QueueTicket").objects.get(pk=ticket.pk).weighing_id == weighing.pk  # first delivery kept
        assert apps.get_model("oilmill", "Weighing").objects.filter(pk=second.pk).exists()  # no delivery lost
    finally:
        migrate(leaf)
