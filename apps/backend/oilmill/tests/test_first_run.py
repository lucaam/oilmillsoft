"""First run of a fresh installation: the login page offers to create the first superuser.

The devices' service users exist from the first start (ensure_device_tokens), so "no users"
means no account of a person; the creation needs the setup code printed at startup.
"""

import json
from io import StringIO

import pytest
from django.contrib.auth import get_user_model
from django.core.cache import cache
from django.core.management import call_command

from oilmill.device_auth import issue_device_token
from oilmill.models import AuditEvent, UserProfile
from oilmill.services.accounts import first_run_setup_code, people, setup_code_matches
from oilmill.tests.factories import UserFactory

pytestmark = pytest.mark.django_db

User = get_user_model()


@pytest.fixture(autouse=True)
def fresh_installation():
    cache.clear()  # login throttle buckets
    # what every start creates before anybody can log in
    issue_device_token("scale", "s" * 32, allowed_sources=["scale_device"])
    issue_device_token("forklift", "f" * 32, allowed_sources=["forklift.log"])


def _bootstrap(client, **payload):
    body = {"username": "titolare", "password": "Frantoio-2026!", "first_name": "Anna", "last_name": "Rossi", **payload}
    return client.post("/api/v1/auth/bootstrap-first-user/", json.dumps(body), content_type="application/json")


def test_device_service_users_do_not_hide_the_first_run(client):
    assert User.objects.exists()
    assert not people().exists()
    assert client.get("/api/v1/auth/state/").json()["has_users"] is False


def test_the_first_superuser_needs_the_setup_code(client):
    assert _bootstrap(client).status_code == 403
    assert _bootstrap(client, setup_code="0000-0000-0000").status_code == 403
    assert not people().exists()

    # typed from the log: case, spaces and dashes do not matter
    response = _bootstrap(client, setup_code=first_run_setup_code().lower().replace("-", " "))
    assert response.status_code == 201
    user = User.objects.get(username="titolare")
    assert user.is_superuser and user.is_staff
    assert user.profile.role == UserProfile.ROLE_SUPERUSER
    state = client.get("/api/v1/auth/state/").json()
    assert state["authenticated"] is True  # logged in right away
    assert state["has_users"] is True
    assert AuditEvent.objects.filter(event_type="user.created", actor=user).exists()


def test_once_a_person_has_an_account_the_first_run_is_closed(client):
    UserFactory(role=UserProfile.ROLE_OFFICE)
    assert client.get("/api/v1/auth/state/").json()["has_users"] is True
    assert _bootstrap(client, setup_code=first_run_setup_code()).status_code == 403
    assert not User.objects.filter(username="titolare").exists()


def test_a_weak_password_is_refused(client):
    response = _bootstrap(client, setup_code=first_run_setup_code(), password="123")
    assert response.status_code == 400
    assert not people().exists()


def test_the_startup_command_prints_the_code_only_while_nobody_has_an_account():
    out = StringIO()
    call_command("first_run_setup", stdout=out)
    assert first_run_setup_code() in out.getvalue()

    UserFactory(role=UserProfile.ROLE_ADMIN)
    out = StringIO()
    call_command("first_run_setup", stdout=out)
    assert out.getvalue() == ""


def test_the_setup_code_belongs_to_the_installation(settings):
    code = first_run_setup_code()
    assert setup_code_matches(code.replace("-", ""))
    assert not setup_code_matches("")
    settings.SECRET_KEY = "another-installation-" + "x" * 40
    assert first_run_setup_code() != code
    assert not setup_code_matches(code)


def test_every_new_account_starts_with_its_roles_notifications(client):
    # the first-run superuser
    assert _bootstrap(client, setup_code=first_run_setup_code()).status_code == 201
    assert User.objects.get(username="titolare").profile.notification_preferences == [
        "customer.created", "customer.updated", "weighing.created", "weighing.updated", "queue.created", "queue.updated",
        # the office's own events (wave E, WP-NOT §7.3)
        "credit.overdue", "payment.recorded", "pickup.open_balance", "oil_correction.requested", "oil_correction.decided",
        "oil_correction.reminder", "compliance.override", "reconciliation.digest", "sian.due",
        "portal.locked",  # a receipt link locked by wrong attempts (wave E integration)
        "oil_correction.threshold_crossed",  # a correction across the fascicolo threshold (domain review A3)
        "haccp.document_expired", "haccp.document_expiring",  # the HACCP documents (WG-H, wave G)
        "booking.requested",  # a booking waiting for the office's confirmation (WH-B, wave H)
    ]
    # an account made by user management, with a role
    response = client.post(
        "/api/v1/users/",
        json.dumps({"username": "banco", "password": "Frantoio-2026!", "role": "tablet"}),
        content_type="application/json",
    )
    assert response.status_code == 201, response.content
    assert User.objects.get(username="banco").profile.notification_preferences == [
        "customer.created", "weighing.created", "weighing.updated", "queue.created", "queue.updated",  # "Partita 12 in coda", "pronta"
    ]
    # an account made from the shell (createsuperuser)
    shell = User.objects.create_superuser("cli", "cli@example.com", "Frantoio-2026!")
    assert "weighing.created" in shell.profile.notification_preferences


def test_a_non_ascii_setup_code_is_refused_not_a_server_error(client):
    assert _bootstrap(client, setup_code="é-ü-ß").status_code == 403
    assert not setup_code_matches("éééé")


def test_ensure_user_keeps_a_deliberate_all_off_choice():
    from oilmill.services.accounts import ensure_user

    user = ensure_user("ufficio1", UserProfile.ROLE_OFFICE, "Frantoio-2026!")
    assert UserProfile.objects.get(user=user).notification_preferences  # a new account: the role's defaults
    UserProfile.objects.filter(user=user).update(notification_preferences=[])
    ensure_user("ufficio1", UserProfile.ROLE_OFFICE, "Frantoio-2026!")
    assert UserProfile.objects.get(user=user).notification_preferences == []


def test_every_refused_first_run_has_its_code(client):
    wrong_code = _bootstrap(client, setup_code="0000-0000-0000")
    missing = _bootstrap(client, setup_code=first_run_setup_code(), username="")
    weak = _bootstrap(client, setup_code=first_run_setup_code(), password="12345678")
    assert [(r.status_code, r.json()["code"]) for r in (wrong_code, missing, weak)] == [
        (403, "invalid_setup_code"), (400, "credentials_required"), (400, "invalid_password")]
    assert _bootstrap(client, setup_code=first_run_setup_code()).status_code == 201
    closed = _bootstrap(client, setup_code=first_run_setup_code(), username="secondo")
    assert (closed.status_code, closed.json()["code"]) == (403, "bootstrap_closed")
