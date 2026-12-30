"""ADM-3, bottling on request: formats, the policy section, requests, the TL with its unique lot,
its reversal and the balance of the lots (docs/specs/amministrazione-sian-pacchetti.md §8.3,
§8.4, §8.6: ADM3-P01...P05, P09, P11, P12; domain opinion amministrazione-parere-ondata-f.md
§1: ADM3-P13...P15, P18; the fix round of wave F: M1 the vocabulary, M2 the DOP/IGP lots, M3 no
TL1 of a DOP/IGP lot, M4 the TL2, M5 the oil awaiting classification confirmed, the TL without
litres, the lot length). The DDT: test_delivery_notes.py; the PDFs: test_ddt_pdf.py."""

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
    PackagingFormat,
    TankMovement,
)
from oilmill.services import bottling, sian_hooks, stock
from oilmill.tests.bottling_helpers import (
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
    certified_deposit,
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
from oilmill.tests.factories import (
    AdminPolicyFactory,
    CustomerFactory,
    PackagingFormatFactory,
    UserFactory,
    WeighingFactory,
)
from oilmill.tests.stock_helpers import t0b

pytestmark = pytest.mark.django_db
TM = TankMovement


@pytest.fixture
def office(client):
    return login(client, R.ROLE_OFFICE)


@pytest.fixture
def admin(client):
    return login(client, R.ROLE_ADMIN)


def _run_body(storage, lines, **fields):
    return {"tank_id": storage.id, "bulk_kg": "137.40", "category": "evo",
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
    assert (taken.status_code, taken.json()["code"], taken.json()["field"]) == (409, "code_taken", "code")
    other = post(admin, FORMATS, {"code": "B1", "name": "N", "kind": "can", "capacity_liters": "1"}).json()
    renamed = patch(admin, f"{FORMATS}{other['id']}/", {"code": "A1"})
    assert (renamed.status_code, renamed.json()["code"]) == (409, "code_taken")
    assert PackagingFormat.objects.get(pk=other["id"]).code == "B1"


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
    assert answer["sian_reg_days"] == 6 and answer["not_packageable_categories"] == ["lampante"]
    assert answer["categories"] == ["evo", "virgin", "lampante", "pending"] and answer["confirm_categories"] == ["pending"]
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


def test_the_decimals_of_the_bottling_policy_stop_at_their_bounds(admin):
    for field, value in (("packaged_max_liters", "0.00"), ("packaged_max_liters_catering", "1000.00"),
                         ("bottling_density_min", "0.0000"), ("bottling_density_max", "10.0000")):
        refused = patch(admin, POLICY, {field: value})
        assert refused.status_code == 400 and list(refused.json()["errors"]) == [field], (field, value)
    saved = patch(admin, POLICY, {"packaged_max_liters": "0.01", "packaged_max_liters_catering": "999.99",
                                  "bottling_density_max": "9.9999"})
    assert saved.status_code == 200, saved.content
    assert (saved.json()["packaged_max_liters"], saved.json()["packaged_max_liters_catering"], saved.json()["bottling_density_max"]) == (
        "0.01", "999.99", "9.9999")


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
    assert not BottlingRun.objects.exists()


@pytest.mark.parametrize("category", ["olive_oil", "pomace_oil", "unknown", "extra virgin"])
def test_m1_a_category_no_milling_produces_is_refused(office, category):
    # olive oil and olive-pomace oil come from a refinery (guida v6 pp. 69, 78, 81), never a milling
    customer = CustomerFactory()
    storage = deposit(customer)
    five = can()
    order = request(customer, [(five, 30)])
    refused = post(office, f"{TL_ORDERS}{order.id}/runs/", {**_run_body(storage, [(five, 30)]), "category": category})
    assert refused.status_code == 409 and refused.json()["code"] == "category_not_from_milling", refused.content
    assert refused.json()["categories"] == ["evo", "pending", "virgin"]
    assert not BottlingRun.objects.exists() and not TM.objects.filter(kind="bottling_unload").exists()
    assert str(stock.balance(storage, owner=customer)) == "500.00"


def test_m1_the_lot_stores_the_code_of_the_shared_vocabulary(office):
    customer = CustomerFactory()
    storage = deposit(customer)
    five = can()
    order = request(customer, [(five, 30)])
    virgin = post(office, f"{TL_ORDERS}{order.id}/runs/", {**_run_body(storage, [(five, 2)]), "bulk_kg": "9.16", "category": "virgin"})
    assert virgin.status_code == 201 and virgin.json()["run"]["category"] == "virgin" and virgin.json()["warnings"] == []
    # an old name of the package reads as its code, and the code is what is stored
    old = post(office, f"{TL_ORDERS}{order.id}/runs/", {**_run_body(storage, [(five, 2)]), "bulk_kg": "9.16", "category": "extra_virgin"})
    assert old.status_code == 201 and old.json()["run"]["category"] == "evo"
    assert old.json()["run"]["designation"] == "Olio extra vergine di oliva"
    assert sorted(BottlingRun.objects.values_list("category", flat=True)) == ["evo", "virgin"]


def test_m5_oil_awaiting_classification_is_packaged_only_once_confirmed(office):
    customer = CustomerFactory()
    storage = deposit(customer)
    five = can()
    order = request(customer, [(five, 30)])
    lots_before(3)
    asked = post(office, f"{TL_ORDERS}{order.id}/runs/", {**_run_body(storage, [(five, 30)]), "category": "pending"})
    assert asked.status_code == 409 and asked.json()["code"] == "confirmation_required"
    assert asked.json()["warnings"] == [{"code": "tl_unclassified", "severity": "warning", "category": "pending"}]
    assert not BottlingRun.objects.exists() and Counter.objects.get(key=bottling.lot_key(timezone.localdate().year)).value == 3
    # another code acknowledged does not confirm it; the old name asks the same
    other = post(office, f"{TL_ORDERS}{order.id}/runs/", {**_run_body(storage, [(five, 30)]), "category": "unclassified",
                                                          "acknowledge": ["density_out_of_range"]})
    assert other.status_code == 409 and other.json()["code"] == "confirmation_required"
    confirmed = post(office, f"{TL_ORDERS}{order.id}/runs/", {**_run_body(storage, [(five, 30)]), "category": "pending",
                                                              "acknowledge": ["tl_unclassified"]})
    assert confirmed.status_code == 201, confirmed.content
    assert [w["code"] for w in confirmed.json()["warnings"]] == ["tl_unclassified"]
    run = BottlingRun.objects.get()
    assert (run.category, run.lot_number) == ("pending", 4)
    assert confirmed.json()["run"]["designation"] == "Olio in attesa di classificazione"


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
    assert future.status_code == 400 and future.json()["code"] == "date_in_future"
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


def test_the_default_origin_of_the_rules_takes_the_checks_of_an_origin_sent(office):
    customer = CustomerFactory()
    storage = certified_deposit(customer)
    plain = deposit(customer)
    five = can()
    order = request(customer, [(five, 8)])
    AdminPolicy.objects.filter(pk=AdminPolicy.get_current().pk).update(sian_default_origin_code="13")
    refused = post(office, f"{TL_ORDERS}{order.id}/runs/", {**_run_body(plain, [(five, 2)]), "bulk_kg": "9.16"})
    assert (refused.status_code, refused.json().get("code"), refused.json().get("field"), refused.json().get("default_origin_code")) == (
        400, "origin_required", "origin_code", "13")
    assert refused.json()["detail"] == "Indica l'origine: quella predefinita è DOP/IGP e questa botte non lo è."
    assert not BottlingRun.objects.exists()
    dop = post(office, f"{TL_ORDERS}{order.id}/runs/", {**_run_body(storage, [(five, 2)]), "bulk_kg": "9.16"})
    assert (dop.status_code, dop.json()["run"]["origin_code"]) == (201, "13")
    AdminPolicy.objects.filter(pk=AdminPolicy.get_current().pk).update(sian_default_origin_code="3")
    italian = post(office, f"{TL_ORDERS}{order.id}/runs/", {**_run_body(plain, [(five, 2)]), "bulk_kg": "9.16"})
    assert (italian.status_code, italian.json()["run"]["origin_code"]) == (201, "3")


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
    # the signature of staff_alerts.publish: the actor is a keyword of its own (sent as actor_id,
    # never as the user), so the SIAN hooks' sian.updated with actor=<User> is captured as ids too
    monkeypatch.setattr("oilmill.services.staff_alerts.publish", lambda event, *, actor=None, **ids: published.append((event, ids)))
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


# --- fix round of wave F: M2, M3 (DOP/IGP lots) ---------------------------------------------------------


def test_m2_a_dop_lot_has_the_origin_13_with_its_denomination_never_the_default_1(office):
    AdminPolicyFactory(sian_default_origin_code="1")
    customer = CustomerFactory()
    storage = certified_deposit(customer, name="Terra di Bari")
    five = can()
    order = request(customer, [(five, 4)])
    answer = post(office, f"{TL_ORDERS}{order.id}/runs/", {**_run_body(storage, [(five, 4)]), "bulk_kg": "18.32"})
    assert answer.status_code == 201, answer.content
    run = answer.json()["run"]
    assert (run["certification"], run["certification_name"], run["origin_code"]) == ("dop", "Terra di Bari", "13")
    assert run["designation"] == "Olio extra vergine di oliva, atto a divenire DOP/IGP Terra di Bari"
    assert run["origin_label"] == "atto a divenire DOP/IGP (Italia), Terra di Bari"
    stored = BottlingRun.objects.get()
    assert (stored.origin_code, stored.certification_name) == ("13", "Terra di Bari")
    event = AuditEvent.objects.get(event_type="bottling.run_recorded")
    assert (event.payload["origin_code"], event.payload["certification_name"]) == ("13", "Terra di Bari")


def test_m2_the_origin_of_a_dop_lot_is_13_and_a_dop_origin_needs_a_dop_lot(office):
    customer = CustomerFactory()
    storage = certified_deposit(customer)
    plain = deposit(customer)
    five = can()
    order = request(customer, [(five, 8)])
    lots_before(5)
    italy = post(office, f"{TL_ORDERS}{order.id}/runs/", {**_run_body(storage, [(five, 4)]), "bulk_kg": "18.32", "origin_code": "1"})
    assert italy.status_code == 400 and (italy.json()["code"], italy.json()["expected"]) == ("invalid_origin_code", "13")
    for code in ("12", "13", "14"):
        refused = post(office, f"{TL_ORDERS}{order.id}/runs/", {**_run_body(plain, [(five, 4)]), "bulk_kg": "18.32", "origin_code": code})
        assert refused.status_code == 400 and refused.json()["code"] == "invalid_origin_code", code
    # nothing recorded, no lot number consumed
    assert not BottlingRun.objects.exists() and Counter.objects.get(key=bottling.lot_key(timezone.localdate().year)).value == 5
    explicit = post(office, f"{TL_ORDERS}{order.id}/runs/", {**_run_body(storage, [(five, 4)]), "bulk_kg": "18.32", "origin_code": "13"})
    assert explicit.status_code == 201 and explicit.json()["run"]["origin_code"] == "13"
    other = post(office, f"{TL_ORDERS}{order.id}/runs/", {**_run_body(plain, [(five, 4)]), "bulk_kg": "18.32", "origin_code": "3"})
    assert other.status_code == 201 and (other.json()["run"]["origin_code"], other.json()["run"]["certification_name"]) == ("3", "")


def test_m2_a_tank_of_mixed_dop_and_plain_oil_gives_a_plain_lot_with_the_default_origin(office):
    AdminPolicyFactory(mixed_origin_tank_policy="warn")
    customer = CustomerFactory()
    storage = certified_deposit(customer)
    t0b(storage, customer=customer, weighings=[WeighingFactory(customer=customer)])
    five = can()
    order = request(customer, [(five, 8)])
    answer = post(office, f"{TL_ORDERS}{order.id}/runs/", {**_run_body(storage, [(five, 8)]), "bulk_kg": "37.00", "labelled": False})
    assert answer.status_code == 201, answer.content
    run = answer.json()["run"]
    assert (run["certification"], run["certification_name"], run["origin_code"], run["operation"]) == ("", "", "1", "TL1")


@pytest.mark.parametrize("default_labelled", [True, False])
def test_m3_a_dop_lot_is_never_packaged_without_its_label(office, default_labelled):
    AdminPolicyFactory(bottling_default_labelled=default_labelled)
    customer = CustomerFactory()
    storage = certified_deposit(customer, certification="igp", name="Olio di Puglia")
    five = can()
    order = request(customer, [(five, 4)])
    lots_before(2)
    body = {**_run_body(storage, [(five, 4)]), "bulk_kg": "18.32"}
    if default_labelled:
        body["labelled"] = False  # chosen; otherwise the policy's default TL1
    refused = post(office, f"{TL_ORDERS}{order.id}/runs/", body)
    assert refused.status_code == 409 and refused.json()["code"] == "tl1_not_allowed_dop"
    assert refused.json()["certification"] == "igp"
    assert not BottlingRun.objects.exists() and not TM.objects.filter(kind="bottling_unload").exists()
    assert Counter.objects.get(key=bottling.lot_key(timezone.localdate().year)).value == 2
    labelled = post(office, f"{TL_ORDERS}{order.id}/runs/", {**body, "labelled": True})
    assert labelled.status_code == 201 and labelled.json()["run"]["operation"] == "TL"


# --- the TL without litres, the lot length ------------------------------------------------------------


def test_a_tl_whose_litres_round_to_zero_is_a_400_not_a_crash(office):
    customer = CustomerFactory()
    storage = deposit(customer)
    tiny = PackagingFormatFactory(code="MINI", capacity_liters=D("0.001"))  # a capacity of before the 0.01 L minimum
    order = request(customer, [(can(), 1)])
    answer = post(office, f"{TL_ORDERS}{order.id}/runs/", {**_run_body(storage, [(tiny, 1)]), "bulk_kg": "0.01"})
    assert answer.status_code == 400 and (answer.json()["code"], answer.json()["field"]) == ("invalid_quantity", "lines")
    assert not BottlingRun.objects.exists()


def test_a_format_holds_at_least_a_hundredth_of_a_litre(admin):
    small = post(admin, FORMATS, {"code": "MIN5", "name": "Mignon", "kind": "bottle", "capacity_liters": "0.005"})
    assert small.status_code == 400 and (small.json()["code"], small.json()["field"]) == ("invalid_quantity", "capacity_liters")
    fmt = post(admin, FORMATS, {"code": "MIN10", "name": "Mignon", "kind": "bottle", "capacity_liters": "0.010"})
    assert fmt.status_code == 201 and fmt.json()["capacity_liters"] == "0.010"
    resized = patch(admin, f"{FORMATS}{fmt.json()['id']}/", {"capacity_liters": "0.009"})
    assert resized.status_code == 400 and resized.json()["code"] == "invalid_quantity"


def test_the_lot_is_at_most_20_characters_also_at_the_tl(office):
    # the format renders 19 characters with 4 digits; the 100000th lot would be 21
    AdminPolicyFactory(lot_format="L{yyyy}-ABCDEFGH-{n}")
    customer = CustomerFactory()
    storage = deposit(customer)
    five = can()
    order = request(customer, [(five, 2)])
    lots_before(99_999)
    refused = post(office, f"{TL_ORDERS}{order.id}/runs/", {**_run_body(storage, [(five, 2)]), "bulk_kg": "9.16"})
    assert refused.status_code == 409 and refused.json()["code"] == "invalid_lot_format"
    assert refused.json()["lot_code"] == f"L{timezone.localdate().year}-ABCDEFGH-100000"
    assert not BottlingRun.objects.exists() and Counter.objects.get(key=bottling.lot_key(timezone.localdate().year)).value == 99_999


# --- M4: the TL2 of a TL1 lot ----------------------------------------------------------------------------

LABELLED = "/api/v1/bottling/runs/{}/labelled/"


def _tl1(**options):
    return criteria_lot(labelled=False, **options)


def test_m4_a_tl1_lot_is_labelled_later_and_its_sign_is_no_longer_due(office, monkeypatch, django_capture_on_commit_callbacks):
    calls = []
    monkeypatch.setattr(sian_hooks, "on_bottling_labelled",
                        lambda run, *, actor: calls.append((run.id, run.labelled_at is not None, actor)))
    customer, storage, order, run, five, one = _tl1()
    assert office.get(f"/api/v1/bottling/runs/{run.id}/sign/").status_code == 200
    with django_capture_on_commit_callbacks(execute=False) as callbacks:
        answer = post(office, LABELLED.format(run.id), {})
    assert answer.status_code == 200, answer.content
    body = answer.json()["run"]
    assert body["operation"] == "TL1" and body["labelled"] is False
    assert body["labelled_at"] is not None and body["labelled_by"] == office.user.username
    assert (body["sign_available"], body["labellable"]) == (False, False)
    assert answer.json()["warnings"] == [] and callbacks
    assert calls == [(run.id, True, office.user)]
    run.refresh_from_db()
    assert run.labelled_by == office.user and timezone.localtime(run.labelled_at).date() == timezone.localdate()
    sign = office.get(f"/api/v1/bottling/runs/{run.id}/sign/")
    assert sign.status_code == 409 and sign.json()["code"] == "sign_not_required"
    event = AuditEvent.objects.get(event_type="bottling.run_labelled")
    assert event.actor == office.user and event.target_id == str(run.id)
    assert (event.payload["lot_code"], event.payload["labelled_on"], event.payload["late"]) == (run.lot_code, timezone.localdate().isoformat(), False)
    assert customer.full_name not in json.dumps([event.payload, event.before, event.after])
    again = post(office, LABELLED.format(run.id), {})
    assert again.status_code == 409 and again.json()["code"] == "already_labelled" and len(calls) == 1


def test_m4_the_date_of_the_labelling_is_never_future_nor_before_the_tl_and_late_needs_a_reason(office):
    customer, storage, order, run, five, one = _tl1(performed_at=timezone.localdate() - timedelta(days=10),
                                                    reason="Registrazione dimenticata in ufficio")
    url = LABELLED.format(run.id)
    tomorrow = (timezone.localdate() + timedelta(days=1)).isoformat()
    future = post(office, url, {"labelled_on": tomorrow})
    assert future.status_code == 400 and (future.json()["code"], future.json()["field"]) == ("date_in_future", "labelled_on")
    before = post(office, url, {"labelled_on": (timezone.localdate() - timedelta(days=11)).isoformat(), "reason": "Etichette applicate in ritardo"})
    assert before.status_code == 400 and before.json()["code"] == "invalid_date" and before.json()["not_before"] == run.performed_on.isoformat()
    late_day = (timezone.localdate() - timedelta(days=8)).isoformat()
    late = post(office, url, {"labelled_on": late_day})
    assert late.status_code == 400 and (late.json()["code"], late.json()["field"]) == ("late_reason_required", "reason")
    assert post(office, url, {"labelled_on": "25/11/2026"}).json()["code"] == "invalid_date"
    run.refresh_from_db()
    assert run.labelled_at is None
    done = post(office, url, {"labelled_on": late_day, "reason": "Etichette applicate in ritardo"})
    assert done.status_code == 200, done.content
    assert done.json()["warnings"] == [{"code": "late_registration", "severity": "info", "days": 8, "term_days": 6}]
    run.refresh_from_db()
    assert timezone.localtime(run.labelled_at).date().isoformat() == late_day
    event = AuditEvent.objects.get(event_type="bottling.run_labelled")
    assert (event.payload["late"], event.payload["reason"]) == (True, "Etichette applicate in ritardo")


def test_m4_the_labelling_of_the_tl_day_never_precedes_the_tl(office):
    customer, storage, order, run, five, one = _tl1(performed_at=timezone.localdate() - timedelta(days=2))
    answer = post(office, LABELLED.format(run.id), {"labelled_on": run.performed_on.isoformat()})
    assert answer.status_code == 200, answer.content
    run.refresh_from_db()
    assert run.labelled_at >= run.performed_at and timezone.localtime(run.labelled_at).date() == run.performed_on


def test_m4_only_a_live_tl1_with_units_at_the_mill_is_labelled(admin):
    mill_data()
    _c, _s, _o, labelled, _f, _b = criteria_lot()
    refused = post(admin, LABELLED.format(labelled.id), {})
    assert refused.status_code == 409 and refused.json()["code"] == "already_labelled"
    _c, _s, _o, gone, _f, _b = _tl1()
    bottling.reverse_run(gone.id, reason="Confezioni contate due volte", actor=admin.user)
    reversed_lot = post(admin, LABELLED.format(gone.id), {})
    assert reversed_lot.status_code == 409 and reversed_lot.json()["code"] == "lot_reversed"
    customer, _s, _o, returned, five, one = _tl1()
    ddt(customer, [(returned, five, 29), (returned, one, 5)])
    delivered = post(admin, LABELLED.format(returned.id), {})
    assert delivered.status_code == 409 and delivered.json()["code"] == "lot_delivered"
    assert admin.get(f"/api/v1/bottling/lots/?order_id={returned.order_id}").json()["results"][0]["labellable"] is False
    assert post(admin, LABELLED.format(999999), {}).status_code == 404
    assert not BottlingRun.objects.filter(labelled_at__isnull=False).exists()
    assert not AuditEvent.objects.filter(event_type="bottling.run_labelled").exists()


def test_the_sign_of_a_tl1_given_back_in_full_is_no_longer_available(admin):
    mill_data()
    customer, _s, _o, returned, five, one = _tl1()
    lots = f"/api/v1/bottling/lots/?order_id={returned.order_id}"
    assert admin.get(lots).json()["results"][0]["sign_available"] is True
    ddt(customer, [(returned, five, 28), (returned, one, 5)])
    assert admin.get(lots).json()["results"][0]["sign_available"] is True  # one can still at the mill
    ddt(customer, [(returned, five, 1)])
    assert admin.get(lots).json()["results"][0]["sign_available"] is False


def test_m4_an_idempotent_labelling_is_recorded_once(office, monkeypatch):
    calls = []
    monkeypatch.setattr(sian_hooks, "on_bottling_labelled", lambda run, *, actor: calls.append(run.id))
    customer, storage, order, run, five, one = _tl1(customer=CustomerFactory(full_name="Assunta Lorusso"))
    key = {"HTTP_IDEMPOTENCY_KEY": "5f0c2e1a-7b3d-4c8e-9a6f-1d2e3f4a5b6c"}
    first = post(office, LABELLED.format(run.id), {}, **key)
    second = post(office, LABELLED.format(run.id), {}, **key)
    assert (first.status_code, second.status_code) == (200, 200) and second["Idempotent-Replayed"] == "true"
    assert calls == [run.id] and AuditEvent.objects.filter(event_type="bottling.run_labelled").count() == 1
    assert "Lorusso" not in json.dumps(IdempotencyKey.objects.get().response_body)


@pytest.mark.parametrize("role", ROLES + (None,))
def test_m4_the_labelling_by_role(client, role):
    _customer, _storage, _order, run, _five, _one = _tl1()
    login(client, role)
    answer = post(client, LABELLED.format(run.id), {})
    assert answer.status_code == (200 if role in STAFF else 403)
    run.refresh_from_db()
    assert (run.labelled_at is not None) == (role in STAFF)


# --- the classification of the oil of the lots "in attesa" ----------------------------------------


def _pending_mill_lot(storage, fmt=None, *, days_ago, actor=None):
    from oilmill.tests.label_helpers import mill_lot

    run, _warnings, fmt = mill_lot(storage, kg="6.87", units=10, fmt=fmt, category="pending", acknowledge=["tl_unclassified"],
                                   performed_at=timezone.now() - timedelta(days=days_ago), actor=actor)
    return run, fmt


def test_the_classification_of_a_tank_gives_its_category_to_the_lots_bottled_from_its_oil(django_capture_on_commit_callbacks,
                                                                                       monkeypatch):
    from oilmill.services import finished_goods
    from oilmill.tests.label_helpers import mill_oil

    published = []
    monkeypatch.setattr("oilmill.services.staff_alerts.realtime.publish_after_commit",
                        lambda group, payload, **kwargs: published.append(payload))
    storage = mill_oil(category="pending", days=30)
    before_load, fmt = _pending_mill_lot(storage, days_ago=3)
    mill_oil("200.00", storage, days=2, category="pending")  # other oil: the analysis is of the blend after it
    after_load, _fmt = _pending_mill_lot(storage, fmt, days_ago=1)
    reversed_lot, _fmt = _pending_mill_lot(storage, fmt, days_ago=1)
    bottling.reverse_run(reversed_lot.id, reason="Lotto registrato due volte", actor=UserFactory(role=R.ROLE_ADMIN))
    elsewhere, _fmt = _pending_mill_lot(mill_oil(category="pending", days=30), fmt, days_ago=1)
    admin = UserFactory(role=R.ROLE_ADMIN)
    today = timezone.localdate()
    assert bottling.reclassify_pending_lots(storage, "evo", actor=admin, classified_at=today, owner=CustomerFactory()) == []
    assert bottling.reclassify_pending_lots(storage, "pending", actor=admin, classified_at=today) == []
    with django_capture_on_commit_callbacks(execute=True):
        assert bottling.reclassify_pending_lots(storage, "evo", actor=admin, classified_at=timezone.now()) == [after_load.id]
    categories = dict(BottlingRun.objects.values_list("id", "category"))
    assert (categories[before_load.id], categories[after_load.id], categories[reversed_lot.id], categories[elsewhere.id]) == (
        "pending", "evo", "pending", "pending")
    event = AuditEvent.objects.get(event_type="bottling.lot_reclassified")
    assert (event.actor_id, event.payload) == (admin.id, {
        "run_id": after_load.id, "lot_code": after_load.lot_code, "tank_id": storage.id, "category_from": "pending",
        "category_to": "evo", "classified_on": today.isoformat()})
    assert [payload for payload in published if payload.get("run_ids")] == [
        {"event": "bottling.updated", "run_ids": [after_load.id], "actor_id": admin.id}]
    # the lot classified is sold again
    gift, _warnings = finished_goods.record_movement(after_load, fmt, kind="gift", units=1, occurred_at=None, actor=admin)
    assert gift.kind == "gift"
    assert bottling.reclassify_pending_lots(storage, "virgin", actor=admin, classified_at=today) == []
