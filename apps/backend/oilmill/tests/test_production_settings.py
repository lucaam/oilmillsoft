import json

import pytest
from django.core.cache import cache
from django.core.files.uploadedfile import SimpleUploadedFile

from oilmill.models import AppConfiguration, UserProfile
from oilmill.tests.factories import UserFactory

pytestmark = pytest.mark.django_db

PNG_1PX = (
    b"\x89PNG\r\n\x1a\n\x00\x00\x00\rIHDR\x00\x00\x00\x01\x00\x00\x00\x01\x08\x02\x00\x00\x00\x90wS\xde"
    b"\x00\x00\x00\x0cIDATx\x9cc\xf8\x0f\x00\x00\x01\x01\x00\x05\x18\xd8N\x00\x00\x00\x00IEND\xaeB`\x82"
)


@pytest.fixture
def superuser_client(client):
    client.force_login(UserFactory(role=UserProfile.ROLE_SUPERUSER))
    return client


def _patch_settings(client, payload):
    return client.patch("/api/v1/app-settings/", json.dumps(payload), content_type="application/json")


def test_secrets_are_write_only_and_blank_keeps_the_stored_value(superuser_client):
    assert _patch_settings(superuser_client, {"notification_smtp_password": "s3cret!", "oidc_client_secret": "cid"}).status_code == 200
    data = superuser_client.get("/api/v1/app-settings/").json()
    for field in ("notification_smtp_password", "oidc_client_secret", "oidc_sync_auth_token", "notification_sms_auth_token"):
        assert field not in data
    assert data["notification_smtp_password_is_set"] is True
    assert data["notification_sms_auth_token_is_set"] is False

    # the UI sends '' for untouched secret fields
    assert _patch_settings(superuser_client, {"notification_smtp_password": "", "notification_smtp_host": "smtp.example.com"}).status_code == 200
    config = AppConfiguration.get_current()
    assert config.notification_smtp_password == "s3cret!"
    assert config.notification_smtp_host == "smtp.example.com"


@pytest.mark.parametrize(
    "name,content,expected",
    [
        ("logo.png", PNG_1PX, 200),
        ("logo.svg", b'<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>', 400),
        ("logo.png", b"<html><script>alert(1)</script></html>", 400),  # disguised HTML
    ],
)
def test_logo_upload_accepts_only_raster_images(settings, tmp_path, name, content, expected):
    from rest_framework.test import APIClient

    settings.MEDIA_ROOT = tmp_path
    api = APIClient()
    api.force_authenticate(UserFactory(role=UserProfile.ROLE_SUPERUSER))
    upload = SimpleUploadedFile(name, content, content_type="image/png")
    response = api.patch("/api/v1/app-settings/", {"mill_logo": upload}, format="multipart")
    assert response.status_code == expected


def test_login_is_throttled(client, monkeypatch):
    from oilmill.throttling import LoginRateThrottle

    cache.clear()
    monkeypatch.setattr(LoginRateThrottle, "rate", "3/min", raising=False)
    statuses = [
        client.post("/api/v1/auth/login/", json.dumps({"username": "nobody", "password": "wrong-pass"}), content_type="application/json").status_code
        for _ in range(4)
    ]
    assert statuses[:3] == [401, 401, 401]
    assert statuses[3] == 429
    cache.clear()


def test_public_unlock_is_throttled(client, monkeypatch):
    from oilmill.models import PublicLink
    from oilmill.tests.factories import WeighingFactory
    from oilmill.throttling import PublicUnlockRateThrottle

    cache.clear()
    monkeypatch.setattr(PublicUnlockRateThrottle, "rate", "2/min", raising=False)
    token = PublicLink.for_weighing(WeighingFactory()).token
    payload = json.dumps({"birth_date": "1980-01-01"})
    url = f"/api/v1/public/links/{token}/unlock/"
    statuses = [client.post(url, payload, content_type="application/json").status_code for _ in range(3)]
    assert statuses[2] == 429
    cache.clear()


def test_sso_only_policy_is_enforced_server_side_with_superuser_break_glass(client, settings):
    settings.OIDC_ENABLED = True
    config = AppConfiguration.get_current()
    config.oidc_enabled = True
    config.oidc_allow_local_login = False
    config.save()
    office = UserFactory(role=UserProfile.ROLE_OFFICE)
    boss = UserFactory(role=UserProfile.ROLE_SUPERUSER)

    def login(user):
        return client.post("/api/v1/auth/login/", json.dumps({"username": user.username, "password": "Password123!"}), content_type="application/json")

    assert login(office).status_code == 403
    assert login(boss).status_code == 200


def test_weak_passwords_are_rejected_when_creating_users(superuser_client):
    response = superuser_client.post(
        "/api/v1/users/", json.dumps({"username": "weak", "password": "12345678", "role": "office"}), content_type="application/json"
    )
    assert response.status_code == 400


def test_public_links_use_public_base_url_when_configured(client, settings):
    from django.test import RequestFactory

    from oilmill.public_payloads import public_absolute_url

    settings.ALLOWED_HOSTS = ["*"]
    request = RequestFactory().get("/", HTTP_HOST="backend:8010")
    assert public_absolute_url(request, "/public/unlock?ticket_id=1").startswith("http://backend:8010/")
    settings.PUBLIC_BASE_URL = "https://coda.frantoio.example"
    assert public_absolute_url(request, "/public/unlock?ticket_id=1") == "https://coda.frantoio.example/public/unlock?ticket_id=1"


def test_forwarded_host_is_used_behind_the_proxy(settings):
    from django.test import RequestFactory

    from oilmill.public_payloads import public_absolute_url

    settings.USE_X_FORWARDED_HOST = True
    settings.ALLOWED_HOSTS = ["*"]
    request = RequestFactory().get("/", HTTP_HOST="backend:8010", HTTP_X_FORWARDED_HOST="localhost:5176")
    assert public_absolute_url(request, "/public/weighing").startswith("http://localhost:5176/")


def test_push_payload_contains_no_personal_data(monkeypatch):
    sent = []
    monkeypatch.setenv("OILMILL_VAPID_PRIVATE_KEY", "test-key")
    import pywebpush

    monkeypatch.setattr(pywebpush, "webpush", lambda **kwargs: sent.append(kwargs["data"]))
    from oilmill.models import PushSubscription
    from oilmill.push_notifications import send_push_event

    PushSubscription.objects.create(user=UserFactory(), endpoint="https://push.example.com/x", p256dh="k", auth="a")
    send_push_event({"event": "customer.created", "id": 7, "full_name": "Mario Rossi", "tax_code": "RSSMRA80A01H501U", "customer_number": "C0001"})

    assert len(sent) == 1
    assert "Mario Rossi" not in sent[0] and "RSSMRA80A01H501U" not in sent[0]
    assert json.loads(sent[0])["data"] == {"event": "customer.created", "id": 7}
