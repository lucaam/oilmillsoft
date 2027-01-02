"""ADM-4, review and confirmation (docs/specs/amministrazione-sian-pacchetti.md §9.6 ADM4-P04,
P06; amministrazione-parere-ondata-f.md §2 decisions 3, 5, 7 and the deadline's reason): edits of
a draft, confirmation with four eyes, withdrawal, discard, revisions, manual entries, through the
API with the role matrix. Time fixed on 25/11/2026 10:00 Europe/Rome."""

import threading
from datetime import timedelta

import pytest
from django.db import close_old_connections, connection
from django.test import Client

from oilmill.models import AdminPolicy, AuditEvent, SianOperation
from oilmill.services.sian import review
from oilmill.tests.factories import UserFactory
from oilmill.tests.sian_helpers import (
    NOW,
    REASON,
    ROLES,
    TODAY,
    batch_line,
    complete,
    deposit,
    login,
    mark_sent,
    patch,
    post,
    producer,
    setup_time,
    tank,
)

pytestmark = pytest.mark.django_db
URL = "/api/v1/sian/operations/"
ACK = ["code_unverified"]


@pytest.fixture(autouse=True)
def fixed_time(monkeypatch):
    setup_time(monkeypatch)


def _draft():
    _ticket, batch = complete(weighing_fields={"customer_document_number": "DDT 7", "customer_document_date": TODAY})
    return batch_line(batch), batch


def _confirm(client, ids, **body):
    return post(client, f"{URL}confirm/", {"ids": ids, **body})


# --- ADM4-P04: the derived fields ------------------------------------------------------------------


def test_p04_a_patch_of_the_oil_is_refused_the_document_is_accepted_with_a_reason(client):
    operation, _batch = _draft()
    office = login(client, "office")
    response = patch(office, f"{URL}{operation.id}/", {"oil_kg": "50.00", "reason": REASON})
    assert response.status_code == 400
    assert (response.json()["code"], response.json()["field"], response.json()["hint"]) == ("field_derived", "oil_kg", "quantity")
    assert "correggi l'olio misurato" in response.json()["detail"]
    for field in ("customer_id", "tank_id", "certification", "status", "bottling_run_id"):
        assert patch(office, f"{URL}{operation.id}/", {field: 1, "reason": REASON}).json()["code"] == "field_derived", field
    assert patch(office, f"{URL}{operation.id}/", {"document_number": "DDT 8"}).json()["code"] == "reason_required"
    assert patch(office, f"{URL}{operation.id}/", {"colour": "green", "reason": REASON}).json()["code"] == "unknown_field"
    response = patch(office, f"{URL}{operation.id}/", {"document_number": "DDT 8", "notes": "Il cliente ha corretto il DDT",
                                                      "reason": REASON})
    assert response.status_code == 200, response.content
    assert (response.json()["document_number"], response.json()["notes"]) == ("DDT 8", "Il cliente ha corretto il DDT")
    event = AuditEvent.objects.get(event_type="sian.draft_edited")
    assert (event.actor, event.payload["fields"], event.payload["reason"]) == (office.user, ["document_number", "notes"], REASON)
    assert event.before == {"document_number": "DDT 7", "has_notes": False}
    assert "Il cliente" not in str(event.after)  # the notes only as changed


def test_p04_the_date_of_a_t0a_moves_within_its_bounds_only(client):
    operation, _batch = _draft()
    admin = login(client, "admin")
    response = patch(admin, f"{URL}{operation.id}/", {"operation_date": (TODAY - timedelta(days=1)).isoformat(), "reason": REASON})
    assert response.status_code == 400 and response.json()["code"] == "invalid_date"
    assert response.json()["min"] == response.json()["max"] == TODAY.isoformat()


def test_p04_the_category_of_a_load_is_editable_the_code_is_derived(client):
    operation, _batch = _draft()
    office = login(client, "office")
    assert patch(office, f"{URL}{operation.id}/", {"category": "lampante", "reason": REASON}).json()["category"] == "lampante"
    assert patch(office, f"{URL}{operation.id}/", {"category": "olio buono", "reason": REASON}).json()["code"] == "invalid_category"
    assert patch(office, f"{URL}{operation.id}/", {"code": "T0B", "reason": REASON}).json()["code"] == "field_derived"


def test_the_category_at_the_end_of_a_load_is_derived_with_its_own_hint(client):
    operation, _batch = _draft()
    office = login(client, "office")
    refused = patch(office, f"{URL}{operation.id}/", {"category_end": "evo", "reason": REASON})
    assert (refused.status_code, refused.json()["code"], refused.json()["field"], refused.json().get("hint")) == (
        400, "field_derived", "category_end", "category_end")
    assert refused.json()["detail"] == "La categoria finale cambia solo con un travaso (T12, M1, M2) o un cambio di categoria."


def test_the_office_does_not_classify_the_oil_of_a_milling_in_its_draft_without_the_analysis(client):
    storage = tank()
    _ticket, batch = deposit(storage)
    t0b = batch_line(batch, "T0B")
    office = login(client, "office")
    for category in ("evo", "virgin"):
        response = patch(office, f"{URL}{t0b.id}/", {"category": category, "reason": REASON})
        body = response.json()
        assert (response.status_code, body["code"], body["field"], body["category"]) == (
            409, "category_requires_classification", "category", category)
    t0b.refresh_from_db()
    assert t0b.category == "pending"
    assert not AuditEvent.objects.filter(event_type="sian.draft_edited").exists()


def test_with_the_analysis_of_its_partita_the_office_classifies_the_milled_oil_in_its_draft(client):
    from oilmill.services import quality
    from oilmill.tests import quality_helpers as qh
    from oilmill.tests.factories import LaboratoryFactory, TastingPanelFactory

    qh.seed()
    ticket, batch = deposit(tank())
    t0b = batch_line(batch, "T0B")
    office = login(client, "office")
    # the choices of the draft follow the same rule: without the analysis the policy blocks evo and virgin
    assert office.get(f"{URL}{t0b.id}/").json().get("category_choices") == ["lampante", "pending"]
    sample = quality.create_sample({"ticket_id": ticket.id, "purpose": "classification", "laboratory_id": LaboratoryFactory().id,
                                    "sent_to_lab_on": TODAY.isoformat()}, actor=None)
    analysis, _warnings = quality.create_analysis({"sample_id": sample.id, "report_number": "RdP-P1", "report_date": TODAY.isoformat(),
                                                   "panel_id": TastingPanelFactory().id, **qh.EVO_AT_LIMIT}, actor=None)
    assert office.get(f"{URL}{t0b.id}/").json()["category_choices"] == ["evo", "virgin", "lampante", "pending"]
    response = patch(office, f"{URL}{t0b.id}/", {"category": "evo", "reason": REASON})
    assert (response.status_code, response.json().get("category")) == (200, "evo"), response.content
    # a voided analysis is no analysis
    patch(office, f"{URL}{t0b.id}/", {"category": "pending", "reason": REASON})
    quality.void_analysis(analysis.id, reason="Rapporto sostituito dal laboratorio", actor=None)
    refused = patch(office, f"{URL}{t0b.id}/", {"category": "evo", "reason": REASON})
    assert (refused.status_code, refused.json()["code"]) == (409, "category_requires_classification")


def test_an_analysis_of_the_tank_after_the_load_justifies_the_category_of_the_milled_oil(client):
    from oilmill.tests import quality_helpers as qh

    qh.seed()
    customer = producer()
    storage = tank()
    _ticket, batch = deposit(storage, customer=customer)
    t0b = batch_line(batch, "T0B")
    qh.sample_and_analysis(storage, customer)
    office = login(client, "office")
    assert office.get(f"{URL}{t0b.id}/").json()["category_choices"] == ["evo", "virgin", "lampante", "pending"]
    response = patch(office, f"{URL}{t0b.id}/", {"category": "evo", "reason": REASON})
    assert (response.status_code, response.json().get("category")) == (200, "evo"), response.content


def test_the_draft_takes_only_the_category_its_analysis_proves_and_names_that_analysis(client):
    from oilmill.tests import quality_helpers as qh

    qh.seed()
    customer = producer()
    storage = tank()
    _ticket, batch = deposit(storage, customer=customer)
    t0b = batch_line(batch, "T0B")
    _sample, analysis = qh.sample_and_analysis(storage, customer, body=qh.values(free_acidity="1.50"))  # a virgin oil
    office = login(client, "office")
    url = f"{URL}{t0b.id}/"
    assert office.get(url).json()["category_choices"] == ["virgin", "lampante", "pending"]
    refused = patch(office, url, {"category": "evo", "reason": REASON})
    assert (refused.status_code, refused.json()["code"], refused.json()["category"], refused.json()["analysis_ids"]) == (
        409, "analysis_does_not_support_category", "evo", [analysis.id])
    assert "missing" not in refused.json()  # a value out of the limits, not a parameter missing
    assert SianOperation.objects.get(pk=t0b.pk).category == "pending"
    assert not AuditEvent.objects.filter(event_type="sian.draft_edited").exists()
    accepted = patch(office, url, {"category": "virgin", "reason": REASON})
    assert (accepted.status_code, accepted.json()["category"], accepted.json()["category_analysis_id"]) == (
        200, "virgin", analysis.id), accepted.content
    assert SianOperation.objects.get(pk=t0b.pk).category_analysis_id == analysis.id
    edited = AuditEvent.objects.get(event_type="sian.draft_edited")
    assert (edited.payload["fields"], edited.after) == (["category", "category_analysis_id"],
                                                        {"category": "virgin", "category_analysis_id": analysis.id})
    # back "in attesa": no analysis behind it
    assert patch(office, url, {"category": "pending", "reason": REASON}).json()["category_analysis_id"] is None


def test_an_analysis_without_the_panel_proves_no_category_of_the_draft_and_names_what_it_misses(client):
    from oilmill.tests import quality_helpers as qh

    qh.seed()
    customer = producer()
    storage = tank()
    _ticket, batch = deposit(storage, customer=customer)
    t0b = batch_line(batch, "T0B")
    _sample, analysis = qh.sample_and_analysis(storage, customer, body=qh.values(median_defect=None, median_fruity=None))
    office = login(client, "office")
    url = f"{URL}{t0b.id}/"
    # stricter than the classification, which lets a missing parameter be confirmed: the oil stays "in attesa"
    assert office.get(url).json()["category_choices"] == ["lampante", "pending"]
    refused = patch(office, url, {"category": "evo", "reason": REASON})
    assert (refused.status_code, refused.json()["code"], refused.json()["analysis_ids"], refused.json().get("missing")) == (
        409, "analysis_does_not_support_category", [analysis.id], ["median_defect", "median_fruity"])
    assert SianOperation.objects.get(pk=t0b.pk).category == "pending"


def test_the_milling_s_category_follows_the_analysis_policy_of_the_classification(client):
    _ticket, batch = complete()
    t0a = batch_line(batch)
    office = login(client, "office")
    # the lampante asks a confirmation with a reason by default: the reason of the edit is that one
    assert patch(office, f"{URL}{t0a.id}/", {"category": "lampante", "reason": REASON}).status_code == 200
    AdminPolicy.objects.filter(pk=1).update(classification_analysis_required_lampante="block")
    response = patch(office, f"{URL}{t0a.id}/", {"category": "pending", "reason": REASON})
    assert (response.status_code, response.json()["category"]) == (200, "pending")  # back to "in attesa": always
    assert patch(office, f"{URL}{t0a.id}/", {"category": "lampante", "reason": REASON}).json()["code"] == (
        "category_requires_classification")
    AdminPolicy.objects.filter(pk=1).update(classification_analysis_required="confirm")
    assert patch(office, f"{URL}{t0a.id}/", {"category": "evo", "reason": REASON}).json()["category"] == "evo"


def test_p04_a_confirmed_line_is_not_editable_a_sent_one_is_immutable(client):
    operation, _batch = _draft()
    office = login(client, "office")
    SianOperation.objects.filter(pk=operation.pk).update(status="confirmed")
    response = patch(office, f"{URL}{operation.id}/", {"notes": "x", "reason": REASON})
    assert (response.status_code, response.json()["code"]) == (409, "draft_not_editable")
    mark_sent(operation)
    response = patch(office, f"{URL}{operation.id}/", {"notes": "x", "reason": REASON})
    assert (response.status_code, response.json()["code"]) == (409, "line_immutable")


# --- ADM4-P06: the confirmation ----------------------------------------------------------------------


def test_p06_a_warning_not_acknowledged_asks_for_the_confirmation(client):
    operation, _batch = _draft()
    admin = login(client, "admin")
    response = _confirm(admin, [operation.id])
    assert response.status_code == 200
    (row,) = response.json()["results"]
    assert (row["outcome"], [warning["code"] for warning in row["warnings"]]) == ("confirmation_required", ["code_unverified"])
    operation.refresh_from_db()
    assert operation.status == "draft" and operation.check_results  # the results are kept
    response = _confirm(admin, [operation.id], acknowledge=ACK)
    (row,) = response.json()["results"]
    assert (row["outcome"], row["status"]) == ("confirmed", "confirmed")
    operation.refresh_from_db()
    assert (operation.status, operation.confirmed_by, operation.registration_seq) == ("confirmed", admin.user, row["registration_seq"])
    assert operation.content_snapshot["oil_kg"] == "48.00" and operation.content_snapshot["code"] == "T0A"
    event = AuditEvent.objects.get(event_type="sian.confirmed")
    assert (event.actor, event.payload["acknowledged"]) == (admin.user, ["code_unverified"])
    assert response.json()["counts"]["confirmed"] == 1


def test_p06_a_block_excludes_the_line_and_the_others_go_on(client):
    good, _batch = _draft()
    _ticket, other = complete(customer=producer(cuaa=""), weighing_fields={"customer_document_number": "DDT 9"})
    bad = batch_line(other)
    admin = login(client, "admin")
    rows = {row["id"]: row for row in _confirm(admin, [good.id, bad.id], acknowledge=ACK).json()["results"]}
    assert rows[good.id]["outcome"] == "confirmed"
    assert (rows[bad.id]["outcome"], [check["code"] for check in rows[bad.id]["checks"]]) == ("check_failed", ["subject_code"])


def test_p06_the_office_with_the_admins_policy_gets_a_403(client):
    operation, _batch = _draft()
    office = login(client, "office")
    assert _confirm(office, [operation.id], acknowledge=ACK).status_code == 403
    AdminPolicy.objects.filter(pk=1).update(sian_confirm_roles="staff")
    assert _confirm(office, [operation.id], acknowledge=ACK).json()["results"][0]["outcome"] == "confirmed"


@pytest.mark.parametrize("role", ROLES + (None,))
def test_the_role_matrix_of_the_confirmation(client, role):
    operation, _batch = _draft()
    if role is None:
        assert _confirm(client, [operation.id]).status_code in (401, 403)
        return
    expected = 200 if role in ("superuser", "admin") else 403
    assert _confirm(login(client, role), [operation.id], acknowledge=ACK).status_code == expected


def test_p06_four_eyes_the_same_user_is_refused_a_second_admin_confirms(client):
    AdminPolicy.objects.filter(pk=1).update(sian_four_eyes=True)
    operation, _batch = _draft()
    first = login(client, "admin")
    (row,) = _confirm(first, [operation.id], acknowledge=ACK).json()["results"]
    assert row["outcome"] == "awaiting_second"
    response = _confirm(first, [operation.id], acknowledge=ACK)
    assert (response.status_code, response.json()["code"]) == (409, "four_eyes_same_user")
    second = login(Client(), "admin")
    (row,) = _confirm(second, [operation.id], acknowledge=ACK).json()["results"]
    assert row["outcome"] == "confirmed"
    operation.refresh_from_db()
    assert (operation.confirmed_by, operation.second_confirmed_by, operation.status) == (first.user, second.user, "confirmed")
    assert AuditEvent.objects.filter(event_type="sian.second_confirmed", actor=second.user).exists()


def test_a_revision_of_a_line_sent_needs_four_eyes_by_default(client):
    operation, batch = _draft()
    mark_sent(operation)
    admin = login(client, "admin")
    response = post(admin, f"{URL}{operation.id}/rettifica/", {"reason": "Numero del documento sbagliato"})
    assert response.status_code == 201, response.content
    revision = response.json()
    assert (revision["revision"], revision["action"], revision["corrects_id"], revision["status"]) == (1, "update", operation.id, "draft")
    (row,) = _confirm(admin, [revision["id"]], acknowledge=ACK).json()["results"]
    assert row["outcome"] == "awaiting_second"
    AdminPolicy.objects.filter(pk=1).update(sian_rettifica_four_eyes=False)
    other, _batch = _draft()
    mark_sent(other)
    second = review.rettifica(other.id, reason="Numero del documento sbagliato", actor=admin.user)
    (row,) = _confirm(admin, [second.id], acknowledge=ACK).json()["results"]
    assert row["outcome"] == "confirmed"


def test_a_late_registration_is_acknowledged_with_a_reason(client):
    operation, _batch = _draft()
    SianOperation.objects.filter(pk=operation.pk).update(due_date=TODAY - timedelta(days=1))
    admin = login(client, "admin")
    (row,) = _confirm(admin, [operation.id], acknowledge=ACK + ["deadline"]).json()["results"]
    assert row["outcome"] == "confirmation_required"
    assert [warning.get("reason_required") for warning in row["warnings"]] == [True]
    reason = {"code": "sian_malfunction", "text": "Attestazione AGEA n. 123 del 24/11"}
    (row,) = _confirm(admin, [operation.id], acknowledge=ACK + ["deadline"], deadline_reason=reason).json()["results"]
    assert row["outcome"] == "confirmed"
    event = AuditEvent.objects.get(event_type="sian.confirmed")
    assert (event.payload["deadline_reason_code"], event.payload["deadline_reason"]) == ("sian_malfunction", reason["text"])


def test_the_confirmation_needs_the_review_of_a_line_changed_after_a_confirmation(client):
    operation, _batch = _draft()
    SianOperation.objects.filter(pk=operation.pk).update(needs_review=True)
    admin = login(client, "admin")
    (row,) = _confirm(admin, [operation.id], acknowledge=ACK).json()["results"]
    assert [warning["code"] for warning in row["warnings"]] == ["needs_review"]
    (row,) = _confirm(admin, [operation.id], acknowledge=ACK + ["needs_review"]).json()["results"]
    assert row["outcome"] == "confirmed"
    operation.refresh_from_db()
    assert operation.needs_review is False


def test_lines_that_are_not_drafts_and_unknown_ids(client):
    operation, _batch = _draft()
    mark_sent(operation)
    admin = login(client, "admin")
    rows = _confirm(admin, [operation.id, 999999], acknowledge=ACK).json()["results"]
    assert [(row["id"], row["outcome"]) for row in rows] == [(operation.id, "not_confirmable"), (999999, "not_found")]
    assert _confirm(admin, []).json()["code"] == "invalid_ids"
    assert _confirm(admin, ["1"]).json()["code"] == "invalid_ids"


@pytest.mark.django_db(transaction=True)
def test_two_concurrent_confirmations_give_one_confirmation_and_one_progressive(monkeypatch):
    setup_time(monkeypatch)
    operation, _batch = _draft()
    users = [UserFactory(role="admin"), UserFactory(role="admin")]
    outcomes, barrier = [], threading.Barrier(2)

    def run(user):
        try:
            barrier.wait()
            outcomes.append(review.confirm([operation.id], actor=user, acknowledge=ACK)[0][0]["outcome"])
        finally:
            close_old_connections()

    threads = [threading.Thread(target=run, args=(user,)) for user in users]
    for thread in threads:
        thread.start()
    for thread in threads:
        thread.join()
    connection.close()
    assert sorted(outcomes) == ["confirmed", "not_confirmable"]
    operation.refresh_from_db()
    assert operation.registration_seq is not None
    assert AuditEvent.objects.filter(event_type="sian.confirmed").count() == 1


# --- unconfirm, discard, revision, manual -----------------------------------------------------------


def test_the_withdrawal_of_a_confirmation(client):
    operation, _batch = _draft()
    admin = login(client, "admin")
    _confirm(admin, [operation.id], acknowledge=ACK)
    assert post(admin, f"{URL}{operation.id}/unconfirm/", {}).json()["code"] == "reason_required"
    response = post(admin, f"{URL}{operation.id}/unconfirm/", {"reason": "Il documento è da verificare"})
    assert response.status_code == 200 and response.json()["status"] == "draft"
    operation.refresh_from_db()
    assert operation.confirmed_by is None and operation.content_snapshot is None and operation.registration_seq is not None
    response = post(admin, f"{URL}{operation.id}/unconfirm/", {"reason": "Il documento è da verificare"})
    assert (response.status_code, response.json()["code"]) == (409, "not_confirmed")
    office = login(Client(), "office")
    assert post(office, f"{URL}{operation.id}/unconfirm/", {"reason": "Il documento è da verificare"}).status_code == 403


def test_the_discard_of_a_draft(client):
    operation, _batch = _draft()
    admin = login(client, "admin")
    response = post(admin, f"{URL}{operation.id}/discard/", {"reason": "Registrata a mano sul portale"})
    assert response.status_code == 200
    body = response.json()
    assert (body["status"], body["cancel_kind"], body["discarded"]["reason"]) == ("cancelled", "discarded", "Registrata a mano sul portale")
    assert post(admin, f"{URL}{operation.id}/discard/", {"reason": "Registrata a mano sul portale"}).json()["code"] == "not_draft"
    sent, _batch = _draft()
    mark_sent(sent)
    assert post(admin, f"{URL}{sent.id}/discard/", {"reason": "Registrata a mano sul portale"}).json()["code"] == "line_immutable"


def test_the_revision_rules(client):
    operation, _batch = _draft()
    admin = login(client, "admin")
    response = post(admin, f"{URL}{operation.id}/rettifica/", {"reason": "Numero del documento sbagliato"})
    assert (response.status_code, response.json()["code"]) == (409, "rettifica_requires_sent")
    mark_sent(operation)
    post(admin, f"{URL}{operation.id}/rettifica/", {"reason": "Numero del documento sbagliato"})
    response = post(admin, f"{URL}{operation.id}/rettifica/", {"reason": "Numero del documento sbagliato"})
    assert (response.status_code, response.json()["code"]) == (409, "rettifica_exists")
    other, _batch = _draft()
    mark_sent(other)
    # MEDIO 3: the fact is still there, a cancellation would be undone by the next sync
    response = post(admin, f"{URL}{other.id}/rettifica/", {"reason": "Registrazione da annullare", "action": "cancel"})
    assert (response.status_code, response.json()["code"], response.json()["source_key"]) == (409, "source_present",
                                                                                              other.source_key)
    assert SianOperation.objects.filter(source_key=other.source_key).count() == 1
    # a line recorded by hand with no fact behind it is cancelled with the original's kg
    manual = post(admin, f"{URL}manual/", {"code": "Z", "operation_date": TODAY.isoformat(), "sian_operation_number": "2026/77",
                                           "reason": "Operazione registrata sul portale", "oil_kg": "48.00",
                                           "notes": "Rettifica inventariale concordata"}).json()
    response = post(admin, f"{URL}{manual['id']}/rettifica/", {"reason": "Registrazione da annullare", "action": "cancel"})
    assert (response.status_code, response.json()["action"], response.json()["oil_kg"]) == (201, "cancel", "48.00")


def test_a_manual_entry_takes_the_place_of_the_draft(client):
    operation, batch = _draft()
    admin = login(client, "admin")
    body = {"source_key": operation.source_key, "sian_operation_number": "2026/555", "operation_date": TODAY.isoformat(),
            "reason": "Inserita sul portale durante il guasto"}
    response = post(admin, f"{URL}manual/", body)
    assert response.status_code == 201, response.content
    data = response.json()
    assert (data["id"], data["status"], data["manual_entry"], data["sian_operation_number"]) == (operation.id, "accepted", True, "2026/555")
    assert data["registration_seq"] is not None
    assert post(admin, f"{URL}manual/", body).json()["code"] == "already_sent"
    assert post(admin, f"{URL}manual/", {**body, "source_key": "batch:x"}).json()["code"] == "invalid_source_key"
    assert post(admin, f"{URL}manual/", {**body, "source_key": "batch:999999:T0A"}).json()["code"] == "source_unknown"
    assert post(admin, f"{URL}manual/", {**body, "sian_operation_number": ""}).json()["code"] == "sian_number_required"
    assert AuditEvent.objects.filter(event_type="sian.manual_recorded", payload__sian_operation_number="2026/555").exists()


# --- the manual entry under the four eyes and the blocking checks ---------------------------------------------


def _manual(key, number="2026/555"):
    return {"source_key": key, "sian_operation_number": number, "operation_date": TODAY.isoformat(),
            "reason": "Inserita sul portale durante il guasto"}


def test_with_four_eyes_a_manual_entry_of_one_user_waits_for_a_second_user(client):
    AdminPolicy.objects.filter(pk=1).update(sian_four_eyes=True)
    operation, _batch = _draft()
    first = login(client, "admin")
    response = post(first, f"{URL}manual/", _manual(operation.source_key))
    assert response.status_code == 201, response.content
    body = response.json()
    assert (body["status"], body["manual_entry"], body["sian_operation_number"], body["confirmed_by"], body["second_confirmed_by"]) == (
        "awaiting_second", False, "", first.user.username, None)
    assert body["manual_pending"] == {"sian_operation_number": "2026/555", "operation_date": TODAY.isoformat()}
    same = _confirm(first, [operation.id], acknowledge=ACK)
    assert (same.status_code, same.json()["code"]) == (409, "four_eyes_same_user")
    # entered again by the same user (a number corrected): the entry waits with the new number, never closed by them
    again = post(first, f"{URL}manual/", _manual(operation.source_key, "2026/556"))
    assert (again.status_code, again.json()["status"], again.json()["manual_pending"]["sian_operation_number"]) == (
        201, "awaiting_second", "2026/556")
    operation.refresh_from_db()
    assert (operation.status, operation.sian_operation_number) == ("awaiting_second", "")
    second = login(Client(), "admin")
    (row,) = _confirm(second, [operation.id], acknowledge=ACK).json()["results"]
    assert row["outcome"] == "accepted"
    operation.refresh_from_db()
    assert (operation.status, operation.manual_entry, operation.sian_operation_number, operation.confirmed_by, operation.second_confirmed_by) == (
        "accepted", True, "2026/556", first.user, second.user)
    assert operation.outcome_message == "Inserita a mano sul portale SIAN: Inserita sul portale durante il guasto"
    assert "manual_pending" not in operation.content_snapshot
    assert AuditEvent.objects.filter(event_type="sian.second_confirmed", actor=second.user, target_id=str(operation.id)).exists()


def test_with_four_eyes_the_user_who_confirmed_a_line_enters_it_by_hand_and_another_closes_it(client):
    AdminPolicy.objects.filter(pk=1).update(sian_four_eyes=True)
    operation, _batch = _draft()
    first = login(client, "admin")
    assert _confirm(first, [operation.id], acknowledge=ACK).json()["results"][0]["outcome"] == "awaiting_second"
    response = post(first, f"{URL}manual/", _manual(operation.source_key))
    assert (response.status_code, response.json()["status"], response.json()["manual_pending"]["sian_operation_number"]) == (
        201, "awaiting_second", "2026/555")
    assert _confirm(first, [operation.id], acknowledge=ACK).json()["code"] == "four_eyes_same_user"
    (row,) = _confirm(login(Client(), "admin"), [operation.id], acknowledge=ACK).json()["results"]
    assert row["outcome"] == "accepted"


def test_the_entry_of_a_line_another_user_confirmed_is_reviewed_again_by_another_user(client):
    from oilmill.models import MillingBatch

    AdminPolicy.objects.filter(pk=1).update(sian_four_eyes=True)
    operation, batch = _draft()
    first = login(client, "admin")
    assert _confirm(first, [operation.id], acknowledge=ACK).json()["results"][0]["outcome"] == "awaiting_second"
    MillingBatch.objects.filter(pk=batch.pk).update(oil_kg="47.00")  # the content changed since that confirmation
    second = login(Client(), "admin")
    late = (TODAY - timedelta(days=1)).isoformat()  # a date nobody reviewed yet
    response = post(second, f"{URL}manual/", {**_manual(operation.source_key), "operation_date": late})
    assert response.status_code == 201, response.content
    body = response.json()
    assert (body["status"], body["confirmed_by"], body["second_confirmed_by"], body["oil_kg"]) == (
        "awaiting_second", second.user.username, None, "47.00")
    assert body["manual_pending"] == {"sian_operation_number": "2026/555", "operation_date": late}
    assert _confirm(second, [operation.id], acknowledge=ACK).json()["code"] == "four_eyes_same_user"
    (row,) = _confirm(first, [operation.id], acknowledge=ACK).json()["results"]  # the first user closes it
    assert row["outcome"] == "accepted", row
    operation.refresh_from_db()
    assert (operation.status, operation.operation_date.isoformat(), str(operation.oil_kg), operation.confirmed_by,
            operation.second_confirmed_by) == ("accepted", late, "47.00", second.user, first.user)


def test_without_four_eyes_a_manual_entry_is_accepted_at_once(client):
    operation, _batch = _draft()
    response = post(login(client, "admin"), f"{URL}manual/", _manual(operation.source_key))
    assert (response.status_code, response.json()["status"], response.json()["manual_pending"]) == (201, "accepted", None)


def test_a_manual_entry_is_refused_by_a_blocking_check_as_a_confirmation(client):
    _ticket, batch = complete(customer=producer(cuaa=""), weighing_fields={"customer_document_number": "DDT 9"})
    operation = batch_line(batch)
    response = post(login(client, "admin"), f"{URL}manual/", _manual(operation.source_key))
    assert (response.status_code, response.json()["code"], [check["code"] for check in response.json()["checks"]]) == (
        409, "check_failed", ["subject_code"])
    operation.refresh_from_db()
    assert (operation.status, operation.manual_entry, operation.registration_seq) == ("draft", False, None)
    assert not AuditEvent.objects.filter(event_type="sian.manual_recorded").exists()


def _without_fact_body(storage, **fields):
    return {"code": "O0", "operation_date": TODAY.isoformat(), "sian_operation_number": "2026/O0-1", "tank_id": storage.id,
            "reason": "Classificazione inserita sul portale", "oil_kg": "100.00", "category": "pending", "category_end": "evo", **fields}


def _mill_tank():
    from oilmill.tests.label_helpers import mill_oil

    return mill_oil("500.00", tank(sian_code="S9"), category="pending")


def test_a_classification_recorded_by_hand_without_its_analysis_follows_the_policy_of_the_classification(client):
    storage = _mill_tank()
    admin = login(client, "admin")
    response = post(admin, f"{URL}manual/", _without_fact_body(storage))
    assert (response.status_code, response.json()["code"], response.json()["category"]) == (409, "category_requires_classification", "evo")
    # the oil of a tank, not of a milling: the refusal says it of any oil
    assert response.json()["detail"] == "Senza analisi l'olio resta in attesa: registra la classificazione con l'analisi."
    assert not SianOperation.objects.filter(source_key__startswith="manual:").exists()
    AdminPolicy.objects.filter(pk=1).update(classification_analysis_required="confirm")
    response = post(admin, f"{URL}manual/", _without_fact_body(storage))
    assert (response.status_code, response.json()["status"]) == (201, "accepted")


def test_with_four_eyes_a_line_recorded_by_hand_without_a_fact_waits_and_its_withdrawal_cancels_it(client):
    AdminPolicy.objects.filter(pk=1).update(sian_four_eyes=True, classification_analysis_required="confirm")
    storage = _mill_tank()
    first = login(client, "admin")
    response = post(first, f"{URL}manual/", _without_fact_body(storage))
    assert response.status_code == 201, response.content
    pending = response.json()
    assert (pending["status"], pending["manual_entry"]) == ("awaiting_second", False)
    # a check of it, or the sync of the tank's other lines, never cancels it: it has no fact to follow
    review.check([pending["id"]], actor=first.user)
    assert SianOperation.objects.get(pk=pending["id"]).status == "awaiting_second"
    withdrawn = post(first, f"{URL}{pending['id']}/unconfirm/", {"reason": "Numero SIAN sbagliato, da rifare"})
    assert (withdrawn.status_code, withdrawn.json()["status"]) == (200, "cancelled")
    again = post(first, f"{URL}manual/", _without_fact_body(storage)).json()
    second = login(Client(), "admin")
    (row,) = _confirm(second, [again["id"]], acknowledge=ACK + ["deadline"]).json()["results"]
    assert row["outcome"] == "accepted", row
    line = SianOperation.objects.get(pk=again["id"])
    assert (line.status, line.manual_entry, line.sian_operation_number) == ("accepted", True, "2026/O0-1")


# --- an entry by hand awaiting its second user is on the portal: the sync corrects it, never loses it ------------


def _pending_entry(client):
    """A T0A entered by hand under four eyes by one admin: ``(line, first user's client)``."""
    AdminPolicy.objects.filter(pk=1).update(sian_four_eyes=True)
    operation, batch = _draft()
    first = login(client, "admin")
    assert post(first, f"{URL}manual/", _manual(operation.source_key)).json()["status"] == "awaiting_second"
    return SianOperation.objects.get(pk=operation.pk), batch, first


def test_a_pending_entry_whose_fact_changes_gets_a_revision_and_the_second_user_still_closes_it(client):
    from oilmill.models import MillingBatch

    pending, batch, _first = _pending_entry(client)
    MillingBatch.objects.filter(pk=batch.pk).update(oil_kg="47.00")  # the fact changed (its hook is what confirm re-runs)
    (row,) = _confirm(login(Client(), "admin"), [pending.id], acknowledge=ACK).json()["results"]
    assert row["outcome"] == "accepted", row
    pending.refresh_from_db()
    assert (pending.status, pending.sian_operation_number, str(pending.oil_kg)) == ("accepted", "2026/555", "48.00")
    revision = SianOperation.objects.get(source_key=pending.source_key, revision=1)
    assert (revision.action, revision.status, revision.corrects_id, str(revision.oil_kg)) == ("update", "draft", pending.id, "47.00")


def test_a_reopened_milling_never_deletes_a_pending_entry(client):
    from oilmill.services.sian import register

    pending, batch, first = _pending_entry(client)
    assert register.drop_unsent_for_ticket(batch.ticket_id, actor=first.user, reason="Molitura riaperta") == []
    pending.refresh_from_db()
    assert (pending.status, pending.content_snapshot["manual_pending"]["sian_operation_number"]) == ("awaiting_second", "2026/555")


def test_a_pending_entry_whose_fact_disappears_gets_its_cancellation(client):
    from oilmill.services.sian import register

    pending, _batch, first = _pending_entry(client)
    (cancel,) = register.sync(pending.source_key, actor=first.user, spec=None)
    assert (cancel.revision, cancel.action, cancel.status, cancel.corrects_id) == (1, "cancel", "draft", pending.id)
    pending.refresh_from_db()
    assert (pending.status, pending.content_snapshot["manual_pending"]["sian_operation_number"]) == ("awaiting_second", "2026/555")


@pytest.mark.parametrize("severity", ["warn", "block"])
def test_a_late_entry_by_hand_asks_for_the_warning_and_the_reason_of_the_delay(client, severity):
    # the operation is on the portal already: a late one is registered with its reason, whatever the policy of the deadline
    AdminPolicy.objects.filter(pk=1).update(sian_check_policies={"deadline": severity})
    _ticket, batch = complete(weighing_fields={"customer_document_number": "DDT 7", "customer_document_date": TODAY},
                              when=NOW - timedelta(days=10))
    operation = batch_line(batch)
    admin = login(client, "admin")
    body = _manual(operation.source_key)
    response = post(admin, f"{URL}manual/", body)
    assert (response.status_code, response.json()["code"]) == (409, "confirmation_required")
    (warning,) = response.json()["warnings"]
    assert (warning["code"], warning["days_late"], warning["reason_codes"]) == ("deadline", 4, ["sian_malfunction", "other"])
    acknowledged = post(admin, f"{URL}manual/", {**body, "acknowledge": ["deadline"]})
    assert (acknowledged.status_code, acknowledged.json()["warnings"][0]["reason_required"]) == (409, True)
    operation.refresh_from_db()
    assert (operation.status, operation.manual_entry) == ("draft", False)
    reason = {"code": "sian_malfunction", "text": "Portale SIAN non raggiungibile per tre giorni"}
    response = post(admin, f"{URL}manual/", {**body, "acknowledge": ["deadline"], "deadline_reason": reason})
    assert (response.status_code, response.json()["status"]) == (201, "accepted")
    event = AuditEvent.objects.get(event_type="sian.manual_recorded")
    assert (event.payload["deadline_reason_code"], event.payload["deadline_reason"]) == ("sian_malfunction", reason["text"])


def test_with_the_deadline_a_block_a_late_entry_under_four_eyes_is_still_closed_with_its_reason(client):
    AdminPolicy.objects.filter(pk=1).update(sian_check_policies={"deadline": "block"}, sian_four_eyes=True)
    _ticket, batch = complete(weighing_fields={"customer_document_number": "DDT 7", "customer_document_date": TODAY},
                              when=NOW - timedelta(days=10))
    operation = batch_line(batch)
    reason = {"code": "other", "text": "Registrata sul portale nei termini, inserita ora"}
    late = {**_manual(operation.source_key), "acknowledge": ["deadline"], "deadline_reason": reason}
    assert post(login(client, "admin"), f"{URL}manual/", late).json()["status"] == "awaiting_second"
    second = login(Client(), "admin")
    (row,) = _confirm(second, [operation.id], acknowledge=[*ACK, "deadline"], deadline_reason=reason).json()["results"]
    assert row["outcome"] == "accepted", row
    # a line that is no entry by hand keeps the block of the policy
    _ticket, other = complete(weighing_fields={"customer_document_number": "DDT 8", "customer_document_date": TODAY},
                              when=NOW - timedelta(days=10))
    (row,) = _confirm(second, [batch_line(other).id], acknowledge=[*ACK, "deadline"], deadline_reason=reason).json()["results"]
    assert (row["outcome"], [check["code"] for check in row["checks"]]) == ("check_failed", ["deadline"])


def test_the_withdrawal_of_a_pending_entry_by_hand_needs_a_reason_and_keeps_the_number_withdrawn(client):
    pending, _batch, first = _pending_entry(client)
    refused = post(first, f"{URL}{pending.id}/unconfirm/", {})
    assert (refused.status_code, refused.json()["code"]) == (400, "reason_required")
    pending.refresh_from_db()
    assert pending.content_snapshot["manual_pending"]["sian_operation_number"] == "2026/555"
    response = post(first, f"{URL}{pending.id}/unconfirm/", {"reason": "Numero SIAN letto male dal portale"})
    assert (response.status_code, response.json()["status"], response.json()["manual_pending"]) == (200, "draft", None)
    event = AuditEvent.objects.get(event_type="sian.manual_withdrawn")
    assert (event.actor_id, event.target_id, event.payload["sian_operation_number"], event.payload["operation_date"],
            event.payload["reason"]) == (first.user.id, str(pending.id), "2026/555", TODAY.isoformat(), "Numero SIAN letto male dal portale")
    assert not AuditEvent.objects.filter(event_type="sian.unconfirmed").exists()


def test_the_check_and_the_morning_refresh_read_the_deadline_of_a_pending_entry_as_the_confirmation_does(client):
    AdminPolicy.objects.filter(pk=1).update(sian_check_policies={"deadline": "block"}, sian_four_eyes=True)
    _ticket, batch = complete(weighing_fields={"customer_document_number": "DDT 7", "customer_document_date": TODAY},
                              when=NOW - timedelta(days=10))
    operation = batch_line(batch)
    reason = {"code": "other", "text": "Registrata sul portale nei termini, inserita ora"}
    late = {**_manual(operation.source_key), "acknowledge": ["deadline"], "deadline_reason": reason}
    assert post(login(client, "admin"), f"{URL}manual/", late).json()["status"] == "awaiting_second"
    second = login(Client(), "admin")
    (row,) = post(second, f"{URL}check/", {"ids": [operation.id]}).json()["results"]
    deadline = next(result for result in row["checks"] if result["code"] == "deadline")
    assert (deadline["passed"], deadline["severity"]) == (False, "warn")
    operation.refresh_from_db()
    checked = operation.check_results

    def stored_deadline():
        operation.refresh_from_db()
        return next((result["passed"], result["severity"]) for result in operation.check_results if result["code"] == "deadline")

    review.deadline_refresh()  # the morning refresh reads it the same way
    assert stored_deadline() == (False, "warn")
    review.check([operation.id], actor=second.user)
    (row,) = _confirm(second, [operation.id], acknowledge=[*ACK, "deadline"], deadline_reason=reason).json()["results"]
    assert row["outcome"] == "accepted", row
    operation.refresh_from_db()
    assert operation.check_results == checked
