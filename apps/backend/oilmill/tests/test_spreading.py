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
from django.utils import timezone

from oilmill.models import (
    AdminPolicy,
    AuditEvent,
    Campaign,
    SpreadingEvent,
    SpreadingNotice,
    SpreadingRuleSet,
    UserProfile,
    VegetationWaterMovement,
)
from oilmill.services import pdf, spreading, vegetation_water
from oilmill.tests import wgs_helpers as h
from oilmill.tests.adm3_helpers import mill_data
from oilmill.tests.factories import (
    CustomerFactory,
    ProcessingLineFactory,
    SpreadingNoticeFactory,
    SpreadingNoticePlotFactory,
    SpreadingParcelFactory,
    VegetationWaterContainerFactory,
)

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


def sent_notice(parcel, *, sent_on=date(2026, 9, 1), material=WATER, planned="500.000", rule_set=None, **fields):
    rule_set = rule_set or SpreadingRuleSet.objects.get(region=AdminPolicy.get_current().spreading_region)
    fields.setdefault("form", SpreadingNotice.FORM_AVS)  # AVS: no technical report expected
    notice = SpreadingNoticeFactory(comune_code=parcel.comune_code, rule_set=rule_set, status=SpreadingNotice.STATUS_SENT,
                                    sent_on=sent_on, period_from=fields.pop("period_from", date(2026, 7, 1)),
                                    period_to=fields.pop("period_to", date(2027, 6, 30)), year_start=date(2026, 7, 1), **fields)
    SpreadingNoticePlotFactory(notice=notice, parcel=parcel, material=material, planned_m3=D(planned))
    return notice


def event(client, parcel, m3, *, day=None, material=WATER, **fields):
    body = {"parcel_id": parcel.id, "material": material, "m3": m3, **fields}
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
    sent_notice(parcel, planned="10.000", period_from=date(2026, 12, 1), period_to=date(2027, 3, 31), form=SpreadingNotice.FORM_AV1)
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
    assert h.post(office, PARCELS, body).json()["code"] == "duplicate_parcel"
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
            spreading.record_event({"parcel_id": parcel.id, "material": WATER, "m3": "100.000"}, actor=actor)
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
