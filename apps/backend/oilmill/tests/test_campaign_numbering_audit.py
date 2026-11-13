"""Step D17: campaigns, race-free counters, per-campaign queue numbers, actor-aware audit."""

import json
import threading
from concurrent.futures import ThreadPoolExecutor
from datetime import date, datetime
from decimal import Decimal

import pytest
from django.db import IntegrityError, connection, transaction
from django.db.migrations.executor import MigrationExecutor
from django.utils import timezone

from oilmill.device_auth import issue_device_token
from oilmill.models import AuditEvent, Campaign, Counter, Customer, QueueTicket, UserProfile
from oilmill.services.numbering import allocate, next_queue_number, peek_customer_number
from oilmill.tests.factories import CustomerFactory, QueueTicketFactory, UserFactory, WeighingFactory

FORKLIFT_KEY = "forklift-key-0123456789abcdefgh"


def _today(monkeypatch, day):
    monkeypatch.setattr(timezone, "localdate", lambda *args, **kwargs: day)


# --- campaigns -------------------------------------------------------------------------


@pytest.mark.parametrize(
    "day,label",
    [(date(2026, 6, 30), "2025/26"), (date(2026, 7, 1), "2026/27"), (date(2027, 1, 15), "2026/27"), (date(2099, 12, 31), "2099/00")],
)
def test_campaign_runs_from_1_july_to_30_june(day, label):
    computed, start, end = Campaign.bounds_for(day)
    assert computed == label
    assert start <= day <= end
    assert (start.month, start.day, end.month, end.day) == (7, 1, 6, 30)


@pytest.mark.django_db
def test_current_campaign_rolls_over_after_30_june(monkeypatch):
    _today(monkeypatch, date(2027, 6, 30))
    old = Campaign.current()
    assert old.label == "2026/27" and old.is_current

    _today(monkeypatch, date(2027, 7, 1))
    new = Campaign.current()

    assert new.label == "2027/28"
    old.refresh_from_db()
    assert not old.is_current
    assert list(Campaign.objects.filter(is_current=True)) == [new]


@pytest.mark.django_db
def test_only_one_campaign_can_be_current():
    assert Campaign.current().is_current
    with pytest.raises(IntegrityError), transaction.atomic():
        Campaign.objects.create(label="2030/31", start_date=date(2030, 7, 1), end_date=date(2031, 6, 30), is_current=True)


# --- queue numbering --------------------------------------------------------------------


@pytest.mark.django_db
def test_queue_numbers_restart_in_every_campaign(monkeypatch):
    customer = CustomerFactory()
    _today(monkeypatch, date(2027, 6, 30))
    first = [QueueTicket.objects.create(customer=customer, olives_kg=Decimal("100.00")) for _ in range(2)]
    _today(monkeypatch, date(2027, 7, 1))
    second = QueueTicket.objects.create(customer=customer, olives_kg=Decimal("100.00"))

    assert [t.queue_number for t in first] == [1, 2]
    assert {t.campaign.label for t in first} == {"2026/27"}
    assert second.campaign.label == "2027/28"
    assert second.queue_number == 1
    assert second.position > first[1].position  # positions never restart: the queue order is global


@pytest.mark.django_db
def test_queue_number_is_unique_within_a_campaign_only():
    ticket = QueueTicketFactory(queue_number=7)
    other = Campaign.objects.create(label="2030/31", start_date=date(2030, 7, 1), end_date=date(2031, 6, 30))
    QueueTicketFactory(queue_number=7, campaign=other)  # same number, another campaign: fine
    with pytest.raises(IntegrityError), transaction.atomic():
        QueueTicketFactory(queue_number=7, campaign=ticket.campaign)


@pytest.mark.django_db
def test_numbers_inserted_directly_raise_the_counter_floor():
    QueueTicketFactory(queue_number=41)  # seed/import that bypassed the counter
    assert next_queue_number(Campaign.current()) == 42
    assert allocate("custom", floor=10) == 11
    assert allocate("custom") == 12  # the counter remembers, even without a floor


@pytest.mark.django_db(transaction=True)
def test_concurrent_allocations_never_return_the_same_number():
    workers = 8
    barrier = threading.Barrier(workers)

    def allocate_one(_):
        try:
            barrier.wait(timeout=10)
            return allocate("concurrency-test")
        finally:
            connection.close()  # every thread has its own connection

    with ThreadPoolExecutor(max_workers=workers) as pool:
        values = list(pool.map(allocate_one, range(workers)))

    assert sorted(values) == list(range(1, workers + 1))
    assert Counter.objects.get(key="concurrency-test").value == workers


# --- customer numbers -------------------------------------------------------------------


@pytest.fixture
def office_user():
    return UserFactory(role=UserProfile.ROLE_OFFICE)


@pytest.fixture
def office_client(client, office_user):
    client.force_login(office_user)
    return client


def _quick_create(client, last_name):
    payload = {"first_name": "Luigi", "last_name": last_name, "quick_create": True}
    return client.post("/api/v1/customers/", json.dumps(payload), content_type="application/json")


@pytest.mark.django_db
def test_customer_numbers_are_allocated_and_the_preview_does_not_consume_them(office_client):
    CustomerFactory(customer_number="C0041")

    preview = office_client.get("/api/v1/customers/next-number/").json()["next_customer_number"]
    assert preview == office_client.get("/api/v1/customers/next-number/").json()["next_customer_number"] == "42"

    first = _quick_create(office_client, "Primo")
    second = _quick_create(office_client, "Secondo")
    assert first.status_code == second.status_code == 201, (first.content, second.content)
    assert [first.json()["customer_number"], second.json()["customer_number"]] == ["42", "43"]
    assert peek_customer_number() == "44"


# --- audit actor ------------------------------------------------------------------------


@pytest.mark.django_db
def test_audit_records_the_user_who_acted(office_client, office_user):
    response = _quick_create(office_client, "Verdi")
    assert response.status_code == 201, response.content
    customer = Customer.objects.get(pk=response.json()["id"])

    event = AuditEvent.objects.get(event_type="customer.created")
    assert event.actor == office_user
    assert event.actor_username == office_user.username
    assert event.actor_type == AuditEvent.ACTOR_USER
    assert (event.target_type, event.target_id) == ("customer", str(customer.pk))
    # no personal data in the audit payload
    assert "Verdi" not in json.dumps(event.payload) and "Luigi" not in json.dumps(event.payload)


@pytest.mark.django_db
def test_audit_records_devices_as_such(client):
    issue_device_token("forklift", FORKLIFT_KEY, allowed_sources=["forklift.log"], scopes=["ingest"])
    record = {"source": "forklift.log", "source_ref": "f-1", "occurred_at": datetime(2026, 11, 12, 9).isoformat() + "+00:00", "net_kg": 412.5, "tare_kg": 22.0}
    response = client.post(
        "/api/v1/weighings/ingest/", json.dumps({"records": [record]}), content_type="application/json",
        HTTP_AUTHORIZATION=f"Device {FORKLIFT_KEY}",
    )
    assert response.status_code == 201, response.content

    event = AuditEvent.objects.get(event_type="weighing.created")
    assert event.actor_type == AuditEvent.ACTOR_DEVICE
    assert event.actor_username == "device-forklift"
    assert event.target_type == "weighing"


@pytest.mark.django_db
def test_audit_without_a_request_is_attributed_to_the_system(office_client):
    _quick_create(office_client, "Prima")  # a request must not leak its user to later work
    # a write audited by a signal, which reads the actor from the current request (the
    # customer signal only broadcasts: services.customers passes the actor explicitly)
    WeighingFactory()

    event = AuditEvent.objects.filter(event_type="weighing.created").order_by("-id").first()
    assert event.actor is None
    assert event.actor_username == ""
    assert event.actor_type == AuditEvent.ACTOR_SYSTEM


@pytest.mark.django_db
def test_the_admin_cannot_add_change_or_delete_audit_events(client, django_user_model):
    client.force_login(django_user_model.objects.create_superuser("root", "root@example.com", "Password123!"))
    event = AuditEvent.objects.create(event_type="queue.updated", payload={"id": 1})

    assert client.get("/admin/oilmill/auditevent/").status_code == 200  # still viewable
    assert client.get("/admin/oilmill/auditevent/add/").status_code == 403
    assert client.post(f"/admin/oilmill/auditevent/{event.pk}/change/", {"event_type": "forged"}).status_code == 403
    assert client.post(f"/admin/oilmill/auditevent/{event.pk}/delete/", {"post": "yes"}).status_code == 403
    event.refresh_from_db()
    assert event.event_type == "queue.updated"


# --- migrations -------------------------------------------------------------------------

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


@pytest.mark.django_db
def test_audit_uses_the_actor_passed_explicitly_not_a_previous_request(office_client, office_user):
    from oilmill.services.audit import record

    _quick_create(office_client, "Prima")  # a finished request leaves nothing behind
    event = record("test.event", {"id": 1}, actor=None)
    assert (event.actor, event.actor_type) == (None, AuditEvent.ACTOR_SYSTEM)
    event = record("test.event", {"id": 1}, actor=office_user)
    assert (event.actor, event.actor_type) == (office_user, AuditEvent.ACTOR_USER)


@pytest.mark.django_db
def test_public_requests_are_audited_as_anonymous(client):
    from django.contrib.auth.models import AnonymousUser

    from oilmill.services.audit import record

    event = record("public.test", {}, actor=AnonymousUser())
    assert (event.actor, event.actor_type) == (None, AuditEvent.ACTOR_ANONYMOUS)


@pytest.mark.django_db(transaction=True)
def test_a_failed_insert_gives_the_allocated_queue_number_back():
    customer = CustomerFactory()
    first = QueueTicket.objects.create(customer=customer, olives_kg=Decimal("100.00"))
    with pytest.raises(IntegrityError):
        # duplicate primary key: the INSERT fails after the number was allocated
        QueueTicket.objects.create(id=first.pk, customer=customer, olives_kg=Decimal("100.00"))
    second = QueueTicket.objects.create(customer=customer, olives_kg=Decimal("100.00"))
    assert second.queue_number == first.queue_number + 1


@pytest.mark.django_db
def test_customer_numbers_ignore_digit_runs_too_long_to_be_sequence_numbers(office_client):
    CustomerFactory(customer_number="C0041")
    CustomerFactory(customer_number="1234567890123456789012")  # accepted, but not a sequence number
    response = _quick_create(office_client, "Lunga")
    assert response.status_code == 201, response.content
    assert response.json()["customer_number"] == "42"


@pytest.mark.django_db
def test_wiping_operational_data_restarts_the_numbering():
    from oilmill_dev.seeding import wipe_operational_data

    for _ in range(3):
        QueueTicketFactory()
    wipe_operational_data()
    assert not Counter.objects.exists() and not Campaign.objects.exists()
    assert QueueTicketFactory().queue_number == 1
