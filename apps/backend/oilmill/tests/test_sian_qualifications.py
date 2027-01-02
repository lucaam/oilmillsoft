"""The domain fix of wave H, the SIAN side (the esperto-frantoio's review of wave H; guida v6 S-AGE-ABAA-C3-11001):

- B-1: an S1/S2/S3 of a mill's lot in litres with its lot (``mill_lot_ddt_spec``) is confirmed, a bulk S1
  in kg with its tank too, and a line in both units or in neither is not (``kg_or_l``);
- A-2: the C9 of a certification of the mill's DOP/IGP oil, its line, the origin "12" of the lot bottled
  after it, and nothing for a lot bottled before it or after a later load; the API by role;
- A-1: the emptying of a lot (X) carries its provenance: organic or DOP oil emptied into conventional oil
  mixes (``tank_mixed_origin``, the tank's qualification, its ``mix:`` line with N or O1);
- M-1: a blend of Italian origins only is Italy; M-3: the DOP/IGP B3, T0A and T0B name the taking over;
  M-4: an operation after today is not confirmed; B-3: the origin specific is the country's Italian name;
  M-2: the C8 of a counter return names its commercial document, a wholesale one its customer's DDT."""

from datetime import timedelta
from decimal import Decimal

import pytest
from django.test import Client
from django.utils import timezone

from oilmill.models import AdminPolicy, AuditEvent, BottlingRun, DopCertification, SianOperation, TankMovement
from oilmill.services import bottling, countries, delivery_notes, finished_goods, labels, stock
from oilmill.services.sian import SianError, certifications, checks, review, sources
from oilmill.tests.bottling_helpers import ROLES, STAFF, login, post
from oilmill.tests.factories import CustomerFactory, OliveIntakeFactory, SianOperationFactory, UserFactory
from oilmill.tests.label_helpers import R, article, mill_data, mill_lot, mill_oil, office_user, tank, template, texts
from oilmill.tests.sian_helpers import mark_sent

pytestmark = pytest.mark.django_db
D = Decimal
TM = TankMovement
CERTIFICATIONS = "/api/v1/sian/certifications/"
DOP = (False, "dop", "Terra di Bari")


@pytest.fixture(autouse=True)
def register_ready():
    AdminPolicy.get_current()
    AdminPolicy.objects.filter(pk=1).update(sian_establishment_code="IT123", sian_four_eyes=False)


def _line(key):
    return SianOperation.objects.filter(source_key=key).order_by("-revision").first()


def _checks(line):
    return {result["code"]: result for result in review.run_checks([_reload(line)], policy=AdminPolicy.get_current())[line.id]}


def _reload(line):
    return SianOperation.objects.select_related(*review.LINE_RELATED).get(pk=line.pk)


def _confirm(line, actor=None):
    """The line confirmed acknowledging its warnings: the outcome."""
    actor = actor or UserFactory(role=R.ROLE_ADMIN)
    rows, _status = review.confirm([line.id], actor=actor, acknowledge=[])
    if rows[0]["outcome"] == "confirmation_required":
        rows, _status = review.confirm([line.id], actor=actor, acknowledge=[warning["code"] for warning in rows[0]["warnings"]])
    return rows[0]


def _buyer(country="IT"):
    return CustomerFactory(full_name="Bottega degli Ulivi", country_code=country, tax_code="RSSMRA80A01H501U",
                           sian_subject_code="SOG0001")


def _dop_oil(kg="500.00", storage=None, *, days=20):
    """``storage`` (new) holding ``kg`` of the mill's DOP oil "Terra di Bari" (a purchase load of bulk DOP oil)."""
    storage = storage or tank(code=f"D{TM.objects.count() + 1}", sian_code=f"IT-D{TM.objects.count() + 1}")
    stock._move(kind=TM.KIND_PURCHASE_LOAD, tank=storage, owner=None, kg=D(kg), actor=None, reason="Olio DOP acquistato",
                occurred_at=timezone.now() - timedelta(days=days), origin_keys={DOP}, acknowledge=[])
    return storage


def _keyed_oil(storage, kg, group, *, days=20):
    """``kg`` of the mill's oil of the provenance ``group`` loaded into ``storage`` (a purchase load: the
    opening balances carry no provenance, so a mix with them is not seen)."""
    stock._move(kind=TM.KIND_PURCHASE_LOAD, tank=storage, owner=None, kg=D(kg), actor=None, reason="Olio acquistato",
                occurred_at=timezone.now() - timedelta(days=days), origin_keys={group}, acknowledge=[])
    return storage


def _certify(storage, kg="500.00", *, days=2, actor=None):
    return certifications.record({"tank_id": storage.id, "kg": kg, "certificate_number": "CERT-2026-118",
                                  "certificate_date": (timezone.localdate() - timedelta(days=days)).isoformat(),
                                  "certifying_body": "Organismo di controllo Prova",
                                  "certified_at": (timezone.now() - timedelta(days=days)).isoformat()},
                                 actor=actor or office_user())


# --- B-1: the units "kg with the tank, or litres with the lot" ----------------------------------------


def test_b1_the_s1_of_a_mill_lot_in_litres_with_its_lot_is_confirmed():
    mill_data()
    run, _warnings, fmt = mill_lot()
    mark_sent(_line(sources.run_key(run.id)))  # the lot's L before its exits, as the loads of a tank
    note, _warnings = delivery_notes.issue_product_sale(customer=_buyer(), lines=[{"run_id": run.id, "format_id": fmt.id, "units": 24}],
                                                        actor=office_user())
    line = _line(sources.ddt_key(note.id, run.id))
    assert (line.code.code, line.code.unit, line.oil_liters, line.oil_kg, line.tank_id, line.bottling_run_id) == (
        "S1", "kg_or_l", D("18.00"), None, None, run.id)
    results = _checks(line)
    assert results["unit_consistency"]["passed"] and results["lot_ddt_linked"]["passed"]
    assert "tank_code" not in results  # the packaged form has its lot, not a tank
    assert not checks.failed(list(results.values()), checks.BLOCK)
    assert _confirm(line)["outcome"] == "confirmed"
    assert _line(sources.ddt_key(note.id, run.id)).status == "confirmed"


def test_b1_a_kg_or_litres_code_takes_one_form_only():
    storage = tank(code="S1T", sian_code="IT-S1T")
    line = SianOperationFactory(source_key="manual:" + "a" * 32, code=_code("S1"), is_third_party=False, olives_kg=None,
                                oil_kg=D("10.00"), oil_liters=D("11.00"), category="evo", origin_code="1", tank=storage, customer=_buyer())
    results = _checks(line)
    assert not results["unit_consistency"]["passed"]  # both units
    SianOperation.objects.filter(pk=line.pk).update(oil_liters=None)
    results = _checks(line)
    assert results["unit_consistency"]["passed"] and results["tank_code"]["passed"]  # the bulk form with its tank
    SianOperation.objects.filter(pk=line.pk).update(tank=None)
    assert not _checks(line)["tank_code"]["passed"]  # the bulk form needs its tank
    SianOperation.objects.filter(pk=line.pk).update(oil_kg=None, oil_liters=D("5.00"))
    results = _checks(line)
    assert results["unit_consistency"]["passed"] and not results["lot_ddt_linked"]["passed"]  # litres need the lot


def test_b1_b2_the_codes_are_reseeded_with_the_guides_words():
    from oilmill.models import SianOperationCode, TaxLegalReference

    rows = {row.code: row for row in SianOperationCode.objects.filter(code__in=["S1", "S4", "C0", "C7", "A16", "F", "Q", "A10"])}
    assert (rows["S1"].unit, rows["S1"].description) == ("kg_or_l", "Vendita/cessione olio a ditta italiana")
    assert rows["S4"].unit == "kg_or_l" and rows["C0"].description == "Acquisto/introduzione olio da ditta italiana"
    assert (rows["C7"].unit, rows["C7"].description) == ("kg", "Reso di olio sfuso da clienti")  # bulk only (p. 68)
    assert rows["A16"].description == "Cambio origine/qualifica olive"
    assert rows["F"].description.startswith("Filtrazione") and rows["Q"].description.startswith("Separazione morchie")
    assert rows["A10"].description == "Scarico/vendita olive a ditta estera"
    assert all(not row.verified for row in rows.values())
    reference = TaxLegalReference.objects.get(concept="agri_exemption", valid_from="2027-01-01")
    assert reference.verified and reference.source_url.endswith("~art133") and reference.text == "art. 133, c. 5, D.Lgs. 10/2026"


def _code(code):
    from oilmill.models import SianOperationCode

    return SianOperationCode.objects.filter(code=code).order_by("-valid_from").first()


def _campaign():
    from oilmill.models import Campaign

    return Campaign.for_date(timezone.localdate())


# --- M-4: never after today ---------------------------------------------------------------------------


def test_m4_an_operation_after_today_is_not_confirmed():
    storage = tank(code="F1", sian_code="IT-F1")
    future = timezone.localdate() + timedelta(days=3)
    line = SianOperationFactory(source_key="manual:" + "b" * 32, code=_code("SP"), operation_date=future, is_third_party=False,
                                customer=None, olives_kg=None, oil_kg=D("10.00"), category="evo", origin_code="1", tank=storage)
    result = _checks(line)["operation_in_future"]
    assert (result["passed"], result["severity"], result["operation_date"]) == (False, "block", future.isoformat())
    assert checks.CHECKS["operation_in_future"] == ("block", True)  # fixed: no policy turns it into a warning
    AdminPolicy.objects.filter(pk=1).update(sian_check_policies={"operation_in_future": "warn"})
    assert _checks(line)["operation_in_future"]["severity"] == "block"
    assert "operation_in_future" in {result["code"] for result in checks.failed(list(_checks(line).values()), checks.BLOCK)}
    SianOperation.objects.filter(pk=line.pk).update(operation_date=timezone.localdate())
    assert _checks(line)["operation_in_future"]["passed"]


# --- A-2: the C9 and the DOP/IGP label ----------------------------------------------------------------


def test_a2_a_certification_registers_a_c9_and_the_lot_bottled_after_it_is_dop_on_the_label():
    mill_data()
    storage = _dop_oil()
    item = _certify(storage)
    spec = sources.spec_for(sources.dop_cert_key(item.id))
    assert (spec["code"], spec["tank_id"], spec["oil_kg"], spec["origin_code"], spec["origin_specific"], spec["document_type"],
            spec["document_number"], spec["certification"]) == (
        "C9", storage.id, D("500.00"), "12", "Terra di Bari", "certificate", "CERT-2026-118", "dop")
    line = _line(sources.dop_cert_key(item.id))
    assert (line.code.code, line.certificate_number, line.origin_code) == ("C9", "CERT-2026-118", "12")
    assert _checks(line)["document_required"]["passed"]
    # the lot bottled now: origin "12", L with the origin "12", and the label's DOP statement
    run, _warnings, fmt = mill_lot(storage, kg="82.44", best_before=(timezone.localdate() + timedelta(days=540)).isoformat())
    run = BottlingRun.objects.get(pk=run.pk)
    assert (run.certification, run.certification_name, run.origin_code) == ("dop", "Terra di Bari", "12")
    assert labels.dop_certified(run)
    assert sources.spec_for(sources.run_key(run.id))["origin_code"] == "12"
    assert bottling.certification_text(run) == "DOP/IGP Terra di Bari"
    texts(verified=True, origin="12")
    from oilmill.models import OriginLabelText

    assert OriginLabelText.objects.filter(origin_code="12").exists()
    dop = article(fmt, claim_dop=True)
    content, _warnings = labels.compose(BottlingRun.objects.prefetch_related("lines__format").get(pk=run.pk), fmt, dop, template())
    assert "DOP Terra di Bari" in [line for block in content["panels"]["front"] for line in block["lines"]]
    # the audit has ids, kg and codes only
    payload = AuditEvent.objects.get(event_type="sian.certification_recorded").payload
    assert payload["certificate_number"] == "CERT-2026-118" and "Organismo" not in str(payload)
    # a certification a lot rests on is not voided
    with pytest.raises(SianError) as refused:
        certifications.void(item.id, reason="Certificato registrato per errore", actor=UserFactory(role=R.ROLE_ADMIN))
    assert (refused.value.status, refused.value.code) == (409, "certification_in_use")


def test_a2_the_c9_counts_only_after_the_last_load_and_before_the_bottling():
    mill_data()
    storage = _dop_oil("300.00")
    before, _warnings, fmt = mill_lot(storage, kg="82.44")  # bottled before the certification
    item = _certify(storage, kg="200.00", days=0)
    assert not labels.dop_certified(BottlingRun.objects.get(pk=before.pk))
    assert BottlingRun.objects.get(pk=before.pk).origin_code == "13"
    assert certifications.certification_at(storage.id, timezone.now()).id == item.id
    # a later load makes the tank "atto a divenire" again (guida v6 p. 107)
    _dop_oil("50.00", storage, days=0)
    assert certifications.certification_at(storage.id, timezone.now()) is None
    after, _warnings, _fmt = mill_lot(storage, kg="82.44", fmt=fmt)
    assert not labels.dop_certified(BottlingRun.objects.get(pk=after.pk))
    assert BottlingRun.objects.get(pk=after.pk).origin_code == "13"
    # voided while no lot rests on it: its draft goes
    certifications.void(item.id, reason="Certificato registrato per errore", actor=UserFactory(role=R.ROLE_ADMIN))
    assert sources.spec_for(sources.dop_cert_key(item.id)) is None
    assert not SianOperation.objects.filter(source_key=sources.dop_cert_key(item.id)).exclude(status="cancelled").exists()


def test_a2_a_certification_needs_dop_oil_of_the_mill_and_its_stock():
    conventional = mill_oil()
    with pytest.raises(SianError) as refused:
        _certify(conventional)
    assert (refused.value.status, refused.value.code) == (409, "certification_not_dop")
    storage = _dop_oil("100.00")
    with pytest.raises(SianError) as refused:
        _certify(storage, kg="100.01")
    assert (refused.value.code, refused.value.extra["available_kg"]) == ("certification_exceeds_stock", "100.00")
    with pytest.raises(SianError) as refused:
        certifications.record({"tank_id": storage.id, "kg": "10", "certificate_number": "C-1",
                               "certificate_date": timezone.localdate().isoformat(), "certifying_body": "OdC",
                               "certified_at": (timezone.now() - timedelta(days=1)).isoformat()}, actor=office_user())
    assert refused.value.code == "invalid_date"  # recorded from the certificate's day
    assert not DopCertification.objects.exists()


def test_a2_a_certification_in_the_future_has_its_own_code_and_a_malformed_date_keeps_invalid_date():
    storage = _dop_oil("100.00")
    client = login(Client(), "office")
    body = {"tank_id": storage.id, "kg": "10.00", "certificate_number": "C-1", "certificate_date": timezone.localdate().isoformat(),
            "certifying_body": "OdC Prova"}
    answers = {
        "certified_at": post(client, CERTIFICATIONS, {**body, "certified_at": (timezone.now() + timedelta(hours=2)).isoformat()}),
        "certificate_date": post(client, CERTIFICATIONS,
                                 {**body, "certificate_date": (timezone.localdate() + timedelta(days=1)).isoformat()}),
        "malformed": post(client, CERTIFICATIONS, {**body, "certified_at": "domani"}),
    }
    assert {name: (answer.status_code, answer.json()["code"], answer.json()["field"]) for name, answer in answers.items()} == {
        "certified_at": (400, "date_in_future", "certified_at"),
        "certificate_date": (400, "date_in_future", "certificate_date"),
        "malformed": (400, "invalid_date", "certified_at"),
    }
    assert not DopCertification.objects.exists()


@pytest.mark.parametrize("role", ROLES)
def test_a2_the_certifications_api_by_role(role):
    storage = _dop_oil("100.00")
    client = login(Client(), role)
    body = {"tank_id": storage.id, "kg": "100.00", "certificate_number": "C-7", "certificate_date": timezone.localdate().isoformat(),
            "certifying_body": "OdC Prova"}
    made = post(client, CERTIFICATIONS, body)
    assert made.status_code == (201 if role in STAFF else 403), made.content
    if role not in STAFF:
        assert client.get(CERTIFICATIONS).status_code == 403
        return
    data = made.json()
    assert (data["kg"], data["certification"], data["in_force"], data["operation"]["code"]) == ("100.00", "dop", True, "C9")
    assert client.get(CERTIFICATIONS).json()["results"][0]["id"] == data["id"]
    assert post(client, CERTIFICATIONS, {**body, "kg": "abc"}).status_code == 400
    voided = post(client, f"{CERTIFICATIONS}{data['id']}/void/", {"reason": "Certificato registrato per errore"})
    assert voided.status_code == (200 if role in ("superuser", "admin") else 403)


# --- A-1: the emptying carries the lot's provenance -------------------------------------------------


def test_a1_dop_oil_emptied_into_conventional_oil_mixes_and_needs_the_confirmation():
    storage = _dop_oil("300.00")
    run, _warnings, fmt = mill_lot(storage, kg="82.44")
    conventional = _keyed_oil(tank(code="P9", sian_code="IT-P9"), "200.00", (False, "", ""))
    body = {"run_id": run.id, "format_id": fmt.id, "kind": "emptying", "units": 10, "tank_id": conventional.id,
            "reason": "Bottiglie con tappo difettoso"}
    with pytest.raises(stock.StockError) as refused:
        finished_goods.record(body, actor=office_user())  # mixed_origin_tank_policy=confirm (the default)
    assert refused.value.code == "tank_mixed_origin"
    movement, warnings = finished_goods.record({**body, "acknowledge": ["tank_mixed_origin"]}, actor=office_user())
    load = movement.tank_movement
    assert load.origin_keys == [list(DOP)] and load.qualification_after == [[False, "", ""]]
    assert "tank_mixed_origin" in {warning["code"] for warning in warnings}
    mix = sources.spec_for(sources.mix_key(load.id))
    assert (mix["needs_code"], mix["suggested_code"], mix["tank_id"], mix["origin_code"], mix["origin_code_end"]) == (
        True, "N", conventional.id, "13", "1")
    assert _line(sources.mix_key(load.id)) is not None
    assert stock.tank_origins([conventional.id])[conventional.id] == [{"is_organic": False, "certification": "", "certification_name": ""}]


def test_a1_organic_oil_emptied_into_conventional_oil_loses_the_qualification():
    AdminPolicy.objects.filter(pk=1).update(mixed_origin_tank_policy="warn")
    organic = tank(code="B1", sian_code="IT-B1")
    stock._move(kind=TM.KIND_PURCHASE_LOAD, tank=organic, owner=None, kg=D("300.00"), actor=None, reason="Olio biologico",
                occurred_at=timezone.now() - timedelta(days=20), origin_keys={(True, "", "")}, acknowledge=[])
    run, _warnings, fmt = mill_lot(organic, kg="82.44")
    assert BottlingRun.objects.get(pk=run.pk).is_organic
    target = _keyed_oil(tank(code="P8", sian_code="IT-P8"), "200.00", (False, "", ""))
    movement, _warnings = finished_goods.record({"run_id": run.id, "format_id": fmt.id, "kind": "emptying", "units": 4,
                                                 "tank_id": target.id, "reason": "Etichette sbagliate"}, actor=office_user())
    mix = sources.spec_for(sources.mix_key(movement.tank_movement_id))
    assert (mix["suggested_code"], mix["is_organic"], mix["is_organic_end"]) == ("O1", True, False)
    # into an organic tank nothing mixes: no mix line
    second = tank(code="B2", sian_code="IT-B2")
    stock._move(kind=TM.KIND_PURCHASE_LOAD, tank=second, owner=None, kg=D("100.00"), actor=None, reason="Olio biologico",
                occurred_at=timezone.now() - timedelta(days=20), origin_keys={(True, "", "")}, acknowledge=[])
    same, _warnings = finished_goods.record({"run_id": run.id, "format_id": fmt.id, "kind": "emptying", "units": 2,
                                             "tank_id": second.id, "reason": "Etichette sbagliate"}, actor=office_user())
    assert same.tank_movement.qualification_after is None and same.tank_movement.origin_keys == [[True, "", ""]]


# --- M-1, B-3, M-3 --------------------------------------------------------------------------------------


def test_m1_a_blend_of_italian_origins_is_italy():
    assert sources.merge_origins({("1", ""), ("13", "Terra di Bari")}) == ("1", "")
    assert sources.merge_origins({("12", "Terra di Bari"), ("13", "Collina di Brindisi")}) == ("1", "")
    assert sources.merge_origins({("1", ""), ("2", "Spagna")}) == ("3", "")  # the rule of before
    assert sources.merge_origins({("2", "Spagna"), ("4", "Tunisia")}) == ("9", "")
    assert sources.merge_origins({("13", "Terra di Bari")}) == ("13", "Terra di Bari")


def test_b3_the_origin_specific_is_the_italian_name_of_the_country():
    policy = AdminPolicy.get_current()
    assert sources.area_origin(countries.AREA_EU, "es", sources.CONVENTIONAL, policy) == ("2", "Spagna")
    assert sources.area_origin(countries.AREA_EU, "EL", sources.CONVENTIONAL, policy) == ("2", "Grecia")
    assert sources.area_origin(countries.AREA_EXTRA_EU, "TN", sources.CONVENTIONAL, policy) == ("4", "Tunisia")
    assert countries.italian_name("ZZ") == "ZZ"


def test_m3_a_dop_t0a_names_the_date_and_time_of_taking_over():
    from oilmill.tests import sian_helpers

    customer = sian_helpers.producer()
    _ticket, batch = sian_helpers.complete(customer=customer, weighing_fields={"certification": "dop",
                                                                               "certification_name": "Terra di Bari"})
    spec = sources.spec_for(sources.batch_key(batch.id, "T0A"))
    first = timezone.localtime(batch.ticket.weighings.order_by("occurred_at").first().occurred_at)
    assert spec["notes"] == f"Data e ora di presa in carico delle olive: {first:%d/%m/%Y %H:%M}."
    plain, plain_batch = sian_helpers.complete(customer=customer)
    assert sources.spec_for(sources.batch_key(plain_batch.id, "T0A"))["notes"] == ""
    assert sources.taking_over_note(None) == ""


def test_m3_a_dop_b3_names_the_first_intake():
    from oilmill.tests.factories import OwnQueueTicketFactory, OwnWeighingFactory

    ticket = OwnQueueTicketFactory(olives_kg=D("1000.000"))
    received = timezone.now() - timedelta(hours=5)
    weighing = OwnWeighingFactory(queue_ticket=ticket, certification="dop", certification_name="Terra di Bari",
                                  occurred_at=received, net_kg=D("1000.000"))
    OliveIntakeFactory(weighing=weighing, received_at=received, kg=D("1000.000"))
    storage = tank(code="B3T", sian_code="IT-B3T")
    from oilmill.models import MillingBatch

    batch = MillingBatch.objects.create(ticket=ticket, started_at=timezone.now() - timedelta(hours=1), completed_at=timezone.now(),
                                        oil_kg=D("150.00"), sian_mode="own", storage_tank=storage, own_codes="b3")
    spec = sources.spec_for(sources.batch_key(batch.id, "B3"))
    assert spec["notes"].endswith(f"Data e ora di presa in carico delle olive: {timezone.localtime(received):%d/%m/%Y %H:%M}.")


# --- M-2: the document of the C8 ----------------------------------------------------------------------


def test_m2_a_wholesale_return_names_the_customer_and_its_ddt():
    run, _warnings, fmt = mill_lot(units=20, kg="13.74")
    buyer = _buyer()
    finished_goods.record({"run_id": run.id, "format_id": fmt.id, "kind": "gift", "units": 4}, actor=office_user())
    back, _warnings = finished_goods.record({"run_id": run.id, "format_id": fmt.id, "kind": "return", "units": 2,
                                             "reason": "Reso del cliente per tappo", "customer_id": buyer.id,
                                             "document_number": "DDT 45/2026", "document_date": timezone.localdate().isoformat()},
                                            actor=office_user())
    spec = sources.spec_for(sources.fg_movement_key(back.id))
    assert (spec["code"], spec["customer_id"], spec["document_type"], spec["document_number"], spec["document_date"]) == (
        "C8", buyer.id, "customer_ddt", "DDT 45/2026", timezone.localdate())
    plain, _warnings = finished_goods.record({"run_id": run.id, "format_id": fmt.id, "kind": "return", "units": 1,
                                              "reason": "Reso senza documento"}, actor=office_user())
    assert sources.spec_for(sources.fg_movement_key(plain.id))["document_type"] == "see_notes"
    with pytest.raises(finished_goods.FinishedGoodsError) as refused:
        finished_goods.record({"run_id": run.id, "format_id": fmt.id, "kind": "return", "units": 1, "reason": "Reso con documento",
                               "document_number": "DDT 46/2026"}, actor=office_user())
    assert (refused.value.status, refused.value.code) == (400, "invalid_customer")
    with pytest.raises(finished_goods.FinishedGoodsError) as refused:
        finished_goods.record({"run_id": run.id, "format_id": fmt.id, "kind": "gift", "units": 1, "customer_id": buyer.id},
                              actor=office_user())
    assert refused.value.code == "invalid_counterparty"


@pytest.mark.parametrize("kind", ["shop_transfer", "gift"])
def test_an_exit_of_a_lot_in_attesa_recorded_before_the_block_is_never_confirmed(kind):
    from oilmill.models import FinishedGoodsMovement as FGM
    from oilmill.services import sian_hooks

    run, _warnings, fmt = mill_lot(mill_oil(category="pending"), category="pending", acknowledge=["tl_unclassified"])
    mark_sent(_line(sources.run_key(run.id)))
    # an S9 (S6) of a lot "in attesa" written before the finished goods refused it
    movement = FGM.objects.create(run=run, format=fmt, units=2, liters=D("1.50"), kind=kind, direction=FGM.DIRECTION_OUT,
                                  occurred_at=timezone.now())
    sian_hooks.on_finished_goods_movement(movement, actor=None)
    line = _line(sources.fg_movement_key(movement.id))
    assert (line.code.code, line.category) == ({"shop_transfer": "S9", "gift": "S6"}[kind], "pending")
    result = _checks(line)["category_consistent"]
    assert (result["passed"], result["problems"]) == (False, ["pending_sold"])
    outcome = _confirm(line)
    assert (outcome["outcome"], [check["code"] for check in outcome["checks"]]) == ("check_failed", ["category_consistent"])


def test_a_sale_of_oil_in_attesa_fails_its_category():
    line = SianOperationFactory(source_key="manual:" + "b" * 32, code=_code("S1"), is_third_party=False, olives_kg=None,
                                oil_kg=D("10.00"), oil_liters=None, category="pending", origin_code="1",
                                tank=tank(code="S1P", sian_code="IT-S1P"), customer=_buyer())
    result = _checks(line)["category_consistent"]
    assert (result["passed"], result["problems"]) == (False, ["pending_sold"])
    assert "non si vende" in result["message"]
