"""The last release whose news a person has seen: POST /auth/seen-version/ on the person's own profile
only, never backwards (compared as X.Y.Z numbers), read back in the ``app`` block of /auth/state/."""

import pytest

from oilmill.models import AuditEvent, UserProfile
from oilmill.services import profiles
from oilmill.tests.factories import UserFactory
from oilmill.tests.lock_helpers import interleave
from oilmill.tests.stock_helpers import ROLES, login, post

pytestmark = pytest.mark.django_db

URL = "/api/v1/auth/seen-version/"
STATE = "/api/v1/auth/state/"


def _seen(user):
    return UserProfile.objects.get(user=user).seen_version


def _store(user, version):
    UserProfile.objects.filter(user=user).update(seen_version=version)


@pytest.mark.parametrize("role", ROLES)
def test_every_role_records_the_version_it_has_seen_without_an_audit_event(client, role):
    login(client, role)
    events = AuditEvent.objects.count()

    response = post(client, URL, {"version": "0.6.0"})

    assert response.status_code == 204
    assert response.content == b""
    assert _seen(client.user) == "0.6.0"
    # a preference of the interface, as the notification ones of /me/: no AuditEvent
    assert AuditEvent.objects.count() == events


def test_an_anonymous_caller_is_refused_and_changes_nothing(client):
    someone = UserFactory(role=UserProfile.ROLE_OFFICE)
    _store(someone, "0.5.4")

    response = post(client, URL, {"version": "0.6.0"})

    assert (response.status_code, response.json()["code"]) == (403, "not_authenticated")
    assert set(UserProfile.objects.values_list("seen_version", flat=True)) == {"0.5.4"}


@pytest.mark.parametrize(
    "version",
    [
        "abc",
        "",
        "1.2",
        "1.2.3.4",
        "v1.2.3",
        "1.2.x",
        "1.2.3-rc.1",
        " 1.2.3",
        "1.2.3\n",
        "01.2.3",
        "1.-2.3",
        "١.٢.٣",  # Arabic-Indic digits: int() reads them, the format does not
        "1" * 29 + ".0.0",  # 33 characters, one more than the column
        None,
        123,
        1.2,
        ["1.2.3"],
        {"major": 1},
    ],
)
def test_anything_but_x_y_z_is_refused_and_keeps_the_stored_version(client, version):
    login(client, UserProfile.ROLE_TABLET)
    _store(client.user, "0.5.4")

    response = post(client, URL, {"version": version})

    assert response.status_code == 400
    assert response.json()["code"] == "invalid_version"
    assert response.json()["detail"] == "Versione non valida: usa il formato X.Y.Z."
    assert _seen(client.user) == "0.5.4"


@pytest.mark.parametrize("body", [{}, ["0.6.0"], "0.6.0"])
def test_a_body_without_the_version_is_refused(client, body):
    login(client, UserProfile.ROLE_VIEWER)

    response = post(client, URL, body)

    assert (response.status_code, response.json()["code"]) == (400, "invalid_version")
    assert _seen(client.user) == ""


def test_the_longest_version_the_column_holds_is_recorded(client):
    login(client, UserProfile.ROLE_OFFICE)
    longest = "1" * 28 + ".0.0"  # 32 characters

    assert post(client, URL, {"version": longest}).status_code == 204
    assert _seen(client.user) == longest


@pytest.mark.parametrize(
    "stored, posted, kept",
    [
        ("0.6.1", "0.6.0", "0.6.1"),  # an older one never takes the stored one back
        ("0.6.1", "0.6.1", "0.6.1"),
        ("0.9.0", "0.10.0", "0.10.0"),  # as strings "0.10.0" < "0.9.0"
        ("0.10.0", "0.9.0", "0.10.0"),
        ("0.6.9", "0.6.10", "0.6.10"),
        ("0.99.99", "1.0.0", "1.0.0"),
        ("1.0.0", "0.99.99", "1.0.0"),
        ("", "0.0.0", "0.0.0"),  # never seen any: the first one is recorded
    ],
)
def test_the_stored_version_only_moves_forward_as_numbers(client, stored, posted, kept):
    login(client, UserProfile.ROLE_FORKLIFT)
    _store(client.user, stored)

    response = post(client, URL, {"version": posted})

    assert response.status_code == 204
    assert _seen(client.user) == kept


def test_a_person_records_only_its_own_version(client):
    other = UserFactory(role=UserProfile.ROLE_ADMIN)
    _store(other, "0.5.4")
    login(client, UserProfile.ROLE_SUPERUSER)

    response = post(client, URL, {"version": "0.7.0", "user": other.pk, "username": other.username})

    assert response.status_code == 204
    assert (_seen(client.user), _seen(other)) == ("0.7.0", "0.5.4")


def test_the_state_of_a_signed_in_person_tells_the_version_it_has_seen(client, settings):
    settings.OILMILL_VERSION, settings.OILMILL_COMMIT = "0.6.1", "c45d1fd"
    login(client, UserProfile.ROLE_TABLET)
    assert client.get(STATE).json()["app"] == {"version": "0.6.1", "commit": "c45d1fd", "seen_version": ""}

    post(client, URL, {"version": "0.6.1"})

    assert client.get(STATE).json()["app"]["seen_version"] == "0.6.1"


def test_the_state_of_an_anonymous_caller_keeps_its_keys(client):
    UserFactory(role=UserProfile.ROLE_OFFICE)

    state = client.get(STATE).json()

    assert set(state) == {"authenticated", "has_users", "oidc_enabled", "oidc_allow_local_login"}


@pytest.mark.django_db(transaction=True)
def test_an_older_version_recorded_while_a_newer_one_is_being_recorded_waits_and_keeps_the_newer(monkeypatch):
    """Two tabs of the same person, one at 0.7.0 and a stale one at 0.6.0: the second reads the
    stored version again under the profile's lock, after the first committed."""
    user = UserFactory(role=UserProfile.ROLE_OFFICE)
    _store(user, "0.5.4")
    points = [(profiles, "lock_profile")]
    newer = ("newer", lambda: profiles.record_seen_version(user, "0.7.0"), points)
    older = ("older", lambda: profiles.record_seen_version(user, "0.6.0"), points)

    result = interleave(monkeypatch, newer, older)

    assert not result["errors"], result
    assert result["overlap"] == "follower_waiting", result
    assert result["outcomes"] == {"newer": "ok", "older": "ok"}
    assert _seen(user) == "0.7.0"
