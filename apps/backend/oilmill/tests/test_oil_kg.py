"""F1: oil in kilograms, density and yield % (docs/specs/fase-2-funzioni-competitor.md)."""

import json
from datetime import date
from decimal import Decimal

import pytest
from django.db import connection
from django.db.migrations.executor import MigrationExecutor

from oilmill.models import AppConfiguration, AuditEvent, MillingBatch, QueueTicket, UserProfile
from oilmill.services import oil as oil_service
from oilmill.services import queue as queue_service
from oilmill.tests.factories import MillingBatchFactory, QueueTicketFactory, UserFactory

pytestmark = pytest.mark.django_db

ROLES_200 = (UserProfile.ROLE_SUPERUSER, UserProfile.ROLE_ADMIN, UserProfile.ROLE_OFFICE, UserProfile.ROLE_TABLET)
ROLES_403 = (UserProfile.ROLE_FORKLIFT, UserProfile.ROLE_VIEWER)


def _as(client, role=UserProfile.ROLE_TABLET):
    user = UserFactory(role=role)
    client.force_login(user)
    return user


def _batch(olives="333.50", status=QueueTicket.STATUS_MILLING):
    ticket = QueueTicketFactory(status=status, olives_kg=Decimal(olives))
    return MillingBatchFactory(ticket=ticket)


def _patch(client, batch, payload):
    return client.patch(f"/api/v1/milling-batches/{batch.id}/", json.dumps(payload), content_type="application/json")


def _post(client, url, payload):
    return client.post(url, json.dumps(payload), content_type="application/json")


def _density(value):
    config = AppConfiguration.get_current()
    config.oil_density_kg_per_l = Decimal(value)
    config.save()


# --- conversions -----------------------------------------------------------------------------


def test_litres_give_the_kilos_and_the_yield_and_kilos_give_the_litres(client):
    _as(client)
    batch = _batch()
    response = _patch(client, batch, {"oil_liters": "52.40"})

    assert response.status_code == 200, response.content
    body = response.json()
    assert (body["oil_liters"], body["oil_kg"], body["oil_density_kg_per_l"]) == ("52.40", "48.00", "0.9160")
    assert (body["oil_measured_unit"], body["yield_percent"], body["oil_yield_l_per_kg"]) == ("l", "14.39", "0.157")

    other = _batch()
    body = _patch(client, other, {"oil_kg": "48.00"}).json()
    assert (body["oil_kg"], body["oil_liters"], body["oil_measured_unit"], body["yield_percent"]) == ("48.00", "52.40", "kg", "14.39")
    other.refresh_from_db()
    assert (other.oil_kg, other.oil_liters, other.oil_density_kg_per_l) == (Decimal("48.00"), Decimal("52.40"), Decimal("0.9160"))


def test_the_service_rounds_half_up_to_the_hundredth():
    assert oil_service.normalize(oil_liters=Decimal("41.25"), density=Decimal("0.9160")).oil_kg == Decimal("37.79")  # 37.785
    assert oil_service.normalize(oil_kg=Decimal("37.79"), density=Decimal("0.9160")).oil_liters == Decimal("41.26")  # 41.2555
    assert oil_service.yield_percent(Decimal("15.00"), Decimal("100.00")) == Decimal("15.00")
    assert oil_service.yield_percent(Decimal("0.00"), Decimal("100.00")) is None
    assert oil_service.yield_percent(Decimal("15.00"), Decimal("0")) is None
    with pytest.raises(oil_service.OilError):
        oil_service.normalize(oil_kg=Decimal("1"), oil_liters=Decimal("1"))


@pytest.mark.parametrize(
    "payload",
    [
        {"oil_kg": "48.00", "oil_liters": "52.40"},  # one measured quantity only
        {"oil_kg": "-1"},
        {"oil_liters": "-0.01"},
        {"oil_kg": "abc"},
        {"oil_kg": True},
        {"oil_kg": "NaN"},
        {"oil_kg": "99999999.99"},  # its litres would not fit the column
        {"oil_kg": "1e30"},  # too many digits to quantize: was a 500
        {"oil_liters": "1E+40"},
        {"oil_yield_l_per_kg": "1e30"},
    ],
)
def test_invalid_oil_is_refused_and_nothing_is_written(client, payload):
    _as(client)
    batch = _batch()
    queue_service.record_oil(batch.id, actor=None, oil_liters=Decimal("10.00"))
    events = AuditEvent.objects.filter(event_type="milling.oil_recorded").count()

    assert _patch(client, batch, payload).status_code == 400
    batch.refresh_from_db()
    assert (batch.oil_liters, batch.oil_kg) == (Decimal("10.00"), Decimal("9.16"))
    assert AuditEvent.objects.filter(event_type="milling.oil_recorded").count() == events


def test_zero_means_no_oil_and_clears_every_field(client):
    _as(client)
    batch = _batch()
    _patch(client, batch, {"oil_kg": "48.00"})
    body = _patch(client, batch, {"oil_kg": "0"}).json()

    assert body["oil_liters"] == "0.00"
    assert [body[key] for key in ("oil_kg", "oil_density_kg_per_l", "yield_percent", "oil_yield_l_per_kg")] == [None] * 4
    assert body["oil_measured_unit"] == ""
    # the page's undo of a first entry sends the previous litres (0.00): the same
    _patch(client, batch, {"oil_liters": "52.40"})
    batch.refresh_from_db()
    assert batch.oil_kg == Decimal("48.00")
    _patch(client, batch, {"oil_liters": "0.00"})
    batch.refresh_from_db()
    assert (batch.oil_liters, batch.oil_kg, batch.oil_measured_unit, batch.oil_yield_l_per_kg) == (Decimal("0.00"), None, "", None)


def test_a_density_change_applies_to_the_next_recordings_only(client):
    _as(client)
    first = _batch()
    _patch(client, first, {"oil_liters": "52.40"})
    _density("0.9200")

    second = _batch()
    body = _patch(client, second, {"oil_liters": "52.40"}).json()
    assert (body["oil_kg"], body["oil_density_kg_per_l"]) == ("48.21", "0.9200")  # 48.208
    first.refresh_from_db()
    assert (first.oil_kg, first.oil_density_kg_per_l) == (Decimal("48.00"), Decimal("0.9160"))  # unchanged
    # notes alone never reconvert the recorded oil with the new density
    _patch(client, first, {"notes": "controllato"})
    first.refresh_from_db()
    assert (first.oil_kg, first.oil_density_kg_per_l, first.notes) == (Decimal("48.00"), Decimal("0.9160"), "controllato")


def test_the_legacy_yield_still_gives_the_litres_and_now_the_kilos():
    batch = _batch(olives="500.00")
    queue_service.record_oil(batch.id, actor=None, oil_yield=Decimal("0.150"))
    batch.refresh_from_db()
    assert (batch.oil_liters, batch.oil_kg, batch.oil_measured_unit) == (Decimal("75.00"), Decimal("68.70"), "l")
    assert batch.oil_yield_l_per_kg == Decimal("0.150")


# --- queue transitions ----------------------------------------------------------------------


def test_completing_a_partita_takes_the_oil_in_kilos(client):
    _as(client)
    batch = _batch()
    response = _post(client, f"/api/v1/queue-tickets/{batch.ticket_id}/set-status/", {"status": "completed", "oil_kg": "48"})

    assert response.status_code == 200, response.content
    batch.refresh_from_db()
    assert (batch.oil_kg, batch.oil_liters, batch.oil_measured_unit) == (Decimal("48.00"), Decimal("52.40"), "kg")
    assert batch.completed_at is not None
    event = AuditEvent.objects.get(pk=response.json()["event_id"])
    assert (event.payload["oil_kg"], event.payload["oil_liters"]) == ("48.00", None)
    item = client.get(f"/api/v1/queue-tickets/{batch.ticket_id}/").json()
    assert (item["batch"]["oil_kg"], item["batch"]["yield_percent"]) == ("48.00", "14.39")


def test_completing_with_both_quantities_is_refused_and_the_partita_stays_in_milling(client):
    _as(client)
    batch = _batch()
    url = f"/api/v1/queue-tickets/{batch.ticket_id}/set-status/"
    assert _post(client, url, {"status": "completed", "oil_kg": "48", "oil_liters": "52.4"}).status_code == 400
    assert _post(client, url, {"status": "completed", "oil_kg": "99999999.99"}).status_code == 400  # rolled back
    batch.ticket.refresh_from_db()
    assert batch.ticket.status == QueueTicket.STATUS_MILLING
    batch.refresh_from_db()
    assert batch.completed_at is None and batch.oil_kg is None


def test_advancing_the_queue_takes_the_oil_in_kilos(client):
    _as(client)
    batch = _batch()
    response = _post(client, "/api/v1/queue-tickets/advance-queue/", {"oil_kg": "37.79"})

    assert response.status_code == 200, response.content
    assert response.json()["completed_id"] == batch.ticket_id
    batch.refresh_from_db()
    assert (batch.oil_kg, batch.oil_liters, batch.oil_measured_unit) == (Decimal("37.79"), Decimal("41.26"), "kg")
    assert _post(client, "/api/v1/queue-tickets/advance-queue/", {"oil_kg": "1", "oil_liters": "1"}).status_code == 400


# --- audit, serializers, roles ----------------------------------------------------------------


def test_recording_the_oil_is_audited_with_kilos_litres_density_and_unit(client):
    user = _as(client)
    batch = _batch()
    _patch(client, batch, {"oil_kg": "48.00"})

    event = AuditEvent.objects.get(event_type="milling.oil_recorded")
    assert event.actor == user
    assert event.before == {
        "oil_kg": None, "oil_liters": "0.00", "oil_density_kg_per_l": None, "oil_measured_unit": "",
        "oil_yield_l_per_kg": None, "notes": "",
    }
    assert event.after == {
        "oil_kg": "48.00", "oil_liters": "52.40", "oil_density_kg_per_l": "0.9160", "oil_measured_unit": "kg",
        "oil_yield_l_per_kg": "0.157", "notes": "",
    }
    # movement_ids: the tank movements of a completed T0B milling's oil (none here)
    assert event.payload == {"batch_id": batch.id, "ticket_id": batch.ticket_id, "unit": "kg", "movement_ids": []}


def test_the_batch_api_is_read_only_apart_from_the_oil(client):
    _as(client, UserProfile.ROLE_ADMIN)
    batch = _batch()
    started = MillingBatch.objects.get(pk=batch.pk).started_at
    response = _patch(client, batch, {"oil_kg": "10", "started_at": "2020-01-01T00:00:00Z", "oil_density_kg_per_l": "0.5"})
    assert response.status_code == 200
    batch.refresh_from_db()
    assert batch.started_at == started
    assert batch.oil_density_kg_per_l == Decimal("0.9160")  # the configuration's, not the client's
    assert client.delete(f"/api/v1/milling-batches/{batch.id}/").status_code == 405
    assert _patch(client, batch, {"notes": ["not", "text"]}).status_code == 400


@pytest.mark.parametrize("role", ROLES_200)
def test_queue_operators_record_the_oil(client, role):
    _as(client, role)
    batch = _batch()
    assert client.get(f"/api/v1/milling-batches/{batch.id}/").status_code == 200
    assert _patch(client, batch, {"oil_kg": "48"}).status_code == 200


def test_the_tablet_neither_creates_nor_deletes_a_milling(client):
    # the tablet's queue page records the oil (PATCH); the millings come and go with the partita's moves
    _as(client, UserProfile.ROLE_TABLET)
    batch = _batch()
    events = AuditEvent.objects.count()
    created = _post(client, "/api/v1/milling-batches/", {"ticket": batch.ticket_id, "oil_kg": "48"})
    replaced = client.put(f"/api/v1/milling-batches/{batch.id}/", json.dumps({"oil_kg": "48"}), content_type="application/json")
    deleted = client.delete(f"/api/v1/milling-batches/{batch.id}/")
    assert [created.status_code, replaced.status_code, deleted.status_code] == [405, 405, 405]
    assert list(MillingBatch.objects.values_list("id", "oil_kg")) == [(batch.id, None)]
    assert AuditEvent.objects.count() == events


@pytest.mark.parametrize("role", ROLES_403)
def test_forklift_and_viewer_cannot_see_or_record_the_oil(client, role):
    _as(client, role)
    batch = _batch()
    assert client.get("/api/v1/milling-batches/").status_code == 403
    assert _patch(client, batch, {"oil_kg": "48"}).status_code == 403
    batch.refresh_from_db()
    assert batch.oil_kg is None


def test_anonymous_cannot_record_the_oil(client):
    batch = _batch()
    assert _patch(client, batch, {"oil_kg": "48"}).status_code == 403
    assert client.get(f"/api/v1/milling-batches/{batch.id}/").status_code == 403


# --- settings ---------------------------------------------------------------------------------


def test_administrators_set_the_density_and_the_expected_yield(client):
    _as(client, UserProfile.ROLE_OFFICE)
    url = "/api/v1/app-settings/"
    assert client.get(url).json()["oil_density_kg_per_l"] == "0.9160"
    assert client.patch(url, json.dumps({"oil_density_kg_per_l": "0.9200"}), content_type="application/json").status_code == 403

    _as(client, UserProfile.ROLE_ADMIN)
    response = client.patch(url, json.dumps({"oil_density_kg_per_l": "0.9200", "expected_yield_percent": "14.50"}), content_type="application/json")
    assert response.status_code == 200, response.content
    assert (response.json()["oil_density_kg_per_l"], response.json()["expected_yield_percent"]) == ("0.9200", "14.50")
    for value in ("0.8499", "0.9501", "abc"):
        assert client.patch(url, json.dumps({"oil_density_kg_per_l": value}), content_type="application/json").status_code == 400
    assert client.patch(url, json.dumps({"expected_yield_percent": "100.01"}), content_type="application/json").status_code == 400
    assert client.patch(url, json.dumps({"expected_yield_percent": None}), content_type="application/json").status_code == 200
    config = AppConfiguration.get_current()
    assert (config.oil_density_kg_per_l, config.expected_yield_percent) == (Decimal("0.9200"), None)
    assert "oil_density_kg_per_l" not in client.__class__().get(url).json()  # not in the public branding


# --- migration 0049 -----------------------------------------------------------------------------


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


# --- a partita picked up without oil, the yield out of range ----------------------------------------

from django.utils import timezone  # noqa: E402

from oilmill.models import SianOperation  # noqa: E402
from oilmill.tests import sian_helpers  # noqa: E402


def test_a_partita_picked_up_without_oil_still_gets_its_first_measure_and_its_sian_draft(client, monkeypatch):
    sian_helpers.setup_time(monkeypatch)
    _as(client)
    batch = _batch(status=QueueTicket.STATUS_COMPLETED)
    MillingBatch.objects.filter(pk=batch.pk).update(completed_at=timezone.now(), sian_mode=MillingBatch.SIAN_MODE_T0A)
    queue_service.transition(batch.ticket_id, QueueTicket.STATUS_COLLECTED, actor=None)

    response = _patch(client, batch, {"oil_kg": "48.00"})

    assert response.status_code == 200, response.content
    assert response.json()["oil_kg"] == "48.00"
    assert SianOperation.objects.filter(source_key=f"batch:{batch.id}:T0A", oil_kg=Decimal("48.00")).exists()
    # the oil is locked from then on, as after the pickup
    assert _patch(client, batch, {"oil_kg": "50.00"}).json()["code"] == "oil_locked"


def _yield_bounds(minimum, maximum):
    config = AppConfiguration.get_current()
    config.yield_warning_min_percent = Decimal(minimum)
    config.yield_warning_max_percent = Decimal(maximum)
    config.save()


@pytest.mark.parametrize("oil_kg, warned", [("20.00", True), ("48.00", False), ("120.00", True)])
def test_a_yield_out_of_the_usual_range_is_a_warning_of_the_recording(client, oil_kg, warned):
    _yield_bounds("8.00", "30.00")
    _as(client)
    batch = _batch(olives="333.50")

    body = _patch(client, batch, {"oil_kg": oil_kg}).json()

    batch.refresh_from_db()
    assert batch.oil_kg == Decimal(oil_kg)  # a warning, never a refusal
    expected = [{"code": "yield_out_of_range", "yield_percent": body["yield_percent"], "min_percent": "8.00",
                 "max_percent": "30.00"}] if warned else []
    assert body["warnings"] == expected


def test_completing_with_an_impossible_yield_warns_the_operator(client):
    _yield_bounds("8.00", "30.00")
    _as(client)
    batch = _batch(olives="100.00")

    body = _post(client, f"/api/v1/queue-tickets/{batch.ticket_id}/set-status/", {"status": "completed", "oil_kg": "120.00"}).json()

    assert body["status"] == "completed"
    assert {"code": "yield_out_of_range", "yield_percent": "120.00", "min_percent": "8.00", "max_percent": "30.00"} in body["warnings"]


@pytest.mark.parametrize(("role", "shown"), [(UserProfile.ROLE_TABLET, True), (UserProfile.ROLE_FORKLIFT, True),
                                            (UserProfile.ROLE_VIEWER, False), (UserProfile.ROLE_OFFICE, True)])
def test_the_queue_and_the_intake_read_how_a_delivery_joins_a_partita(client, role, shown):
    _as(client, role)
    body = client.get("/api/v1/app-settings/").json()
    assert body.get("partita_join_mode") == ("same_day" if shown else None)


def test_the_bounds_of_the_yield_warning_never_cross(client):
    _as(client, UserProfile.ROLE_ADMIN)
    url = "/api/v1/app-settings/"
    crossed = client.patch(url, json.dumps({"yield_warning_min_percent": "20.00", "yield_warning_max_percent": "10.00"}),
                           content_type="application/json")
    assert (crossed.status_code, list(crossed.json())) == (400, ["yield_warning_min_percent"])
    assert client.patch(url, json.dumps({"yield_warning_min_percent": "12.00", "yield_warning_max_percent": "12.00"}),
                        content_type="application/json").status_code == 200
    below = client.patch(url, json.dumps({"yield_warning_max_percent": "11.00"}), content_type="application/json")
    assert (below.status_code, list(below.json())) == (400, ["yield_warning_max_percent"])
    config = AppConfiguration.get_current()
    assert (config.yield_warning_min_percent, config.yield_warning_max_percent) == (Decimal("12.00"), Decimal("12.00"))
