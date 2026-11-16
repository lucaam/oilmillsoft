"""Quantities on the anonymous endpoints (TV queue, QR landing page) are decimal strings
quantized like their columns, never JSON floats (CLAUDE.md, "Quantità")."""

import json
from decimal import Decimal

import pytest
from django.utils import timezone

from oilmill.models import AppConfiguration, MillingBatch, PublicLink, QueueTicket, UserProfile
from oilmill.public_payloads import HUNDREDTHS, WEIGHING_KG, decimal_text
from oilmill.tests.factories import CustomerFactory, QueueTicketFactory, UserFactory, WeighingFactory

pytestmark = pytest.mark.django_db


@pytest.mark.parametrize("value, quantum, text", [
    (Decimal("410.5"), WEIGHING_KG, "410.500"),
    (Decimal("11"), WEIGHING_KG, "11.000"),
    (None, WEIGHING_KG, "0.000"),
    (Decimal("52.4"), HUNDREDTHS, "52.40"),
    (Decimal("0.005"), HUNDREDTHS, "0.01"),  # half up
    (None, HUNDREDTHS, "0.00"),
])
def test_decimal_text_quantizes_like_the_column(value, quantum, text):
    assert decimal_text(value, quantum) == text


def _entry(payload, ticket):
    return next(item for item in payload["queue"] if item["id"] == ticket.id)


def test_the_public_queue_sends_kilos_and_litres_as_strings(client):
    customer = CustomerFactory(full_name="Giuseppina Abbracciavento")
    milled = QueueTicketFactory(customer=customer, status=QueueTicket.STATUS_COMPLETED, olives_kg=Decimal("410.50"),
                                weighings=[WeighingFactory(customer=customer, net_kg=Decimal("410.500"))])
    MillingBatch.objects.create(ticket=milled, started_at=timezone.now(), completed_at=timezone.now(), oil_liters=Decimal("52.40"))
    waiting = QueueTicketFactory(status=QueueTicket.STATUS_QUEUED, olives_kg=Decimal("300"))

    response = client.get("/api/v1/public-queue/")  # anonymous

    assert response.status_code == 200
    payload = response.json()
    done, queued = _entry(payload, milled), _entry(payload, waiting)
    assert (done["olives_kg"], done["oil_liters"]) == ("410.50", "52.40")
    assert (queued["olives_kg"], queued["oil_liters"]) == ("300.00", "0.00")  # no batch yet
    assert '"olives_kg": 410.5' not in response.content.decode()  # not a JSON number
    assert "Abbracciavento" not in json.dumps(payload)  # still masked
    assert done["customer"]["masked"] == "G*** A***" and done["customer"]["full_name"] is None


def test_the_qr_page_sends_net_and_tare_to_the_gram(client):
    customer = CustomerFactory(full_name="Giuseppina Abbracciavento")
    weighing = WeighingFactory(customer=customer, net_kg=Decimal("410.5"), tare_kg=Decimal("11"))
    token = PublicLink.for_weighing(weighing).token

    body = client.get(f"/api/v1/public/links/{token}/").json()["weighing"]

    assert (body["net_kg"], body["tare_kg"]) == ("410.500", "11.000")
    assert body["customer_masked"] == "G*** A***"
    assert "Abbracciavento" not in json.dumps(body)


def test_a_weighing_without_tare_shows_zero_as_before(client):
    weighing = WeighingFactory(net_kg=Decimal("250.125"), tare_kg=None)
    token = PublicLink.for_weighing(weighing).token
    body = client.get(f"/api/v1/public/links/{token}/").json()["weighing"]
    assert (body["net_kg"], body["tare_kg"]) == ("250.125", "0.000")


def test_the_oil_ready_message_writes_the_litres_with_two_decimals(client, monkeypatch, django_capture_on_commit_callbacks):
    from oilmill.services import notices

    config = AppConfiguration.get_current()
    config.notification_sms_enabled = True
    config.notification_sms_webhook_url = "http://sms.example/send"
    config.save()
    client.force_login(UserFactory(role=UserProfile.ROLE_OFFICE))
    ticket = QueueTicketFactory(customer=CustomerFactory(mobile="3331234567", consent_sms=True), status=QueueTicket.STATUS_COMPLETED)
    MillingBatch.objects.create(ticket=ticket, started_at=timezone.now(), oil_liters=Decimal("52.4"))
    sent = []

    class Ok:
        ok = True
        status_code = 200

    monkeypatch.setattr(notices.requests, "post", lambda url, json=None, **kwargs: sent.append(json) or Ok())
    with django_capture_on_commit_callbacks(execute=True):
        response = client.post("/api/v1/notifications/customer/", {"ticket_id": ticket.id, "channels": ["sms"]},
                               content_type="application/json")

    assert response.status_code == 202, response.content
    assert "(52,40 L)" in sent[0]["message"]  # F8: the seeded Italian SMS template
