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
