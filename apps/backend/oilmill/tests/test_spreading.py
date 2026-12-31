"""WG-S, the spreading (L. 574/1996): off without a region, the plots and their exclusions, the
notices to the mayor (form, report, PDF, lifecycle), the register with the limits per material and
plant cycle in the year of the rule set, the notice's lead days, the water taken from a container,
the CSV and the privacy of the holders (docs/specs/parere-ondata-g.md §2.3, §2.5, §2.6 S-08...S-13,
S-16)."""

import threading
from datetime import date
from decimal import Decimal

import pytest
from django.core.files.uploadedfile import SimpleUploadedFile
from django.db import close_old_connections, connection
from django.test import Client
from django.test.utils import CaptureQueriesContext
from django.utils import timezone

from oilmill.models import (
    AdminPolicy,
    AuditEvent,
    Campaign,
    ProtectedFile,
    SpreadingEvent,
    SpreadingNotice,
    SpreadingOrdinance,
    SpreadingRuleSet,
    UserProfile,
    VegetationWaterMovement,
)
from oilmill.services import pdf, spreading, vegetation_water
from oilmill.services.pomace import PomaceError
from oilmill.tests import pomace_helpers as h
from oilmill.tests.bottling_helpers import mill_data
from oilmill.tests.factories import (
    CustomerFactory,
    ProcessingLineFactory,
    ProtectedFileFactory,
    SpreadingEventFactory,
    SpreadingNoticeFactory,
    SpreadingNoticePlotFactory,
    SpreadingParcelFactory,
    VegetationWaterContainerFactory,
)
from oilmill.tests.lock_helpers import interleave

pytestmark = pytest.mark.django_db
D = Decimal
R = UserProfile
VWM = VegetationWaterMovement
EVENTS = "/api/v1/spreading/events/"
NOTICES = "/api/v1/spreading/notices/"
PARCELS = "/api/v1/spreading/parcels/"
STAFF = {R.ROLE_SUPERUSER, R.ROLE_ADMIN, R.ROLE_OFFICE}
WATER = "vegetation_water"
POMACE = "wet_pomace"


@pytest.fixture(autouse=True)
def timeline(monkeypatch):
    h.setup(monkeypatch)
    h.three_phase_line()  # a continuous plant: 80 m³/ha of water


@pytest.fixture
def office(client):
    return h.login(client, R.ROLE_OFFICE)


@pytest.fixture
def admin():
    return h.login(Client(), R.ROLE_ADMIN)


def region(name="national"):
    AdminPolicy.objects.filter(pk=1).update(spreading_region=name)


def report():
    return ProtectedFileFactory(kind=ProtectedFile.KIND_TECHNICAL_REPORT, filename="relazione.pdf")


def sent_notice(parcel, *, sent_on=date(2026, 9, 1), material=WATER, planned="500.000", rule_set=None, **fields):
    """A sent notice of ``parcel`` with its technical report (``report_file=None``: without), its
    spreading year from the rule set (as services.spreading computes it)."""
    rule_set = rule_set or SpreadingRuleSet.objects.get(region=AdminPolicy.get_current().spreading_region)
    fields.setdefault("form", SpreadingNotice.FORM_AVS)
    if "report_file" not in fields:
        fields["report_file"] = report()
    period_from = fields.pop("period_from", date(2026, 7, 1))
    notice = SpreadingNoticeFactory(comune_code=parcel.comune_code, rule_set=rule_set, status=SpreadingNotice.STATUS_SENT,
                                    sent_on=sent_on, period_from=period_from, period_to=fields.pop("period_to", date(2027, 6, 30)),
                                    year_start=spreading.year_start(rule_set, period_from), **fields)
    SpreadingNoticePlotFactory(notice=notice, parcel=parcel, material=material, planned_m3=D(planned))
    return notice


DECLARED = {"declared_no_vegetable_crops": True, "declared_soil_suitable": True}


def event(client, parcel, m3, *, day=None, material=WATER, **fields):
    body = {"parcel_id": parcel.id, "material": material, "m3": m3, **DECLARED, **fields}
    if day is not None:
        body["spread_on"] = day
    return h.post(client, EVENTS, body)


def test_without_a_region_the_spreading_is_off(office):
    status = office.get("/api/v1/spreading/status/").json()
    assert (status["enabled"], status["region"], status["rule_set"], status["storage_max_days"]) == (False, None, None, 30)
    parcel = SpreadingParcelFactory()
    response = event(office, parcel, "1.000")
    assert (response.status_code, response.json()["code"]) == (409, "region_not_configured")
    response = h.post(office, NOTICES, {"comune_code": parcel.comune_code, "recipient": "Sindaco", "period_from": "2026-12-01",
                                        "period_to": "2027-03-31", "plots": [{"parcel_id": parcel.id, "material": WATER,
                                                                              "planned_m3": "10"}]})
    assert response.json()["code"] == "region_not_configured"


def test_the_status_with_the_national_rules(office):
    region()
    status = office.get("/api/v1/spreading/status/").json()
    assert (status["enabled"], status["plant_cycle"], status["notice_lead_days"]) == (True, "continuous", 30)
    assert status["limits"] == {WATER: "80.000", POMACE: None}
    assert status["rule_set"]["year_mode"] == "rolling_365" and status["rule_set"]["verified"] is False
    assert {row["region"] for row in office.get("/api/v1/spreading/rule-sets/").json()} >= {"national", "campania"}


RULE_SETS = "/api/v1/spreading/rule-sets/"
CAMPANIA_2027 = {
    "region": "campania", "name": "Campania, delibera 2027", "valid_from": "2027-01-01",
    "av_traditional_m3_ha": "40.000", "av_continuous_m3_ha": "70.000", "av_mixed_m3_ha": "40.000",
    "wet_pomace_traditional_m3_ha": "10.000", "wet_pomace_continuous_m3_ha": "15.000", "notice_lead_days": 30,
    "storage_max_days": 30, "year_mode": "fixed", "year_start_month": 9, "year_start_day": 1,
    "source_title": "Regione Campania, DGR 2027", "source_url": "https://www.regione.campania.it/dgr-2027.pdf",
}


def test_an_administrator_adds_a_dated_version_of_the_regional_rules(admin):
    previous = SpreadingRuleSet.objects.get(region="campania")
    response = h.post(admin, RULE_SETS, CAMPANIA_2027)
    assert response.status_code == 201, response.json()
    created = response.json()
    assert (created["region"], created["valid_from"], created["valid_to"], created["av_continuous_m3_ha"],
            created["verified"]) == ("campania", "2027-01-01", None, "70.000", False)
    previous.refresh_from_db()
    assert previous.valid_to == date(2026, 12, 31)
    assert spreading.rule_set_in_force("campania", on=date(2026, 12, 31)).pk == previous.pk
    assert spreading.rule_set_in_force("campania", on=date(2027, 1, 1)).pk == created["id"]
    event = AuditEvent.objects.get(event_type="spreading.rule_set_created")
    assert (event.payload["rule_set_id"], event.payload["region"], event.payload["previous_id"]) == (
        created["id"], "campania", previous.pk)


@pytest.mark.parametrize(("change", "status", "code"), [
    ({"valid_from": "2006-01-01", "reason": "Versione della guida tecnica corretta"}, 409, "rule_set_not_after_previous"),
    ({"valid_from": "2026-11-01"}, 400, "reason_required"),
    ({"source_url": ""}, 400, "source_required"),
    ({"source_url": "ftp://regione"}, 400, "invalid_url"),
    ({"year_mode": "fixed", "year_start_month": None}, 400, "invalid_year_start"),
    ({"notice_lead_days": -1}, 400, "invalid_days"),
    ({"av_continuous_m3_ha": "1.0001"}, 400, "invalid_decimal"),
    ({"region": ""}, 400, "invalid_text"),
])
def test_the_refused_versions_of_the_rules(admin, change, status, code):
    response = h.post(admin, RULE_SETS, {**CAMPANIA_2027, **change})
    assert (response.status_code, response.json()["code"]) == (status, code), response.json()
    assert SpreadingRuleSet.objects.filter(region="campania").count() == 1


def test_only_the_administrators_add_a_version_of_the_rules(office):
    assert h.post(office, RULE_SETS, CAMPANIA_2027).status_code == 403
    assert office.get(RULE_SETS).status_code == 200
    assert SpreadingRuleSet.objects.filter(region="campania").count() == 1


@pytest.mark.django_db(transaction=True)
def test_two_new_versions_of_the_rules_at_once_close_each_other_in_order(monkeypatch):
    h.setup(monkeypatch)
    january = ("january", lambda: spreading.create_rule_set(CAMPANIA_2027, actor=None), [(spreading, "lock_rule_sets")])
    february = ("february", lambda: spreading.create_rule_set({**CAMPANIA_2027, "valid_from": "2027-02-01"}, actor=None),
                [(spreading, "lock_rule_sets")])
    result = interleave(monkeypatch, january, february, refusals=(PomaceError,))
    assert result["errors"] == []
    assert (result["outcomes"], result["overlap"]) == ({"january": "ok", "february": "ok"}, "follower_waiting")
    chain = list(SpreadingRuleSet.objects.filter(region="campania").order_by("valid_from")
                 .values_list("valid_from", "valid_to"))
    assert chain == [(date(2006, 1, 1), date(2026, 12, 31)), (date(2027, 1, 1), date(2027, 1, 31)), (date(2027, 2, 1), None)]


def test_s08_the_notice_is_sent_at_least_30_days_before(monkeypatch, office):
    region()
    monkeypatch.setattr(timezone, "now", lambda: h.at(2026, 12, 2))
    parcel = SpreadingParcelFactory(exclusions_checked_on=date(2026, 10, 1))
    notice = sent_notice(parcel, sent_on=date(2026, 11, 1))
    response = event(office, parcel, "10.000", day="2026-11-30")
    assert (response.status_code, response.json()["code"], response.json()["earliest_on"]) == (409, "notice_too_recent",
                                                                                               "2026-12-01")
    response = event(office, parcel, "10.000", day="2026-12-01")
    assert response.status_code == 201, response.content
    assert response.json()["notice"]["id"] == notice.id and response.json()["warnings"] == []


def test_s09_the_limit_of_a_continuous_plant_on_two_hectares(office):
    region()
    parcel = SpreadingParcelFactory(exclusions_checked_on=date(2026, 10, 1))
    sent_notice(parcel)
    assert event(office, parcel, "100.000", day="2026-11-20").status_code == 201
    response = event(office, parcel, "60.000", day="2026-11-21")
    assert response.status_code == 201
    assert response.json()["warnings"][0] == {"code": "spreading_limit_near", "severity": "warning", "used_m3": "160.000",
                                              "allowed_m3": "160.000"}
    response = event(office, parcel, "0.001")
    assert (response.status_code, response.json()["code"]) == (409, "spreading_limit_exceeded")
    assert (response.json()["allowed_m3"], response.json()["used_m3"], response.json()["limit_m3_ha"]) == (
        "160.000", "160.000", "80.000")
    usage = office.get(f"{PARCELS}{parcel.id}/").json()["usage"][WATER]
    assert (usage["used_m3"], usage["remaining_m3"]) == ("160.000", "0.000")


def test_the_utilized_area_counts_and_a_backdated_event_respects_the_later_windows(office):
    region()
    parcel = SpreadingParcelFactory(area_ha=D("2.0000"), utilized_area_ha=D("1.5000"), exclusions_checked_on=date(2026, 10, 1))
    sent_notice(parcel, sent_on=date(2025, 6, 1), period_from=date(2025, 7, 1))
    assert event(office, parcel, "120.000", day="2026-11-20").status_code == 201  # 80 × 1.5
    # a year before: alone it is within its window, but the window of 20/11/2026 holds it too
    response = event(office, parcel, "1.000", day="2025-12-01")
    assert (response.status_code, response.json()["code"], response.json()["window_to"]) == (409, "spreading_limit_exceeded",
                                                                                             "2026-11-20")
    assert event(office, parcel, "1.000", day="2025-11-20").status_code == 201  # 365 days before: another window


@pytest.mark.parametrize(("name", "outcome"), [("campania", 201), ("national", 409)])
def test_s10_the_year_of_the_rule_set(office, name, outcome):
    region(name)
    parcel = SpreadingParcelFactory(exclusions_checked_on=date(2026, 6, 1))
    sent_notice(parcel, sent_on=date(2026, 6, 1))
    assert event(office, parcel, "160.000", day="2026-08-20").status_code == 201
    response = event(office, parcel, "80.000", day="2026-09-05")
    assert response.status_code == outcome, response.content


def test_s12_the_wet_pomace_under_the_national_rules_has_no_limit(office):
    region()
    parcel = SpreadingParcelFactory()
    sent_notice(parcel, material=POMACE)
    response = event(office, parcel, "5.000", material=POMACE)
    assert (response.status_code, response.json()["code"], response.json()["plant_cycle"]) == (409, "limit_missing", "continuous")
    region("campania")
    sent_notice(parcel, material=POMACE, rule_set=SpreadingRuleSet.objects.get(region="campania"))
    assert event(office, parcel, "5.000", material=POMACE).status_code == 201
    assert event(office, parcel, "25.001", material=POMACE).json()["code"] == "spreading_limit_exceeded"  # 15 × 2 ha


def test_s13_an_excluded_plot_takes_nothing(office):
    region()
    parcel = SpreadingParcelFactory(excluded_vegetable_crops=True)
    response = event(office, parcel, "1.000")
    assert (response.status_code, response.json()["code"], response.json()["exclusions"]) == (409, "parcel_excluded", ["c"])
    response = h.post(office, NOTICES, {"comune_code": parcel.comune_code, "recipient": "Sindaco", "period_from": "2026-12-01",
                                        "period_to": "2027-03-31", "plots": [{"parcel_id": parcel.id, "material": WATER,
                                                                              "planned_m3": "10"}]})
    assert response.json()["code"] == "parcel_excluded"


def test_an_event_needs_a_sent_notice_of_the_plot_and_the_mill_needs_a_plant_cycle(office):
    region()
    parcel = SpreadingParcelFactory()
    assert event(office, parcel, "1.000").json()["code"] == "notice_missing"
    draft = SpreadingNoticeFactory(comune_code=parcel.comune_code, rule_set=SpreadingRuleSet.objects.get(region="national"))
    SpreadingNoticePlotFactory(notice=draft, parcel=parcel)
    assert event(office, parcel, "1.000", notice_id=draft.id).json()["code"] == "notice_missing"
    sent_notice(parcel)
    ProcessingLineFactory(extraction_system="press")  # a mixed plant: 50
    assert office.get("/api/v1/spreading/status/").json()["limits"][WATER] == "50.000"
    ProcessingLineFactory(extraction_system="percolation")
    assert event(office, parcel, "1.000").json()["code"] == "limit_missing"


def test_the_warnings_of_an_event(office):
    region()
    parcel = SpreadingParcelFactory(exclusions_checked_on=date(2025, 1, 1))
    # its period is over, its year (365 days from 1/7) is not: a warning
    sent_notice(parcel, planned="10.000", period_from=date(2026, 7, 1), period_to=date(2026, 10, 31), form=SpreadingNotice.FORM_AV1,
                report_file=None)
    SpreadingEvent.objects.create(spread_on=date(2026, 11, 1), parcel=parcel, material=POMACE, m3=D("1.000"),
                                  notice=sent_notice(parcel, material=POMACE))
    codes = [item["code"] for item in event(office, parcel, "12.000").json()["warnings"]]
    assert codes == ["event_outside_notice_period", "notice_quantity_exceeded", "parcel_check_stale", "same_parcel_av_and_pomace",
                     "technical_report_missing"]


def test_the_water_comes_from_a_container_and_comes_back_when_the_event_is_voided(office, admin):
    region()
    container = VegetationWaterContainerFactory()
    VWM.objects.create(container=container, kind=VWM.KIND_OPENING_BALANCE, direction=VWM.DIRECTION_IN, m3=D("20.000"),
                       occurred_at=h.NOW, campaign=Campaign.for_date(h.TODAY), reason="Giacenza")
    parcel = SpreadingParcelFactory(exclusions_checked_on=date(2026, 10, 1))
    sent_notice(parcel)
    assert event(office, parcel, "21.000", container_id=container.id).json()["code"] == "stock_negative"
    response = event(office, parcel, "15.000", container_id=container.id, vehicle_plate="AB123CD", transport_document="DDT 4")
    assert response.status_code == 201, response.content
    assert str(vegetation_water.stock(container.id)) == "5.000"
    event_id = response.json()["id"]
    assert h.post(office, f"{EVENTS}{event_id}/void/", {"reason": h.REASON}).status_code == 403
    assert h.post(admin, f"{EVENTS}{event_id}/void/", {"reason": h.REASON}).status_code == 200
    assert str(vegetation_water.stock(container.id)) == "20.000"
    assert h.post(admin, f"{EVENTS}{event_id}/void/", {"reason": h.REASON}).json()["code"] == "already_voided"
    assert event(office, parcel, "1.000", material=POMACE, container_id=container.id).json()["code"] == "container_not_for_pomace"


def test_the_notice_lifecycle_with_its_report_and_pdf(office, monkeypatch):
    region("campania")
    mill_data()
    holder = CustomerFactory(full_name="Gaetana Lorusso")
    first = SpreadingParcelFactory(holder=holder, tenure="rented")
    second = SpreadingParcelFactory(comune_code=first.comune_code)
    other = SpreadingParcelFactory(comune_code="072011")
    body = {"comune_code": first.comune_code, "recipient": "Sindaco del Comune di Bari", "period_from": "2026-12-01",
            "period_to": "2027-03-31", "plots": [{"parcel_id": first.id, "material": WATER, "planned_m3": "100.000"}]}
    response = h.post(office, NOTICES, body)
    assert response.status_code == 201, response.content
    notice = response.json()
    assert (notice["form"], notice["status"], notice["year_start"], notice["rule_set"]["region"]) == ("AV1", "draft", "2026-09-01",
                                                                                                      "campania")
    assert notice["warnings"] == [{"code": "technical_report_missing", "severity": "warning", "notice_id": notice["id"]}]
    url = f"{NOTICES}{notice['id']}/"
    assert h.patch(office, url, {"plots": [{"parcel_id": other.id, "material": WATER, "planned_m3": "1"}]}).json()["code"] == (
        "parcel_other_comune")
    response = h.patch(office, url, {"plots": [{"parcel_id": first.id, "material": WATER, "planned_m3": "100.000"},
                                               {"parcel_id": second.id, "material": POMACE, "planned_m3": "20.000"}]})
    assert response.status_code == 200 and response.json()["planned_m3"] == {WATER: "100.000", POMACE: "20.000"}
    upload = SimpleUploadedFile("relazione-agronomo.pdf", b"%PDF-1.4 relazione", content_type="application/pdf")
    response = office.post(f"{url}report/", {"report_file": upload, "professional_kind": "agronomist",
                                             "professional_registration": "Albo BA 123", "report_date": "2026-11-20"})
    assert response.status_code == 200, response.content
    assert (response.json()["has_report"], response.json()["warnings"]) == (True, [])
    assert office.get(f"{url}report/").content == b"%PDF-1.4 relazione"
    monkeypatch.setattr(pdf, "PAGE_COMPRESSION", 0)
    printed = office.post(f"{url}pdf/")
    assert (printed.status_code, printed["Content-Type"], printed["Cache-Control"]) == (200, "application/pdf", "no-store")
    assert b"Gaetana Lorusso" in printed.content and b"Sindaco del Comune di Bari" in printed.content
    response = h.post(office, f"{url}send/", {"sent_on": "2026-11-24", "protocol_number": "PG 4567"})
    assert response.status_code == 200, response.content
    assert (response.json()["status"], response.json()["sent_on"]) == ("sent", "2026-11-24")
    assert h.patch(office, url, {"recipient": "Altro"}).json()["code"] == "notice_not_draft"
    second_notice = h.post(office, NOTICES, {**body, "plots": [{"parcel_id": second.id, "material": WATER, "planned_m3": "5"}]})
    assert second_notice.json()["form"] == "AVS"  # the comune already has a notice sent
    SpreadingEvent.objects.create(spread_on=date(2026, 12, 30), parcel=first, material=WATER, m3=D("1.000"),
                                  notice_id=notice["id"])
    assert h.post(office, f"{url}withdraw/", {"reason": h.REASON}).json()["code"] == "notice_has_events"
    withdrawn = h.post(office, f"{NOTICES}{second_notice.json()['id']}/withdraw/", {"reason": h.REASON})
    assert withdrawn.json()["status"] == "withdrawn"
    for audited in AuditEvent.objects.filter(event_type__startswith="spreading."):
        assert h.no_names([audited.payload, audited.before, audited.after], "Gaetana", "Lorusso", "Albo BA", "relazione-agronomo")


def test_parcels_validation_and_privacy(office, monkeypatch, django_capture_on_commit_callbacks):
    events = h.sent_events(monkeypatch)
    holder = CustomerFactory(full_name="Vito Lacatena")
    body = {"comune_code": "072006", "sheet": "7", "parcel": "88", "area_ha": "1.2500", "utilized_area_ha": "1.0000",
            "holder_id": holder.id, "tenure": "owned", "excluded_frozen_or_saturated": False,
            "exclusions_checked_on": "2026-11-01"}
    with django_capture_on_commit_callbacks(execute=True):
        response = h.post(office, PARCELS, body)
    assert response.status_code == 201, response.content
    assert (response.json()["holder"]["full_name"], response.json()["check_stale"]) == ("Vito Lacatena", False)
    assert office.get(PARCELS)["Cache-Control"] == "no-store"  # the holders: never cached
    taken = h.post(office, PARCELS, body)
    assert (taken.status_code, taken.json()["code"], taken.json()["field"]) == (409, "duplicate_parcel", "parcel")
    assert h.post(office, PARCELS, {**body, "parcel": "89", "area_ha": "1.00001"}).json()["code"] == "invalid_decimal"
    assert h.post(office, PARCELS, {**body, "parcel": "89", "utilized_area_ha": "2"}).json()["code"] == "invalid_area"
    assert h.post(office, PARCELS, {**body, "parcel": "89", "comune_code": "BARI"}).json()["code"] == "invalid_comune_code"
    assert h.post(office, PARCELS, {**body, "parcel": "89", "tenure": "stolen"}).json()["code"] == "invalid_tenure"
    response = h.patch(office, f"{PARCELS}{response.json()['id']}/", {"excluded_near_inhabited_area": True})
    assert response.json()["exclusions"] == ["b"] and response.json()["is_excluded"] is True
    audits = AuditEvent.objects.filter(event_type__in=["spreading.parcel_created", "spreading.parcel_updated"])
    assert audits.count() == 2
    assert h.no_names([[event.payload, event.before, event.after] for event in audits], "Lacatena", "\"88\"")
    assert h.no_names(events, "Lacatena") and any(payload.get("event") == "spreading.updated" for _group, payload in events)


def test_the_register_export(office):
    region()
    parcel = SpreadingParcelFactory(sheet="12", parcel="345")
    notice = sent_notice(parcel)
    event(office, parcel, "3.000", performed_by_text="Azienda Agricola Rossi")
    response = office.get(f"{EVENTS}export/?notice_id={notice.id}")
    assert (response.status_code, response["Cache-Control"]) == (200, "no-store")
    text = response.content.decode("utf-8-sig")
    assert text.splitlines()[0] == ";".join(spreading.EXPORT_COLUMNS)
    assert "072006;;12;345;2.0000;vegetation_water;3.000" in text
    assert AuditEvent.objects.get(event_type="spreading.exported").payload == {"rows": 1}


def test_permissions_by_role():
    region()
    for role in h.ROLES:
        client = Client()
        h.login(client, role)
        allowed = role in STAFF
        assert client.get("/api/v1/spreading/status/").status_code == (200 if allowed else 403)
        assert client.get(PARCELS).status_code == (200 if allowed else 403)
        response = h.post(client, PARCELS, {"comune_code": "072006", "sheet": "1", "parcel": f"p{role}", "area_ha": "1"})
        assert response.status_code == (201 if allowed else 403), role
        patched = h.patch(client, "/api/v1/admin-policy/spreading/", {"av_storage_warning_days": 20})
        assert patched.status_code == (200 if role in (R.ROLE_SUPERUSER, R.ROLE_ADMIN) else 403)
    assert Client().get(PARCELS).status_code in (401, 403)


@pytest.mark.django_db(transaction=True)
def test_two_events_at_once_never_exceed_the_limit(monkeypatch):
    h.setup(monkeypatch)
    h.three_phase_line()
    region()
    parcel = SpreadingParcelFactory()
    sent_notice(parcel)
    actor = h.user(R.ROLE_OFFICE)
    barrier = threading.Barrier(2)
    outcomes = []

    def run():
        close_old_connections()
        try:
            barrier.wait()
            spreading.record_event({"parcel_id": parcel.id, "material": WATER, "m3": "100.000", **DECLARED}, actor=actor)
            outcomes.append("ok")
        except spreading.PomaceError as exc:
            outcomes.append(exc.code)
        finally:
            connection.close()

    threads = [threading.Thread(target=run) for _ in range(2)]
    for thread in threads:
        thread.start()
    for thread in threads:
        thread.join()
    assert sorted(outcomes) == ["ok", "spreading_limit_exceeded"]
    assert SpreadingEvent.objects.filter(parcel=parcel).count() == 1


# the first lock of an ordinance: the plots of its comune (the publication comes after it); of a
# spreading: its plot (the ordinances are read after it)
ORDINANCE_LOCKS = ((spreading, "publish"),)
SPREADING_LOCKS = ((spreading, "suspension_of"),)


@pytest.mark.django_db(transaction=True)
@pytest.mark.parametrize("first", ["ordinance", "spreading"])
def test_a_suspension_recorded_while_a_spreading_is_recorded_on_its_comune(monkeypatch, first):
    """The ordinance locks the comune's plots before it is written, the spreading its plot before it
    reads the ordinances: the second waits for the first. A spreading after the ordinance is
    refused; one before it stays, done before the suspension."""
    h.setup(monkeypatch)
    h.three_phase_line()
    region()
    parcel = SpreadingParcelFactory()
    sent_notice(parcel)
    actor = h.user(R.ROLE_OFFICE)
    body = {"comune_code": parcel.comune_code, "reference": "Ord. 14/2026", "issued_on": "2026-11-24",
            "valid_from": h.TODAY.isoformat(), "suspended": True}
    ordinance = ("ordinance", lambda: spreading.create_ordinance(body, actor=actor), ORDINANCE_LOCKS)
    spread = ("spreading", lambda: spreading.record_event({"parcel_id": parcel.id, "material": WATER, "m3": "10.000",
                                                           **DECLARED}, actor=actor), SPREADING_LOCKS)
    leader, follower = (ordinance, spread) if first == "ordinance" else (spread, ordinance)
    result = interleave(monkeypatch, leader, follower, refusals=(PomaceError,))
    assert result["errors"] == [], result
    assert result["overlap"] == "follower_waiting", result  # the same first lock: the plot
    suspension = SpreadingOrdinance.objects.get(reference="Ord. 14/2026")
    events = list(SpreadingEvent.objects.filter(parcel=parcel).values_list("spread_on", "m3"))
    if first == "ordinance":
        assert result["outcomes"] == {"ordinance": "ok", "spreading": "spreading_suspended"}
        assert events == []
    else:
        assert result["outcomes"] == {"spreading": "ok", "ordinance": "ok"}
        assert events == [(h.TODAY, D("10.000"))]
    assert (suspension.comune_code, suspension.suspended, suspension.revoked_at) == (parcel.comune_code, True, None)


# --- the fix round of wave G (domain review S-1...S-8, backend review #5, #12) -----------------

ORDINANCES = "/api/v1/spreading/ordinances/"


def test_s1_an_event_outside_the_spreading_year_of_the_notice_is_refused(office):
    region()  # any 365 days: the year of a notice runs 365 days from the start of its period
    parcel = SpreadingParcelFactory(exclusions_checked_on=date(2026, 10, 1))
    old = sent_notice(parcel, sent_on=date(2024, 12, 1), period_from=date(2025, 1, 10), period_to=date(2025, 3, 31))
    response = event(office, parcel, "1.000")
    body = response.json()
    assert (response.status_code, body["code"], body["reason"], body["notice_id"], body["year_from"], body["year_to"]) == (
        409, "notice_missing", "outside_notice_year", old.id, "2025-01-10", "2026-01-09")
    assert event(office, parcel, "1.000", notice_id=old.id).json()["reason"] == "outside_notice_year"
    assert not SpreadingEvent.objects.exists()
    # within its year but outside its period: recorded with a warning
    response = event(office, parcel, "1.000", day="2025-11-20")
    assert response.status_code == 201, response.content
    assert [item["code"] for item in response.json()["warnings"]] == ["event_outside_notice_period"]


def test_s1_the_fixed_year_of_the_region_bounds_the_notice(office):
    region("campania")  # the year from 1 September
    parcel = SpreadingParcelFactory(exclusions_checked_on=date(2026, 6, 1))
    notice = sent_notice(parcel, sent_on=date(2025, 10, 1), period_from=date(2025, 12, 1), period_to=date(2026, 3, 31))
    payload = office.get(f"{NOTICES}{notice.id}/").json()
    assert (payload["year_start"], payload["year_from"], payload["year_to"]) == ("2025-09-01", "2025-09-01", "2026-08-31")
    response = event(office, parcel, "1.000", day="2026-08-20")
    assert response.status_code == 201 and "event_outside_notice_period" in [item["code"] for item in response.json()["warnings"]]
    response = event(office, parcel, "1.000", day="2026-09-05")
    assert (response.status_code, response.json()["code"], response.json()["year_to"]) == (409, "notice_missing", "2026-08-31")


def test_s3_every_notice_needs_its_technical_report_or_a_confirmation_to_be_sent(office):
    region()
    parcel = SpreadingParcelFactory(exclusions_checked_on=date(2026, 10, 1))
    created = h.post(office, NOTICES, {"comune_code": parcel.comune_code, "recipient": "Sindaco", "form": "AVS",
                                       "period_from": "2026-11-01", "period_to": "2027-03-31",
                                       "plots": [{"parcel_id": parcel.id, "material": WATER, "planned_m3": "50"}]}).json()
    assert created["form"] == "AVS" and [item["code"] for item in created["warnings"]] == ["technical_report_missing"]
    url = f"{NOTICES}{created['id']}/send/"
    refused = h.post(office, url, {"sent_on": "2026-10-01"})
    assert (refused.status_code, refused.json()["code"], refused.json()["warnings"][0]["code"]) == (
        409, "confirmation_required", "technical_report_missing")
    assert h.post(office, url, {"acknowledge": {"code": "technical_report_missing"}}).json()["code"] == "invalid_value"
    assert SpreadingNotice.objects.get(pk=created["id"]).status == SpreadingNotice.STATUS_DRAFT
    sent = h.post(office, url, {"sent_on": "2026-10-01", "acknowledge": ["technical_report_missing"]})
    assert sent.status_code == 200, sent.content
    assert AuditEvent.objects.get(event_type="spreading.notice_sent").payload["acknowledged"] == ["technical_report_missing"]
    response = event(office, parcel, "1.000")
    assert response.status_code == 201 and "technical_report_missing" in [item["code"] for item in response.json()["warnings"]]


def test_s4_the_conditions_of_the_day_are_declared_at_every_spreading(office):
    region()
    parcel = SpreadingParcelFactory(sheet="12", parcel="777", exclusions_checked_on=date(2026, 10, 1))
    notice = sent_notice(parcel)
    response = h.post(office, EVENTS, {"parcel_id": parcel.id, "material": WATER, "m3": "1.000"})
    assert (response.status_code, response.json()["code"], response.json()["missing"]) == (
        400, "declaration_required", ["declared_no_vegetable_crops", "declared_soil_suitable"])
    assert event(office, parcel, "1.000", declared_soil_suitable=False).json()["missing"] == ["declared_soil_suitable"]
    assert event(office, parcel, "1.000", declared_no_vegetable_crops="true").json()["missing"] == ["declared_no_vegetable_crops"]
    assert not SpreadingEvent.objects.exists()
    response = event(office, parcel, "1.000")
    assert response.status_code == 201, response.content
    assert (response.json()["declared_no_vegetable_crops"], response.json()["declared_soil_suitable"]) == (True, True)
    stored = SpreadingEvent.objects.get()
    assert (stored.declared_no_vegetable_crops, stored.declared_soil_suitable) == (True, True)
    assert AuditEvent.objects.get(event_type="spreading.event_recorded").payload["declarations"] == list(spreading.DECLARATIONS)
    lines = office.get(f"{EVENTS}export/?notice_id={notice.id}").content.decode("utf-8-sig").splitlines()
    assert lines[0].endswith("annullato;dichiarato_senza_colture_orticole;dichiarato_terreno_idoneo")
    assert lines[1].endswith(";N;S;S")


def test_s5_the_mayors_ordinance_suspends_the_spreading_of_its_comune(office, admin):
    region()
    parcel = SpreadingParcelFactory(exclusions_checked_on=date(2026, 10, 1))
    elsewhere = SpreadingParcelFactory(comune_code="072011", exclusions_checked_on=date(2026, 10, 1))
    sent_notice(parcel)
    sent_notice(elsewhere)
    response = h.post(office, ORDINANCES, {"comune_code": parcel.comune_code, "reference": "Ord. 12/2026", "issued_on": "2026-11-20",
                                           "valid_from": "2026-11-21", "suspended": True})
    assert response.status_code == 201, response.content
    ordinance = response.json()
    assert [row["id"] for row in office.get("/api/v1/spreading/status/").json()["ordinances"]] == [ordinance["id"]]
    refused = event(office, parcel, "1.000")
    assert (refused.status_code, refused.json()["code"], refused.json()["ordinance_id"]) == (409, "spreading_suspended", ordinance["id"])
    assert office.get(f"{PARCELS}{parcel.id}/").json()["usage"][WATER]["suspended_by"] == ordinance["id"]
    assert event(office, parcel, "1.000", day="2026-11-20").status_code == 201  # the day before
    assert event(office, elsewhere, "1.000").status_code == 201  # another comune
    revoke = f"{ORDINANCES}{ordinance['id']}/revoke/"
    assert h.post(office, revoke, {"reason": h.REASON}).status_code == 403
    revoked = h.post(admin, revoke, {"reason": h.REASON})
    assert revoked.status_code == 200 and revoked.json()["revoked_at"]
    assert h.post(admin, revoke, {"reason": h.REASON}).json()["code"] == "already_revoked"
    assert event(office, parcel, "1.000").status_code == 201
    assert office.get(f"{ORDINANCES}?include_revoked=false").json() == []
    assert [audit.event_type for audit in AuditEvent.objects.filter(event_type__startswith="spreading.ordinance").order_by("id")] == [
        "spreading.ordinance_recorded", "spreading.ordinance_revoked"]


def test_s5_a_reduced_limit_lowers_the_rule_set_and_holds_the_later_windows(office):
    region()
    parcel = SpreadingParcelFactory(exclusions_checked_on=date(2026, 10, 1))  # 2 ha at 80 m³/ha: 160
    sent_notice(parcel)
    response = h.post(office, ORDINANCES, {"comune_code": parcel.comune_code, "reference": "Ord. 13/2026", "issued_on": "2026-11-01",
                                           "valid_from": "2026-11-01", "av_limit_m3_ha": "20.000"})
    ordinance = response.json()
    assert (ordinance["limits"], ordinance["suspended"]) == ({WATER: "20.000", POMACE: None}, False)
    usage = office.get(f"{PARCELS}{parcel.id}/").json()["usage"][WATER]
    assert (usage["limit_m3_ha"], usage["allowed_m3"], usage["ordinance_id"]) == ("20.000", "40.000", ordinance["id"])
    assert event(office, parcel, "30.000", day="2026-11-20").status_code == 201
    refused = event(office, parcel, "10.001").json()
    assert (refused["code"], refused["limit_m3_ha"], refused["allowed_m3"], refused["ordinance_id"]) == (
        "spreading_limit_exceeded", "20.000", "40.000", ordinance["id"])
    # on 15/10 the rule set's 80 m³/ha holds, but the year ending on 20/11 is under the ordinance
    refused = event(office, parcel, "20.000", day="2026-10-15").json()
    assert (refused["code"], refused["window_to"], refused["limit_m3_ha"]) == ("spreading_limit_exceeded", "2026-11-20", "20.000")
    assert event(office, parcel, "10.000", day="2026-10-15").status_code == 201  # 30 + 10 = 40


def test_ordinances_validation_and_permissions(office):
    region()
    base = {"comune_code": "072006", "reference": "Ord. 1/2026", "issued_on": "2026-11-01", "valid_from": "2026-11-01"}
    assert h.post(office, ORDINANCES, base).json()["code"] == "ordinance_empty"
    for extra, code in (({"comune_code": "BARI"}, "invalid_comune_code"), ({"reference": ""}, "invalid_reference"),
                        ({"valid_to": "2026-10-01"}, "invalid_period"), ({"issued_on": "2026-12-01"}, "date_in_future"),
                        ({"suspended": "yes"}, "invalid_value")):
        assert h.post(office, ORDINANCES, {**base, "suspended": True, **extra}).json()["code"] == code, extra
    assert h.post(office, ORDINANCES, {**base, "av_limit_m3_ha": "0"}).json()["code"] == "invalid_quantity"
    assert h.post(office, ORDINANCES, {**base, "wet_pomace_limit_m3_ha": "1.0001"}).json()["code"] == "invalid_decimal"
    for role in h.ROLES:
        client = Client()
        h.login(client, role)
        allowed = role in STAFF
        assert client.get(ORDINANCES).status_code == (200 if allowed else 403)
        assert h.post(client, ORDINANCES, {**base, "suspended": True}).status_code == (201 if allowed else 403), role
    assert Client().get(ORDINANCES).status_code in (401, 403)


def test_s7_the_note_of_the_national_wet_pomace_limit():
    import importlib

    from django.apps import apps as django_apps

    migration = importlib.import_module("oilmill.migrations.0107_wgs_fix_national_wet_pomace_note")
    user_language = importlib.import_module("oilmill.migrations.0151_seeded_notes_user_language")
    assert migration.SEEDED == h.SEED_0091.RULE_SETS[0]["notes"]
    national = SpreadingRuleSet.objects.get(region="national")
    # 0151 took the internal reference out of the note 0107 wrote
    assert national.notes == migration.REWRITTEN.replace("scelte prudenti del parere,", "scelte prudenti,")
    user_language.backwards(django_apps, None)
    national.refresh_from_db()
    assert national.notes == migration.REWRITTEN and "art. 1 c. 2" in national.notes
    assert (national.wet_pomace_traditional_m3_ha, national.wet_pomace_continuous_m3_ha) == (None, None)  # the default stays
    migration.backward(django_apps, None)
    national.refresh_from_db()
    assert national.notes == migration.SEEDED
    SpreadingRuleSet.objects.filter(pk=national.pk).update(notes="Nota del consulente ambientale")
    migration.forward(django_apps, None)  # an edited note is left alone
    national.refresh_from_db()
    assert national.notes == "Nota del consulente ambientale"


def test_5_a_backdated_spreading_cannot_take_the_water_that_arrived_later(office):
    region()
    container = VegetationWaterContainerFactory(storage_notice_ref="Prot. 1")
    VWM.objects.create(container=container, kind=VWM.KIND_OPENING_BALANCE, direction=VWM.DIRECTION_IN, m3=D("20.000"),
                       occurred_at=h.NOW, campaign=Campaign.for_date(h.TODAY), reason="Giacenza")
    parcel = SpreadingParcelFactory(exclusions_checked_on=date(2026, 10, 1))
    sent_notice(parcel)
    response = event(office, parcel, "5.000", day="2026-11-20", container_id=container.id)
    assert (response.status_code, response.json()["code"], response.json()["available_m3"], response.json()["day"]) == (
        409, "stock_negative", "0.000", "2026-11-20")
    assert not SpreadingEvent.objects.exists()
    assert vegetation_water.ages()[container.id]["stock_m3"] == "20.000"
    assert event(office, parcel, "5.000", container_id=container.id).status_code == 201  # today, after it arrived


def test_12_a_wet_pomace_exit_spread_on_a_plot_is_reversed_only_after_voiding_its_event(office, admin):
    from oilmill.models import PomaceMovement

    region("campania")
    parcel = SpreadingParcelFactory(exclusions_checked_on=date(2026, 10, 1))
    sent_notice(parcel, material=POMACE)
    PomaceMovement.objects.create(kind=PomaceMovement.KIND_OPENING_BALANCE, direction=PomaceMovement.DIRECTION_IN,
                                  kg=D("5000.00"), occurred_at=h.at(2026, 11, 1), campaign=Campaign.for_date(h.TODAY),
                                  reason="Giacenza iniziale verificata")
    exit_ = h.post(office, "/api/v1/pomace/exits/", {"destination": "own_reuse", "kg": "1000.00"}).json()
    recorded = event(office, parcel, "5.000", material=POMACE, pomace_movement_id=exit_["id"])
    assert recorded.status_code == 201, recorded.content
    movement = f"/api/v1/pomace/movements/{exit_['id']}/"
    assert (office.get(movement).json()["reversible"], office.get(movement).json()["spreading_event_id"]) == (False, recorded.json()["id"])
    refused = h.post(admin, f"{movement}reverse/", {"reason": h.REASON})
    assert (refused.status_code, refused.json()["code"], refused.json()["event_id"]) == (409, "movement_in_event", recorded.json()["id"])
    assert not PomaceMovement.objects.filter(reverses_id=exit_["id"]).exists()
    assert h.post(admin, f"{EVENTS}{recorded.json()['id']}/void/", {"reason": h.REASON}).status_code == 200
    assert (office.get(movement).json()["reversible"], office.get(movement).json()["spreading_event_id"]) == (True, None)
    assert h.post(admin, f"{movement}reverse/", {"reason": h.REASON}).status_code == 201


def test_the_void_of_a_spreading_frees_its_wet_pomace_exit_for_a_new_one(office, admin):
    from oilmill.models import PomaceMovement

    region("campania")
    parcel = SpreadingParcelFactory(exclusions_checked_on=date(2026, 10, 1))
    sent_notice(parcel, material=POMACE)
    PomaceMovement.objects.create(kind=PomaceMovement.KIND_OPENING_BALANCE, direction=PomaceMovement.DIRECTION_IN,
                                  kg=D("5000.00"), occurred_at=h.at(2026, 11, 1), campaign=Campaign.for_date(h.TODAY),
                                  reason="Giacenza iniziale verificata")
    exit_ = h.post(office, "/api/v1/pomace/exits/", {"destination": "own_reuse", "kg": "1000.00"}).json()
    first = event(office, parcel, "5.000", material=POMACE, pomace_movement_id=exit_["id"]).json()
    assert h.post(admin, f"{EVENTS}{first['id']}/void/", {"reason": h.REASON}).status_code == 200
    again = event(office, parcel, "4.000", material=POMACE, pomace_movement_id=exit_["id"])
    assert again.status_code == 201, again.content
    # the voided event keeps its exit in the register; only one live event holds it
    assert sorted((pk, voided is None) for pk, voided in SpreadingEvent.objects.filter(pomace_movement_id=exit_["id"])
                  .values_list("id", "voided_at")) == [(first["id"], False), (again.json()["id"], True)]
    refused = event(office, parcel, "1.000", material=POMACE, pomace_movement_id=exit_["id"])
    assert (refused.status_code, refused.json()["code"], refused.json()["movement_id"]) == (409, "movement_in_event", exit_["id"])
    assert office.get(f"/api/v1/pomace/movements/{exit_['id']}/").json()["spreading_event_id"] == again.json()["id"]


@pytest.mark.django_db(transaction=True)
def test_the_migration_of_the_live_event_per_exit_goes_back_and_forward():
    from django.db.migrations.executor import MigrationExecutor

    def constraints():
        with connection.cursor() as cursor:
            found = connection.introspection.get_constraints(cursor, SpreadingEvent._meta.db_table)
        unique = {name for name, spec in found.items() if spec["unique"] and spec["columns"] == ["pomace_movement_id"]}
        return "uq_spreading_event_live_pomace_movement" in unique, len(unique)

    leaf = MigrationExecutor(connection).loader.graph.leaf_nodes("oilmill")[0][1]
    assert constraints() == (True, 1)
    try:
        MigrationExecutor(connection).migrate([("oilmill", "0145_app_yield_warning_bounds")])
        assert constraints() == (False, 1)  # the one-to-one's own unique index
    finally:
        MigrationExecutor(connection).migrate([("oilmill", leaf)])
    assert constraints() == (True, 1)


def test_the_wet_pomace_exits_a_spreading_may_take(office, admin, django_assert_max_num_queries):
    from oilmill.models import PomaceMovement

    region("campania")
    parcel = SpreadingParcelFactory(exclusions_checked_on=date(2026, 10, 1))
    sent_notice(parcel, material=POMACE)
    PomaceMovement.objects.create(kind=PomaceMovement.KIND_OPENING_BALANCE, direction=PomaceMovement.DIRECTION_IN,
                                  kg=D("50000.00"), occurred_at=h.at(2026, 11, 1), campaign=Campaign.for_date(h.TODAY),
                                  reason="Giacenza iniziale verificata")

    def exit_(destination="own_reuse", **fields):
        made = h.post(office, "/api/v1/pomace/exits/", {"destination": destination, "kg": "100.00", **fields})
        assert made.status_code == 201, made.content
        return made.json()["id"]

    reuse = exit_()
    third = exit_("spreading_third_party", counterparty_id=h.company().id)
    exit_("pomace_plant", counterparty_id=h.company().id)
    reversed_ = exit_()
    assert h.post(admin, f"/api/v1/pomace/movements/{reversed_}/reverse/", {"reason": h.REASON}).status_code == 201
    spread = exit_()
    assert event(office, parcel, "1.000", material=POMACE, pomace_movement_id=spread).status_code == 201
    freed = exit_()
    voided = event(office, parcel, "1.000", material=POMACE, pomace_movement_id=freed).json()
    assert h.post(admin, f"{EVENTS}{voided['id']}/void/", {"reason": h.REASON}).status_code == 200
    with CaptureQueriesContext(connection) as one:
        listed = office.get("/api/v1/pomace/movements/", {"spreadable": "1"}).json()
    budget = len(one)  # now: the next requests reset the log the context reads
    assert (listed["count"], [row["id"] for row in listed["results"]]) == (3, [freed, third, reuse])
    assert office.get("/api/v1/pomace/movements/", {"spreadable": "0"}).json()["count"] == 8  # with the opening and the reversal
    for _ in range(4):
        exit_()
    with django_assert_max_num_queries(budget):
        page = office.get("/api/v1/pomace/movements/", {"spreadable": "1", "page_size": 5}).json()
    assert (page["count"], len(page["results"]), page["next"] is not None) == (7, 5, True)


@pytest.mark.parametrize(("path", "add"), [
    (NOTICES, lambda: SpreadingNoticeFactory(rule_set=SpreadingRuleSet.objects.get(region="national"))),
    (EVENTS, SpreadingEventFactory),
])
def test_the_lists_are_paged_as_every_list_and_their_queries_never_grow(office, django_assert_max_num_queries, path, add):
    add()
    with CaptureQueriesContext(connection) as one:
        body = office.get(path).json()
    assert (set(body), body["count"], body["next"]) == ({"count", "next", "previous", "results"}, 1, None)
    for _ in range(4):
        add()
    with django_assert_max_num_queries(len(one)):
        body = office.get(path, {"page_size": 2}).json()
    assert (body["count"], len(body["results"]), body["next"] is not None) == (5, 2, True)
