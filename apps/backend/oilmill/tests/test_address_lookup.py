"""The address suggestions (views.reference.address_suggestions) and their switch: what the office
types goes to Nominatim, a third party, only while OILMILL_ADDRESS_LOOKUP_ENABLED is on."""

import pytest

from oilmill.models import UserProfile
from oilmill.tests.factories import UserFactory
from oilmill.views import reference

pytestmark = pytest.mark.django_db
URL = "/api/v1/address/suggestions/"
NOMINATIM_ITEM = {
    "display_name": "Via Roma, 12, 70043 Monopoli, Bari, Puglia, Italia",
    "address": {"road": "Via Roma", "house_number": "12", "town": "Monopoli", "postcode": "70043"},
}


@pytest.fixture
def nominatim(monkeypatch):
    calls = []

    class Answer:
        def raise_for_status(self):
            return None

        def json(self):
            return [NOMINATIM_ITEM]

    def get(url, params=None, **kwargs):
        calls.append({"url": url, "q": params["q"]})
        return Answer()

    monkeypatch.setattr(reference.requests, "get", get)
    return calls


@pytest.fixture
def office(client):
    client.force_login(UserFactory(role=UserProfile.ROLE_OFFICE))
    return client


def test_the_suggestions_come_from_nominatim_by_default(office, nominatim):
    response = office.get(URL, {"q": "via roma 12 monopoli"})
    assert response.status_code == 200
    (suggestion,) = response.json()
    assert (suggestion["street_type"], suggestion["street_name"], suggestion["street_number"]) == ("Via", "Roma", "12")
    assert (suggestion["city"], suggestion["postal_code"]) == ("Monopoli", "70043")
    assert nominatim == [{"url": "https://nominatim.openstreetmap.org/search", "q": "via roma 12 monopoli"}]


@pytest.mark.parametrize("query", ["via roma 12 monopoli", ""])
def test_switched_off_nothing_typed_leaves_the_server(office, nominatim, settings, query):
    settings.ADDRESS_LOOKUP_ENABLED = False
    response = office.get(URL, {"q": query})
    assert response.status_code == 404
    assert response.json()["code"] == "address_lookup_disabled"  # the UI hides the suggestions
    assert nominatim == []


def test_short_queries_never_reach_nominatim(office, nominatim):
    assert office.get(URL, {"q": "via"}).json() == []
    assert nominatim == []


@pytest.mark.parametrize("enabled", [True, False])
def test_anonymous_callers_are_refused_before_the_switch(client, nominatim, settings, enabled):
    settings.ADDRESS_LOOKUP_ENABLED = enabled
    assert client.get(URL, {"q": "via roma 12 monopoli"}).status_code in (401, 403)
    assert nominatim == []
