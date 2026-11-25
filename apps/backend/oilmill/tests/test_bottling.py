"""ADM-3, bottling on request: formats, the policy section, requests, the TL with its unique lot,
its reversal and the balance of the lots (docs/specs/amministrazione-sian-pacchetti.md §8.3,
§8.4, §8.6: ADM3-P01...P05, P09, P11, P12; domain opinion amministrazione-parere-ondata-f.md
§1: ADM3-P13...P15, P18). The DDT: test_delivery_notes.py; the PDFs: test_ddt_pdf.py."""

import json
import threading
from datetime import datetime, timedelta

import pytest
from django.db import close_old_connections, connection
from django.test import Client
from django.test.utils import CaptureQueriesContext
from django.utils import timezone

from oilmill.models import (
    AdminPolicy,
    AuditEvent,
    BottlingRun,
    Counter,
    IdempotencyKey,
    TankMovement,
)
from oilmill.services import bottling, sian_hooks, stock
from oilmill.tests.adm2_helpers import t0b
from oilmill.tests.adm3_helpers import (
    ADMINS,
    FORMATS,
    POLICY,
    ROLES,
    STAFF,
    TL_ORDERS,
    D,
    R,
    bottle,
    bottle_run,
    can,
    criteria_lot,
    ddt,
    deposit,
    login,
    lots_before,
    mill_data,
    patch,
    post,
    put,
    request,
    tank,
    yy,
)
from oilmill.tests.factories import AdminPolicyFactory, CustomerFactory, UserFactory, WeighingFactory

pytestmark = pytest.mark.django_db
TM = TankMovement


@pytest.fixture
def office(client):
    return login(client, R.ROLE_OFFICE)


@pytest.fixture
def admin(client):
    return login(client, R.ROLE_ADMIN)


def _run_body(storage, lines, **fields):
    return {"tank_id": storage.id, "bulk_kg": "137.40", "category": "extra_virgin",
            "lines": [{"format_id": fmt.id, "units": units} for fmt, units in lines], **fields}


# --- ADM3-P01: formats ---------------------------------------------------------------------------


def test_p01_a_format_beyond_the_packaged_limit_is_refused_and_a_catering_one_is_allowed_up_to_25_liters(admin):
    refused = post(admin, FORMATS, {"code": "LAT10", "name": "Latta 10 L", "kind": "can", "capacity_liters": "10"})
    assert refused.status_code == 400 and refused.json()["code"] == "format_not_packaged"
    assert refused.json()["max_liters"] == "5.00"
    catering = post(admin, FORMATS, {"code": "LAT10R", "name": "Latta 10 L ristorazione", "kind": "can", "capacity_liters": "10",
                                     "for_catering": True})
    assert catering.status_code == 201, catering.content
    body = catering.json()
    assert (body["code"], body["capacity_liters"], body["for_catering"], body["packaged"], body["max_liters"]) == (
        "LAT10R", "10.000", True, True, "25.00")
    too_big = post(admin, FORMATS, {"code": "LAT30R", "name": "Latta 30 L", "kind": "can", "capacity_liters": "30", "for_catering": True})
    assert too_big.status_code == 400 and too_big.json()["code"] == "format_not_packaged"
    event = AuditEvent.objects.get(event_type="packaging_format.created")
    assert event.actor == admin.user and event.payload["code"] == "LAT10R"


def test_p01_a_used_format_is_never_deleted_nor_resized_but_deactivated(admin):
    fmt = can()
    unused = can()
    request(CustomerFactory(), [(fmt, 2)])
    deleted = admin.delete(f"{FORMATS}{fmt.id}/")
    assert deleted.status_code == 409 and deleted.json()["code"] == "format_in_use"
    resized = patch(admin, f"{FORMATS}{fmt.id}/", {"capacity_liters": "3"})
    assert resized.status_code == 409 and resized.json()["code"] == "format_in_use"
    off = patch(admin, f"{FORMATS}{fmt.id}/", {"is_active": False, "name": "Latta vecchia"})
    assert off.status_code == 200 and (off.json()["is_active"], off.json()["name"], off.json()["in_use"]) == (False, "Latta vecchia", True)
    assert admin.delete(f"{FORMATS}{unused.id}/").status_code == 204
    assert AuditEvent.objects.filter(event_type="packaging_format.deleted", payload__format_id=unused.id).exists()
    # an inactive format is out of the new requests
    again = post(admin, TL_ORDERS, {"customer_id": CustomerFactory().id, "lines": [{"format_id": fmt.id, "quantity": 1}]})
    assert again.status_code == 400 and again.json()["code"] == "format_inactive"
    active = admin.get(f"{FORMATS}?active=1").json()["results"]
    assert fmt.id not in [item["id"] for item in active]


def test_formats_validate_their_fields(admin):
    for body, field in (
        ({"code": "x y", "name": "N", "kind": "can", "capacity_liters": "1"}, "code"),
        ({"code": "A1", "name": "", "kind": "can", "capacity_liters": "1"}, "name"),
        ({"code": "A1", "name": "N", "kind": "jar", "capacity_liters": "1"}, "kind"),
        ({"code": "A1", "name": "N", "kind": "can", "capacity_liters": "1.0005"}, "capacity_liters"),
        ({"code": "A1", "name": "N", "kind": "can", "capacity_liters": "0"}, "capacity_liters"),
    ):
        answer = post(admin, FORMATS, body)
        assert answer.status_code == 400 and answer.json()["field"] == field, (body, answer.content)
    assert post(admin, FORMATS, {"code": "a1", "name": "N", "kind": "can", "capacity_liters": "1"}).status_code == 201
    taken = post(admin, FORMATS, {"code": "A1", "name": "N", "kind": "can", "capacity_liters": "1"})
    assert taken.status_code == 400 and taken.json()["code"] == "code_taken"


# --- the policy section, ADM3-P13 ----------------------------------------------------------------


def test_p13_the_lot_format_needs_the_year_and_the_progressive(admin):
    for value in ("L{nnnn}", "L{yy}", "X{yy}-{nnnn}", "L{yy}-{nnnn}-{n}", "L{yy}_{nnnn}", "Lyy{n}", "L{yy}-{nnnn}{xx}",
                  "L{yyyy}-ABCDEFGHIJKL-{nnnn}", "l{yy}-{nnnn}"):
        answer = patch(admin, POLICY, {"lot_format": value})
        assert answer.status_code == 400 and answer.json()["code"] == "invalid_lot_format", value
        assert "lot_format" in answer.json()["errors"]
    for value in ("L{yy}-{nnnn}", "L{yyyy}/{n}", "L{yy}{nnnnn}"):
        assert patch(admin, POLICY, {"lot_format": value}).status_code == 200, value
    assert AdminPolicy.get_current().lot_format == "L{yy}{nnnnn}"


def test_the_bottling_policy_validates_its_fields_audits_and_previews_the_next_lot(admin):
    lots_before(6)
    answer = admin.get(POLICY).json()
    assert answer["next_lot"] == {"year": timezone.localdate().year, "number": 7, "code": f"L{yy():02d}-0007"}
    assert answer["lot_format"] == "L{yy}-{nnnn}" and answer["bottling_density_min"] == "0.9000"
    assert answer["sian_reg_days"] == 6 and "lampante" in answer["not_packageable_categories"]
    for body in ({"packaged_max_liters": "6", "packaged_max_liters_catering": "5"}, {"bottling_density_min": "0.93"},
                 {"bottling_density_max": "0.90001"}, {"bottling_autoclose": "yes"}, {"sian_four_eyes": True}, {}):
        refused = patch(admin, POLICY, body)
        assert refused.status_code == 400 and refused.json()["code"] == "invalid_policy", body
    saved = patch(admin, POLICY, {"packaged_max_liters": "3.00", "bottling_density_min": "0.9100", "bottling_autoclose": False})
    assert saved.status_code == 200
    assert (saved.json()["packaged_max_liters"], saved.json()["bottling_density_min"], saved.json()["bottling_autoclose"]) == (
        "3.00", "0.9100", False)
    event = AuditEvent.objects.get(event_type="policy.changed", payload__section="bottling")
    assert event.actor == admin.user and event.payload["fields"] == ["bottling_autoclose", "bottling_density_min", "packaged_max_liters"]
    assert event.before["packaged_max_liters"] == "5.00" and event.after["packaged_max_liters"] == "3.00"


@pytest.mark.parametrize("role", ROLES + (None,))
def test_the_bottling_policy_by_role(client, role):
    login(client, role)
    assert client.get(POLICY).status_code == (200 if role in STAFF else 403)
    assert patch(client, POLICY, {"bottling_autoclose": False}).status_code == (200 if role in ADMINS else 403)


# --- requests -------------------------------------------------------------------------------------


def test_adm3_1_a_request_of_30_cans_expects_150_liters_and_warns_without_stock(office):
    customer, fmt = CustomerFactory(), can()
    answer = post(office, TL_ORDERS, {"customer_id": customer.id, "lines": [{"format_id": fmt.id, "quantity": 30}]})
    assert answer.status_code == 201, answer.content
    body = answer.json()
    assert body["order"]["expected_liters"] == "150.00" and body["order"]["status"] == "open"
    assert body["order"]["lines"][0]["liters"] == "150.00" and body["order"]["can_edit_lines"] is True
    assert [warning["code"] for warning in body["warnings"]] == ["no_stock"]
    deposit(customer, "10.00")
    again = post(office, TL_ORDERS, {"customer_id": customer.id, "lines": [{"format_id": fmt.id, "quantity": 1}]})
    assert again.json()["warnings"] == []
    event = AuditEvent.objects.filter(event_type="bottling.order_created").first()
    assert event.payload["expected_liters"] == "5.00" and event.payload["customer_number"] == customer.customer_number
    assert customer.full_name not in json.dumps(event.payload)


def test_a_request_refuses_bad_lines(office):
    customer, fmt = CustomerFactory(), can()
    for lines, code in (([], "lines_required"), ([{"format_id": fmt.id, "quantity": 0}], "invalid_quantity"),
                        ([{"format_id": fmt.id, "quantity": 1}, {"format_id": fmt.id, "quantity": 2}], "duplicate_format"),
                        ([{"format_id": 999999, "quantity": 1}], "invalid_format"),
                        ([{"format_id": can("10.000").id, "quantity": 1}], "format_not_packaged")):
        answer = post(office, TL_ORDERS, {"customer_id": customer.id, "lines": lines})
        assert answer.status_code == 400 and answer.json()["code"] == code, (lines, answer.content)
    assert post(office, TL_ORDERS, {"customer_id": 999999, "lines": [{"format_id": fmt.id, "quantity": 1}]}).json()["code"] == "invalid_customer"


def test_the_lines_of_a_request_change_only_without_a_tl(office):
    customer, storage, order, run, five, one = criteria_lot()
    other = request(customer, [(five, 2)])
    changed = patch(office, f"{TL_ORDERS}{other.id}/", {"lines": [{"format_id": one.id, "quantity": 4}], "notes": "Bottiglie"})
    assert changed.status_code == 200 and changed.json()["expected_liters"] == "4.00"
    event = AuditEvent.objects.get(event_type="bottling.order_updated")
    assert event.before["lines"][0]["format_code"] == five.code and event.after["lines"][0]["quantity"] == 4
    refused = patch(office, f"{TL_ORDERS}{order.id}/", {"lines": [{"format_id": one.id, "quantity": 4}]})
    assert refused.status_code == 409 and refused.json()["code"] == "order_has_runs"
    assert patch(office, f"{TL_ORDERS}{order.id}/", {"notes": "Ritira sabato"}).status_code == 200
    assert patch(office, f"{TL_ORDERS}{order.id}/", {"status": "closed"}).status_code == 400  # the state moves by its actions


def test_a_request_is_cancelled_with_a_reason_only_without_live_tl(office):
    customer, storage, order, run, five, one = criteria_lot()
    refused = post(office, f"{TL_ORDERS}{order.id}/cancel/", {"reason": "Il cliente ha cambiato idea"})
    assert refused.status_code == 409 and refused.json()["code"] == "order_has_runs"
    empty = request(customer, [(five, 1)])
    assert post(office, f"{TL_ORDERS}{empty.id}/cancel/", {"reason": "breve"}).json()["code"] == "reason_required"
    done = post(office, f"{TL_ORDERS}{empty.id}/cancel/", {"reason": "Il cliente ha cambiato idea"})
    assert done.status_code == 200 and done.json()["status"] == "cancelled"
    again = post(office, f"{TL_ORDERS}{empty.id}/runs/", {**_run_body(storage, [(five, 1)]), "bulk_kg": "4.58"})
    assert again.status_code == 409 and again.json()["code"] == "order_closed"


# --- ADM3-P02, P03, P04: the TL -----------------------------------------------------------------------


def test_p02_a_tl_of_29_cans_and_5_bottles_gives_150_liters_density_0_9160_and_the_seventh_lot(office):
    customer = CustomerFactory(full_name="Arcangela Pignataro")
    storage = deposit(customer, "500.00")
    five, one = can(), bottle()
    order = request(customer, [(five, 30)])
    lots_before(6)
    answer = post(office, f"{TL_ORDERS}{order.id}/runs/", _run_body(storage, [(five, 29), (one, 5)]))
    assert answer.status_code == 201, answer.content
    body = answer.json()
    run = body["run"]
    assert body["lot_code"] == run["lot_code"] == f"L{yy():02d}-0007" and body["warnings"] == []
    assert (run["liters_obtained"], run["density_implied"], run["bulk_kg"], run["operation"]) == ("150.00", "0.9160", "137.40", "TL")
    assert [(line["format"]["code"], line["units"], line["liters"]) for line in run["lines"]] == [(five.code, 29, "145.00"), (one.code, 5, "5.00")]
    assert (run["residual_liters"], run["open"], run["reversible"], run["sign_available"]) == ("150.00", True, True, False)
    assert str(stock.balance(storage, owner=customer)) == "362.60"
    movement = TM.objects.get(pk=run["movement_id"])
    assert (movement.kind, movement.direction, movement.kg, movement.liters, movement.document_ref) == (
        "bottling_unload", -1, D("137.40"), D("150.00"), run["lot_code"])
    assert body["order"]["bottled_liters"] == "150.00" and body["order"]["can_edit_lines"] is False
    event = AuditEvent.objects.get(event_type="bottling.run_recorded")
    assert event.actor == office.user and event.payload["lot_code"] == run["lot_code"] and event.payload["bulk_kg"] == "137.40"
    assert "Pignataro" not in json.dumps([event.payload, event.after])


def test_p03_a_density_outside_the_range_is_only_a_warning(office):
    customer = CustomerFactory()
    storage = deposit(customer)
    five = can()
    order = request(customer, [(five, 30)])
    answer = post(office, f"{TL_ORDERS}{order.id}/runs/", {**_run_body(storage, [(five, 30)]), "bulk_kg": "141.00"})
    assert answer.status_code == 201
    assert answer.json()["warnings"] == [{"code": "density_out_of_range", "severity": "warning", "density": "0.9400",
                                          "min": "0.9000", "max": "0.9300"}]


def test_p04_a_tl_above_the_stock_is_refused_and_consumes_no_lot_number(office):
    customer = CustomerFactory()
    storage = deposit(customer, "500.00")
    five = can()
    order = request(customer, [(five, 30)])
    lots_before(6)
    refused = post(office, f"{TL_ORDERS}{order.id}/runs/", {**_run_body(storage, [(five, 30)]), "bulk_kg": "501.00"})
    assert refused.status_code == 409 and refused.json()["code"] == "stock_negative"
    assert refused.json()["available_kg"] == "500.00"
    assert Counter.objects.get(key=bottling.lot_key(timezone.localdate().year)).value == 6
    assert not BottlingRun.objects.exists() and not TM.objects.filter(kind="bottling_unload").exists()
    assert post(office, f"{TL_ORDERS}{order.id}/runs/", _run_body(storage, [(five, 30)])).json()["lot_code"] == f"L{yy():02d}-0007"


def test_p14_the_category_is_required_and_the_lampante_is_never_packaged(office):
    customer = CustomerFactory()
    storage = deposit(customer)
    five = can()
    order = request(customer, [(five, 30)])
    missing = post(office, f"{TL_ORDERS}{order.id}/runs/", {**_run_body(storage, [(five, 30)]), "category": ""})
    assert missing.status_code == 400 and missing.json()["code"] == "category_required"
    lampante = post(office, f"{TL_ORDERS}{order.id}/runs/", {**_run_body(storage, [(five, 30)]), "category": "lampante"})
    assert lampante.status_code == 409 and lampante.json()["code"] == "category_not_packageable"
    unknown = post(office, f"{TL_ORDERS}{order.id}/runs/", {**_run_body(storage, [(five, 30)]), "category": "evo"})
    assert unknown.status_code == 400 and unknown.json()["code"] == "invalid_category"
    pending = post(office, f"{TL_ORDERS}{order.id}/runs/", {**_run_body(storage, [(five, 30)]), "category": "unclassified"})
    assert pending.status_code == 201 and [w["code"] for w in pending.json()["warnings"]] == ["tl_unclassified"]
    assert not BottlingRun.objects.exclude(category="unclassified").exists()


def test_p15_a_tl_eight_days_back_needs_a_reason_and_warns_of_the_late_registration(office):
    customer = CustomerFactory()
    storage = deposit(customer, days=30)
    five = can()
    order = request(customer, [(five, 30)])
    day = (timezone.localdate() - timedelta(days=8)).isoformat()
    refused = post(office, f"{TL_ORDERS}{order.id}/runs/", {**_run_body(storage, [(five, 30)]), "performed_at": day})
    assert refused.status_code == 400 and refused.json()["code"] == "late_reason_required"
    answer = post(office, f"{TL_ORDERS}{order.id}/runs/", {**_run_body(storage, [(five, 30)]), "performed_at": day,
                                                           "reason": "Registrazione dimenticata in ufficio"})
    assert answer.status_code == 201, answer.content
    assert answer.json()["warnings"] == [{"code": "late_registration", "severity": "info", "days": 8, "term_days": 6}]
    run = BottlingRun.objects.get()
    assert run.performed_on.isoformat() == day and run.tank_movement.reason == "Registrazione dimenticata in ufficio"
    assert timezone.localtime(run.tank_movement.moved_at).date().isoformat() == day
    tomorrow = (timezone.localdate() + timedelta(days=1)).isoformat()
    future = post(office, f"{TL_ORDERS}{order.id}/runs/", {**_run_body(storage, [(five, 1)]), "bulk_kg": "4.58", "performed_at": tomorrow})
    assert future.status_code == 400 and future.json()["code"] == "invalid_date"
    # within the term no reason is asked and nothing warns
    recent = (timezone.localdate() - timedelta(days=6)).isoformat()
    ok = post(office, f"{TL_ORDERS}{order.id}/runs/", {**_run_body(storage, [(five, 1)]), "bulk_kg": "4.58", "performed_at": recent})
    assert ok.status_code == 201 and ok.json()["warnings"] == []


def test_a_tl_in_the_past_needs_the_oil_in_the_tank_on_that_day(office):
    customer = CustomerFactory()
    storage = deposit(customer, days=2)
    five = can()
    order = request(customer, [(five, 30)])
    day = (timezone.localdate() - timedelta(days=4)).isoformat()
    refused = post(office, f"{TL_ORDERS}{order.id}/runs/", {**_run_body(storage, [(five, 30)]), "performed_at": day})
    assert refused.status_code == 409 and refused.json()["code"] == "stock_negative"


def test_p18_a_lot_from_a_tank_of_mixed_provenance_is_never_organic(office):
    AdminPolicyFactory(mixed_origin_tank_policy="warn")
    customer = CustomerFactory()
    storage = tank()
    t0b(storage, customer=customer, weighings=[WeighingFactory(customer=customer, is_organic=True)])
    t0b(storage, customer=customer, weighings=[WeighingFactory(customer=customer)])
    five = can()
    order = request(customer, [(five, 8)])
    answer = post(office, f"{TL_ORDERS}{order.id}/runs/", {**_run_body(storage, [(five, 8)]), "bulk_kg": "37.00"})
    assert answer.status_code == 201, answer.content
    assert answer.json()["run"]["is_organic"] is False and answer.json()["run"]["certification"] == ""
    assert [w["code"] for w in answer.json()["warnings"]] == ["tank_mixed_origin"]
    # an organic tank of a single provenance gives an organic lot
    organic = tank()
    t0b(organic, customer=customer, weighings=[WeighingFactory(customer=customer, is_organic=True)])
    lot = post(office, f"{TL_ORDERS}{order.id}/runs/", {**_run_body(organic, [(five, 4)]), "bulk_kg": "18.32"})
    assert lot.status_code == 201 and lot.json()["run"]["is_organic"] is True and lot.json()["warnings"] == []


def test_tl_or_tl1_follows_the_body_or_the_policy_and_the_optional_label_data(office):
    AdminPolicyFactory(bottling_default_labelled=False)
    customer = CustomerFactory()
    storage = deposit(customer)
    five = can()
    order = request(customer, [(five, 30)])
    unlabelled = post(office, f"{TL_ORDERS}{order.id}/runs/", {**_run_body(storage, [(five, 2)]), "bulk_kg": "9.16"})
    assert unlabelled.json()["run"]["operation"] == "TL1" and unlabelled.json()["run"]["sign_available"] is True
    later = (timezone.localdate() + timedelta(days=540)).isoformat()
    labelled = post(office, f"{TL_ORDERS}{order.id}/runs/", {**_run_body(storage, [(five, 2)]), "bulk_kg": "9.16", "labelled": True,
                                                             "best_before": later, "harvest_campaign": "2026/2027", "origin_code": "1"})
    run = labelled.json()["run"]
    assert (run["operation"], run["best_before"], run["harvest_campaign"], run["origin_code"]) == ("TL", later, "2026/2027", "1")
    for field, value, code in (("harvest_campaign", "2026/2028", "invalid_harvest_campaign"), ("origin_code", "15", "invalid_origin_code"),
                               ("best_before", timezone.localdate().isoformat(), "invalid_best_before"), ("labelled", "si", "invalid_labelled")):
        refused = post(office, f"{TL_ORDERS}{order.id}/runs/", {**_run_body(storage, [(five, 2)]), "bulk_kg": "9.16", field: value})
        assert refused.status_code == 400 and refused.json()["code"] == code, field


def test_a_tl_refuses_a_retired_tank_another_owner_and_non_packaged_formats(office):
    customer, other = CustomerFactory(), CustomerFactory()
    storage = deposit(customer)
    elsewhere = deposit(other)
    five = can()
    order = request(customer, [(five, 30)])
    # the oil of another owner is not the customer's stock
    refused = post(office, f"{TL_ORDERS}{order.id}/runs/", _run_body(elsewhere, [(five, 30)]))
    assert refused.status_code == 409 and refused.json()["code"] == "stock_negative"
    AdminPolicyFactory(packaged_max_liters=D("3.00"))
    big = post(office, f"{TL_ORDERS}{order.id}/runs/", _run_body(storage, [(five, 30)]))
    assert big.status_code == 400 and big.json()["code"] == "format_not_packaged"
    AdminPolicy.objects.filter(pk=1).update(packaged_max_liters=D("5.00"))
    storage.retired_at = timezone.now()
    storage.save()
    retired = post(office, f"{TL_ORDERS}{order.id}/runs/", _run_body(storage, [(five, 30)]))
    assert retired.status_code == 409 and retired.json()["code"] == "tank_retired"
    too_many = post(office, f"{TL_ORDERS}{order.id}/runs/", {**_run_body(storage, [(five, 30)]), "bulk_kg": "137.405"})
    assert too_many.status_code == 400 and too_many.json()["code"] == "invalid_decimal"


# --- ADM3-P05: numbering ------------------------------------------------------------------------------


def test_p05_the_first_lot_of_a_new_year_starts_from_one(office, monkeypatch):
    customer = CustomerFactory()
    storage = deposit(customer, days=400)
    five = can()
    order = request(customer, [(five, 30)])
    lots_before(41)
    assert post(office, f"{TL_ORDERS}{order.id}/runs/", {**_run_body(storage, [(five, 2)]), "bulk_kg": "9.16"}).json()["lot_code"] == f"L{yy():02d}-0042"
    new_year = timezone.make_aware(datetime(timezone.localdate().year + 1, 1, 2, 10, 0))
    monkeypatch.setattr(timezone, "now", lambda: new_year)
    office.force_login(office.user)  # the session of a month ago has expired
    answer = post(office, f"{TL_ORDERS}{order.id}/runs/", {**_run_body(storage, [(five, 2)]), "bulk_kg": "9.16"})
    assert answer.status_code == 201, answer.content
    assert answer.json()["lot_code"] == f"L{(new_year.year % 100):02d}-0001"
    assert BottlingRun.objects.filter(lot_year=new_year.year, lot_number=1).exists()


def test_the_lot_code_follows_the_policy_format(office):
    AdminPolicyFactory(lot_format="L{yyyy}/{n}")
    customer = CustomerFactory()
    storage = deposit(customer)
    five = can()
    order = request(customer, [(five, 30)])
    answer = post(office, f"{TL_ORDERS}{order.id}/runs/", {**_run_body(storage, [(five, 2)]), "bulk_kg": "9.16"})
    assert answer.json()["lot_code"] == f"L{timezone.localdate().year}/1"


@pytest.mark.django_db(transaction=True)
def test_p05_concurrent_tls_never_share_a_lot_number():
    customers = [CustomerFactory() for _ in range(4)]
    tanks = [deposit(customer, "50.00") for customer in customers]
    five = can()
    orders = [request(customer, [(five, 2)]) for customer in customers]
    users = [UserFactory(role=R.ROLE_OFFICE) for _ in customers]
    barrier = threading.Barrier(len(customers))
    results = []

    def run(index):
        close_old_connections()
        client = Client()
        client.force_login(users[index])
        barrier.wait()
        answer = post(client, f"{TL_ORDERS}{orders[index].id}/runs/", {**_run_body(tanks[index], [(five, 2)]), "bulk_kg": "9.16"})
        results.append((answer.status_code, answer.json().get("lot_code")))
        connection.close()

    threads = [threading.Thread(target=run, args=(index,)) for index in range(len(customers))]
    for thread in threads:
        thread.start()
    for thread in threads:
        thread.join()
    assert sorted(status for status, _code in results) == [201] * 4
    numbers = sorted(BottlingRun.objects.values_list("lot_number", flat=True))
    assert numbers == [1, 2, 3, 4] and len({code for _status, code in results}) == 4


@pytest.mark.django_db(transaction=True)
def test_two_simultaneous_tls_of_the_same_oil_never_go_below_zero():
    customer = CustomerFactory()
    storage = deposit(customer, "100.00")
    five = can()
    order = request(customer, [(five, 40)])
    users = [UserFactory(role=R.ROLE_OFFICE) for _ in range(2)]
    barrier = threading.Barrier(2)
    results = []

    def run(user):
        close_old_connections()
        client = Client()
        client.force_login(user)
        barrier.wait()
        answer = post(client, f"{TL_ORDERS}{order.id}/runs/", {**_run_body(storage, [(five, 15)]), "bulk_kg": "68.70"})
        results.append(answer.status_code)
        connection.close()

    threads = [threading.Thread(target=run, args=(user,)) for user in users]
    for thread in threads:
        thread.start()
    for thread in threads:
        thread.join()
    assert sorted(results) == [201, 409]
    assert str(stock.balance(storage, owner=customer)) == "31.30" and BottlingRun.objects.count() == 1


# --- ADM3-P09: reversal -------------------------------------------------------------------------------


def test_p09_a_tl_without_ddt_is_reversed_and_its_stock_comes_back(admin):
    customer, storage, order, run, five, one = criteria_lot()
    # the movement is reversed by its source, never from the tank movements
    direct = post(admin, f"/api/v1/tank-movements/{run.tank_movement_id}/reverse/", {"reason": "Storno diretto del movimento"})
    assert direct.status_code == 409 and (direct.json()["code"], direct.json()["action"]) == ("use_source_action", "reverse_bottling")
    assert post(admin, f"/api/v1/bottling/runs/{run.id}/reverse/", {"reason": "breve"}).json()["code"] == "reason_required"
    answer = post(admin, f"/api/v1/bottling/runs/{run.id}/reverse/", {"reason": "Confezioni contate due volte"})
    assert answer.status_code == 200, answer.content
    assert answer.json()["run"]["reversed_at"] is not None and answer.json()["run"]["reversible"] is False
    assert str(stock.balance(storage, owner=customer)) == "500.00"
    reversal = TM.objects.get(reverses=run.tank_movement)
    assert reversal.kind == "reversal" and reversal.kg == D("137.40")
    again = post(admin, f"/api/v1/bottling/runs/{run.id}/reverse/", {"reason": "Confezioni contate due volte"})
    assert again.status_code == 409 and again.json()["code"] == "already_reversed"
    # the number is never reused
    lot = run.lot_number
    new_run, _warnings = bottle_run(order, storage, "137.40", [(five, 30)])
    assert new_run.lot_number == lot + 1
    event = AuditEvent.objects.get(event_type="bottling.run_reversed")
    assert event.actor == admin.user and event.payload["reason"] == "Confezioni contate due volte"


def test_p09_a_tl_with_an_issued_ddt_is_not_reversed(admin):
    mill_data()
    customer, storage, order, run, five, one = criteria_lot()
    ddt(customer, [(run, five, 1)])
    refused = post(admin, f"/api/v1/bottling/runs/{run.id}/reverse/", {"reason": "Confezioni contate due volte"})
    assert refused.status_code == 409 and refused.json()["code"] == "lot_has_ddt"
    assert str(stock.balance(storage, owner=customer)) == "362.60"


@pytest.mark.parametrize(("policy", "role", "allowed"), [
    ("admins", R.ROLE_OFFICE, False), ("admins", R.ROLE_ADMIN, True), ("staff", R.ROLE_OFFICE, True), ("staff", R.ROLE_TABLET, False),
])
def test_the_reversal_follows_the_stock_adjustment_roles(client, policy, role, allowed):
    AdminPolicyFactory(stock_adjustment_roles=policy)
    _customer, _storage, _order, run, _five, _one = criteria_lot()
    login(client, role)
    answer = post(client, f"/api/v1/bottling/runs/{run.id}/reverse/", {"reason": "Confezioni contate due volte"})
    assert answer.status_code == (200 if allowed else 403)


# --- ADM3-P11: hooks -------------------------------------------------------------------------------


def test_p11_the_sian_hooks_of_the_tl_are_called_once_in_the_transaction(office, monkeypatch, django_capture_on_commit_callbacks):
    calls = []
    monkeypatch.setattr(sian_hooks, "on_bottling_run", lambda run, *, actor: calls.append(("run", run.lot_code, run.tank_movement_id, actor)))
    monkeypatch.setattr(sian_hooks, "on_bottling_run_reversed",
                        lambda run, *, actor: calls.append(("reversed", run.lot_code, run.reversed_at is not None, actor)))
    customer = CustomerFactory()
    storage = deposit(customer)
    five = can()
    order = request(customer, [(five, 30)])
    with django_capture_on_commit_callbacks(execute=False) as callbacks:
        answer = post(office, f"{TL_ORDERS}{order.id}/runs/", _run_body(storage, [(five, 30)]))
    run = BottlingRun.objects.get()
    assert calls == [("run", answer.json()["lot_code"], run.tank_movement_id, office.user)]
    assert callbacks  # bottling.updated and stock.updated wait for the commit
    AdminPolicyFactory(stock_adjustment_roles="staff")
    post(office, f"/api/v1/bottling/runs/{run.id}/reverse/", {"reason": "Confezioni contate due volte"})
    assert calls[1] == ("reversed", run.lot_code, True, office.user) and len(calls) == 2


def test_a_refused_tl_calls_no_hook(office, monkeypatch):
    calls = []
    monkeypatch.setattr(sian_hooks, "on_bottling_run", lambda run, *, actor: calls.append(run))
    customer = CustomerFactory()
    storage = deposit(customer, "10.00")
    five = can()
    order = request(customer, [(five, 30)])
    assert post(office, f"{TL_ORDERS}{order.id}/runs/", _run_body(storage, [(five, 30)])).status_code == 409
    assert calls == []


def test_the_staff_event_carries_ids_only(office, monkeypatch):
    published = []
    # ``actor`` is the author (a User, sent as actor_id): the SIAN hook of the TL passes it
    monkeypatch.setattr("oilmill.services.staff_alerts.publish",
                        lambda event, actor=None, **ids: published.append((event, ids)))
    customer = CustomerFactory(full_name="Vincenzina Lopopolo")
    storage = deposit(customer)
    five = can()
    order = request(customer, [(five, 30)])
    post(office, f"{TL_ORDERS}{order.id}/runs/", _run_body(storage, [(five, 30)]))
    events = [ids for event, ids in published if event == "bottling.updated"]
    assert events and all(set(ids) <= {"order_id", "run_id", "note_id", "order_ids", "format_id"} for ids in events)
    assert "Lopopolo" not in json.dumps(published)


# --- lots, lists, idempotency ------------------------------------------------------------------------


def test_the_lots_list_shows_the_balance_per_format_and_filters_the_open_ones(office):
    mill_data()
    customer, storage, order, run, five, one = criteria_lot()
    ddt(customer, [(run, five, 29), (run, one, 5)])
    other_customer, _s, _o, open_run, _f, _b = criteria_lot()
    every = office.get(f"/api/v1/bottling/lots/?customer_id={customer.id}").json()
    assert every["count"] == 1 and every["results"][0]["residual_liters"] == "0.00" and every["results"][0]["open"] is False
    opened = office.get("/api/v1/bottling/lots/?open=1").json()["results"]
    assert [lot["id"] for lot in opened] == [open_run.id]
    assert [(line["units"], line["available_units"]) for line in opened[0]["lines"]] == [(29, 29), (5, 5)]
    assert office.get("/api/v1/bottling/lots/?customer_id=abc").status_code == 400


def _queries(client, url):
    with CaptureQueriesContext(connection) as queries:
        answer = client.get(url)
    assert answer.status_code == 200, answer.content
    return len(queries), answer.json()["count"]


def test_the_list_of_requests_runs_the_same_queries_with_1_and_20_rows(office):
    five, one = can(), bottle()

    def add(count):
        for _ in range(count):
            customer = CustomerFactory()
            storage = deposit(customer)
            order = request(customer, [(five, 30), (one, 2)])
            bottle_run(order, storage, "9.16", [(five, 2)])

    add(1)
    single, count = _queries(office, f"{TL_ORDERS}?page_size=50")
    add(19)
    many, more = _queries(office, f"{TL_ORDERS}?page_size=50")
    assert (count, more) == (1, 20) and single == many


def test_the_list_of_lots_runs_the_same_queries_with_1_and_20_rows(office):
    five = can()

    def add(count):
        for _ in range(count):
            customer = CustomerFactory()
            storage = deposit(customer)
            bottle_run(request(customer, [(five, 2)]), storage, "9.16", [(five, 2)])

    add(1)
    single, count = _queries(office, "/api/v1/bottling/lots/?open=1&page_size=50")
    add(19)
    many, more = _queries(office, "/api/v1/bottling/lots/?open=1&page_size=50")
    assert (count, more) == (1, 20) and single == many


def test_an_idempotent_tl_is_recorded_once_and_the_stored_answer_has_no_name(office):
    customer = CustomerFactory(full_name="Filomena Scaramuzzi")
    storage = deposit(customer)
    five = can()
    order = request(customer, [(five, 30)])
    key = {"HTTP_IDEMPOTENCY_KEY": "0b6a3a28-6a5f-4c1e-9d2b-7b3e0c9f1a42"}
    body = {**_run_body(storage, [(five, 30)]), "notes": "Per Filomena"}
    first = post(office, f"{TL_ORDERS}{order.id}/runs/", body, **key)
    second = post(office, f"{TL_ORDERS}{order.id}/runs/", body, **key)
    assert (first.status_code, second.status_code) == (201, 201) and second["Idempotent-Replayed"] == "true"
    assert BottlingRun.objects.count() == 1 and first.json()["lot_code"] == second.json()["lot_code"]
    stored = json.dumps(IdempotencyKey.objects.get().response_body)
    assert "Scaramuzzi" not in stored and "Filomena" not in stored


# --- ADM3-P12: roles ------------------------------------------------------------------------------


@pytest.mark.parametrize("role", ROLES + (None,))
def test_p12_the_bottling_endpoints_by_role(client, role):
    customer = CustomerFactory()
    storage = deposit(customer)
    five = can()
    order = request(customer, [(five, 30)])
    login(client, role)
    staff = role in STAFF
    admins = role in ADMINS
    assert client.get(FORMATS).status_code == (200 if staff else 403)
    created = post(client, FORMATS, {"code": f"F{role or 'anon'}"[:16].upper(), "name": "Bottiglia", "kind": "bottle", "capacity_liters": "0.5"})
    assert created.status_code == (201 if admins else 403)
    assert patch(client, f"{FORMATS}{five.id}/", {"name": "Latta"}).status_code == (200 if admins else 403)
    assert client.get(TL_ORDERS).status_code == (200 if staff else 403)
    new = post(client, TL_ORDERS, {"customer_id": customer.id, "lines": [{"format_id": five.id, "quantity": 1}]})
    assert new.status_code == (201 if staff else 403)
    assert client.get(f"{TL_ORDERS}{order.id}/").status_code == (200 if staff else 403)
    assert patch(client, f"{TL_ORDERS}{order.id}/", {"notes": "x"}).status_code == (200 if staff else 403)
    tl = post(client, f"{TL_ORDERS}{order.id}/runs/", {**_run_body(storage, [(five, 2)]), "bulk_kg": "9.16"})
    assert tl.status_code == (201 if staff else 403)
    assert client.get("/api/v1/bottling/lots/").status_code == (200 if staff else 403)
    assert post(client, f"{TL_ORDERS}{order.id}/close/").status_code == (409 if staff else 403)
    assert post(client, f"{TL_ORDERS}{order.id}/cancel/", {"reason": "Il cliente ha cambiato idea"}).status_code == (409 if staff else 403)
    if staff:
        run = BottlingRun.objects.get()
        sign = client.get(f"/api/v1/bottling/runs/{run.id}/sign/")
        assert sign.status_code == 409 and sign.json()["code"] == "sign_not_required"
    else:
        assert client.get("/api/v1/bottling/runs/1/sign/").status_code == 403
    assert put(client, f"{TL_ORDERS}{order.id}/", {}).status_code == (405 if staff else 403)
