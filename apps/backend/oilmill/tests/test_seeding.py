import pytest
from django.core.management import call_command
from django.core.management.base import CommandError

from oilmill.models import Customer, MillingBatch, QueueTicket, StorageTank, TankMovement, UserProfile, Weighing
from oilmill.seeding import E2E_FILLER_CUSTOMERS, E2E_USERS, seed_e2e
from oilmill.tests.factories import CustomerFactory, UserFactory

pytestmark = pytest.mark.django_db


def _assert_e2e_dataset():
    assert Customer.objects.count() == 5 + E2E_FILLER_CUSTOMERS
    assert Customer.objects.count() > 25, "must exceed one API page to expose pagination bugs"
    assert Weighing.objects.count() == 8
    assert Weighing.objects.filter(customer__isnull=True).count() == 1
    assert Weighing.objects.filter(is_validated=False).count() == 2
    statuses = sorted(QueueTicket.objects.values_list("status", flat=True))
    assert statuses == sorted(["queued", "milling", "completed", "collected"])
    completed = QueueTicket.objects.get(status=QueueTicket.STATUS_COMPLETED)
    assert completed.batch.completed_at is not None
    assert completed.batch.oil_liters > 0
    assert MillingBatch.objects.get(ticket__status=QueueTicket.STATUS_MILLING).completed_at is None
    # two validated deliveries of the same customer not yet queued -> queue suggestion
    assert Weighing.objects.filter(is_validated=True, queue_ticket__isnull=True, customer__customer_number="C0001").count() == 2
    assert StorageTank.objects.count() == 2
    assert TankMovement.objects.filter(milling_batch=completed.batch).count() == 1
    roles = dict(UserProfile.objects.filter(user__username__startswith="e2e.").values_list("user__username", "role"))
    assert roles == dict(E2E_USERS)


def test_seed_e2e_builds_deterministic_dataset_and_is_repeatable():
    CustomerFactory.create_batch(3)  # pre-existing data is wiped
    seed_e2e(password="Secret123!")
    _assert_e2e_dataset()
    seed_e2e(password="Secret123!")
    _assert_e2e_dataset()


def test_seed_e2e_users_can_log_in_with_the_seed_password(client):
    seed_e2e(password="Secret123!")
    response = client.post("/api/v1/auth/login/", {"username": "e2e.office", "password": "Secret123!"}, content_type="application/json")
    assert response.status_code == 200


def test_seed_e2e_command_refuses_to_wipe_without_explicit_consent(monkeypatch):
    monkeypatch.delenv("OILMILL_ALLOW_SEED_WIPE", raising=False)
    CustomerFactory()
    with pytest.raises(CommandError):
        call_command("seed_e2e")
    assert Customer.objects.count() == 1  # untouched
    call_command("seed_e2e", "--yes-wipe-data")
    _assert_e2e_dataset()


def test_ensure_superuser_creates_admin_capable_superuser_and_keeps_password_unless_reset():
    call_command("ensure_superuser", username="boss", password="First123!")
    profile = UserProfile.objects.get(user__username="boss")
    assert profile.role == UserProfile.ROLE_SUPERUSER
    assert profile.user.is_superuser and profile.user.is_staff

    call_command("ensure_superuser", username="boss", password="Second123!")
    profile.user.refresh_from_db()
    assert profile.user.check_password("First123!")

    call_command("ensure_superuser", username="boss", password="Second123!", reset_password=True)
    profile.user.refresh_from_db()
    assert profile.user.check_password("Second123!")


def test_ensure_superuser_requires_credentials(monkeypatch):
    monkeypatch.delenv("OILMILL_SUPERUSER_USERNAME", raising=False)
    monkeypatch.delenv("OILMILL_SUPERUSER_PASSWORD", raising=False)
    with pytest.raises(CommandError):
        call_command("ensure_superuser")


def test_debug_seed_endpoints_require_superuser(client, settings):
    settings.ENABLE_DEBUG_ENDPOINTS = True
    viewer = UserFactory(role=UserProfile.ROLE_ADMIN)
    client.force_login(viewer)
    response = client.post("/api/v1/debug/seed-test-data/")
    assert response.status_code == 403
    response = client.post("/api/v1/debug/reset-production-clean/")
    assert response.status_code == 403


def test_debug_reset_production_clean_wipes_operational_data(client, settings):
    settings.ENABLE_DEBUG_ENDPOINTS = True
    seed_e2e()
    superuser = UserFactory(role=UserProfile.ROLE_SUPERUSER)
    client.force_login(superuser)
    response = client.post("/api/v1/debug/reset-production-clean/")
    assert response.status_code == 200
    assert Customer.objects.count() == 0
    assert Weighing.objects.count() == 0
    assert QueueTicket.objects.count() == 0


def test_debug_endpoints_are_hidden_unless_enabled(client, settings):
    settings.ENABLE_DEBUG_ENDPOINTS = False
    seed_e2e()
    client.force_login(UserFactory(role=UserProfile.ROLE_SUPERUSER))
    for url in ("/api/v1/debug/reset-production-clean/", "/api/v1/debug/seed-test-data/", "/api/v1/debug/reset-and-seed/"):
        assert client.post(url).status_code == 404
    assert Customer.objects.count() > 0  # nothing wiped


def test_auth_state_exposes_debug_flag_to_the_ui(client, settings):
    client.force_login(UserFactory(role=UserProfile.ROLE_SUPERUSER))
    settings.ENABLE_DEBUG_ENDPOINTS = False
    assert client.get("/api/v1/auth/state/").json()["user"]["debug_endpoints_enabled"] is False
    settings.ENABLE_DEBUG_ENDPOINTS = True
    assert client.get("/api/v1/auth/state/").json()["user"]["debug_endpoints_enabled"] is True


def test_legacy_reset_and_seed_works_for_superusers(client, settings, monkeypatch):
    # It used to crash with a 500 (a DRF view called another @api_view with a DRF Request).
    settings.ENABLE_DEBUG_ENDPOINTS = True
    monkeypatch.setattr("oilmill.views.debug_admin.seed_extended", lambda actor=None: {"status": "seed_complete"})
    client.force_login(UserFactory(role=UserProfile.ROLE_SUPERUSER))
    for url in ("/api/v1/debug/reset-and-seed/", "/api/v1/debug/seed-test-data/"):
        response = client.post(url)
        assert response.status_code == 200
        assert response.json()["status"] == "seed_complete"


def test_ensure_superuser_does_not_label_the_account_as_e2e():
    call_command("ensure_superuser", username="owner", password="Owner123!")
    user = UserProfile.objects.get(user__username="owner").user
    assert (user.first_name, user.last_name) == ("", "")
