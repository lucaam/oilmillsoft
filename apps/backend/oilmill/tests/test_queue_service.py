"""Step E20: queue service (transitions, batches, undo by event, "accoda tutte", ETA)."""

import json
import threading
import time
from datetime import timedelta
from decimal import Decimal

import pytest
from django.db import connection, transaction
from django.utils import timezone

from oilmill.models import AppConfiguration, AuditEvent, MillingBatch, PartitaCharge, QueueTicket, UserProfile
from oilmill.services import queue as queue_service
from oilmill.services.insights import build_operations_insights
from oilmill.tests.factories import (
    AdminPolicyFactory,
    CustomerFactory,
    CustomerNotificationFactory,
    OilSettlementFactory,
    PartitaChargeFactory,
    QueueTicketFactory,
    UserFactory,
    WeighingFactory,
)

pytestmark = pytest.mark.django_db


@pytest.fixture
def tablet(client):
    client.force_login(UserFactory(role=UserProfile.ROLE_TABLET))
    return client


def _capacity(value):
    config = AppConfiguration.get_current()
    config.milling_capacity = value
    config.save()


def _post(client, url, payload=None):
    return client.post(url, json.dumps(payload or {}), content_type="application/json")


def _status(client, ticket, status, **extra):
    return _post(client, f"/api/v1/queue-tickets/{ticket.id}/set-status/", {"status": status, **extra})


def _undo(client, event_id):
    return _post(client, "/api/v1/queue-tickets/undo/", {"event_id": event_id})


# --- transitions --------------------------------------------------------------------------


def test_the_api_lists_the_allowed_moves_and_status_is_not_writable(tablet):
    ticket = QueueTicketFactory(status=QueueTicket.STATUS_QUEUED)
    item = tablet.get(f"/api/v1/queue-tickets/{ticket.id}/").json()
    assert item["allowed_transitions"] == ["milling"]

    url = f"/api/v1/queue-tickets/{ticket.id}/"
    body = json.dumps({"status": "collected"})
    assert tablet.patch(url, body, content_type="application/json").status_code == 200
    # only the actions of the queue service create, move or remove a partita
    assert [tablet.put(url, body, content_type="application/json").status_code, tablet.delete(url).status_code,
            tablet.post("/api/v1/queue-tickets/", body, content_type="application/json").status_code,
            tablet.post(f"{url}start-milling/").status_code] == [405, 405, 405, 404]
    ticket.refresh_from_db()
    assert ticket.status == QueueTicket.STATUS_QUEUED  # only the transition endpoints move it


def test_a_full_milling_cycle_keeps_the_batch_consistent(tablet):
    AdminPolicyFactory(oil_edit_lock="delivery")  # the reopening below (the domain review A4 locks it by default)
    _capacity(2)
    ticket = QueueTicketFactory(status=QueueTicket.STATUS_QUEUED, olives_kg=Decimal("500.00"))

    assert _status(tablet, ticket, "milling").status_code == 200
    batch = MillingBatch.objects.get(ticket=ticket)
    assert batch.started_at is not None and batch.completed_at is None

    assert _status(tablet, ticket, "completed", oil_liters="80.00").status_code == 200
    batch.refresh_from_db()
    assert batch.completed_at is not None and batch.oil_liters == Decimal("80.00")

    assert _status(tablet, ticket, "milling").status_code == 200  # reopened
    batch.refresh_from_db()
    assert batch.completed_at is None and batch.oil_liters == Decimal("80.00")  # the oil stays

    refused = _status(tablet, ticket, "queued")
    assert refused.status_code == 409 and "olio" in refused.json()["detail"]
    assert MillingBatch.objects.filter(ticket=ticket).exists()  # never deleted with oil recorded

    assert _status(tablet, ticket, "completed", oil_liters="82.50").status_code == 200
    assert _status(tablet, ticket, "collected").status_code == 200
    assert _post(tablet, f"/api/v1/queue-tickets/{ticket.id}/remove/").status_code == 409  # oil recorded


def test_back_in_the_queue_drops_an_empty_batch_and_keeps_the_number(tablet):
    _capacity(1)
    ticket = QueueTicketFactory(status=QueueTicket.STATUS_QUEUED)
    _status(tablet, ticket, "milling")
    number = QueueTicket.objects.get(pk=ticket.pk).queue_number

    assert _status(tablet, ticket, "queued").status_code == 200

    ticket.refresh_from_db()
    assert ticket.queue_number == number
    assert not MillingBatch.objects.filter(ticket=ticket).exists()


# --- undo by event ------------------------------------------------------------------------


def test_undo_applies_once_and_only_while_the_state_matches(tablet):
    _capacity(2)
    ticket = QueueTicketFactory(status=QueueTicket.STATUS_QUEUED)
    response = _status(tablet, ticket, "milling")
    event_id = response.json()["event_id"]

    assert _undo(tablet, event_id).status_code == 200
    ticket.refresh_from_db()
    assert ticket.status == QueueTicket.STATUS_QUEUED
    assert _undo(tablet, event_id).status_code == 409  # already undone

    moved = _status(tablet, ticket, "milling").json()["event_id"]
    _status(tablet, ticket, "completed")  # something happened afterwards
    assert _undo(tablet, moved).status_code == 409
    ticket.refresh_from_db()
    assert ticket.status == QueueTicket.STATUS_COMPLETED


def test_undoing_an_enqueue_frees_the_deliveries_only_while_still_queued(tablet):
    _capacity(2)
    customer = CustomerFactory()
    weighings = [WeighingFactory(customer=customer) for _ in range(2)]
    first = _post(tablet, "/api/v1/queue-tickets/enqueue-weighings/", {"customer_id": customer.id}).json()

    assert _undo(tablet, first["event_id"]).status_code == 200
    assert not QueueTicket.objects.filter(pk=first["id"]).exists()
    assert all(w.queue_ticket_id is None for w in type(weighings[0]).objects.filter(pk__in=[w.pk for w in weighings]))

    second = _post(tablet, "/api/v1/queue-tickets/enqueue-weighings/", {"customer_id": customer.id}).json()
    _status(tablet, QueueTicket.objects.get(pk=second["id"]), "milling")
    assert _undo(tablet, second["event_id"]).status_code == 409
    assert QueueTicket.objects.filter(pk=second["id"]).exists()


def test_advancing_is_not_undoable_through_the_queue_undo(tablet):
    QueueTicketFactory(status=QueueTicket.STATUS_QUEUED)
    event_id = _post(tablet, "/api/v1/queue-tickets/advance-queue/").json()["event_id"]
    refused = _undo(tablet, event_id)
    assert (refused.status_code, refused.json()["code"]) == (409, "not_undoable")


# --- enqueue all the deliveries of a customer (audit M12) -------------------------------------


def test_the_suggestion_enqueues_every_validated_delivery_in_one_partita(tablet):
    config = AppConfiguration.get_current()
    config.milling_due_days = 4
    config.save()
    customer = CustomerFactory()
    validated_at = timezone.now() - timedelta(hours=5)
    deliveries = [
        WeighingFactory(customer=customer, net_kg=Decimal("312.500"), validated_at=validated_at),
        WeighingFactory(customer=customer, net_kg=Decimal("187.250"), validated_at=validated_at + timedelta(hours=1)),
    ]
    WeighingFactory(customer=customer, is_validated=False)  # pending: not milled yet

    response = _post(tablet, "/api/v1/queue-tickets/enqueue-weighings/", {"customer_id": customer.id})

    assert response.status_code == 201, response.content
    ticket = QueueTicket.objects.get(pk=response.json()["id"])
    assert set(ticket.weighings.all()) == set(deliveries)
    assert ticket.olives_kg == Decimal("499.75")
    assert ticket.milling_due_date == validated_at + timedelta(days=4)
    assert AuditEvent.objects.get(pk=response.json()["event_id"]).undoable
    again = _post(tablet, "/api/v1/queue-tickets/enqueue-weighings/", {"customer_id": customer.id})
    # nothing left to enqueue: they are in that partita (a second tablet, or a replay)
    assert again.status_code == 409
    assert again.json()["code"] == "already_enqueued" and again.json()["queue_ticket_id"] == ticket.id


# --- ETA ----------------------------------------------------------------------------------------


def test_the_first_waiting_partita_starts_when_the_running_milling_ends():
    # The formula added a whole extra milling cycle to every waiting ticket.
    _capacity(1)
    config = AppConfiguration.get_current()
    config.expected_milling_minutes = 60
    config.save()
    now = timezone.now()
    running = QueueTicketFactory(status=QueueTicket.STATUS_MILLING)
    MillingBatch.objects.create(ticket=running, started_at=now - timedelta(minutes=50))  # ~10 minutes left
    first, second = (QueueTicketFactory(status=QueueTicket.STATUS_QUEUED) for _ in range(2))

    predictions = {p["ticket_id"]: p["estimated_wait_minutes"] for p in build_operations_insights(now=now)["predictions"]}

    assert predictions[first.id] == pytest.approx(10, abs=1)
    assert predictions[second.id] == pytest.approx(70, abs=1)


def test_the_queue_service_refuses_illegal_moves_directly():
    ticket = QueueTicketFactory(status=QueueTicket.STATUS_QUEUED)
    with pytest.raises(queue_service.QueueError):
        queue_service.transition(ticket.id, QueueTicket.STATUS_COLLECTED, actor=None)


# --- D19 review follow-ups on the ticket API ----------------------------------------------------


def test_a_ticket_patch_never_writes_back_a_stale_state(tablet, monkeypatch):
    from oilmill.views.queue import QueueTicketViewSet

    _capacity(2)
    ticket = QueueTicketFactory(status=QueueTicket.STATUS_QUEUED)
    original = QueueTicketViewSet.get_object

    def load_then_concurrent_start(view):
        instance = original(view)
        queue_service.transition(instance.pk, QueueTicket.STATUS_MILLING, actor=None)  # another request
        return instance

    monkeypatch.setattr(QueueTicketViewSet, "get_object", load_then_concurrent_start)
    due = (timezone.now() + timedelta(days=3)).isoformat()
    response = tablet.patch(f"/api/v1/queue-tickets/{ticket.id}/", json.dumps({"milling_due_date": due}), content_type="application/json")

    assert response.status_code == 200, response.content
    ticket.refresh_from_db()
    assert ticket.status == QueueTicket.STATUS_MILLING and ticket.milling_due_date is not None


def test_only_partite_not_yet_milled_can_be_removed(tablet):
    _capacity(2)
    milling = QueueTicketFactory(status=QueueTicket.STATUS_QUEUED)
    _status(tablet, milling, "milling")
    waiting = QueueTicketFactory(status=QueueTicket.STATUS_QUEUED)

    assert _post(tablet, f"/api/v1/queue-tickets/{milling.id}/remove/").status_code == 409
    assert _post(tablet, f"/api/v1/queue-tickets/{waiting.id}/remove/").status_code == 200
    assert AuditEvent.objects.filter(event_type="queue.removed", target_id=str(waiting.id)).exists()


def test_the_audit_list_tells_which_events_can_still_be_undone(client):
    client.force_login(UserFactory(role=UserProfile.ROLE_OFFICE))
    tablet_user = UserFactory(role=UserProfile.ROLE_TABLET)
    _capacity(2)
    ticket = QueueTicketFactory(status=QueueTicket.STATUS_QUEUED)
    _ticket, event = queue_service.transition(ticket.id, QueueTicket.STATUS_MILLING, actor=tablet_user)
    automatic = AuditEvent.objects.create(event_type="queue.removed", payload={"ticket_id": 999})  # not undoable

    listed = {item["id"]: item["undoable"] for item in client.get("/api/v1/audit-events/?limit=50").json()}
    assert listed[event.id] is True and listed[automatic.id] is False
    queue_service.undo(event.id, actor=tablet_user)
    listed = {item["id"]: item["undoable"] for item in client.get("/api/v1/audit-events/?limit=50").json()}
    assert listed[event.id] is False  # already undone


# --- E20 review follow-ups ----------------------------------------------------------------------


def _milling_batch(tablet, ticket):
    _status(tablet, ticket, "milling")
    return MillingBatch.objects.get(ticket=ticket)


def test_batches_are_never_deleted_and_the_oil_is_recorded_under_audit(tablet):
    _capacity(2)
    ticket = QueueTicketFactory(status=QueueTicket.STATUS_QUEUED, olives_kg=Decimal("400.00"))
    batch = _milling_batch(tablet, ticket)

    assert tablet.delete(f"/api/v1/milling-batches/{batch.id}/").status_code == 405
    assert _post(tablet, "/api/v1/milling-batches/", {"ticket": ticket.id}).status_code == 405
    response = tablet.patch(f"/api/v1/milling-batches/{batch.id}/", json.dumps({"oil_liters": "60.00"}), content_type="application/json")

    assert response.status_code == 200, response.content
    batch.refresh_from_db()
    assert batch.oil_liters == Decimal("60.00") and batch.oil_yield_l_per_kg == Decimal("0.150")
    event = AuditEvent.objects.get(event_type="milling.oil_recorded")
    assert event.before["oil_liters"] != event.after["oil_liters"] == "60.00"


def test_oil_moved_to_a_tank_counts_as_recorded(tablet):
    from oilmill.models import StorageTank, TankMovement

    _capacity(2)
    ticket = QueueTicketFactory(status=QueueTicket.STATUS_QUEUED)
    batch = _milling_batch(tablet, ticket)
    tank = StorageTank.objects.create(code="T7", name="Botte 7", capacity_liters=Decimal("500"))
    TankMovement.objects.create(storage_tank=tank, milling_batch=batch, movement_type=TankMovement.TYPE_LOAD, liters=Decimal("20"))

    assert _status(tablet, ticket, "queued").status_code == 409
    assert MillingBatch.objects.filter(pk=batch.pk).exists()


def test_a_move_without_a_reverse_is_not_offered_as_undoable():
    ticket = QueueTicketFactory(status=QueueTicket.STATUS_REGISTERED)
    _ticket, event = queue_service.transition(ticket.id, QueueTicket.STATUS_QUEUED, actor=None)
    assert event.undoable is False  # queued -> registered is not an allowed move


def test_restoring_a_removed_partita_leaves_invalidated_deliveries_out(tablet):
    customer = CustomerFactory()
    good, later_invalidated = (WeighingFactory(customer=customer, net_kg=Decimal(kg)) for kg in ("100.000", "50.000"))
    ticket = _post(tablet, "/api/v1/queue-tickets/enqueue-weighings/", {"customer_id": customer.id}).json()
    removed = _post(tablet, f"/api/v1/queue-tickets/{ticket['id']}/remove/")
    assert removed.status_code == 200
    type(good).objects.filter(pk=later_invalidated.pk).update(is_validated=False, validated_at=None)
    # the response names the audit event the page's undo uses
    removal = AuditEvent.objects.get(pk=removed.json()["event_id"])
    assert removal.event_type == "queue.removed"

    assert _undo(tablet, removal.id).status_code == 200

    restored = QueueTicket.objects.get(pk=ticket["id"])
    assert list(restored.weighings.all()) == [good]
    assert restored.olives_kg == Decimal("100.00")


@pytest.mark.parametrize(
    "capacity,running_left,expected",
    [
        (1, [], [0, 60, 120]),
        (2, [10], [0, 10, 60, 70]),
        (2, [10, 50], [10, 50, 70, 110]),
    ],
)
def test_eta_simulates_every_milling_line(capacity, running_left, expected):
    _capacity(capacity)
    config = AppConfiguration.get_current()
    config.expected_milling_minutes = 60
    config.save()
    now = timezone.now()
    for minutes_left in running_left:
        running = QueueTicketFactory(status=QueueTicket.STATUS_MILLING)
        MillingBatch.objects.create(ticket=running, started_at=now - timedelta(minutes=60 - minutes_left))
    waiting = [QueueTicketFactory(status=QueueTicket.STATUS_QUEUED) for _ in expected]

    predictions = {p["ticket_id"]: p["estimated_wait_minutes"] for p in build_operations_insights(now=now)["predictions"]}

    assert [predictions[t.id] for t in waiting] == pytest.approx(expected, abs=1)


def test_a_second_advance_for_the_same_click_is_refused(tablet):
    _capacity(1)
    first = QueueTicketFactory(status=QueueTicket.STATUS_QUEUED)
    QueueTicketFactory(status=QueueTicket.STATUS_QUEUED)
    _status(tablet, first, "milling")

    ok = _post(tablet, "/api/v1/queue-tickets/advance-queue/", {"expected_completed_id": first.id, "oil_liters": "40"})
    retry = _post(tablet, "/api/v1/queue-tickets/advance-queue/", {"expected_completed_id": first.id, "oil_liters": "40"})

    assert ok.status_code == 200 and retry.status_code == 409
    assert MillingBatch.objects.filter(oil_liters=Decimal("40.00")).count() == 1  # not written on the next one
    assert AuditEvent.objects.filter(event_type="queue.advanced").count() == 2  # completed + started, each with a target


def test_the_queue_events_name_the_partita_by_its_number_and_campaign(tablet):
    _capacity(1)
    first = QueueTicketFactory(status=QueueTicket.STATUS_QUEUED, queue_number=7)
    second = QueueTicketFactory(status=QueueTicket.STATUS_QUEUED, queue_number=8)
    campaign = first.campaign.label
    _status(tablet, first, "milling")
    assert _post(tablet, "/api/v1/queue-tickets/advance-queue/", {"expected_completed_id": first.id, "oil_liters": "40"}).status_code == 200
    advanced = {event.payload["ticket_id"]: (event.payload.get("queue_number"), event.payload.get("campaign"))
                for event in AuditEvent.objects.filter(event_type="queue.advanced")}
    assert advanced == {first.id: (7, campaign), second.id: (8, campaign)}
    assert AuditEvent.objects.get(event_type="queue.advance").payload.get("completed_queue_number") == 7
    customer = CustomerFactory()
    WeighingFactory(customer=customer)
    ticket = _post(tablet, "/api/v1/queue-tickets/enqueue-weighings/", {"customer_id": customer.id}).json()
    due = (timezone.localdate() + timedelta(days=5)).isoformat()
    assert tablet.patch(f"/api/v1/queue-tickets/{ticket['id']}/", json.dumps({"milling_due_date": due}),
                        content_type="application/json").status_code == 200
    removed = _post(tablet, f"/api/v1/queue-tickets/{ticket['id']}/remove/").json()
    assert _undo(tablet, removed["event_id"]).status_code == 200
    for event_type in ("queue.edited", "queue.undo.removed"):
        payload = AuditEvent.objects.get(event_type=event_type).payload
        assert (payload.get("queue_number"), payload.get("campaign")) == (ticket["queue_number"], campaign), event_type


def test_the_undo_of_an_attach_names_the_partita_by_its_number_and_campaign(tablet):
    config = AppConfiguration.get_current()
    config.partita_join_mode = AppConfiguration.JOIN_SAME_DAY
    config.save()
    customer = CustomerFactory()
    moment = timezone.now()  # one day for both deliveries
    WeighingFactory(customer=customer, occurred_at=moment)
    ticket = _post(tablet, "/api/v1/queue-tickets/enqueue-weighings/", {"customer_id": customer.id}).json()
    WeighingFactory(customer=customer, occurred_at=moment)
    attached = _post(tablet, "/api/v1/queue-tickets/enqueue-weighings/", {"customer_id": customer.id}).json()
    assert _undo(tablet, attached["event_id"]).status_code == 200
    payload = AuditEvent.objects.get(event_type="queue.undo.weighings_attached").payload
    partita = QueueTicket.objects.get(pk=ticket["id"])
    assert (payload.get("queue_number"), payload.get("campaign")) == (partita.queue_number, partita.campaign.label)


def test_the_migration_names_the_partita_in_the_queue_events_written_with_its_id():
    import importlib

    from django.apps import apps as django_apps

    migration = importlib.import_module("oilmill.migrations.0156_audit_queue_partita_number")
    ticket = QueueTicketFactory(queue_number=12)
    label = ticket.campaign.label
    undone = AuditEvent.objects.create(event_type="queue.undo.removed", payload={"ticket_id": ticket.id, "weighing_ids": [3]})
    advance = AuditEvent.objects.create(event_type="queue.advance", payload={"completed_id": ticket.id, "started_ids": []})
    gone = AuditEvent.objects.create(event_type="queue.edited", payload={"ticket_id": 999999, "fields": ["olives_kg"]})
    migration.forward(django_apps, None)
    assert AuditEvent.objects.get(pk=undone.pk).payload == {"ticket_id": ticket.id, "weighing_ids": [3], "queue_number": 12,
                                                             "campaign": label}
    assert AuditEvent.objects.get(pk=advance.pk).payload["completed_queue_number"] == 12
    assert AuditEvent.objects.get(pk=gone.pk).payload == {"ticket_id": 999999, "fields": ["olives_kg"]}  # no partita left
    migration.backward(django_apps, None)
    assert AuditEvent.objects.get(pk=undone.pk).payload == {"ticket_id": ticket.id, "weighing_ids": [3]}
    assert "completed_queue_number" not in AuditEvent.objects.get(pk=advance.pk).payload


@pytest.mark.parametrize("lines_count", [1, 2])
def test_the_migration_gives_the_mill_s_only_line_to_the_millings_without_one(lines, lines_count):
    import importlib

    from django.apps import apps as django_apps

    migration = importlib.import_module("oilmill.migrations.0159_milling_batch_only_line")
    ProcessingLine.objects.all().delete() if not MillingBatch.objects.exists() else None
    made = lines(lines_count)
    ProcessingLine.objects.exclude(pk__in=[line.pk for line in made]).delete()
    ticket = QueueTicketFactory(status=QueueTicket.STATUS_MILLING)
    batch = MillingBatch.objects.create(ticket=ticket, started_at=timezone.now())  # recorded without a line

    migration.forwards(django_apps, None)

    batch.refresh_from_db()
    # one line ever: it is the milling's; two: ambiguous, nothing changes
    assert batch.line_id == (made[0].id if lines_count == 1 else None)


def test_the_migration_names_a_removed_partita_from_another_of_its_events():
    import importlib

    from django.apps import apps as django_apps

    migration = importlib.import_module("oilmill.migrations.0158_audit_queue_removed_partita_number")
    # partita 900001 is gone: its removal says its number and campaign, its start only the number
    AuditEvent.objects.create(event_type="queue.removed", payload={"ticket_id": 900001, "queue_number": 7, "campaign": "2026/27"})
    edited = AuditEvent.objects.create(event_type="queue.edited", payload={"ticket_id": 900001, "fields": ["olives_kg"]})
    AuditEvent.objects.create(event_type="queue.status_changed", payload={"ticket_id": 900002, "queue_number": 8})
    advanced = AuditEvent.objects.create(event_type="queue.advanced", payload={"ticket_id": 900002})
    advance = AuditEvent.objects.create(event_type="queue.advance", payload={"completed_id": 900002, "started_ids": [900001],
                                                                             "started_queue_numbers": [7]})
    unknown = AuditEvent.objects.create(event_type="queue.edited", payload={"ticket_id": 900003, "fields": ["olives_kg"]})

    migration.forward(django_apps, None)

    assert AuditEvent.objects.get(pk=edited.pk).payload == {"ticket_id": 900001, "fields": ["olives_kg"], "queue_number": 7,
                                                             "campaign": "2026/27"}
    assert AuditEvent.objects.get(pk=advanced.pk).payload == {"ticket_id": 900002, "queue_number": 8}
    assert AuditEvent.objects.get(pk=advance.pk).payload["completed_queue_number"] == 8
    assert AuditEvent.objects.get(pk=unknown.pk).payload == {"ticket_id": 900003, "fields": ["olives_kg"]}  # «partita rimossa»
    # backwards nothing goes: the keys are those the code writes since 0156
    assert migration.Migration.operations[0].reversible


def test_customer_and_kilos_of_a_manual_partita_are_fixed_before_milling_only(tablet):
    _capacity(2)
    created = _post(tablet, "/api/v1/queue-tickets/enqueue-customer/", {"customer_id": CustomerFactory().id, "olives_kg": "100"})
    assert created.status_code == 201
    ticket = QueueTicket.objects.get(pk=created.json()["id"])
    assert ticket.status == QueueTicket.STATUS_QUEUED and AuditEvent.objects.filter(event_type="queue.enqueued", target_id=str(ticket.id)).exists()

    patch = lambda payload: tablet.patch(f"/api/v1/queue-tickets/{ticket.id}/", json.dumps(payload), content_type="application/json")  # noqa: E731
    assert patch({"olives_kg": "120.00"}).status_code == 200
    assert AuditEvent.objects.get(event_type="queue.edited").after == {"olives_kg": "120.00"}

    _status(tablet, ticket, "milling")
    assert patch({"olives_kg": "999.00"}).status_code == 409
    ticket.refresh_from_db()
    assert ticket.olives_kg == Decimal("120.00")


# --- suggestions ----------------------------------------------------------------------------


def _suggestion(client, customer):
    rows = client.get("/api/v1/queue-tickets/suggestions/").json()
    return next(row for row in rows if row["customer_id"] == customer.id)


def test_suggestions_give_decimal_kilos_and_a_deadline_only_when_one_is_configured(tablet):
    customer = CustomerFactory()
    WeighingFactory(customer=customer, net_kg=Decimal("312.500"))
    WeighingFactory(customer=customer, net_kg=Decimal("187.250"))
    config = AppConfiguration.get_current()
    config.milling_due_days = 0
    config.save()

    row = _suggestion(tablet, customer)
    assert row["total_kg"] == "499.750"  # a decimal string, like every other kilo of the API
    assert row["weighings_count"] == 2
    assert row["due_date"] is None
    assert row["is_overdue"] is False  # no deadline: never overdue (it used to be always)

    config.milling_due_days = 4
    config.save()
    row = _suggestion(tablet, customer)
    assert row["due_date"] is not None
    assert row["is_overdue"] is False

    WeighingFactory(customer=customer, occurred_at=timezone.now() - timedelta(days=5))
    row = _suggestion(tablet, customer)
    assert row["is_overdue"] is True
    assert row["total_kg"] == "749.750"


def test_a_suggestion_becomes_a_partita_with_the_same_deadline(tablet):
    customer = CustomerFactory()
    first = WeighingFactory(customer=customer, occurred_at=timezone.now() - timedelta(days=1))
    WeighingFactory(customer=customer)
    config = AppConfiguration.get_current()
    config.milling_due_days = 3
    config.save()

    suggested_due = _suggestion(tablet, customer)["due_date"]
    ticket, _event = queue_service.enqueue_weighings(customer, queue_service.free_weighings(customer), actor=None)
    assert ticket.milling_due_date == first.validated_at + timedelta(days=3)
    assert suggested_due.startswith(ticket.milling_due_date.isoformat()[:16])


def test_liters_decide_the_yield_and_zero_clears_it(tablet):
    """Undoing the first liters entry sends the previous 0.00: no oil, no yield (it used to
    come back as the liters recomputed from the rounded yield, e.g. 52.50 for 52.40)."""
    ticket = QueueTicketFactory(status=QueueTicket.STATUS_MILLING, olives_kg=Decimal("500.00"))
    batch = MillingBatch.objects.create(ticket=ticket, started_at=timezone.now())

    queue_service.record_oil(batch.id, actor=None, oil_liters=Decimal("52.40"))
    batch.refresh_from_db()
    assert batch.oil_liters == Decimal("52.40")
    assert batch.oil_yield_l_per_kg == Decimal("0.105")

    queue_service.record_oil(batch.id, actor=None, oil_liters=Decimal("0"))
    batch.refresh_from_db()
    assert batch.oil_liters == Decimal("0.00")
    assert batch.oil_yield_l_per_kg is None

    # a yield alone still gives the liters
    queue_service.record_oil(batch.id, actor=None, oil_yield=Decimal("0.150"))
    batch.refresh_from_db()
    assert batch.oil_liters == Decimal("75.00")


# --- wave A review: deliveries, provenance and charges around remove/undo, advance vs oil ------


def test_a_delivery_takes_back_to_ready_out_of_the_offered_moves(client):
    client.force_login(UserFactory(role=UserProfile.ROLE_OFFICE))
    delivered = OilSettlementFactory().ticket
    plain = QueueTicketFactory(status=QueueTicket.STATUS_COLLECTED)

    assert client.get(f"/api/v1/queue-tickets/{delivered.id}/").json()["allowed_transitions"] == []
    assert client.get(f"/api/v1/queue-tickets/{plain.id}/").json()["allowed_transitions"] == ["completed"]
    # the button the page would draw matches what the service accepts
    with pytest.raises(queue_service.QueueError):
        queue_service.transition(delivered.id, QueueTicket.STATUS_COMPLETED, actor=None)


def test_undoing_a_removal_never_mixes_provenances(tablet):
    customer = CustomerFactory()
    first, second = (WeighingFactory(customer=customer) for _ in range(2))
    ticket = _post(tablet, "/api/v1/queue-tickets/enqueue-weighings/", {"customer_id": customer.id}).json()
    removal = _post(tablet, f"/api/v1/queue-tickets/{ticket['id']}/remove/").json()["event_id"]
    # the provenance of one delivery is corrected while the partita is out of the queue
    type(second).objects.filter(pk=second.pk).update(is_organic=True)

    response = _undo(tablet, removal)

    assert response.status_code == 409
    assert not QueueTicket.objects.filter(pk=ticket["id"]).exists()
    assert set(type(first).objects.filter(pk__in=[first.pk, second.pk]).values_list("queue_ticket", flat=True)) == {None}
    assert AuditEvent.objects.get(pk=removal).undone_at is None  # can be retried once corrected


def test_a_partita_with_charges_or_notices_never_leaves_the_queue(tablet):
    _capacity(2)
    customer = CustomerFactory()
    WeighingFactory(customer=customer)
    ticket = QueueTicket.objects.get(pk=_post(tablet, "/api/v1/queue-tickets/enqueue-weighings/", {"customer_id": customer.id}).json()["id"])
    # a line added during the milling (F3), which then goes back to the queue without oil
    assert _status(tablet, ticket, "milling").status_code == 200
    line = PartitaChargeFactory(ticket=ticket)
    assert _status(tablet, ticket, "queued").status_code == 200

    refused = _post(tablet, f"/api/v1/queue-tickets/{ticket.id}/remove/")
    assert refused.status_code == 409
    assert QueueTicket.objects.filter(pk=ticket.pk).exists() and PartitaCharge.objects.filter(pk=line.pk).exists()
    assert not AuditEvent.objects.filter(event_type="queue.removed").exists()

    # closed charges (even without lines) and the notices sent keep it in the queue too
    PartitaCharge.objects.filter(pk=line.pk).delete()
    QueueTicket.objects.filter(pk=ticket.pk).update(charges_closed_at=timezone.now())
    assert _post(tablet, f"/api/v1/queue-tickets/{ticket.id}/remove/").status_code == 409
    QueueTicket.objects.filter(pk=ticket.pk).update(charges_closed_at=None)
    notice = CustomerNotificationFactory(ticket=ticket)
    assert _post(tablet, f"/api/v1/queue-tickets/{ticket.id}/remove/").status_code == 409

    notice.delete()  # nothing left that the removal would lose: it goes
    assert _post(tablet, f"/api/v1/queue-tickets/{ticket.id}/remove/").status_code == 200
    assert not QueueTicket.objects.filter(pk=ticket.pk).exists()


def test_absurd_kilos_for_a_manual_partita_are_a_400_not_a_500(tablet):
    customer = CustomerFactory()
    response = _post(tablet, "/api/v1/queue-tickets/enqueue-customer/", {"customer_id": customer.id, "olives_kg": "1e30"})
    assert response.status_code == 400
    assert (response.json()["code"], response.json()["field"]) == ("invalid_kg", "olives_kg")
    assert not QueueTicket.objects.filter(customer=customer).exists()


@pytest.mark.django_db(transaction=True)
def test_advance_never_writes_back_the_oil_recorded_while_it_waited():
    _capacity(1)
    ticket = QueueTicketFactory(status=QueueTicket.STATUS_MILLING, olives_kg=Decimal("275.00"))
    batch = MillingBatch.objects.create(ticket=ticket, started_at=timezone.now())
    with connection.cursor() as cursor:
        cursor.execute("SELECT pg_backend_pid()")
        advancing_pid = cursor.fetchone()[0]  # this thread's connection runs advance()
    recorded = threading.Event()
    saw_advance_waiting = threading.Event()

    def record_oil_until_advance_waits():
        try:
            with transaction.atomic():  # the recording commits only once advance waits for the ticket
                queue_service.record_oil(batch.id, actor=None, oil_liters=Decimal("41.25"))
                recorded.set()
                deadline = time.monotonic() + 20
                with connection.cursor() as cursor:
                    while time.monotonic() < deadline:
                        cursor.execute("SELECT wait_event_type = 'Lock' FROM pg_stat_activity WHERE pid = %s", [advancing_pid])
                        row = cursor.fetchone()
                        if row and row[0]:
                            saw_advance_waiting.set()
                            break
                        time.sleep(0.02)
        finally:
            connection.close()  # every thread has its own connection

    recorder = threading.Thread(target=record_oil_until_advance_waits)
    recorder.start()
    assert recorded.wait(timeout=20)
    result, _event = queue_service.advance(actor=None)
    recorder.join(timeout=20)

    # the interleaving really happened: advance read the batch while the recording was open
    assert saw_advance_waiting.is_set() and not recorder.is_alive()
    assert result["completed_id"] == ticket.id
    batch.refresh_from_db()
    assert batch.completed_at is not None
    assert (batch.oil_liters, batch.oil_kg, batch.oil_measured_unit) == (Decimal("41.25"), Decimal("37.79"), "l")


# --- the estimates use the measured millings once there are enough ----------------------------------


def _done(minutes, *, ago_hours=1):
    end = timezone.now() - timedelta(hours=ago_hours)
    ticket = QueueTicketFactory(status=QueueTicket.STATUS_COMPLETED)
    MillingBatch.objects.create(ticket=ticket, started_at=end - timedelta(minutes=minutes), completed_at=end)


def test_the_estimates_take_the_average_of_the_recent_millings_over_the_configured_minutes():
    _capacity(1)
    config = AppConfiguration.get_current()
    config.expected_milling_minutes = 60
    config.save()
    for hours, minutes in ((1, 30), (3, 30), (5, 36)):
        _done(minutes, ago_hours=hours)
    waiting = QueueTicketFactory(status=QueueTicket.STATUS_QUEUED)
    now = timezone.now()

    insights = build_operations_insights(now=now)

    assert (insights["kpis"]["avg_milling_minutes"], insights["kpis"]["estimates_source"]["milling"]) == (32.0, "measured")
    [prediction] = [p for p in insights["predictions"] if p["ticket_id"] == waiting.id]
    assert prediction["estimated_end_at"] == (now + timedelta(minutes=32)).isoformat()


def test_without_measures_the_actual_averages_are_null_and_counted():
    kpis = build_operations_insights()["kpis"]
    assert (kpis["avg_weighing_to_queue_minutes_actual"], kpis["avg_queue_to_milling_minutes_actual"],
            kpis["avg_milling_minutes_actual"]) == (None, None, None)
    assert kpis.get("measured_counts") == {"weighing_to_queue": 0, "queue_to_milling": 0, "milling": 0, "window": 20}
    _done(30)
    kpis = build_operations_insights()["kpis"]
    assert (kpis["avg_milling_minutes_actual"], kpis["measured_counts"]["milling"]) == (30.0, 1)


def test_the_measured_average_and_the_estimate_read_the_same_latest_millings():
    for index in range(22):  # the two oldest last 100 minutes, the 20 latest 30
        _done(100 if index >= 20 else 30, ago_hours=index + 1)
    kpis = build_operations_insights()["kpis"]
    assert (kpis["avg_milling_minutes_actual"], kpis["avg_milling_minutes"], kpis["measured_counts"]["milling"]) == (
        30.0, 30.0, 20)


def test_a_configured_duration_is_at_least_a_minute_and_a_stored_zero_is_the_default(client):
    import json

    config = AppConfiguration.get_current()
    config.expected_milling_minutes = 0  # stored before the minimum: no duration, so the default 50, never 0 minutes
    config.save()
    assert build_operations_insights()["kpis"]["avg_milling_minutes"] == 50.0
    client.force_login(UserFactory(role=UserProfile.ROLE_ADMIN))
    refused = client.patch("/api/v1/app-settings/", json.dumps({"expected_milling_minutes": "0"}), content_type="application/json")
    assert (refused.status_code, list(refused.json())) == (400, ["expected_milling_minutes"])


def test_the_migration_gives_the_durations_stored_as_zero_their_defaults():
    import importlib

    from django.apps import apps as django_apps

    migration = importlib.import_module("oilmill.migrations.0152_expected_durations_zero_default")
    AppConfiguration.get_current()
    AppConfiguration.objects.update(expected_weighing_to_queue_minutes=0, expected_queue_to_milling_minutes=Decimal("40.0"),
                                    expected_milling_minutes=0)
    migration.forward(django_apps, None)
    assert AppConfiguration.objects.values_list("expected_weighing_to_queue_minutes", "expected_queue_to_milling_minutes",
                                                "expected_milling_minutes").get() == (Decimal("15.0"), Decimal("40.0"),
                                                                                      Decimal("50.0"))


def test_with_few_measured_millings_the_estimates_keep_the_configured_minutes():
    config = AppConfiguration.get_current()
    config.expected_milling_minutes = 60
    config.save()
    _done(30)
    _done(30, ago_hours=2)

    kpis = build_operations_insights()["kpis"]

    assert (kpis["avg_milling_minutes"], kpis["avg_milling_minutes_actual"], kpis["estimates_source"]["milling"]) == (60.0, 30.0, "configured")


def test_a_partita_milling_has_its_end_estimated_from_its_real_start():
    _capacity(1)
    for hours, minutes in ((1, 30), (3, 30), (5, 36)):  # measured: 32 minutes on average
        _done(minutes, ago_hours=hours)
    now = timezone.now()
    running = QueueTicketFactory(status=QueueTicket.STATUS_MILLING)
    started = now - timedelta(minutes=10)
    MillingBatch.objects.create(ticket=running, started_at=started)
    waiting = QueueTicketFactory(status=QueueTicket.STATUS_QUEUED)

    insights = build_operations_insights(now=now)

    by_ticket = {p["ticket_id"]: p for p in insights["predictions"]}
    milling = by_ticket[running.id]
    assert (milling["status"], milling["estimated_wait_minutes"]) == ("milling", 0)
    assert (milling["estimated_start_at"], milling["estimated_end_at"]) == (started.isoformat(), (started + timedelta(minutes=32)).isoformat())
    queued = by_ticket[waiting.id]
    assert (queued["status"], queued["estimated_wait_minutes"]) == ("queued", 22.0)
    assert insights["queue_snapshot"]["predicted_next_start_in_minutes"] == 22.0


# --- the line that mills the partita ----------------------------------------------------------------

from oilmill.models import ProcessingLine  # noqa: E402
from oilmill.services import quality_cold  # noqa: E402
from oilmill.tests.factories import ProcessingLineFactory  # noqa: E402


@pytest.fixture
def lines():
    """The lines of the test only (the seeded one off), ``lines(n)`` active ones."""
    ProcessingLine.objects.update(is_active=False)
    return lambda count: [ProcessingLineFactory() for _ in range(count)]


def test_the_only_active_line_is_stored_on_the_milling(tablet, lines):
    from oilmill.tests.factories import ProcessingLineFactory

    [line] = lines(1)
    ticket = QueueTicketFactory(status=QueueTicket.STATUS_QUEUED)

    assert _status(tablet, ticket, "milling").status_code == 200

    batch = MillingBatch.objects.get(ticket=ticket)
    assert batch.line_id == line.id
    # a second line activated later leaves the milling on its own line
    ProcessingLineFactory()
    batch.refresh_from_db()
    assert ProcessingLine.for_batch(batch) == line


def test_a_partita_of_a_booking_mills_on_the_line_of_its_slot(tablet, lines):
    from oilmill.models import Booking, BookingCalendar, BookingSlot

    first, second = lines(2)
    starts = timezone.now() - timedelta(hours=1)
    slot = BookingSlot.objects.create(calendar=BookingCalendar.objects.create(line=second), line=second, starts_at=starts,
                                      ends_at=starts + timedelta(minutes=30))
    booking = Booking.objects.create(code="PR-T001", token_hash="0" * 64, status=Booking.STATUS_CONVERTED,
                                     source=Booking.SOURCE_OFFICE, confirmation_mode="manual", slot=slot, estimated_kg=Decimal("100"))
    ticket = QueueTicketFactory(status=QueueTicket.STATUS_QUEUED, booking=booking)

    assert _status(tablet, ticket, "milling").status_code == 200

    assert MillingBatch.objects.get(ticket=ticket).line_id == second.id != first.id


def test_with_two_lines_the_start_names_the_line_and_the_milling_keeps_it(tablet, lines):
    first, second = lines(2)
    ticket = QueueTicketFactory(status=QueueTicket.STATUS_QUEUED)

    started = _post(tablet, f"/api/v1/queue-tickets/{ticket.id}/set-status/", {"status": "milling", "line_id": second.id})
    completed = _post(tablet, f"/api/v1/queue-tickets/{ticket.id}/set-status/", {"status": "completed", "oil_kg": "40.00"})

    assert (started.status_code, completed.status_code) == (200, 200)
    batch = MillingBatch.objects.get(ticket=ticket)
    assert batch.line_id == second.id != first.id
    assert "line_missing" not in quality_cold.evaluate(batch)["reasons"]
    assert tablet.get(f"/api/v1/queue-tickets/{ticket.id}/").json()["batch"]["line"] == {
        "id": second.id, "code": second.code, "name": second.name}


def test_without_a_line_named_two_active_lines_leave_the_milling_without_one(tablet, lines):
    lines(2)
    ticket = QueueTicketFactory(status=QueueTicket.STATUS_QUEUED)

    _status(tablet, ticket, "milling")

    assert MillingBatch.objects.get(ticket=ticket).line_id is None


@pytest.mark.parametrize("line_id", ["x", 999999, "inactive"])
def test_a_line_that_is_not_an_active_one_is_a_400_and_the_partita_stays_queued(tablet, lines, line_id):
    inactive = ProcessingLineFactory(is_active=False)
    ticket = QueueTicketFactory(status=QueueTicket.STATUS_QUEUED)

    response = _post(tablet, f"/api/v1/queue-tickets/{ticket.id}/set-status/",
                     {"status": "milling", "line_id": inactive.id if line_id == "inactive" else line_id})

    assert response.status_code == 400 and response.json()["code"] == "invalid_processing_line"
    ticket.refresh_from_db()
    assert ticket.status == QueueTicket.STATUS_QUEUED and not MillingBatch.objects.filter(ticket=ticket).exists()


def test_the_advance_names_the_line_of_the_tablet_on_the_milling_it_starts_and_on_the_one_it_completes(tablet, lines):
    first, second = lines(2)
    _capacity(1)
    running = QueueTicketFactory(status=QueueTicket.STATUS_QUEUED)
    _status(tablet, running, "milling")  # two lines, none named: the milling has none yet
    queued = QueueTicketFactory(status=QueueTicket.STATUS_QUEUED)

    advanced = _post(tablet, "/api/v1/queue-tickets/advance-queue/",
                     {"expected_completed_id": running.id, "oil_kg": "40.00", "line_id": second.id})

    assert advanced.status_code == 200, advanced.content
    assert (MillingBatch.objects.get(ticket=running).line_id, MillingBatch.objects.get(ticket=queued).line_id) == (
        second.id, second.id)


def test_the_partita_the_advance_starts_mills_on_the_line_the_completed_one_frees(tablet, lines):
    first, second = lines(2)
    _capacity(1)
    running = QueueTicketFactory(status=QueueTicket.STATUS_QUEUED)
    assert _post(tablet, f"/api/v1/queue-tickets/{running.id}/set-status/", {"status": "milling", "line_id": first.id}).status_code == 200
    queued = QueueTicketFactory(status=QueueTicket.STATUS_QUEUED)

    advanced = _post(tablet, "/api/v1/queue-tickets/advance-queue/",
                     {"expected_completed_id": running.id, "oil_kg": "40.00", "line_id": second.id})

    assert advanced.status_code == 200, advanced.content
    # the completed milling keeps the line named at its start, the next one takes it
    assert (MillingBatch.objects.get(ticket=running).line_id, MillingBatch.objects.get(ticket=queued).line_id) == (
        first.id, first.id)


def test_the_advance_keeps_a_partita_booked_on_its_line_and_gives_the_freed_one_to_the_first_not_booked(tablet, lines):
    from oilmill.models import Booking, BookingCalendar, BookingSlot

    freed, booked_line, tablet_line = lines(3)
    _capacity(3)
    running = QueueTicketFactory(status=QueueTicket.STATUS_QUEUED)
    assert _post(tablet, f"/api/v1/queue-tickets/{running.id}/set-status/", {"status": "milling", "line_id": freed.id}).status_code == 200
    starts = timezone.now() - timedelta(hours=1)
    slot = BookingSlot.objects.create(calendar=BookingCalendar.objects.create(line=booked_line), line=booked_line,
                                      starts_at=starts, ends_at=starts + timedelta(minutes=30))
    booking = Booking.objects.create(code="PR-T002", token_hash="1" * 64, status=Booking.STATUS_CONVERTED,
                                     source=Booking.SOURCE_OFFICE, confirmation_mode="manual", slot=slot, estimated_kg=Decimal("100"))
    booked = QueueTicketFactory(status=QueueTicket.STATUS_QUEUED, booking=booking)  # the first of the queue
    first, second = QueueTicketFactory(status=QueueTicket.STATUS_QUEUED), QueueTicketFactory(status=QueueTicket.STATUS_QUEUED)

    advanced = _post(tablet, "/api/v1/queue-tickets/advance-queue/",
                     {"expected_completed_id": running.id, "oil_kg": "40.00", "line_id": tablet_line.id})

    assert advanced.status_code == 200, advanced.content
    assert advanced.json()["started_ids"] == [booked.id, first.id, second.id]
    assert {ticket.id: MillingBatch.objects.get(ticket=ticket).line_id for ticket in (booked, first, second)} == {
        booked.id: booked_line.id, first.id: freed.id, second.id: tablet_line.id}


def test_a_partita_booked_on_a_line_switched_off_since_takes_the_freed_one(tablet, lines):
    from oilmill.models import Booking, BookingCalendar, BookingSlot

    freed, booked_line, tablet_line = lines(3)
    _capacity(3)
    running = QueueTicketFactory(status=QueueTicket.STATUS_QUEUED)
    assert _post(tablet, f"/api/v1/queue-tickets/{running.id}/set-status/", {"status": "milling", "line_id": freed.id}).status_code == 200
    starts = timezone.now() - timedelta(hours=1)
    slot = BookingSlot.objects.create(calendar=BookingCalendar.objects.create(line=booked_line), line=booked_line,
                                      starts_at=starts, ends_at=starts + timedelta(minutes=30))
    booking = Booking.objects.create(code="PR-T003", token_hash="2" * 64, status=Booking.STATUS_CONVERTED,
                                     source=Booking.SOURCE_OFFICE, confirmation_mode="manual", slot=slot, estimated_kg=Decimal("100"))
    booked = QueueTicketFactory(status=QueueTicket.STATUS_QUEUED, booking=booking)
    other = QueueTicketFactory(status=QueueTicket.STATUS_QUEUED)
    ProcessingLine.objects.filter(pk=booked_line.pk).update(is_active=False)  # switched off after the booking

    advanced = _post(tablet, "/api/v1/queue-tickets/advance-queue/",
                     {"expected_completed_id": running.id, "oil_kg": "40.00", "line_id": tablet_line.id})

    assert advanced.status_code == 200, advanced.content
    assert {ticket.id: MillingBatch.objects.get(ticket=ticket).line_id for ticket in (booked, other)} == {
        booked.id: freed.id, other.id: tablet_line.id}


@pytest.mark.parametrize("line_id", ["x", 999999, "inactive"])
def test_an_advance_with_a_line_that_is_not_an_active_one_is_a_400_and_changes_nothing(tablet, lines, line_id):
    inactive = ProcessingLineFactory(is_active=False)
    _capacity(1)
    running = QueueTicketFactory(status=QueueTicket.STATUS_QUEUED)
    _status(tablet, running, "milling")
    queued = QueueTicketFactory(status=QueueTicket.STATUS_QUEUED)

    response = _post(tablet, "/api/v1/queue-tickets/advance-queue/",
                     {"expected_completed_id": running.id, "oil_kg": "40.00",
                      "line_id": inactive.id if line_id == "inactive" else line_id})

    assert (response.status_code, response.json()["code"]) == (400, "invalid_processing_line")
    assert dict(QueueTicket.objects.filter(pk__in=[running.pk, queued.pk]).values_list("id", "status")) == {
        running.id: QueueTicket.STATUS_MILLING, queued.id: QueueTicket.STATUS_QUEUED}


# --- the board keeps a ready partita until it is picked up -----------------------------------------


def test_a_ready_partita_stays_on_the_board_whatever_its_age_a_collected_one_goes_to_the_archive(tablet):
    old = timezone.now() - timedelta(days=5)
    ready = QueueTicketFactory(status=QueueTicket.STATUS_COMPLETED)
    picked = QueueTicketFactory(status=QueueTicket.STATUS_COLLECTED)
    QueueTicket.objects.filter(pk__in=[ready.pk, picked.pk]).update(updated_at=old)

    active = {row["id"] for row in tablet.get("/api/v1/queue-tickets/?scope=active").json()}
    archived = {row["id"] for row in tablet.get("/api/v1/queue-tickets/?scope=archived").json()}

    assert (ready.id in active, picked.id in active) == (True, False)
    assert (ready.id in archived, picked.id in archived) == (False, True)


# --- advance, history, capacity, re-queue and undo -------------------------------------------------

ADVANCE_URL = "/api/v1/queue-tickets/advance-queue/"


def _milling(queue_number, started_minutes_ago):
    ticket = QueueTicketFactory(queue_number=queue_number, status=QueueTicket.STATUS_MILLING, olives_kg=Decimal("275.00"))
    MillingBatch.objects.create(ticket=ticket, started_at=timezone.now() - timedelta(minutes=started_minutes_ago))
    return ticket


def test_advance_records_oil_on_completion_and_starts_the_next_ticket(tablet):
    _capacity(1)
    running = _milling(queue_number=5, started_minutes_ago=60)
    waiting = QueueTicketFactory(queue_number=2, status=QueueTicket.STATUS_QUEUED)

    response = tablet.post(ADVANCE_URL, {"oil_liters": "41.25"}, content_type="application/json")

    assert response.status_code == 200
    data = response.json()
    assert data["completed_id"] == running.id
    assert data["completed_queue_number"] == 5
    assert data["started_queue_numbers"] == [2]
    assert data["started_customers"] == [waiting.customer.full_name]

    running.refresh_from_db()
    assert running.status == QueueTicket.STATUS_COMPLETED
    assert running.batch.completed_at is not None
    assert running.batch.oil_liters == Decimal("41.25")
    assert running.batch.oil_yield_l_per_kg == Decimal("0.150")

    waiting.refresh_from_db()
    assert waiting.status == QueueTicket.STATUS_MILLING
    assert waiting.batch.started_at is not None


def test_advance_completes_the_longest_running_batch_not_the_lowest_number(tablet):
    _capacity(2)
    recent = _milling(queue_number=1, started_minutes_ago=10)
    oldest = _milling(queue_number=2, started_minutes_ago=50)

    data = tablet.post(ADVANCE_URL, {}, content_type="application/json").json()

    assert data["completed_id"] == oldest.id
    recent.refresh_from_db()
    assert recent.status == QueueTicket.STATUS_MILLING


def test_advance_rejects_invalid_oil_without_touching_the_queue(tablet):
    _capacity(1)
    running = _milling(queue_number=1, started_minutes_ago=30)

    response = tablet.post(ADVANCE_URL, {"oil_liters": "abc"}, content_type="application/json")

    assert response.status_code == 400
    running.refresh_from_db()
    assert running.status == QueueTicket.STATUS_MILLING
    assert running.batch.completed_at is None


def test_advance_with_nothing_to_do_answers_detail(tablet):
    data = tablet.post(ADVANCE_URL, {}, content_type="application/json").json()
    assert data["completed_id"] is None
    assert data["started_ids"] == []
    assert data["detail"]


def test_reading_queue_history_never_deletes_audit_events(tablet):
    config = AppConfiguration.get_current()
    config.audit_history_days = 0
    config.save()
    old = AuditEvent.objects.create(event_type="queue.updated", payload={})
    AuditEvent.objects.filter(pk=old.pk).update(created_at=timezone.now() - timedelta(days=400))

    assert tablet.get("/api/v1/queue-tickets/history/").status_code == 200
    assert AuditEvent.objects.filter(pk=old.pk).exists()


def test_history_rejects_a_non_numeric_limit(tablet):
    assert tablet.get("/api/v1/queue-tickets/history/?limit=abc").status_code == 400


def test_requeueing_a_milling_ticket_keeps_its_number_and_goes_to_the_end(tablet):
    QueueTicketFactory(queue_number=1, status=QueueTicket.STATUS_COMPLETED)
    milling = _milling(queue_number=2, started_minutes_ago=5)
    waiting = QueueTicketFactory(queue_number=3, status=QueueTicket.STATUS_QUEUED)
    assert milling.position < waiting.position

    response = tablet.post(
        f"/api/v1/queue-tickets/{milling.id}/set-status/", {"status": "queued"}, content_type="application/json"
    )

    assert response.status_code == 200, response.content
    milling.refresh_from_db()
    assert milling.status == QueueTicket.STATUS_QUEUED
    assert milling.queue_number == 2  # numbers are never reused nor reassigned
    assert milling.position > waiting.position  # back to the end of the queue
    assert list(QueueTicket.objects.filter(status=QueueTicket.STATUS_QUEUED)) == [waiting, milling]


@pytest.mark.parametrize(
    "role,expected",
    [
        (UserProfile.ROLE_TABLET, 200),
        (UserProfile.ROLE_ADMIN, 200),
        (UserProfile.ROLE_OFFICE, 200),
        (UserProfile.ROLE_VIEWER, 403),
        (UserProfile.ROLE_FORKLIFT, 403),
    ],
)
def test_operations_insights_roles(client, role, expected):
    client.force_login(UserFactory(role=role))
    assert client.get("/api/v1/operations/insights/").status_code == expected


def test_advance_still_commits_when_the_audit_write_fails(tablet, monkeypatch):
    # Review finding: without a savepoint a failed audit INSERT aborted the whole atomic block
    # while the API answered 200.
    from django.db import connection

    from oilmill.models import AuditEvent

    def broken_create(**kwargs):
        with connection.cursor() as cursor:
            cursor.execute("SELECT 1/0")  # real database error

    monkeypatch.setattr(AuditEvent.objects, "create", broken_create)
    _capacity(1)
    running = _milling(queue_number=1, started_minutes_ago=30)

    response = tablet.post(ADVANCE_URL, {"oil_liters": "40"}, content_type="application/json")

    assert response.status_code == 200
    running.refresh_from_db()
    assert running.status == QueueTicket.STATUS_COMPLETED


def test_set_status_respects_the_capacity(tablet):
    _capacity(1)
    _milling(queue_number=1, started_minutes_ago=10)
    waiting = QueueTicketFactory(queue_number=2, status=QueueTicket.STATUS_QUEUED)

    response = tablet.post(
        f"/api/v1/queue-tickets/{waiting.id}/set-status/", {"status": "milling"}, content_type="application/json"
    )
    assert response.status_code == 409  # capacity reached: a conflict with the current state
    waiting.refresh_from_db()
    assert waiting.status == QueueTicket.STATUS_QUEUED


def test_oil_inputs_are_quantized_and_bounded(tablet):
    _capacity(1)
    running = _milling(queue_number=1, started_minutes_ago=30)

    too_big = tablet.post(ADVANCE_URL, {"oil_liters": "1e9"}, content_type="application/json")
    assert too_big.status_code == 400

    assert tablet.post(ADVANCE_URL, {"oil_liters": "12.345"}, content_type="application/json").status_code == 200
    running.refresh_from_db()
    assert running.batch.oil_liters == Decimal("12.35")


def test_completing_a_ticket_without_batch_does_not_invent_a_start_time(tablet):
    _capacity(1)
    ticket = QueueTicketFactory(queue_number=1, status=QueueTicket.STATUS_MILLING)  # no batch

    assert tablet.post(ADVANCE_URL, {}, content_type="application/json").status_code == 200
    ticket.refresh_from_db()
    assert ticket.batch.started_at is None
    assert ticket.batch.completed_at is not None


def test_undoing_a_removal_restores_number_campaign_and_place_in_the_queue(tablet):
    first, middle, last = (QueueTicketFactory(queue_number=n, status=QueueTicket.STATUS_QUEUED) for n in (1, 2, 3))
    original = (middle.queue_number, middle.campaign_id, middle.position)

    assert tablet.post(f"/api/v1/queue-tickets/{middle.id}/remove/").status_code == 200
    assert not QueueTicket.objects.filter(pk=middle.pk).exists()
    removal = AuditEvent.objects.filter(event_type="queue.removed").latest("id")

    response = tablet.post("/api/v1/queue-tickets/undo/", {"event_id": removal.id}, content_type="application/json")

    assert response.status_code == 200, response.content
    restored = QueueTicket.objects.get(pk=middle.pk)
    assert (restored.queue_number, restored.campaign_id, restored.position) == original
    assert list(QueueTicket.objects.filter(status=QueueTicket.STATUS_QUEUED)) == [first, restored, last]


def test_undoing_a_requeue_restores_the_place_in_the_queue(tablet):
    _capacity(2)
    running = _milling(queue_number=1, started_minutes_ago=5)
    other = QueueTicketFactory(queue_number=2, status=QueueTicket.STATUS_QUEUED)
    original_position = running.position

    assert tablet.post(
        f"/api/v1/queue-tickets/{running.id}/set-status/", {"status": "queued"}, content_type="application/json"
    ).status_code == 200
    event = AuditEvent.objects.filter(event_type="queue.status_changed").latest("id")
    assert event.target_id == str(running.id)
    assert event.actor_type == AuditEvent.ACTOR_USER

    response = tablet.post("/api/v1/queue-tickets/undo/", {"event_id": event.id}, content_type="application/json")

    assert response.status_code == 200, response.content
    running.refresh_from_db()
    assert running.status == QueueTicket.STATUS_MILLING
    assert running.position == original_position < other.position
    assert running.queue_number == 1


def test_enqueueing_a_weighing_twice_returns_the_existing_ticket(client):
    from oilmill.tests.factories import WeighingFactory

    client.force_login(UserFactory(role=UserProfile.ROLE_OFFICE))
    weighing = WeighingFactory()

    first = client.post(f"/api/v1/weighings/{weighing.id}/enqueue/")
    second = client.post(f"/api/v1/weighings/{weighing.id}/enqueue/")

    assert first.status_code == 201, first.content
    assert second.status_code == 200, second.content
    assert second.json()["queue_ticket_id"] == first.json()["queue_ticket_id"]
    ticket = QueueTicket.objects.get(pk=first.json()["queue_ticket_id"])
    assert list(ticket.weighings.all()) == [weighing] and ticket.olives_kg == weighing.net_kg
    event = AuditEvent.objects.get(event_type="queue.enqueued")
    assert (event.target_type, event.target_id, event.actor_type) == ("queueticket", str(ticket.id), AuditEvent.ACTOR_USER)
