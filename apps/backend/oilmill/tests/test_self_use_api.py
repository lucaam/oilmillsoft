"""ADM-1 API (docs/specs/amministrazione-sian-pacchetti.md §3.4, ADM1-P04, P17…P19, P21, P22):
the "Autoconsumo" view and its CSV, the customer's profile, the compliance policy, the campaign's
yield and the legal thresholds, with the matrix of the six roles and the anonymous; the badges on
the staff lists and nothing of it on the public endpoints. Time fixed in Europe/Rome."""

import importlib
import json
from datetime import date, datetime
from decimal import Decimal
from zoneinfo import ZoneInfo

import pytest
from django.apps import apps as django_apps
from django.db import connection
from django.test import Client
from django.test.utils import CaptureQueriesContext
from django.utils import timezone

from oilmill.models import (
    AdminPolicy,
    AuditEvent,
    Campaign,
    Customer,
    CustomerCampaignProfile,
    PublicLink,
    QueueTicket,
    RegulatoryThreshold,
    UserProfile,
)
from oilmill.services import compliance, thresholds
from oilmill.tests.factories import (
    AdminPolicyFactory,
    CustomerCampaignProfileFactory,
    CustomerFactory,
    MillingBatchFactory,
    QueueTicketFactory,
    RegulatoryThresholdFactory,
    UserFactory,
    WeighingFactory,
)
from oilmill.tests.lock_helpers import interleave

pytestmark = pytest.mark.django_db
ROME = ZoneInfo("Europe/Rome")
D = Decimal
Q = QueueTicket
R = UserProfile
P = CustomerCampaignProfile
SEED = importlib.import_module("oilmill.migrations.0061_e0_seed_thresholds")
NOW = datetime(2026, 11, 18, 10, 0, tzinfo=ROME)
ROLES = [R.ROLE_SUPERUSER, R.ROLE_ADMIN, R.ROLE_OFFICE, R.ROLE_TABLET, R.ROLE_FORKLIFT, R.ROLE_VIEWER, None]
STAFF = {R.ROLE_SUPERUSER, R.ROLE_ADMIN, R.ROLE_OFFICE}
ADMINS = {R.ROLE_SUPERUSER, R.ROLE_ADMIN}
TAX_CODE = "RSSMRA80A01H501U"
CUAA = "01234567890"


@pytest.fixture(autouse=True)
def fixed_time(monkeypatch):
    SEED.seed_thresholds(django_apps, None)
    monkeypatch.setattr(timezone, "now", lambda: NOW)


def login(role):
    client = Client()
    if role is not None:
        user = UserFactory(role=role)
        client.force_login(user)
        client.user = user
    return client


def send(client, method, url, body=None):
    return getattr(client, method)(url, json.dumps(body or {}), content_type="application/json")


def milled(customer, kg, olives="1000.00"):
    ticket = QueueTicketFactory(customer=customer, status=Q.STATUS_COMPLETED, olives_kg=D(olives))
    return MillingBatchFactory(ticket=ticket, completed_at=NOW, oil_kg=D(kg), oil_liters=(D(kg) / D("0.916")).quantize(D("0.01")),
                               oil_density_kg_per_l=D("0.9160"), oil_measured_unit="kg")


def rows(response):
    assert response.status_code == 200, response.content
    return response.json()["results"]


@pytest.fixture
def campaign_data():
    """A red customer (P09: 300 loaded, 500 queued at 18 %), a yellow one, a green one with the
    fascicolo, and two customers with the same tax code."""
    red = CustomerFactory(customer_number="F2ADM101", full_name="Rosso Uno", tax_code=TAX_CODE)
    CustomerCampaignProfileFactory(customer=red, fascicolo_status=P.FASCICOLO_ABSENT, forecast_yield_percent=D("18.00"))
    milled(red, "300.00", olives="1800.00")
    QueueTicketFactory(customer=red, status=Q.STATUS_QUEUED, olives_kg=D("500.00"))
    yellow = CustomerFactory(customer_number="F2ADM102", full_name="Giallo Due")
    milled(yellow, "290.00")
    green = CustomerFactory(customer_number="F2ADM103", full_name="Verde Tre")
    CustomerCampaignProfileFactory(customer=green, oil_destination=P.DESTINATION_SALE_OWN, fascicolo_status=P.FASCICOLO_PRESENT)
    milled(green, "500.00")
    twin = CustomerFactory(customer_number="F2ADM104", full_name="Gemello Quattro", tax_code=TAX_CODE)
    milled(twin, "10.00")
    return {"red": red, "yellow": yellow, "green": green, "twin": twin}


# --- ADM1-P18 the view and the CSV -------------------------------------------------------------


def test_p18_the_rows_the_stats_and_the_default_order_red_first(campaign_data):
    office = login(R.ROLE_OFFICE)
    response = office.get("/api/v1/compliance/self-use/")
    body = response.json()
    # red, yellow, green; within a status the lowest residual first
    assert [row["customer_number"] for row in rows(response)] == ["F2ADM101", "F2ADM104", "F2ADM102", "F2ADM103"]
    first = body["results"][0]
    assert first == {
        "customer_id": campaign_data["red"].id, "customer_number": "F2ADM101", "display_name": "Rosso Uno", "group_size": 2,
        "group_key": "F2ADM101", "group_destination": "self_use", "oil_destination": "self_use", "fascicolo_status": "absent", "fascicolo_checked_on": None, "fascicolo_ok": False,
        "loaded_kg": "310.00", "external_kg": "0.00", "forecast_kg": "90.00", "total_kg": "400.00", "threshold_kg": "350.00",
        "residual_kg": "-50.00", "status": "red",
        "codes": [{"code": "FASCICOLO_REQUIRED", "severity": "danger", "reason": "threshold", "total_kg": "400.00",
                   "threshold_kg": "350.00"}],
    }
    assert body["stats"] == {"red": 2, "yellow": 1, "green": 1}
    assert (body["campaign"]["label"], body["campaign"]["is_current"], body["threshold_kg"]) == ("2026/27", True, "350.00")
    assert TAX_CODE not in response.content.decode()


def test_p18_filters_search_and_ordering(campaign_data):
    office = login(R.ROLE_OFFICE)
    numbers = lambda query: [row["customer_number"] for row in rows(office.get(f"/api/v1/compliance/self-use/?{query}"))]  # noqa: E731
    assert numbers("status=red") == ["F2ADM101", "F2ADM104"]
    assert numbers("status=yellow") == ["F2ADM102"]
    assert numbers("fascicolo=present") == ["F2ADM103"]
    assert numbers("destination=sale_own") == ["F2ADM103"]
    assert numbers("q=giallo") == ["F2ADM102"] and numbers("q=adm103") == ["F2ADM103"]
    assert numbers("ordering=residual_kg") == ["F2ADM103", "F2ADM101", "F2ADM104", "F2ADM102"]  # 500 kg with the fascicolo
    assert numbers("ordering=-residual_kg") == ["F2ADM102", "F2ADM104", "F2ADM101", "F2ADM103"]
    assert numbers("ordering=customer_number") == ["F2ADM101", "F2ADM102", "F2ADM103", "F2ADM104"]
    body = office.get("/api/v1/compliance/self-use/?status=red").json()
    assert body["stats"] == {"red": 2, "yellow": 1, "green": 1}  # the counts ignore the status filter
    for bad in ("status=blue", "ordering=name; drop", "campaign=abc", "campaign=99999", "fascicolo=maybe"):
        refused = office.get(f"/api/v1/compliance/self-use/?{bad}")
        assert (refused.status_code, refused.json()["code"]) == (400, "invalid_filters")


def test_p18_a_past_campaign(campaign_data):
    previous = Campaign.for_date(date(2026, 3, 1))
    old = CustomerFactory(customer_number="F2ADM199")
    ticket = QueueTicketFactory(customer=old, status=Q.STATUS_COLLECTED, olives_kg=D("100.00"), campaign=previous)
    MillingBatchFactory(ticket=ticket, completed_at=datetime(2026, 2, 1, 10, 0, tzinfo=ROME), oil_kg=D("15.00"),
                        oil_liters=D("16.38"), oil_density_kg_per_l=D("0.9160"), oil_measured_unit="kg")
    body = login(R.ROLE_OFFICE).get(f"/api/v1/compliance/self-use/?campaign={previous.id}").json()
    assert [(row["customer_number"], row["loaded_kg"], row["forecast_kg"]) for row in body["results"]] == [("F2ADM199", "15.00", "0.00")]
    assert body["campaign"]["is_current"] is False


def test_p18_the_list_costs_no_query_per_row():
    office = login(R.ROLE_OFFICE)

    def count():
        with CaptureQueriesContext(connection) as queries:
            assert office.get("/api/v1/compliance/self-use/").status_code == 200
        return len(queries)

    milled(CustomerFactory(tax_code="CNSTQRYFIRST0000"), "100.00")  # a CUAA: the group query runs from the first row
    count()
    one = count()
    for index in range(19):
        customer = CustomerFactory(tax_code=f"CNSTQRY{index:09d}")
        milled(customer, "100.00")
        WeighingFactory(customer=customer)
        CustomerCampaignProfileFactory(customer=customer)
    assert count() == one


def test_p18_the_csv_has_the_expected_header_no_tax_code_and_is_audited(campaign_data):
    office = login(R.ROLE_OFFICE)
    response = office.get("/api/v1/compliance/self-use/export.csv?status=red&q=Rosso")
    assert response.status_code == 200
    assert response["Content-Type"].startswith("text/csv")
    assert response["Content-Disposition"] == 'attachment; filename="autoconsumo-2026-27.csv"'
    assert response["Cache-Control"] == "no-store"
    text = response.content.decode("utf-8")
    assert text.startswith("﻿")
    lines = text.lstrip("﻿").split("\r\n")
    # A12: the group's column (its first member's customer number), never the CUAA
    assert lines[0] == ("Numero cliente;Cliente;Clienti con lo stesso CUAA;Gruppo CUAA;Destinazione;Fascicolo;Caricato kg;"
                        "Altrove kg;Previsione kg;Totale kg;Soglia kg;Residuo kg;Stato;Codici")
    assert lines[1] == ("F2ADM101;Rosso Uno;2;F2ADM101;self_use;absent;310,00;0,00;90,00;400,00;350,00;-50,00;rosso;"
                        "FASCICOLO_REQUIRED")
    assert TAX_CODE not in text and CUAA not in text
    event = AuditEvent.objects.get(event_type="compliance.exported")
    assert event.actor == office.user
    assert event.payload == {"filters": {"campaign_id": None, "status": "red", "fascicolo": "", "destination": "",
                                         "ordering": "status", "search": True}, "rows": 1}
    assert "Rosso" not in json.dumps(event.payload)


def test_the_csv_neutralises_formulas():
    customer = CustomerFactory(customer_number="F2ADM150", full_name="=HYPERLINK(\"x\")")
    milled(customer, "10.00")
    text = login(R.ROLE_OFFICE).get("/api/v1/compliance/self-use/export.csv").content.decode("utf-8")
    assert "'=HYPERLINK" in text


@pytest.mark.parametrize("role", ROLES)
def test_p18_the_view_and_the_csv_are_for_the_staff(role):
    client = login(role)
    expected = 200 if role in STAFF else 403
    assert client.get("/api/v1/compliance/self-use/").status_code == expected
    assert client.get("/api/v1/compliance/self-use/export.csv").status_code == expected


# --- ADM1-P19 the profile ---------------------------------------------------------------------------


def test_p19_the_office_saves_the_profile_without_the_cuaa_in_the_audit(campaign_data, monkeypatch):
    from oilmill.services import compliance

    sent = []
    monkeypatch.setattr(compliance.staff_alerts, "publish", lambda event, **ids: sent.append((event, ids)))
    office = login(R.ROLE_OFFICE)
    customer = campaign_data["yellow"]
    url = f"/api/v1/customers/{customer.id}/compliance/"
    before = office.get(url).json()
    assert before["profile"]["exists"] is False and before["evaluation"]["status"] == "yellow"
    assert before["evaluation"]["codes"] == [{"code": "FASCICOLO_NEAR_LIMIT", "severity": "warning", "total_kg": "290.00",
                                              "threshold_kg": "350.00"}]
    assert [source["code"] for source in before["sources"]] == ["FASCICOLO_SELF_USE_MAX", "MONTHLY_REG_MAX"]

    response = send(office, "patch", url, {
        "oil_destination": "self_use", "fascicolo_status": "present", "fascicolo_checked_on": "2026-11-10",
        "external_oil_kg": "12.50", "cuaa": " 0123 4567890 ", "notes": "Telefonato il 10/11",
    })
    assert response.status_code == 200, response.content
    body = response.json()
    assert (body["cuaa"], body["cuaa_source"]) == (CUAA, "cuaa")
    assert body["profile"]["fascicolo_status"] == "present" and body["profile"]["external_oil_kg"] == "12.50"
    assert (body["evaluation"]["status"], body["evaluation"]["fascicolo_ok"], body["evaluation"]["total_kg"]) == ("green", True, "302.50")
    profile = CustomerCampaignProfile.objects.get(customer=customer)
    assert (profile.collected_by, profile.updated_by, profile.fascicolo_checked_on) == (office.user, office.user, date(2026, 11, 10))
    event = AuditEvent.objects.get(event_type="compliance.profile_changed")
    dumped = json.dumps([event.payload, event.before, event.after])
    assert CUAA not in dumped and "Telefonato" not in dumped
    assert (event.payload["cuaa_changed"], event.payload["notes_changed"], event.after["cuaa_changed"]) == (True, True, True)
    assert event.after["fascicolo_status"] == "present" and event.before is None and event.actor == office.user
    assert sent == [("compliance.updated", {"customer_id": customer.id, "campaign_id": Campaign.current().id})]

    # the undo: the previous values back
    undo = send(office, "patch", url, {"fascicolo_status": "unknown", "external_oil_kg": "0.00", "cuaa": ""})
    assert undo.json()["evaluation"]["status"] == "yellow" and Customer.objects.get(pk=customer.pk).cuaa == ""


def test_p19_the_profile_errors_and_the_yield_warning(campaign_data):
    office = login(R.ROLE_OFFICE)
    customer = campaign_data["red"]
    url = f"/api/v1/customers/{customer.id}/compliance/"
    for body, field in (({"oil_destination": "gift"}, "oil_destination"), ({"fascicolo_status": "yes"}, "fascicolo_status"),
                        ({"fascicolo_checked_on": "2026-12-01"}, "fascicolo_checked_on"),
                        ({"forecast_yield_percent": "61.00"}, "forecast_yield_percent"),
                        ({"forecast_yield_percent": "0"}, "forecast_yield_percent"), ({"cuaa": "ABC"}, "cuaa"),
                        ({"tax_code": "X"}, "tax_code"), ({"external_oil_kg": "-1"}, "external_oil_kg")):
        refused = send(office, "patch", url, body)
        assert (refused.status_code, refused.json()["code"]) == (400, "invalid_profile"), body
        assert field in refused.json()["errors"]
    milled(customer, "184.00")
    milled(customer, "150.00")  # yields 18.40 % and 15.00 %, plus the first 16.67 %
    lower = send(office, "patch", url, {"forecast_yield_percent": "17.00"})
    assert lower.json()["warnings"] == [{"code": "forecast_below_history", "yield_percent": "17.00", "history_yield_percent": "18.40"}]
    assert send(office, "patch", url, {"forecast_yield_percent": "19.00"}).json()["warnings"] == []
    previous = Campaign.for_date(date(2026, 3, 1))
    other = send(office, "patch", f"{url}?campaign={previous.id}", {"oil_destination": "self_use"})
    assert other.status_code == 200 and other.json()["campaign"]["id"] == previous.id
    assert CustomerCampaignProfile.objects.filter(customer=customer).count() == 2


@pytest.mark.parametrize("role", ROLES)
def test_p19_the_profile_is_for_the_staff(role):
    customer = CustomerFactory()
    client = login(role)
    expected = 200 if role in STAFF else 403
    assert client.get(f"/api/v1/customers/{customer.id}/compliance/").status_code == expected
    assert send(client, "patch", f"/api/v1/customers/{customer.id}/compliance/", {"oil_destination": "self_use"}).status_code == expected


# --- ADM1-P17 badges and privacy -------------------------------------------------------------------


def test_p17_badges_on_the_staff_lists_never_on_the_public_endpoints(client, campaign_data):
    weighing = WeighingFactory(customer=campaign_data["red"])
    office = login(R.ROLE_OFFICE)
    listed = office.get("/api/v1/weighings/").json()
    listed = listed["results"] if isinstance(listed, dict) else listed
    row = next(item for item in listed if item["id"] == weighing.id)
    assert [code["code"] for code in row["compliance"]] == ["FASCICOLO_REQUIRED"]
    queue = office.get("/api/v1/queue-tickets/?scope=active").json()
    queue = queue["results"] if isinstance(queue, dict) else queue
    assert any(item["compliance"] for item in queue)
    forklift = login(R.ROLE_FORKLIFT).get("/api/v1/weighings/").json()
    forklift = forklift["results"] if isinstance(forklift, dict) else forklift
    assert all("compliance" not in item for item in forklift)

    token = PublicLink.for_weighing(weighing).token
    for url in ("/api/v1/public-queue/", f"/api/v1/public/links/{token}/"):
        text = client.get(url).content.decode()
        for word in ("compliance", "cuaa", "fascicolo", "FASCICOLO", TAX_CODE):
            assert word not in text, (url, word)


# --- ADM1-P22 the policy ------------------------------------------------------------------------------


def test_p22_the_policy_patch(monkeypatch):
    admin = login(R.ROLE_ADMIN)
    url = "/api/v1/admin-policy/compliance/"
    body = login(R.ROLE_OFFICE).get(url).json()
    assert {key: body[key] for key in ("self_use_cap_kg", "self_use_prewarning_ratio", "self_use_policy", "forecast_yield_mode",
                                       "forecast_yield_fallback_percent", "oil_correction_roles",
                                       "oil_correction_four_eyes_percent", "oil_edit_lock", "legal_threshold_kg")} == {
        "self_use_cap_kg": None, "self_use_prewarning_ratio": "0.80", "self_use_policy": "confirm", "forecast_yield_mode": "history",
        "forecast_yield_fallback_percent": "20.00", "oil_correction_roles": "admins", "oil_correction_four_eyes_percent": "2.00",
        "oil_edit_lock": "completion", "legal_threshold_kg": "350.00",  # A4: locked at the completion by default
    }
    assert send(login(R.ROLE_OFFICE), "patch", url, {"self_use_policy": "block"}).status_code == 403
    response = send(admin, "patch", url, {"self_use_policy": "block", "self_use_cap_kg": "250.00", "self_use_prewarning_ratio": 0.9,
                                          "oil_correction_roles": "staff", "oil_correction_four_eyes_percent": None})
    assert response.status_code == 200, response.content
    body = response.json()
    assert (body["self_use_policy"], body["self_use_cap_kg"], body["threshold_kg"], body["oil_correction_four_eyes_percent"]) == (
        "block", "250.00", "250.00", None)
    event = AuditEvent.objects.get(event_type="policy.changed")
    assert event.payload == {"section": "compliance", "fields": ["self_use_cap_kg", "self_use_prewarning_ratio", "self_use_policy",
                                                                 "oil_correction_roles", "oil_correction_four_eyes_percent"]}
    assert (event.before["self_use_policy"], event.after["self_use_policy"], event.actor) == ("confirm", "block", admin.user)
    assert AdminPolicy.objects.get().updated_by == admin.user
    assert login(R.ROLE_OFFICE).get("/api/v1/me/").json()["policy_roles"]["oil_correction_roles"] == "staff"


def test_p22_another_section_unknown_fields_and_bad_values_are_400():
    admin = login(R.ROLE_ADMIN)
    url = "/api/v1/admin-policy/compliance/"
    for body, field in (({"default_milling_destination": "t0b"}, "default_milling_destination"), ({"nope": 1}, "nope"),
                        ({"self_use_prewarning_ratio": "0.30"}, "self_use_prewarning_ratio"),
                        ({"self_use_policy": "maybe"}, "self_use_policy"), ({"oil_correction_roles": "office"}, "oil_correction_roles"),
                        ({"forecast_yield_fallback_percent": None}, "forecast_yield_fallback_percent")):
        refused = send(admin, "patch", url, body)
        assert (refused.status_code, refused.json()["code"]) == (400, "invalid_policy"), body
        assert field in refused.json()["errors"]
    assert send(admin, "patch", url, {"self_use_cap_kg": "250.001"}).json()["code"] == "invalid_decimal"
    assert not AuditEvent.objects.filter(event_type="policy.changed").exists()


def test_p04_a_cap_above_the_law_is_refused():
    admin = login(R.ROLE_ADMIN)
    refused = send(admin, "patch", "/api/v1/admin-policy/compliance/", {"self_use_cap_kg": "351.00"})
    assert (refused.status_code, refused.json()["code"], refused.json()["legal_threshold_kg"]) == (400, "cap_above_legal", "350.00")
    assert send(admin, "patch", "/api/v1/admin-policy/compliance/", {"self_use_cap_kg": "350.00"}).status_code == 200


def test_the_manual_yield_below_the_mill_history_warns():
    for index in range(20):
        milled(CustomerFactory(), str(D("100.00") + D(index) * 5))
    response = send(login(R.ROLE_ADMIN), "patch", "/api/v1/admin-policy/compliance/", {"forecast_yield_percent": "16.00"})
    assert response.json()["warnings"] == [{"code": "forecast_below_history", "yield_percent": "16.00", "history_yield_percent": "18.50"}]
    assert (response.json()["mill_history_yield_percent"], response.json()["mill_history_batches"]) == ("18.50", 20)


@pytest.mark.parametrize("role", ROLES)
def test_p22_the_role_matrix_of_the_policy(role):
    client = login(role)
    assert client.get("/api/v1/admin-policy/compliance/").status_code == (200 if role in STAFF else 403)
    assert send(client, "patch", "/api/v1/admin-policy/compliance/", {"oil_edit_lock": "completion"}).status_code == (
        200 if role in ADMINS else 403)


def test_the_campaign_yield():
    campaign = Campaign.current()
    url = f"/api/v1/compliance/campaigns/{campaign.id}/"
    assert send(login(R.ROLE_OFFICE), "patch", url, {"forecast_yield_percent": "17.50"}).status_code == 403
    admin = login(R.ROLE_ADMIN)
    response = send(admin, "patch", url, {"forecast_yield_percent": "17.50"})
    assert response.status_code == 200
    assert (response.json()["forecast_yield_percent"], response.json()["is_current"]) == ("17.50", True)
    campaign.refresh_from_db()
    assert campaign.forecast_yield_percent == D("17.50")
    event = AuditEvent.objects.get(event_type="compliance.campaign_changed")
    assert (event.before, event.after) == ({"forecast_yield_percent": None}, {"forecast_yield_percent": "17.50"})
    assert send(admin, "patch", url, {"forecast_yield_percent": "70"}).json()["code"] == "invalid_campaign"
    assert send(admin, "patch", url, {}).status_code == 400
    assert send(admin, "patch", "/api/v1/compliance/campaigns/99999/", {"forecast_yield_percent": None}).status_code == 404
    assert send(admin, "patch", url, {"forecast_yield_percent": None}).json()["forecast_yield_percent"] is None


# --- ADM1-P21 the legal thresholds (and the PATCH half of payments AC-08) --------------------------------


def test_p21_admins_read_the_thresholds_and_add_a_version():
    admin = login(R.ROLE_ADMIN)
    listed = admin.get("/api/v1/regulatory-thresholds/").json()["results"]
    row = next(item for item in listed if item["code"] == "FASCICOLO_SELF_USE_MAX")
    assert (row["value"], row["unit"], row["period"], row["in_force"], row["editable_value"]) == ("350", "KG", "campaign", True, False)
    assert row["source_title"]
    new = {"code": "FASCICOLO_SELF_USE_MAX", "value": "400", "valid_from": "2027-07-01", "source_title": "Legge di prova",
           "source_url": "https://www.normattiva.it/", "notes": "Da verificare"}
    # A12: the ADMINS add a version (the PATCH of a version stays the superuser's)
    by_admin = send(admin, "post", "/api/v1/regulatory-thresholds/", {**new, "valid_from": "2027-08-01"})
    assert by_admin.status_code == 201, by_admin.content
    assert send(login(R.ROLE_OFFICE), "post", "/api/v1/regulatory-thresholds/", new).status_code == 403
    superuser = login(R.ROLE_SUPERUSER)
    created = send(superuser, "post", "/api/v1/regulatory-thresholds/", new)
    assert created.status_code == 201, created.content
    body = created.json()
    assert (body["value"], body["unit"], body["period"], body["valid_from"], body["in_force"], body["editable_value"]) == (
        "400", "KG", "campaign", "2027-07-01", False, True)
    event = AuditEvent.objects.filter(event_type="threshold.changed", payload__action="created").latest("id")
    assert (event.actor, event.payload["retroactive"], event.after["value"]) == (superuser.user, False, "400.0000")
    assert send(superuser, "post", "/api/v1/regulatory-thresholds/", new).json()["code"] == "threshold_exists"
    for bad in ({**new, "code": "NOPE"}, {**new, "value": "-1"}, {**new, "valid_from": "domani"}, {**new, "source_url": "ftp://x"}):
        refused = send(superuser, "post", "/api/v1/regulatory-thresholds/", bad)
        assert (refused.status_code, refused.json()["code"]) == (400, "invalid_threshold"), bad


def test_the_admins_set_a_compensation_rate_without_a_seed_only_with_its_source():
    from oilmill.services.einvoicing import drafts

    url = "/api/v1/regulatory-thresholds/"
    admin = login(R.ROLE_ADMIN)
    with pytest.raises(drafts.EInvoiceError) as missing:
        drafts.compensation_rate(date(2027, 1, 2), "AGRI_COMPENSATION_OLIVES")
    assert missing.value.code == "compensation_rate_missing"
    to_set = admin.get(url).json()["to_set"]
    assert to_set == [{"code": "AGRI_COMPENSATION_OLIVES", "unit": "PERCENT", "period": "operation"},
                      {"code": "AGRI_COMPENSATION_OLIVE_OIL", "unit": "PERCENT", "period": "operation"}]

    body = {"code": "AGRI_COMPENSATION_OLIVES", "value": "6.4", "valid_from": "2027-01-01", "source_title": "DM 12/5/1992",
            "source_url": "https://www.gazzettaufficiale.it/"}
    for bad, field in (({**body, "source_url": ""}, "source_url"), ({**body, "source_title": " "}, "source_title"),
                       ({key: value for key, value in body.items() if key != "source_url"}, "source_url"),
                       ({**body, "value": "0"}, "value"), ({**body, "value": "100.01"}, "value")):
        refused = send(admin, "post", url, bad)
        assert (refused.status_code, refused.json()["code"]) == (400, "invalid_threshold"), bad
        assert field in refused.json()["errors"], bad
    assert send(login(R.ROLE_OFFICE), "post", url, body).status_code == 403
    assert not RegulatoryThreshold.objects.filter(code="AGRI_COMPENSATION_OLIVES").exists()

    created = send(admin, "post", url, body)
    assert created.status_code == 201, created.content
    assert (created.json()["unit"], created.json()["period"], created.json()["value"]) == ("PERCENT", "operation", "6.4")
    event = AuditEvent.objects.get(event_type="threshold.changed")
    assert (event.actor, event.payload["code"], event.payload["action"]) == (admin.user, "AGRI_COMPENSATION_OLIVES", "created")
    assert [row["code"] for row in admin.get(url).json()["to_set"]] == ["AGRI_COMPENSATION_OLIVE_OIL"]
    assert drafts.compensation_rate(date(2027, 1, 2), "AGRI_COMPENSATION_OLIVES") == D("6.40")


def test_p21_the_value_of_a_threshold_in_force_is_never_patched():
    superuser = login(R.ROLE_SUPERUSER)
    in_force = RegulatoryThreshold.objects.get(code="FASCICOLO_SELF_USE_MAX", valid_from__lte=date(2026, 11, 18))
    url = f"/api/v1/regulatory-thresholds/{in_force.id}/"
    refused = send(superuser, "patch", url, {"value": "300"})
    assert (refused.status_code, refused.json()["code"]) == (409, "threshold_in_force")
    assert RegulatoryThreshold.objects.get(pk=in_force.pk).value == D("350.0000")
    # AC-08 (payments §4.1): the admin's PATCH 403, the superuser's 200 with the audit
    assert send(login(R.ROLE_ADMIN), "patch", url, {"notes": "Nota"}).status_code == 403
    sourced = send(superuser, "patch", url, {"source_title": "L. 9/2013, art. 16, comma 3-bis", "notes": "Verificata"})
    assert sourced.status_code == 200 and sourced.json()["notes"] == "Verificata"
    event = AuditEvent.objects.get(event_type="threshold.changed")
    assert (event.actor, event.payload["fields"], event.after["source_title"]) == (
        superuser.user, ["source_title", "notes"], "L. 9/2013, art. 16, comma 3-bis")
    future = RegulatoryThresholdFactory(code="FASCICOLO_SELF_USE_MAX", value=D("380.0000"), valid_from=date(2027, 1, 1))
    changed = send(superuser, "patch", f"/api/v1/regulatory-thresholds/{future.id}/", {"value": "390.50"})
    assert changed.status_code == 200 and changed.json()["value"] == "390.5"
    assert send(superuser, "patch", f"/api/v1/regulatory-thresholds/{future.id}/", {"valid_from": "2026-01-01"}).status_code == 400


def _versions(code):
    return list(RegulatoryThreshold.objects.filter(code=code).order_by("valid_from").values_list("valid_from", "valid_to", "value"))


def test_a_new_version_closes_the_future_one_before_it_and_the_value_in_force_stays():
    """The withholding as the migrations seed it: 12.50 % until 31/12/2026, then a version from 1/1/2027 left open
    (13 % here, to tell them apart). A version from 1/1/2028 ends the 2027 one on 31/12/2027; only the last stays
    open, and today's value is still 12.50 %."""
    code = "COOP_RISTORNO_WITHHOLDING_PERCENT"
    RegulatoryThreshold.objects.filter(code=code).delete()
    RegulatoryThresholdFactory(code=code, value=D("12.5000"), unit="PERCENT", period="operation", valid_from=date(2021, 1, 1),
                               valid_to=date(2026, 12, 31))
    future = RegulatoryThresholdFactory(code=code, value=D("13.0000"), unit="PERCENT", period="operation",
                                        valid_from=date(2027, 1, 1))
    admin = login(R.ROLE_ADMIN)
    created = send(admin, "post", "/api/v1/regulatory-thresholds/", {"code": code, "value": "15", "valid_from": "2028-01-01",
                                                                     "source_title": "Legge di prova"})
    assert created.status_code == 201, created.content
    assert (created.json()["valid_to"], created.json()["in_force"]) == (None, False)
    assert _versions(code) == [(date(2021, 1, 1), date(2026, 12, 31), D("12.5000")),
                               (date(2027, 1, 1), date(2027, 12, 31), D("13.0000")),
                               (date(2028, 1, 1), None, D("15.0000"))]
    assert thresholds.value(code) == D("12.5000")
    assert (thresholds.value(code, on=date(2027, 12, 31)), thresholds.value(code, on=date(2028, 1, 1))) == (
        D("13.0000"), D("15.0000"))
    closed = AuditEvent.objects.get(event_type="threshold.changed", payload__action="closed")
    assert (closed.actor, closed.target_id, closed.payload["threshold_id"], closed.payload["code"]) == (
        admin.user, str(future.id), future.id, code)
    assert (closed.before["valid_to"], closed.after["valid_to"]) == (None, "2027-12-31")
    assert AuditEvent.objects.filter(event_type="threshold.changed").count() == 2


def test_a_version_between_two_others_ends_before_the_next_one_and_ends_the_one_before():
    """350 kg from the seed until 30/6/2027, 380 kg from 1/7/2027: a version of 400 kg from 1/1/2027 ends the seed's
    on 31/12/2026 and its own on 30/6/2027. Today (18/11/2026) the seed's value is still in force."""
    code = "FASCICOLO_SELF_USE_MAX"
    seeded = RegulatoryThreshold.objects.get(code=code)
    RegulatoryThreshold.objects.filter(pk=seeded.pk).update(valid_to=date(2027, 6, 30))
    RegulatoryThresholdFactory(code=code, value=D("380.0000"), unit="KG", period="campaign", valid_from=date(2027, 7, 1))
    created = send(login(R.ROLE_SUPERUSER), "post", "/api/v1/regulatory-thresholds/",
                   {"code": code, "value": "400", "valid_from": "2027-01-01", "source_title": "Legge di prova"})
    assert created.status_code == 201, created.content
    assert created.json()["valid_to"] == "2027-06-30"
    assert _versions(code) == [(seeded.valid_from, date(2026, 12, 31), D("350.0000")),
                               (date(2027, 1, 1), date(2027, 6, 30), D("400.0000")),
                               (date(2027, 7, 1), None, D("380.0000"))]
    assert thresholds.value(code) == D("350.0000")
    created_event = AuditEvent.objects.get(event_type="threshold.changed", payload__action="created")
    assert created_event.after["valid_to"] == "2027-06-30"
    closed = AuditEvent.objects.get(event_type="threshold.changed", payload__action="closed")
    assert (closed.target_id, closed.before["valid_to"], closed.after["valid_to"]) == (str(seeded.id), "2027-06-30", "2026-12-31")


def test_a_refused_version_closes_nothing():
    """The same date twice (409) or an invalid body (400): the version before it keeps its end."""
    code = "FASCICOLO_SELF_USE_MAX"
    RegulatoryThresholdFactory(code=code, value=D("380.0000"), unit="KG", period="campaign", valid_from=date(2027, 7, 1))
    superuser = login(R.ROLE_SUPERUSER)
    before = _versions(code)
    body = {"code": code, "value": "400", "valid_from": "2027-07-01", "source_title": "Legge di prova"}
    assert send(superuser, "post", "/api/v1/regulatory-thresholds/", body).json()["code"] == "threshold_exists"
    refused = send(superuser, "post", "/api/v1/regulatory-thresholds/", {**body, "valid_from": "2028-01-01", "value": "-1"})
    assert (refused.status_code, refused.json()["code"]) == (400, "invalid_threshold")
    office = send(login(R.ROLE_OFFICE), "post", "/api/v1/regulatory-thresholds/", {**body, "valid_from": "2028-01-01"})
    assert office.status_code == 403
    assert _versions(code) == before
    assert not AuditEvent.objects.filter(event_type="threshold.changed").exists()


# the first lock of a new version: the versions' advisory lock, or without it the version before it
VERSION_LOCKS = ((compliance, "_lock_versions"), (compliance, "_neighbours"))


@pytest.mark.django_db(transaction=True)
@pytest.mark.parametrize("first", ["2028", "2029"])
def test_two_versions_added_at_once_each_end_the_day_before_the_next_one(monkeypatch, first):
    """After the open version from 1/1/2027, two administrators add those from 1/1/2028 and 1/1/2029 at once. The
    second one waits for the first and reads its version: without the wait, the one from 2029 read the 2027 one as the
    version before it and the 2028 one stayed open."""
    code = "COOP_RISTORNO_WITHHOLDING_PERCENT"
    RegulatoryThreshold.objects.filter(code=code).delete()
    RegulatoryThresholdFactory(code=code, value=D("12.5000"), unit="PERCENT", period="operation", valid_from=date(2027, 1, 1))
    admin = UserFactory(role=R.ROLE_ADMIN)

    def version(day, value):
        body = {"code": code, "value": value, "valid_from": day, "source_title": "Legge di prova"}
        return day[:4], lambda: compliance.create_threshold(body, actor=admin), VERSION_LOCKS

    leader, follower = (version("2028-01-01", "15"), version("2029-01-01", "16"))[:: 1 if first == "2028" else -1]
    result = interleave(monkeypatch, leader, follower, refusals=(compliance.ComplianceError,))
    assert not result["errors"], result
    assert result["overlap"] == "follower_waiting", result
    assert result["outcomes"] == {"2028": "ok", "2029": "ok"}
    assert _versions(code) == [(date(2027, 1, 1), date(2027, 12, 31), D("12.5000")),
                               (date(2028, 1, 1), date(2028, 12, 31), D("15.0000")),
                               (date(2029, 1, 1), None, D("16.0000"))]
    connection.close()


@pytest.mark.parametrize("role", ROLES)
def test_p21_the_role_matrix_of_the_thresholds(role):
    client = login(role)
    row = RegulatoryThreshold.objects.get(code="CASH_LIMIT")
    assert client.get("/api/v1/regulatory-thresholds/").status_code == (200 if role in ADMINS else 403)
    assert send(client, "patch", f"/api/v1/regulatory-thresholds/{row.id}/", {"notes": "x"}).status_code == (
        200 if role == R.ROLE_SUPERUSER else 403)


def test_a_threshold_version_changes_the_view_from_its_date():
    AdminPolicyFactory()
    customer = CustomerFactory()
    milled(customer, "320.00")
    office = login(R.ROLE_OFFICE)
    assert rows(office.get("/api/v1/compliance/self-use/"))[0]["status"] == "yellow"
    RegulatoryThresholdFactory(code="FASCICOLO_SELF_USE_MAX", value=D("300.0000"), valid_from=date(2026, 11, 1))
    assert rows(office.get("/api/v1/compliance/self-use/"))[0]["status"] == "red"


def test_a12_a_version_in_the_past_needs_a_reason_and_is_audited_as_retroactive():
    admin = login(R.ROLE_ADMIN)
    body = {"code": "CASH_LIMIT", "value": "4000", "source_title": "Prova"}
    past = send(admin, "post", "/api/v1/regulatory-thresholds/", {**body, "valid_from": "2026-11-17"})
    assert (past.status_code, past.json()["code"]) == (400, "invalid_threshold") and "reason" in past.json()["errors"]
    short = send(admin, "post", "/api/v1/regulatory-thresholds/", {**body, "valid_from": "2026-11-17", "reason": "breve"})
    assert "reason" in short.json()["errors"] and not RegulatoryThreshold.objects.filter(valid_from=date(2026, 11, 17)).exists()
    reason = "Legge pubblicata il 16/11, registrata in ritardo"
    recorded = send(admin, "post", "/api/v1/regulatory-thresholds/", {**body, "valid_from": "2026-11-17", "reason": reason})
    assert recorded.status_code == 201, recorded.content
    assert recorded.json()["in_force"] is True
    event = AuditEvent.objects.get(event_type="threshold.changed", payload__action="created")
    assert (event.actor, event.payload["retroactive"], event.payload["reason"]) == (admin.user, True, reason)
    today = send(login(R.ROLE_SUPERUSER), "post", "/api/v1/regulatory-thresholds/", {**body, "valid_from": "2026-11-18"})
    assert today.status_code == 201 and today.json()["in_force"] is True  # today needs no reason


def test_p18_one_request_reads_a_whole_campaign():
    for _ in range(30):
        milled(CustomerFactory(), "10.00")
    body = login(R.ROLE_OFFICE).get("/api/v1/compliance/self-use/?page_size=3000").json()
    assert (body["count"], len(body["results"]), body["next"]) == (30, 30, None)
