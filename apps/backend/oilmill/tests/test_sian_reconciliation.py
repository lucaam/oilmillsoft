"""ADM-4, the reconciliation and the deadlines (docs/specs/amministrazione-sian-pacchetti.md §9.6
ADM4-P11, P12; amministrazione-parere-ondata-f.md §2 "Scadenze" and P23). Time fixed on 25/11/2026
10:00 Europe/Rome."""

from datetime import timedelta

import pytest

from oilmill.models import AdminPolicy, ReconciliationItem, SianOperation
from oilmill.services import reconciliation, reconciliation_sian, sian_hooks, staff_alerts
from oilmill.services.sian import review
from oilmill.tests.factories import OilCorrectionFactory, SianOperationFactory, SianSubmissionFactory, UserFactory
from oilmill.tests.sian_helpers import NOW, TODAY, batch_line, complete, login, mark_sent, post, producer, setup_time
from oilmill.tests.stock_helpers import milled

pytestmark = pytest.mark.django_db


@pytest.fixture(autouse=True)
def fixed_time(monkeypatch):
    setup_time(monkeypatch)


def _milled_without_hooks(kg="40.00"):
    ticket, batch = milled(customer=producer(), kg=kg)
    return ticket, batch


# --- ADM4-P11 ----------------------------------------------------------------------------------------


def test_p11_a_milling_without_lines_opens_milling_without_sian_and_the_rebuild_resolves_it(client):
    ticket, batch = _milled_without_hooks()
    (finding,) = reconciliation_sian.detect([ticket])
    assert finding["code"] == "MILLING_WITHOUT_SIAN" and finding["subject"] == ("ticket", ticket.id)
    assert finding["details"] == {"batch_id": batch.id, "oil_kg": "40.00", "source_key": f"batch:{batch.id}:T0A"}
    reconciliation.refresh(ticket=ticket)
    item = ReconciliationItem.objects.get(code="MILLING_WITHOUT_SIAN", status="open")
    assert reconciliation.actions_for(item, can_close=True, admin=True, sian_confirm=True)[:3] == [
        "create_sian_draft", "open_sian_line", "record_manual_sian"]
    # the SIAN actions follow the register's permissions: the rebuild is ADMINS', the manual
    # entry sian_confirm_roles'
    assert reconciliation.actions_for(item, can_close=True, admin=False, sian_confirm=False) == ["open_sian_line", "close"]
    assert reconciliation.actions_for(item, can_close=False, admin=False, sian_confirm=True) == [
        "open_sian_line", "record_manual_sian"]
    admin = login(client, "admin")
    response = post(admin, "/api/v1/sian/operations/rebuild/", {"ticket_id": ticket.id})
    assert (response.status_code, response.json()["created"]) == (202, 1)
    item.refresh_from_db()
    assert item.status == "resolved"


def test_p11_a_revision_not_sent_is_a_sian_oil_mismatch():
    admin = UserFactory(role="admin")
    ticket, batch = complete(kg=None, liters="41.25", actor=admin)
    original = mark_sent(batch_line(batch))
    assert reconciliation_sian.detect([ticket]) == []
    from oilmill.services import compliance

    correction, applied, _w = compliance.request_correction(batch.id, {"oil_liters": "39.80", "reason": "Misura rifatta col contalitri"},
                                                            actor=admin)
    if not applied:
        compliance.approve_correction(correction.id, actor=UserFactory(role="admin"))
    (finding,) = reconciliation_sian.detect([ticket])
    revision = batch_line(batch)
    assert finding["code"] == "SIAN_OIL_MISMATCH"
    assert finding["details"] == {"batch_id": batch.id, "oil_kg": "36.46", "registered_kg": "37.79", "operation_id": revision.id,
                                  "source_key": original.source_key}
    registered = reconciliation_sian.oil_registered([ticket.id])[ticket.id]
    assert (registered["status"], registered["draft_kg"], registered["accepted_kg"], registered["operation_id"]) == (
        "draft", "36.46", "37.79", revision.id)


def test_a_discarded_draft_leaves_the_milling_without_sian():
    admin = UserFactory(role="admin")
    ticket, batch = complete(actor=admin)
    assert reconciliation_sian.detect([ticket]) == []
    review.discard(batch_line(batch).id, reason="Registrata in un altro gestionale", actor=admin)
    assert ReconciliationItem.objects.filter(code="MILLING_WITHOUT_SIAN", ticket=ticket, status="open").exists()


def test_the_reconciliation_shows_the_sian_column_and_never_reads_payments(client):
    ticket, batch = complete()
    office = login(client, "office")
    body = office.get("/api/v1/reconciliation/partite/").json()
    assert body["sian_available"] is True
    row = next(item for item in body["results"] if item["ticket_id"] == ticket.id)
    assert (row["sian"]["status"], row["sian"]["draft_kg"], row["sian"]["source_key"]) == ("draft", "48.00", f"batch:{batch.id}:T0A")


def test_the_registry_start_date_bounds_the_reconciliation():
    ticket, _batch = _milled_without_hooks()
    AdminPolicy.objects.filter(pk=1).update(sian_registry_start_date=TODAY + timedelta(days=1))
    assert reconciliation_sian.detect([ticket]) == []


# --- ADM4-P12 and P23: the deadlines -----------------------------------------------------------------


def _line(due_in, status="draft", **fields):
    return SianOperationFactory(due_date=TODAY + timedelta(days=due_in), status=status, **fields)


def test_p12_two_due_soon_and_one_overdue():
    _line(0)
    _line(2, status="confirmed")
    _line(-1, status="awaiting_second")
    _line(3)  # beyond the warning days
    _line(-5, status="accepted", submission=SianSubmissionFactory())
    _line(-5, status="cancelled")
    assert sian_hooks.due_counts(TODAY) == {"due_soon": 2, "overdue": 1}
    assert staff_alerts.summary(now=NOW)["sian_due"] == 3


def test_p12_an_exported_line_is_overdue_until_its_file_is_uploaded():
    generated = SianSubmissionFactory()
    uploaded = SianSubmissionFactory(status="uploaded", uploaded_at=NOW - timedelta(days=1))
    _line(-2, status="exported", submission=generated)
    _line(-2, status="exported", submission=uploaded)
    assert sian_hooks.due_counts(TODAY) == {"due_soon": 0, "overdue": 1}


def test_the_deadlines_api_and_its_roles(client):
    _line(1)
    office = login(client, "office")
    assert office.get("/api/v1/sian/deadlines/").json() == {"due_soon": 1, "overdue": 0, "due_warning_days": 2,
                                                             "day": TODAY.isoformat()}
    for role in ("tablet", "forklift", "viewer"):
        assert login(client, role).get("/api/v1/sian/deadlines/").status_code == 403


def test_without_the_policy_row_the_reads_take_its_defaults_and_never_create_it(client):
    ticket, _batch = _milled_without_hooks()
    _line(1)
    office = login(client, "office")
    AdminPolicy.objects.all().delete()
    assert office.get("/api/v1/sian/deadlines/").json() == {"due_soon": 1, "overdue": 0, "due_warning_days": 2,
                                                             "day": TODAY.isoformat()}
    assert office.get("/api/v1/sian/operations/?due_state=soon").json()["count"] == 1
    assert review.due_counts(TODAY) == {"due_soon": 1, "overdue": 0}
    assert [finding["code"] for finding in reconciliation_sian.detect([ticket])] == ["MILLING_WITHOUT_SIAN"]
    assert not AdminPolicy.objects.exists()


def test_p23_without_broadband_the_due_date_is_seven_days():
    AdminPolicy.objects.filter(pk=1).update(sian_no_broadband=True)
    _ticket, batch = complete()
    assert batch_line(batch).due_date == TODAY + timedelta(days=7)


def test_the_deadline_refresh_recomputes_the_deadline_check():
    admin = UserFactory(role="admin")
    _ticket, batch = complete(actor=admin)
    operation = batch_line(batch)
    review.check([operation.id], actor=admin)
    SianOperation.objects.filter(pk=operation.pk).update(due_date=TODAY - timedelta(days=1))
    assert sian_hooks.deadline_refresh.apply().get() == 1
    operation.refresh_from_db()
    deadline = next(result for result in operation.check_results if result["code"] == "deadline")
    assert (deadline["passed"], deadline["days_late"]) == (False, 1)
    assert sian_hooks.deadline_refresh.apply().get() == 0  # nothing changed since


def test_the_daily_digest_counts_the_sian_deadlines(django_capture_on_commit_callbacks):
    _line(0)
    _line(-1)
    with django_capture_on_commit_callbacks(execute=True):
        counts = staff_alerts.run_digest(now=NOW)
    assert counts["sian.due"] == 2


def test_a_pending_correction_does_not_open_a_reconciliation_point_by_itself():
    ticket, batch = complete()
    OilCorrectionFactory(batch=batch)
    assert reconciliation_sian.detect([ticket]) == []
