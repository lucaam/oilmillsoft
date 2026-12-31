"""The anonymous reads of the public endpoints are throttled per client IP (oilmill.throttling); the
sessions and the endpoints with a throttle of their own are not counted there."""

import pytest
from django.core.cache import cache
from rest_framework.throttling import SimpleRateThrottle

from oilmill.models import UserProfile
from oilmill.tests.factories import UserFactory

pytestmark = pytest.mark.django_db

PUBLIC_READS = ("/api/v1/public-queue/", "/api/v1/istat/provinces/", "/api/v1/app-settings/")


@pytest.fixture
def two_a_minute(monkeypatch):
    cache.clear()  # the throttle buckets live in the cache
    monkeypatch.setitem(SimpleRateThrottle.THROTTLE_RATES, "public_read", "2/min")
    yield
    cache.clear()


@pytest.mark.parametrize("url", PUBLIC_READS)
def test_an_anonymous_client_reading_too_fast_gets_a_429(client, two_a_minute, url):
    assert [client.get(url).status_code for _ in range(2)] == [200, 200]
    refused = client.get(url)
    assert refused.status_code == 429
    assert refused.json()["code"] == "throttled" and int(refused["Retry-After"]) > 0


def test_the_public_reads_share_the_bucket_of_the_client_ip(client, two_a_minute):
    assert client.get("/api/v1/public-queue/").status_code == 200
    assert client.get("/api/v1/istat/provinces/").status_code == 200
    assert client.get("/api/v1/app-settings/").status_code == 429
    assert client.get("/api/v1/app-settings/", REMOTE_ADDR="10.0.0.9").status_code == 200  # another device


def test_a_session_is_not_throttled_by_the_public_reads(client, two_a_minute):
    client.force_login(UserFactory(role=UserProfile.ROLE_OFFICE))
    assert {client.get("/api/v1/public-queue/").status_code for _ in range(4)} == {200}


@pytest.mark.parametrize("suffix", ["", "qr/"])
def test_the_tv_pages_count_a_forged_or_gone_token_in_the_public_reads(client, two_a_minute, suffix):
    from oilmill.models import QueueTicket
    from oilmill.services import portal
    from oilmill.tests.factories import QueueTicketFactory, WeighingFactory

    weighing = WeighingFactory()
    ticket = QueueTicketFactory(customer=weighing.customer, weighings=[weighing], status=QueueTicket.STATUS_COLLECTED)
    gone = portal.display_tokens([ticket])[ticket.id]
    assert client.get(f"/api/v1/public/partite/{ticket.id}:forged/{suffix}").status_code == 404
    assert client.get(f"/api/v1/public/partite/{gone}/{suffix}").status_code == 410
    # the third request of the minute is over the limit whatever its token
    refused = client.get(f"/api/v1/public/partite/{ticket.id}:forged/{suffix}")
    assert (refused.status_code, refused.json()["code"]) == (429, "throttled")


# Cloudflare -> Traefik -> nginx -> backend: each proxy appends the address it received the request from
CHAIN = "203.0.113.7, 162.158.1.1, 10.42.0.9"  # the client, the Cloudflare edge, the Traefik pod


@pytest.fixture
def proxies(settings):
    def count(number):
        settings.REST_FRAMEWORK = {**settings.REST_FRAMEWORK, "NUM_PROXIES": number}  # DRF reloads its settings

    return count


@pytest.mark.parametrize(("number", "forwarded", "ip"), [
    (3, CHAIN, "203.0.113.7"),  # one proxy more for the CDN in front: the client
    (2, CHAIN, "162.158.1.1"),  # one too few: every client behind that edge shares an IP
    (3, "203.0.113.66, " + CHAIN, "203.0.113.7"),  # what the client writes itself is never read
    # fewer entries than NUM_PROXIES (a proxy skipped): DRF reads the first one, which the client may have
    # written; never set more proxies than the ones really in front
    (3, "198.51.100.1, 10.42.0.9", "198.51.100.1"),
    (3, None, "10.42.0.20"),  # no header: REMOTE_ADDR
    (0, CHAIN, "10.42.0.20"),  # no proxy trusted: REMOTE_ADDR, the header ignored
])
def test_the_client_ip_is_the_one_the_proxies_in_front_name(proxies, number, forwarded, ip):
    from django.test import RequestFactory

    from oilmill.throttling import client_ip

    proxies(number)
    headers = {"HTTP_X_FORWARDED_FOR": forwarded} if forwarded else {}
    assert client_ip(RequestFactory().get("/", REMOTE_ADDR="10.42.0.20", **headers)) == ip


def test_two_clients_behind_the_same_edge_have_their_own_bucket(client, two_a_minute, proxies):
    proxies(3)
    first, second = CHAIN, "198.51.100.23, 162.158.1.1, 10.42.0.9"
    assert [client.get("/api/v1/public-queue/", HTTP_X_FORWARDED_FOR=first).status_code for _ in range(3)] == [200, 200, 429]
    assert client.get("/api/v1/public-queue/", HTTP_X_FORWARDED_FOR=second).status_code == 200
