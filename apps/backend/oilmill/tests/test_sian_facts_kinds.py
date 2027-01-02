"""The facts without a line of every kind follow ``sources.spec_for``: the list returns every fact that registers a line
and none that registers nothing, and its search finds each one by the code and the subject of its line. One fact (or
two, one registering nothing) of each kind, built through the services, every register line then removed. Time fixed
on 25/11/2026 10:00 Europe/Rome."""

from datetime import date, timedelta

import pytest
from django.utils import timezone

from oilmill.models import (
    AdminPolicy,
    BulkOilSaleLine,
    Campaign,
    OilPurchase,
    PomaceInventory,
    PomaceMovement,
    QueueTicket,
    RetailSaleLine,
    SianOperation,
    TankMovement,
)
from oilmill.services import bottling, bulk_oil, delivery_notes, finished_goods, molenda, pomace, stock
from oilmill.services.sian import certifications, classifications, facts, register, sources
from oilmill.tests import own_account_helpers as own
from oilmill.tests import pomace_helpers as wh
from oilmill.tests import retail_helpers
from oilmill.tests.bottling_helpers import criteria_lot, ddt, mill_data
from oilmill.tests.factories import UserFactory
from oilmill.tests.label_helpers import mill_lot, mill_oil
from oilmill.tests.sian_helpers import NOW, TODAY, D, complete, deposit, login, producer, tank
from oilmill.tests.stock_helpers import price_list

pytestmark = pytest.mark.django_db
SINCE = date(2025, 7, 1)
REASON = "Analisi chimico-fisica e panel test"
NO_ANALYSIS = {"acknowledge": ["analysis_missing"], "override_reason": "Analisi registrata fuori dal gestionale"}
DOP = {"certification": "dop", "certification_name": "Terra di Bari"}
# the kinds whose code the search reads without the fact's line (a movement's code rests on its whole register)
UNCODED = ("movement", "mix", "declass")


@pytest.fixture(autouse=True)
def fixed_time(monkeypatch):
    own.setup(monkeypatch)
    mill_data()
    AdminPolicy.objects.filter(pk=1).update(classification_analysis_required="confirm", sian_pomace_percent=D("40.00"))


def _admin():
    return UserFactory(role="admin")


def _batch_third():
    complete()
    deposit(tank(), customer=producer())


def _batch_own():
    for olives in ("1250.000", "800.000"):
        ticket = own.own_partita([own.own_weighing(own.supplier(), olives)])
        own.mill(ticket, own.tank())
    QueueTicket.objects.filter(pk=ticket.pk).update(olives_kg=0)  # a milling without olives registers no B3


def _movement():
    admin, source, customer = _admin(), tank(), producer()
    deposit(source, customer=customer, kg="100.00", actor=admin)
    stock.transfer(from_tank=source, to_tank=tank(), owner=customer, kg=D("10.00"), reason="Travaso nella botte vuota", actor=admin)
    bulk_oil.record_oil_purchase({"supplier_id": own.supplier().id, "tank_id": own.tank().id, "kg": "500.00", "category": "evo"},
                                 actor=own.office())


def _mix():
    admin, storage, customer = _admin(), tank(), producer()
    deposit(storage, customer=customer, kg="100.00", actor=admin, weighing_fields=DOP)
    _ticket, batch = complete(customer=customer, kg="20.00", actor=admin)
    stock.change_destination(batch.id, sian_mode="t0b", tank_id=storage.id, actor=admin, acknowledge=["tank_mixed_origin"])


def _run():
    mill_lot()
    criteria_lot(producer())
    _customer, _storage, _order, run, _five, _one = criteria_lot(producer(), labelled=False)
    bottling.record_labelling(run.id, actor=own.office())
    # a TL1 labelled today whose packages all went back with a DDT dated yesterday: its TL2 labels nothing
    customer, _storage, _order, gone, five, one = criteria_lot(producer(), labelled=False, performed_at=NOW - timedelta(days=2))
    bottling.record_labelling(gone.id, actor=own.office())
    ddt(customer, [(gone, five, 29), (gone, one, 5)], issued_on=(TODAY - timedelta(days=1)).isoformat(),
        backdate_reason="DDT compilato a mano il giorno prima")


def _ddt():
    customer, _storage, _order, run, five, _one = criteria_lot(producer())
    ddt(customer, [(run, five, 2)])
    lot, _warnings, fmt = mill_lot()
    delivery_notes.issue_product_sale(customer=own.buyer(), lines=[{"run_id": lot.id, "format_id": fmt.id, "units": 24}],
                                      actor=own.office())


def _settlement():
    price_list()
    AdminPolicy.objects.filter(pk=1).update(molenda_tank_required=False)
    admin = _admin()
    ticket, _batch = complete(kg="48.00", actor=admin)
    molenda.record(ticket.id, actor=admin, payment_mode="oil", acknowledge=["molenda_without_tank"])


def _declass():
    admin, source, dop_tank, customer = _admin(), tank(), tank(), producer()
    deposit(source, customer=customer, kg="100.00", actor=admin)
    deposit(dop_tank, customer=producer(), kg="50.00", actor=admin, weighing_fields=DOP)
    stock.transfer(from_tank=source, to_tank=dop_tank, owner=customer, kg=D("10.00"), reason="Travaso nella botte del DOP",
                   actor=admin, acknowledge=["tank_mixed_origin"])


def _classification():
    classifications.record({"tank_id": mill_oil(category="pending").id, "category_to": "evo", "reason": REASON, **NO_ANALYSIS},
                           actor=_admin())


def _lot_classification():
    storage = mill_oil(category="pending", days=30)
    lots = []
    for days in (2, 1):
        run, _warnings, fmt = mill_lot(storage, kg="6.87", units=10, fmt=lots[0][1] if lots else None, category="pending",
                                       acknowledge=["tl_unclassified"], performed_at=timezone.now() - timedelta(days=days))
        lots.append((run, fmt))
    # every bottle of the second lot broken before the classification: its O0 registers nothing
    finished_goods.record_movement(lots[1][0], lots[1][1], kind="breakage", units=10, occurred_at=timezone.now() - timedelta(hours=1),
                                   actor=own.office(), reason="Bancale caduto dal carrello")
    classifications.record({"tank_id": storage.id, "category_to": "evo", "reason": REASON, **NO_ANALYSIS}, actor=_admin())


def _pomace():
    PomaceMovement.objects.create(kind=PomaceMovement.KIND_OPENING_BALANCE, direction=PomaceMovement.DIRECTION_IN, kg=D("5000.00"),
                                  occurred_at=NOW - timedelta(days=20), campaign=Campaign.for_date(TODAY),
                                  reason="Giacenza iniziale verificata")
    pomace.record_exit({"destination": "pomace_plant", "kg": "321.00", "counterparty_id": wh.company().id}, actor=own.office())
    pomace.record_inventory({"physical_kg": "4000.00"}, actor=own.office())


def _intake():
    own.own_weighing(own.supplier())
    own.own_weighing(None, "50.000")  # the own harvest (AP)
    own.policy(a1_aggregation="daily_per_supplier")
    own.own_weighing(own.supplier(), "400.000")


def _sale():
    storage = own.tank()
    bulk_oil.record_oil_purchase({"supplier_id": own.supplier().id, "tank_id": storage.id, "kg": "6000.00", "category": "evo"},
                                 actor=own.office())
    bulk_oil.record_bulk_sale({"buyer_id": own.buyer().id, "lines": [{"tank_id": storage.id, "kg": "5000.00",
                                                                     "unit_price": "8.0000", "vat_rate": "4.00"}]},
                              actor=own.office())


def _retail():
    run, _fmt, item_article, _price = retail_helpers.counter()
    retail_helpers.sold(run, item_article, 2, issued_on=TODAY)


def _fg_movement():
    run, _warnings, fmt = mill_lot()
    finished_goods.record_movement(run, fmt, kind="gift", units=2, occurred_at=None, actor=own.office())


def _dop_cert():
    storage = own.tank()
    bulk_oil.record_oil_purchase({"supplier_id": own.supplier().id, "tank_id": storage.id, "kg": "500.00", "category": "evo",
                                  "purchased_at": (timezone.now() - timedelta(days=20)).isoformat(), **DOP}, actor=own.office())
    certifications.record({"tank_id": storage.id, "kg": "500.00", "certificate_number": "CERT-2026-118",
                           "certificate_date": (TODAY - timedelta(days=2)).isoformat(), "certifying_body": "Organismo di controllo Prova",
                           "certified_at": (timezone.now() - timedelta(days=2)).isoformat()}, actor=own.office())


BUILDERS = {
    "batch_third": (_batch_third, "batch"), "batch_own": (_batch_own, "batch"), "movement": (_movement, "movement"),
    "mix": (_mix, "mix"), "run": (_run, "run"), "ddt": (_ddt, "ddt"), "settlement": (_settlement, "settlement"),
    "declass": (_declass, "declass"), "classification": (_classification, "classification"),
    "lot_classification": (_lot_classification, "classification"), "pomace": (_pomace, "pomace"),
    "pomace_inventory": (_pomace, "pomace_inventory"), "intake": (_intake, "intake"), "intake_day": (_intake, "intake_day"),
    "sale": (_sale, "sale"), "retail": (_retail, "retail"), "fg_movement": (_fg_movement, "fg_movement"),
    "dop_cert": (_dop_cert, "dop_cert"),
}


def _searched(needle) -> set:
    return {key for key, _reason in facts.facts_without_line({"since": SINCE.isoformat(), "q": needle})}


@pytest.mark.parametrize("name", list(BUILDERS))
def test_the_facts_without_a_line_of_each_kind_are_those_whose_fact_registers_a_line(name):
    build, kind = BUILDERS[name]
    build()
    SianOperation.objects.all().delete()
    policy = AdminPolicy.get_current()
    returned = {key for key, _reason in facts.facts_without_line({"since": SINCE.isoformat()})}
    specs = {key: sources.spec_for(key, policy=policy) for _moment, key in register._fact_keys(since=SINCE, policy=policy)}
    assert returned == {key for key, spec in specs.items() if spec is not None}
    of_kind = {key for key in returned if facts.kind_of(key) == kind}
    assert of_kind, f"the fixture made no fact of {kind} that registers a line"
    for key in of_kind:
        spec = specs[key]
        if spec["code"] and kind not in UNCODED:
            assert key in _searched(spec["code"].lower()), (key, spec["code"])
        if spec["customer_id"]:
            from oilmill.models import Customer

            assert key in _searched(Customer.objects.get(pk=spec["customer_id"]).customer_number), key


# --- a fact of the period that registers nothing is never counted ----------------------------------------------------


def _sale_movement_reversed():
    _sale()
    sold = BulkOilSaleLine.objects.get()
    stock.reverse_all(stock.live(TankMovement.objects.filter(pk=sold.tank_movement_id)), reason="Scarico stornato dalla vendita",
                      actor=own.office())
    return sources.sale_key(sold.id)


def _inventory_difference_reversed():
    _pomace()
    inventory = PomaceInventory.objects.get()
    difference = PomaceMovement.objects.get(inventory=inventory, kind__in=[PomaceMovement.KIND_LOSS, PomaceMovement.KIND_SURPLUS])
    pomace._reversal_of(difference, reason="Differenza stornata a mano", actor=None)
    return sources.pomace_inventory_key(inventory.pk)


def _purchase_voided_with_its_load():
    purchase, _warnings = bulk_oil.record_oil_purchase({"supplier_id": own.supplier().id, "tank_id": own.tank().id, "kg": "500.00",
                                                        "category": "evo"}, actor=own.office())
    OilPurchase.objects.filter(pk=purchase.pk).update(voided_at=timezone.now(), void_reason="Acquisto annullato per errore")
    return sources.movement_key(purchase.load_movement_id)


def _transfer_without_its_load():
    admin, source, customer = _admin(), tank(), producer()
    deposit(source, customer=customer, kg="100.00", actor=admin)
    (out, into), _warnings = stock.transfer(from_tank=source, to_tank=tank(), owner=customer, kg=D("10.00"),
                                            reason="Travaso nella botte vuota", actor=admin)
    stock.reverse_all([into], reason="Carico stornato dal travaso", actor=admin)
    return sources.movement_key(out.id)


# states no service makes today (a void reverses the movements with it), kept out of the count all the same
SILENT = {
    "sale_movement_reversed": _sale_movement_reversed, "inventory_difference_reversed": _inventory_difference_reversed,
    "purchase_voided_with_its_load": _purchase_voided_with_its_load, "transfer_without_its_load": _transfer_without_its_load,
}


@pytest.mark.parametrize("name", list(SILENT))
def test_the_count_of_the_facts_is_the_rows_of_all_its_pages_when_a_fact_of_the_period_registers_nothing(client, name):
    silent = SILENT[name]()
    SianOperation.objects.all().delete()
    assert sources.spec_for(silent) is None
    login(client, "office")
    rows, counts, page = [], set(), 1
    while page:
        response = client.get("/api/v1/sian/facts-without-line/", {"since": SINCE.isoformat(), "page_size": 1, "page": page})
        assert response.status_code == 200, response.content
        body = response.json()
        counts.add(body["count"])
        rows.extend(row["source_key"] for row in body["results"])
        page = page + 1 if body["next"] else None
    assert silent not in rows
    assert counts == {len(rows)}


# --- the source of a line in words: what the fact is, for the flyout and the facts list -----------------------------


def _source_of(key):
    from oilmill.services.sian import bodies

    found = SianOperation.objects.select_related("customer", "bottling_run").filter(source_key=key).order_by("-revision").first()
    assert found is not None, key
    return bodies.source_body(found)


def test_the_source_of_an_intake_names_it_and_its_supplier_by_number():
    supplier = own.supplier()
    intake = own.intake_of(own.own_weighing(supplier))
    harvest = own.intake_of(own.own_weighing(None, "50.000"))
    own.policy(a1_aggregation="daily_per_supplier")
    daily = own.intake_of(own.own_weighing(supplier, "400.000"))
    assert _source_of(f"intake:{intake.id}") == {"kind": "intake", "intake_id": intake.id, "supplier_number": supplier.customer_number}
    assert _source_of(f"intake:{harvest.id}") == {"kind": "intake", "intake_id": harvest.id, "supplier_number": None}
    assert _source_of(daily.sian_key) == {"kind": "intake_day", "supplier_id": supplier.id, "supplier_number": supplier.customer_number,
                                          "day": "2026-11-25"}


def test_the_source_of_a_bulk_sale_names_the_sale_and_its_tank():
    _sale()
    sold = BulkOilSaleLine.objects.get()
    assert _source_of(sources.sale_key(sold.id)) == {"kind": "sale", "sale_id": sold.sale_id, "sale_line_id": sold.id,
                                                     "tank_id": sold.tank_id}


def test_the_source_of_a_counter_s0_names_the_lot_and_the_period():
    _retail()
    sold = RetailSaleLine.objects.get()
    assert sold.s0_period == "2026-W48"
    assert _source_of(sources.retail_key(sold.run_id, sold.s0_period)) == {
        "kind": "retail", "bottling_run_id": sold.run_id, "lot_code": sold.run.lot_code, "period": "2026-W48"}


def test_the_source_of_a_movement_of_the_finished_product_names_it_its_kind_and_its_lot():
    run, _warnings, fmt = mill_lot()
    gift, _warnings = finished_goods.record_movement(run, fmt, kind="gift", units=2, occurred_at=None, actor=own.office())
    assert _source_of(sources.fg_movement_key(gift.id)) == {"kind": "fg_movement", "movement_id": gift.id, "movement_kind": "gift",
                                                            "bottling_run_id": run.id, "lot_code": run.lot_code}


def test_the_source_of_a_c9_names_the_certification_and_its_tank():
    _dop_cert()
    from oilmill.models import DopCertification

    item = DopCertification.objects.get()
    assert _source_of(sources.dop_cert_key(item.id)) == {"kind": "dop_cert", "certification_id": item.id, "tank_id": item.tank_id}


def test_the_source_of_a_pomace_exit_and_of_an_inventory_name_the_movement_and_the_count():
    _pomace()
    exit_ = PomaceMovement.objects.get(kind=PomaceMovement.KIND_EXIT)
    inventory = PomaceInventory.objects.get()
    assert _source_of(sources.pomace_key(exit_.id)) == {"kind": "pomace", "movement_id": exit_.id, "movement_kind": "exit",
                                                        "destination": "pomace_plant"}
    assert _source_of(sources.pomace_inventory_key(inventory.id)) == {"kind": "pomace_inventory", "inventory_id": inventory.id,
                                                                      "counted_on": "2026-11-25"}


@pytest.mark.parametrize("name", list(BUILDERS))
def test_the_backfill_of_the_moments_gives_each_line_the_moment_its_fact_gives(name):
    import importlib

    from django.apps import apps as django_apps

    BUILDERS[name][0]()
    policy = AdminPolicy.get_current()
    expected = {row.id: spec["moment"] for row in SianOperation.objects.all()
                if (spec := sources.spec_for(row.source_key, policy=policy)) is not None}
    assert expected, name
    SianOperation.objects.update(fact_at=None)
    importlib.import_module("oilmill.migrations.0164_sian_operation_fact_at_data").forward(django_apps, None)
    assert dict(SianOperation.objects.filter(pk__in=list(expected)).values_list("id", "fact_at")) == expected
