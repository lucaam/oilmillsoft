"""ADM-3, delivery notes (DDT): issue, lot balances and the closing of the requests, void, bulk
lines, dates and numbers per year (docs/specs/amministrazione-sian-pacchetti.md §8.3, §8.4,
§8.6: ADM3-P06, P07, P08, P11, P12; domain opinion amministrazione-parere-ondata-f.md §1,
decisions 6-8: ADM3-P16; the fix round of wave F: the default causale, the bulk line not before
its withdrawal, the plant address, the DOP/IGP designation, no-store and the stored answer
without the sender, the withdrawal in an issued DDT never reversed). The PDF: test_ddt_pdf.py."""

import json
import threading
from datetime import datetime, timedelta

import pytest
from django.db import close_old_connections, connection
from django.test import Client
from django.test.utils import CaptureQueriesContext
from django.utils import timezone

from oilmill.models import AuditEvent, BottlingOrder, Counter, DeliveryNote, IdempotencyKey, TankMovement
from oilmill.services import bottling, delivery_notes, sian_hooks, stock
from oilmill.tests.bottling_helpers import (
    ADMINS,
    DDT,
    ROLES,
    STAFF,
    TL_ORDERS,
    D,
    R,
    bottle_run,
    can,
    certified_deposit,
    criteria_lot,
    ddt,
    deposit,
    login,
    mill_data,
    patch,
    post,
    put,
    request,
)
from oilmill.tests.factories import AdminPolicyFactory, CustomerFactory, UserFactory

pytestmark = pytest.mark.django_db


@pytest.fixture(autouse=True)
def legal_data():
    return mill_data()


@pytest.fixture
def office(client):
    return login(client, R.ROLE_OFFICE)


@pytest.fixture
def admin(client):
    return login(client, R.ROLE_ADMIN)


def _body(customer, lines, **fields):
    return {"customer_id": customer.id, "lines": [
        {"kind": "packaged", "run_id": run.id, "format_id": fmt.id, "units": units} for run, fmt, units in lines
    ], **fields}


def _order(order):
    return BottlingOrder.objects.get(pk=order.pk)


def _withdrawal(customer, storage, kg="10.00"):
    movement, _warnings = stock.withdraw(customer=customer, tank=storage, kg=D(kg), actor=None)
    return movement


# --- ADM3-P06: balance and closing ---------------------------------------------------------------


def test_p06_a_ddt_of_the_whole_lot_zeroes_it_and_closes_the_request(office):
    customer, storage, order, run, five, one = criteria_lot(cans=30, bottles=0)
    Counter.objects.create(key=delivery_notes.key(timezone.localdate().year), value=11)
    answer = post(office, DDT, _body(customer, [(run, five, 30)]))
    assert answer.status_code == 201, answer.content
    body = answer.json()
    note = body["note"]
    year = timezone.localdate().year
    assert (note["number"], note["year"], note["label"]) == (12, year, f"12/{year}")
    assert (note["total_liters"], note["total_units"], note["status"]) == ("150.00", 30, "issued")
    assert note["reason"] == delivery_notes.REASON_DEPOSIT == "Restituzione olio ottenuto da lavorazione conto terzi in conto deposito"
    assert note["lines"][0]["lot_code"] == run.lot_code and note["lines"][0]["liters"] == "150.00"
    assert body["closed_order_ids"] == [order.id] and body["warnings"] == []
    assert _order(order).status == "closed"
    lots = office.get(f"/api/v1/bottling/lots/?order_id={order.id}").json()["results"]
    assert lots[0]["residual_liters"] == "0.00" and lots[0]["lines"][0]["available_units"] == 0 and lots[0]["open"] is False
    closed = AuditEvent.objects.get(event_type="bottling.order_closed")
    assert closed.payload["auto"] is True and closed.actor == office.user
    issued = AuditEvent.objects.get(event_type="ddt.issued")
    assert issued.payload["number"] == 12 and issued.payload["total_liters"] == "150.00" and issued.payload["closed_order_ids"] == [order.id]
    assert customer.full_name not in json.dumps([issued.payload, closed.payload])


def test_p06_with_one_bottle_left_the_request_stays_open_and_closing_it_is_refused(office):
    customer, storage, order, run, five, one = criteria_lot()
    answer = post(office, DDT, _body(customer, [(run, five, 29), (run, one, 4)]))
    assert answer.status_code == 201 and answer.json()["note"]["total_liters"] == "149.00"
    assert answer.json()["closed_order_ids"] == [] and _order(order).status == "open"
    lot = office.get(f"/api/v1/bottling/lots/?order_id={order.id}").json()["results"][0]
    assert lot["residual_liters"] == "1.00" and [line["available_units"] for line in lot["lines"]] == [0, 1]
    refused = post(office, f"{TL_ORDERS}{order.id}/close/")
    assert refused.status_code == 409 and refused.json()["code"] == "liters_mismatch"
    assert refused.json()["lots"] == [{"run_id": run.id, "lot_code": run.lot_code, "residual_liters": "1.00",
                                       "units_by_format": {one.code: 1}}]
    last = post(office, DDT, _body(customer, [(run, one, 1)]))
    assert last.status_code == 201 and last.json()["closed_order_ids"] == [order.id]


def test_without_autoclose_a_zeroed_request_is_closed_by_hand(office):
    AdminPolicyFactory(bottling_autoclose=False)
    customer, storage, order, run, five, one = criteria_lot()
    assert post(office, DDT, _body(customer, [(run, five, 29), (run, one, 5)])).json()["closed_order_ids"] == []
    assert _order(order).status == "open"
    closed = post(office, f"{TL_ORDERS}{order.id}/close/")
    assert closed.status_code == 200 and closed.json()["status"] == "closed"
    assert AuditEvent.objects.get(event_type="bottling.order_closed").payload["auto"] is False
    empty = request(customer, [(five, 1)])
    without = post(office, f"{TL_ORDERS}{empty.id}/close/")
    assert without.status_code == 409 and without.json()["code"] == "order_without_runs"


def test_the_t9_litres_never_exceed_the_tl_with_a_capacity_of_three_decimals(office):
    customer = CustomerFactory()
    storage = deposit(customer)
    third = can("0.375", kind="bottle")
    order = request(customer, [(third, 3)])
    run, _warnings = bottle_run(order, storage, "1.03", [(third, 3)])
    assert run.liters_obtained == D("1.13")
    parts = [post(office, DDT, _body(customer, [(run, third, 1)])).json()["note"]["total_liters"] for _ in range(3)]
    assert parts == ["0.38", "0.37", "0.38"]
    assert _order(order).status == "closed"


# --- ADM3-P07: refusals, void, immutability ------------------------------------------------------


def test_p07_lines_beyond_the_balance_or_of_another_customer_are_refused(office):
    customer, storage, order, run, five, one = criteria_lot()
    beyond = post(office, DDT, _body(customer, [(run, five, 30)]))
    assert beyond.status_code == 409 and beyond.json()["code"] == "ddt_exceeds_lot"
    assert (beyond.json()["run_id"], beyond.json()["format_id"], beyond.json()["available_units"]) == (run.id, five.id, 29)
    other = CustomerFactory()
    mismatch = post(office, DDT, _body(other, [(run, five, 1)]))
    assert mismatch.status_code == 400 and mismatch.json()["code"] == "ddt_customer_mismatch"
    missing = post(office, DDT, _body(customer, [(run, can(), 1)]))
    assert missing.status_code == 400 and missing.json()["code"] == "format_not_in_lot"
    for lines, code in (([], "lines_required"), ([{"kind": "box"}], "invalid_line"), ([{"kind": "packaged", "run_id": run.id}], "invalid_line")):
        answer = post(office, DDT, {"customer_id": customer.id, "lines": lines})
        assert answer.status_code == 400 and answer.json()["code"] == code, lines
    twice = post(office, DDT, _body(customer, [(run, five, 1), (run, five, 2)]))
    assert twice.status_code == 400 and twice.json()["code"] == "duplicate_line"
    assert not DeliveryNote.objects.exists() and not Counter.objects.filter(key__startswith="ddt:").exists()


def test_a_ddt_cited_by_a_live_e_invoice_is_not_voided(monkeypatch, admin):
    from oilmill.models import AdminPolicy
    from oilmill.services import bulk_oil
    from oilmill.services.einvoicing import drafts
    from oilmill.tests import own_account_helpers

    own_account_helpers.setup(monkeypatch)
    storage = own_account_helpers.tank()
    bulk_oil.record_oil_purchase({"supplier_id": own_account_helpers.supplier().id, "tank_id": storage.id, "kg": "500.00",
                                  "category": "evo"}, actor=admin.user)
    buyer = own_account_helpers.buyer(sdi_recipient_code="ABC1234")
    sale, _warnings = bulk_oil.record_bulk_sale({"buyer_id": buyer.id, "lines": [
        {"tank_id": storage.id, "kg": "100.00", "unit_price": "8.0000", "vat_rate": "4.00"}]}, actor=admin.user)
    note, _warnings = bulk_oil.issue_sale_note(sale.id, {}, actor=admin.user)
    AdminPolicy.objects.filter(pk=AdminPolicy.get_current().pk).update(bulk_sale_invoice_mode="td24")
    einvoice, _warnings = drafts.create({"source": "bulk_sale", "sale_ids": [sale.id]}, actor=admin.user)
    assert einvoice.lines.get().delivery_note_id == note.id
    refused = post(admin, f"{DDT}{note.id}/void/", {"reason": "DDT emesso per errore"})
    assert refused.status_code == 409, refused.content
    assert (refused.json()["code"], refused.json()["note_id"], refused.json()["einvoice_id"]) == ("ddt_invoiced", note.id, einvoice.id)
    assert DeliveryNote.objects.get(pk=note.id).status == "issued"
    assert not AuditEvent.objects.filter(event_type="ddt.voided").exists()
    # the draft deleted, the DDT is voided
    einvoice.lines.all().delete()
    einvoice.delete()
    assert post(admin, f"{DDT}{note.id}/void/", {"reason": "DDT emesso per errore"}).status_code == 200


def test_p07_a_voided_ddt_keeps_its_number_gives_the_balance_back_and_reopens_the_request(admin):
    customer, storage, order, run, five, one = criteria_lot()
    first = post(admin, DDT, _body(customer, [(run, five, 29), (run, one, 5)])).json()["note"]
    assert _order(order).status == "closed"
    assert post(admin, f"{DDT}{first['id']}/void/", {"reason": "breve"}).json()["code"] == "reason_required"
    voided = post(admin, f"{DDT}{first['id']}/void/", {"reason": "Formati scambiati nel documento"})
    assert voided.status_code == 200, voided.content
    assert voided.json()["note"]["status"] == "voided" and voided.json()["reopened_order_ids"] == [order.id]
    assert _order(order).status == "open"
    lot = admin.get(f"/api/v1/bottling/lots/?order_id={order.id}").json()["results"][0]
    assert lot["residual_liters"] == "150.00"
    again = post(admin, f"{DDT}{first['id']}/void/", {"reason": "Formati scambiati nel documento"})
    assert again.status_code == 409 and again.json()["code"] == "already_voided"
    second = post(admin, DDT, _body(customer, [(run, five, 29), (run, one, 5)])).json()["note"]
    assert second["number"] == first["number"] + 1 and second["year"] == first["year"]
    event = AuditEvent.objects.get(event_type="ddt.voided")
    assert event.actor == admin.user and event.payload["reopened_order_ids"] == [order.id]
    assert AuditEvent.objects.get(event_type="bottling.order_reopened").payload["note_id"] == first["id"]
    # an issued DDT is immutable
    url = f"{DDT}{second['id']}/"
    assert put(admin, url, {"notes": "x"}).status_code == 405
    assert patch(admin, url, {"notes": "x"}).status_code == 405
    assert admin.delete(url).status_code == 405


def test_a_reversed_lot_cannot_be_delivered(admin):
    customer, storage, order, run, five, one = criteria_lot()
    bottling.reverse_run(run.id, reason="Confezioni contate due volte", actor=admin.user)
    refused = post(admin, DDT, _body(customer, [(run, five, 1)]))
    assert refused.status_code == 409 and refused.json()["code"] == "lot_reversed"


def test_the_void_is_for_the_administrators(client):
    customer, storage, order, run, five, one = criteria_lot()
    note, _warnings, _closed = ddt(customer, [(run, five, 1)])
    for role in ROLES:
        login(client, role)
        answer = post(client, f"{DDT}{note.id}/void/", {"reason": "Formati scambiati nel documento"})
        if role in ADMINS:
            assert answer.status_code in (200, 409)
        else:
            assert answer.status_code == 403, role


# --- ADM3-P08: bulk lines -------------------------------------------------------------------------


def test_p08_a_withdrawal_enters_one_ddt_only(office):
    customer = CustomerFactory()
    storage = deposit(customer, "100.00")
    movement = _withdrawal(customer, storage)
    candidates = office.get(f"{DDT}bulk-candidates/?customer_id={customer.id}").json()["results"]
    assert [(item["movement_id"], item["kg"]) for item in candidates] == [(movement.id, "10.00")]
    answer = post(office, DDT, {"customer_id": customer.id, "lines": [{"kind": "bulk", "movement_id": movement.id}]})
    assert answer.status_code == 201, answer.content
    line = answer.json()["note"]["lines"][0]
    assert (line["kind"], line["movement_id"], line["kg"]) == ("bulk", movement.id, "10.00")
    assert answer.json()["note"]["total_kg"] == "10.00" and answer.json()["note"]["total_liters"] == "0.00"
    assert office.get(f"{DDT}bulk-candidates/?customer_id={customer.id}").json()["results"] == []
    again = post(office, DDT, {"customer_id": customer.id, "lines": [{"kind": "bulk", "movement_id": movement.id}]})
    assert again.status_code == 409 and again.json()["code"] == "movement_in_ddt" and again.json()["movement_id"] == movement.id


def test_bulk_lines_must_be_live_withdrawals_of_the_customer(office):
    customer, other = CustomerFactory(), CustomerFactory()
    storage = deposit(customer, "100.00")
    movement = _withdrawal(customer, storage)
    mismatch = post(office, DDT, {"customer_id": other.id, "lines": [{"kind": "bulk", "movement_id": movement.id}]})
    assert mismatch.status_code == 400 and mismatch.json()["code"] == "ddt_customer_mismatch"
    loading = TankMovement.objects.filter(kind="opening_balance").first()
    wrong = post(office, DDT, {"customer_id": customer.id, "lines": [{"kind": "bulk", "movement_id": loading.id}]})
    assert wrong.status_code == 400 and wrong.json()["code"] == "invalid_movement"
    stock.reverse(movement, reason="Ritiro registrato per errore", actor=None)
    reversed_line = post(office, DDT, {"customer_id": customer.id, "lines": [{"kind": "bulk", "movement_id": movement.id}]})
    assert reversed_line.status_code == 409 and reversed_line.json()["code"] == "movement_reversed"


# --- the mill's data, the reason, the transport ----------------------------------------------------


def test_without_the_mill_legal_data_no_ddt_is_issued(office):
    mill_data(legal_name="", vat_number="")
    customer, storage, order, run, five, one = criteria_lot()
    refused = post(office, DDT, _body(customer, [(run, five, 1)]))
    assert refused.status_code == 409 and refused.json()["code"] == "mill_data_missing"
    assert refused.json()["fields"] == ["legal_name", "vat_number"]
    assert not DeliveryNote.objects.exists()


def test_the_reason_the_transport_and_the_packages(office):
    customer, storage, order, run, five, one = criteria_lot()
    custom = post(office, DDT, _body(customer, [(run, five, 1)], reason="Restituzione olio in conto lavorazione", packages_count=1,
                                     transport_by="carrier", carrier_name="Trasporti Rapidi"))
    assert custom.status_code == 201, custom.content
    note = custom.json()["note"]
    assert (note["reason"], note["transport_by"], note["carrier_name"], note["packages_count"]) == (
        "Restituzione olio in conto lavorazione", "carrier", "Trasporti Rapidi", 1)
    assert note["copies"] == ["mill", "customer", "carrier"]
    assert note["sender"]["name"] == "Frantoio Oleario Prova s.r.l." and note["recipient"]["customer_number"] == customer.customer_number
    for fields, code in (({"transport_by": "carrier"}, "carrier_required"), ({"transport_by": "train"}, "invalid_transport"),
                         ({"reason": "x" * 121}, "invalid_reason"), ({"packages_count": 0}, "invalid_packages_count")):
        answer = post(office, DDT, _body(customer, [(run, five, 1)], **fields))
        assert answer.status_code == 400 and answer.json()["code"] == code, fields
    plain = post(office, DDT, _body(customer, [(run, five, 1)], transport_by="recipient", carrier_name="ignorato")).json()["note"]
    assert plain["carrier_name"] == "" and plain["copies"] == ["mill", "customer"]
    assert "Trasporti" not in json.dumps([event.payload for event in AuditEvent.objects.filter(event_type="ddt.issued")])


def test_a_customer_without_an_address_gets_a_warning(office):
    customer = CustomerFactory(address="", street_type="", street_name="", street_number="", city="", postal_code="", province="")
    _c, storage, order, run, five, one = criteria_lot(customer)
    answer = post(office, DDT, _body(customer, [(run, five, 1)]))
    assert answer.status_code == 201
    assert [warning["code"] for warning in answer.json()["warnings"]] == ["recipient_address_missing"]


# --- dates and numbers per year: ADM3-P16 -----------------------------------------------------------


def _fixed(monkeypatch, day, hour=10):
    moment = timezone.make_aware(datetime(day.year, day.month, day.day, hour, 0))
    monkeypatch.setattr(timezone, "now", lambda: moment)
    return moment


def test_p16_a_ddt_dated_before_the_previous_one_of_the_year_is_refused(client, monkeypatch):
    from datetime import date

    _fixed(monkeypatch, date(2026, 11, 20))
    login(client, R.ROLE_OFFICE)
    customer = CustomerFactory()
    storage = deposit(customer, days=30)
    five = can()
    order = request(customer, [(five, 30)])
    run, _warnings = bottle_run(order, storage, "137.40", [(five, 30)], performed_at=date(2026, 11, 18))
    Counter.objects.create(key="ddt:2026", value=10)
    eleventh = post(client, DDT, _body(customer, [(run, five, 1)]))
    assert eleventh.status_code == 201 and (eleventh.json()["note"]["number"], eleventh.json()["note"]["issued_on"]) == (11, "2026-11-20")
    no_reason = post(client, DDT, _body(customer, [(run, five, 1)], issued_on="2026-11-19"))
    assert no_reason.status_code == 400 and no_reason.json()["code"] == "backdate_reason_required"
    refused = post(client, DDT, _body(customer, [(run, five, 1)], issued_on="2026-11-19", backdate_reason="Merce consegnata ieri sera"))
    assert refused.status_code == 409 and refused.json()["code"] == "ddt_date_before_previous"
    assert (refused.json()["previous_number"], refused.json()["previous_issued_on"]) == (11, "2026-11-20")
    # nothing consumed: the twelfth is still free, for a date not before the eleventh
    twelfth = post(client, DDT, _body(customer, [(run, five, 1)]))
    assert twelfth.json()["note"]["number"] == 12
    future = post(client, DDT, _body(customer, [(run, five, 1)], issued_on="2026-11-21"))
    assert future.status_code == 400 and future.json()["code"] == "date_in_future"
    before_lot = post(client, DDT, _body(customer, [(run, five, 1)], issued_on="2026-11-17", backdate_reason="Merce consegnata ieri sera"))
    assert before_lot.status_code == 400 and before_lot.json()["code"] == "invalid_date" and before_lot.json()["run_id"] == run.id


def test_the_first_ddt_of_the_year_is_never_dated_before_the_declared_last_one(client, monkeypatch):
    from datetime import date

    from oilmill.services.einvoicing import starts

    _fixed(monkeypatch, date(2026, 11, 20))
    login(client, R.ROLE_OFFICE)
    customer = CustomerFactory()
    storage = deposit(customer, days=30)
    five = can()
    run, _warnings = bottle_run(request(customer, [(five, 30)]), storage, "137.40", [(five, 30)], performed_at=date(2026, 11, 18))
    starts.set_series_start({"series": "DDT", "year": 2026, "last_number": 40, "last_date": "2026-11-19",
                             "reason": "Ultimo DDT del vecchio programma"}, actor=None)
    refused = post(client, DDT, _body(customer, [(run, five, 1)], issued_on="2026-11-18", backdate_reason="Merce consegnata ieri sera"))
    assert (refused.status_code, refused.json().get("code"), refused.json().get("previous_number"),
            refused.json().get("previous_issued_on")) == (409, "ddt_date_before_previous", 40, "2026-11-19")
    assert not DeliveryNote.objects.exists()
    same_day = post(client, DDT, _body(customer, [(run, five, 1)], issued_on="2026-11-19", backdate_reason="Merce consegnata ieri sera"))
    assert same_day.status_code == 201, same_day.content
    assert (same_day.json()["note"]["number"], same_day.json()["note"]["issued_on"]) == (41, "2026-11-19")


def test_a_backdated_ddt_warns_and_keeps_its_reason(office):
    customer, storage, order, run, five, one = criteria_lot(performed_at=timezone.localdate() - timedelta(days=3))
    day = (timezone.localdate() - timedelta(days=2)).isoformat()
    answer = post(office, DDT, _body(customer, [(run, five, 1)], issued_on=day, backdate_reason="Merce consegnata due giorni fa"))
    assert answer.status_code == 201, answer.content
    assert answer.json()["warnings"] == [{"code": "ddt_backdated", "severity": "warning", "days": 2}]
    assert answer.json()["note"]["backdate"] == {"days": 2, "reason": "Merce consegnata due giorni fa"}
    assert AuditEvent.objects.get(event_type="ddt.issued").payload["backdate_reason"] == "Merce consegnata due giorni fa"


def test_the_numbers_restart_every_year(client, monkeypatch):
    from datetime import date

    _fixed(monkeypatch, date(2026, 12, 31))
    login(client, R.ROLE_OFFICE)
    customer = CustomerFactory()
    storage = deposit(customer, days=30)
    five = can()
    order = request(customer, [(five, 30)])
    run, _warnings = bottle_run(order, storage, "137.40", [(five, 30)])
    assert post(client, DDT, _body(customer, [(run, five, 1)])).json()["note"]["label"] == "1/2026"
    assert post(client, DDT, _body(customer, [(run, five, 1)])).json()["note"]["label"] == "2/2026"
    _fixed(monkeypatch, date(2027, 1, 2))
    login(client, R.ROLE_OFFICE)
    assert post(client, DDT, _body(customer, [(run, five, 1)])).json()["note"]["label"] == "1/2027"
    # a DDT of the old year, issued after the new year's first one, follows the old year's numbers
    late = post(client, DDT, _body(customer, [(run, five, 1)], issued_on="2026-12-31", backdate_reason="Documento non emesso il 31"))
    assert late.status_code == 201 and late.json()["note"]["label"] == "3/2026"


# --- ADM3-P11: hooks -------------------------------------------------------------------------------


def test_p11_the_sian_hooks_of_the_ddt_are_called_once(admin, monkeypatch):
    calls = []
    monkeypatch.setattr(sian_hooks, "on_delivery_note", lambda note, *, actor: calls.append(("issued", note.pk, note.lines.count(), actor)))
    monkeypatch.setattr(sian_hooks, "on_delivery_note_voided", lambda note, *, actor: calls.append(("voided", note.pk, note.status, actor)))
    customer, storage, order, run, five, one = criteria_lot()
    note = post(admin, DDT, _body(customer, [(run, five, 2), (run, one, 1)])).json()["note"]
    assert calls == [("issued", note["id"], 2, admin.user)]
    post(admin, f"{DDT}{note['id']}/void/", {"reason": "Formati scambiati nel documento"})
    assert calls[1] == ("voided", note["id"], "voided", admin.user) and len(calls) == 2
    # a refused DDT calls nothing
    post(admin, DDT, _body(customer, [(run, five, 99)]))
    assert len(calls) == 2


# --- lists, idempotency, concurrency ---------------------------------------------------------------


def test_the_list_filters_by_customer_year_and_status(office):
    customer, storage, order, run, five, one = criteria_lot()
    note, _w, _c = ddt(customer, [(run, five, 1)])
    other_customer, _s, _o, other_run, other_five, _b = criteria_lot()
    ddt(other_customer, [(other_run, other_five, 1)])
    mine = office.get(f"{DDT}?customer_id={customer.id}").json()
    assert mine["count"] == 1 and mine["results"][0]["id"] == note.id
    assert mine["results"][0]["recipient_name"] == customer.full_name
    assert office.get(f"{DDT}?year={note.year}&status=issued").json()["count"] == 2
    assert office.get(f"{DDT}?status=voided").json()["count"] == 0
    assert office.get(f"{DDT}?status=lost").status_code == 400
    detail = office.get(f"{DDT}{note.id}/").json()
    assert detail["recipient"]["name"] == customer.full_name and detail["sender"]["vat_number"] == "01234567897"


def test_the_list_of_ddt_runs_the_same_queries_with_1_and_20_rows(office):
    customer, storage, order, run, five, one = criteria_lot()

    def count_queries():
        with CaptureQueriesContext(connection) as queries:
            answer = office.get(f"{DDT}?page_size=50")
        return len(queries), answer.json()["count"]

    ddt(customer, [(run, five, 1)])
    single, one_row = count_queries()
    for _ in range(19):
        ddt(customer, [(run, five, 1)])
    many, rows = count_queries()
    assert (one_row, rows) == (1, 20) and single == many


def test_an_idempotent_ddt_is_issued_once_and_the_stored_answer_has_no_personal_data(office):
    customer = CustomerFactory(full_name="Rosaria Lamanuzzi", address="Via Rossellini 12")
    _c, storage, order, run, five, one = criteria_lot(customer)
    key = {"HTTP_IDEMPOTENCY_KEY": "7c1e2a4b-3d5f-4a6b-8c9d-0e1f2a3b4c5d"}
    body = _body(customer, [(run, five, 1)], transport_by="carrier", carrier_name="Autotrasporti Lamanuzzi")
    first = post(office, DDT, body, **key)
    second = post(office, DDT, body, **key)
    assert (first.status_code, second.status_code) == (201, 201) and DeliveryNote.objects.count() == 1
    stored = json.dumps(IdempotencyKey.objects.get().response_body)
    assert "Lamanuzzi" not in stored and "Rossellini" not in stored and "Rosaria" not in stored


def test_the_staff_events_leave_after_the_commit_with_ids_only(office, monkeypatch, django_capture_on_commit_callbacks):
    from oilmill import realtime

    sent = []
    monkeypatch.setattr(realtime, "async_to_sync", lambda send: lambda group, message: sent.append((group, message["payload"])))
    customer = CustomerFactory(full_name="Donatella Squicciarini")
    _c, storage, order, run, five, one = criteria_lot(customer, cans=30, bottles=0)
    with django_capture_on_commit_callbacks(execute=True):
        answer = post(office, DDT, _body(customer, [(run, five, 30)]))
    assert answer.status_code == 201
    events = [payload for group, payload in sent if group == "staff" and payload["event"] == "bottling.updated"]
    note_id = answer.json()["note"]["id"]
    assert {"event": "bottling.updated", "note_id": note_id, "order_ids": [order.id]} in events
    assert {"event": "bottling.updated", "order_id": order.id} in events  # the request closed
    dump = json.dumps(sent)
    assert "Squicciarini" not in dump and customer.customer_number not in dump


def test_redis_down_never_fails_a_ddt(office, monkeypatch, django_capture_on_commit_callbacks):
    from oilmill import realtime

    def broken_layer():
        raise ConnectionError("redis down")

    monkeypatch.setattr(realtime, "get_channel_layer", broken_layer)
    customer, storage, order, run, five, one = criteria_lot()
    with django_capture_on_commit_callbacks(execute=True):
        answer = post(office, DDT, _body(customer, [(run, five, 1)]))
    assert answer.status_code == 201 and DeliveryNote.objects.count() == 1


@pytest.mark.django_db(transaction=True)
def test_two_simultaneous_ddts_of_the_whole_lot_give_it_back_once():
    mill_data()
    customer, storage, order, run, five, one = criteria_lot(cans=30, bottles=0)
    users = [UserFactory(role=R.ROLE_OFFICE) for _ in range(2)]
    barrier = threading.Barrier(2)
    results = []

    def issue(user):
        close_old_connections()
        client = Client()
        client.force_login(user)
        barrier.wait()
        answer = post(client, DDT, _body(customer, [(run, five, 30)]))
        results.append((answer.status_code, answer.json().get("code")))
        connection.close()

    threads = [threading.Thread(target=issue, args=(user,)) for user in users]
    for thread in threads:
        thread.start()
    for thread in threads:
        thread.join()
    assert sorted(results, key=lambda item: item[0]) == [(201, None), (409, "ddt_exceeds_lot")]
    assert DeliveryNote.objects.count() == 1


@pytest.mark.django_db(transaction=True)
def test_simultaneous_ddts_of_different_customers_get_consecutive_numbers():
    mill_data()
    lots = [criteria_lot(cans=30, bottles=0) for _ in range(3)]
    users = [UserFactory(role=R.ROLE_OFFICE) for _ in lots]
    barrier = threading.Barrier(len(lots))
    results = []

    def issue(index):
        close_old_connections()
        customer, _storage, _order, run, five, _one = lots[index]
        client = Client()
        client.force_login(users[index])
        barrier.wait()
        answer = post(client, DDT, _body(customer, [(run, five, 30)]))
        results.append(answer.status_code)
        connection.close()

    threads = [threading.Thread(target=issue, args=(index,)) for index in range(len(lots))]
    for thread in threads:
        thread.start()
    for thread in threads:
        thread.join()
    assert results == [201] * 3
    assert sorted(DeliveryNote.objects.values_list("number", flat=True)) == [1, 2, 3]


# --- ADM3-P12: roles ------------------------------------------------------------------------------


@pytest.mark.parametrize("role", ROLES + (None,))
def test_p12_the_ddt_endpoints_by_role(client, role):
    customer, storage, order, run, five, one = criteria_lot()
    note, _warnings, _closed = ddt(customer, [(run, five, 1)])
    login(client, role)
    staff = role in STAFF
    assert client.get(DDT).status_code == (200 if staff else 403)
    assert post(client, DDT, _body(customer, [(run, five, 1)])).status_code == (201 if staff else 403)
    assert client.get(f"{DDT}{note.id}/").status_code == (200 if staff else 403)
    assert post(client, f"{DDT}{note.id}/pdf/").status_code == (200 if staff else 403)
    assert client.get(f"{DDT}bulk-candidates/?customer_id={customer.id}").status_code == (200 if staff else 403)
    assert post(client, f"{DDT}{note.id}/void/", {"reason": "Formati scambiati nel documento"}).status_code == (
        200 if role in ADMINS else 403)


# --- fix round of wave F ---------------------------------------------------------------------------


def test_the_default_causale_of_the_model_is_the_service_one():
    assert DeliveryNote.DEFAULT_REASON == delivery_notes.REASON_DEPOSIT == (
        "Restituzione olio ottenuto da lavorazione conto terzi in conto deposito")
    with connection.cursor() as cursor:
        cursor.execute("SELECT column_default FROM information_schema.columns WHERE table_name = 'oilmill_deliverynote' "
                       "AND column_name = 'reason'")
        (default,) = cursor.fetchone()
    assert "Restituzione olio ottenuto da lavorazione conto terzi in conto deposito" in default


def test_a_bulk_line_is_never_dated_before_its_withdrawal(office):
    customer = CustomerFactory()
    storage = deposit(customer, "100.00")
    withdrawn_on = timezone.localdate() - timedelta(days=2)
    movement, _warnings = stock.withdraw(customer=customer, tank=storage, kg=D("10.00"), occurred_on=withdrawn_on, actor=None)
    body = {"customer_id": customer.id, "lines": [{"kind": "bulk", "movement_id": movement.id}],
            "backdate_reason": "Merce consegnata giorni fa"}
    before = post(office, DDT, {**body, "issued_on": (withdrawn_on - timedelta(days=1)).isoformat()})
    assert before.status_code == 400, before.content
    assert (before.json()["code"], before.json()["movement_id"], before.json()["not_before"]) == (
        "ddt_before_withdrawal", movement.id, withdrawn_on.isoformat())
    assert not DeliveryNote.objects.exists() and not Counter.objects.filter(key__startswith="ddt:").exists()
    same_day = post(office, DDT, {**body, "issued_on": withdrawn_on.isoformat()})
    assert same_day.status_code == 201, same_day.content


def test_without_the_plant_address_the_issue_says_the_departure_is_the_registered_office(office):
    mill_data(plant_address="")
    customer, storage, order, run, five, one = criteria_lot()
    answer = post(office, DDT, _body(customer, [(run, five, 1)]))
    assert answer.status_code == 201
    assert answer.json()["warnings"] == [{"code": "plant_address_missing", "severity": "info"}]
    mill_data()
    assert post(office, DDT, _body(customer, [(run, five, 1)])).json()["warnings"] == []


def test_a_dop_lot_is_described_atto_a_divenire_with_its_denomination(office):
    customer = CustomerFactory()
    storage = certified_deposit(customer, name="Terra di Bari")
    five = can(name="Latta 5 L")
    order = request(customer, [(five, 4)])
    run, _warnings = bottle_run(order, storage, "18.32", [(five, 4)])
    note = post(office, DDT, _body(customer, [(run, five, 4)])).json()["note"]
    assert note["lines"][0]["description"] == "Olio extra vergine di oliva, atto a divenire DOP/IGP Terra di Bari - Latta 5 L (5 L)"
    stored = DeliveryNote.objects.get(pk=note["id"]).snapshot["lines"][0]
    assert (stored["category"], stored["certification"], stored["certification_name"]) == ("evo", "dop", "Terra di Bari")


def test_the_ddt_answers_are_never_cached(admin):
    customer, storage, order, run, five, one = criteria_lot()
    key = {"HTTP_IDEMPOTENCY_KEY": "2b7e1c3d-4f5a-4b6c-8d7e-9f0a1b2c3d4e"}
    issued = post(admin, DDT, _body(customer, [(run, five, 1)]), **key)
    replayed = post(admin, DDT, _body(customer, [(run, five, 1)]), **key)
    assert (issued.status_code, replayed.status_code, replayed["Idempotent-Replayed"]) == (201, 201, "true")
    note_id = issued.json()["note"]["id"]
    refused = post(admin, DDT, _body(customer, [(run, five, 99)]))
    voided = post(admin, f"{DDT}{note_id}/void/", {"reason": "Formati scambiati nel documento"})
    answers = [issued, replayed, refused, voided, admin.get(f"{DDT}{note_id}/"), admin.get(DDT)]
    assert [answer.status_code for answer in answers] == [201, 201, 409, 200, 200, 200]
    assert [answer["Cache-Control"] for answer in answers] == ["no-store"] * len(answers)


def test_the_stored_answer_of_a_ddt_keeps_no_data_of_the_sender(office):
    mill_data(tax_code="RSSMRA80A01H501U", vat_number="01234567897")
    customer, storage, order, run, five, one = criteria_lot()
    key = {"HTTP_IDEMPOTENCY_KEY": "3c8f2d4e-5a6b-4c7d-9e8f-0a1b2c3d4e5f"}
    answer = post(office, DDT, _body(customer, [(run, five, 1)]), **key)
    assert answer.status_code == 201 and answer.json()["note"]["sender"]["tax_code"] == "RSSMRA80A01H501U"
    stored = json.dumps(IdempotencyKey.objects.get().response_body)
    for text in ("RSSMRA80A01H501U", "01234567897", "Frantoio Oleario Prova", "Contrada Lama", "Via degli Ulivi"):
        assert text not in stored, text


# --- a withdrawal in an issued DDT is not reversed (stock.reverse) --------------------------------------


def test_a_withdrawal_in_an_issued_ddt_is_reversed_only_after_the_void(admin):
    customer = CustomerFactory()
    storage = deposit(customer, "100.00")
    movement = _withdrawal(customer, storage)
    note = post(admin, DDT, {"customer_id": customer.id, "lines": [{"kind": "bulk", "movement_id": movement.id}]}).json()["note"]
    url = f"/api/v1/tank-movements/{movement.id}/reverse/"
    refused = post(admin, url, {"reason": "Ritiro registrato per errore"})
    assert refused.status_code == 409, refused.content
    assert (refused.json()["code"], refused.json()["movement_id"], refused.json()["note_id"]) == ("movement_in_ddt", movement.id, note["id"])
    assert not TankMovement.objects.filter(reverses=movement).exists() and str(stock.balance(storage, owner=customer)) == "90.00"
    with pytest.raises(stock.StockError) as raised:
        stock.reverse(movement, reason="Ritiro registrato per errore", actor=admin.user)
    assert raised.value.code == "movement_in_ddt"
    post(admin, f"{DDT}{note['id']}/void/", {"reason": "Ritiro registrato per errore"})
    done = post(admin, url, {"reason": "Ritiro registrato per errore"})
    assert done.status_code == 201, done.content
    assert str(stock.balance(storage, owner=customer)) == "100.00"


@pytest.mark.django_db(transaction=True)
def test_a_ddt_and_the_reversal_of_its_withdrawal_at_once_never_both_succeed():
    mill_data()
    customer = CustomerFactory()
    storage = deposit(customer, "100.00")
    movement = _withdrawal(customer, storage)
    users = [UserFactory(role=R.ROLE_ADMIN) for _ in range(2)]
    barrier = threading.Barrier(2)
    results = {}

    def act(name, user):
        close_old_connections()
        client = Client()
        client.force_login(user)
        barrier.wait()
        if name == "ddt":
            answer = post(client, DDT, {"customer_id": customer.id, "lines": [{"kind": "bulk", "movement_id": movement.id}]})
        else:
            answer = post(client, f"/api/v1/tank-movements/{movement.id}/reverse/", {"reason": "Ritiro registrato per errore"})
        results[name] = (answer.status_code, answer.json().get("code"))
        connection.close()

    threads = [threading.Thread(target=act, args=(name, user)) for name, user in zip(("ddt", "reverse"), users, strict=True)]
    for thread in threads:
        thread.start()
    for thread in threads:
        thread.join()
    statuses = sorted(status for status, _code in results.values())
    assert statuses == [201, 409], results
    in_ddt = DeliveryNote.objects.filter(lines__tank_movement=movement, status=DeliveryNote.STATUS_ISSUED).exists()
    reversed_ = TankMovement.objects.filter(reverses=movement).exists()
    assert in_ddt != reversed_
    if in_ddt:
        assert results["reverse"] == (409, "movement_in_ddt")
    else:
        assert results["ddt"] == (409, "movement_reversed")
