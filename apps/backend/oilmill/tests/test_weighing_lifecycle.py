"""Step D19b: life cycle of a weighing (edit, validate, invalidate, delete) and the partita
invariants under concurrency (reviews of D18 and of the security follow-ups)."""

import json
from datetime import timedelta
from decimal import Decimal

import pytest
from django.utils import timezone

from oilmill.models import AppConfiguration, AuditEvent, MillingBatch, QueueTicket, UserProfile, Weighing
from oilmill.services.partita import create_partita
from oilmill.tests.factories import CustomerFactory, QueueTicketFactory, UserFactory, WeighingFactory
from oilmill.views.weighings import WeighingViewSet

pytestmark = pytest.mark.django_db


def _as(client, role):
    user = UserFactory(role=role)
    client.force_login(user)
    return user


def _patch(client, weighing, payload):
    return client.patch(f"/api/v1/weighings/{weighing.id}/", json.dumps(payload), content_type="application/json")


def _post(client, url, payload=None):
    return client.post(url, json.dumps(payload or {}), content_type="application/json")


def _queued(*weighings):
    return create_partita(weighings[0].customer, list(weighings), status=QueueTicket.STATUS_QUEUED)


# --- edits ------------------------------------------------------------------------------------


def test_only_administrators_edit_a_validated_weighing_and_every_edit_is_audited(client):
    weighing = WeighingFactory(is_validated=True, applied_price_per_kg=Decimal("0.20"))
    _as(client, UserProfile.ROLE_OFFICE)
    refused = _patch(client, weighing, {"applied_price_per_kg": "0.10"})
    # a refusal of the role, not of the weighing's state (409 weighing_validated): the outbox keeps them apart
    assert (refused.status_code, refused.json()["code"]) == (403, "validated_weighing_admins_only")
    weighing.refresh_from_db()
    assert weighing.applied_price_per_kg == Decimal("0.20")
    assert not AuditEvent.objects.filter(event_type="weighing.edited").exists()

    admin = _as(client, UserProfile.ROLE_ADMIN)
    response = _patch(client, weighing, {"applied_price_per_kg": "0.15"})
    assert response.status_code == 200
    assert response.json()["applied_price_per_kg"] == "0.1500"  # 4 decimals (F3: €/q.le / 100)

    weighing.refresh_from_db()
    assert weighing.applied_price_per_kg == Decimal("0.15")
    event = AuditEvent.objects.get(event_type="weighing.edited")
    # a price typed by the office is manual from then on: the list never moves it again
    assert (event.actor, event.before, event.after) == (admin, {"applied_price_per_kg": "0.2000", "price_source": "auto"},
                                                        {"applied_price_per_kg": "0.1500", "price_source": "manual"})

    # a price per quintal is exact per kg (13.50 €/q.le), more than 4 decimals is refused
    assert _patch(client, weighing, {"applied_price_per_kg": "0.1350"}).status_code == 200
    weighing.refresh_from_db()
    assert str(weighing.applied_price_per_kg) == "0.1350"
    assert _patch(client, weighing, {"applied_price_per_kg": "0.13505"}).status_code == 400


def test_a_stale_edit_never_takes_a_weighing_out_of_its_partita(client, monkeypatch):
    # D18 review: PATCH did a full save from the instance loaded before a concurrent enqueue,
    # writing queue_ticket = NULL back (the partita kept its kilos, the weighing went back
    # to the suggestions and could be enqueued twice).
    _as(client, UserProfile.ROLE_OFFICE)
    weighing = WeighingFactory(is_validated=False, source="manual")
    original = WeighingViewSet.get_object

    def load_then_concurrent_enqueue(view):
        instance = original(view)
        _queued(Weighing.objects.get(pk=instance.pk))  # another request, in between
        return instance

    monkeypatch.setattr(WeighingViewSet, "get_object", load_then_concurrent_enqueue)
    response = _patch(client, weighing, {"occurred_at": (timezone.now() - timedelta(hours=1)).isoformat()})

    assert response.status_code == 200, response.content
    assert Weighing.objects.get(pk=weighing.pk).queue_ticket_id is not None


@pytest.mark.parametrize("meanwhile, code", [("enqueued", "weighing_in_partita"), ("validated", "weighing_validated")])
def test_a_customer_change_that_the_weighing_no_longer_allows_is_a_409(client, monkeypatch, meanwhile, code):
    # the serializer checks the weighing as it was read; the service again under its lock
    _as(client, UserProfile.ROLE_ADMIN)
    customer = CustomerFactory()
    weighing = WeighingFactory(customer=customer, is_validated=False, source="manual")
    original = WeighingViewSet.get_object

    def load_then_concurrent_change(view):
        instance = original(view)
        if meanwhile == "enqueued":
            _queued(Weighing.objects.get(pk=instance.pk))
        else:
            Weighing.objects.filter(pk=instance.pk).update(is_validated=True, validated_at=timezone.now())
        return instance

    monkeypatch.setattr(WeighingViewSet, "get_object", load_then_concurrent_change)
    response = _patch(client, weighing, {"customer_id": CustomerFactory().id})

    assert (response.status_code, response.json()["code"]) == (409, code)
    assert Weighing.objects.get(pk=weighing.pk).customer_id == customer.id
    assert not AuditEvent.objects.filter(event_type="weighing.edited").exists()


def test_reweighing_updates_an_open_partita_and_is_refused_once_milling(client):
    _as(client, UserProfile.ROLE_OFFICE)
    first = WeighingFactory(is_validated=False, source="manual", net_kg=Decimal("100.000"), tare_kg=Decimal("5.000"))
    second = WeighingFactory(customer=first.customer, is_validated=False, source="manual", net_kg=Decimal("50.000"))
    ticket = _queued(first, second)

    assert _patch(client, first, {"net_kg": "120.000"}).status_code == 200
    first.refresh_from_db()
    ticket.refresh_from_db()
    assert first.gross_kg == Decimal("125.000")  # gross - tare = net stays true
    assert ticket.olives_kg == Decimal("170.00")

    QueueTicket.objects.filter(pk=ticket.pk).update(status=QueueTicket.STATUS_MILLING)
    assert _patch(client, first, {"net_kg": "1.000"}).status_code == 409
    assert Weighing.objects.get(pk=first.pk).net_kg == Decimal("120.000")


def test_api_creates_are_manual_whatever_the_source_sent(client):
    _as(client, UserProfile.ROLE_FORKLIFT)
    customer = CustomerFactory()
    payload = {"customer_id": customer.id, "source": "scale_device", "source_ref": "scale:42", "raw": {"x": 1},
               "occurred_at": "2026-11-12T09:00:00+01:00", "net_kg": "300.000"}
    assert _post(client, "/api/v1/weighings/", payload).status_code == 405  # the router's create is gone
    response = _post(client, "/api/v1/weighings/manual/", payload)
    assert response.status_code == 201, response.content
    weighing = Weighing.objects.get(pk=response.json()["id"])
    assert (weighing.source, weighing.source_ref, weighing.raw) == ("manual", "", {})


@pytest.mark.parametrize(
    ("fields", "expected"),
    [
        ({"gross_kg": "320.000"}, (Decimal("320.000"), Decimal("16.500"), Decimal("303.500"), 3)),  # ceil(320 / 150) crates
        ({"gross_kg": "320.000", "box_count": 5}, (Decimal("320.000"), Decimal("27.500"), Decimal("292.500"), 5)),
        # the crates' own tare needs no confirmation; a tare typed by hand leaves the crates unknown
        ({"gross_kg": "320.000", "tare_kg": "16.500"}, (Decimal("320.000"), Decimal("16.500"), Decimal("303.500"), None)),
        ({"gross_kg": "320.000", "tare_kg": "10.000", "tare_confirmed": True},
         (Decimal("320.000"), Decimal("10.000"), Decimal("310.000"), None)),
        ({"net_kg": "300.000", "box_count": 4}, (None, None, Decimal("300.000"), None)),
    ],
)
def test_a_manual_weighing_takes_the_tare_of_its_crates_or_the_one_typed(client, fields, expected):
    _as(client, UserProfile.ROLE_OFFICE)
    body = {"customer_id": CustomerFactory().id, "occurred_at": "2026-11-12T09:00:00+01:00", **fields}
    response = _post(client, "/api/v1/weighings/manual/", body)
    assert response.status_code == 201, response.content
    weighing = Weighing.objects.get(pk=response.json()["id"])
    assert (weighing.gross_kg, weighing.tare_kg, weighing.net_kg, weighing.box_count) == expected


@pytest.mark.parametrize(
    ("fields", "errors"),
    [
        ({}, {"non_field_errors": ["Inserisci il peso lordo o il peso netto della pesata."]}),
        ({"gross_kg": "0"}, {"gross_kg": ["Il peso lordo deve essere maggiore di zero."]}),
        ({"gross_kg": "320.000", "tare_kg": "10.000"}, {"tare_confirmed": ["Conferma la tara manuale per continuare."]}),
        ({"gross_kg": "5.000"}, {"gross_kg": ["Il peso netto dopo la tara deve essere maggiore di zero."]}),  # 1 crate, 5.5 kg
    ],
)
def test_a_manual_weighing_without_a_positive_net_is_refused(client, fields, errors):
    _as(client, UserProfile.ROLE_OFFICE)
    body = {"customer_id": CustomerFactory().id, "occurred_at": "2026-11-12T09:00:00+01:00", **fields}
    response = _post(client, "/api/v1/weighings/manual/", body)
    assert (response.status_code, response.json()) == (400, errors)
    assert not Weighing.objects.exists()


# --- validation -------------------------------------------------------------------------------


def test_validating_twice_changes_nothing_and_auto_enqueue_makes_one_partita(client):
    config = AppConfiguration.get_current()
    config.auto_enqueue_validated_weighings = True
    config.save()
    first_user = _as(client, UserProfile.ROLE_OFFICE)
    weighing = WeighingFactory(is_validated=False)

    first = _post(client, f"/api/v1/weighings/{weighing.id}/validate/")
    assert first.status_code == 200 and first.json()["queue_ticket_id"] is not None  # fresh data
    validated_at = Weighing.objects.get(pk=weighing.pk).validated_at

    _as(client, UserProfile.ROLE_ADMIN)
    again = _post(client, f"/api/v1/weighings/{weighing.id}/validate/")
    assert again.status_code == 200
    weighing.refresh_from_db()
    assert (weighing.validated_at, weighing.validated_by) == (validated_at, first_user)
    assert QueueTicket.objects.filter(customer=weighing.customer).count() == 1
    assert AuditEvent.objects.filter(event_type="weighing.validated").count() == 1


# --- invalidation (M1 and the forklift finding) ----------------------------------------------


def test_the_forklift_cannot_invalidate(client):
    _as(client, UserProfile.ROLE_FORKLIFT)
    weighing = WeighingFactory(is_validated=True, validated_at=timezone.now())
    assert _post(client, f"/api/v1/weighings/{weighing.id}/invalidate/").status_code == 403
    assert Weighing.objects.get(pk=weighing.pk).is_validated


def test_the_office_undoes_a_recent_validation_only(client):
    _as(client, UserProfile.ROLE_OFFICE)
    recent = WeighingFactory(is_validated=True, validated_at=timezone.now() - timedelta(minutes=5))
    old = WeighingFactory(is_validated=True, validated_at=timezone.now() - timedelta(hours=3))

    assert _post(client, f"/api/v1/weighings/{recent.id}/invalidate/").status_code == 200
    assert _post(client, f"/api/v1/weighings/{old.id}/invalidate/").status_code == 403

    admin = _as(client, UserProfile.ROLE_ADMIN)
    assert _post(client, f"/api/v1/weighings/{old.id}/invalidate/").status_code == 200
    event = AuditEvent.objects.filter(event_type="weighing.invalidated").latest("id")
    assert event.actor == admin and event.before["is_validated"] is True and event.after["is_validated"] is False


def test_invalidating_takes_the_weighing_out_of_a_queued_partita(client):
    _as(client, UserProfile.ROLE_OFFICE)
    alone = WeighingFactory(is_validated=True, validated_at=timezone.now())
    ticket = _queued(alone)
    pair = [WeighingFactory(customer=alone.customer, is_validated=True, validated_at=timezone.now(), net_kg=Decimal(kg)) for kg in ("100.000", "40.000")]
    shared = _queued(*pair)

    assert _post(client, f"/api/v1/weighings/{alone.id}/invalidate/").status_code == 200
    assert not QueueTicket.objects.filter(pk=ticket.pk).exists()  # left empty: removed
    assert AuditEvent.objects.filter(event_type="queue.removed", target_id=str(ticket.pk)).exists()

    assert _post(client, f"/api/v1/weighings/{pair[0].id}/invalidate/").status_code == 200
    shared.refresh_from_db()
    assert list(shared.weighings.all()) == [pair[1]] and shared.olives_kg == Decimal("40.00")


def test_a_weighing_in_milling_cannot_be_invalidated_or_deleted(client):
    _as(client, UserProfile.ROLE_ADMIN)
    weighing = WeighingFactory(is_validated=True, validated_at=timezone.now())
    ticket = _queued(weighing)
    QueueTicket.objects.filter(pk=ticket.pk).update(status=QueueTicket.STATUS_MILLING)
    MillingBatch.objects.create(ticket=ticket, started_at=timezone.now())

    assert _post(client, f"/api/v1/weighings/{weighing.id}/invalidate/").status_code == 409
    assert client.delete(f"/api/v1/weighings/{weighing.id}/").status_code == 409
    assert Weighing.objects.get(pk=weighing.pk).is_validated


# --- deletion ---------------------------------------------------------------------------------


def test_deleting_is_audited_and_frees_a_queued_partita(client):
    user = _as(client, UserProfile.ROLE_OFFICE)
    weighing = WeighingFactory(is_validated=False, source="manual")
    ticket = _queued(weighing)

    assert client.delete(f"/api/v1/weighings/{weighing.id}/").status_code == 204

    assert not Weighing.objects.filter(pk=weighing.pk).exists()
    assert not QueueTicket.objects.filter(pk=ticket.pk).exists()
    event = AuditEvent.objects.get(event_type="weighing.deleted")
    assert event.actor == user and event.before["net_kg"] == str(weighing.net_kg)


# --- who deletes and invalidates --------------------------------------------------------------

OFFICE_ONLY = {"delete": {"detail": "Solo l'ufficio può eliminare una pesata.", "code": "forbidden"},
               "invalidate": {"detail": "Solo l'ufficio può annullare una validazione.", "code": "forbidden"}}
NOT_INTAKE = {"detail": "Permessi insufficienti per questa operazione.", "code": "permission_denied"}


def _delete_and_invalidate(client, weighing_id):
    return {"delete": client.delete(f"/api/v1/weighings/{weighing_id}/"),
            "invalidate": _post(client, f"/api/v1/weighings/{weighing_id}/invalidate/")}


@pytest.mark.parametrize("role, refusals", [
    (UserProfile.ROLE_FORKLIFT, OFFICE_ONLY),
    (UserProfile.ROLE_TABLET, {"delete": NOT_INTAKE, "invalidate": NOT_INTAKE}),
    (UserProfile.ROLE_VIEWER, {"delete": NOT_INTAKE, "invalidate": NOT_INTAKE}),
])
def test_outside_the_office_a_deletion_and_an_invalidation_are_refused_without_effects(client, role, refusals):
    validated_at = timezone.now()
    weighing = WeighingFactory(is_validated=True, validated_at=validated_at)
    _as(client, role)
    events = AuditEvent.objects.count()
    responses = _delete_and_invalidate(client, weighing.id)
    assert {name: (response.status_code, response.json()) for name, response in responses.items()} == {
        name: (403, body) for name, body in refusals.items()}
    assert Weighing.objects.filter(pk=weighing.pk, is_validated=True, validated_at=validated_at).exists()
    assert AuditEvent.objects.count() == events


def test_a_weighing_not_found_is_a_404_before_the_forklift_refusal(client):
    _as(client, UserProfile.ROLE_FORKLIFT)
    responses = _delete_and_invalidate(client, 987654)
    assert {name: (response.status_code, response.json()["code"]) for name, response in responses.items()} == {
        "delete": (404, "not_found"), "invalidate": (404, "not_found")}


def test_the_office_is_refused_a_validated_deletion_and_a_late_invalidation(client):
    weighing = WeighingFactory(is_validated=True, validated_at=timezone.now() - timedelta(hours=3))
    _as(client, UserProfile.ROLE_OFFICE)
    responses = _delete_and_invalidate(client, weighing.id)
    assert {name: (response.status_code, response.json()) for name, response in responses.items()} == {
        "delete": (403, {"detail": "Solo gli amministratori possono eliminare una pesata validata.",
                         "code": "validated_weighing_admins_only"}),
        "invalidate": (403, {"detail": "Annullare una validazione dopo 15 minuti spetta a un amministratore.",
                             "code": "validation_window_expired"}),
    }
    assert Weighing.objects.get(pk=weighing.pk).is_validated
    assert not AuditEvent.objects.filter(event_type__in=["weighing.deleted", "weighing.invalidated"]).exists()


@pytest.mark.parametrize("role", [UserProfile.ROLE_ADMIN, UserProfile.ROLE_SUPERUSER])
def test_the_administrators_invalidate_late_and_delete_a_validated_weighing(client, role):
    late = WeighingFactory(is_validated=True, validated_at=timezone.now() - timedelta(hours=3))
    validated = WeighingFactory(is_validated=True, validated_at=timezone.now())
    admin = _as(client, role)

    invalidated = _post(client, f"/api/v1/weighings/{late.id}/invalidate/")
    assert (invalidated.status_code, invalidated.json()["id"], invalidated.json()["is_validated"]) == (200, late.id, False)
    assert invalidated.headers["ETag"]
    late.refresh_from_db()
    assert (late.is_validated, late.validated_at, late.validated_by_id) == (False, None, None)
    deleted = client.delete(f"/api/v1/weighings/{validated.id}/")
    assert (deleted.status_code, deleted.content) == (204, b"")
    assert not Weighing.objects.filter(pk=validated.pk).exists()
    events = AuditEvent.objects.filter(event_type__in=["weighing.invalidated", "weighing.deleted"]).order_by("id")
    assert [(event.event_type, event.actor, event.target_id) for event in events] == [
        ("weighing.invalidated", admin, str(late.id)), ("weighing.deleted", admin, str(validated.id))]


# --- enqueue races and the ticket endpoint ----------------------------------------------------


def test_an_enqueue_that_loses_the_race_answers_already_enqueued(client, monkeypatch):
    _as(client, UserProfile.ROLE_OFFICE)
    weighing = WeighingFactory()
    original = WeighingViewSet.get_object

    def load_then_other_click(view):
        instance = original(view)
        _queued(Weighing.objects.get(pk=instance.pk))
        return instance

    monkeypatch.setattr(WeighingViewSet, "get_object", load_then_other_click)
    response = _post(client, f"/api/v1/weighings/{weighing.id}/enqueue/")

    assert response.status_code == 200 and response.json()["queue_ticket_id"] is not None
    assert QueueTicket.objects.filter(customer=weighing.customer).count() == 1


def test_a_partita_keeps_its_customer_and_kilos_through_the_ticket_api(client):
    _as(client, UserProfile.ROLE_TABLET)
    weighing = WeighingFactory()
    ticket = _queued(weighing)
    other = CustomerFactory()

    assert _patch_ticket(client, ticket, {"customer_id": other.id}).status_code == 400
    assert _patch_ticket(client, ticket, {"olives_kg": "999.00"}).status_code == 400
    ticket.refresh_from_db()
    assert (ticket.customer_id, ticket.olives_kg) == (weighing.customer_id, weighing.net_kg.quantize(Decimal("0.01")))

    manual = QueueTicketFactory(olives_kg=Decimal("80.00"))  # enqueued by customer, no weighings
    assert _patch_ticket(client, manual, {"olives_kg": "85.00"}).status_code == 200


def _patch_ticket(client, ticket, payload):
    return client.patch(f"/api/v1/queue-tickets/{ticket.id}/", json.dumps(payload), content_type="application/json")


def test_undoing_a_removal_whose_deliveries_were_requeued_is_refused(client):
    _as(client, UserProfile.ROLE_TABLET)
    weighing = WeighingFactory()
    ticket = _queued(weighing)
    assert client.post(f"/api/v1/queue-tickets/{ticket.id}/remove/").status_code == 200
    removal = AuditEvent.objects.filter(event_type="queue.removed").latest("id")
    _queued(Weighing.objects.get(pk=weighing.pk))  # the freed delivery went into a new partita

    response = _post(client, "/api/v1/queue-tickets/undo/", {"event_id": removal.id})

    assert (response.status_code, response.json()["code"]) == (409, "not_undoable")
    assert not QueueTicket.objects.filter(pk=ticket.pk).exists()  # no phantom partita


@pytest.mark.parametrize("lost", ["ticket_id", "customer_number"])
def test_undoing_a_removal_whose_partita_or_customer_cannot_come_back_is_a_409(client, lost):
    _as(client, UserProfile.ROLE_TABLET)
    weighing = WeighingFactory()
    ticket = _queued(weighing)
    assert client.post(f"/api/v1/queue-tickets/{ticket.id}/remove/").status_code == 200
    removal = AuditEvent.objects.filter(event_type="queue.removed").latest("id")
    # its id taken by another partita, or its customer no longer in the registry
    payload = {**removal.payload, lost: QueueTicketFactory().id if lost == "ticket_id" else "C-NONE"}
    AuditEvent.objects.filter(pk=removal.pk).update(payload=payload)

    response = _post(client, "/api/v1/queue-tickets/undo/", {"event_id": removal.id})

    assert (response.status_code, response.json()["code"]) == (409, "not_undoable")
    assert Weighing.objects.get(pk=weighing.pk).queue_ticket_id is None


def test_ticket_lists_do_not_query_once_per_ticket(client, django_assert_max_num_queries):
    _as(client, UserProfile.ROLE_TABLET)
    for _ in range(12):
        _queued(WeighingFactory())
    with django_assert_max_num_queries(12):  # it was one query per ticket on top
        assert client.get("/api/v1/queue-tickets/?scope=active").status_code == 200


def test_editing_the_tare_derives_the_net_and_keeps_the_measured_gross(client):
    # D19 review: a tare PATCH rewrote the gross (the measurement) instead of the net.
    _as(client, UserProfile.ROLE_OFFICE)
    weighing = WeighingFactory(is_validated=False, source="manual", gross_kg=Decimal("105.000"), tare_kg=Decimal("5.000"), net_kg=Decimal("100.000"))

    assert _patch(client, weighing, {"tare_kg": "15.000"}).status_code == 200
    weighing.refresh_from_db()
    assert (weighing.gross_kg, weighing.tare_kg, weighing.net_kg) == (Decimal("105.000"), Decimal("15.000"), Decimal("90.000"))

    assert _patch(client, weighing, {"tare_kg": "200.000"}).status_code == 400  # above the gross
    assert _patch(client, weighing, {"net_kg": "95.000"}).status_code == 200
    weighing.refresh_from_db()
    assert (weighing.gross_kg, weighing.tare_kg) == (Decimal("105.000"), Decimal("10.000"))


@pytest.mark.parametrize("change", [{"tare_kg": "105.000"}, {"net_kg": "0.000"}])
def test_a_correction_of_the_weights_never_leaves_a_net_of_zero(client, change):
    _as(client, UserProfile.ROLE_OFFICE)
    weighing = WeighingFactory(is_validated=False, source="manual", gross_kg=Decimal("105.000"), tare_kg=Decimal("5.000"),
                               net_kg=Decimal("100.000"))
    refused = _patch(client, weighing, change)
    assert (refused.status_code, refused.json().get("code")) == (400, "invalid_weights")
    weighing.refresh_from_db()
    assert (weighing.tare_kg, weighing.net_kg) == (Decimal("5.000"), Decimal("100.000"))
    assert not AuditEvent.objects.filter(event_type="weighing.edited").exists()


def test_the_reason_of_a_correction_of_the_weights_is_in_its_audit(client):
    _as(client, UserProfile.ROLE_OFFICE)
    weighing = WeighingFactory(is_validated=False, source="manual", gross_kg=Decimal("105.000"), tare_kg=Decimal("5.000"),
                               net_kg=Decimal("100.000"))
    assert _patch(client, weighing, {"tare_kg": "15.000", "reason": "  Cassette ricontate allo scarico  "}).status_code == 200
    event = AuditEvent.objects.get(event_type="weighing.edited")
    assert (event.payload["reason"], event.payload["fields"]) == ("Cassette ricontate allo scarico", ["net_kg", "tare_kg"])
    assert _patch(client, weighing, {"tare_kg": "10.000"}).status_code == 200  # the reason is optional
    assert "reason" not in AuditEvent.objects.filter(event_type="weighing.edited").latest("id").payload
    too_long = _patch(client, weighing, {"tare_kg": "12.000", "reason": "x" * 301})
    assert (too_long.status_code, too_long.json().get("code"), too_long.json().get("field")) == (400, "invalid_reason", "reason")


def test_the_validation_answers_its_price_warnings_and_where_the_delivery_queued(client):
    config = AppConfiguration.get_current()
    config.auto_enqueue_validated_weighings = True
    config.save()
    _as(client, UserProfile.ROLE_OFFICE)
    customer = CustomerFactory()
    weighing = WeighingFactory(customer=customer, is_validated=False, source="manual", applied_price_per_kg=Decimal("0.2500"),
                               price_source=Weighing.PRICE_MANUAL)
    body = _post(client, f"/api/v1/weighings/{weighing.id}/validate/").json()
    ticket = QueueTicket.objects.get(weighings=weighing)
    assert body.get("queue") == {"queue_ticket_id": ticket.id, "queue_number": ticket.queue_number, "attached": False,
                                 "event_id": AuditEvent.objects.get(event_type="queue.enqueued", target_id=str(ticket.id)).id}
    assert [warning["code"] for warning in body.get("warnings", [])] == ["manual_price_kept"]


def test_the_replay_of_an_assignment_keeps_its_warnings(client):
    import uuid

    _as(client, UserProfile.ROLE_OFFICE)
    weighing = WeighingFactory(customer=None, is_validated=False, source="manual", applied_price_per_kg=Decimal("0.2500"),
                               price_source=Weighing.PRICE_MANUAL)
    key, body = str(uuid.uuid4()), json.dumps({"customer_id": CustomerFactory().id})
    url = f"/api/v1/weighings/{weighing.id}/assign-customer/"
    first = client.post(url, body, content_type="application/json", headers={"Idempotency-Key": key}).json()
    replay = client.post(url, body, content_type="application/json", headers={"Idempotency-Key": key}).json()
    assert [warning["code"] for warning in first["warnings"]] == ["manual_price_kept"]
    assert replay.get("warnings") == first["warnings"]


def test_weighings_can_be_searched_beyond_the_first_page(client):
    client.force_login(UserFactory(role=UserProfile.ROLE_OFFICE))
    old_customer = CustomerFactory(full_name="Oleificio Antico", customer_number="C9001")
    old = WeighingFactory(customer=old_customer, occurred_at=timezone.now() - timedelta(days=200))
    for _ in range(3):
        WeighingFactory()

    page = client.get("/api/v1/weighings/?page=1&page_size=2").json()
    assert old.id not in [row["id"] for row in page["results"]]

    found = client.get("/api/v1/weighings/?search=Antico&page_size=200").json()["results"]
    assert [row["id"] for row in found] == [old.id]
    assert [row["id"] for row in client.get("/api/v1/weighings/?search=C9001").json()["results"]] == [old.id]


def test_the_forklift_is_refused_an_invalidation_even_of_a_weighing_not_validated(client):
    weighing = WeighingFactory(is_validated=False, validated_at=None)
    _as(client, UserProfile.ROLE_FORKLIFT)

    response = client.post(f"/api/v1/weighings/{weighing.id}/invalidate/")

    assert response.status_code == 403 and response.json()["code"] == "forbidden"
    assert not AuditEvent.objects.filter(event_type="weighing.invalidated").exists()
