"""The address suggestions (views.reference.address_suggestions) and their switch: what the office
types goes to Nominatim, a third party, only while OILMILL_ADDRESS_LOOKUP_ENABLED is on."""

import pytest
import requests
from django.core.cache import cache

from oilmill.models import AppConfiguration, UserProfile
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
    calls = type("Calls", (list,), {})()

    class Answer:
        def raise_for_status(self):
            return None

        def json(self):
            return [NOMINATIM_ITEM]

    def get(url, params=None, headers=None, **kwargs):
        calls.append({"url": url, "q": params["q"]})
        headers_sent.append(headers or {})
        return Answer()

    headers_sent = []
    calls.headers = headers_sent

    monkeypatch.setattr(reference.requests, "get", get)
    return calls


@pytest.fixture(autouse=True)
def _free_slot():
    cache.clear()  # the one request per second of Nominatim's policy
    yield
    cache.clear()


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



@pytest.mark.parametrize("role", [UserProfile.ROLE_VIEWER, UserProfile.ROLE_TABLET, UserProfile.ROLE_FORKLIFT])
def test_only_the_staff_ask_the_address_suggestions(client, nominatim, role):
    client.force_login(UserFactory(role=role))
    refused = client.get(URL, {"q": "via roma 12 monopoli"})
    assert (refused.status_code, refused.json()["code"]) == (403, "permission_denied")
    assert list(nominatim) == []
    for staff in (UserProfile.ROLE_OFFICE, UserProfile.ROLE_ADMIN, UserProfile.ROLE_SUPERUSER):
        cache.clear()
        client.force_login(UserFactory(role=staff))
        assert client.get(URL, {"q": "via roma 12 monopoli"}).status_code == 200, staff
    assert len(nominatim) == 3


def test_nominatim_gets_one_request_per_second_and_a_generic_user_agent(office, nominatim, monkeypatch):
    """Nominatim's usage policy: at most 1 request/s and a User-Agent naming the application, never the mill."""
    monkeypatch.setattr(reference, "NOMINATIM_WAIT_SECONDS", 0)
    AppConfiguration.objects.update(mill_name="Frantoio Lorusso")

    first = office.get(URL, {"q": "via roma 12 monopoli"})
    busy = office.get(URL, {"q": "via roma 14 monopoli"})
    cache.delete(reference.NOMINATIM_SLOT)  # a second later
    later = office.get(URL, {"q": "via roma 16 monopoli"})

    assert (first.status_code, later.status_code) == (200, 200)
    assert (busy.status_code, busy.json()["code"], busy["Retry-After"]) == (429, "address_lookup_busy", "1")
    assert [call["q"] for call in nominatim] == ["via roma 12 monopoli", "via roma 16 monopoli"]
    assert {headers["User-Agent"] for headers in nominatim.headers} == {
        "OilMillSoft/1.0 (gestionale on-premise per frantoi oleari)"}


def test_with_redis_down_nominatim_is_never_called_without_its_limit(office, nominatim):
    from django.test import override_settings

    from oilmill.tests.test_login_protection import UNREACHABLE_REDIS

    with override_settings(CACHES=UNREACHABLE_REDIS):
        refused = office.get(URL, {"q": "via roma 12 monopoli"})
    # Nominatim's policy: one request per second, which nobody counts without the shared cache
    assert (refused.status_code, refused.json()["code"]) == (503, "address_lookup_unavailable")
    assert list(nominatim) == []


def test_a_failure_of_nominatim_is_told_not_hidden(office, monkeypatch):
    def unreachable(*args, **kwargs):
        raise requests.ConnectionError("down")

    monkeypatch.setattr(reference.requests, "get", unreachable)
    response = office.get(URL, {"q": "via roma 12 monopoli"})
    assert (response.status_code, response.json()["code"]) == (502, "address_lookup_failed")


def test_an_unknown_province_is_a_404_with_its_code(client):
    response = client.get("/api/v1/istat/provinces/ZZ/")
    assert (response.status_code, response.json()) == (404, {"detail": "Provincia non trovata.", "code": "not_found"})
