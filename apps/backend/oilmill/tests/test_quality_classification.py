"""WG-Q: the classification of the oil rests on an analysis (docs/specs/parere-ondata-g.md §1.2
"Collegamento analisi → classificazione → SIAN", §1.4, §1.5 Q-07, Q-08, Q-09): the policy
``classification_analysis_required`` (block for extra vergine and vergine, a confirmation with a
reason for lampante), the subject of the sample, the loads after the sampling, the category the
analysis supports, the laboratory and the panel, the T10 draft citing the test report, the audit
``quality.override`` without names."""

import json
from datetime import date, datetime, timedelta

import pytest
from django.utils import timezone

from oilmill.models import AuditEvent, OilClassification
from oilmill.services import quality
from oilmill.services.quality_common import QualityError
from oilmill.services.sian import SianError, classifications
from oilmill.tests import quality_helpers as qh
from oilmill.tests import sian_helpers as sh
from oilmill.tests.factories import LaboratoryFactory, OilQualityLimitFactory, TastingPanelFactory, UserFactory

pytestmark = pytest.mark.django_db
URL = "/api/v1/sian/classifications/"
REASON = "Classificazione dal rapporto di prova"
CONFIRM_REASON = "Declassata senza analisi su decisione del titolare"


@pytest.fixture(autouse=True)
def _time(monkeypatch):
    sh.setup_time(monkeypatch)
    qh.seed()


def body(tank, customer, category="evo", **extra):
    return {"tank_id": tank.id, "customer_id": customer.id if customer else None, "category_to": category, "reason": REASON, **extra}


def at(monkeypatch, moment):
    monkeypatch.setattr(timezone, "now", lambda: moment)


# --- without an analysis --------------------------------------------------------------------


def test_extra_vergine_without_an_analysis_is_refused_by_default(office):
    customer, tank, _ticket, _batch = qh.stocked_tank()
    response = sh.post(office, URL, body(tank, customer))
    assert (response.status_code, response.json()["code"]) == (409, "analysis_required")
    assert sh.post(office, URL, body(tank, customer, "virgin")).json()["code"] == "analysis_required"
    assert not OilClassification.objects.exists()


def test_q09_lampante_without_an_analysis_with_a_confirmation_and_its_audit(office):
    customer, tank, _ticket, _batch = qh.stocked_tank()
    first = sh.post(office, URL, body(tank, customer, "lampante"))
    assert (first.status_code, first.json()["code"]) == (409, "confirmation_required")
    assert first.json()["warnings"] == [{"code": "analysis_missing", "severity": "warning", "reason_required": True,
                                          "category": "lampante"}]
    # the code acknowledged but no reason: still to confirm; a reason too short: 400
    assert sh.post(office, URL, body(tank, customer, "lampante", acknowledge=["analysis_missing"])).json()["code"] == "confirmation_required"
    short = sh.post(office, URL, body(tank, customer, "lampante", acknowledge=["analysis_missing"], override_reason="corto"))
    assert (short.status_code, short.json()["code"]) == (400, "reason_required")
    response = sh.post(office, URL, body(tank, customer, "lampante", acknowledge=["analysis_missing"], override_reason=CONFIRM_REASON))
    assert response.status_code == 201, response.content
    data = response.json()
    assert (data["category_to"], data["analysis"], data["operation"]["code"]) == ("lampante", None, "T10")
    event = AuditEvent.objects.get(event_type="quality.override")
    assert event.payload == {"classification_id": data["id"], "tank_id": tank.id, "owner": "customer",
                             "customer_number": customer.customer_number, "category_to": "lampante", "analysis_id": None,
                             "codes": ["analysis_missing"], "reason": CONFIRM_REASON}
    assert event.actor_id == office.user.id and customer.full_name not in json.dumps(event.payload)


def test_the_policy_may_ask_only_a_confirmation_for_the_extra_vergine(office):
    customer, tank, _ticket, _batch = qh.stocked_tank()
    qh.policy(classification_analysis_required="confirm")
    assert sh.post(office, URL, body(tank, customer)).json()["code"] == "confirmation_required"
    done = sh.post(office, URL, body(tank, customer, acknowledge=["analysis_missing"], override_reason=CONFIRM_REASON))
    assert done.status_code == 201, done.content
    qh.policy(classification_analysis_required_lampante="block")
    other, other_tank, _t, _b = qh.stocked_tank()
    assert sh.post(office, URL, body(other_tank, other, "lampante")).json()["code"] == "analysis_required"


# --- with an analysis -----------------------------------------------------------------------


def test_q08_the_analysis_supports_the_category_and_the_t10_cites_the_test_report(office):
    customer, tank, _ticket, _batch = qh.stocked_tank()
    laboratory = LaboratoryFactory(name="Laboratorio Chimico Merceologico")
    panel = TastingPanelFactory(name="Comitato di assaggio di Bari")
    _sample, analysis = qh.sample_and_analysis(tank, customer, body=qh.values(free_acidity="0.81"), laboratory=laboratory, panel=panel)
    assert analysis.proposed_category == "virgin"
    refused = sh.post(office, URL, body(tank, customer, "evo", analysis_id=analysis.id))
    assert (refused.status_code, refused.json()["code"], refused.json()["proposed_category"]) == (409, "analysis_does_not_support", "virgin")
    # no confirmation ever overrides it
    again = sh.post(office, URL, body(tank, customer, "evo", analysis_id=analysis.id, acknowledge=["analysis_does_not_support"],
                                     override_reason=CONFIRM_REASON))
    assert again.json()["code"] == "analysis_does_not_support"
    response = sh.post(office, URL, body(tank, customer, "virgin", analysis_id=analysis.id))
    assert response.status_code == 201, response.content
    data = response.json()
    assert data["analysis"] == {"id": analysis.id, "report_number": analysis.report_number, "report_date": sh.TODAY.isoformat(),
                                "proposed_category": "virgin", "sample_id": analysis.sample_id, "voided": False}
    assert data["warnings"] == []
    # the reference the classification keeps for the history: 60 characters at most
    reference = f"RdP n. {analysis.report_number} del {sh.TODAY:%d/%m/%Y} – Laboratorio Chimico Merceologico"
    assert data["analysis_ref"] == reference[:60] and len(reference) > 60
    t10 = sh.line(f"classification:{data['id']}")
    assert (t10.code.code, t10.document_type, t10.document_number, t10.document_date) == (
        "T10", "lab_report", analysis.report_number, sh.TODAY)
    assert t10.notes == (f"Classificazione: Olio di oliva vergine. Rapporto di prova n. {analysis.report_number} del "
                         f"{sh.TODAY:%d/%m/%Y} (laboratorio Laboratorio Chimico Merceologico), panel Comitato di assaggio di Bari.")
    assert OilClassification.objects.get(pk=data["id"]).analysis_id == analysis.id
    # the audit of the classification: the analysis by its id only
    event = AuditEvent.objects.get(event_type="sian.classification_recorded")
    assert event.payload["analysis_id"] == analysis.id and "Laboratorio" not in json.dumps(event.payload)


def test_a_lower_category_than_the_analysis_is_allowed_with_an_information(office):
    customer, tank, _ticket, _batch = qh.stocked_tank()
    _sample, analysis = qh.sample_and_analysis(tank, customer)
    response = sh.post(office, URL, body(tank, customer, "virgin", analysis_id=analysis.id))
    assert response.status_code == 201
    assert response.json()["warnings"] == [{"code": "classification_below_analysis", "severity": "info", "proposed_category": "evo"}]


def test_q07_a_sample_before_the_last_load_of_the_owner(monkeypatch, client):
    rome = sh.ROME
    customer = sh.producer()
    tank = sh.tank()
    at(monkeypatch, datetime(2026, 11, 10, 7, 0, tzinfo=rome))
    sh.complete(customer=customer, kg="200.00", destination="t0b", storage=tank, when=datetime(2026, 11, 10, 7, 0, tzinfo=rome))
    at(monkeypatch, datetime(2026, 11, 10, 8, 0, tzinfo=rome))
    sample = quality.create_sample({"tank_id": tank.id, "customer_id": customer.id, "purpose": "classification",
                                    "laboratory_id": LaboratoryFactory().id}, actor=None)
    at(monkeypatch, datetime(2026, 11, 10, 15, 0, tzinfo=rome))
    sh.complete(customer=customer, kg="100.00", destination="t0b", storage=tank, when=datetime(2026, 11, 10, 15, 0, tzinfo=rome))
    at(monkeypatch, datetime(2026, 11, 12, 10, 0, tzinfo=rome))
    analysis, _w = quality.create_analysis({"sample_id": sample.id, "report_number": "77/26", "report_date": "2026-11-11",
                                            "panel_id": TastingPanelFactory().id, **qh.EVO_AT_LIMIT}, actor=None)
    office = sh.login(client, "office")
    refused = sh.post(office, URL, body(tank, customer, analysis_id=analysis.id))
    assert (refused.status_code, refused.json()["code"]) == (409, "analysis_predates_load")
    qh.policy(analysis_sample_after_last_load="confirm")
    asked = sh.post(office, URL, body(tank, customer, analysis_id=analysis.id))
    assert (asked.status_code, asked.json()["code"]) == (409, "confirmation_required")
    assert [warning["code"] for warning in asked.json()["warnings"]] == ["analysis_predates_load"]
    done = sh.post(office, URL, body(tank, customer, analysis_id=analysis.id, acknowledge=["analysis_predates_load"],
                                    override_reason="Il secondo carico è della stessa partita di olive"))
    assert done.status_code == 201, done.content
    assert done.json()["classified_on"] == "2026-11-12" and done.json()["kg"] == "300.00"
    assert AuditEvent.objects.get(event_type="quality.override").payload["codes"] == ["analysis_predates_load"]


def test_the_subject_the_void_and_the_panel_of_the_analysis(office):
    customer, tank, _ticket, _batch = qh.stocked_tank()
    other_customer, other_tank, _t, _b = qh.stocked_tank()
    _sample, foreign = qh.sample_and_analysis(other_tank, other_customer)
    mismatch = sh.post(office, URL, body(tank, customer, analysis_id=foreign.id))
    assert (mismatch.status_code, mismatch.json()["code"]) == (409, "analysis_subject_mismatch")
    _sample, without_panel = qh.sample_and_analysis(tank, customer, panel=False,
                                                    body=qh.values(median_defect=None, median_fruity=None))
    assert sh.post(office, URL, body(tank, customer, "virgin", analysis_id=without_panel.id)).json()["code"] == "organoleptic_missing"
    sample, voided = qh.sample_and_analysis(tank, customer)
    quality.void_analysis(voided.id, reason="Rapporto emesso per errore", actor=None)
    assert sh.post(office, URL, body(tank, customer, analysis_id=voided.id)).json()["code"] == "analysis_voided"
    assert sh.post(office, URL, body(tank, customer, analysis_id=999999)).json()["code"] == "invalid_value"


def test_a_laboratory_not_accredited_and_a_panel_not_recognised_ask_a_confirmation(office):
    customer, tank, _ticket, _batch = qh.stocked_tank()
    _sample, analysis = qh.sample_and_analysis(tank, customer, laboratory=LaboratoryFactory(accreditation_number=""),
                                               panel=TastingPanelFactory(recognition_ref=""))
    asked = sh.post(office, URL, body(tank, customer, analysis_id=analysis.id))
    assert asked.json()["code"] == "confirmation_required"
    assert [(item["code"], item["state"], item["reason_required"] if "reason_required" in item else False)
            for item in asked.json()["warnings"]] == [("lab_not_accredited", "not_accredited", False),
                                                      ("panel_not_recognized", "not_recognized", False)]
    done = sh.post(office, URL, body(tank, customer, analysis_id=analysis.id, acknowledge=["lab_not_accredited", "panel_not_recognized"]))
    assert done.status_code == 201, done.content
    assert AuditEvent.objects.get(event_type="quality.override").payload["codes"] == ["lab_not_accredited", "panel_not_recognized"]


def test_the_checks_of_laboratory_and_panel_may_be_only_warnings(office):
    qh.policy(lab_accreditation_check="warn", panel_recognition_check="warn", analysis_max_age_days=1)
    customer, tank, _ticket, _batch = qh.stocked_tank()
    _sample, analysis = qh.sample_and_analysis(tank, customer, laboratory=LaboratoryFactory(
        accreditation_expires_on=sh.TODAY - timedelta(days=1)), panel=TastingPanelFactory(review_due_on=sh.TODAY - timedelta(days=1)))
    response = sh.post(office, URL, body(tank, customer, analysis_id=analysis.id, classified_on=sh.TODAY.isoformat()))
    assert response.status_code == 201, response.content
    assert {item["code"]: item["severity"] for item in response.json()["warnings"]} == {
        "lab_not_accredited": "info", "panel_not_recognized": "info"}
    assert not AuditEvent.objects.filter(event_type="quality.override").exists()


def test_an_old_analysis_is_an_information(monkeypatch, client):
    customer, tank, _ticket, _batch = qh.stocked_tank()
    _sample, analysis = qh.sample_and_analysis(tank, customer)
    later = sh.NOW + timedelta(days=61)
    at(monkeypatch, later)
    office = sh.login(client, "office")  # a session of that day
    response = sh.post(office, URL, body(tank, customer, analysis_id=analysis.id))
    assert response.status_code == 201, response.content
    assert response.json()["warnings"] == [{"code": "analysis_stale", "severity": "info", "days": 61, "max_days": 60}]


def test_a_sample_of_the_partita_classifies_its_t0b_tank():
    customer, tank, ticket, _batch = qh.stocked_tank()
    sample = quality.create_sample({"ticket_id": ticket.id, "purpose": "classification"}, actor=None)
    analysis, _w = quality.create_analysis({"sample_id": sample.id, "report_number": "9/26", "report_date": sh.TODAY.isoformat(),
                                            "laboratory_id": LaboratoryFactory().id, "panel_id": TastingPanelFactory().id,
                                            **qh.EVO_AT_LIMIT}, actor=None)
    item = classifications.record(body(tank, customer, analysis_id=analysis.id), actor=UserFactory(role="office"))
    assert (item.category_to, item.analysis_id) == ("evo", analysis.id)
    other_tank = sh.tank()
    with pytest.raises(SianError) as refused:
        classifications.record(body(other_tank, customer, analysis_id=analysis.id), actor=None)
    assert refused.value.code in ("no_stock", "analysis_subject_mismatch")


# --- fix round of wave G (Q-2, Q-3, Q-5) ------------------------------------------------------


FAEE_REASON = "Esteri etilici richiesti al laboratorio, in arrivo"


def test_q2_a_missing_chemical_parameter_asks_a_confirmation_with_a_reason(office):
    customer, tank, _ticket, _batch = qh.stocked_tank()
    _sample, analysis = qh.sample_and_analysis(tank, customer, body=qh.values(ethyl_esters=None))
    assert (analysis.proposed_category, analysis.proposal_reasons) == ("virgin", ["parameter_missing"])
    asked = sh.post(office, URL, body(tank, customer, analysis_id=analysis.id))
    assert (asked.status_code, asked.json()["code"]) == (409, "confirmation_required")
    assert asked.json()["warnings"] == [{"code": "parameter_missing", "severity": "warning", "reason_required": True,
                                         "analysis_id": analysis.id, "category": "evo", "parameters": ["ethyl_esters"]}]
    no_reason = sh.post(office, URL, body(tank, customer, analysis_id=analysis.id, acknowledge=["parameter_missing"]))
    assert no_reason.json()["code"] == "confirmation_required"
    done = sh.post(office, URL, body(tank, customer, analysis_id=analysis.id, acknowledge=["parameter_missing"],
                                    override_reason=FAEE_REASON))
    assert done.status_code == 201, done.content
    assert done.json()["category_to"] == "evo"
    event = AuditEvent.objects.get(event_type="quality.override")
    assert (event.payload["codes"], event.payload["analysis_id"], event.actor_id) == (["parameter_missing"], analysis.id, office.user.id)


def test_q2_the_policy_may_refuse_a_missing_parameter_and_a_value_out_of_range_is_never_confirmed(office):
    qh.policy(analysis_parameters_required="block")
    customer, tank, _ticket, _batch = qh.stocked_tank()
    _sample, analysis = qh.sample_and_analysis(tank, customer, body=qh.values(ethyl_esters=None))
    refused = sh.post(office, URL, body(tank, customer, analysis_id=analysis.id))
    assert (refused.status_code, refused.json()["code"], refused.json()["parameters"]) == (409, "parameter_missing", ["ethyl_esters"])
    # the vergine has no FAEE limit: proved without a confirmation
    assert sh.post(office, URL, body(tank, customer, "virgin", analysis_id=analysis.id)).status_code == 201
    qh.policy(analysis_parameters_required="confirm")
    other, other_tank, _t, _b = qh.stocked_tank()
    _sample, out = qh.sample_and_analysis(other_tank, other, body=qh.values(ethyl_esters=None, k232="2.55"))
    response = sh.post(office, URL, body(other_tank, other, analysis_id=out.id, acknowledge=["parameter_missing"],
                                         override_reason=FAEE_REASON))
    assert (response.status_code, response.json()["code"], response.json()["out_of_range"]) == (
        409, "analysis_does_not_support", ["k232"])


def test_q3_a_sample_of_the_tank_before_a_load_of_another_owner(monkeypatch, client):
    rome = sh.ROME
    customer, other = sh.producer(), sh.producer()
    tank = sh.tank()
    at(monkeypatch, datetime(2026, 11, 10, 7, 0, tzinfo=rome))
    sh.complete(customer=customer, kg="200.00", destination="t0b", storage=tank, when=datetime(2026, 11, 10, 7, 0, tzinfo=rome))
    at(monkeypatch, datetime(2026, 11, 10, 8, 0, tzinfo=rome))
    sample = quality.create_sample({"tank_id": tank.id, "customer_id": customer.id, "purpose": "classification",
                                    "laboratory_id": LaboratoryFactory().id}, actor=None)
    at(monkeypatch, datetime(2026, 11, 10, 15, 0, tzinfo=rome))
    sh.complete(customer=other, kg="100.00", destination="t0b", storage=tank, when=datetime(2026, 11, 10, 15, 0, tzinfo=rome))
    at(monkeypatch, datetime(2026, 11, 12, 10, 0, tzinfo=rome))
    analysis, _w = quality.create_analysis({"sample_id": sample.id, "report_number": "78/26", "report_date": "2026-11-11",
                                            "panel_id": TastingPanelFactory().id, **qh.EVO_AT_LIMIT}, actor=None)
    office = sh.login(client, "office")
    # the oil of the tank is one mass: another owner's load changes the customer's oil too
    refused = sh.post(office, URL, body(tank, customer, analysis_id=analysis.id))
    assert (refused.status_code, refused.json()["code"]) == (409, "analysis_predates_load")


def test_q3_a_sample_of_a_partita_for_a_tank_holding_other_loads(monkeypatch, client):
    rome = sh.ROME
    customer = sh.producer()
    tank = sh.tank()
    at(monkeypatch, datetime(2026, 11, 10, 7, 0, tzinfo=rome))
    first, _batch = sh.complete(customer=customer, kg="200.00", destination="t0b", storage=tank,
                                when=datetime(2026, 11, 10, 7, 0, tzinfo=rome))
    sample = quality.create_sample({"ticket_id": first.id, "purpose": "classification"}, actor=None)
    at(monkeypatch, datetime(2026, 11, 11, 9, 0, tzinfo=rome))
    sh.complete(customer=customer, kg="150.00", destination="t0b", storage=tank, when=datetime(2026, 11, 11, 9, 0, tzinfo=rome))
    at(monkeypatch, datetime(2026, 11, 12, 10, 0, tzinfo=rome))
    analysis, _w = quality.create_analysis({"sample_id": sample.id, "report_number": "79/26", "report_date": "2026-11-11",
                                            "laboratory_id": LaboratoryFactory().id, "panel_id": TastingPanelFactory().id,
                                            **qh.EVO_AT_LIMIT}, actor=None)
    office = sh.login(client, "office")
    asked = sh.post(office, URL, body(tank, customer, analysis_id=analysis.id))
    assert (asked.status_code, asked.json()["code"]) == (409, "confirmation_required")
    (warning,) = asked.json()["warnings"]
    assert (warning["code"], warning["reason_required"], warning["stock_before_kg"], len(warning["movement_ids"])) == (
        "analysis_not_representative", True, "0.00", 1)
    qh.policy(analysis_representativeness="block")
    assert sh.post(office, URL, body(tank, customer, analysis_id=analysis.id)).json()["code"] == "analysis_not_representative"
    qh.policy(analysis_representativeness="confirm")
    done = sh.post(office, URL, body(tank, customer, analysis_id=analysis.id, acknowledge=["analysis_not_representative"],
                                    override_reason="Le due partite vengono dallo stesso oliveto e raccolta"))
    assert done.status_code == 201, done.content
    assert done.json()["kg"] == "350.00"
    assert AuditEvent.objects.get(event_type="quality.override").payload["codes"] == ["analysis_not_representative"]


def test_q3_a_partita_loaded_on_oil_already_in_the_tank_is_not_representative():
    customer = sh.producer()
    tank = sh.tank()
    sh.complete(customer=sh.producer(), kg="90.00", destination="t0b", storage=tank, when=sh.NOW - timedelta(hours=5))
    ticket, _batch = sh.complete(customer=customer, kg="200.00", destination="t0b", storage=tank)
    sample = quality.create_sample({"ticket_id": ticket.id, "purpose": "classification"}, actor=None)
    analysis, _w = quality.create_analysis({"sample_id": sample.id, "report_number": "80/26", "report_date": sh.TODAY.isoformat(),
                                            "laboratory_id": LaboratoryFactory().id, "panel_id": TastingPanelFactory().id,
                                            **qh.EVO_AT_LIMIT}, actor=None)
    with pytest.raises(QualityError) as asked:
        classifications.record(body(tank, customer, analysis_id=analysis.id), actor=None)
    assert asked.value.code == "confirmation_required"
    (warning,) = asked.value.extra["warnings"]
    assert (warning["code"], warning["stock_before_kg"], warning["movement_ids"]) == ("analysis_not_representative", "90.00", [])


def test_q5_the_classification_reads_the_limits_of_its_own_day(monkeypatch, client):
    rome = sh.ROME
    customer = sh.producer()
    tank = sh.tank()
    at(monkeypatch, datetime(2026, 11, 10, 7, 0, tzinfo=rome))
    sh.complete(customer=customer, kg="200.00", destination="t0b", storage=tank, when=datetime(2026, 11, 10, 7, 0, tzinfo=rome))
    at(monkeypatch, datetime(2026, 11, 10, 8, 0, tzinfo=rome))
    sample = quality.create_sample({"tank_id": tank.id, "customer_id": customer.id, "purpose": "classification",
                                    "laboratory_id": LaboratoryFactory().id}, actor=None)
    # a stricter acidity of the extra vergine in force from 20/11 (the other limits unchanged)
    OilQualityLimitFactory(parameter="free_acidity", category="evo", value=qh.D("0.50"), decimals=2, valid_from=date(2026, 11, 20),
                           verified=True)
    at(monkeypatch, sh.NOW)
    analysis, _w = quality.create_analysis({"sample_id": sample.id, "report_number": "81/26", "report_date": "2026-11-11",
                                            "panel_id": TastingPanelFactory().id, **qh.values(free_acidity="0.70")}, actor=None)
    assert analysis.proposed_category == "evo"  # with the limits of the sampling day
    office = sh.login(client, "office")
    refused = sh.post(office, URL, body(tank, customer, analysis_id=analysis.id))
    assert (refused.status_code, refused.json()["code"], refused.json()["proposed_category"]) == (
        409, "analysis_does_not_support", "virgin")
    # classified on a day before the new limit: the old one holds
    done = sh.post(office, URL, body(tank, customer, analysis_id=analysis.id, classified_on="2026-11-15"))
    assert done.status_code == 201, done.content
    assert done.json()["category_to"] == "evo"


# --- the moment of the classification, not its day -----------------------------------------------------------------


def _tank_at_eight(monkeypatch):
    rome = sh.ROME
    at(monkeypatch, datetime(2026, 11, 25, 8, 0, tzinfo=rome))
    customer, tank, _ticket, _batch = qh.stocked_tank(when=datetime(2026, 11, 25, 8, 0, tzinfo=rome))
    return customer, tank


def test_a_sample_taken_after_the_moment_of_the_classification_is_refused(monkeypatch, client):
    rome = sh.ROME
    customer, tank = _tank_at_eight(monkeypatch)
    at(monkeypatch, datetime(2026, 11, 25, 10, 30, tzinfo=rome))
    _sample, analysis = qh.sample_and_analysis(tank, customer, sampled_at=datetime(2026, 11, 25, 10, 30, tzinfo=rome))
    at(monkeypatch, datetime(2026, 11, 25, 17, 0, tzinfo=rome))
    office = sh.login(client, "office")
    refused = sh.post(office, URL, body(tank, customer, analysis_id=analysis.id, classified_at="2026-11-25T09:00"))
    assert (refused.status_code, refused.json()["code"], refused.json()["detail"]) == (
        409, "analysis_after_classification", "Il campione è successivo alla classificazione.")
    assert not OilClassification.objects.exists()
    done = sh.post(office, URL, body(tank, customer, analysis_id=analysis.id, classified_at="2026-11-25T11:00"))
    assert done.status_code == 201, done.content


def test_a_load_after_the_moment_of_the_classification_does_not_make_the_sample_older_than_the_oil(monkeypatch, client):
    rome = sh.ROME
    customer, tank = _tank_at_eight(monkeypatch)
    at(monkeypatch, datetime(2026, 11, 25, 8, 30, tzinfo=rome))
    _sample, analysis = qh.sample_and_analysis(tank, customer, sampled_at=datetime(2026, 11, 25, 8, 30, tzinfo=rome))
    at(monkeypatch, datetime(2026, 11, 25, 12, 0, tzinfo=rome))
    sh.complete(customer=customer, kg="100.00", destination="t0b", storage=tank, when=datetime(2026, 11, 25, 12, 0, tzinfo=rome))
    at(monkeypatch, datetime(2026, 11, 25, 17, 0, tzinfo=rome))
    office = sh.login(client, "office")
    done = sh.post(office, URL, body(tank, customer, analysis_id=analysis.id, classified_at="2026-11-25T09:00"))
    assert done.status_code == 201, done.content
    assert (done.json()["kg"], done.json()["warnings"]) == ("480.00", [])


def test_a_partita_loaded_after_the_moment_of_the_classification_leaves_its_sample_representative(monkeypatch, client):
    rome = sh.ROME
    customer, tank = sh.producer(), sh.tank()
    at(monkeypatch, datetime(2026, 11, 25, 7, 0, tzinfo=rome))
    first, _batch = sh.complete(customer=customer, kg="200.00", destination="t0b", storage=tank,
                                when=datetime(2026, 11, 25, 7, 0, tzinfo=rome))
    sample = quality.create_sample({"ticket_id": first.id, "purpose": "classification"}, actor=None)
    at(monkeypatch, datetime(2026, 11, 25, 12, 0, tzinfo=rome))
    sh.complete(customer=customer, kg="150.00", destination="t0b", storage=tank, when=datetime(2026, 11, 25, 12, 0, tzinfo=rome))
    at(monkeypatch, datetime(2026, 11, 25, 17, 0, tzinfo=rome))
    analysis, _w = quality.create_analysis({"sample_id": sample.id, "report_number": "81/26", "report_date": "2026-11-25",
                                            "laboratory_id": LaboratoryFactory().id, "panel_id": TastingPanelFactory().id,
                                            **qh.EVO_AT_LIMIT}, actor=None)
    office = sh.login(client, "office")
    done = sh.post(office, URL, body(tank, customer, analysis_id=analysis.id, classified_at="2026-11-25T09:00"))
    assert done.status_code == 201, done.content
    assert (done.json()["kg"], done.json()["warnings"]) == ("200.00", [])
