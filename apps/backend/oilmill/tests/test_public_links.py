import json
from datetime import timedelta

import pytest
from django.core.cache import cache
from django.utils import timezone

from oilmill.models import PublicLink, QueueTicket
from oilmill.tests.factories import CustomerFactory, QueueTicketFactory, WeighingFactory

pytestmark = pytest.mark.django_db


@pytest.fixture(autouse=True)
def _clean_cache():
    cache.clear()
    yield
    cache.clear()


def _ticket_with_weighing(status=QueueTicket.STATUS_QUEUED, birth_year=1980):
    customer = CustomerFactory(birth_date=f"{birth_year}-05-04")
    weighing = WeighingFactory(customer=customer)
    ticket = QueueTicketFactory(customer=customer, weighings=[weighing], status=status)
    return ticket, weighing


def test_tokens_are_random_and_stable_per_weighing():
    _, weighing = _ticket_with_weighing()
    first = PublicLink.for_weighing(weighing)
    assert len(first.token) >= 20 and not first.token.isdigit()
    assert PublicLink.for_weighing(weighing).token == first.token


def test_public_queue_exposes_token_links_not_ids(client):
    ticket, weighing = _ticket_with_weighing()
    payload = client.get("/api/v1/public-queue/").json()
    entry = next(item for item in payload["queue"] if item["queue_number"] == ticket.queue_number)
    token = PublicLink.objects.get(weighing=weighing).token
    assert entry["public_token"] == token
    assert entry["public_qr_url"] == f"/api/v1/public/links/{token}/qr/"
    assert f"t={token}" in entry["public_weighing_url"] and f"t={token}" in entry["public_unlock_url"]
    assert "weighing_id" not in json.dumps(payload)


def test_old_id_based_urls_are_gone(client):
    _, weighing = _ticket_with_weighing()
    assert client.get(f"/api/v1/public-weighings/{weighing.id}/").status_code == 404
    assert client.get(f"/api/v1/public-weighings/{weighing.id}/qr/").status_code == 404


def test_link_detail_and_qr(client, settings):
    settings.PUBLIC_BASE_URL = "https://coda.frantoio.example"
    _, weighing = _ticket_with_weighing()
    token = PublicLink.for_weighing(weighing).token
    detail = client.get(f"/api/v1/public/links/{token}/")
    assert detail.status_code == 200
    assert detail.json()["weighing"]["public_unlock_url"] == f"https://coda.frantoio.example/public/unlock?t={token}"
    qr = client.get(f"/api/v1/public/links/{token}/qr/")
    assert qr.status_code == 200 and qr["Content-Type"] == "image/svg+xml"
    assert client.get("/api/v1/public/links/not-a-real-token/").status_code == 404


def test_link_expires_after_pickup_and_can_be_revoked(client):
    ticket, weighing = _ticket_with_weighing(status=QueueTicket.STATUS_COLLECTED)
    link = PublicLink.for_weighing(weighing)
    assert client.get(f"/api/v1/public/links/{link.token}/").status_code == 200
    QueueTicket.objects.filter(pk=ticket.pk).update(updated_at=timezone.now() - timedelta(days=31))
    assert client.get(f"/api/v1/public/links/{link.token}/").status_code == 410

    _, other = _ticket_with_weighing()
    revoked = PublicLink.for_weighing(other)
    PublicLink.objects.filter(pk=revoked.pk).update(revoked_at=timezone.now())
    assert client.get(f"/api/v1/public/links/{revoked.token}/").status_code == 410


def test_unlock_reveals_the_name_and_locks_after_repeated_failures(client):
    _, weighing = _ticket_with_weighing(birth_year=1975)
    url = f"/api/v1/public/links/{PublicLink.for_weighing(weighing).token}/unlock/"

    def attempt(year):
        return client.post(url, json.dumps({"birth_year": year}), content_type="application/json")

    ok = attempt(1975)
    assert ok.status_code == 200 and ok.json()["unlocked_name"] == weighing.customer.full_name
    for year in range(1980, 1985):
        assert attempt(year).status_code == 403
    cache.clear()  # the lockout lives in the database: a restart (cache reset) keeps it
    assert attempt(1975).status_code == 429  # locked even with the right year


def test_unlock_lockout_expires_and_a_success_resets_it(client):
    _, weighing = _ticket_with_weighing(birth_year=1975)
    link = PublicLink.for_weighing(weighing)
    url = f"/api/v1/public/links/{link.token}/unlock/"

    def attempt(year):
        return client.post(url, json.dumps({"birth_year": year}), content_type="application/json")

    for year in range(1980, 1985):
        attempt(year)
    PublicLink.objects.filter(pk=link.pk).update(unlock_locked_until=timezone.now() - timedelta(seconds=1))

    assert attempt(1975).status_code == 200
    link.refresh_from_db()
    assert (link.unlock_failures, link.unlock_locked_until) == (0, None)


def test_too_many_wrong_answers_disable_the_unlock_until_the_link_is_reissued(client):
    _, weighing = _ticket_with_weighing(birth_year=1975)
    link = PublicLink.for_weighing(weighing)
    PublicLink.objects.filter(pk=link.pk).update(unlock_failures=15)
    url = f"/api/v1/public/links/{link.token}/unlock/"

    response = client.post(url, json.dumps({"birth_year": 1975}), content_type="application/json")
    assert response.status_code == 429 and "ufficio" in response.json()["detail"]

    link.refresh_from_db()
    old_token = link.token
    link.reissue()
    assert link.token != old_token
    assert client.post(url, json.dumps({"birth_year": 1975}), content_type="application/json").status_code == 404  # old QR dead
    new_url = f"/api/v1/public/links/{link.token}/unlock/"
    assert client.post(new_url, json.dumps({"birth_year": 1975}), content_type="application/json").status_code == 200
