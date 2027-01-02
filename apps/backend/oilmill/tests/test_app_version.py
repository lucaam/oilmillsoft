"""The running version (the release's build-args, baked in the image's environment) reaches the signed-in
people through /auth/state/, never the anonymous callers, /healthz or the response headers."""

import pytest

from oilmill.models import UserProfile
from oilmill.tests.stock_helpers import login
from oilmill.tests.test_production_stack import _run

pytestmark = pytest.mark.django_db

ROLES = [choice for choice, _label in UserProfile.ROLE_CHOICES]


@pytest.fixture
def released(settings):
    settings.OILMILL_VERSION = "0.3.1"
    settings.OILMILL_COMMIT = "c45d1fd"


def _headers_telling_the_version(response):
    return [name for name, value in response.headers.items() if "0.3.1" in value or "c45d1fd" in value]


@pytest.mark.parametrize("role", ROLES)
def test_a_signed_in_person_reads_the_running_version(client, released, role):
    response = login(client, role).get("/api/v1/auth/state/")

    assert response.status_code == 200
    assert response.json()["authenticated"] is True
    assert response.json()["app"] == {"version": "0.3.1", "commit": "c45d1fd", "seen_version": ""}
    assert _headers_telling_the_version(response) == []


@pytest.mark.parametrize("path", ["/api/v1/auth/state/", "/healthz", "/"])
def test_anonymous_answers_do_not_tell_the_version(client, released, path):
    response = client.get(path)

    assert response.status_code == 200
    assert "app" not in response.json()
    assert b"0.3.1" not in response.content and b"c45d1fd" not in response.content
    assert _headers_telling_the_version(response) == []


@pytest.mark.parametrize(
    "version,commit,expected",
    [
        ("0.3.1", "c45d1fd", ["0.3.1", "c45d1fd"]),
        # a build without the release's build-args, or with empty ones
        ("", "", ["sviluppo", ""]),
        ("  ", "  ", ["sviluppo", ""]),
    ],
)
def test_the_settings_take_the_version_of_the_image(version, commit, expected):
    # the settings read the environment once, at import: a fresh interpreter
    built = _run(
        """
        import json
        from django.conf import settings
        print(json.dumps([settings.OILMILL_VERSION, settings.OILMILL_COMMIT]))
        """,
        OILMILL_VERSION=version,
        OILMILL_COMMIT=commit,
    )

    assert built == expected
