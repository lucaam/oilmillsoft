"""ADM-4, the file of the confirmed lines (docs/specs/amministrazione-sian-pacchetti.md §9.6
ADM4-P07, P13; amministrazione-parere-ondata-f.md §2 "Export provisional_csv_v0" and P24). Time
fixed on 25/11/2026 10:00 Europe/Rome."""

import csv
import hashlib
import io
import zipfile

import pytest

from oilmill.models import AdminPolicy, AuditEvent, Customer, SianOperation, SianSubmission
from oilmill.services import stock
from oilmill.services.sian import adapters, review, submissions
from oilmill.services.sian.adapters.provisional_csv_v0 import OPERATION_COLUMNS, ProvisionalCsvV0, operation_row
from oilmill.tests.factories import CustomerFactory, OilCorrectionFactory, SianOperationFactory, UserFactory
from oilmill.tests.sian_helpers import (
    TODAY,
    D,
    batch_line,
    complete,
    confirm_all,
    deposit,
    line,
    login,
    mark_sent,
    post,
    producer,
    setup_time,
    tank,
)

pytestmark = pytest.mark.django_db
URL = "/api/v1/sian/submissions/"
DOCUMENT = {"customer_document_number": "DDT 7", "customer_document_date": TODAY}


@pytest.fixture(autouse=True)
def fixed_time(monkeypatch):
    setup_time(monkeypatch)


def _confirmed(n, admin_user, **options):
    lines = []
    for _index in range(n):
        _ticket, batch = complete(weighing_fields=DOCUMENT, **options)
        lines.append(batch_line(batch))
    rows, _status = confirm_all(lines, admin_user)
    assert {row["outcome"] for row in rows} == {"confirmed"}
    return [SianOperation.objects.get(pk=item.pk) for item in lines]


def _files(content):
    archive = zipfile.ZipFile(io.BytesIO(content))
    return {name: archive.read(name) for name in archive.namelist()}


def _rows(data):
    return list(csv.DictReader(io.StringIO(data.decode("utf-8-sig")), delimiter=";"))


def test_p07_three_confirmed_lines_make_the_provisional_zip(client):
    admin = login(client, "admin")
    customer = producer(full_name="Mario Rossi Esportato", cuaa="RSSMRA80A01H501U")
    lines = _confirmed(3, admin.user, customer=customer)
    response = post(admin, URL, {"ids": [item.id for item in lines]})
    assert response.status_code == 201, response.content
    body = response.json()
    submission = SianSubmission.objects.get(pk=body["id"])
    assert (body["status"], body["line_count"], body["adapter"], body["official"]) == ("generated", 3, "provisional_csv_v0", False)
    assert submission.filename.startswith("sian-IT123-20261125-") and submission.filename.endswith(f"-{submission.id}.zip")
    for secret in ("RSSMRA", "Rossi", "Mario", customer.customer_number):
        assert secret not in submission.filename
    assert submission.sha256 == hashlib.sha256(bytes(submission.content)).hexdigest() == body["sha256"]
    files = _files(bytes(submission.content))
    assert set(files) == {"LEGGIMI.txt", "operazioni.csv", "soggetti.csv", "recipienti.csv"}
    readme = files["LEGGIMI.txt"].decode("utf-8")
    assert "Non è il tracciato S-AGE-ABAA-C3-11002" in readme and "IT123" in readme
    assert hashlib.sha256(files["operazioni.csv"]).hexdigest() in readme
    assert files["operazioni.csv"].startswith(b"\xef\xbb\xbf")  # the BOM: a spreadsheet reads the accents
    header = files["operazioni.csv"].decode("utf-8-sig").splitlines()[0]
    assert header == ";".join(OPERATION_COLUMNS)
    rows = _rows(files["operazioni.csv"])
    assert len(rows) == 3
    first = rows[0]
    assert (first["codice_operazione"], first["kg_olio_carico"], first["kg_olive"], first["azione"]) == ("T0A", "48.00", "333.50", "I")
    assert (first["origine_macroarea"], first["conto_terzi"], first["cuaa_soggetto"]) == ("1", "S", "RSSMRA80A01H501U")
    assert (first["denominazione_soggetto"], first["tipo_documento"], first["numero_documento"]) == (
        "Mario Rossi Esportato", "customer_ddt", "DDT 7")
    assert [int(row["numero_registrazione_interno"]) for row in rows] == sorted(item.registration_seq for item in lines)
    (subject,) = _rows(files["soggetti.csv"])
    assert (subject["cuaa"], subject["tipo_soggetto"], subject["provincia"]) == ("RSSMRA80A01H501U", "PF", "BA")
    assert {item.status for item in SianOperation.objects.filter(pk__in=[item.id for item in lines])} == {"exported"}
    event = AuditEvent.objects.get(event_type="sian.exported")
    assert event.payload["sha256"] == submission.sha256 and "content" not in event.payload
    assert "Rossi" not in str(event.payload)


def test_p07_the_download_is_no_store_and_audited_without_the_content(client):
    admin = login(client, "admin")
    lines = _confirmed(1, admin.user)
    submission_id = post(admin, URL, {"ids": [lines[0].id]}).json()["id"]
    response = admin.get(f"{URL}{submission_id}/file/")
    assert response.status_code == 200
    assert response["Cache-Control"] == "no-store" and response["Content-Type"] == "application/zip"
    assert response["Content-Disposition"].startswith('attachment; filename="sian-IT123-')
    submission = SianSubmission.objects.get(pk=submission_id)
    assert response.content == bytes(submission.content)
    event = AuditEvent.objects.get(event_type="sian.file_downloaded")
    assert event.payload == {"submission_id": submission_id, "sha256": submission.sha256, "filename": submission.filename}
    office = login(client, "office")
    assert office.get(f"{URL}{submission_id}/file/").status_code == 403
    assert office.get(f"{URL}{submission_id}/").status_code == 200  # the submissions are read by the STAFF


def test_only_confirmed_lines_are_exported(client):
    admin = login(client, "admin")
    _ticket, batch = complete()
    draft = batch_line(batch)
    response = post(admin, URL, {"ids": [draft.id]})
    assert (response.status_code, response.json()["code"], response.json()["operation_ids"]) == (409, "not_confirmed", [draft.id])
    assert not SianSubmission.objects.exists()


def test_a_source_changed_after_the_confirmation_blocks_the_export(client):
    admin = login(client, "admin")
    (confirmed,) = _confirmed(1, admin.user)
    from oilmill.models import MillingBatch

    MillingBatch.objects.filter(pk=confirmed.milling_batch_id).update(oil_kg=D("47.00"))  # bypassing the hooks
    response = post(admin, URL, {"ids": [confirmed.id]})
    assert (response.status_code, response.json()["code"]) == (409, "export_check_failed")
    (failure,) = response.json()["failures"]
    assert [check["code"] for check in failure["checks"]] == ["source_unchanged"]
    confirmed.refresh_from_db()
    assert confirmed.status == "confirmed"


def test_a_correction_waiting_for_its_second_approval_blocks_the_export_of_a_confirmed_line(client):
    admin = login(client, "admin")
    (confirmed,) = _confirmed(1, admin.user)
    OilCorrectionFactory(batch=confirmed.milling_batch)
    response = post(admin, URL, {"ids": [confirmed.id]})
    assert (response.status_code, response.json()["code"]) == (409, "export_check_failed")
    (failure,) = response.json()["failures"]
    assert failure["id"] == confirmed.id
    (check,) = failure["checks"]
    assert (check["code"], check["severity"], check["ticket_id"]) == ("pending_correction", "block", confirmed.ticket_id)
    confirmed.refresh_from_db()
    assert confirmed.status == "confirmed"
    assert not SianSubmission.objects.exists()


def test_the_export_checks_the_register_of_the_lines_sent_plus_those_of_the_file(client):
    admin = login(client, "admin")
    storage = tank()
    customer = producer()
    _ticket, batch = deposit(storage, customer=customer, kg="48.00")
    t0b = batch_line(batch, "T0B")
    withdrawal, _w = stock.withdraw(customer=customer, tank=storage, kg=D("10.00"), actor=admin.user)
    t6 = line(f"movement:{withdrawal.id}")
    rows, _status = confirm_all([t0b, t6], admin.user, acknowledge=("code_unverified", "document_required"))
    assert {row["outcome"] for row in rows} == {"confirmed"}
    response = post(admin, URL, {"ids": [t6.id]})  # the T6 without its T0B in the file nor sent
    assert response.status_code == 409 and response.json()["failures"][0]["checks"][0]["code"] == "stock_non_negative"
    assert post(admin, URL, {"ids": [t0b.id, t6.id]}).status_code == 201


def _code(code):
    from oilmill.models import SianOperationCode

    return SianOperationCode.objects.filter(code=code).order_by("-valid_from").first()


def test_an_own_account_line_names_its_counterparty_and_the_principal_of_a_triangulation():
    buyer = CustomerFactory(full_name="Oleificio Committente", vat_number="01234567890", sian_subject_code="SOG0002")
    recipient = CustomerFactory(full_name="Bottega degli Ulivi", tax_code="RSSMRA80A01H501U", sian_subject_code="SOG0001")
    s1 = SianOperationFactory(code=_code("S1"), source_key="sale:1", is_third_party=False, customer=recipient,
                              principal_customer=buyer, olives_kg=None, oil_kg=D("10.00"))
    row = operation_row(s1)
    assert (row["conto_terzi"], row["cuaa_soggetto"], row["codice_soggetto_sian"], row["denominazione_soggetto"]) == (
        "N", "RSSMRA80A01H501U", "SOG0001", "Bottega degli Ulivi")
    assert row["committente"] == "SOG0002"


def test_a_pomace_exit_of_the_mill_names_the_company_that_receives_it():
    plant = CustomerFactory(full_name="Sansificio Rossi", vat_number="09876543210", sian_subject_code="SOG0009")
    g3 = SianOperationFactory(code=_code("G3"), source_key="pomace:1", is_third_party=False, customer=plant, olives_kg=None,
                              oil_kg=None, pomace_kg=D("321.00"))
    row = operation_row(g3)
    assert (row["cuaa_soggetto"], row["codice_soggetto_sian"], row["denominazione_soggetto"], row["committente"]) == (
        "09876543210", "SOG0009", "Sansificio Rossi", "")


def test_the_subjects_file_lists_the_counterparties_and_principals_not_the_mills_own_lines():
    buyer = CustomerFactory(customer_number="F2ADM4B", vat_number="01234567890", sian_subject_code="SOG0002")
    recipient = CustomerFactory(customer_number="F2ADM4R", tax_code="RSSMRA80A01H501U", sian_subject_code="SOG0001")
    plant = CustomerFactory(customer_number="F2ADM4P", vat_number="09876543210", sian_subject_code="SOG0009")
    producer_ = CustomerFactory(customer_number="F2ADM4T", tax_code="VRDLGI70A01H501X")
    nobody = CustomerFactory(customer_number="F2ADM4N")
    lines = [
        SianOperationFactory(code=_code("S1"), source_key="sale:1", is_third_party=False, customer=recipient, principal_customer=buyer),
        SianOperationFactory(code=_code("G3"), source_key="pomace:1", is_third_party=False, customer=plant, pomace_kg=D("321.00")),
        SianOperationFactory(code=_code("T0A"), source_key="batch:1:T0A", customer=producer_),
        SianOperationFactory(code=_code("SP"), source_key="movement:1", is_third_party=False, customer=nobody),
    ]
    assert [customer.customer_number for customer in submissions.subjects_of(lines)] == [
        "F2ADM4B", "F2ADM4P", "F2ADM4R", "F2ADM4T"]


def test_p24_a_cancellation_has_c_and_the_original_sian_number(client):
    admin = login(client, "admin")
    storage = tank()
    _ticket, batch = deposit(storage, kg="48.00")
    original = mark_sent(batch_line(batch, "T0B"), number="2026/000321")
    stock.change_destination(batch.id, sian_mode="t0a", actor=admin.user)
    cancellation = batch_line(batch, "T0B")
    rows, _status = confirm_all([cancellation], admin.user)
    assert rows[0]["outcome"] == "awaiting_second"  # four eyes on a revision of a line sent
    second = login(type(client)(), "admin")
    rows, _status = confirm_all([cancellation], second.user)
    assert rows[0]["outcome"] == "confirmed"
    submission_id = post(admin, URL, {"ids": [cancellation.id]}).json()["id"]
    (row,) = _rows(_files(bytes(SianSubmission.objects.get(pk=submission_id).content))["operazioni.csv"])
    assert (row["azione"], row["numero_operazione_sian_originale"], row["id_riga_originale"]) == ("C", "2026/000321", str(original.id))
    assert (row["kg_olio_carico"], row["revisione"], row["codice_recipiente"]) == ("48.00", "1", storage.sian_code)
    assert row["motivo_rettifica"].startswith("Destinazione")


def test_p13_a_test_adapter_chosen_by_the_policy_makes_its_own_file(client):
    class TestAdapter(ProvisionalCsvV0):
        code, version = "test_adapter", "9"

        def render(self, submission, operations, subjects, tanks, *, policy):
            return f"test-{submission.id}.txt", ",".join(str(item.id) for item in operations).encode(), "text/plain"

    adapters.register(TestAdapter())
    try:
        admin = login(client, "admin")
        lines = _confirmed(2, admin.user)
        snapshots = [item.content_snapshot for item in lines]
        AdminPolicy.objects.filter(pk=1).update(sian_export_adapter="test_adapter")
        body = post(admin, URL, {"ids": [item.id for item in lines]}).json()
        submission = SianSubmission.objects.get(pk=body["id"])
        assert (submission.adapter, submission.adapter_version, submission.filename) == ("test_adapter", "9", f"test-{submission.id}.txt")
        assert bytes(submission.content).decode() == ",".join(str(item.id) for item in sorted(lines, key=lambda x: (x.operation_date, x.registration_seq)))
        assert [SianOperation.objects.get(pk=item.pk).content_snapshot for item in lines] == snapshots  # drafts and checks unchanged
    finally:
        adapters.unregister("test_adapter")


def test_an_unknown_adapter_of_the_policy_is_a_409(client):
    admin = login(client, "admin")
    lines = _confirmed(1, admin.user)
    AdminPolicy.objects.filter(pk=1).update(sian_export_adapter="missing_adapter")
    assert post(admin, URL, {"ids": [lines[0].id]}).json()["code"] == "adapter_unavailable"


def test_the_tanks_file_has_the_capacity_in_kg(client):
    admin = login(client, "admin")
    storage = tank(capacity_kg=D("916.00"))
    _ticket, batch = deposit(storage, kg="48.00")
    confirm_all([batch_line(batch, "T0B")], admin.user, acknowledge=("code_unverified", "document_required"))
    submission_id = post(admin, URL, {"ids": [batch_line(batch, "T0B").id]}).json()["id"]
    (row,) = _rows(_files(bytes(SianSubmission.objects.get(pk=submission_id).content))["recipienti.csv"])
    assert (row["codice_recipiente"], row["capacita_kg"]) == (storage.sian_code, "916.00")


def _confirmed_by_two(customer):
    AdminPolicy.objects.filter(pk=1).update(sian_four_eyes=True)
    first, second = UserFactory(role="admin"), UserFactory(role="admin")
    _ticket, batch = complete(customer=customer, weighing_fields=DOCUMENT)
    operation = batch_line(batch)
    assert [row["outcome"] for row in confirm_all([operation], first)[0]] == ["awaiting_second"]
    assert [row["outcome"] for row in confirm_all([operation], second)[0]] == ["confirmed"]
    return operation


@pytest.mark.parametrize("change", ["subject_code", "cuaa", "tank_code"])
def test_the_subject_and_the_tank_changed_after_the_confirmation_block_the_export(client, change):
    customer = producer()
    review.set_subject_code(customer.id, "SOGG001", actor=None)
    storage = tank(sian_code="R01")
    operation = _confirmed_by_two(customer)
    if change == "tank_code":  # a line of a tank: the T0B of the same customer, confirmed by two
        _ticket, batch = deposit(storage, customer=customer, weighing_fields=DOCUMENT)
        operation = batch_line(batch, "T0B")
        confirm_all([operation], UserFactory(role="admin"))
        confirm_all([operation], UserFactory(role="admin"))
        storage.sian_code = "R02"
        storage.save(update_fields=["sian_code"])
    elif change == "subject_code":
        review.set_subject_code(customer.id, "SOGG002", actor=None)
    else:
        Customer.objects.filter(pk=customer.pk).update(tax_code="VRDLGU70B02H501X")
    response = post(login(client, "admin"), URL, {"ids": [operation.id]})
    assert (response.status_code, response.json()["code"]) == (409, "export_check_failed")
    (failure,) = response.json()["failures"]
    assert [check["code"] for check in failure["checks"]] == ["source_unchanged"]
    operation.refresh_from_db()
    assert operation.status == "confirmed"


def test_a_line_confirmed_before_the_subject_was_in_its_snapshot_is_still_exported(client):
    operation = _confirmed_by_two(producer())
    snapshot = SianOperation.objects.get(pk=operation.pk).content_snapshot
    SianOperation.objects.filter(pk=operation.pk).update(content_snapshot={key: value for key, value in snapshot.items()
                                                                           if key != "subject_digest"})
    assert post(login(client, "admin"), URL, {"ids": [operation.id]}).status_code == 201
