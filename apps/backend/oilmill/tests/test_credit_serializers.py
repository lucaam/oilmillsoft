"""``customer_credit`` on weighings and partite, for the office only (WP-PAG+ADM-5,
docs/specs/amministrazione-sian-pacchetti.md §5.4, §5.6: ADM5-P01 with payments AC-44 and AC-47)."""

import json
from datetime import timedelta

import pytest
from django.db import connection
from django.test.utils import CaptureQueriesContext
from django.utils import timezone

from oilmill.models import QueueTicket
from oilmill.tests.credit_helpers import D, R, login
from oilmill.tests.factories import (
    CustomerFactory,
    PartitaCreditFactory,
    PaymentAllocationFactory,
    QueueTicketFactory,
    WeighingFactory,
)

pytestmark = pytest.mark.django_db
OVERDUE = {"state": "overdue", "residual": "200.00", "overdue_days": 5}


def _rows(response):
    body = response.json()
    return body["results"] if isinstance(body, dict) else body


def _overdue_customer():
    customer = CustomerFactory()
    credit = PartitaCreditFactory(ticket__customer=customer, amount_due=D("228.52"),
                                  due_date=timezone.localdate() - timedelta(days=5))
    PaymentAllocationFactory(credit=credit, amount=D("28.52"))
    return customer


def test_ac44_the_office_sees_the_credit_on_weighings_and_partite(client):
    customer = _overdue_customer()
    weighing = WeighingFactory(customer=customer)
    queued = QueueTicketFactory(customer=customer, status=QueueTicket.STATUS_QUEUED, weighings=[weighing])
    login(client, R.ROLE_OFFICE)
    (row,) = [row for row in _rows(client.get("/api/v1/weighings/")) if row["id"] == weighing.id]
    assert row["customer_credit"] == OVERDUE
    (ticket,) = [row for row in _rows(client.get("/api/v1/queue-tickets/?scope=active")) if row["id"] == queued.id]
    assert ticket["customer_credit"] == OVERDUE


def test_ac44_a_customer_without_residual_has_none(client):
    customer = CustomerFactory()
    PartitaCreditFactory(ticket__customer=customer, amount_due=D("27.00"))
    credit = customer.credits.get()
    PaymentAllocationFactory(credit=credit, amount=D("27.00"))
    weighing = WeighingFactory(customer=customer)
    login(client, R.ROLE_OFFICE)
    (row,) = [row for row in _rows(client.get("/api/v1/weighings/")) if row["id"] == weighing.id]
    assert row["customer_credit"] is None


@pytest.mark.parametrize("role", [R.ROLE_FORKLIFT, R.ROLE_TABLET, R.ROLE_VIEWER])
def test_ac44_the_other_roles_never_get_it(client, role):
    customer = _overdue_customer()
    weighing = WeighingFactory(customer=customer)
    QueueTicketFactory(customer=customer, status=QueueTicket.STATUS_QUEUED, weighings=[weighing])
    login(client, role)
    for url in ("/api/v1/weighings/", "/api/v1/queue-tickets/?scope=active"):
        response = client.get(url)
        if response.status_code == 403:
            continue
        text = json.dumps(response.json())
        assert "customer_credit" not in text and "200.00" not in text


def test_ac44_the_same_queries_with_1_and_20_weighings(client):
    login(client, R.ROLE_OFFICE)

    def queries():
        with CaptureQueriesContext(connection) as captured:
            assert client.get("/api/v1/weighings/").status_code == 200
        return len(captured)

    WeighingFactory(customer=_overdue_customer())
    one = queries()
    for _ in range(19):
        WeighingFactory(customer=_overdue_customer())
    assert queries() == one


def test_ac47_the_public_queue_has_no_credit_field(client):
    customer = _overdue_customer()
    weighing = WeighingFactory(customer=customer)
    QueueTicketFactory(customer=customer, status=QueueTicket.STATUS_QUEUED, weighings=[weighing])
    payload = client.get("/api/v1/public-queue/").json()
    keys = set()

    def walk(value):
        if isinstance(value, dict):
            keys.update(value)
            for item in value.values():
                walk(item)
        elif isinstance(value, list):
            for item in value:
                walk(item)

    walk(payload)
    assert payload["queue"]
    assert not keys & {"customer_credit", "residual", "overdue_days", "amount_due", "payments", "fiscal_document"}
