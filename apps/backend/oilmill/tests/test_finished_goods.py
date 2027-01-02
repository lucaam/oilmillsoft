"""WH-E, the lots of the mill and the finished-goods warehouse (docs/specs/parere-ondata-h.md §4.2 points
2, 8; §4.5 E-09, E-10): the L/L1 of the mill's own oil, its production into the warehouse, the exits
(gift S6, shop S9, emptying X back to a tank, breakage without a code), the returns in quarantine (C8),
the sale with a DDT ``product_sale`` (S1/S2/S3), the reversals, the stock never below zero under the
lot's lock, the events after the commit, the migrations 0125-0126 forward and back."""

import json
import threading
from datetime import timedelta

import pytest
from django.db import close_old_connections, connection, transaction
from django.test import Client
from django.utils import timezone

from oilmill.models import (
    AdminPolicy,
    AuditEvent,
    BottlingRun,
    DeliveryNote,
    FinishedGoodsMovement,
    IdempotencyKey,
    SianOperation,
    TankMovement,
    UserProfile,
)
from oilmill.services import bottling, bulk_oil, delivery_notes, finished_goods, stock
from oilmill.services.purchases import PurchaseError
from oilmill.services.sian import sources
from oilmill.tests import own_account_helpers as own
from oilmill.tests.bottling_helpers import ADMINS, ROLES, STAFF, criteria_lot, ddt, login, post
from oilmill.tests.factories import CustomerFactory, UserFactory
from oilmill.tests.label_helpers import (
    LOTS,
    MOVEMENTS,
    SALES,
    STOCK,
    D,
    R,
    mill_data,
    mill_lot,
    mill_oil,
    office_user,
    tank,
    three_quarter,
)
from oilmill.tests.lock_helpers import interleave
from oilmill.tests.retail_helpers import reseed

pytestmark = pytest.mark.django_db
FGM = FinishedGoodsMovement


@pytest.fixture
def office(client):
    return login(client, R.ROLE_OFFICE)


@pytest.fixture
def admin():
    return login(Client(), R.ROLE_ADMIN)


def _move(run, fmt, kind, units, **options):
    movement, _warnings = finished_goods.record({"run_id": run.id, "format_id": fmt.id, "kind": kind, "units": units, **options},
                                                actor=office_user())
    return movement


def _refused(call, status, code, error=finished_goods.FinishedGoodsError):
    with pytest.raises(error) as refused:
        call()
    assert (refused.value.status, refused.value.code) == (status, code), refused.value.as_dict()
    return refused.value


def _stock(run, fmt):
    return finished_goods.units_in_stock(run.id, fmt.id)


# --- E-09: a lot of the mill ----------------------------------------------------------------------


def test_e09_a_lot_of_the_mill_is_an_l_with_the_kg_of_the_tank_and_its_units_in_the_warehouse():
    storage = mill_oil("500.00", tank(code="P1", sian_code="P1"))
    run, warnings, fmt = mill_lot(storage, kg="82.44", units=120)
    assert (run.owner_id, run.order_id, run.liters_obtained, run.bulk_kg, run.density_implied) == (
        None, None, D("90.00"), D("82.44"), D("0.9160"))
    assert stock.balance(storage, owner=None) == D("417.56")
    spec = sources.spec_for(sources.run_key(run.id))
    assert (spec["code"], spec["customer_id"], spec["is_third_party"], spec["oil_kg"], spec["oil_liters"], spec["tank_id"]) == (
        "L", None, False, D("82.44"), D("90.00"), storage.id)
    line = SianOperation.objects.get(source_key=sources.run_key(run.id))
    assert (line.code.code, line.customer_id, line.oil_liters) == ("L", None, D("90.00"))
    (production,) = FGM.objects.filter(run=run)
    assert (production.kind, production.units, production.liters, production.direction) == ("production", 120, D("90.00"), 1)
    assert _stock(run, fmt) == 120
    event = AuditEvent.objects.get(event_type="bottling.run_recorded")
    assert (event.payload["customer_number"], event.payload["mill_lot"]) == (None, True)
    assert AuditEvent.objects.filter(event_type="finished_goods.movement_recorded", payload__kind="production").count() == 1


def test_e09_an_l1_of_dop_oil_is_refused(monkeypatch):
    monkeypatch.setattr(bottling, "lot_provenance", lambda storage: (False, "dop", "Terra di Bari", []))
    with pytest.raises(bottling.BottlingError) as refused:
        mill_lot(labelled=False)
    assert (refused.value.status, refused.value.code) == (409, "tl1_not_allowed_dop")
    assert not BottlingRun.objects.exists() and not FGM.objects.exists()


def test_a_lot_of_the_mill_needs_the_mills_oil_in_the_tank():
    customer = CustomerFactory()
    storage = tank()
    stock.move(kind=TankMovement.KIND_OPENING_BALANCE, tank=storage, owner=customer, kg=D("500.00"), actor=None,
               reason="Giacenza di avvio del cliente", occurred_at=timezone.now() - timedelta(days=30))
    with pytest.raises(stock.StockError) as refused:
        mill_lot(storage)
    assert (refused.value.status, refused.value.code) == (409, "stock_negative")


def test_the_lots_endpoint_records_a_lot_of_the_mill_and_shows_its_stock(office):
    storage = mill_oil()
    fmt = three_quarter()
    body = {"tank_id": storage.id, "bulk_kg": "82.44", "category": "evo", "lines": [{"format_id": fmt.id, "units": 120}],
            "best_before": bottling.tmc_proposal(timezone.localdate()).isoformat(), "harvest_campaign": "2026/2027"}
    made = post(office, LOTS, body)
    assert made.status_code == 201, made.content
    run = made.json()["run"]
    assert (run["mill_lot"], run["customer"], run["operation"], run["available_units"]) == (True, None, "L", 120)
    assert run["stock"] == [{"format": run["stock"][0]["format"], "produced_units": 120, "available_units": 120, "quarantine_units": 0}]
    listed = office.get(LOTS, {"open": 1}).json()["results"]
    assert [row["lot_code"] for row in listed] == [made.json()["lot_code"]]
    # a customer's lot is never in the mill's warehouse
    criteria_lot()
    assert [row["id"] for row in office.get(LOTS).json()["results"]] == [run["id"]]
    # the bottling lots list shows it too, without an owner
    rows = {row["id"]: row for row in office.get("/api/v1/bottling/lots/").json()["results"]}
    assert rows[run["id"]]["customer"] is None and rows[run["id"]]["lines"][0]["available_units"] == 120
    bad = post(office, LOTS, {**body, "lines": []})
    assert bad.status_code == 400 and bad.json()["code"] == "lines_required"


# --- E-10 and the exits ---------------------------------------------------------------------------


def test_e10_an_emptying_of_10_bottles_into_p3_is_an_x_of_7_50_liters_with_the_bulk_kg():
    run, _warnings, fmt = mill_lot()
    p3 = tank(code="P3", sian_code="P3")
    movement = _move(run, fmt, "emptying", 10, tank_id=p3.id, reason="Bottiglie con tappo difettoso")
    assert (movement.liters, movement.tank_movement.kg, movement.tank_movement.storage_tank_id, movement.category_end) == (
        D("7.50"), D("6.87"), p3.id, "evo")
    assert _stock(run, fmt) == 110
    assert stock.balance(p3, owner=None) == D("6.87")
    spec = sources.spec_for(sources.fg_movement_key(movement.id))
    assert (spec["code"], spec["oil_liters"], spec["oil_kg"], spec["tank_id"], spec["category"], spec["category_end"],
            spec["bottling_run_id"]) == ("X", D("7.50"), D("6.87"), p3.id, "evo", "evo", run.id)
    assert SianOperation.objects.get(source_key=sources.fg_movement_key(movement.id)).code.code == "X"
    # the load of the emptying is reversed only through it
    with pytest.raises(stock.StockError) as direct:
        stock.reverse(movement.tank_movement, reason="Storno diretto della botte", actor=office_user())
    assert (direct.value.code, direct.value.extra["action"]) == ("use_source_action", "reverse_finished_goods")
    reversal = finished_goods.reverse_movement(movement.id, {"reason": "Svuotamento registrato per errore"}, actor=office_user())
    assert (reversal.kind, reversal.direction, reversal.tank_movement.kind) == ("reversal", 1, "reversal")
    assert _stock(run, fmt) == 120 and stock.balance(p3, owner=None) == D("0.00")
    assert sources.spec_for(sources.fg_movement_key(movement.id)) is None
    assert not SianOperation.objects.filter(source_key=sources.fg_movement_key(movement.id)).exclude(status="cancelled").exists()


def test_the_exits_have_their_codes_and_never_take_more_than_the_stock():
    run, _warnings, fmt = mill_lot(units=20, kg="13.74")
    gift = _move(run, fmt, "gift", 2)
    shop = _move(run, fmt, "shop_transfer", 5)
    broken = _move(run, fmt, "breakage", 1, reason="Bottiglia caduta dal bancale")
    assert sources.spec_for(sources.fg_movement_key(gift.id))["code"] == "S6"
    assert sources.spec_for(sources.fg_movement_key(shop.id))["code"] == "S9"
    breakage = sources.spec_for(sources.fg_movement_key(broken.id))
    assert (breakage["code"], breakage["needs_code"], breakage["oil_liters"]) == (None, True, D("0.75"))
    assert _stock(run, fmt) == 12
    refused = _refused(lambda: _move(run, fmt, "gift", 13), 409, "lot_stock_negative")
    assert refused.extra == {"run_id": run.id, "format_id": fmt.id, "available_units": 12}
    assert _refused(lambda: _move(run, fmt, "breakage", 1), 400, "reason_required")
    _refused(lambda: _move(run, fmt, "emptying", 1, reason="Svuotamento senza botte"), 400, "tank_required")
    _refused(lambda: _move(run, fmt, "wholesale", 1), 400, "invalid_kind")  # only with a DDT
    _refused(lambda: _move(run, three_quarter(), "gift", 1), 400, "format_not_in_lot")


def _pending_lot(**options):
    """A lot of the mill of oil still "in attesa di classificazione", bottled with the confirmation."""
    return mill_lot(mill_oil(category="pending"), category="pending", acknowledge=["tl_unclassified"], **options)


def test_a_lot_reclassified_lampante_never_leaves_to_a_third_party_either(office):
    mill_data()
    run, _warnings, fmt = _pending_lot(units=20, kg="13.74")
    BottlingRun.objects.filter(pk=run.pk).update(category="lampante")  # its tank classified lampante
    buyer = CustomerFactory(full_name="Bottega degli Ulivi", country_code="IT")
    sold = post(office, SALES, {"customer_id": buyer.id, "lines": [{"run_id": run.id, "format_id": fmt.id, "units": 2}]})
    assert (sold.status_code, sold.json().get("code"), sold.json().get("category")) == (409, "category_lampante_sale", "lampante")
    for kind in ("gift", "retail_sale", "shop_transfer"):
        refused = _refused(lambda kind=kind: finished_goods.record_movement(run, fmt, kind=kind, units=1, occurred_at=None,
                                                                            actor=office_user()), 409, "category_lampante_sale")
        assert refused.extra == {"run_id": run.id, "lot_code": run.lot_code, "category": "lampante", "kind": kind}
    _move(run, fmt, "breakage", 1, reason="Bottiglia caduta dal bancale")
    assert _stock(run, fmt) == 19


def test_the_oil_in_attesa_di_classificazione_never_leaves_to_a_third_party(office):
    mill_data()
    run, _warnings, fmt = _pending_lot(units=20, kg="13.74")
    buyer = CustomerFactory(full_name="Bottega degli Ulivi", country_code="IT")
    sold = post(office, SALES, {"customer_id": buyer.id, "lines": [{"run_id": run.id, "format_id": fmt.id, "units": 2}]})
    assert sold.status_code == 409, sold.content
    assert (sold.json()["code"], sold.json()["run_id"], sold.json()["category"]) == ("category_unclassified_sale", run.id, "pending")
    for kind in ("gift", "retail_sale", "shop_transfer"):
        refused = _refused(lambda kind=kind: finished_goods.record_movement(run, fmt, kind=kind, units=1, occurred_at=None,
                                                                            actor=office_user()), 409, "category_unclassified_sale")
        assert refused.extra == {"run_id": run.id, "lot_code": run.lot_code, "category": "pending", "kind": kind}
    # what stays with the mill or goes back into a tank is no sale
    _move(run, fmt, "breakage", 1, reason="Bottiglia caduta dal bancale")
    assert _stock(run, fmt) == 19
    assert not FGM.objects.filter(kind__in=["wholesale", "gift", "retail_sale", "shop_transfer"]).exists()
    # the refused DDT took no number: the next sale is the first DDT of the year
    classified, _warnings, other = mill_lot()
    made = post(office, SALES, {"customer_id": buyer.id, "lines": [{"run_id": classified.id, "format_id": other.id, "units": 1}]})
    assert made.status_code == 201 and made.json()["note"]["number"] == 1


# --- the mill's own shop (S9): a classified lot only ------------------------------------------------


def _unsellable_lot(category, *, units=20):
    """A lot of the mill "in attesa" (bottled with the confirmation) or reclassified lampante with its tank."""
    run, _warnings, fmt = _pending_lot(units=units, kg="13.74")
    if category != "pending":
        BottlingRun.objects.filter(pk=run.pk).update(category=category)
    return BottlingRun.objects.get(pk=run.pk), fmt


def _old_shop_transfer(run, fmt, units):
    """An S9 of the lot written before the shop was refused to it (no check ran)."""
    return FGM.objects.create(run=run, format=fmt, units=units, liters=D("0.75") * units, kind=FGM.KIND_SHOP_TRANSFER,
                              direction=FGM.DIRECTION_OUT, occurred_at=timezone.now())


@pytest.mark.parametrize(("category", "code", "detail"), [
    ("pending", "category_unclassified_sale", "è in attesa di classificazione: non si vende, non si regala e non va al punto vendita."),
    ("lampante", "category_lampante_sale", "è olio lampante: non si vende, non si regala e non va al punto vendita."),
])
def test_a_lot_in_attesa_or_lampante_never_goes_to_the_mills_shop(office, category, code, detail):
    run, fmt = _unsellable_lot(category)
    answer = post(office, MOVEMENTS, {"run_id": run.id, "format_id": fmt.id, "kind": "shop_transfer", "units": 5})
    assert answer.status_code == 409, answer.content
    body = answer.json()
    assert {key: body.get(key) for key in ("code", "run_id", "lot_code", "category", "kind")} == {
        "code": code, "run_id": run.id, "lot_code": run.lot_code, "category": category, "kind": "shop_transfer"}
    assert body["detail"] == f"Il lotto {run.lot_code} {detail}"
    assert list(FGM.objects.filter(run=run).values_list("kind", flat=True)) == ["production"]
    assert not SianOperation.objects.filter(source_key__startswith="fg_movement:").exists()
    assert not AuditEvent.objects.filter(event_type="finished_goods.movement_recorded", payload__kind="shop_transfer").exists()
    assert _stock(run, fmt) == 20


@pytest.mark.parametrize("category", ["evo", "virgin"])
def test_a_classified_lot_goes_to_the_mills_shop_with_an_s9_in_litres(office, category):
    run, _warnings, fmt = mill_lot(mill_oil(category=category), units=20, kg="13.74", category=category)
    answer = post(office, MOVEMENTS, {"run_id": run.id, "format_id": fmt.id, "kind": "shop_transfer", "units": 5})
    assert answer.status_code == 201, answer.content
    s9 = SianOperation.objects.get(source_key=sources.fg_movement_key(answer.json()["movement"]["id"]))
    assert (s9.code.code, s9.status, s9.oil_liters, s9.bottling_run_id, s9.category) == ("S9", "draft", D("3.75"), run.id, category)
    assert _stock(run, fmt) == 15


@pytest.mark.parametrize("category", ["pending", "lampante"])
def test_a_lot_in_attesa_or_lampante_is_still_emptied_broken_and_takes_its_shop_returns_back(office, admin, category):
    run, fmt = _unsellable_lot(category)
    _old_shop_transfer(run, fmt, 4)
    empty = tank()
    emptied = post(office, MOVEMENTS, {"run_id": run.id, "format_id": fmt.id, "kind": "emptying", "units": 2, "tank_id": empty.id,
                                       "reason": "Svuotamento del lotto non vendibile"})
    assert emptied.status_code == 201, emptied.content
    x = SianOperation.objects.get(source_key=sources.fg_movement_key(emptied.json()["movement"]["id"]))
    assert (x.code.code, x.oil_liters, x.category, x.category_end, x.tank_id) == ("X", D("1.50"), category, category, empty.id)
    broken = post(admin, MOVEMENTS, {"run_id": run.id, "format_id": fmt.id, "kind": "breakage", "units": 1,
                                     "reason": "Bottiglia caduta dal bancale"})
    assert broken.status_code == 201, broken.content
    back = post(office, MOVEMENTS, {"run_id": run.id, "format_id": fmt.id, "kind": "return", "units": 4,
                                    "reason": "Confezioni rientrate dal punto vendita"})
    assert back.status_code == 201, back.content
    assert (back.json()["movement"]["kind"], back.json()["movement"]["quarantine"]) == ("return", True)
    assert finished_goods.quarantine_by_format(run.id) == {fmt.id: 4}
    assert _stock(run, fmt) == 13  # 20 less the old S9 (4), the emptying (2), the breakage (1)


def test_the_reversal_of_an_old_shop_transfer_of_a_lot_in_attesa_is_never_blocked_by_its_category():
    run, fmt = _unsellable_lot("pending")
    old = _old_shop_transfer(run, fmt, 4)
    admin = login(Client(), R.ROLE_ADMIN)
    answer = post(admin, f"{MOVEMENTS}{old.id}/reverse/", {"reason": "Trasferimento al punto vendita non dovuto"})
    assert answer.status_code == 200, answer.content
    assert (answer.json()["movement"]["kind"], answer.json()["movement"]["reversed"]) == ("shop_transfer", True)
    assert _stock(run, fmt) == 20


@pytest.mark.django_db(transaction=True)
def test_a_shop_transfer_reads_the_lots_category_under_the_lots_lock(monkeypatch):
    """The lot turns lampante while the S9's form is open: the S9 waits at the lot's lock and reads it lampante."""
    reseed()
    run, _warnings, fmt = mill_lot(units=20, kg="13.74")
    opened = BottlingRun.objects.get(pk=run.pk)  # the lot as the form read it: extra vergine

    def declassify():
        with transaction.atomic():
            finished_goods.lock_runs(run.id)
            BottlingRun.objects.filter(pk=run.pk).update(category="lampante")

    lots = ((finished_goods, "lock_runs"),)
    shop = ("shop", lambda: finished_goods.record_movement(opened, fmt, kind="shop_transfer", units=5, occurred_at=None,
                                                           actor=office_user()), lots)
    result = interleave(monkeypatch, ("declassify", declassify, lots), shop, refusals=(finished_goods.FinishedGoodsError,))
    assert not result["errors"], result
    assert result["overlap"] == "follower_waiting", result
    assert result["outcomes"] == {"declassify": "ok", "shop": "category_lampante_sale"}
    assert not FGM.objects.filter(run_id=run.id, kind="shop_transfer").exists()
    connection.close()


def test_a_lampante_lot_emptied_into_its_own_tank_is_sold_in_bulk_to_an_oil_company_only(monkeypatch):
    own.setup(monkeypatch)
    run, fmt = _unsellable_lot("lampante")
    only_lampante = tank()
    _move(run, fmt, "emptying", 20, tank_id=only_lampante.id, reason="Svuotamento del lotto lampante per la raffineria")
    assert stock.balance(only_lampante, owner=None) == D("13.74")

    def sell(buyer):
        return bulk_oil.record_bulk_sale({"buyer_id": buyer.id, "lines": [{"tank_id": only_lampante.id, "kg": "10.00",
                                                                           "unit_price": "3.5000", "vat_rate": "4.00"}]},
                                         actor=own.office())

    private = own.supplier("IT", regime="private", vat_number="01234567897")
    with pytest.raises(PurchaseError) as refused:
        sell(private)
    assert (refused.value.status, refused.value.code) == (409, "bulk_to_consumer_forbidden")
    refinery = own.buyer("IT")
    sale, _warnings = sell(refinery)
    s1 = SianOperation.objects.get(source_key=sources.sale_key(sale.lines.get().id))
    assert (s1.code.code, s1.oil_kg, s1.oil_liters, s1.category, s1.origin_code_end, s1.customer_id) == (
        "S1", D("10.00"), None, "lampante", "", refinery.id)
    assert stock.balance(only_lampante, owner=None) == D("3.74")


# --- a lampante lot emptied into oil of another category: a confirmation, then the O1 of the tank ------


def _empty(client, run, fmt, storage, **options):
    return post(client, MOVEMENTS, {"run_id": run.id, "format_id": fmt.id, "kind": "emptying", "units": 2, "tank_id": storage.id,
                                    "reason": "Svuotamento del lotto lampante", **options})


def _mismatch(storage, categories):
    return {"detail": "La botte contiene olio di un'altra categoria: conferma lo svuotamento.", "code": "confirmation_required",
            "warnings": [{"code": "emptying_category_mismatch", "severity": "warning", "tank_id": storage.id,
                          "tank_categories": categories}]}


def test_a_lampante_lot_emptied_into_extra_virgin_oil_asks_a_confirmation_then_warns_of_the_o1(office):
    run, fmt = _unsellable_lot("lampante")
    evo = mill_oil("300.00", category="evo")

    asked = _empty(office, run, fmt, evo)
    other_confirmation = _empty(office, run, fmt, evo, acknowledge=["tank_mixed_origin"])

    assert (asked.status_code, asked.json()) == (409, _mismatch(evo, ["evo"]))
    assert (other_confirmation.status_code, other_confirmation.json()) == (409, _mismatch(evo, ["evo"]))
    assert list(FGM.objects.filter(run=run).values_list("kind", flat=True)) == ["production"]
    assert stock.balance(evo, owner=None) == D("300.00")
    assert not SianOperation.objects.filter(source_key__startswith="fg_movement:").exists()
    assert not AuditEvent.objects.filter(event_type="finished_goods.movement_recorded", payload__kind="emptying").exists()

    confirmed = _empty(office, run, fmt, evo, acknowledge=["emptying_category_mismatch"])

    assert confirmed.status_code == 201, confirmed.content
    assert confirmed.json()["warnings"] == [{"code": "tank_reclassification_needed", "severity": "warning", "tank_id": evo.id}]
    assert stock.balance(evo, owner=None) == D("301.37")
    x = SianOperation.objects.get(source_key=sources.fg_movement_key(confirmed.json()["movement"]["id"]))
    assert (x.code.code, x.category, x.category_end, x.tank_id) == ("X", "lampante", "lampante", evo.id)
    assert _stock(run, fmt) == 18
    # until the O1 the tank still holds its extra vergine: the next emptying asks again
    assert _empty(office, run, fmt, evo).json() == _mismatch(evo, ["evo", "lampante"])


def test_the_category_of_the_tank_is_the_registers_and_any_owners(office):
    run, fmt = _unsellable_lot("lampante")
    emptied_evo, _warnings, evo_fmt = mill_lot(units=20, kg="13.74")
    registered = tank()
    _move(emptied_evo, evo_fmt, "emptying", 4, tank_id=registered.id, reason="Svuotamento del lotto extravergine")
    customers = tank()
    stock.opening_balance(tank=customers, owner=CustomerFactory(), kg=D("200.00"), reason="Giacenza di avvio del cliente",
                          actor=None, category="virgin")

    assert _empty(office, run, fmt, registered).json() == _mismatch(registered, ["evo"])
    assert _empty(office, run, fmt, customers).json() == _mismatch(customers, ["virgin"])


@pytest.mark.parametrize("contents", ["empty", "lampante"])
def test_a_lampante_lot_emptied_into_an_empty_tank_or_lampante_oil_needs_no_confirmation(office, contents):
    run, fmt = _unsellable_lot("lampante")
    storage = tank() if contents == "empty" else mill_oil("300.00", category="lampante")

    emptied = _empty(office, run, fmt, storage)

    assert emptied.status_code == 201, emptied.content
    assert emptied.json()["warnings"] == []
    assert _stock(run, fmt) == 18


def test_an_extra_virgin_lot_emptied_into_extra_virgin_oil_needs_no_confirmation(office):
    run, _warnings, fmt = mill_lot(units=20, kg="13.74")

    emptied = _empty(office, run, fmt, mill_oil("300.00", category="evo"))

    assert emptied.status_code == 201, emptied.content
    assert emptied.json()["warnings"] == []


def test_a_return_waits_in_quarantine_and_never_exceeds_what_left():
    run, _warnings, fmt = mill_lot(units=20, kg="13.74")
    _move(run, fmt, "gift", 3)
    back = _move(run, fmt, "return", 2, reason="Reso del cliente per tappo")
    assert (back.quarantine, back.direction) == (True, 1)
    assert _stock(run, fmt) == 17 and finished_goods.quarantine_by_format(run.id) == {fmt.id: 2}
    assert sources.spec_for(sources.fg_movement_key(back.id))["code"] == "C8"
    refused = _refused(lambda: _move(run, fmt, "return", 2, reason="Altro reso del cliente"), 409, "return_exceeds_out")
    assert refused.extra["returnable_units"] == 1
    finished_goods.reverse_movement(back.id, {"reason": "Reso registrato per errore"}, actor=office_user())
    assert finished_goods.quarantine_by_format(run.id) == {}


def test_a_customers_lot_is_not_in_the_warehouse_and_an_l1_leaves_only_once_labelled():
    _customer, _storage, _order, customer_run, five, _one = criteria_lot()
    _refused(lambda: _move(customer_run, five, "gift", 1), 409, "lot_not_of_mill")
    run, _warnings, fmt = mill_lot(labelled=False)
    _refused(lambda: _move(run, fmt, "gift", 1), 409, "lot_unlabelled")
    _move(run, fmt, "breakage", 1, reason="Bottiglia rotta prima dell'etichettatura")  # not a sale
    run, _late = bottling.record_labelling(run.id, actor=office_user())
    labelling = sources.spec_for(sources.labelling_key(run.id))
    assert (labelling["code"], labelling["is_third_party"]) == ("L2", False)
    assert _move(run, fmt, "gift", 1).kind == "gift"


def test_the_reversals_follow_their_source():
    run, _warnings, fmt = mill_lot(units=20, kg="13.74")
    production = FGM.objects.get(run=run)
    refused = _refused(lambda: finished_goods.reverse_movement(production.id, {"reason": "Storno della produzione"},
                                                               actor=office_user()), 409, "use_source_action")
    assert refused.extra["action"] == "reverse_lot"
    gift = _move(run, fmt, "gift", 4)
    _refused(lambda: finished_goods.reverse_movement(gift.id, {}, actor=office_user()), 400, "reason_required")
    reversal = finished_goods.reverse_movement(gift.id, {"reason": "Omaggio non consegnato"}, actor=office_user())
    _refused(lambda: finished_goods.reverse_movement(gift.id, {"reason": "Omaggio non consegnato"}, actor=office_user()),
             409, "already_reversed")
    _refused(lambda: finished_goods.reverse_movement(reversal.id, {"reason": "Storno dello storno"}, actor=office_user()),
             409, "not_reversible")
    assert _stock(run, fmt) == 20
    # the lot is reversed only without other live movements; its production goes away with it
    other = _move(run, fmt, "gift", 1)
    with pytest.raises(finished_goods.FinishedGoodsError) as blocked:
        bottling.reverse_run(run.id, reason="Lotto registrato due volte", actor=office_user())
    assert (blocked.value.code, blocked.value.extra["movement_ids"]) == ("lot_has_movements", [other.id])
    finished_goods.reverse_movement(other.id, {"reason": "Omaggio non consegnato"}, actor=office_user())
    bottling.reverse_run(run.id, reason="Lotto registrato due volte", actor=office_user())
    assert _stock(run, fmt) == 0 and FGM.objects.filter(reverses=production).exists()
    _refused(lambda: _move(run, fmt, "gift", 1), 409, "lot_reversed")


def test_a_counter_sale_is_written_and_reversed_by_its_source_only():
    """The seam of WH-R: a ``retail_sale`` takes the stock under the lot's lock, without a SIAN line of
    its own (the weekly S0 is WH-R's); it is reversed by the void of its sale, never from the office."""
    run, _warnings, fmt = mill_lot(units=20, kg="13.74")
    sale, _warnings = finished_goods.record_movement(run, fmt, kind="retail_sale", units=3, occurred_at=None, actor=office_user())
    assert _stock(run, fmt) == 17 and sources.spec_for(sources.fg_movement_key(sale.id)) is None
    refused = _refused(lambda: finished_goods.reverse_movement(sale.id, {"reason": "Scontrino annullato"}, actor=office_user()),
                       409, "use_source_action")
    assert refused.extra["action"] == "void_retail_sale"
    reversal = finished_goods.reverse_for_source(sale.id, reason="Scontrino annullato al banco", actor=office_user())
    assert (reversal.kind, reversal.reverses_id, _stock(run, fmt)) == ("reversal", sale.id, 20)
    _refused(lambda: finished_goods.reverse_for_source(sale.id, reason="Scontrino annullato al banco", actor=office_user()),
             409, "already_reversed")
    production = FGM.objects.get(run=run, kind="production")
    _refused(lambda: finished_goods.reverse_for_source(production.id, reason="Storno della produzione", actor=office_user()),
             409, "not_reversible")


# --- the sale with a DDT --------------------------------------------------------------------------


def test_a_sale_of_the_mills_packages_is_a_ddt_product_sale_with_s1_and_its_void_brings_them_back(office):
    mill_data()
    run, _warnings, fmt = mill_lot()
    buyer = CustomerFactory(full_name="Bottega degli Ulivi", country_code="IT")
    made = post(office, SALES, {"customer_id": buyer.id, "lines": [{"run_id": run.id, "format_id": fmt.id, "units": 24}]})
    assert made.status_code == 201, made.content
    note = made.json()["note"]
    assert (note["kind"], note["total_units"], note["total_liters"], note["reason"]) == ("product_sale", 24, "18.00",
                                                                                       "Vendita olio confezionato")
    assert _stock(run, fmt) == 96
    sale = FGM.objects.get(kind="wholesale")
    assert (sale.delivery_note_id, sale.units, sale.liters) == (note["id"], 24, D("18.00"))
    spec = sources.spec_for(sources.ddt_key(note["id"], run.id))
    assert (spec["code"], spec["oil_liters"], spec["customer_id"], spec["is_third_party"], spec["document_number"]) == (
        "S1", D("18.00"), buyer.id, False, note["label"])
    assert "Bottega" not in json.dumps(AuditEvent.objects.get(event_type="ddt.issued").payload)
    _refused(lambda: finished_goods.reverse_movement(sale.id, {"reason": "Vendita da annullare"}, actor=office_user()),
             409, "use_source_action")
    delivery_notes.void(note["id"], reason="Ordine annullato dal cliente", actor=UserFactory(role=R.ROLE_ADMIN))
    assert _stock(run, fmt) == 120 and sources.spec_for(sources.ddt_key(note["id"], run.id)) is None
    # a buyer in another EU state: S2
    foreign = CustomerFactory(full_name="Épicerie Fine", country_code="FR")
    note, _warnings = delivery_notes.issue_product_sale(customer=foreign, lines=[{"run_id": run.id, "format_id": fmt.id, "units": 1}],
                                                        actor=office_user())
    assert sources.spec_for(sources.ddt_key(note.id, run.id))["code"] == "S2"


def test_a_sale_refuses_the_lots_of_customers_and_more_than_the_stock(office):
    mill_data()
    run, _warnings, fmt = mill_lot(units=10, kg="6.87")
    buyer = CustomerFactory(full_name="Bottega degli Ulivi")
    over = post(office, SALES, {"customer_id": buyer.id, "lines": [{"run_id": run.id, "format_id": fmt.id, "units": 11}]})
    assert over.status_code == 409 and over.json()["code"] == "lot_stock_negative" and over.json()["available_units"] == 10
    customer, _storage, _order, customer_run, five, _one = criteria_lot()
    theirs = post(office, SALES, {"customer_id": buyer.id, "lines": [{"run_id": customer_run.id, "format_id": five.id, "units": 1}]})
    assert theirs.status_code == 409 and theirs.json()["code"] == "lot_not_of_mill"
    # a DDT giving a customer's oil back never carries a lot of the mill
    with pytest.raises(bottling.BottlingError) as mixed:
        ddt(customer, [(run, fmt, 1)])
    assert mixed.value.code == "ddt_customer_mismatch"
    assert not DeliveryNote.objects.filter(kind="product_sale").exists()


def test_the_sale_answers_are_never_cached(office):
    mill_data()
    run, _warnings, fmt = mill_lot(units=10, kg="6.87")
    buyer = CustomerFactory(full_name="Bottega degli Ulivi")
    made = post(office, SALES, {"customer_id": buyer.id, "lines": [{"run_id": run.id, "format_id": fmt.id, "units": 1}]})
    refused = post(office, SALES, {"customer_id": buyer.id, "lines": [{"run_id": run.id, "format_id": fmt.id, "units": 99}]})
    assert [(answer.status_code, answer["Cache-Control"]) for answer in (made, refused)] == [(201, "no-store"), (409, "no-store")]


# --- the API --------------------------------------------------------------------------------------


def test_the_movements_api_records_lists_and_reverses(office, admin):
    run, _warnings, fmt = mill_lot(units=20, kg="13.74")
    made = post(admin, MOVEMENTS, {"run_id": run.id, "format_id": fmt.id, "kind": "gift", "units": 2})
    assert made.status_code == 201, made.content
    movement = made.json()["movement"]
    assert (movement["kind"], movement["units"], movement["liters"], movement["reversible"]) == ("gift", 2, "1.50", True)
    for body, code in (({"run_id": run.id, "format_id": fmt.id, "kind": "sale", "units": 1}, "invalid_kind"),
                       ({"run_id": run.id, "format_id": fmt.id, "kind": "gift", "units": 0}, "invalid_quantity"),
                       ({"run_id": 0, "format_id": fmt.id, "kind": "gift", "units": 1}, "invalid_run"),
                       ({"run_id": run.id, "format_id": fmt.id, "kind": "gift", "units": 1, "occurred_at": "2999-01-01"}, "date_in_future"),
                       ({"run_id": run.id, "format_id": fmt.id, "kind": "gift", "units": 1, "document_date": "2999-01-01"}, "date_in_future"),
                       ({"run_id": run.id, "format_id": fmt.id, "kind": "gift", "units": 1, "document_date": "2026-02-30"}, "invalid_date")):
        answer = post(admin, MOVEMENTS, body)
        assert answer.status_code == 400 and answer.json()["code"] == code, (body, answer.content)
    listed = office.get(MOVEMENTS, {"run_id": run.id}).json()["results"]
    assert [row["kind"] for row in listed] == ["gift", "production"]
    stock_rows = office.get(STOCK).json()
    assert stock_rows["total_units"] == 18 and stock_rows["results"][0]["available_liters"] == "13.50"
    # the reversal follows the policy stock_adjustment_roles (ADMINS by default)
    url = f"{MOVEMENTS}{movement['id']}/reverse/"
    assert post(office, url, {"reason": "Omaggio non consegnato"}).status_code == 403
    reversed_ = post(admin, url, {"reason": "Omaggio non consegnato"})
    assert reversed_.status_code == 200 and reversed_.json()["movement"]["reversed"] is True
    AdminPolicy.objects.filter(pk=AdminPolicy.get_current().pk).update(stock_adjustment_roles="staff")
    gift = post(office, MOVEMENTS, {"run_id": run.id, "format_id": fmt.id, "kind": "gift", "units": 1}).json()["movement"]
    assert post(office, f"{MOVEMENTS}{gift['id']}/reverse/", {"reason": "Omaggio non consegnato"}).status_code == 200


@pytest.mark.parametrize("role", ROLES)
def test_the_finished_goods_api_by_role(role):
    run, _warnings, fmt = mill_lot(units=20, kg="13.74")
    client = login(Client(), role)
    staff = role in STAFF
    assert client.get(LOTS).status_code == (200 if staff else 403)
    assert client.get(STOCK).status_code == (200 if staff else 403)
    assert client.get(MOVEMENTS).status_code == (200 if staff else 403)
    assert post(client, MOVEMENTS, {"run_id": run.id, "format_id": fmt.id, "kind": "shop_transfer", "units": 1}).status_code == (
        201 if staff else 403)
    # a gift or a breakage: stock_adjustment_roles, the administrators by default
    assert post(client, MOVEMENTS, {"run_id": run.id, "format_id": fmt.id, "kind": "gift", "units": 1}).status_code == (
        201 if role in ADMINS else 403)
    assert post(client, SALES, {}).status_code == (400 if staff else 403)


def _gift_or_breakage(run, fmt, kind, units=1):
    return {"run_id": run.id, "format_id": fmt.id, "kind": kind, "units": units, "reason": "Bottiglia caduta dal bancale"}


@pytest.mark.parametrize("kind", ["gift", "breakage"])
def test_a_gift_or_a_breakage_follows_the_policy_stock_adjustment_roles(office, admin, kind):
    # the packages leave with no counterparty nor document: an adjustment, as in the other warehouses
    run, _warnings, fmt = mill_lot(units=20, kg="13.74")
    refused = post(office, MOVEMENTS, _gift_or_breakage(run, fmt, kind))
    assert refused.status_code == 403, refused.content
    assert not FGM.objects.filter(run=run, kind=kind).exists() and _stock(run, fmt) == 20
    assert not AuditEvent.objects.filter(event_type="finished_goods.movement_recorded", payload__kind=kind).exists()
    made = post(admin, MOVEMENTS, _gift_or_breakage(run, fmt, kind))
    assert made.status_code == 201, made.content
    assert (made.json()["movement"]["kind"], _stock(run, fmt)) == (kind, 19)
    AdminPolicy.objects.filter(pk=AdminPolicy.get_current().pk).update(stock_adjustment_roles="staff")
    allowed = post(office, MOVEMENTS, _gift_or_breakage(run, fmt, kind, units=2))
    assert allowed.status_code == 201, allowed.content
    assert (allowed.json()["movement"]["created_by"], _stock(run, fmt)) == (office.user.username, 17)


def test_the_office_still_records_a_shop_transfer_an_emptying_and_a_return(office):
    run, _warnings, fmt = mill_lot(units=20, kg="13.74")
    shop = post(office, MOVEMENTS, {"run_id": run.id, "format_id": fmt.id, "kind": "shop_transfer", "units": 4})
    assert shop.status_code == 201, shop.content
    emptied = post(office, MOVEMENTS, {"run_id": run.id, "format_id": fmt.id, "kind": "emptying", "units": 2, "tank_id": tank().id,
                                       "reason": "Svuotamento per riconfezionare"})
    assert emptied.status_code == 201, emptied.content
    back = post(office, MOVEMENTS, {"run_id": run.id, "format_id": fmt.id, "kind": "return", "units": 1,
                                    "reason": "Confezione rientrata dal punto vendita"})
    assert back.status_code == 201, back.content
    assert [row.kind for row in FGM.objects.filter(run=run).exclude(kind=FGM.KIND_PRODUCTION).order_by("id")] == [
        "shop_transfer", "emptying", "return"]
    assert _stock(run, fmt) == 14  # 20 less the S9 (4) and the emptying (2); the return waits in quarantine


def test_a_stored_gift_is_never_replayed_to_a_role_the_policy_no_longer_allows(office, admin):
    # the permissions run before @idempotent: a retry with the key of a 201 is refused once the role may not
    run, _warnings, fmt = mill_lot(units=20, kg="13.74")
    AdminPolicy.objects.filter(pk=AdminPolicy.get_current().pk).update(stock_adjustment_roles="staff")
    key, body = "5f0c7a4e-8d2b-4c1a-9e3f-2b7d6a1c0e94", _gift_or_breakage(run, fmt, "gift")
    assert post(office, MOVEMENTS, body, HTTP_IDEMPOTENCY_KEY=key).status_code == 201
    AdminPolicy.objects.filter(pk=AdminPolicy.get_current().pk).update(stock_adjustment_roles="admins")
    retried = post(office, MOVEMENTS, body, HTTP_IDEMPOTENCY_KEY=key)
    assert retried.status_code == 403 and "Idempotent-Replayed" not in retried.headers, retried.content
    # nor to an administrator demoted to the office
    other = "0b6e2f1d-3c4a-4e5b-8f7a-9d1c2b3a4e5f"
    assert post(admin, MOVEMENTS, body, HTTP_IDEMPOTENCY_KEY=other).status_code == 201
    UserProfile.objects.filter(user=admin.user).update(role=R.ROLE_OFFICE)
    demoted = post(admin, MOVEMENTS, body, HTTP_IDEMPOTENCY_KEY=other)
    assert demoted.status_code == 403 and "Idempotent-Replayed" not in demoted.headers, demoted.content
    assert IdempotencyKey.objects.filter(key__in=[key, other]).count() == 2 and _stock(run, fmt) == 18


def test_the_events_leave_after_the_commit_with_ids_only(admin, monkeypatch, django_capture_on_commit_callbacks):
    from oilmill import realtime

    sent = []
    monkeypatch.setattr(realtime, "async_to_sync", lambda send: lambda group, message: sent.append((group, message["payload"])))
    run, _warnings, fmt = mill_lot(units=20, kg="13.74")
    with django_capture_on_commit_callbacks(execute=False) as callbacks:
        made = post(admin, MOVEMENTS, {"run_id": run.id, "format_id": fmt.id, "kind": "gift", "units": 1})
    assert made.status_code == 201 and callbacks and not sent  # nothing before the commit
    for callback in callbacks:
        callback()
    events = [payload for group, payload in sent if payload["event"] == "finished_goods.updated"]
    assert {"run_id": run.id, "movement_id": made.json()["movement"]["id"]}.items() <= events[0].items()

    def broken_layer():
        raise ConnectionError("redis down")

    monkeypatch.setattr(realtime, "get_channel_layer", broken_layer)
    with django_capture_on_commit_callbacks(execute=True):
        again = post(admin, MOVEMENTS, {"run_id": run.id, "format_id": fmt.id, "kind": "gift", "units": 1})
    assert again.status_code == 201  # Redis down never fails a movement


@pytest.mark.django_db(transaction=True)
def test_two_simultaneous_exits_never_take_the_stock_below_zero():
    run, _warnings, fmt = mill_lot(units=20, kg="13.74")
    users = [UserFactory(role=R.ROLE_ADMIN) for _ in range(2)]
    barrier = threading.Barrier(2)
    results = []

    def go(user):
        close_old_connections()
        client = Client()
        client.force_login(user)
        barrier.wait()
        answer = post(client, MOVEMENTS, {"run_id": run.id, "format_id": fmt.id, "kind": "gift", "units": 15})
        results.append(answer.status_code)
        connection.close()

    threads = [threading.Thread(target=go, args=(user,)) for user in users]
    for thread in threads:
        thread.start()
    for thread in threads:
        thread.join()
    assert sorted(results) == [201, 409]
    assert finished_goods.units_in_stock(run.id, fmt.id) == 5
