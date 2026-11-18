"""One field changed in the customers table (PATCH of that field only)."""

import json

import pytest

from oilmill.models import AppConfiguration, Customer, MillingBatch, QueueTicket, UserProfile
from oilmill.tests.factories import CustomerFactory, QueueTicketFactory, UserFactory

pytestmark = pytest.mark.django_db


@pytest.fixture
def office(client):
    client.force_login(UserFactory(role=UserProfile.ROLE_OFFICE))
    return client


def _patch(client, customer, payload):
    return client.patch(f"/api/v1/customers/{customer.id}/", json.dumps(payload), content_type="application/json")


def test_a_single_field_is_saved_and_the_address_follows_the_street_fields(office):
    customer = CustomerFactory(tax_code="RSSMRA80A01H501U", address="Via Roma 1")
    response = _patch(office, customer, {"street_number": "12"})
    assert response.status_code == 200, response.content
    customer.refresh_from_db()
    assert customer.street_number == "12"
    assert customer.address == "Via Roma 12"


def test_clearing_the_street_number_needs_snc(office):
    customer = CustomerFactory(tax_code="RSSMRA80A01H501U", address="Via Roma 1")
    # the address rebuilt without the number ("Via Roma") used to satisfy the check
    response = _patch(office, customer, {"street_number": ""})
    assert response.status_code == 400
    assert "address" in response.json()
    customer.refresh_from_db()
    assert customer.street_number == "1"


def test_clearing_the_street_empties_the_address_and_is_refused(office):
    customer = CustomerFactory(tax_code="RSSMRA80A01H501U", address="Via Roma 1")
    # the old composed address used to survive the wipe
    response = _patch(office, customer, {"street_name": ""})
    assert response.status_code == 400
    assert "address" in response.json()
    assert Customer.objects.get(pk=customer.pk).address == "Via Roma 1"


def test_only_the_office_can_notify_a_customer(client):
    customer = CustomerFactory(email="cliente@example.com", mobile="+393331234567")
    ticket = QueueTicketFactory(customer=customer, status=QueueTicket.STATUS_COMPLETED)
    MillingBatch.objects.create(ticket=ticket, oil_liters="52.40")
    payload = json.dumps({"ticket_id": ticket.id, "channels": ["email"]})

    client.force_login(UserFactory(role=UserProfile.ROLE_TABLET))
    assert client.post("/api/v1/notifications/customer/", payload, content_type="application/json").status_code == 403

    client.force_login(UserFactory(role=UserProfile.ROLE_OFFICE))
    config = AppConfiguration.get_current()
    config.notification_email_enabled = False
    config.save()
    response = client.post("/api/v1/notifications/customer/", payload, content_type="application/json")
    assert response.status_code == 202
    # a channel that cannot be used is an outcome, not an error page (F8: skipped with a reason)
    assert response.json()["results"]["email"]["ok"] is False
    assert response.json()["results"]["email"]["status"] == "skipped"
