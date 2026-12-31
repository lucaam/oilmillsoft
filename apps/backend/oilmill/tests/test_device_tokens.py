import json
from datetime import datetime, timezone

import pytest
from django.core.management import call_command

from oilmill.device_auth import issue_device_token
from oilmill.models import Customer, DeviceToken, ScaleConfiguration, UserProfile, Weighing
from oilmill.tests.factories import CustomerFactory, UserFactory

pytestmark = pytest.mark.django_db
SCALE_KEY = "scale-key-0123456789abcdefghij"
FORKLIFT_KEY = "forklift-key-0123456789abcdefgh"
INGEST_URL = "/api/v1/weighings/ingest/"


@pytest.fixture
def devices():
    scale = issue_device_token("scale", SCALE_KEY, allowed_sources=["scale_device"], scopes=["ingest", "scale_config"])
    forklift = issue_device_token("forklift", FORKLIFT_KEY, allowed_sources=["forklift.log"], scopes=["ingest"])
    return scale, forklift


def _record(source, ref, customer_code=None):
    record = {"source": source, "source_ref": ref, "occurred_at": datetime(2026, 11, 12, 9, 0, tzinfo=timezone.utc).isoformat(), "net_kg": 412.5, "tare_kg": 22.0}
    if customer_code:
        record["customer_code"] = customer_code
    return record


def _ingest(client, records, key=None):
    headers = {"HTTP_AUTHORIZATION": f"Device {key}"} if key else {}
    return client.post(INGEST_URL, json.dumps({"records": records}), content_type="application/json", **headers)


def test_anonymous_ingest_is_rejected(client):
    # Audit S2: anyone on the LAN could create billable weighings.
    assert _ingest(client, [_record("scale_device", "s-1")]).status_code in (401, 403)
    assert Weighing.objects.count() == 0


def test_device_ingests_its_own_source(client, devices):
    assert _ingest(client, [_record("forklift.log", "f-1")], key=FORKLIFT_KEY).status_code == 201
    assert Weighing.objects.filter(source="forklift.log").count() == 1
    devices[1].refresh_from_db()
    assert devices[1].last_used_at is not None  # heartbeat


def test_device_cannot_write_another_source(client, devices):
    assert _ingest(client, [_record("scale_device", "s-1")], key=FORKLIFT_KEY).status_code == 403
    assert Weighing.objects.count() == 0


@pytest.mark.parametrize("role", [UserProfile.ROLE_TABLET, UserProfile.ROLE_VIEWER])
def test_a_session_outside_intake_sends_no_weighing(client, role):
    client.force_login(UserFactory(role=role))
    refused = _ingest(client, [_record("manual-import", "m-1")])
    assert (refused.status_code, refused.json()) == (403, {"detail": "Permessi insufficienti per acquisire pesate.",
                                                           "code": "permission_denied"})
    assert Weighing.objects.count() == 0


@pytest.mark.parametrize("role", [UserProfile.ROLE_FORKLIFT, UserProfile.ROLE_ADMIN])
def test_an_intake_session_sends_weighings(client, role):
    client.force_login(UserFactory(role=role))
    sent = _ingest(client, [_record("manual-import", "m-1")])
    assert (sent.status_code, sent.json()["created"]) == (201, 1)
    assert list(Weighing.objects.values_list("source", "source_ref")) == [("manual-import", "m-1")]


def test_a_device_without_the_ingest_scope_sends_no_weighing(client):
    issue_device_token("gateway", "gateway-key-0123456789abcdefgh", allowed_sources=["forklift.log"], scopes=["plant"])
    refused = _ingest(client, [_record("forklift.log", "f-1")], key="gateway-key-0123456789abcdefgh")
    assert (refused.status_code, refused.json()["code"]) == (403, "permission_denied")
    assert Weighing.objects.count() == 0


def test_wrong_or_disabled_token_is_rejected(client, devices):
    assert _ingest(client, [_record("forklift.log", "f-1")], key="forklift-key-wrong-0123456789").status_code == 401
    DeviceToken.objects.filter(name="forklift").update(is_active=False)
    assert _ingest(client, [_record("forklift.log", "f-2")], key=FORKLIFT_KEY).status_code == 401


def test_unknown_customer_code_does_not_create_placeholder_customers(client, devices):
    known = CustomerFactory(customer_number="C0042")
    response = _ingest(client, [_record("forklift.log", "f-1", "C0042"), _record("forklift.log", "f-2", "99999")], key=FORKLIFT_KEY)
    assert response.status_code == 201
    assert not Customer.objects.filter(customer_number="99999").exists()
    assert Weighing.objects.get(source_ref="f-1").customer == known
    unassigned = Weighing.objects.get(source_ref="f-2")
    assert unassigned.customer is None
    assert unassigned.raw["unmatched_customer_code"] == "99999"


def test_scale_config_is_readable_only_by_the_scale_device_or_superusers(client, devices):
    ScaleConfiguration.get_current()
    assert client.get("/api/v1/admin/scale-config/").status_code in (401, 403)
    assert client.get("/api/v1/admin/scale-config/", HTTP_AUTHORIZATION=f"Device {FORKLIFT_KEY}").status_code == 403
    assert client.get("/api/v1/admin/scale-config/", HTTP_AUTHORIZATION=f"Device {SCALE_KEY}").status_code == 200
    assert client.patch("/api/v1/admin/scale-config/", json.dumps({"scale_port": 1}), content_type="application/json", HTTP_AUTHORIZATION=f"Device {SCALE_KEY}").status_code == 403
    client.force_login(UserFactory(role=UserProfile.ROLE_SUPERUSER))
    assert client.get("/api/v1/admin/scale-config/").status_code == 200


def test_device_users_cannot_log_in_with_a_password(client, devices):
    user = devices[0].user
    assert not user.has_usable_password()


def test_ensure_device_tokens_from_env_is_idempotent(monkeypatch):
    monkeypatch.setenv("OILMILL_SCALE_DEVICE_TOKEN", SCALE_KEY)
    monkeypatch.delenv("OILMILL_FORKLIFT_DEVICE_TOKEN", raising=False)
    call_command("ensure_device_tokens")
    call_command("ensure_device_tokens")
    assert list(DeviceToken.objects.values_list("name", flat=True)) == ["scale"]
    token = DeviceToken.objects.get(name="scale")
    assert token.key_hash != SCALE_KEY and token.key_prefix == SCALE_KEY[:8]


def test_staff_session_can_still_ingest_for_scripts(client):
    client.force_login(UserFactory(role=UserProfile.ROLE_OFFICE))
    assert _ingest(client, [_record("manual-import", "m-1")]).status_code == 201


def test_development_device_keys_are_refused_with_debug_off(monkeypatch, settings):
    from django.core.management.base import CommandError

    settings.DEBUG = False
    monkeypatch.setenv("OILMILL_FORKLIFT_DEVICE_TOKEN", "dev-forklift-token-0123456789abcdef")
    monkeypatch.delenv("OILMILL_SCALE_DEVICE_TOKEN", raising=False)
    with pytest.raises(CommandError, match="development key"):
        call_command("ensure_device_tokens")
    assert not DeviceToken.objects.filter(name="forklift").exists()

    settings.DEBUG = True  # development stack: accepted
    call_command("ensure_device_tokens")
    assert DeviceToken.objects.filter(name="forklift", is_active=True).exists()


def test_devices_ping_and_the_dashboard_shows_which_ones_are_silent(client, devices):
    from datetime import timedelta

    from django.utils import timezone

    scale, forklift = devices
    assert client.post("/api/v1/devices/heartbeat/").status_code in (401, 403)  # devices only
    assert client.post("/api/v1/devices/heartbeat/", HTTP_AUTHORIZATION=f"Device {SCALE_KEY}").status_code == 204
    DeviceToken.objects.filter(pk=forklift.pk).update(last_used_at=timezone.now() - timedelta(hours=2))

    client.force_login(UserFactory(role=UserProfile.ROLE_OFFICE))
    listed = {item["name"]: item for item in client.get("/api/v1/dashboard/summary/").json()["devices"]}

    assert listed["scale"]["stale"] is False and listed["scale"]["minutes_since_last_seen"] == 0
    assert listed["forklift"]["stale"] is True and listed["forklift"]["minutes_since_last_seen"] >= 120


def _scale_ingest(client, ref):
    return _ingest(client, [_record("scale_device", ref)], key=SCALE_KEY)


@pytest.mark.parametrize("unset", [False, True])
def test_an_empty_variable_revokes_the_device_and_a_key_brings_it_back(client, monkeypatch, unset):
    from oilmill.models import AuditEvent

    monkeypatch.setenv("OILMILL_SCALE_DEVICE_TOKEN", SCALE_KEY)
    call_command("ensure_device_tokens")
    assert _scale_ingest(client, "s-1").status_code == 201

    # .env.example: "empty = device off". It used to leave the issued key valid.
    if unset:
        monkeypatch.delenv("OILMILL_SCALE_DEVICE_TOKEN")
    else:
        monkeypatch.setenv("OILMILL_SCALE_DEVICE_TOKEN", "")
    call_command("ensure_device_tokens")
    call_command("ensure_device_tokens")  # idempotent: one revocation
    token = DeviceToken.objects.get(name="scale")
    assert (token.is_active, token.key_prefix, token.key_hash) == (False, "", "")
    assert _scale_ingest(client, "s-2").status_code == 401
    assert AuditEvent.objects.filter(event_type="device.deactivated", target_id=str(token.pk), actor__isnull=True).count() == 1
    client.force_login(UserFactory(role=UserProfile.ROLE_OFFICE))
    listed = {item["name"]: item for item in client.get("/api/v1/dashboard/summary/").json()["devices"]}
    assert listed["scale"]["is_active"] is False and listed["scale"]["stale"] is False  # off, not "silent"
    client.logout()

    monkeypatch.setenv("OILMILL_SCALE_DEVICE_TOKEN", SCALE_KEY)
    call_command("ensure_device_tokens")
    assert _scale_ingest(client, "s-3").status_code == 201
    assert AuditEvent.objects.filter(event_type="device.activated", target_id=str(token.pk)).count() == 1


def test_a_device_switched_off_in_the_admin_stays_off_with_its_variable_set(client, monkeypatch):
    monkeypatch.setenv("OILMILL_SCALE_DEVICE_TOKEN", SCALE_KEY)
    call_command("ensure_device_tokens")
    DeviceToken.objects.filter(name="scale").update(is_active=False)  # Django admin
    call_command("ensure_device_tokens")
    assert DeviceToken.objects.get(name="scale").is_active is False
    assert _scale_ingest(client, "s-1").status_code == 401


def test_the_plant_gateway_gets_no_token_until_its_endpoint_exists(monkeypatch):
    monkeypatch.setenv("OILMILL_PLANT_DEVICE_TOKEN", "plant-key-0123456789abcdefghij")
    call_command("ensure_device_tokens")
    assert not DeviceToken.objects.filter(name="plant").exists()  # never listed as a silent device

    issue_device_token("plant", "plant-key-0123456789abcdefghij", scopes=["plant"])  # issued before
    call_command("ensure_device_tokens")
    assert DeviceToken.objects.get(name="plant").is_active is False


@pytest.mark.parametrize("role", [UserProfile.ROLE_ADMIN, UserProfile.ROLE_OFFICE, UserProfile.ROLE_TABLET])
def test_the_scale_config_is_a_superusers_only_among_the_people(client, role):
    config = ScaleConfiguration.get_current()
    port = config.scale_port
    client.force_login(UserFactory(role=role))
    assert client.get("/api/v1/admin/scale-config/").status_code == 403
    assert client.patch("/api/v1/admin/scale-config/", json.dumps({"scale_port": 4001}), content_type="application/json").status_code == 403
    assert ScaleConfiguration.get_current().scale_port == port

    client.force_login(UserFactory(role=UserProfile.ROLE_SUPERUSER))
    assert client.patch("/api/v1/admin/scale-config/", json.dumps({"scale_port": 4001}), content_type="application/json").status_code == 200
    assert ScaleConfiguration.get_current().scale_port == 4001


def test_a_change_of_the_scale_configuration_is_audited_by_field_name(client):
    ScaleConfiguration.get_current()
    superuser = UserFactory(role=UserProfile.ROLE_SUPERUSER)
    client.force_login(superuser)

    changed = client.patch("/api/v1/admin/scale-config/", json.dumps({"scale_port": 9100}), content_type="application/json")
    unchanged = client.patch("/api/v1/admin/scale-config/", json.dumps({"scale_port": 9100}), content_type="application/json")

    assert (changed.status_code, unchanged.status_code) == (200, 200)
    from oilmill.models import AuditEvent

    [event] = AuditEvent.objects.filter(event_type="scale_config.changed")
    assert (event.actor, event.payload) == (superuser, {"fields": ["scale_port"]})
