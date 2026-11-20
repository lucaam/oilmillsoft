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
    assert f"t={token}" in entry["public_weighing_url"]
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


def _unlock(client, token, birth_date):
    return client.post(f"/api/v1/public/links/{token}/unlock/", json.dumps({"birth_date": birth_date}), content_type="application/json")


def test_unlock_reveals_the_name_and_locks_after_repeated_failures(client):
    _, weighing = _ticket_with_weighing(birth_year=1975)  # born 1975-05-04
    token = PublicLink.for_weighing(weighing).token

    ok = _unlock(client, token, "1975-05-04")
    assert ok.status_code == 200 and ok.json()["unlocked_name"] == weighing.customer.full_name
    for day in range(10, 15):
        assert _unlock(client, token, f"1975-05-{day}").status_code == 403
    cache.clear()  # the lockout lives in the database: a restart (cache reset) keeps it
    assert _unlock(client, token, "1975-05-04").status_code == 429  # locked even with the right date


def test_the_year_alone_no_longer_unlocks(client):
    # The token is shown as a QR code on the public TV: the year could be guessed in a few tries.
    _, weighing = _ticket_with_weighing(birth_year=1975)
    token = PublicLink.for_weighing(weighing).token
    response = client.post(f"/api/v1/public/links/{token}/unlock/", json.dumps({"birth_year": 1975}), content_type="application/json")
    assert response.status_code == 400
    assert _unlock(client, token, "04/05/1975").status_code == 400  # ISO dates only


def test_unlock_lockout_expires_and_a_success_does_not_restart_the_attempts(client):
    """The counters are shared with the portal's PIN: a correct date leaves them as they are (as a
    correct PIN does), so the attempts after it still lead to the next lockout."""
    _, weighing = _ticket_with_weighing(birth_year=1975)
    link = PublicLink.for_weighing(weighing)

    for day in range(10, 15):
        _unlock(client, link.token, f"1975-05-{day}")
    PublicLink.objects.filter(pk=link.pk).update(unlock_locked_until=timezone.now() - timedelta(seconds=1))

    assert _unlock(client, link.token, "1975-05-04").status_code == 200
    link.refresh_from_db()
    assert link.unlock_failures == 5
    assert [_unlock(client, link.token, f"1975-05-{day}").status_code for day in range(15, 20)] == [403] * 5  # the 10th locks
    assert _unlock(client, link.token, "1975-05-04").status_code == 429


def test_too_many_wrong_answers_disable_the_unlock_until_the_office_reissues_the_link(client):
    from oilmill.models import AuditEvent, UserProfile
    from oilmill.tests.factories import UserFactory

    _, weighing = _ticket_with_weighing(birth_year=1975)
    link = PublicLink.for_weighing(weighing)
    PublicLink.objects.filter(pk=link.pk).update(unlock_failures=15)
    old_token = link.token

    response = _unlock(client, old_token, "1975-05-04")
    assert response.status_code == 429 and "ufficio" in response.json()["detail"]

    client.force_login(UserFactory(role=UserProfile.ROLE_FORKLIFT))
    assert client.post(f"/api/v1/weighings/{weighing.id}/reissue-public-link/").status_code == 403
    client.force_login(UserFactory(role=UserProfile.ROLE_OFFICE))
    reissued = client.post(f"/api/v1/weighings/{weighing.id}/reissue-public-link/")
    assert reissued.status_code == 200
    link.refresh_from_db()
    assert link.token != old_token and f"t={link.token}" in reissued.json()["public_weighing_url"]
    assert AuditEvent.objects.filter(event_type="public_link.reissued", target_id=str(link.pk)).exists()

    client.logout()
    assert _unlock(client, old_token, "1975-05-04").status_code == 404  # the old QR is dead
    assert _unlock(client, link.token, "1975-05-04").status_code == 200


def test_the_tv_payload_has_no_unlock_links(client):
    _ticket_with_weighing()
    entry = client.get("/api/v1/public-queue/").json()["queue"][0]
    assert "public_unlock_url" not in entry and entry["public_token"]