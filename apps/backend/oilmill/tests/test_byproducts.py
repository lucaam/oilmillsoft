"""ADM-6, by-products: articles, classification, stock of the bags, movements and reversals, the
price list item of a by-product, the policy section and the periodic report
(amministrazione-sian-pacchetti.md §10.3-§10.6; domain opinion of wave F §3: ADM6-P02, P05, P06,
P08, P09; the sales are in test_byproduct_sales.py)."""

import json
import threading
from datetime import timedelta
from decimal import Decimal

import pytest
from django.db import close_old_connections, connection
from django.test import Client
from django.test.utils import CaptureQueriesContext
from django.utils import timezone

from oilmill import realtime
from oilmill.models import AdminPolicy, AuditEvent, ByProduct, ByProductMovement, PriceListItem, UserProfile
from oilmill.services import byproducts, pricing
from oilmill.tests.credit_helpers import login, patch, post
from oilmill.tests.factories import (
    ByProductFactory,
    ByProductMovementFactory,
    ByProductSaleLineFactory,
    CustomerFactory,
    PriceListFactory,
    PriceListItemFactory,
    QueueTicketFactory,
    UserFactory,
)

pytestmark = pytest.mark.django_db
D = Decimal
R = UserProfile
BM = ByProductMovement
ROLES = (R.ROLE_SUPERUSER, R.ROLE_ADMIN, R.ROLE_OFFICE, R.ROLE_TABLET, R.ROLE_FORKLIFT, R.ROLE_VIEWER)
STAFF = {R.ROLE_SUPERUSER, R.ROLE_ADMIN, R.ROLE_OFFICE}
ADMINS = {R.ROLE_SUPERUSER, R.ROLE_ADMIN}
PRODUCTS = "/api/v1/byproducts/"
POLICY = "/api/v1/admin-policy/byproducts/"


def movements_url(product):
    return f"{PRODUCTS}{product.id}/movements/"


def reverse_url(movement):
    return f"{PRODUCTS}movements/{movement.id}/reverse/"


@pytest.fixture
def office(client):
    return login(client, R.ROLE_OFFICE)


@pytest.fixture
def admin(client):
    return login(client, R.ROLE_ADMIN)


@pytest.fixture
def sent(monkeypatch):
    events = []
    monkeypatch.setattr(realtime, "async_to_sync", lambda send: lambda group, message: events.append((group, message["payload"])))
    return events


def _client(role):
    client = Client()
    if role is not None:
        login(client, role)
    return client


def stock_of(product):
    return byproducts.balance(product.id)


# --- articles -----------------------------------------------------------------------------------


def test_the_admin_creates_an_article_unverified_with_its_stock_at_zero(admin):
    response = post(admin, PRODUCTS, {"code": "noc20", "name": "Nocciolino sacco 20 kg", "unit_weight_kg": "20"})
    assert response.status_code == 201, response.content
    body = response.json()
    assert (body["code"], body["kind"], body["unit_weight_kg"], body["classification"]) == ("NOC20", "nocciolino", "20.000",
                                                                                            "unverified")
    assert (body["stock_units"], body["stock_kg"], body["in_use"], body["is_active"]) == (0, "0.00", False, True)
    event = AuditEvent.objects.get(event_type="byproduct.product_created")
    assert event.actor == admin.user and event.payload["code"] == "NOC20"
    again = post(admin, PRODUCTS, {"code": "NOC20", "name": "Altro", "unit_weight_kg": "25"})
    assert (again.status_code, again.json()["code"]) == (409, "code_taken")
    other = ByProductFactory(code="SAC25")
    renamed = patch(admin, f"{PRODUCTS}{other.id}/", {"code": "noc20"})
    assert (renamed.status_code, renamed.json()["code"]) == (409, "code_taken")
    assert ByProduct.objects.get(pk=other.pk).code == "SAC25"


@pytest.mark.parametrize("body, code", [
    ({"code": "", "name": "x", "unit_weight_kg": "20"}, "invalid_product"),
    ({"code": "N1", "name": "x", "unit_weight_kg": "0"}, "invalid_weight"),
    ({"code": "N1", "name": "x", "unit_weight_kg": "20.0001"}, "invalid_decimal"),
    ({"code": "N1", "name": "x", "unit_weight_kg": "abc"}, "invalid_decimal"),
    ({"code": "N1", "name": "x", "unit_weight_kg": "20", "kind": "sansa"}, "invalid_kind"),
    ({"code": "N1", "name": "x", "unit_weight_kg": "20", "classification": "by_product"}, "classification_note_required"),
])
def test_an_invalid_article_is_a_400(admin, body, code):
    response = post(admin, PRODUCTS, body)
    assert (response.status_code, response.json()["code"]) == (400, code)
    assert not ByProduct.objects.exists()


def test_p06_only_the_admins_classify_with_a_note(admin):
    product = ByProductFactory()
    url = f"{PRODUCTS}{product.id}/"
    no_note = patch(admin, url, {"classification": "by_product"})
    assert (no_note.status_code, no_note.json()["code"]) == (400, "classification_note_required")
    short = patch(admin, url, {"classification": "by_product", "classification_note": "ok"})
    assert short.status_code == 400
    note = "Scheda tecnica e parere del consulente ambientale del 20/11/2026"
    response = patch(admin, url, {"classification": "by_product", "classification_note": note})
    assert response.status_code == 200, response.content
    body = response.json()
    assert (body["classification"], body["classification_note"], body["classified_by"]) == ("by_product", note,
                                                                                            admin.user.username)
    event = AuditEvent.objects.get(event_type="byproduct.classified")
    assert (event.actor, event.payload["before"], event.payload["after"], event.payload["note"]) == (
        admin.user, "unverified", "by_product", note)
    office = _client(R.ROLE_OFFICE)
    refused = patch(office, url, {"classification": "waste", "classification_note": "Non risponde all'Allegato X"})
    assert refused.status_code == 403
    assert ByProduct.objects.get(pk=product.pk).classification == "by_product"


def test_the_code_and_the_weight_of_a_bag_do_not_change_once_the_article_has_movements(admin):
    product = ByProductFactory(code="NOC20")
    assert patch(admin, f"{PRODUCTS}{product.id}/", {"unit_weight_kg": "25.000"}).status_code == 200
    ByProductMovementFactory(product=product, units=1)
    for body in ({"unit_weight_kg": "20.000"}, {"code": "NOC25"}):
        response = patch(admin, f"{PRODUCTS}{product.id}/", body)
        assert (response.status_code, response.json()["code"]) == (409, "product_in_use")
    assert patch(admin, f"{PRODUCTS}{product.id}/", {"name": "Nocciolino sacco 25 kg", "is_active": False}).status_code == 200
    product.refresh_from_db()
    assert (product.unit_weight_kg, product.name, product.is_active) == (D("25.000"), "Nocciolino sacco 25 kg", False)
    assert patch(admin, f"{PRODUCTS}{product.id}/", {"stock_units": 9}).status_code == 400  # never written by hand


@pytest.mark.parametrize("role", ROLES + (None,))
def test_p08_the_articles_are_read_by_the_staff_and_written_by_the_admins(role):
    product = ByProductFactory()
    client = _client(role)
    read = client.get(PRODUCTS)
    write = post(client, PRODUCTS, {"code": f"X{role}", "name": "Nocciolino", "unit_weight_kg": "20"})
    change = patch(client, f"{PRODUCTS}{product.id}/", {"name": "Nocciolino sfuso"})
    expected_read = 200 if role in STAFF else 403
    expected_write = 201 if role in ADMINS else 403
    assert read.status_code == expected_read
    assert write.status_code == expected_write
    assert change.status_code == (200 if role in ADMINS else 403)


@pytest.mark.parametrize("role", ROLES + (None,))
def test_p08_the_detail_and_the_report_are_for_the_staff(role):
    product = ByProductFactory()
    client = _client(role)
    expected = 200 if role in STAFF else 403
    assert client.get(f"{PRODUCTS}{product.id}/").status_code == expected
    assert client.get("/api/v1/byproducts/report/").status_code == expected
    assert client.get(f"{PRODUCTS}999999/").status_code == (404 if role in STAFF else 403)


def test_the_list_costs_the_same_queries_with_1_and_20_articles(office):
    def queries():
        with CaptureQueriesContext(connection) as captured:
            assert office.get(PRODUCTS).status_code == 200
        return len(captured)

    product = ByProductFactory()
    ByProductMovementFactory(product=product)
    one = queries()
    for _ in range(19):
        ByProductMovementFactory(product=ByProductFactory(classified_by=UserFactory()))
    assert queries() == one
    assert len(office.get(PRODUCTS).json()) == 20


# --- ADM6-P02: stock ----------------------------------------------------------------------------


def test_p02_a_production_of_50_and_a_withdrawal_of_10_leave_40_bags(office, sent, django_capture_on_commit_callbacks):
    product = ByProductFactory(code="NOC20")
    with django_capture_on_commit_callbacks(execute=True):
        response = post(office, movements_url(product), {"units": 50})
    assert response.status_code == 201, response.content
    body = response.json()
    assert (body["kind"], body["units"], body["kg"], body["direction"], body["reversible"]) == ("production", 50, "1000.00",
                                                                                               1, True)
    assert stock_of(product) == (50, D("1000.00"))
    assert sent == [("staff", {"event": "byproducts.updated", "product_id": product.id, "movement_id": body["id"],
                               "actor_id": office.user.id})]
    admin = _client(R.ROLE_ADMIN)
    out = post(admin, movements_url(product), {"kind": "adjustment_out", "units": 10, "reason": "Sacchi rotti in magazzino"})
    assert out.status_code == 201
    listed = office.get(PRODUCTS).json()[0]
    assert (listed["stock_units"], listed["stock_kg"]) == (40, "800.00")
    too_many = post(admin, movements_url(product), {"kind": "adjustment_out", "units": 41, "reason": "Sacchi rotti in magazzino"})
    assert too_many.status_code == 409
    assert (too_many.json()["code"], too_many.json()["available_units"]) == ("stock_negative", 40)
    event = AuditEvent.objects.filter(event_type="byproduct.movement_recorded").order_by("id").first()
    assert (event.actor, event.payload["units"], event.payload["kg"], event.payload["code"]) == (office.user, 50, "1000.00", "NOC20")


@pytest.mark.parametrize("body, code", [
    ({"units": 0}, "invalid_units"),
    ({"units": -3}, "invalid_units"),
    ({"units": "2.5"}, "invalid_units"),
    ({"units": True}, "invalid_units"),
    ({"units": 3, "kind": "sale"}, "invalid_kind"),
    ({"units": 3, "occurred_at": "2999-01-01"}, "date_in_future"),
    ({"units": 3, "occurred_at": "2026-02-30"}, "invalid_date"),
])
def test_an_invalid_movement_is_a_400(office, body, code):
    product = ByProductFactory()
    response = post(office, movements_url(product), body)
    assert (response.status_code, response.json()["code"]) == (400, code)
    assert not BM.objects.exists()


def test_an_adjustment_needs_a_reason_and_a_past_day_is_kept():
    product = ByProductFactory()
    admin = _client(R.ROLE_ADMIN)
    response = post(admin, movements_url(product), {"kind": "adjustment_in", "units": 5})
    assert (response.status_code, response.json()["code"]) == (400, "reason_required")
    day = timezone.localdate() - timedelta(days=3)
    response = post(admin, movements_url(product), {"kind": "adjustment_in", "units": 5, "reason": "Inventario di fine mese",
                                                    "occurred_at": day.isoformat()})
    assert response.status_code == 201
    assert timezone.localtime(BM.objects.get().occurred_at).date() == day


def test_an_inactive_article_takes_no_production():
    product = ByProductFactory(is_active=False)
    response = post(_client(R.ROLE_OFFICE), movements_url(product), {"units": 5})
    assert (response.status_code, response.json()["code"]) == (409, "product_inactive")


@pytest.mark.parametrize("role", ROLES + (None,))
def test_p08_production_for_the_staff_adjustments_for_the_policy_roles(role):
    product = ByProductFactory()
    ByProductMovementFactory(product=product, units=50)
    client = _client(role)
    production = post(client, movements_url(product), {"units": 1})
    adjustment = post(client, movements_url(product), {"kind": "adjustment_out", "units": 1, "reason": "Sacco rotto al carico"})
    listing = client.get(movements_url(product))
    assert production.status_code == (201 if role in STAFF else 403)
    assert adjustment.status_code == (201 if role in ADMINS else 403)
    assert listing.status_code == (200 if role in STAFF else 403)


def test_with_the_policy_staff_the_office_adjusts_and_reverses():
    AdminPolicy.get_current()
    AdminPolicy.objects.filter(pk=1).update(stock_adjustment_roles="staff")
    product = ByProductFactory()
    ByProductMovementFactory(product=product, units=50)
    office = _client(R.ROLE_OFFICE)
    response = post(office, movements_url(product), {"kind": "adjustment_out", "units": 2, "reason": "Sacchi bagnati dalla pioggia"})
    assert response.status_code == 201
    assert post(office, f"{PRODUCTS}movements/{response.json()['id']}/reverse/", {"reason": "Sacchi ritrovati asciutti"}).status_code == 201


def test_the_movements_are_listed_newest_first_with_constant_queries(office):
    product = ByProductFactory()

    def queries():
        with CaptureQueriesContext(connection) as captured:
            assert office.get(movements_url(product)).status_code == 200
        return len(captured)

    ByProductMovementFactory(product=product, created_by=UserFactory())
    one = queries()
    for _ in range(19):
        ByProductMovementFactory(product=product, created_by=UserFactory())
    assert queries() == one
    body = office.get(f"{movements_url(product)}?page_size=5").json()
    assert (body["count"], len(body["results"])) == (20, 5)
    assert office.get(f"{PRODUCTS}999999/movements/").status_code == 404


@pytest.mark.parametrize("method", ["put", "patch", "delete"])
def test_p05_movements_are_never_edited_nor_deleted(admin, method):
    product = ByProductFactory()
    ByProductMovementFactory(product=product)
    response = getattr(admin, method)(movements_url(product), "{}", content_type="application/json")
    assert response.status_code == 405


# --- reversals ----------------------------------------------------------------------------------


def test_a_reversal_restores_the_stock_once_and_is_never_reversed(admin):
    product = ByProductFactory()
    production = ByProductMovementFactory(product=product, units=50)
    no_reason = post(admin, reverse_url(production), {})
    assert (no_reason.status_code, no_reason.json()["code"]) == (400, "reason_required")
    response = post(admin, reverse_url(production), {"reason": "Produzione registrata due volte"})
    assert response.status_code == 201, response.content
    body = response.json()
    assert (body["kind"], body["direction"], body["units"], body["reverses_id"], body["reversible"]) == (
        "reversal", -1, 50, production.id, False)
    assert stock_of(product) == (0, D("0.00"))
    again = post(admin, reverse_url(production), {"reason": "Produzione registrata due volte"})
    assert (again.status_code, again.json()["code"]) == (409, "already_reversed")
    reversal = BM.objects.get(pk=body["id"])
    refused = post(admin, reverse_url(reversal), {"reason": "Storno dello storno sbagliato"})
    assert (refused.status_code, refused.json()["code"]) == (409, "not_reversible")
    listed = admin.get(movements_url(product)).json()["results"]
    original = next(row for row in listed if row["id"] == production.id)
    assert (original["reversed_by_id"], original["reversible"]) == (reversal.id, False)
    assert AuditEvent.objects.filter(event_type="byproduct.movement_recorded", payload__kind="reversal").count() == 1


def test_a_production_whose_bags_are_gone_is_not_reversed(admin):
    product = ByProductFactory()
    production = ByProductMovementFactory(product=product, units=50)
    ByProductMovementFactory(product=product, kind=BM.KIND_ADJUSTMENT_OUT, direction=-1, units=20)
    response = post(admin, reverse_url(production), {"reason": "Produzione registrata due volte"})
    assert (response.status_code, response.json()["code"], response.json()["available_units"]) == (409, "stock_negative", 30)


@pytest.mark.parametrize("role", ROLES + (None,))
def test_p08_a_reversal_follows_the_policy_roles(role):
    product = ByProductFactory()
    production = ByProductMovementFactory(product=product, units=5)
    response = post(_client(role), reverse_url(production), {"reason": "Produzione registrata due volte"})
    assert response.status_code == (201 if role in ADMINS else 403)


@pytest.mark.django_db(transaction=True)
def test_p02_of_two_simultaneous_withdrawals_of_30_out_of_40_only_one_goes_through():
    product = ByProductFactory()
    ByProductMovementFactory(product=product, units=40)
    users = [UserFactory(role=R.ROLE_ADMIN) for _ in range(2)]
    barrier = threading.Barrier(2)
    results = []

    def withdraw(user):
        close_old_connections()
        try:
            client = Client()
            client.force_login(user)
            barrier.wait()
            results.append(post(client, movements_url(product),
                                {"kind": "adjustment_out", "units": 30, "reason": "Consegna fuori registro"}).status_code)
        finally:
            connection.close()

    threads = [threading.Thread(target=withdraw, args=(user,)) for user in users]
    for thread in threads:
        thread.start()
    for thread in threads:
        thread.join()
    assert sorted(results) == [201, 409]
    assert stock_of(product) == (10, D("200.00"))


# --- ADM6-P09: the price list item of a by-product ---------------------------------------------


def _item_body(product, **extra):
    body = {"kind": "by_product", "code": "NOC20", "name": "Nocciolino sacco 20 kg", "unit": "piece",
            "price_member": "3.5000", "price_non_member": "4.0000", "vat_rate": "22.00", "by_product": product.id}
    body.update(extra)
    return body


def test_p09_a_by_product_item_without_its_vat_rate_is_refused(admin):
    product = ByProductFactory(code="NOC20")
    price_list = PriceListFactory()
    url = f"/api/v1/price-lists/{price_list.id}/items/"
    response = post(admin, url, _item_body(product, vat_rate=None))
    assert (response.status_code, response.json()["code"]) == (400, "vat_rate_required")
    assert not PriceListItem.objects.exists()
    created = post(admin, url, _item_body(product))
    assert created.status_code == 201, created.content
    assert (created.json()["by_product"], created.json()["vat_rate"]) == (product.id, "22.00")
    item_url = f"{url}{created.json()['id']}/"
    cleared = patch(admin, item_url, {"vat_rate": None})
    assert (cleared.status_code, cleared.json()["code"]) == (400, "vat_rate_required")
    assert PriceListItem.objects.get().vat_rate == D("22.00")


@pytest.mark.parametrize("extra, code", [
    ({"by_product": None}, "by_product_required"),
    ({"unit": "kg"}, "by_product_unit"),
    ({"auto_apply": True}, None),  # a piece is never automatic: the serializer refuses it first
    ({"kind": "container"}, "by_product_not_allowed"),
])
def test_the_rules_of_a_by_product_item(admin, extra, code):
    product = ByProductFactory()
    price_list = PriceListFactory()
    response = post(admin, f"/api/v1/price-lists/{price_list.id}/items/", _item_body(product, **extra))
    assert (response.status_code, response.json().get("code")) == (400, code)
    assert not PriceListItem.objects.exists()


def test_a_by_product_item_is_never_automatic_even_where_the_serializer_would_allow_it():
    product = ByProductFactory()
    price_list = PriceListFactory()
    attrs = {"kind": "by_product", "by_product": product, "vat_rate": D("22.00"), "unit": "piece", "auto_apply": True}
    with pytest.raises(pricing.ChargesError) as refused:
        pricing.check_by_product_item(attrs, price_list=price_list)
    assert (refused.value.status, refused.value.code) == (400, "by_product_not_automatic")
    pricing.check_by_product_item({**attrs, "auto_apply": False}, price_list=price_list)  # the valid item


def test_one_active_item_per_article_in_a_list_and_the_copy_keeps_the_article(admin):
    product = ByProductFactory()
    price_list = PriceListFactory()
    url = f"/api/v1/price-lists/{price_list.id}/items/"
    assert post(admin, url, _item_body(product)).status_code == 201
    second = post(admin, url, _item_body(product, code="NOC20B"))
    assert (second.status_code, second.json()["code"]) == (400, "by_product_item_exists")
    assert post(admin, url, _item_body(product, code="NOC20B", is_active=False)).status_code == 201
    copy = post(admin, "/api/v1/price-lists/", {"name": "Listino copiato", "valid_from": "2030-01-01", "copy_from": price_list.id})
    assert copy.status_code == 201
    copied = PriceListItem.objects.filter(price_list_id=copy.json()["id"], kind="by_product")
    assert {item.by_product_id for item in copied} == {product.id}


def test_a_by_product_item_is_never_a_charge_of_a_partita(admin):
    product = ByProductFactory()
    price_list = PriceListFactory(valid_from=timezone.localdate() - timedelta(days=60))
    item = PriceListItemFactory(price_list=price_list, kind="by_product", code="NOC20", unit="piece", vat_rate=D("22.00"),
                                by_product=product)
    ticket = QueueTicketFactory(status="completed")
    assert item.id not in [row["id"] for row in pricing.available_items(ticket)]
    with pytest.raises(pricing.ChargesError) as refused:
        pricing.add_line(ticket, item.id, "1", actor=admin.user)
    assert refused.value.code == "invalid_item"


# --- the policy ---------------------------------------------------------------------------------


@pytest.mark.parametrize("role", ROLES + (None,))
def test_the_policy_section_is_read_by_the_staff_and_written_by_the_admins(role):
    client = _client(role)
    read = client.get(POLICY)
    write = patch(client, POLICY, {"byproduct_unverified_sale": "block"})
    assert read.status_code == (200 if role in STAFF else 403)
    assert write.status_code == (200 if role in ADMINS else 403)
    if role in STAFF:
        assert read.json()["byproduct_unverified_sale"] == "confirm"  # the default


def test_the_policy_patch_validates_and_audits(admin):
    for body in ({"byproduct_unverified_sale": "maybe"}, {"payment_document_policy": "warn"}, {}):
        response = patch(admin, POLICY, body)
        assert (response.status_code, response.json()["code"]) == (400, "invalid_policy")
    response = patch(admin, POLICY, {"byproduct_unverified_sale": "warn"})
    assert response.status_code == 200
    assert (response.json()["byproduct_unverified_sale"], response.json()["updated_by_username"]) == ("warn", admin.user.username)
    event = AuditEvent.objects.get(event_type="policy.changed")
    # the whole section in before and after: with the pomace fields of wave G (G0-3)
    pomace = {"sian_pomace_percent": None, "pomace_ownership_default": "mill", "pomace_value_per_tonne": None}
    assert (event.payload, event.before, event.after) == (
        {"section": "byproducts", "fields": ["byproduct_unverified_sale"]},
        {"byproduct_unverified_sale": "confirm", **pomace}, {"byproduct_unverified_sale": "warn", **pomace})


# --- the periodic report ------------------------------------------------------------------------


def test_the_report_gives_the_kg_of_pit_sold_per_month_without_the_voided_sales(office):
    pit = ByProductFactory(code="NOC20")
    other = ByProductFactory(code="ALT10", kind="other", unit_weight_kg=D("10.000"))
    today = timezone.localdate()
    for units, voided, product in ((10, False, pit), (5, False, pit), (7, True, pit), (3, False, other)):
        line = ByProductSaleLineFactory(product=product, units=units, sale__sold_on=today,
                                        sale__voided_at=timezone.now() if voided else None)
        ByProductMovementFactory(product=product, kind="sale", direction=-1, units=units, sale=line.sale)
    body = office.get("/api/v1/byproducts/report/").json()
    assert [(row["period"], row["code"], row["units"], row["kg"], row["sales_count"]) for row in body["rows"]] == [
        (today.strftime("%Y-%m"), "NOC20", 15, "300.00", 2)]
    assert (body["totals"]["units"], body["totals"]["kg"], body["totals"]["sales_count"]) == (15, "300.00", 2)
    everything = office.get(f"/api/v1/byproducts/report/?kind=all&group=day&date_from={today}&date_to={today}").json()
    assert [(row["period"], row["code"], row["kg"]) for row in everything["rows"]] == [
        (today.isoformat(), "ALT10", "30.00"), (today.isoformat(), "NOC20", "300.00")]
    assert office.get("/api/v1/byproducts/report/?group=week").status_code == 400
    assert office.get(f"/api/v1/byproducts/report/?date_from={today}&date_to={today - timedelta(days=1)}").status_code == 400
    assert _client(R.ROLE_VIEWER).get("/api/v1/byproducts/report/").status_code == 403


def test_the_audit_of_the_articles_and_movements_names_nobody(admin):
    customer = CustomerFactory(full_name="Giuseppina Abbracciavento")
    product = ByProductFactory()
    post(admin, movements_url(product), {"units": 5})
    payloads = json.dumps([[event.payload, event.before, event.after] for event in AuditEvent.objects.all()])
    assert customer.full_name not in payloads


# --- fix round of wave F: values that are not a choice, the scope of "other" ---------------------


@pytest.mark.parametrize("kind", [["adjustment_out"], {"kind": "production"}, [], 7])
def test_a_movement_kind_that_is_not_a_string_is_a_400_never_a_500(office, kind):
    """Security review, BASSO 9: a ``kind`` sent as a list or an object was looked up in a dict
    (TypeError, 500); it is 400 ``invalid_kind`` and nothing is written."""
    product = ByProductFactory()
    response = post(office, movements_url(product), {"units": 3, "kind": kind})
    assert (response.status_code, response.json()["code"], response.json()["field"]) == (400, "invalid_kind", "kind")
    assert not BM.objects.exists()


@pytest.mark.parametrize("body, code", [
    ({"kind": ["other"]}, "invalid_kind"),
    ({"kind": {"value": "other"}}, "invalid_kind"),
    ({"classification": ["waste"], "classification_note": "Non risponde all'Allegato X"}, "invalid_classification"),
])
def test_an_article_choice_that_is_not_a_string_is_a_400_never_a_500(admin, body, code):
    created = post(admin, PRODUCTS, {"code": "N1", "name": "Nocciolino", "unit_weight_kg": "20", **body})
    assert (created.status_code, created.json()["code"]) == (400, code)
    assert not ByProduct.objects.exists()
    product = ByProductFactory()
    changed = patch(admin, f"{PRODUCTS}{product.id}/", body)
    assert (changed.status_code, changed.json()["code"]) == (400, code)
    product.refresh_from_db()
    assert (product.kind, product.classification) == ("nocciolino", "unverified")


@pytest.mark.parametrize("name", [
    "Sansa vergine", "sansa esausta in sacchi", "Olio di SANSA", "Sanse denocciolate", "Acque di vegetazione",
    "acqua  di   vegetazione filtrata",
])
def test_an_other_by_product_is_never_sansa_or_vegetation_water(admin, name):
    """Domain review: ``other`` is only a solid by-product that is not waste; sansa and vegetation
    water have their own SIAN codes (G*/TG*) and rules: 400 ``kind_not_solid_byproduct``, on
    creation and on a change of the name or of the kind."""
    response = post(admin, PRODUCTS, {"code": "ALT1", "name": name, "kind": "other", "unit_weight_kg": "20"})
    assert (response.status_code, response.json()["code"], response.json()["field"]) == (400, "kind_not_solid_byproduct",
                                                                                          "name")
    assert "G*/TG*" in response.json()["detail"]
    assert not ByProduct.objects.exists()
    other = ByProductFactory(code="ALT2", name="Foglie di olivo", kind="other")
    renamed = patch(admin, f"{PRODUCTS}{other.id}/", {"name": name})
    assert (renamed.status_code, renamed.json()["code"]) == (400, "kind_not_solid_byproduct")
    # the pit is separated from the sansa: its name may say so, but it never becomes "other"
    pit = ByProductFactory(code="NOC9", name=name, kind="nocciolino")
    rekinded = patch(admin, f"{PRODUCTS}{pit.id}/", {"kind": "other"})
    assert (rekinded.status_code, rekinded.json()["code"]) == (400, "kind_not_solid_byproduct")
    assert ByProduct.objects.get(pk=other.pk).name == "Foglie di olivo"
    assert ByProduct.objects.get(pk=pit.pk).kind == "nocciolino"
    assert not AuditEvent.objects.filter(event_type__in=["byproduct.product_created", "byproduct.product_updated"]).exists()


def test_the_pit_and_the_other_solid_by_products_keep_their_names(admin):
    pit = post(admin, PRODUCTS, {"code": "NOC20", "name": "Nocciolino dalla sansa denocciolata", "unit_weight_kg": "20"})
    assert (pit.status_code, pit.json()["kind"]) == (201, "nocciolino")
    leaves = post(admin, PRODUCTS, {"code": "FOG10", "name": "Foglie di olivo", "kind": "other", "unit_weight_kg": "10"})
    assert leaves.status_code == 201, leaves.content
    renamed = patch(admin, f"{PRODUCTS}{leaves.json()['id']}/", {"name": "Foglie e rametti di olivo", "is_active": False})
    assert (renamed.status_code, renamed.json()["name"]) == (200, "Foglie e rametti di olivo")
