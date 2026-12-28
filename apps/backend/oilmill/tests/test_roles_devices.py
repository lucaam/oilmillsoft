"""Security review follow-ups: forklift limits (A2), device users and ingest sources,
user management, public app settings."""

import json
from datetime import datetime, timezone
from decimal import Decimal

import pytest
from django.db.models import ProtectedError
from django.test import override_settings

from oilmill.device_auth import issue_device_token
from oilmill.models import AppConfiguration, AuditEvent, Customer, DeviceToken, UserProfile, Weighing
from oilmill.tests.factories import CustomerFactory, UserFactory, WeighingFactory

pytestmark = pytest.mark.django_db
DEVICE_KEY = "forklift-key-0123456789abcdefgh"


def _json(client, method, url, payload):
    return getattr(client, method)(url, json.dumps(payload), content_type="application/json")


@pytest.fixture
def forklift_client(client):
    client.force_login(UserFactory(role=UserProfile.ROLE_FORKLIFT))
    return client


def _manual_payload(customer, **extra):
    return {"customer_id": customer.id, "occurred_at": "2026-11-12T09:00:00+01:00", "net_kg": "300.000", "tare_kg": "11.000", **extra}


# --- A2: the forklift records weights, prices and validation belong to the office ---------


def test_forklift_cannot_price_a_manual_weighing(forklift_client):
    customer = CustomerFactory()
    assert _json(forklift_client, "post", "/api/v1/weighings/manual/", _manual_payload(customer, applied_price_per_kg="0.01")).status_code == 403

    response = _json(forklift_client, "post", "/api/v1/weighings/manual/", _manual_payload(customer, applied_price_per_kg=None))
    assert response.status_code == 201, response.content
    config = AppConfiguration.get_current()
    assert Weighing.objects.get(pk=response.json()["id"]).applied_price_per_kg == config.non_member_price_per_kg


def test_nobody_creates_an_already_validated_weighing(forklift_client):
    customer = CustomerFactory()
    payload = {"customer_id": customer.id, "source": "manual", "occurred_at": "2026-11-12T09:00:00+01:00", "net_kg": "300.000"}

    priced = _json(forklift_client, "post", "/api/v1/weighings/manual/", {**payload, "applied_price_per_kg": "0.00", "is_validated": True})
    assert priced.status_code == 403

    response = _json(forklift_client, "post", "/api/v1/weighings/manual/",
                     {**payload, "is_validated": True, "validated_at": "2026-11-12T09:05:00+01:00"})
    assert response.status_code == 201, response.content
    weighing = Weighing.objects.get(pk=response.json()["id"])
    assert weighing.is_validated is False and weighing.validated_at is None


def test_forklift_can_only_correct_pending_weighings(forklift_client):
    pending = WeighingFactory(is_validated=False)
    validated = WeighingFactory(is_validated=True)

    assert _json(forklift_client, "patch", f"/api/v1/weighings/{pending.id}/", {"net_kg": "301.000"}).status_code == 200
    assert _json(forklift_client, "patch", f"/api/v1/weighings/{validated.id}/", {"net_kg": "1.000"}).status_code == 403
    validated.refresh_from_db()
    assert validated.net_kg == Decimal("250.000")


def test_forklift_creates_customers_with_a_name_only(forklift_client):
    weighing = WeighingFactory(customer=None, is_validated=False)
    payload = {"create_customer": {
        "first_name": "Nuovo", "last_name": "Conferitore", "is_member": True, "tax_code": "RSSMRA80A01H501U", "mobile": "+393331112222",
    }}

    response = _json(forklift_client, "post", f"/api/v1/weighings/{weighing.id}/assign-customer/", payload)

    assert response.status_code == 200, response.content
    customer = Customer.objects.get(last_name="Conferitore")
    assert customer.is_member is False  # no member price from the forklift
    assert customer.tax_code == "" and customer.mobile == ""


# --- devices --------------------------------------------------------------------------------


def test_device_users_are_not_managed_as_people(client):
    token = issue_device_token("forklift", DEVICE_KEY, allowed_sources=["forklift.log"], scopes=["ingest"])
    client.force_login(UserFactory(role=UserProfile.ROLE_SUPERUSER))
    device_profile = UserProfile.objects.get(user=token.user)

    usernames = [item["username"] for item in client.get("/api/v1/users/").json()]
    assert token.user.username not in usernames
    assert client.delete(f"/api/v1/users/{device_profile.pk}/delete/").status_code == 404
    assert _json(client, "post", f"/api/v1/users/{device_profile.pk}/reset-password/", {"password": "Abcdef123456!"}).status_code == 404
    assert DeviceToken.objects.filter(pk=token.pk).exists()
    person = UserProfile.objects.get(user=UserFactory(role=UserProfile.ROLE_VIEWER))
    assert client.delete(f"/api/v1/users/{person.pk}/delete/").status_code == 204  # same URL works for people


def test_a_revoked_device_stays_revoked_after_a_restart():
    token = issue_device_token("forklift", DEVICE_KEY, allowed_sources=["forklift.log"], scopes=["ingest"])
    DeviceToken.objects.filter(pk=token.pk).update(is_active=False)

    issue_device_token("forklift", DEVICE_KEY, allowed_sources=["forklift.log"], scopes=["ingest"])  # startup

    token.refresh_from_db()
    assert token.is_active is False


def _ingest(client, records, **headers):
    return client.post("/api/v1/weighings/ingest/", json.dumps({"records": records}), content_type="application/json", **headers)


def _record(source="manual-import", ref="m-1", **extra):
    return {"source": source, "source_ref": ref, "occurred_at": datetime(2026, 11, 12, 9, tzinfo=timezone.utc).isoformat(), "net_kg": 412.5, "tare_kg": 22.0, **extra}


def test_sessions_cannot_write_device_sources(client):
    client.force_login(UserFactory(role=UserProfile.ROLE_OFFICE))
    assert _ingest(client, [_record("scale_device", "s-1")]).status_code == 403
    assert _ingest(client, [_record("forklift.log", "f-1")]).status_code == 403
    assert _ingest(client, [_record("manual-import", "m-1")]).status_code == 201
    assert not Weighing.objects.filter(source__in=["scale_device", "forklift.log"]).exists()


def test_ingest_rejects_a_raw_that_is_not_an_object(client):
    issue_device_token("forklift", DEVICE_KEY, allowed_sources=["forklift.log"], scopes=["ingest"])
    response = _ingest(client, [_record("forklift.log", "f-1", raw="not an object")], HTTP_AUTHORIZATION=f"Device {DEVICE_KEY}")
    assert response.status_code == 400  # it was a 500
    assert not Weighing.objects.exists()


# --- user management ----------------------------------------------------------------------


def test_a_failed_user_delete_is_not_audited(client, monkeypatch):
    client.force_login(UserFactory(role=UserProfile.ROLE_SUPERUSER))
    target = UserFactory(role=UserProfile.ROLE_OFFICE)

    def protected(*args, **kwargs):
        raise ProtectedError("referenced", set())

    monkeypatch.setattr(type(target), "delete", protected)
    response = client.delete(f"/api/v1/users/{UserProfile.objects.get(user=target).pk}/delete/")

    assert response.status_code == 409
    assert not AuditEvent.objects.filter(event_type="user.deleted").exists()


def test_a_password_reset_closes_the_users_sockets(client, monkeypatch):
    closed = []
    monkeypatch.setattr("oilmill.views.users.disconnect_user", lambda user_id, **kwargs: closed.append(user_id))
    client.force_login(UserFactory(role=UserProfile.ROLE_SUPERUSER))
    target = UserFactory(role=UserProfile.ROLE_TABLET)

    response = _json(client, "post", f"/api/v1/users/{UserProfile.objects.get(user=target).pk}/reset-password/", {"password": "Nuova-password-2026!"})

    assert response.status_code == 200, response.content
    assert closed == [target.id]


# --- app settings ---------------------------------------------------------------------------


def test_app_settings_are_public_to_read_and_admin_only_to_write(client):
    config = AppConfiguration.get_current()
    config.oidc_enabled = True  # stored flag on, installation kill switch off
    config.save()

    public = client.get("/api/v1/app-settings/")
    assert public.status_code == 200
    assert public.json()["oidc_enabled"] is False
    assert "member_price_per_kg" not in public.json()
    assert _json(client, "patch", "/api/v1/app-settings/", {"mill_name": "Anonimo"}).status_code == 403

    client.force_login(UserFactory(role=UserProfile.ROLE_OFFICE))
    assert _json(client, "patch", "/api/v1/app-settings/", {"mill_name": "Ufficio"}).status_code == 403

    client.force_login(UserFactory(role=UserProfile.ROLE_ADMIN))
    assert _json(client, "patch", "/api/v1/app-settings/", {"mill_name": "Frantoio"}).status_code == 200
    assert AppConfiguration.get_current().mill_name == "Frantoio"
    with override_settings(OIDC_ENABLED=True):
        assert client.get("/api/v1/app-settings/").status_code == 200


def test_admin_actions_on_links_and_devices_are_audited(client, django_user_model):
    from oilmill.models import PublicLink

    root = django_user_model.objects.create_superuser("root", "root@example.com", "Password123!")
    client.force_login(root)
    link = PublicLink.for_weighing(WeighingFactory())
    old_token = link.token

    response = client.post("/admin/oilmill/publiclink/", {"action": "reissue", "_selected_action": [link.pk]})
    assert response.status_code == 302
    link.refresh_from_db()
    assert link.token != old_token
    assert AuditEvent.objects.filter(event_type="public_link.reissued", actor=root, target_id=str(link.pk)).exists()

    token = issue_device_token("forklift", DEVICE_KEY, allowed_sources=["forklift.log"], scopes=["ingest"])
    response = client.post(f"/admin/oilmill/devicetoken/{token.pk}/change/", {"_save": "Salva"})  # is_active unchecked
    assert response.status_code == 302, response.content[:500]
    token.refresh_from_db()
    assert token.is_active is False
    assert AuditEvent.objects.filter(event_type="device.deactivated", actor=root, target_id=str(token.pk)).exists()
