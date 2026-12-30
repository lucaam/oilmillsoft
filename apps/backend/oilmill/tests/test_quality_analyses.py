"""WG-Q: the proposed category of an analysis from table A (docs/specs/parere-ondata-g.md §1.2,
§1.5 Q-01…Q-06), laboratories and panels with their accreditation and recognition, samples coded
per campaign with their subject, analyses with their certificate in the protected archive (Q-18),
their void (Q-19), and the permissions of the API by role."""

import json
import os
import threading
from datetime import date, timedelta

import pytest
from django.core.files.uploadedfile import SimpleUploadedFile
from django.db import connection

from oilmill.models import AuditEvent, Campaign, OilAnalysis, OilQualityLimit, OilSample, ProtectedFile
from oilmill.services import quality
from oilmill.services.quality_common import QualityError
from oilmill.tests import quality_helpers as qh
from oilmill.tests import sian_helpers as sh
from oilmill.tests.factories import (
    LaboratoryFactory,
    OilQualityLimitFactory,
    StorageTankFactory,
    TastingPanelFactory,
    UserFactory,
)

D = qh.D
SAMPLES = "/api/v1/quality/samples/"
ANALYSES = "/api/v1/quality/analyses/"
LABS = "/api/v1/quality/laboratories/"
PANELS = "/api/v1/quality/panels/"


@pytest.fixture(autouse=True)
def _time(db, monkeypatch):
    sh.setup_time(monkeypatch)
    qh.seed()


def media_files(settings) -> set:
    root = str(settings.MEDIA_ROOT)
    if not os.path.isdir(root):
        return set()
    return {os.path.join(path, name) for path, _dirs, names in os.walk(root) for name in names}


def propose(**changes):
    return quality.evaluate(qh.decimals(qh.values(**changes)), on=sh.TODAY)


# --- the proposed category (Q-01…Q-06) --------------------------------------------------------


def test_q01_extra_vergine_at_every_limit_is_extra_vergine():
    result = propose()
    assert (result["category"], result["reasons"], result["out_of_range"]) == ("evo", [], [])
    assert result["status"] == {"evo": "met", "virgin": "met"}


@pytest.mark.parametrize(("changes", "expected", "failed"), [
    ({"free_acidity": "0.81"}, "virgin", [("free_acidity", "evo", "0.81", "0.80")]),  # Q-02
    ({"median_defect": "0.1"}, "virgin", [("median_defect", "evo", "0.1", "0.0")]),  # Q-03
    ({"k232": "2.61"}, "lampante", [("k232", "evo", "2.61", "2.50"), ("k232", "virgin", "2.61", "2.60")]),  # Q-04
    ({"median_fruity": "0.0"}, "lampante", [("median_fruity", "evo", "0.0", "0.0"), ("median_fruity", "virgin", "0.0", "0.0")]),  # Q-05
    ({"ethyl_esters": "36"}, "virgin", [("ethyl_esters", "evo", "36", "35")]),
    # ΔK "≤ 0,01" at two decimals (note a): 0.015 is 0.02
    ({"delta_k": "0.015"}, "lampante", [("delta_k", "evo", "0.02", "0.01"), ("delta_k", "virgin", "0.02", "0.01")]),
])
def test_one_value_out_of_range_is_enough_and_is_explained(changes, expected, failed):
    result = propose(**changes)
    assert result["category"] == expected
    assert [(item["parameter"], item["category"], item["value"], item["limit"]) for item in result["out_of_range"]] == failed


@pytest.mark.parametrize(("changes", "expected"), [
    # Q-1: annex I note a), the result at the decimals of the characteristic, the last digit raised by
    # one when the next is above 4: ΔK "≤ 0,01" (2 decimals), the virgin's acidity "≤ 2,0" (1 decimal)
    ({"delta_k": "0.014"}, "evo"),
    ({"delta_k": "0.015"}, "lampante"),
    ({"delta_k": "-0.004"}, "evo"),
    ({"free_acidity": "2.04"}, "virgin"),
    ({"free_acidity": "2.05"}, "lampante"),
    ({"free_acidity": "0.80"}, "evo"),
    ({"free_acidity": "0.81"}, "virgin"),
])
def test_q1_the_values_are_rounded_to_the_decimals_of_the_table(changes, expected):
    assert propose(**changes)["category"] == expected


def test_q1_a_lampante_by_its_acidity_at_one_decimal():
    result = propose(free_acidity="2.05", median_defect=None, median_fruity=None)
    assert result["category"] == "lampante"
    assert [(item["parameter"], item["comparison"], item["value"], item["limit"]) for item in result["lampante_certain"]] == [
        ("free_acidity", "gt", "2.1", "2.0")]
    # 2.04 is 2.0: not above the lampante's limit, and without the panel nothing is proved
    unknown = propose(free_acidity="2.04", median_defect=None, median_fruity=None)
    assert (unknown["category"], unknown["reasons"], unknown["lampante_certain"]) == (None, ["organoleptic_missing"], [])


def test_q6_note_3_the_lampante_md_may_be_low_when_the_fruity_is_zero():
    result = propose(median_defect="2.0", median_fruity="0.0")
    assert result["category"] == "lampante"
    assert [(item["parameter"], item.get("note")) for item in result["lampante_certain"]] == [("median_defect", "note_3")]
    above = propose(median_defect="4.0", median_fruity="1.0")
    assert above["category"] == "lampante"
    assert [(item["parameter"], item.get("note")) for item in above["lampante_certain"]] == [("median_defect", None)]
    assert propose(median_defect="2.0", median_fruity="1.0")["lampante_certain"] == []  # a vergine


def test_q6_the_waxes_are_purity_of_their_own_category_and_never_decide():
    # C42+C44+C46 over 150: a warning on an extra vergine, still extra vergine
    evo = propose(waxes="151")
    assert (evo["category"], evo["reasons"], evo["purity"]) == ("evo", ["purity_out_of_range"], {"evo": ["waxes"], "virgin": ["waxes"]})
    # C40+C42+C44+C46 over 300 is the lampante's limit: no warning for an extra vergine
    clean = propose(waxes="140", waxes_c40_c46="320")
    assert (clean["category"], clean["reasons"], clean["purity"]) == ("evo", [], {"lampante": ["waxes_c40_c46"]})
    lampante = propose(free_acidity="2.50", waxes="200", waxes_c40_c46="320")
    assert (lampante["category"], lampante["reasons"]) == ("lampante", ["purity_out_of_range"])
    assert propose(free_acidity="2.50", waxes="200", waxes_c40_c46="290")["reasons"] == []
    limits = {(row.parameter, row.category): row for row in quality.limits_on(sh.TODAY).values() if row.parameter in quality.PURITY}
    assert {key: (row.comparison, str(row.value), row.decimals) for key, row in limits.items()} == {
        ("waxes", "evo"): ("lte", "150.000", 0), ("waxes", "virgin"): ("lte", "150.000", 0),
        ("waxes_c40_c46", "lampante"): ("lte", "300.000", 0)}


def test_q6_the_limits_of_2022_2104_until_23_10_2026_then_those_of_2026_2358():
    before = quality.limits_on(date(2026, 10, 23))
    after = quality.limits_on(date(2026, 10, 24))
    assert all("2022/2104" in row.source and row.valid_to == date(2026, 10, 23) for row in before.values())
    assert all("2026/2358" in row.source and row.valid_from == date(2026, 10, 24) and row.valid_to is None for row in after.values())
    # identical values; 2026/2358 adds the waxes
    assert set(after) - set(before) == {("waxes", "evo"), ("waxes", "virgin"), ("waxes_c40_c46", "lampante")}
    assert {key: (row.comparison, row.value, row.decimals) for key, row in before.items()} == {
        key: (row.comparison, row.value, row.decimals) for key, row in after.items() if key in before}
    assert all(row.verified for row in [*before.values(), *after.values()])
    assert (before[("delta_k", "evo")].decimals, before[("free_acidity", "virgin")].decimals,
            before[("free_acidity", "lampante")].decimals) == (2, 1, 1)
    assert "Nota 3" in after[("median_defect", "lampante")].notes


def test_q06_without_the_panel_a_certain_lampante_or_no_proposal():
    lampante = propose(free_acidity="2.10", median_defect=None, median_fruity=None)
    assert lampante["category"] == "lampante"
    assert [item["parameter"] for item in lampante["lampante_certain"]] == ["free_acidity"]
    unknown = propose(free_acidity="0.30", median_defect=None, median_fruity=None)
    assert (unknown["category"], unknown["reasons"]) == (None, ["organoleptic_missing"])
    assert {(item["parameter"], item["category"]) for item in unknown["missing"]} == {
        ("median_defect", "evo"), ("median_fruity", "evo"), ("median_defect", "virgin"), ("median_fruity", "virgin")}


def test_a_missing_chemical_parameter_never_proves_the_higher_category():
    # no FAEE: the extra vergine is not proved, the vergine is (it has no FAEE limit)
    result = propose(ethyl_esters=None)
    assert (result["category"], result["reasons"]) == ("virgin", ["parameter_missing"])
    nothing = propose(k232=None)
    assert (nothing["category"], nothing["reasons"]) == (None, ["parameter_missing"])


def test_the_waxes_and_an_unverified_limit_never_decide():
    # versions after the seeded ones of 24/10/2026
    OilQualityLimitFactory(parameter="waxes", category="evo", value=D("150"), valid_from=date(2026, 11, 1), verified=True)
    OilQualityLimitFactory(parameter="peroxide_value", category="evo", value=D("10.0"), decimals=1, valid_from=date(2026, 11, 1),
                           verified=False)
    result = quality.evaluate(qh.decimals(qh.values(waxes="200")), on=sh.TODAY)
    assert result["category"] == "evo"
    assert result["reasons"] == ["purity_out_of_range", "unverified_limit_out_of_range"]
    assert {item["parameter"] for item in result["out_of_range"]} == {"waxes", "peroxide_value"}


def test_without_limits_nothing_is_proved():
    result = quality.evaluate(qh.decimals(qh.values()), on=sh.TODAY, limits={})
    assert (result["category"], result["reasons"]) == (None, ["limits_missing"])
    assert quality.evaluate(qh.decimals(qh.values()), on=date(2022, 1, 1))["category"] is None  # before table A of 2022/2104


def test_the_limits_in_force_on_the_sampling_day():
    # a stricter acidity of the extra vergine from 2027: an analysis of a sample of 2026 keeps the old one
    OilQualityLimitFactory(parameter="free_acidity", category="evo", value=D("0.50"), decimals=2, valid_from=date(2027, 1, 1),
                           verified=True)
    assert quality.evaluate(qh.decimals(qh.values(free_acidity="0.70")), on=date(2026, 11, 25))["category"] == "evo"
    assert quality.evaluate(qh.decimals(qh.values(free_acidity="0.70")), on=date(2027, 1, 2))["category"] == "virgin"
    ended = OilQualityLimit.objects.get(parameter="ethyl_esters", category="evo", valid_from=date(2026, 10, 24))
    ended.valid_to = date(2026, 10, 31)
    ended.save()
    assert ("ethyl_esters", "evo") not in quality.limits_on(sh.TODAY)
    assert ("ethyl_esters", "evo") in quality.limits_on(date(2026, 10, 23))  # the version of 2022/2104


def test_q5_the_stricter_of_the_limits_of_two_days():
    OilQualityLimitFactory(parameter="free_acidity", category="evo", value=D("0.50"), decimals=2, valid_from=date(2026, 11, 20),
                           verified=True)
    values = qh.decimals(qh.values(free_acidity="0.70"))
    assert quality.evaluate(values, on=date(2026, 11, 10))["category"] == "evo"
    result = quality.evaluate_stricter(values, [date(2026, 11, 10), sh.TODAY])
    assert (result["category"], result["status"]["evo"], result["limits_days"]) == ("virgin", "failed", ["2026-11-10", "2026-11-25"])
    assert [(item["parameter"], item["limit"]) for item in result["out_of_range"]] == [("free_acidity", "0.50")]
    # one day only: the same as evaluate
    assert quality.evaluate_stricter(values, [date(2026, 11, 10)])["category"] == "evo"


# --- laboratories and panels ------------------------------------------------------------------


def test_laboratory_accreditation_and_panel_recognition_states():
    assert quality.laboratory_state(LaboratoryFactory()) == "accredited"
    assert quality.laboratory_state(LaboratoryFactory(accreditation_number="")) == "not_accredited"
    assert quality.laboratory_state(LaboratoryFactory(accreditation_expires_on=sh.TODAY - timedelta(days=1))) == "expired"
    assert quality.laboratory_state(None) == "missing"
    assert quality.panel_state(TastingPanelFactory()) == "recognized"
    assert quality.panel_state(TastingPanelFactory(recognition_ref="")) == "not_recognized"
    assert quality.panel_state(TastingPanelFactory(review_due_on=sh.TODAY - timedelta(days=1))) == "review_overdue"


def test_laboratories_and_panels_api_by_role_and_audited_without_names(client):
    sh.login(client, "office")
    response = sh.post(client, LABS, {"name": "Laboratorio Analisi Olearie Srl", "accreditation_body": "ACCREDIA",
                                      "accreditation_number": "1234L", "accreditation_expires_on": "2027-06-30"})
    assert response.status_code == 201, response.content
    lab = response.json()
    assert (lab["state"], lab["accreditation_expires_on"]) == ("accredited", "2027-06-30")
    response = sh.patch(client, f"{LABS}{lab['id']}/", {"accreditation_number": ""})
    assert response.json()["state"] == "not_accredited"
    assert sh.patch(client, f"{LABS}{lab['id']}/", {"accreditation_number": ""}).status_code == 400  # nothing to change
    assert sh.post(client, LABS, {"name": ""}).json()["code"] == "invalid_value"
    assert sh.post(client, LABS, {"name": "X", "colour": "red"}).json()["code"] == "unknown_field"
    response = sh.post(client, PANELS, {"name": "Comitato di assaggio di prova", "recognition_ref": "MASAF n. 12"})
    assert response.status_code == 201 and response.json()["state"] == "recognized"
    events = AuditEvent.objects.filter(event_type__in=("quality.laboratory_created", "quality.laboratory_updated",
                                                       "quality.panel_created"))
    assert events.count() == 3
    assert all("Laboratorio" not in json.dumps(event.payload) and "Comitato" not in json.dumps(event.payload) for event in events)
    assert {event.actor_id for event in events} == {client.user.id}
    assert [item["id"] for item in client.get(f"{LABS}?active=true").json()] == [lab["id"]]
    for role in ("tablet", "forklift", "viewer"):
        sh.login(client, role)
        assert client.get(LABS).status_code == 403
        assert sh.post(client, PANELS, {"name": "Panel"}).status_code == 403
    client.logout()
    assert client.get(LABS).status_code in (401, 403)


# --- samples ----------------------------------------------------------------------------------


def test_a_sample_of_a_tank_is_coded_in_its_campaign_with_the_stock_it_represents(client):
    customer, tank, _ticket, _batch = qh.stocked_tank(kg="480.00")
    lab = LaboratoryFactory()
    sh.login(client, "office")
    body = {"tank_id": tank.id, "customer_id": customer.id, "purpose": "classification", "sampled_at": sh.NOW.isoformat(),
            "laboratory_id": lab.id, "aliquot_count": 3, "seal_numbers": "S-1, S-2, S-3", "sampling_point": "Rubinetto di fondo"}
    first = sh.post(client, SAMPLES, body)
    assert first.status_code == 201, first.content
    second = sh.post(client, SAMPLES, body).json()
    data = first.json()
    assert (data["code"], second["code"]) == ("C26-0001", "C26-0002")
    assert data["campaign"]["label"] == Campaign.for_date(sh.TODAY).label
    assert (data["represented_kg"], data["method"], data["aliquot_count"], data["subject"]) == ("480.00", "EN ISO 5555", 3, "tank")
    assert data["owner"]["customer_number"] == customer.customer_number
    audit = AuditEvent.objects.filter(event_type="quality.sample_recorded").latest("id")
    assert audit.payload["customer_number"] == customer.customer_number and audit.actor_id == client.user.id
    assert customer.full_name not in json.dumps(audit.payload)
    # validation: the subject, the stock, the official control's aliquot, the dates
    assert sh.post(client, SAMPLES, {**body, "tank_id": None}).json()["code"] == "invalid_subject"
    other = StorageTankFactory()
    assert sh.post(client, SAMPLES, {**body, "tank_id": other.id}).json()["code"] == "no_stock"
    official = sh.post(client, SAMPLES, {**body, "purpose": "official_control"})
    assert (official.status_code, official.json()["code"]) == (400, "aliquot_location_required")
    assert sh.post(client, SAMPLES, {**body, "purpose": "official_control",
                                     "operator_aliquot_location": "Armadio sigillato dell'ufficio"}).status_code == 201
    future = (sh.NOW + timedelta(hours=1)).isoformat()
    assert sh.post(client, SAMPLES, {**body, "sampled_at": future}).json()["code"] == "date_in_future"
    assert sh.post(client, SAMPLES, {**body, "aliquot_count": 0}).json()["code"] == "invalid_value"
    assert sh.post(client, SAMPLES, {**body, "sent_to_lab_on": "2026-11-24"}).json()["code"] == "invalid_date"
    assert sh.post(client, SAMPLES, {**body, "purpose": "fun"}).json()["code"] == "invalid_value"
    listed = client.get(f"{SAMPLES}?tank_id={tank.id}&customer_id={customer.id}").json()
    assert listed["count"] == 3


def test_a_sample_of_a_partita_and_the_shipping_changes_then_the_void(client):
    _customer, _tank, ticket, batch = qh.stocked_tank()
    sh.login(client, "office")
    response = sh.post(client, SAMPLES, {"ticket_id": ticket.id, "purpose": "self_control"})
    assert response.status_code == 201, response.content
    sample = response.json()
    assert (sample["subject"], sample["milling_batch"]["id"], sample["represented_kg"]) == ("partita", batch.id, "480.00")
    lab = LaboratoryFactory()
    changed = sh.patch(client, f"{SAMPLES}{sample['id']}/", {"laboratory_id": lab.id, "sent_to_lab_on": sh.TODAY.isoformat()})
    assert changed.status_code == 200 and changed.json()["laboratory"]["id"] == lab.id
    assert sh.patch(client, f"{SAMPLES}{sample['id']}/", {"represented_kg": "1.00"}).json()["code"] == "field_not_editable"
    assert sh.post(client, f"{SAMPLES}{sample['id']}/void/", {"reason": "corto"}).json()["code"] == "reason_required"
    voided = sh.post(client, f"{SAMPLES}{sample['id']}/void/", {"reason": "Campione contaminato dal tappo"})
    assert voided.status_code == 200 and voided.json()["voided"] is True
    assert sh.post(client, f"{SAMPLES}{sample['id']}/void/", {"reason": "Campione contaminato dal tappo"}).json()["code"] == "already_voided"
    assert sh.patch(client, f"{SAMPLES}{sample['id']}/", {"notes": "x"}).json()["code"] == "sample_voided"
    assert client.get(SAMPLES).json()["count"] == 0  # voided ones only on request
    assert client.get(f"{SAMPLES}?voided=true").json()["count"] == 1


@pytest.mark.django_db(transaction=True)
def test_concurrent_samples_never_share_a_code(monkeypatch):
    sh.setup_time(monkeypatch)
    qh.seed()
    customer, tank, _ticket, _batch = qh.stocked_tank()
    codes, errors = [], []
    barrier = threading.Barrier(4)

    def worker():
        try:
            barrier.wait(timeout=10)
            codes.append(quality.create_sample({"tank_id": tank.id, "customer_id": customer.id, "purpose": "self_control"},
                                               actor=None).code)
        except Exception as exc:  # pragma: no cover - reported below
            errors.append(exc)
        finally:
            connection.close()

    threads = [threading.Thread(target=worker) for _ in range(4)]
    for thread in threads:
        thread.start()
    for thread in threads:
        thread.join()
    assert errors == []
    assert sorted(codes) == ["C26-0001", "C26-0002", "C26-0003", "C26-0004"]


# --- analyses ---------------------------------------------------------------------------------


def test_an_analysis_stores_its_proposal_and_explains_it(client):
    customer, tank, _ticket, _batch = qh.stocked_tank()
    sample = quality.create_sample({"tank_id": tank.id, "customer_id": customer.id, "purpose": "classification"}, actor=None)
    panel = TastingPanelFactory()
    sh.login(client, "office")
    body = {"sample_id": sample.id, "report_number": "1234/26", "report_date": sh.TODAY.isoformat(), "panel_id": panel.id,
            "lab_category": "evo", **qh.values(free_acidity="0.81")}
    response = sh.post(client, ANALYSES, body)
    assert response.status_code == 201, response.content
    data = response.json()
    analysis = data["analysis"]
    assert (analysis["proposed_category"], analysis["free_acidity"], analysis["delta_k"], analysis["ethyl_esters"]) == (
        "virgin", "0.81", "0.010", "35")
    assert [item["parameter"] for item in analysis["proposal"]["out_of_range"]] == ["free_acidity"]
    assert data["warnings"] == [{"code": "lab_category_differs", "severity": "info", "lab_category": "evo",
                                 "proposed_category": "virgin"}]
    stored = OilAnalysis.objects.get(pk=analysis["id"])
    assert (stored.proposed_category, stored.free_acidity) == ("virgin", D("0.81"))
    # validation
    assert sh.post(client, ANALYSES, {**body, "free_acidity": "0.801"}).json()["code"] == "invalid_decimal"
    assert sh.post(client, ANALYSES, {**body, "median_fruity": "11"}).json()["code"] == "invalid_value"
    assert sh.post(client, ANALYSES, {**body, "k_ext_wavelength": ""}).json()["code"] == "invalid_value"
    assert sh.post(client, ANALYSES, {**body, "report_date": "2026-11-26"}).json()["code"] == "date_in_future"
    assert sh.post(client, ANALYSES, {**body, "report_date": "2026-11-20"}).json()["code"] == "invalid_date"  # before the sampling
    assert sh.post(client, ANALYSES, {**body, "report_number": ""}).json()["code"] == "invalid_value"
    assert sh.post(client, ANALYSES, {**body, "sample_id": 999999}).json()["code"] == "invalid_value"
    # the preview of the form: the same rule, nothing saved
    preview = sh.post(client, f"{ANALYSES}preview/", qh.values(median_defect="0.1"))
    assert preview.status_code == 200 and preview.json()["category"] == "virgin"
    assert OilAnalysis.objects.count() == 1
    detail = client.get(f"{ANALYSES}{analysis['id']}/").json()
    assert detail["proposal"]["category"] == "virgin" and detail["sample"]["code"] == sample.code


def test_q18_the_certificate_is_archived_and_served_to_the_staff_only(client, settings):
    customer, tank, _ticket, _batch = qh.stocked_tank()
    _sample, analysis = qh.sample_and_analysis(tank, customer)
    sh.login(client, "office")
    media_before = media_files(settings)
    url = f"{ANALYSES}{analysis.id}/certificate/"
    content = b"%PDF-1.4 rapporto di prova di Mario Rossi"
    response = client.post(url, {"file": SimpleUploadedFile("RdP Mario Rossi.pdf", content, content_type="application/pdf")})
    assert response.status_code == 201, response.content
    assert response["Cache-Control"] == "no-store"
    stored = ProtectedFile.objects.get()
    assert (stored.kind, bytes(stored.content), stored.size_bytes) == (ProtectedFile.KIND_QUALITY_CERTIFICATE, content, len(content))
    # in the database, never a file under MEDIA_ROOT (served without authentication)
    assert media_files(settings) == media_before
    again = client.post(url, {"file": SimpleUploadedFile("altro.pdf", b"%PDF-1.4 altro", content_type="application/pdf")})
    assert again.json()["code"] == "certificate_present"
    assert client.post(f"{ANALYSES}{analysis.id}/certificate/", {}).json()["code"] == "file_required"
    download = client.get(url)
    assert download.status_code == 200 and download.content == content
    assert (download["Cache-Control"], download["X-Content-Type-Options"]) == ("no-store", "nosniff")
    assert download["Content-Disposition"].startswith("attachment")
    # the audit names neither the file nor the person
    for event in AuditEvent.objects.filter(event_type__in=("quality.certificate_attached", "archive.stored", "archive.downloaded")):
        assert "Rossi" not in json.dumps(event.payload)
    for role in ("tablet", "forklift", "viewer"):
        sh.login(client, role)
        assert client.get(url).status_code == 403
    client.logout()
    assert client.get(url).status_code in (401, 403)


def test_the_analyses_never_load_the_certificate_content(client):
    customer, tank, _ticket, _batch = qh.stocked_tank()
    _sample, analysis = qh.sample_and_analysis(tank, customer, body=qh.values(waxes="140", waxes_c40_c46="290"))
    quality.attach_certificate(analysis.id, SimpleUploadedFile("rdp.pdf", b"%PDF-1.4 " + b"x" * 4096,
                                                               content_type="application/pdf"), actor=None)
    loaded = quality.analysis_queryset().get(pk=analysis.id)
    assert "content" in loaded.certificate.get_deferred_fields()
    assert [item.certificate.get_deferred_fields() >= {"content"} for item in quality.analyses({})] == [True]
    sh.login(client, "office")
    listed = client.get(ANALYSES).json()["results"][0]
    assert (listed["waxes"], listed["waxes_c40_c46"], listed["certificate"]["size_bytes"]) == ("140", "290", 4105)
    assert client.get(f"{ANALYSES}{analysis.id}/").json()["waxes_c40_c46"] == "290"


def test_q19_two_analyses_of_one_sample_and_the_void_of_one_in_use(client):
    customer, tank, _ticket, _batch = qh.stocked_tank()
    sample, first = qh.sample_and_analysis(tank, customer, body=qh.values(free_acidity="0.81"))
    second, _warnings = quality.create_analysis({"sample_id": sample.id, "report_number": "RdP-bis", "report_date": sh.TODAY.isoformat(),
                                                 "panel_id": TastingPanelFactory().id, **qh.EVO_AT_LIMIT}, actor=None)
    sh.login(client, "office")
    response = sh.post(client, "/api/v1/sian/classifications/", {"tank_id": tank.id, "customer_id": customer.id, "category_to": "evo",
                                                                  "analysis_id": second.id, "reason": "Classificazione dal rapporto bis"})
    assert response.status_code == 201, response.content
    classification = response.json()
    assert classification["analysis"]["id"] == second.id
    in_use = sh.post(client, f"{ANALYSES}{second.id}/void/", {"reason": "Rapporto sostituito dal laboratorio"})
    assert (in_use.status_code, in_use.json()["code"], in_use.json()["classification_ids"]) == (409, "analysis_in_use", [classification["id"]])
    assert sh.post(client, f"{ANALYSES}{first.id}/void/", {"reason": "Rapporto sostituito dal laboratorio"}).status_code == 200
    sh.login(client, "admin")
    assert sh.post(client, f"/api/v1/sian/classifications/{classification['id']}/reverse/",
                   {"reason": "Classificazione da rifare"}).status_code == 200
    assert sh.post(client, f"{ANALYSES}{second.id}/void/", {"reason": "Rapporto sostituito dal laboratorio"}).status_code == 200
    # a sample with live analyses is not voided; once they are, it is
    assert sh.post(client, f"{SAMPLES}{sample.id}/void/", {"reason": "Campione esaurito e chiuso"}).status_code == 200
    listed = client.get(f"{ANALYSES}?sample_id={sample.id}&usable=true").json()
    assert listed["count"] == 0


def test_a_sample_with_a_live_analysis_is_not_voided():
    customer, tank, _ticket, _batch = qh.stocked_tank()
    sample, _analysis = qh.sample_and_analysis(tank, customer)
    with pytest.raises(QualityError) as refused:
        quality.void_sample(sample.id, reason="Campione da eliminare", actor=None)
    assert refused.value.code == "sample_has_analyses"
    assert OilSample.objects.get(pk=sample.id).voided_at is None


def test_the_analyses_api_by_role(client):
    customer, tank, _ticket, _batch = qh.stocked_tank()
    sample, analysis = qh.sample_and_analysis(tank, customer)
    for role in ("superuser", "admin", "office"):
        sh.login(client, role)
        assert client.get(ANALYSES).status_code == 200
        assert client.get(f"{ANALYSES}{analysis.id}/").status_code == 200
        assert client.get("/api/v1/quality/limits/").json()["limits"]
    for role in ("tablet", "forklift", "viewer"):
        sh.login(client, role)
        assert client.get(ANALYSES).status_code == 403
        assert client.get(f"{ANALYSES}{analysis.id}/").status_code == 403
        assert sh.post(client, ANALYSES, {"sample_id": sample.id}).status_code == 403
        assert sh.post(client, SAMPLES, {"tank_id": tank.id}).status_code == 403
    client.force_login(UserFactory(role="office"))
    assert client.put(f"{ANALYSES}{analysis.id}/", "{}", content_type="application/json").status_code == 405
    assert client.delete(f"{SAMPLES}{sample.id}/").status_code == 405


def test_the_analysis_of_a_partita_sample_is_offered_for_its_tank_and_customer(client):
    customer, tank, ticket, _batch = qh.stocked_tank()
    other_customer, other_tank, _ticket, _batch = qh.stocked_tank()
    sample = quality.create_sample({"ticket_id": ticket.id, "purpose": "classification",
                                    "laboratory_id": LaboratoryFactory().id, "sent_to_lab_on": sh.TODAY.isoformat()},
                                   actor=None)
    analysis, _warnings = quality.create_analysis({"sample_id": sample.id, "report_number": "RdP-P1",
                                                   "report_date": sh.TODAY.isoformat(), **qh.EVO_AT_LIMIT}, actor=None)
    sh.login(client, "office")
    offered = client.get(ANALYSES, {"tank_id": tank.id, "customer_id": customer.id, "usable": "true"}).json()
    assert [row["id"] for row in offered["results"]] == [analysis.id]
    assert client.get(ANALYSES, {"tank_id": other_tank.id, "customer_id": customer.id}).json()["count"] == 0
    assert client.get(ANALYSES, {"tank_id": tank.id, "customer_id": other_customer.id}).json()["count"] == 0


def test_the_analysis_of_an_own_partita_sample_is_offered_and_used_for_the_mills_oil(client):
    from oilmill.models import QueueTicket, TankMovement

    _customer, tank, ticket, _batch = qh.stocked_tank()
    # the same partita as an own one: no customer, its oil in the tank the mill's
    QueueTicket.objects.filter(pk=ticket.pk).update(account=QueueTicket.ACCOUNT_OWN, customer=None)
    TankMovement.objects.filter(ticket_id=ticket.pk).update(owner=None)
    sample = quality.create_sample({"ticket_id": ticket.id, "purpose": "classification",
                                    "laboratory_id": LaboratoryFactory().id, "sent_to_lab_on": sh.TODAY.isoformat()},
                                   actor=None)
    analysis, _warnings = quality.create_analysis({"sample_id": sample.id, "report_number": "RdP-P1", "report_date": sh.TODAY.isoformat(),
                                                   "panel_id": TastingPanelFactory().id, **qh.EVO_AT_LIMIT}, actor=None)
    sh.login(client, "office")
    offered = client.get(ANALYSES, {"tank_id": tank.id, "owner": "mill", "usable": "true"}).json()
    assert [row["id"] for row in offered["results"]] == [analysis.id]
    classified = sh.post(client, "/api/v1/sian/classifications/", {"tank_id": tank.id, "category_to": "evo", "analysis_id": analysis.id,
                                                                    "reason": "Classificazione dal rapporto della partita"})
    assert classified.status_code == 201, classified.content
    assert classified.json()["analysis"]["id"] == analysis.id


def test_the_retention_report_counts_the_quality_documents_past_their_years(client):
    from oilmill.models import AdminPolicy
    from oilmill.tests.factories import OilAnalysisFactory, OilSampleFactory, ProtectedFileFactory

    AdminPolicy.objects.filter(pk=1).update(quality_document_retention_years=5)
    old = Campaign.objects.create(label="2019/20", start_date=date(2019, 7, 1), end_date=date(2020, 6, 30))
    recent = Campaign.objects.create(label="2021/22", start_date=date(2021, 7, 1), end_date=date(2022, 6, 30))
    expired = OilSampleFactory(campaign=old)
    OilAnalysisFactory(sample=expired, certificate=ProtectedFileFactory(kind=ProtectedFile.KIND_QUALITY_CERTIFICATE))
    OilAnalysisFactory(sample=expired)
    OilAnalysisFactory(sample=OilSampleFactory(campaign=recent))
    OilAnalysisFactory(sample=OilSampleFactory())
    sh.login(client, "admin")
    response = client.get("/api/v1/quality/retention/")
    assert response.status_code == 200
    assert response.json() == {"retention_years": 5, "cutoff": "2021-11-25", "samples": 1, "analyses": 2,
                               "certificates": 1, "automatic_purge": False}
    sh.login(client, "office")
    assert client.get("/api/v1/quality/retention/").status_code == 403
