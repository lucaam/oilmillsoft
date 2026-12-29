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
def test_ticket_api_lists_the_deliveries_and_the_tv_has_a_link_of_its_own(client):
    client.force_login(UserFactory(role=UserProfile.ROLE_TABLET))
    customer = CustomerFactory()
    later = WeighingFactory(customer=customer, occurred_at=timezone.now())
    earlier = WeighingFactory(customer=customer, occurred_at=timezone.now() - timedelta(hours=2))
    ticket = create_partita(customer, [later, earlier], status=QueueTicket.STATUS_QUEUED)

    item = next(t for t in client.get("/api/v1/queue-tickets/?page_size=50").json()["results"] if t["id"] == ticket.id)
    assert sorted(item["weighings"]) == sorted([later.id, earlier.id])

    public = next(t for t in client.get("/api/v1/public-queue/").json()["queue"] if t["id"] == ticket.id)
    assert public["public_token"] and not PublicLink.objects.filter(token=public["public_token"]).exists()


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


# --- a partita takes the later deliveries of its customer (partita_join_mode) --------------------

from datetime import datetime, time  # noqa: E402

from oilmill.models import AppConfiguration, AuditEvent, Campaign  # noqa: E402
from oilmill.services import queue as queue_service  # noqa: E402
from oilmill.services import weighings as weighings_service  # noqa: E402
from oilmill.tests.factories import SianOperationFactory  # noqa: E402
from oilmill.tests.lock_helpers import interleave  # noqa: E402
from oilmill.tests.stock_helpers import login, post  # noqa: E402

D = Decimal
Q = QueueTicket


def _at(hour, days_ago=0):
    """``hour`` o'clock local time, ``days_ago`` days ago."""
    return timezone.make_aware(datetime.combine(timezone.localdate() - timedelta(days=days_ago), time(hour)))


def _config(**fields):
    AppConfiguration.objects.filter(pk=AppConfiguration.get_current().pk).update(**fields)


def _partita_of_nine(customer=None, *, days_ago=0, status=Q.STATUS_QUEUED, **weighing_fields):
    """Partita #N with one validated delivery of 250 kg weighed at 9:00."""
    customer = customer or CustomerFactory()
    first = WeighingFactory(customer=customer, occurred_at=_at(9, days_ago), **weighing_fields)
    return QueueTicketFactory(customer=customer, status=status, olives_kg=D("250.00"), weighings=[first])


def _second(ticket, *, hour=11, days_ago=0, validated=True, **fields):
    return WeighingFactory(customer=ticket.customer, occurred_at=_at(hour, days_ago), net_kg=D("180.500"),
                           is_validated=validated, **fields)


def _joinable(client, weighing):
    rows = client.get("/api/v1/weighings/", {"page_size": 100}).json()["results"]
    return next(row["joinable_partite"] for row in rows if row["id"] == weighing.id)


@pytest.mark.django_db
def test_a_free_delivery_lists_the_partite_it_may_join(client):
    ticket = _partita_of_nine()
    second = _second(ticket)
    weighed_by_the_scale = _second(ticket, validated=False, source="scale_device")
    login(client, UserProfile.ROLE_OFFICE)

    assert _joinable(client, second) == [{"id": ticket.id, "queue_number": ticket.queue_number, "status": "queued", "same_day": True}]
    assert _joinable(client, ticket.weighings.get()) is None  # in a partita already
    assert _joinable(client, weighed_by_the_scale) is None  # not validated: not queueable yet
    assert _joinable(client, WeighingFactory(customer=CustomerFactory())) == []


@pytest.mark.django_db
def test_a_partita_is_offered_only_before_milling_with_open_charges_in_the_same_group_and_campaign(client):
    login(client, UserProfile.ROLE_OFFICE)
    yesterday = _partita_of_nine(days_ago=1)
    late = _second(yesterday)
    milling = _partita_of_nine(status=Q.STATUS_MILLING)
    closed = _partita_of_nine()
    Q.objects.filter(pk=closed.pk).update(charges_closed_at=timezone.now())
    sent = _partita_of_nine()
    SianOperationFactory(ticket=sent)
    organic = _partita_of_nine()

    assert _joinable(client, late) == [{"id": yesterday.id, "queue_number": yesterday.queue_number, "status": "queued", "same_day": False}]
    for ticket in (milling, closed, sent):
        assert _joinable(client, _second(ticket)) == []
    assert _joinable(client, _second(organic, is_organic=True)) == []


@pytest.mark.django_db
def test_a_partita_of_the_campaign_before_is_never_offered(client):
    login(client, UserProfile.ROLE_OFFICE)
    customer = CustomerFactory()
    june = WeighingFactory(customer=customer, occurred_at=timezone.make_aware(datetime(2026, 6, 30, 18)))
    QueueTicketFactory(customer=customer, campaign=Campaign.for_date(datetime(2026, 6, 30).date()), weighings=[june])
    july = WeighingFactory(customer=customer, occurred_at=timezone.make_aware(datetime(2026, 7, 1, 8)))

    assert _joinable(client, july) == []


@pytest.mark.django_db
def test_the_joinable_partite_are_computed_once_per_page(client, django_assert_max_num_queries):
    login(client, UserProfile.ROLE_OFFICE)
    _second(_partita_of_nine())

    def queries():
        with django_assert_max_num_queries(40) as captured:
            assert client.get("/api/v1/weighings/").status_code == 200
        return len(captured)

    one = queries()
    for _ in range(6):
        _second(_partita_of_nine())
    assert queries() == one


@pytest.mark.django_db
@pytest.mark.parametrize("mode, joins", [("same_day", True), ("ask", False), ("never", False)])
def test_the_automatic_enqueue_joins_a_partita_of_the_same_day_only_with_same_day(client, mode, joins):
    _config(auto_enqueue_validated_weighings=True, partita_join_mode=mode)
    ticket = _partita_of_nine()
    number, position = ticket.queue_number, ticket.position
    second = _second(ticket, validated=False, source="manual")

    assert post(login(client, UserProfile.ROLE_OFFICE), f"/api/v1/weighings/{second.id}/validate/").status_code == 200

    second.refresh_from_db()
    ticket.refresh_from_db()
    if joins:
        assert second.queue_ticket_id == ticket.id
        assert (ticket.olives_kg, ticket.queue_number, ticket.position) == (D("430.50"), number, position)
        event = AuditEvent.objects.get(event_type="queue.weighings_attached")
        assert (event.payload["ticket_id"], event.payload["weighing_ids"], event.undoable) == (ticket.id, [second.id], True)
    else:
        assert second.queue_ticket_id not in (None, ticket.id)
        assert ticket.olives_kg == D("250.00")


@pytest.mark.django_db
@pytest.mark.parametrize("case", ["next_day", "organic", "milling", "charges_closed"])
def test_the_automatic_enqueue_makes_a_new_partita_when_none_fits(client, case):
    _config(auto_enqueue_validated_weighings=True)
    ticket = _partita_of_nine(days_ago=1 if case == "next_day" else 0,
                              status=Q.STATUS_MILLING if case == "milling" else Q.STATUS_QUEUED)
    if case == "charges_closed":
        Q.objects.filter(pk=ticket.pk).update(charges_closed_at=timezone.now())
    second = _second(ticket, validated=False, source="manual", is_organic=case == "organic")

    post(login(client, UserProfile.ROLE_OFFICE), f"/api/v1/weighings/{second.id}/validate/")

    second.refresh_from_db()
    assert second.queue_ticket_id not in (None, ticket.id)
    assert Q.objects.filter(customer=ticket.customer).count() == 2


@pytest.mark.django_db
def test_the_forklift_enqueue_follows_the_automatic_rule(client):
    ticket = _partita_of_nine()
    second = _second(ticket)

    response = post(login(client, UserProfile.ROLE_FORKLIFT), f"/api/v1/weighings/{second.id}/enqueue/")

    assert response.status_code == 200
    assert (response.json()["queue_ticket_id"], response.json()["attached"]) == (ticket.id, True)


@pytest.mark.django_db
def test_an_explicit_choice_of_the_enqueue_wins_over_the_rule(client):
    _config(partita_join_mode="ask")
    ticket = _partita_of_nine()
    second, third = _second(ticket), _second(ticket, hour=12)
    office = login(client, UserProfile.ROLE_OFFICE)
    url = "/api/v1/queue-tickets/enqueue-weighings/"

    joined = post(office, url, {"customer_id": ticket.customer_id, "weighing_ids": [second.id], "target_ticket_id": ticket.id})
    new = post(office, url, {"customer_id": ticket.customer_id, "weighing_ids": [third.id], "target": "new"})

    assert joined.status_code == 200
    assert (joined.json()["queue_ticket_id"], joined.json()["attached"], joined.json()["olives_kg"]) == (ticket.id, True, "430.50")
    assert new.status_code == 201 and new.json()["attached"] is False and new.json()["queue_ticket_id"] != ticket.id


@pytest.mark.django_db
def test_a_replayed_choice_of_a_partita_now_milling_creates_nothing(client):
    ticket = _partita_of_nine()
    second = _second(ticket)
    Q.objects.filter(pk=ticket.pk).update(status=Q.STATUS_MILLING)

    response = post(login(client, UserProfile.ROLE_TABLET), "/api/v1/queue-tickets/enqueue-weighings/",
                    {"customer_id": ticket.customer_id, "weighing_ids": [second.id], "target_ticket_id": ticket.id})

    assert response.status_code == 409
    assert (response.json()["code"], response.json()["current_status"]) == ("stale_status", "milling")
    assert Q.objects.filter(customer=ticket.customer).count() == 1
    second.refresh_from_db()
    assert second.queue_ticket_id is None


@pytest.mark.django_db
@pytest.mark.parametrize("body, code", [
    ({"customer_id": 1, "target": "old"}, "invalid_target"),
    ({"customer_id": 1, "target_ticket_id": "x"}, "invalid_target"),
    ({"customer_id": 1, "target": "new", "target_ticket_id": 3}, "invalid_target"),
])
def test_a_malformed_choice_of_the_enqueue_is_a_400(client, body, code):
    customer = WeighingFactory().customer
    response = post(login(client, UserProfile.ROLE_OFFICE), "/api/v1/queue-tickets/enqueue-weighings/",
                    {**body, "customer_id": customer.id})

    assert response.status_code == 400 and response.json()["code"] == code
    assert not Q.objects.exists()


ATTACH = "/api/v1/queue-tickets/{}/attach-weighings/"


@pytest.mark.django_db
def test_a_suggestion_names_the_partite_all_its_deliveries_may_join(client, django_assert_max_num_queries):
    from django.db import connection
    from django.test.utils import CaptureQueriesContext

    ticket = _partita_of_nine()
    _second(ticket, hour=11)
    _second(ticket, hour=12, days_ago=1)  # of another day: the group joins, not on the same day
    office = login(client, UserProfile.ROLE_OFFICE)

    def suggestion(customer):
        return next(row for row in office.get("/api/v1/queue-tickets/suggestions/").json() if row["customer_id"] == customer.id)

    assert suggestion(ticket.customer).get("joinable_partite") == [
        {"id": ticket.id, "queue_number": ticket.queue_number, "status": "queued", "same_day": False}]
    lonely = WeighingFactory(customer=CustomerFactory())  # a customer without a partita
    assert suggestion(lonely.customer)["joinable_partite"] == []
    with CaptureQueriesContext(connection) as one:
        office.get("/api/v1/queue-tickets/suggestions/")
    budget = len(one)
    for _index in range(4):
        other = _partita_of_nine()
        _second(other)
    with django_assert_max_num_queries(budget):
        assert len(office.get("/api/v1/queue-tickets/suggestions/").json()) == 6


@pytest.mark.django_db
def test_attach_weighings_adds_deliveries_to_a_partita_and_can_be_undone(client):
    ticket = _partita_of_nine()
    first = ticket.weighings.get()
    second = _second(ticket)
    office = login(client, UserProfile.ROLE_OFFICE)

    response = post(office, ATTACH.format(ticket.id), {"weighing_ids": [second.id]})

    assert response.status_code == 200
    body = response.json()
    assert (body["queue_ticket_id"], body["olives_kg"], sorted(body["weighing_ids"])) == (ticket.id, "430.50", sorted([first.id, second.id]))
    event = AuditEvent.objects.get(pk=body["event_id"])
    assert (event.event_type, event.payload["weighing_ids"], event.before["olives_kg"], event.after["olives_kg"]) == (
        "queue.weighings_attached", [second.id], "250.00", "430.50")

    assert post(office, "/api/v1/queue-tickets/undo/", {"event_id": event.id}).status_code == 200
    second.refresh_from_db()
    ticket.refresh_from_db()
    assert (second.queue_ticket_id, ticket.olives_kg) == (None, D("250.00"))


@pytest.mark.django_db
def test_the_undo_of_an_attach_that_would_empty_the_partita_says_so(client):
    ticket = _partita_of_nine()
    first = ticket.weighings.get()
    second = _second(ticket)
    office = login(client, UserProfile.ROLE_OFFICE)
    event_id = post(office, ATTACH.format(ticket.id), {"weighing_ids": [second.id]}).json()["event_id"]
    Weighing.objects.filter(pk=first.pk).update(queue_ticket=None)  # the first delivery left the partita meanwhile

    response = post(office, "/api/v1/queue-tickets/undo/", {"event_id": event_id})

    assert (response.status_code, response.json().get("code"), response.json().get("queue_ticket_id")) == (
        409, "partita_would_be_empty", ticket.id)
    second.refresh_from_db()
    assert second.queue_ticket_id == ticket.id


@pytest.mark.django_db
def test_the_undo_of_an_attach_is_refused_once_milling(client):
    ticket = _partita_of_nine()
    second = _second(ticket)
    office = login(client, UserProfile.ROLE_OFFICE)
    event_id = post(office, ATTACH.format(ticket.id), {"weighing_ids": [second.id]}).json()["event_id"]
    Q.objects.filter(pk=ticket.pk).update(status=Q.STATUS_MILLING)

    response = post(office, "/api/v1/queue-tickets/undo/", {"event_id": event_id})

    assert response.status_code == 409 and response.json()["code"] == "stale_status"
    second.refresh_from_db()
    assert second.queue_ticket_id == ticket.id


@pytest.mark.django_db
@pytest.mark.parametrize("case, status, code", [
    ("milling", 409, "stale_status"), ("charges_closed", 409, "charges_closed"), ("sian_line", 409, "sian_line_sent"),
    ("other_customer", 400, "invalid_weighing_ids"), ("organic", 400, "invalid_partita"), ("bad_ids", 400, "invalid_weighing_ids"),
    ("typed_by_hand", 409, "partita_without_weighings"), ("other_campaign", 409, "partita_other_campaign"),
])
def test_attach_weighings_refuses_what_a_partita_cannot_take(client, case, status, code):
    ticket = _partita_of_nine()
    second = _second(ticket, is_organic=case == "organic")
    if case == "milling":
        Q.objects.filter(pk=ticket.pk).update(status=Q.STATUS_MILLING)
    elif case == "charges_closed":
        Q.objects.filter(pk=ticket.pk).update(charges_closed_at=timezone.now())
    elif case == "sian_line":
        SianOperationFactory(ticket=ticket)
    elif case == "other_customer":
        second = WeighingFactory(customer=CustomerFactory())
    elif case == "typed_by_hand":
        ticket = QueueTicketFactory(customer=ticket.customer)
    elif case == "other_campaign":
        Q.objects.filter(pk=ticket.pk).update(campaign=Campaign.for_date(timezone.localdate() - timedelta(days=400)))
    ids = ["x"] if case == "bad_ids" else [second.id]

    response = post(login(client, UserProfile.ROLE_OFFICE), ATTACH.format(ticket.id), {"weighing_ids": ids})

    assert response.status_code == status and response.json()["code"] == code
    assert not AuditEvent.objects.filter(event_type="queue.weighings_attached").exists()
    if case != "other_customer":
        second.refresh_from_db()
        assert second.queue_ticket_id is None


@pytest.mark.django_db
@pytest.mark.parametrize("role, status", [
    (UserProfile.ROLE_TABLET, 200), (UserProfile.ROLE_FORKLIFT, 403), (UserProfile.ROLE_VIEWER, 403), (None, 403),
])
def test_attach_weighings_is_for_the_queue_operators(client, role, status):
    ticket = _partita_of_nine()
    second = _second(ticket)

    response = post(login(client, role), ATTACH.format(ticket.id), {"weighing_ids": [second.id]})

    assert response.status_code == status
    second.refresh_from_db()
    assert (second.queue_ticket_id == ticket.id) == (status == 200)


@pytest.mark.django_db(transaction=True)
def test_two_validations_at_once_make_one_partita(monkeypatch):
    _config(auto_enqueue_validated_weighings=True)
    customer = CustomerFactory()
    first = WeighingFactory(customer=customer, occurred_at=_at(9), is_validated=False, source="manual")
    second = WeighingFactory(customer=customer, occurred_at=_at(10), is_validated=False, source="manual")
    actor = UserFactory(role=UserProfile.ROLE_OFFICE)
    points = ((weighings_service, "_locked"),)

    result = interleave(
        monkeypatch,
        ("first", lambda: weighings_service.validate(first.pk, actor=actor, auto_enqueue=True), points),
        ("second", lambda: weighings_service.validate(second.pk, actor=actor, auto_enqueue=True), points),
        refusals=(queue_service.QueueError,),
    )

    assert result["errors"] == [] and result["outcomes"] == {"first": "ok", "second": "ok"}
    ticket = Q.objects.get(customer=customer)
    assert set(ticket.weighings.values_list("id", flat=True)) == {first.id, second.id}
    assert ticket.olives_kg == D("500.00")


@pytest.mark.django_db
def test_the_denomination_of_a_dop_is_one_group_whatever_its_case_and_spaces(client):
    customer = CustomerFactory()
    typed = WeighingFactory(customer=customer, certification="dop", certification_name="Terra di Bari")
    retyped = WeighingFactory(customer=customer, certification="dop", certification_name="  terra  DI bari ")

    [suggestion] = login(client, UserProfile.ROLE_OFFICE).get("/api/v1/queue-tickets/suggestions/").json()
    ticket = create_partita(customer, [typed, retyped], status=QueueTicket.STATUS_QUEUED)

    assert suggestion["group"] == {"is_organic": False, "certification": "dop", "certification_name": "Terra di Bari"}
    assert sorted(suggestion["weighing_ids"]) == sorted([typed.id, retyped.id])
    assert ticket.weighings.count() == 2
