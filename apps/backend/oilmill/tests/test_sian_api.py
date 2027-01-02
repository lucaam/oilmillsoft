"""ADM-4, the API of the register (docs/specs/amministrazione-sian-pacchetti.md §9.4, §9.6
ADM4-P14): the role matrix of every endpoint, the list with its filters and its constant queries,
the detail, the codes (superuser), the subject code, the ``sian`` policy (the operator's CUAA masked
in the audit), the staff events (ids only), the tanks' capacity in kg. Time fixed on 25/11/2026."""

from datetime import datetime, time, timedelta

import pytest
from django.db import connection
from django.test import Client
from django.test.utils import CaptureQueriesContext

from oilmill.models import AdminPolicy, AuditEvent, SianOperationCode, StorageTank
from oilmill.tests.factories import CustomerFactory, SianOperationFactory, StorageTankFactory, UserFactory
from oilmill.tests.sian_helpers import (
    REASON,
    ROLES,
    ROME,
    TODAY,
    D,
    batch_line,
    complete,
    login,
    patch,
    post,
    put,
    setup_time,
    tank,
)

pytestmark = pytest.mark.django_db
BASE = "/api/v1/sian/"
STAFF = ("superuser", "admin", "office")
ADMINS = ("superuser", "admin")


@pytest.fixture(autouse=True)
def fixed_time(monkeypatch):
    setup_time(monkeypatch)


def _status(client, role, method, url, body=None):
    if role is not None:
        login(client, role)
    else:
        client.logout()
    if method == "get":
        return client.get(url).status_code
    return {"post": post, "patch": patch, "put": put}[method](client, url, body).status_code


@pytest.mark.parametrize("role", ROLES + (None,))
def test_p14_the_role_matrix(client, role):
    operation = SianOperationFactory()
    code = SianOperationCode.objects.get(code="T0A")
    customer = CustomerFactory()
    reads = [f"{BASE}operations/", f"{BASE}operations/{operation.id}/", f"{BASE}submissions/", f"{BASE}codes/", f"{BASE}deadlines/",
             "/api/v1/admin-policy/sian/"]
    for url in reads:
        status = _status(client, role, "get", url)
        assert (status == 200) if role in STAFF else status in (401, 403), (role, url, status)
    staff_writes = [
        ("patch", f"{BASE}operations/{operation.id}/", {"notes": "Nota di prova", "reason": REASON}),
        ("post", f"{BASE}operations/check/", {"ids": [operation.id]}),
        ("put", f"/api/v1/customers/{customer.id}/sian-subject/", {"sian_subject_code": "S123"}),
    ]
    for method, url, body in staff_writes:
        status = _status(client, role, method, url, body)
        assert (status < 400) if role in STAFF else status in (401, 403), (role, url, status)
    policy_writes = [
        ("post", f"{BASE}operations/confirm/", {"ids": [operation.id]}),
        ("post", f"{BASE}operations/{operation.id}/unconfirm/", {"reason": REASON}),
        ("post", f"{BASE}operations/{operation.id}/discard/", {"reason": REASON}),
        ("post", f"{BASE}operations/{operation.id}/rettifica/", {"reason": REASON}),
        ("post", f"{BASE}operations/manual/", {}),
        ("post", f"{BASE}submissions/", {"ids": [operation.id]}),
    ]
    for method, url, body in policy_writes:
        status = _status(client, role, method, url, body)
        assert (status not in (401, 403)) if role in ADMINS else status in (401, 403), (role, url, status)
    admin_writes = [("post", f"{BASE}operations/rebuild/", {}), ("patch", "/api/v1/admin-policy/sian/", {"sian_due_warning_days": 3})]
    for method, url, body in admin_writes:
        status = _status(client, role, method, url, body)
        assert (status < 400) if role in ADMINS else status in (401, 403), (role, url, status)
    status = _status(client, role, "patch", f"{BASE}codes/{code.id}/", {"verified": True})
    assert (status == 200) if role == "superuser" else status in (401, 403), (role, status)


def test_the_policy_roles_open_the_confirmation_to_the_office(client):
    AdminPolicy.objects.filter(pk=1).update(sian_confirm_roles="staff")
    operation = SianOperationFactory(status="confirmed", confirmed_by=None)
    office = login(client, "office")
    assert post(office, f"{BASE}operations/{operation.id}/unconfirm/", {"reason": REASON}).status_code == 200


# --- the list and the detail ---------------------------------------------------------------------------


def test_the_list_filters_and_orders(client):
    office = login(client, "office")
    _ticket, batch = complete()
    t0a = batch_line(batch)
    later = SianOperationFactory(due_date=TODAY + timedelta(days=9), status="confirmed")
    rows = office.get(f"{BASE}operations/").json()["results"]
    assert [row["id"] for row in rows] == [t0a.id, later.id]  # by due date
    row = rows[0]
    assert (row["code"]["code"], row["oil_kg"], row["olives_kg"], row["due_state"], row["is_head"]) == ("T0A", "48.00", "333.50", "ok",
                                                                                                    True)
    assert row["customer"]["customer_number"].startswith("F2ADM4") and row["actions"][:3] == ["edit", "check", "confirm"]
    assert row["checks_summary"] == {"state": "unchecked", "blocks": 0, "warnings": 0}
    assert [item["id"] for item in office.get(f"{BASE}operations/", {"status": "draft,awaiting_second"}).json()["results"]] == [t0a.id]
    assert [item["id"] for item in office.get(f"{BASE}operations/", {"code": "T0A"}).json()["results"]] == [t0a.id]
    assert [item["id"] for item in office.get(f"{BASE}operations/", {"ticket_id": batch.ticket_id}).json()["results"]] == [t0a.id]
    assert office.get(f"{BASE}operations/", {"due_before": TODAY.isoformat()}).json()["count"] == 0
    assert [item["id"] for item in office.get(f"{BASE}operations/", {"ordering": "-due_date"}).json()["results"]] == [later.id, t0a.id]
    assert office.get(f"{BASE}operations/", {"status": "nope"}).json()["code"] == "invalid_filters"
    assert office.get(f"{BASE}operations/", {"ordering": "customer"}).json()["code"] == "invalid_filters"
    assert office.get(f"{BASE}operations/", {"ticket_id": "x"}).status_code == 400


def test_the_list_scoped_to_a_partita_names_it_by_number_and_campaign(client, django_assert_max_num_queries):
    from oilmill.tests.factories import QueueTicketFactory

    office = login(client, "office")
    ticket, batch = complete()
    batch_line(batch)
    body = office.get(f"{BASE}operations/", {"ticket_id": ticket.id}).json()
    assert body["ticket"] == {"id": ticket.id, "queue_number": ticket.queue_number, "campaign": ticket.campaign.label}
    assert "ticket" not in office.get(f"{BASE}operations/").json()
    assert office.get(f"{BASE}operations/", {"ticket_id": 999999}).json()["ticket"] is None
    empty = QueueTicketFactory()
    assert office.get(f"{BASE}operations/", {"ticket_id": empty.id}).json()["ticket"]["queue_number"] == empty.queue_number
    # the same queries for 1 and for 20 lines of the partita
    SianOperationFactory(ticket=empty, tank=StorageTankFactory())
    with CaptureQueriesContext(connection) as single:
        assert office.get(f"{BASE}operations/", {"ticket_id": empty.id}).json()["count"] == 1
    for _index in range(19):
        SianOperationFactory(ticket=empty, tank=StorageTankFactory())
    with django_assert_max_num_queries(len(single)):
        assert office.get(f"{BASE}operations/", {"ticket_id": empty.id}).json()["count"] == 20


def test_the_list_costs_the_same_queries_for_1_and_20_lines(client):
    office = login(client, "office")
    SianOperationFactory(tank=StorageTankFactory())
    office.get(f"{BASE}operations/")
    with CaptureQueriesContext(connection) as one:
        assert office.get(f"{BASE}operations/").status_code == 200
    for _index in range(19):
        SianOperationFactory(tank=StorageTankFactory())
    with CaptureQueriesContext(connection) as twenty:
        assert office.get(f"{BASE}operations/").json()["count"] == 20
    assert len(twenty) == len(one)


def _corrected(liters="39.80"):
    """A T0A of 41.25 L (37.79 kg) whose oil was corrected to ``liters`` (applied, the second user's approval)."""
    from oilmill.services import compliance

    _ticket, batch = complete(kg=None, liters="41.25")
    correction, applied, _warnings = compliance.request_correction(
        batch.id, {"oil_liters": liters, "reason": "Misura rifatta con il contalitri tarato"}, actor=UserFactory(role="admin"))
    if not applied:
        compliance.approve_correction(correction.id, actor=UserFactory(role="admin"))
    return batch_line(batch)


def test_a_line_shows_the_oil_measured_next_to_the_registered_one_and_the_badge_beyond_the_tolerance(client):
    office = login(client, "office")
    _ticket, batch = complete(kg=None, liters="41.25")
    plain = batch_line(batch)
    assert office.get(f"{BASE}operations/{plain.id}/").json()["measured"] is None  # never corrected: measured = registered
    t0a = _corrected()
    body = office.get(f"{BASE}operations/{t0a.id}/").json()
    assert (body["oil_kg"], body["measured"]) == ("36.46", {
        "oil_kg": "37.79", "deviation_kg": "-1.33", "deviation_percent": "-3.52", "tolerance_percent": "0.00",
        "beyond_tolerance": True})
    listed = office.get(f"{BASE}operations/", {"source_key": t0a.source_key}).json()["results"]
    assert [row["measured"] for row in listed] == [body["measured"]]
    AdminPolicy.objects.filter(pk=1).update(sian_measured_tolerance_percent=D("3.52"))
    measured = office.get(f"{BASE}operations/{t0a.id}/").json()["measured"]
    assert (measured["tolerance_percent"], measured["beyond_tolerance"]) == ("3.52", False)  # at the tolerance: within
    AdminPolicy.objects.filter(pk=1).update(sian_measured_tolerance_percent=D("3.51"))
    assert office.get(f"{BASE}operations/{t0a.id}/").json()["measured"]["beyond_tolerance"] is True


def test_the_list_with_corrected_lines_costs_the_same_queries_for_1_and_6_lines(client, django_assert_max_num_queries):
    office = login(client, "office")
    _corrected()
    office.get(f"{BASE}operations/")
    with CaptureQueriesContext(connection) as one:
        assert office.get(f"{BASE}operations/").json()["results"][0]["measured"]["beyond_tolerance"] is True
    for liters in ("39.70", "39.60", "39.50", "39.40", "39.30"):
        _corrected(liters)
    with django_assert_max_num_queries(len(one)):
        rows = office.get(f"{BASE}operations/", {"code": "T0A"}).json()["results"]
    assert len(rows) == 6 and all(row["measured"]["oil_kg"] == "37.79" for row in rows)


def test_an_exported_line_not_uploaded_yet_is_due_soon_in_the_filter_and_the_count_as_its_badge_says(client):
    from oilmill.tests.factories import SianSubmissionFactory

    exported = SianOperationFactory(due_date=TODAY + timedelta(days=1), status="exported", submission=SianSubmissionFactory())
    office = login(client, "office")
    rows = office.get(f"{BASE}operations/", {"due_state": "soon"}).json()["results"]
    assert [(row["id"], row["due_state"]) for row in rows] == [(exported.id, "soon")]
    assert office.get(f"{BASE}deadlines/").json()["due_soon"] == 1


def test_every_line_passes_the_deadline_filter_of_the_badge_it_shows(client):
    from oilmill.tests.factories import SianSubmissionFactory

    def uploaded(day, hour):
        return datetime.combine(day, time(hour, 30), tzinfo=ROME)

    expected = {}
    for status in ("draft", "awaiting_second", "confirmed", "exported", "accepted", "accepted_with_errors", "rejected",
                   "cancelled"):
        for due_in in (-1, 0, 2, 3):
            due = TODAY + timedelta(days=due_in)
            # no file, a file not uploaded, uploaded on the last day at 23:30, uploaded the day after at 00:30 (22:30 UTC
            # of the last day: the day of the upload is the one of Rome)
            for upload in (None, "generated", uploaded(due, 23), uploaded(due + timedelta(days=1), 0)):
                submission = None if upload is None else SianSubmissionFactory(
                    uploaded_at=None if upload == "generated" else upload)
                # a line sent with no file is a manual entry (sian_operation_sent_has_submission)
                manual = upload is None and status in ("exported", "accepted", "accepted_with_errors", "rejected")
                line = SianOperationFactory(due_date=due, status=status, submission=submission, manual_entry=manual)
                awaiting = status in ("draft", "awaiting_second", "confirmed") or (
                    status == "exported" and upload in (None, "generated"))
                late = upload not in (None, "generated") and upload.hour == 0
                if awaiting:
                    expected[line.id] = "overdue" if due_in < 0 else ("soon" if due_in <= 2 else "ok")
                elif status == "exported":
                    expected[line.id] = "late" if late else "ok"
                elif status in ("accepted", "accepted_with_errors") and late:
                    expected[line.id] = "late"
                else:
                    expected[line.id] = "none"
    office = login(client, "office")
    shown = {}
    for page in (1, 2, 3):
        for row in office.get(f"{BASE}operations/", {"page_size": 50, "page": page}).json()["results"]:
            shown[row["id"]] = row["due_state"]
    assert shown == expected
    counts = office.get(f"{BASE}deadlines/").json()
    for state, count in (("overdue", "overdue"), ("soon", "due_soon")):
        body = office.get(f"{BASE}operations/", {"due_state": state, "page_size": 200}).json()
        assert sorted(row["id"] for row in body["results"]) == sorted(pk for pk, badge in expected.items() if badge == state)
        assert counts[count] == body["count"], state
    assert (counts["overdue"], counts["due_soon"]) == (14, 28)
    some = next(pk for pk, badge in expected.items() if badge == "late")
    assert office.get(f"{BASE}operations/{some}/").json()["due_state"] == "late"


def test_the_heads_filter_and_the_detail_with_revisions_and_history(client):
    admin = login(client, "admin")
    _ticket, batch = complete()
    from oilmill.tests.sian_helpers import mark_sent

    original = mark_sent(batch_line(batch))
    revision = post(admin, f"{BASE}operations/{original.id}/rettifica/", {"reason": "Documento da correggere"}).json()
    heads = admin.get(f"{BASE}operations/", {"heads": "true"}).json()["results"]
    assert [row["id"] for row in heads] == [revision["id"]]
    detail = admin.get(f"{BASE}operations/{original.id}/").json()
    assert detail["is_head"] is False and detail["actions"] == []
    assert [item["revision"] for item in detail["revisions"]] == [0, 1]
    assert detail["source"] == {"kind": "batch", "batch_id": batch.id, "mode": "T0A", "ticket_id": batch.ticket_id}
    detail = admin.get(f"{BASE}operations/{revision['id']}/").json()
    assert [event["event_type"] for event in detail["history"]] == ["sian.rettifica_created"]
    assert detail["history"][0]["reason"] == "Documento da correggere"
    assert "editable_fields" in detail and "operation_date" in detail["editable_fields"]
    assert admin.get(f"{BASE}operations/999999/").status_code == 404


# --- codes, subject code, policy -------------------------------------------------------------------------


def test_the_codes_are_listed_and_changed_by_the_superuser_only(client):
    office = login(client, "office")
    codes = office.get(f"{BASE}codes/").json()["results"]
    t0a = next(code for code in codes if code["code"] == "T0A")
    assert (t0a["verified"], t0a["unit"], t0a["third_party"]) == (False, "kg", True)
    superuser = login(client, "superuser")
    response = patch(superuser, f"{BASE}codes/{t0a['id']}/", {"verified": True, "source": "Specifica 2026 verificata"})
    assert response.status_code == 200 and response.json()["verified"] is True
    assert patch(superuser, f"{BASE}codes/{t0a['id']}/", {"code": "X"}).json()["code"] == "unknown_field"
    assert patch(superuser, f"{BASE}codes/{t0a['id']}/", {"valid_to": "2000-01-01"}).json()["code"] == "invalid_date"
    event = AuditEvent.objects.get(event_type="sian.code_changed")
    assert event.payload["fields"] == ["source", "verified"]


def test_the_subject_code_of_a_customer(client):
    customer = CustomerFactory()
    office = login(client, "office")
    response = put(office, f"/api/v1/customers/{customer.id}/sian-subject/", {"sian_subject_code": "SOG12345"})
    assert response.json() == {"customer_id": customer.id, "customer_number": customer.customer_number, "sian_subject_code": "SOG12345"}
    event = AuditEvent.objects.get(event_type="customer.sian_subject_changed")
    assert "SOG12345" not in str(event.payload) + str(event.before) + str(event.after)
    assert put(office, f"/api/v1/customers/{customer.id}/sian-subject/", {"sian_subject_code": "no spaces!"}).status_code == 400
    assert put(office, "/api/v1/customers/999999/sian-subject/", {"sian_subject_code": "A"}).status_code == 404


def test_the_policy_section_and_the_masked_operator_cuaa(client):
    office = login(client, "office")
    body = office.get("/api/v1/admin-policy/sian/").json()
    assert (body["sian_confirm_roles"], body["sian_four_eyes"], body["sian_rettifica_four_eyes"], body["sian_reg_days"]) == (
        "admins", False, True, 6)
    assert {check["code"] for check in body["checks"]} >= {"stock_non_negative", "code_valid", "fascicolo"}
    assert [adapter["code"] for adapter in body["adapters"]] == ["provisional_csv_v0"]
    admin = login(client, "admin")
    response = patch(admin, "/api/v1/admin-policy/sian/", {
        "sian_operator_cuaa": "01234567890", "sian_check_policies": {"chronological_order": "block"},
        "sian_registry_start_date": "2026-11-01", "sian_due_warning_days": 4,
    })
    assert response.status_code == 200, response.content
    assert (response.json()["sian_operator_cuaa"], response.json()["sian_registry_start_date"]) == ("01234567890", "2026-11-01")
    assert body["sian_measured_tolerance_percent"] == "0.00"
    tolerance = patch(admin, "/api/v1/admin-policy/sian/", {"sian_measured_tolerance_percent": "1.50"})
    assert (tolerance.status_code, tolerance.json()["sian_measured_tolerance_percent"]) == (200, "1.50")
    for wrong in ("-1", "100.01", "1.234", "tanto", True):
        refused = patch(admin, "/api/v1/admin-policy/sian/", {"sian_measured_tolerance_percent": wrong}).json()
        assert (refused["code"], set(refused["errors"])) == ("invalid_policy", {"sian_measured_tolerance_percent"}), wrong
    assert AdminPolicy.objects.get(pk=1).sian_measured_tolerance_percent == D("1.50")
    event = AuditEvent.objects.get(event_type="policy.changed", payload__section="sian", payload__fields=["sian_measured_tolerance_percent"])
    assert (event.before["sian_measured_tolerance_percent"], event.after["sian_measured_tolerance_percent"]) == ("0.00", "1.50")
    event = AuditEvent.objects.filter(event_type="policy.changed", payload__section="sian").order_by("id").first()
    assert "01234567890" not in str(event.before) + str(event.after) + str(event.payload)
    assert event.after["sian_operator_cuaa"] == "[impostato]"
    errors = patch(admin, "/api/v1/admin-policy/sian/", {
        "sian_check_policies": {"code_valid": "warn", "nope": "block", "deadline": "maybe"}, "sian_export_adapter": "x",
        "sian_confirm_roles": "office", "stock_adjustment_roles": "staff", "sian_operator_cuaa": "123",
    }).json()
    assert errors["code"] == "invalid_policy"
    assert set(errors["errors"]) == {"sian_check_policies", "sian_export_adapter", "sian_confirm_roles", "stock_adjustment_roles",
                                     "sian_operator_cuaa"}
    assert set(errors["errors"]["sian_check_policies"]) == {"code_valid", "nope", "deadline"}


@pytest.mark.parametrize("field", ["sian_four_eyes", "sian_rettifica_four_eyes"])
def test_only_a_superuser_switches_the_four_eyes_off_an_admin_switches_them_on(client, field):
    url = "/api/v1/admin-policy/sian/"
    AdminPolicy.objects.filter(pk=1).update(**{field: True})
    admin = login(client, "admin")
    refused = patch(admin, url, {field: False, "sian_due_warning_days": 5})
    assert (refused.status_code, refused.json()["code"], refused.json()["field"]) == (403, "superuser_required", field)
    policy = AdminPolicy.objects.get(pk=1)
    assert (getattr(policy, field), policy.sian_due_warning_days) == (True, 2)
    assert not AuditEvent.objects.filter(event_type="policy.changed").exists()
    assert patch(admin, url, {field: True}).status_code == 200  # left on: nothing to refuse
    superuser = login(Client(), "superuser")
    assert (patch(superuser, url, {field: False}).status_code, getattr(AdminPolicy.objects.get(pk=1), field)) == (200, False)
    assert (patch(admin, url, {field: True}).status_code, getattr(AdminPolicy.objects.get(pk=1), field)) == (200, True)
    events = AuditEvent.objects.filter(event_type="policy.changed", payload__section="sian").order_by("id")
    assert [(event.actor_id, event.after[field]) for event in events] == [(superuser.user.id, False), (admin.user.id, True)]


# --- privacy of the events ---------------------------------------------------------------------------------


def test_p14_the_staff_events_carry_ids_only(monkeypatch, django_capture_on_commit_callbacks):
    sent = []
    from oilmill import realtime

    monkeypatch.setattr(realtime, "publish_after_commit", lambda group, payload: sent.append((group, payload)))
    with django_capture_on_commit_callbacks(execute=True):
        complete()
    events = [payload for group, payload in sent if group == "staff" and payload.get("event") == "sian.updated"]
    assert events and all(set(payload) <= {"event", "operation_ids", "actor_id"} for payload in events)
    assert all(isinstance(item, int) for payload in events for item in payload["operation_ids"])


# --- tanks: the capacity in kg (ANAGSILO) ------------------------------------------------------------------


def test_the_tanks_api_reads_and_writes_the_capacity_in_kg(client):
    office = login(client, "office")
    response = post(office, "/api/v1/storage-tanks/", {"code": "S9", "name": "Silos 9", "capacity_liters": "1000.00",
                                                      "capacity_kg": "916.00", "sian_code": "SIL9"})
    assert response.status_code == 201, response.content
    tank_id = response.json()["id"]
    assert response.json()["capacity_kg"] == "916.00"
    assert patch(office, f"/api/v1/storage-tanks/{tank_id}/", {"capacity_kg": "920.50"}).json()["capacity_kg"] == "920.50"
    assert str(StorageTank.objects.get(pk=tank_id).capacity_kg) == "920.50"
    event = AuditEvent.objects.filter(event_type="tank.updated").latest("id")
    assert event.payload["fields"] == ["capacity_kg"] and event.after["capacity_kg"] == "920.50"
    assert patch(office, f"/api/v1/storage-tanks/{tank_id}/", {"capacity_kg": "-1"}).status_code == 400
    assert patch(office, f"/api/v1/storage-tanks/{tank_id}/", {"capacity_kg": "1.234"}).status_code == 400
    assert patch(office, f"/api/v1/storage-tanks/{tank_id}/", {"capacity_kg": None}).json()["capacity_kg"] is None
    assert office.get(f"/api/v1/storage-tanks/{tank().id}/").json()["capacity_kg"] == "4580.00"
    tablet = login(client, "tablet")
    assert "capacity_kg" not in tablet.get("/api/v1/storage-tanks/").json()["results"][0]


@pytest.mark.parametrize("status", ["draft", "awaiting_second", "confirmed"])
def test_a_line_of_no_fact_is_never_offered_the_manual_recording(status):
    from types import SimpleNamespace

    from oilmill.services.sian import sources
    from oilmill.services.sian.bodies import actions_of

    # e.g. the draft a cancellation creates for a line recorded by hand: record_manual refuses its key
    without_fact = SimpleNamespace(status=status, action="insert", source_key=sources.manual_key("0123456789abcdef0123456789abcdef"))
    of_a_fact = SimpleNamespace(status=status, action="insert", source_key=sources.movement_key(7))
    assert "manual" not in actions_of(without_fact, is_head=True)
    assert "manual" in actions_of(of_a_fact, is_head=True)


def test_a_source_key_with_a_trailing_newline_is_not_valid():
    from oilmill.services.sian import sources

    key = sources.movement_key(7)
    assert sources.valid_key(key)
    assert not sources.valid_key(key + "\n")
    assert not sources.valid_key(key + "\r\n")
