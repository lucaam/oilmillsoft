"""Step D19a: ingest contract v2, deduplication, PROTECT on customers and tanks."""

import json
from datetime import datetime, timezone
from decimal import Decimal
from io import StringIO

import pytest
from django.core.management import call_command
from django.db import IntegrityError, connection, transaction
from django.db.migrations.executor import MigrationExecutor
from django.db.models import ProtectedError

from oilmill.device_auth import issue_device_token
from oilmill.models import AuditEvent, StorageTank, TankMovement, UserProfile, Weighing
from oilmill.tests.factories import CustomerFactory, UserFactory, WeighingFactory

KEY = "forklift-key-0123456789abcdefgh"
WHEN = datetime(2026, 11, 12, 9, 0, tzinfo=timezone.utc).isoformat()


@pytest.fixture
def device(db):
    return issue_device_token("forklift", KEY, allowed_sources=["forklift.log"], scopes=["ingest"])


def _ingest(client, *records):
    return client.post(
        "/api/v1/weighings/ingest/", json.dumps({"records": list(records)}), content_type="application/json",
        HTTP_AUTHORIZATION=f"Device {KEY}",
    )


def _rec(ref, **fields):
    return {"source": "forklift.log", "source_ref": ref, "occurred_at": WHEN, **fields}


@pytest.mark.django_db
@pytest.mark.parametrize(
    "fields,expected",
    [
        ({"gross_kg": "400", "tare_kg": "22"}, ("400.000", "22.000", "378.000")),
        ({"gross_kg": "400"}, ("400.000", "16.500", "383.500")),  # ceil(400/150) = 3 crates × 5.5
        ({"gross_kg": "400", "box_count": 2}, ("400.000", "11.000", "389.000")),
        ({"gross_kg": "400", "tare_kg": 0}, ("400.000", "0.000", "400.000")),  # explicit 0 = no tare
        ({"gross_kg": "400", "net_kg": "390.5"}, ("400.000", "9.500", "390.500")),
        ({"gross_kg": 412.50000000001, "tare_kg": 0}, ("412.500", "0.000", "412.500")),  # device floats
        ({"net_kg": 412.5, "tare_kg": 22}, ("412.500", "22.000", "390.500")),  # contract v1: net_kg = gross
    ],
)
def test_weights_follow_the_contract(client, device, fields, expected):
    response = _ingest(client, _rec("r-1", **fields))

    assert response.status_code == 201, response.content
    weighing = Weighing.objects.get(source_ref="r-1")
    assert (str(weighing.gross_kg), str(weighing.tare_kg), str(weighing.net_kg)) == expected
    assert weighing.gross_kg - weighing.tare_kg == weighing.net_kg


@pytest.mark.django_db
@pytest.mark.parametrize(
    "fields",
    [
        {"gross_kg": "400", "tare_kg": "20", "net_kg": "390"},  # 400 - 20 != 390
        {"gross_kg": "10", "tare_kg": "11"},
        {"gross_kg": "-1"},
        {"tare_kg": "5"},  # no weight at all
        {"gross_kg": "nan"},
        {"gross_kg": "5000000"},  # its crate count overflowed the column: a 500 forever
        {"gross_kg": "100", "movement_type": -1},
    ],
)
def test_inconsistent_weights_are_rejected(client, device, fields):
    assert _ingest(client, _rec("r-1", **fields)).status_code == 400
    assert not Weighing.objects.exists()


@pytest.mark.django_db
def test_a_retry_is_a_duplicate_and_different_data_is_a_conflict(client, device):
    first = _ingest(client, _rec("r-1", gross_kg="300", tare_kg="11"))
    assert first.status_code == 201

    retry = _ingest(client, _rec("r-1", gross_kg="300", tare_kg="11"), _rec("r-2", gross_kg="200", tare_kg="0"))
    assert retry.status_code == 201
    assert [item["status"] for item in retry.json()["results"]] == ["duplicate", "created"]

    conflict = _ingest(client, _rec("r-1", gross_kg="999", tare_kg="11"))
    assert conflict.status_code == 200  # nothing created
    body = conflict.json()
    assert (body["created"], body["duplicates"], body["conflicts"], body["ignored"]) == (0, 0, 1, 1)
    assert body["results"][0]["status"] == "conflict"

    stored = Weighing.objects.get(source_ref="r-1")
    assert stored.gross_kg == Decimal("300.000")  # never overwritten
    assert Weighing.objects.count() == 2
    event = AuditEvent.objects.get(event_type="weighing.ingest_conflict")
    assert event.target_id == str(stored.pk) and event.actor_type == AuditEvent.ACTOR_DEVICE


@pytest.mark.django_db
def test_devices_must_send_a_reference(client, device):
    record = {"source": "forklift.log", "occurred_at": WHEN, "gross_kg": "100"}
    assert _ingest(client, record).status_code == 400
    assert not Weighing.objects.exists()



@pytest.mark.django_db
def test_the_ingest_refuses_too_many_records_and_a_huge_raw(client, device):
    many = [_rec(f"K54-{index}", gross_kg="100") for index in range(501)]
    refused = _ingest(client, *many)
    assert (refused.status_code, refused.json()["code"], refused.json()["max"]) == (400, "too_many_records", 500)
    huge = _rec("K54-raw", gross_kg="100", raw={"frame": "x" * 16400})
    refused = _ingest(client, _rec("K54-ok", gross_kg="100"), huge)
    assert (refused.status_code, refused.json()["code"], refused.json()["index"]) == (400, "raw_too_large", 1)
    assert not Weighing.objects.exists()
    within = _ingest(client, *many[:500])
    assert (within.status_code, within.json()["created"]) == (201, 500)
    assert _ingest(client, _rec("K54-raw", gross_kg="100", raw={"frame": "x" * 16000})).status_code == 201


@pytest.mark.django_db
def test_the_database_refuses_a_second_weighing_with_the_same_reference():
    WeighingFactory(source="forklift.log", source_ref="r-1")
    with pytest.raises(IntegrityError), transaction.atomic():
        WeighingFactory(source="forklift.log", source_ref="r-1")
    WeighingFactory(source="manual", source_ref="")  # empty references are not unique
    WeighingFactory(source="manual", source_ref="")
    assert Weighing.objects.filter(source="manual").count() == 2


# --- PROTECT ------------------------------------------------------------------------------


@pytest.mark.django_db
def test_customers_with_weighings_and_tanks_with_movements_cannot_be_deleted(client):
    customer = CustomerFactory()
    WeighingFactory(customer=customer)
    with pytest.raises(ProtectedError):
        customer.delete()

    tank = StorageTank.objects.create(code="T9", name="Botte 9", capacity_liters=Decimal("500"))
    TankMovement.objects.create(storage_tank=tank, movement_type=TankMovement.TYPE_LOAD, liters=Decimal("10"))
    client.force_login(UserFactory(role=UserProfile.ROLE_ADMIN))
    assert client.delete(f"/api/v1/storage-tanks/{tank.id}/").status_code == 409
    assert TankMovement.objects.filter(storage_tank=tank).exists()


# --- migrations and the dedupe command ------------------------------------------------------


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


@pytest.mark.django_db
def test_the_dedupe_command_removes_only_safe_copies():
    when = datetime(2026, 11, 1, 8, tzinfo=timezone.utc)
    customer = CustomerFactory()
    kept = WeighingFactory(customer=customer, source="forklift.log", source_ref="ref", occurred_at=when, is_validated=False)
    safe = WeighingFactory(customer=customer, source="forklift.log", source_ref=f"ref#dup-{kept.pk + 100}", occurred_at=when, is_validated=False)
    validated = WeighingFactory(customer=customer, source="forklift.log", source_ref=f"ref#dup-{kept.pk + 200}", occurred_at=when, is_validated=True)
    scale = [  # the old reader: one weighing every 3 s while the load stayed on the platform
        WeighingFactory(customer=None, source="scale_device", source_ref=f"scale:{n}", occurred_at=when.replace(second=n * 3), is_validated=False, raw={"scale_number": "1"})
        for n in range(3)
    ]
    WeighingFactory(customer=None, source="scale_device", source_ref="scale:later", occurred_at=when.replace(minute=30), is_validated=False, raw={"scale_number": "1"})

    report = StringIO()
    call_command("weighing_duplicates", stdout=report)
    assert "3 can be deleted" in report.getvalue() and "1 need a manual decision" in report.getvalue()
    assert Weighing.objects.count() == 7  # a report changes nothing

    call_command("weighing_duplicates", "--resolve", stdout=StringIO())

    remaining = set(Weighing.objects.values_list("pk", flat=True))
    later = Weighing.objects.get(source_ref="scale:later").pk  # 30 minutes later: a new load, kept
    assert remaining == {kept.pk, validated.pk, scale[0].pk, later}
    assert safe.pk not in remaining
    assert AuditEvent.objects.filter(event_type="weighing.duplicate_removed").count() == 3


@pytest.mark.django_db
def test_the_dedupe_command_finds_one_event_under_two_references():
    # e.g. a K54 backup imported over weighings received with the old offset references
    when = datetime(2026, 11, 1, 8, tzinfo=timezone.utc)
    customer = CustomerFactory()
    old = WeighingFactory(customer=customer, source="forklift.log", source_ref="offset:120:abc", occurred_at=when, gross_kg=Decimal("261.000"), is_validated=True)
    new = WeighingFactory(customer=customer, source="forklift.log", source_ref="k54:0123456789abcdef0123", occurred_at=when, gross_kg=Decimal("261.000"), is_validated=False)

    call_command("weighing_duplicates", "--resolve", stdout=StringIO())

    assert list(Weighing.objects.values_list("pk", flat=True)) == [old.pk]  # the validated one stays
    assert not Weighing.objects.filter(pk=new.pk).exists()



@pytest.mark.django_db
def test_the_dedupe_command_never_merges_distinct_identical_deliveries():
    # E20 review: two real manual deliveries (same customer, minute and weight) were merged.
    when = datetime(2026, 11, 1, 8, tzinfo=timezone.utc)
    customer = CustomerFactory()
    manual = [WeighingFactory(customer=customer, source="manual", source_ref="", occurred_at=when, is_validated=False) for _ in range(2)]
    k54 = [WeighingFactory(customer=customer, source="forklift.log", source_ref=f"k54:{n:020d}", occurred_at=when, is_validated=False) for n in range(2)]

    call_command("weighing_duplicates", "--resolve", stdout=StringIO())

    assert Weighing.objects.filter(pk__in=[w.pk for w in manual + k54]).count() == 4
