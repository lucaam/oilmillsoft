"""ADM-4, the outcome of a submission (docs/specs/amministrazione-sian-pacchetti.md §9.6 ADM4-P08;
amministrazione-parere-ondata-f.md §2 decision 8): uploaded, then the outcome per line from the
adapter's file or in JSON, atomic. Time fixed on 25/11/2026 10:00 Europe/Rome."""

import pytest
from django.core.files.uploadedfile import SimpleUploadedFile

from oilmill.models import AuditEvent, SianOperation, SianSubmission
from oilmill.tests.sian_helpers import TODAY, batch_line, complete, confirm_all, login, post, setup_time

pytestmark = pytest.mark.django_db
URL = "/api/v1/sian/submissions/"
DOCUMENT = {"customer_document_number": "DDT 7", "customer_document_date": TODAY}


@pytest.fixture(autouse=True)
def fixed_time(monkeypatch):
    setup_time(monkeypatch)


@pytest.fixture
def admin(client):
    return login(client, "admin")


def _submission(admin, n=2):
    lines = []
    for _index in range(n):
        _ticket, batch = complete(weighing_fields=DOCUMENT)
        lines.append(batch_line(batch))
    confirm_all(lines, admin.user)
    body = post(admin, URL, {"ids": [item.id for item in lines]}).json()
    return SianSubmission.objects.get(pk=body["id"]), [SianOperation.objects.get(pk=item.pk) for item in lines]


def _outcome(admin, submission, lines, **body):
    return post(admin, f"{URL}{submission.id}/outcome/", {"lines": lines, **body})


def test_the_outcome_needs_the_file_uploaded_first(admin):
    submission, (first, _second) = _submission(admin)
    response = _outcome(admin, submission, [{"operation_id": first.id, "outcome": "accepted", "sian_operation_number": "1"}])
    assert (response.status_code, response.json()["code"]) == (409, "not_uploaded")
    response = post(admin, f"{URL}{submission.id}/uploaded/")
    assert response.status_code == 200 and response.json()["status"] == "uploaded"
    assert post(admin, f"{URL}{submission.id}/uploaded/").json()["code"] == "already_uploaded"
    assert AuditEvent.objects.filter(event_type="sian.uploaded").count() == 1


def test_p08_accepted_rejected_and_processing_in_json(admin):
    submission, lines = _submission(admin, 3)
    first, second, third = lines
    post(admin, f"{URL}{submission.id}/uploaded/")
    response = _outcome(admin, submission, [
        {"operation_id": first.id, "outcome": "accepted", "sian_operation_number": "2026/0001"},
        {"operation_id": second.id, "outcome": "rejected", "message": "Recipiente sconosciuto"},
        {"operation_id": third.id, "outcome": "processing"},
    ])
    assert response.status_code == 200, response.content
    body = response.json()
    assert body["counts"] == {"accepted": 1, "accepted_with_errors": 0, "rejected": 1, "processing": 1}
    assert body["submission"]["status"] == "outcome_imported" and body["submission"]["outcome_status"] == "processing"
    first.refresh_from_db()
    second.refresh_from_db()
    third.refresh_from_db()
    assert (first.status, first.sian_operation_number) == ("accepted", "2026/0001")
    assert (second.status, second.outcome_message) == ("rejected", "Recipiente sconosciuto")
    assert third.status == "exported"  # processing changes nothing
    (revision,) = body["revision_ids"]
    new = SianOperation.objects.get(pk=revision)
    assert (new.source_key, new.revision, new.status, new.corrects_id, new.action) == (second.source_key, 1, "draft", second.id, "insert")
    assert "Recipiente sconosciuto" in new.correction_reason
    # the rest of the outcome later: processing → accepted with errors
    response = _outcome(admin, submission, [{"operation_id": third.id, "outcome": "accepted_with_errors",
                                              "sian_operation_number": "2026/0003", "message": "Data corretta d'ufficio"}])
    assert response.json()["submission"]["outcome_status"] == "acquired_with_errors"
    third.refresh_from_db()
    assert third.status == "accepted_with_errors"


def test_p08_a_line_of_another_file_is_a_400_and_nothing_changes(admin):
    submission, (first, _second) = _submission(admin)
    _other, (foreign, _x) = _submission(admin)
    post(admin, f"{URL}{submission.id}/uploaded/")
    response = _outcome(admin, submission, [
        {"operation_id": first.id, "outcome": "accepted", "sian_operation_number": "2026/0001"},
        {"operation_id": foreign.id, "outcome": "accepted", "sian_operation_number": "2026/0002"},
    ])
    assert (response.status_code, response.json()["code"], response.json()["operation_id"]) == (400, "outcome_line_unknown", foreign.id)
    first.refresh_from_db()
    assert first.status == "exported"
    assert SianSubmission.objects.get(pk=submission.id).status == "uploaded"


def test_the_outcome_validations(admin):
    submission, (first, _second) = _submission(admin)
    post(admin, f"{URL}{submission.id}/uploaded/")
    assert _outcome(admin, submission, [{"operation_id": first.id, "outcome": "accepted"}]).json()["code"] == "outcome_number_required"
    assert _outcome(admin, submission, [{"operation_id": first.id, "outcome": "maybe"}]).json()["code"] == "invalid_outcome"
    assert _outcome(admin, submission, []).json()["code"] == "invalid_outcome"
    _outcome(admin, submission, [{"operation_id": first.id, "outcome": "accepted", "sian_operation_number": "2026/0001"}])
    again = _outcome(admin, submission, [{"operation_id": first.id, "outcome": "accepted", "sian_operation_number": "2026/0001"}])
    assert again.status_code == 200  # the same outcome again is a no-op
    conflict = _outcome(admin, submission, [{"operation_id": first.id, "outcome": "rejected"}])
    assert (conflict.status_code, conflict.json()["code"]) == (409, "outcome_conflict")


def test_p08_the_adapters_outcome_file(admin):
    submission, (first, second) = _submission(admin)
    post(admin, f"{URL}{submission.id}/uploaded/")
    content = ("id_riga;revisione;esito;numero_operazione_sian;messaggio\n"
               f"{first.id};0;ACQUISITA;2026/0101;\n"
               f"{second.id};0;IN_LAVORAZIONE;;\n").encode("utf-8")
    response = admin.post(f"{URL}{submission.id}/outcome/", {"file": SimpleUploadedFile("esiti.csv", content, "text/csv")})
    assert response.status_code == 200, response.content
    first.refresh_from_db()
    assert (first.status, first.sian_operation_number) == ("accepted", "2026/0101")
    submission.refresh_from_db()
    assert submission.outcome_sha256 and submission.outcome_imported_by == admin.user
    bad = admin.post(f"{URL}{submission.id}/outcome/", {"file": SimpleUploadedFile("esiti.csv", b"a;b\n1;2\n", "text/csv")})
    assert (bad.status_code, bad.json()["code"]) == (400, "invalid_outcome_file")
    wrong_revision = (f"id_riga;revisione;esito;numero_operazione_sian;messaggio\n{second.id};5;ACQUISITA;1;\n").encode()
    response = admin.post(f"{URL}{submission.id}/outcome/", {"file": SimpleUploadedFile("esiti.csv", wrong_revision, "text/csv")})
    assert response.json()["code"] == "outcome_line_unknown"


def test_the_outcome_is_for_the_policy_roles(client, admin):
    submission, (first, _second) = _submission(admin)
    office = login(client, "office")
    assert post(office, f"{URL}{submission.id}/uploaded/").status_code == 403
    assert _outcome(office, submission, [{"operation_id": first.id, "outcome": "processing"}]).status_code == 403
    audit = AuditEvent.objects.filter(event_type="sian.outcome_imported")
    assert not audit.exists()
