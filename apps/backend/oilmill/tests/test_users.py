"""User management (/api/v1/users/): who manages which accounts, and what a refused request leaves."""

import json

import pytest
from django.contrib.auth import get_user_model

from oilmill.models import AuditEvent, UserProfile
from oilmill.tests.factories import UserFactory
from oilmill.tests.stock_helpers import login

pytestmark = pytest.mark.django_db
R = UserProfile
User = get_user_model()
URL = "/api/v1/users/"
NEW_PASSWORD = "Nuova-password-2026!"


def _json(client, method, url, body):
    return getattr(client, method)(url, json.dumps(body), content_type="application/json")


def _attempts(client, target):
    """Every write of the API on ``target`` (a UserProfile), and the list and a creation."""
    return {
        "list": client.get(URL),
        "create": _json(client, "post", URL, {"username": "nuovo", "password": NEW_PASSWORD, "role": "office"}),
        "role": _json(client, "patch", f"{URL}{target.pk}/update-role/", {"role": "viewer"}),
        "reset": _json(client, "post", f"{URL}{target.pk}/reset-password/", {"password": NEW_PASSWORD}),
        "delete": client.delete(f"{URL}{target.pk}/delete/"),
    }


@pytest.mark.parametrize("role", [R.ROLE_OFFICE, R.ROLE_TABLET, R.ROLE_FORKLIFT, R.ROLE_VIEWER, None])
def test_only_the_admins_reach_the_user_management_and_a_refusal_changes_nothing(client, role):
    target = UserFactory(role=R.ROLE_OFFICE).profile
    password = target.user.password
    login(client, role)

    statuses = {name: response.status_code for name, response in _attempts(client, target).items()}

    assert statuses == dict.fromkeys(("list", "create", "role", "reset", "delete"), 403)
    target.refresh_from_db()
    target.user.refresh_from_db()
    assert (target.role, target.user.password, User.objects.filter(username="nuovo").exists()) == (
        R.ROLE_OFFICE, password, False)
    assert not AuditEvent.objects.filter(event_type__startswith="user.").exists()


@pytest.mark.parametrize("role", [R.ROLE_SUPERUSER, R.ROLE_ADMIN])
def test_the_admins_manage_the_accounts_of_people(client, role):
    target = UserFactory(role=R.ROLE_OFFICE).profile
    login(client, role)

    responses = _attempts(client, target)

    assert {name: response.status_code for name, response in responses.items()} == {
        "list": 200, "create": 201, "role": 200, "reset": 200, "delete": 204}
    assert target.user.username in {row["username"] for row in responses["list"].json()}
    assert not User.objects.filter(pk=target.user_id).exists()
    assert User.objects.get(username="nuovo").profile.role == R.ROLE_OFFICE
    assert set(AuditEvent.objects.values_list("event_type", flat=True)) == {
        "user.created", "user.role_changed", "user.password_reset", "user.deleted"}


def test_an_admin_never_touches_a_superuser_account_and_the_refusal_changes_nothing(client):
    target = UserFactory(role=R.ROLE_SUPERUSER).profile
    UserFactory(role=R.ROLE_SUPERUSER)  # not the last one
    password = target.user.password
    login(client, R.ROLE_ADMIN)

    responses = _attempts(client, target)

    assert {name: responses[name].status_code for name in ("role", "reset", "delete")} == dict.fromkeys(
        ("role", "reset", "delete"), 403)
    deactivated = _json(client, "patch", f"{URL}{target.pk}/update-role/", {"is_active": False})
    assert deactivated.status_code == 403
    target.refresh_from_db()
    target.user.refresh_from_db()
    assert (target.role, target.user.is_active, target.user.password) == (R.ROLE_SUPERUSER, True, password)
    assert not AuditEvent.objects.filter(event_type__in=("user.role_changed", "user.active_changed",
                                                         "user.password_reset", "user.deleted")).exists()


def test_only_a_superuser_gives_the_superuser_role(client):
    office = UserFactory(role=R.ROLE_OFFICE).profile
    login(client, R.ROLE_ADMIN)

    created = _json(client, "post", URL, {"username": "capo", "password": NEW_PASSWORD, "role": "superuser"})
    promoted = _json(client, "patch", f"{URL}{office.pk}/update-role/", {"role": "superuser"})

    assert (created.status_code, promoted.status_code) == (403, 403)
    office.refresh_from_db()
    assert (office.role, User.objects.filter(username="capo").exists()) == (R.ROLE_OFFICE, False)

    login(client, R.ROLE_SUPERUSER)
    assert _json(client, "patch", f"{URL}{office.pk}/update-role/", {"role": "superuser"}).status_code == 200
    office.refresh_from_db()
    office.user.refresh_from_db()
    assert (office.role, office.user.is_superuser, office.user.is_staff) == (R.ROLE_SUPERUSER, True, True)


def test_a_superuser_manages_another_superuser(client):
    target = UserFactory(role=R.ROLE_SUPERUSER).profile
    login(client, R.ROLE_SUPERUSER)

    assert _json(client, "post", f"{URL}{target.pk}/reset-password/", {"password": NEW_PASSWORD}).status_code == 200
    assert _json(client, "patch", f"{URL}{target.pk}/update-role/", {"role": "admin"}).status_code == 200
    target.refresh_from_db()
    assert target.role == R.ROLE_ADMIN


def test_every_refusal_of_the_user_management_has_its_code(client):
    login(client, R.ROLE_SUPERUSER)
    me = client.user.profile
    other = UserFactory(role=R.ROLE_OFFICE).profile
    UserFactory(role=R.ROLE_OFFICE, username="preso")

    answers = {
        "not_found": _json(client, "patch", f"{URL}999999/update-role/", {"role": "viewer"}),
        "username_taken": _json(client, "post", URL, {"username": "preso", "password": NEW_PASSWORD}),
        "invalid_role": _json(client, "patch", f"{URL}{other.pk}/update-role/", {"role": "capo"}),
        "own_account": _json(client, "patch", f"{URL}{me.pk}/update-role/", {"role": "viewer"}),
        "own_account_delete": client.delete(f"{URL}{me.pk}/delete/"),
        "invalid_password": _json(client, "post", f"{URL}{other.pk}/reset-password/", {"password": "123"}),
    }

    assert {name: (response.status_code, response.json()["code"]) for name, response in answers.items()} == {
        "not_found": (404, "not_found"), "username_taken": (409, "username_taken"), "invalid_role": (400, "invalid_role"),
        "own_account": (400, "own_account"), "own_account_delete": (400, "own_account"),
        "invalid_password": (400, "invalid_password"),
    }
    assert other.user.check_password(NEW_PASSWORD) is False
