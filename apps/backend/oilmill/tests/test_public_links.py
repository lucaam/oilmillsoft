import json
from datetime import timedelta

import pytest
from django.core.cache import cache
from django.utils import timezone

from oilmill.models import AuditEvent, PublicLink, QueueTicket, UserProfile
from oilmill.services import receipts
from oilmill.tests.factories import CustomerFactory, QueueTicketFactory, UserFactory, WeighingFactory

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
    token = entry["public_token"]
    assert entry["public_qr_url"] == f"/api/v1/public/partite/{token}/qr/"
    assert entry["public_weighing_url"].endswith(f"/public/partita?t={token}")
    assert "weighing_id" not in json.dumps(payload)
    assert not PublicLink.objects.exists()  # the TV never makes a receipt's link


def test_the_tv_qr_is_not_the_receipts_and_cannot_lock_its_pin(client):
    office = UserFactory(role=UserProfile.ROLE_OFFICE)
    ticket, weighing = _ticket_with_weighing()
    printed = receipts.print_receipt(weighing.pk, actor=office)
    queue = client.get("/api/v1/public-queue/").json()["queue"]
    tv = next(item for item in queue if item["id"] == ticket.id)
    assert tv["public_token"] != printed.token and printed.token not in json.dumps(queue)

    page = client.get(f"/api/v1/public/partite/{tv['public_token']}/")
    assert page.status_code == 200, page.content
    body = page.json()
    assert sorted(body) == ["branding", "customer", "partita"]
    eta = body["partita"].pop("eta")
    assert eta is None or sorted(eta) == ["estimated_end_at", "estimated_start_at", "estimated_wait_minutes"]
    assert body["partita"] == {"queue_number": ticket.queue_number, "campaign": ticket.campaign.label, "status": "queued",
                               "olives_kg": str(QueueTicket.objects.get(pk=ticket.pk).olives_kg)}
    assert body["customer"] == {"customer_number": weighing.customer.customer_number, "masked": "M*** R***"}
    assert page["Cache-Control"] == "no-store"
    assert "Rossi" not in json.dumps(body)
    for _ in range(5):
        wrong = client.post(f"/api/v1/public/links/{tv['public_token']}/pin/", {"pin": "000000"}, content_type="application/json")
        assert (wrong.status_code, wrong.json()["code"]) == (404, "not_found")
    assert _unlock(client, tv["public_token"], "1980-05-04").status_code == 404
    link = PublicLink.objects.get(weighing=weighing)
    assert (link.unlock_failures, link.unlock_locked_until) == (0, None)
    qr = client.get(tv["public_qr_url"])
    assert qr.status_code == 200 and qr["Content-Type"] == "image/svg+xml"


def test_a_tv_token_is_not_guessable_and_ends_with_the_pickup(client):
    ticket, _weighing = _ticket_with_weighing()
    other, _ = _ticket_with_weighing()
    token = next(item for item in client.get("/api/v1/public-queue/").json()["queue"] if item["id"] == ticket.id)["public_token"]
    signature = token.split(":", 1)[1]
    for forged in (f"{other.id}:{signature}", f"{ticket.id}:{signature[:-2]}xx", str(ticket.id), "nope"):
        refused = client.get(f"/api/v1/public/partite/{forged}/")
        assert (refused.status_code, refused.json()["code"]) == (404, "not_found"), forged
    QueueTicket.objects.filter(pk=ticket.pk).update(status=QueueTicket.STATUS_COLLECTED)
    gone = client.get(f"/api/v1/public/partite/{token}/")
    assert (gone.status_code, gone.json()["code"]) == (410, "link_gone")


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
    for url in ("/api/v1/public/links/not-a-real-token/", "/api/v1/public/links/not-a-real-token/qr/"):
        missing = client.get(url)
        assert (missing.status_code, missing.json()) == (404, {"detail": "Link non trovato.", "code": "not_found"})


def test_link_expires_after_pickup_and_can_be_revoked(client):
    ticket, weighing = _ticket_with_weighing(status=QueueTicket.STATUS_COLLECTED)
    link = PublicLink.for_weighing(weighing)
    assert client.get(f"/api/v1/public/links/{link.token}/").status_code == 200
    QueueTicket.objects.filter(pk=ticket.pk).update(updated_at=timezone.now() - timedelta(days=31))
    expired = client.get(f"/api/v1/public/links/{link.token}/")
    assert (expired.status_code, expired.json()) == (410, {"detail": "Link scaduto o revocato.", "code": "link_gone"})

    _, other = _ticket_with_weighing()
    revoked = PublicLink.for_weighing(other)
    PublicLink.objects.filter(pk=revoked.pk).update(revoked_at=timezone.now())
    for url in (f"/api/v1/public/links/{revoked.token}/", f"/api/v1/public/links/{revoked.token}/qr/"):
        assert (client.get(url).status_code, client.get(url).json()["code"]) == (410, "link_gone")
    assert _unlock(client, revoked.token, "1980-05-04").json()["code"] == "link_gone"


def _unlock(client, token, birth_date):
    return client.post(f"/api/v1/public/links/{token}/unlock/", json.dumps({"birth_date": birth_date}), content_type="application/json")


def test_unlock_reveals_the_name_and_locks_after_repeated_failures(client):
    _, weighing = _ticket_with_weighing(birth_year=1975)  # born 1975-05-04
    token = PublicLink.for_weighing(weighing).token

    ok = _unlock(client, token, "1975-05-04")
    assert ok.status_code == 200 and ok.json()["unlocked_name"] == weighing.customer.full_name
    for day in range(10, 15):
        wrong = _unlock(client, token, f"1975-05-{day}")
        assert (wrong.status_code, wrong.json()) == (403, {"detail": "Data di nascita non corrisponde.", "code": "birth_date_mismatch"})
    cache.clear()  # the lockout lives in the database: a restart (cache reset) keeps it
    locked = _unlock(client, token, "1975-05-04")  # locked even with the right date
    assert (locked.status_code, locked.json()["code"], "disabled" in locked.json()) == (429, "too_many_attempts", False)


def test_a_successful_unlock_is_audited_with_ids_only(client):
    _, weighing = _ticket_with_weighing(birth_year=1975)  # born 1975-05-04
    token = PublicLink.for_weighing(weighing).token
    assert _unlock(client, token, "1975-05-04").status_code == 200
    event = AuditEvent.objects.get(event_type="public.unlock")
    assert (event.actor_id, event.target_type, event.target_id) == (None, "weighing", str(weighing.id))
    assert {key: value for key, value in event.payload.items() if key != "client"} == {
        "weighing_id": weighing.id, "customer_number": weighing.customer.customer_number}


def test_the_year_alone_no_longer_unlocks(client):
    # The token is shown as a QR code on the public TV: the year could be guessed in a few tries.
    _, weighing = _ticket_with_weighing(birth_year=1975)
    token = PublicLink.for_weighing(weighing).token
    response = client.post(f"/api/v1/public/links/{token}/unlock/", json.dumps({"birth_year": 1975}), content_type="application/json")
    assert (response.status_code, response.json()["code"], response.json()["field"]) == (400, "invalid_date", "birth_date")
    assert _unlock(client, token, "04/05/1975").json()["code"] == "invalid_date"  # ISO dates only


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
    assert (response.status_code, response.json()["code"], response.json()["disabled"]) == (429, "too_many_attempts", True)
    assert "ufficio" in response.json()["detail"]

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


@pytest.mark.parametrize("customer", ["none", "no_birth_date"])
def test_the_unlock_of_a_weighing_without_a_birth_date_to_check_is_a_404(client, customer):
    weighing = WeighingFactory(customer=None if customer == "none" else CustomerFactory(birth_date=None))
    link = PublicLink.for_weighing(weighing)
    response = _unlock(client, link.token, "1975-05-04")
    assert (response.status_code, response.json()) == (404, {"detail": "Dati cliente non disponibili.", "code": "unlock_unavailable"})
    link.refresh_from_db()
    assert (link.unlock_failures, link.unlock_locked_until) == (0, None)


def test_the_tv_payload_has_no_unlock_links(client):
    _ticket_with_weighing()
    entry = client.get("/api/v1/public-queue/").json()["queue"][0]
    assert "public_unlock_url" not in entry and entry["public_token"]

def test_the_tv_qr_is_cached_for_an_hour_while_its_page_is_never_cached(client):
    ticket, _weighing = _ticket_with_weighing()
    token = next(item for item in client.get("/api/v1/public-queue/").json()["queue"] if item["id"] == ticket.id)["public_token"]
    qr, page = client.get(f"/api/v1/public/partite/{token}/qr/"), client.get(f"/api/v1/public/partite/{token}/")
    assert (qr.status_code, qr["Content-Type"], qr["Cache-Control"]) == (200, "image/svg+xml", "public, max-age=3600")
    assert (page.status_code, page["Cache-Control"]) == (200, "no-store")


def test_the_tv_qr_answers_as_its_page_for_a_forged_token_or_a_partita_off_the_tv(client):
    ticket, _weighing = _ticket_with_weighing()
    token = next(item for item in client.get("/api/v1/public-queue/").json()["queue"] if item["id"] == ticket.id)["public_token"]
    forged = client.get(f"/api/v1/public/partite/{ticket.id}:nope/qr/")
    assert (forged.status_code, forged.json(), forged["Cache-Control"]) == (
        404, {"detail": "Link non trovato.", "code": "not_found"}, "no-store")
    QueueTicket.objects.filter(pk=ticket.pk).update(status=QueueTicket.STATUS_COLLECTED)
    for url in (f"/api/v1/public/partite/{token}/", f"/api/v1/public/partite/{token}/qr/"):
        gone = client.get(url)
        assert (gone.status_code, gone.json(), gone["Cache-Control"]) == (
            410, {"detail": "Link scaduto o revocato.", "code": "link_gone"}, "no-store"), url
