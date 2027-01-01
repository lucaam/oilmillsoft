"""ADM-1 customer's transport document on a weighing (R12; docs/specs/amministrazione-sian-
pacchetti.md §3.3 "DDT del cliente sulla pesata", ADM1-P20): ``PUT /weighings/{id}/customer-
document/`` with the rules of the F2 provenance (intake before the validation, the office until
the milling, then the administrators), the date not in the future nor older than 365 days, If-Match
and Idempotency-Key, the audit, and the document in the deletion snapshot."""

import json
import uuid
from datetime import datetime
from zoneinfo import ZoneInfo

import pytest
from django.test import Client
from django.utils import timezone

from oilmill.models import AuditEvent, QueueTicket, UserProfile, Weighing
from oilmill.tests.factories import QueueTicketFactory, UserFactory, WeighingFactory

pytestmark = pytest.mark.django_db
ROME = ZoneInfo("Europe/Rome")
R = UserProfile
Q = QueueTicket
NOW = datetime(2026, 11, 18, 10, 0, tzinfo=ROME)
DOCUMENT = {"number": "DDT 45/2026", "date": "2026-11-17"}
QUERIES = 27  # GET /weighings/ of the office, whatever the rows (seeded thresholds; the joinable partite of the page)


@pytest.fixture(autouse=True)
def fixed_time(monkeypatch):
    monkeypatch.setattr(timezone, "now", lambda: NOW)


def login(role):
    client = Client()
    if role is not None:
        user = UserFactory(role=role)
        client.force_login(user)
        client.user = user
    return client


def put(client, weighing, body, **headers):
    return client.put(f"/api/v1/weighings/{weighing.id}/customer-document/", json.dumps(body), content_type="application/json",
                      **headers)


def test_p20_the_office_records_the_document_with_the_audit():
    office = login(R.ROLE_OFFICE)
    # weighed on the fixed day: a document of the day before is no warning (domain review A10)
    weighing = WeighingFactory(is_validated=True, occurred_at=NOW)
    version = weighing.version
    response = put(office, weighing, {"number": "  DDT 45/2026 ", "date": "2026-11-17"})
    assert response.status_code == 200, response.content
    assert response.json() == {"weighing_id": weighing.id, "version": version + 1,
                               "customer_document": {"number": "DDT 45/2026", "date": "2026-11-17"}, "changed": True}
    assert response["ETag"] == f'"{version + 1}"'
    weighing.refresh_from_db()
    assert (weighing.customer_document_number, weighing.customer_document_date.isoformat()) == ("DDT 45/2026", "2026-11-17")
    event = AuditEvent.objects.get(event_type="weighing.customer_document_changed")
    assert (event.actor, event.before, event.after) == (office.user, {"number": "", "date": None}, DOCUMENT)
    assert event.payload["weighing_id"] == weighing.id and weighing.customer.full_name not in json.dumps(event.payload)
    # the same document again changes nothing
    again = put(office, weighing, DOCUMENT)
    assert again.json()["changed"] is False and AuditEvent.objects.filter(event_type="weighing.customer_document_changed").count() == 1
    detail = office.get(f"/api/v1/weighings/{weighing.id}/").json()
    assert detail["customer_document"] == DOCUMENT


def test_p20_the_forklift_only_before_the_validation():
    forklift = login(R.ROLE_FORKLIFT)
    pending = WeighingFactory(is_validated=False)
    assert put(forklift, pending, DOCUMENT).status_code == 200
    validated = WeighingFactory(is_validated=True)
    refused = put(forklift, validated, DOCUMENT)
    assert (refused.status_code, refused.json()["code"]) == (403, "validated_weighing_staff_only")
    assert Weighing.objects.filter(pk=validated.pk, customer_document_number="", customer_document_date=None).exists()


def test_after_the_milling_only_the_administrators():
    weighing = WeighingFactory(is_validated=True)
    QueueTicketFactory(status=Q.STATUS_MILLING, customer=weighing.customer, weighings=[weighing])
    refused = put(login(R.ROLE_OFFICE), weighing, DOCUMENT)
    assert (refused.status_code, refused.json()["code"]) == (409, "partita_milling")
    assert refused.json()["queue_ticket_id"] == weighing.queue_ticket_id
    assert put(login(R.ROLE_ADMIN), weighing, DOCUMENT).status_code == 200


@pytest.mark.parametrize(("body", "field"), [
    ({"number": "DDT 1", "date": "2026-11-19"}, "date"),  # future
    ({"number": "DDT 1", "date": "2025-11-17"}, "date"),  # older than 365 days
    ({"number": "DDT 1", "date": "17/11/2026"}, "date"),
    ({"number": "", "date": "2026-11-17"}, "number"),
    ({"number": "x" * 41, "date": None}, "number"),
    ({"number": 45}, "number"),
    ({"number": "DDT 1", "series": "A"}, "series"),
])
def test_p20_invalid_documents(body, field):
    weighing = WeighingFactory(is_validated=True)
    refused = put(login(R.ROLE_OFFICE), weighing, body)
    assert (refused.status_code, refused.json()["code"]) == (400, "invalid_document")
    assert field in refused.json()["errors"]
    assert Weighing.objects.get(pk=weighing.pk).customer_document_number == ""


def test_the_oldest_accepted_date_and_the_clearing():
    office = login(R.ROLE_OFFICE)
    weighing = WeighingFactory(is_validated=True)
    assert put(office, weighing, {"number": "DDT 2", "date": "2025-11-18"}).status_code == 200
    cleared = put(office, weighing, {"number": "", "date": None})
    assert cleared.json()["customer_document"] == {"number": "", "date": None}


def test_if_match_and_idempotency_key():
    office = login(R.ROLE_OFFICE)
    weighing = WeighingFactory(is_validated=True)
    stale = put(office, weighing, DOCUMENT, HTTP_IF_MATCH=f'"{weighing.version + 5}"')
    assert (stale.status_code, stale.json()["code"]) == (412, "version_mismatch")
    key = {"HTTP_IDEMPOTENCY_KEY": str(uuid.uuid4())}
    first = put(office, weighing, DOCUMENT, HTTP_IF_MATCH=f'"{weighing.version}"', **key)
    replay = put(office, weighing, DOCUMENT, HTTP_IF_MATCH=f'"{weighing.version}"', **key)
    assert (first.status_code, replay.status_code, replay["Idempotent-Replayed"]) == (200, 200, "true")
    assert replay.json() == {"weighing_id": weighing.id, "version": weighing.version + 1, "changed": True}
    assert AuditEvent.objects.filter(event_type="weighing.customer_document_changed").count() == 1


@pytest.mark.parametrize(("role", "expected"), [
    (R.ROLE_SUPERUSER, 200), (R.ROLE_ADMIN, 200), (R.ROLE_OFFICE, 200), (R.ROLE_FORKLIFT, 200), (R.ROLE_TABLET, 403),
    (R.ROLE_VIEWER, 403), (None, 403),
])
def test_the_role_matrix(role, expected):
    assert put(login(role), WeighingFactory(is_validated=False), DOCUMENT).status_code == expected


def test_p20_the_deletion_snapshot_keeps_the_document():
    weighing = WeighingFactory(is_validated=False)
    put(login(R.ROLE_OFFICE), weighing, DOCUMENT)
    assert login(R.ROLE_OFFICE).delete(f"/api/v1/weighings/{weighing.id}/").status_code == 204
    event = AuditEvent.objects.get(event_type="weighing.deleted")
    assert (event.payload["customer_document_number"], event.payload["customer_document_date"]) == ("DDT 45/2026", "2026-11-17")


def test_every_weighing_says_whether_its_reader_may_edit_the_customer_document(django_assert_max_num_queries):
    pending = WeighingFactory(is_validated=False, occurred_at=NOW)
    validated = WeighingFactory(is_validated=True, occurred_at=NOW)
    milling = WeighingFactory(is_validated=True, occurred_at=NOW)
    QueueTicketFactory(customer=milling.customer, status=Q.STATUS_MILLING, weighings=[milling])

    def editable(role):
        rows = login(role).get("/api/v1/weighings/?page_size=50").json()["results"]
        return {row["id"]: row["customer_document_editable"] for row in rows}

    assert editable(R.ROLE_FORKLIFT) == {pending.id: True, validated.id: False, milling.id: False}
    office = login(R.ROLE_OFFICE)
    with django_assert_max_num_queries(QUERIES):
        office.get("/api/v1/weighings/?page_size=50&is_validated=false")  # one row
    with django_assert_max_num_queries(QUERIES):
        office.get("/api/v1/weighings/?page_size=50")  # three, one in a partita
    assert editable(R.ROLE_OFFICE) == {pending.id: True, validated.id: True, milling.id: False}
    assert editable(R.ROLE_ADMIN) == {pending.id: True, validated.id: True, milling.id: True}
    # the same rule as the PUT
    assert put(login(R.ROLE_OFFICE), milling, DOCUMENT).status_code == 409
    assert put(login(R.ROLE_FORKLIFT), validated, DOCUMENT).status_code == 403
