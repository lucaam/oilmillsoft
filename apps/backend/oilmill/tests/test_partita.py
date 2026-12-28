"""Step D18: a partita is the N weighings of one customer milled together."""

import json
from datetime import timedelta
from decimal import Decimal

import pytest
from django.db import connection
from django.db.migrations.executor import MigrationExecutor
from django.utils import timezone

from oilmill.models import PublicLink, QueueTicket, UserProfile, Weighing
from oilmill.services.partita import PartitaError, attach_weighings, create_partita
from oilmill.tests.factories import CustomerFactory, QueueTicketFactory, UserFactory, WeighingFactory


@pytest.mark.django_db
def test_a_partita_holds_several_deliveries_of_one_customer():
    customer = CustomerFactory()
    first = WeighingFactory(customer=customer, net_kg=Decimal("312.500"))
    second = WeighingFactory(customer=customer, net_kg=Decimal("187.255"))

    ticket = create_partita(customer, [first, second], status=QueueTicket.STATUS_QUEUED)

    assert set(ticket.weighings.all()) == {first, second}
    assert ticket.olives_kg == Decimal("499.76")  # 499.755 rounded half up
    first.refresh_from_db()
    assert first.queue_ticket == ticket


@pytest.mark.django_db
def test_a_partita_never_mixes_customers_nor_steals_queued_deliveries():
    customer, other = CustomerFactory(), CustomerFactory()
    mine = WeighingFactory(customer=customer)
    theirs = WeighingFactory(customer=other)

    with pytest.raises(PartitaError, match="un solo cliente"):
        create_partita(customer, [mine, theirs], status=QueueTicket.STATUS_QUEUED)
    assert not Weighing.objects.filter(queue_ticket__isnull=False).exists()  # nothing half-attached

    ticket = create_partita(customer, [mine], status=QueueTicket.STATUS_QUEUED)
    with pytest.raises(PartitaError, match="già in un'altra partita"):
        create_partita(customer, [mine], status=QueueTicket.STATUS_QUEUED)
    assert QueueTicket.objects.filter(customer=customer).get() == ticket


@pytest.mark.django_db
def test_deliveries_can_join_an_open_partita_only():
    customer = CustomerFactory()
    ticket = create_partita(customer, [WeighingFactory(customer=customer, net_kg=Decimal("100.000"))], status=QueueTicket.STATUS_QUEUED)

    attach_weighings(ticket, [WeighingFactory(customer=customer, net_kg=Decimal("50.000"))])
    ticket.refresh_from_db()
    assert ticket.weighings.count() == 2 and ticket.olives_kg == Decimal("150.00")

    QueueTicket.objects.filter(pk=ticket.pk).update(status=QueueTicket.STATUS_MILLING)
    with pytest.raises(PartitaError, match="ancora in coda"):
        attach_weighings(ticket, [WeighingFactory(customer=customer)])


@pytest.mark.django_db
def test_a_weighing_in_a_partita_cannot_change_customer(client):
    client.force_login(UserFactory(role=UserProfile.ROLE_OFFICE))
    customer = CustomerFactory()
    weighing = WeighingFactory(customer=customer, is_validated=False, source="manual")
    QueueTicketFactory(customer=customer, weighings=[weighing])
    other = CustomerFactory()

    patch = client.patch(f"/api/v1/weighings/{weighing.id}/", json.dumps({"customer_id": other.id}), content_type="application/json")
    assign = client.post(f"/api/v1/weighings/{weighing.id}/assign-customer/", json.dumps({"customer_id": other.id}), content_type="application/json")

    assert patch.status_code == 400  # the serializer refuses it
    assert assign.status_code == 409 and assign.json()["code"] == "weighing_in_partita"  # a conflict to resolve (offline)
    weighing.refresh_from_db()
    assert weighing.customer == customer


@pytest.mark.django_db
def test_removing_a_partita_frees_its_deliveries_and_undo_takes_them_back(client):
    from oilmill.models import AuditEvent

    client.force_login(UserFactory(role=UserProfile.ROLE_TABLET))
    customer = CustomerFactory()
    deliveries = [WeighingFactory(customer=customer) for _ in range(2)]
    ticket = create_partita(customer, deliveries, status=QueueTicket.STATUS_QUEUED)

    assert client.post(f"/api/v1/queue-tickets/{ticket.id}/remove/").status_code == 200
    assert Weighing.objects.filter(pk__in=[w.pk for w in deliveries], queue_ticket__isnull=True).count() == 2

    removal = AuditEvent.objects.filter(event_type="queue.removed").latest("id")
    assert client.post("/api/v1/queue-tickets/undo/", {"event_id": removal.id}, content_type="application/json").status_code == 200
    assert set(QueueTicket.objects.get(pk=ticket.pk).weighings.all()) == set(deliveries)


@pytest.mark.django_db
def test_ticket_api_lists_the_deliveries_and_the_tv_links_the_first_one(client):
    client.force_login(UserFactory(role=UserProfile.ROLE_TABLET))
    customer = CustomerFactory()
    later = WeighingFactory(customer=customer, occurred_at=timezone.now())
    earlier = WeighingFactory(customer=customer, occurred_at=timezone.now() - timedelta(hours=2))
    ticket = create_partita(customer, [later, earlier], status=QueueTicket.STATUS_QUEUED)

    item = next(t for t in client.get("/api/v1/queue-tickets/?page_size=50").json()["results"] if t["id"] == ticket.id)
    assert sorted(item["weighings"]) == sorted([later.id, earlier.id])

    public = next(t for t in client.get("/api/v1/public-queue/").json()["queue"] if t["id"] == ticket.id)
    assert public["public_token"] == PublicLink.objects.get(weighing=earlier).token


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


@pytest.mark.django_db
def test_the_denomination_of_a_dop_is_one_group_whatever_its_case_and_spaces(client):
    from oilmill.tests.adm2_helpers import login

    customer = CustomerFactory()
    typed = WeighingFactory(customer=customer, certification="dop", certification_name="Terra di Bari")
    retyped = WeighingFactory(customer=customer, certification="dop", certification_name="  terra  DI bari ")

    [suggestion] = login(client, UserProfile.ROLE_OFFICE).get("/api/v1/queue-tickets/suggestions/").json()
    ticket = create_partita(customer, [typed, retyped], status=QueueTicket.STATUS_QUEUED)

    assert suggestion["group"] == {"is_organic": False, "certification": "dop", "certification_name": "Terra di Bari"}
    assert sorted(suggestion["weighing_ids"]) == sorted([typed.id, retyped.id])
    assert ticket.weighings.count() == 2
