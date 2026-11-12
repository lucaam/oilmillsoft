import json
from datetime import timedelta

import pytest
from django.utils import timezone

from oilmill.models import Customer, MillingBatch, QueueTicket, UserProfile
from oilmill.public_payloads import mask_customer_name
from oilmill.tests.factories import CustomerFactory, QueueTicketFactory, UserFactory, WeighingFactory

pytestmark = pytest.mark.django_db

SECRET_NAMES = ["Giuseppe D'Angelo", "Nome Spazio ", "Zoë Ünal"]


@pytest.fixture
def public_queue_data():
    customers = [
        CustomerFactory(first_name="Giuseppe", last_name="D'Angelo", full_name="Giuseppe D'Angelo",
                        tax_code="DNGGPP80A01A662X", phone="080123456"),
        CustomerFactory(first_name="Nome", last_name="Spazio", full_name="Nome Spazio "),  # trailing space
        CustomerFactory(first_name="Zoë", last_name="Ünal", full_name="Zoë Ünal"),
    ]
    statuses = [QueueTicket.STATUS_QUEUED, QueueTicket.STATUS_MILLING, QueueTicket.STATUS_COMPLETED]
    tickets = []
    for number, (customer, status_code) in enumerate(zip(customers, statuses, strict=True), start=1):
        weighing = WeighingFactory(customer=customer)
        ticket = QueueTicketFactory(customer=customer, weighings=[weighing], queue_number=number, status=status_code)
        if status_code != QueueTicket.STATUS_QUEUED:
            MillingBatch.objects.create(ticket=ticket, started_at=timezone.now() - timedelta(minutes=20))
        tickets.append(ticket)
    return customers, tickets


def _assert_no_personal_data(payload, customers):
    text = json.dumps(payload, ensure_ascii=False)
    for customer in customers:
        assert customer.full_name.strip() not in text
        if customer.tax_code:
            assert customer.tax_code not in text
        if customer.phone:
            assert customer.phone not in text


def test_public_queue_exposes_only_masked_names(client, public_queue_data):
    customers, _ = public_queue_data
    response = client.get("/api/v1/public-queue/")

    assert response.status_code == 200  # the trailing-space name used to crash the whole view
    payload = response.json()
    _assert_no_personal_data(payload, customers)
    masked = sorted(ticket["customer"]["masked"] for ticket in payload["queue"])
    assert masked == sorted(["G*** D***", "N*** S***", "Z*** Ü***"])
    # the TV still gets what it renders
    assert set(payload["insights"]) == {"kpis", "queue_snapshot", "predictions"}
    assert all("customer_name" not in item for item in payload["insights"]["predictions"])


def test_public_weighing_exposes_only_masked_names(client, public_queue_data):
    from oilmill.models import PublicLink

    customers, tickets = public_queue_data
    token = PublicLink.for_weighing(tickets[0].weighings.get()).token

    payload = client.get(f"/api/v1/public/links/{token}/").json()

    _assert_no_personal_data(payload, customers)
    assert payload["weighing"]["customer_masked"] == "G*** D***"
    assert payload["prediction"] is None or "customer_name" not in payload["prediction"]


def test_dashboard_summary_is_for_staff_only(client):
    assert client.get("/api/v1/dashboard/summary/").status_code in (401, 403)
    client.force_login(UserFactory(role=UserProfile.ROLE_TABLET))
    assert client.get("/api/v1/dashboard/summary/").status_code == 403
    client.force_login(UserFactory(role=UserProfile.ROLE_OFFICE))
    assert client.get("/api/v1/dashboard/summary/").status_code == 200


@pytest.mark.parametrize(
    "full_name,expected",
    [("Mario Rossi", "M*** R***"), ("  Anna  Maria  De Luca ", "A*** L***"), ("Cher", "C***"), ("", "C***")],
)
def test_mask_customer_name(full_name, expected):
    customer = Customer(full_name=full_name, customer_number="C0001")
    assert mask_customer_name(customer) == expected
