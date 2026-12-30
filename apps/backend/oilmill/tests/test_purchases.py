"""The own account: the olive intakes of an own weighing with their A1/A2/A3/AP, the contracts, the
valuation, the own partite and their milling (B3, or B0 + B2), the suppliers' documents, the payments
to the suppliers and their due dates, the self-invoice, the permissions and the privacy."""

import importlib
import json
from datetime import date, datetime, timedelta
from decimal import Decimal

import pytest
from django.apps import apps as django_apps
from django.core.files.uploadedfile import SimpleUploadedFile

from oilmill.models import (
    AdminPolicy,
    AuditEvent,
    DeliveryReceipt,
    MillingBatch,
    OliveIntake,
    PartitaCredit,
    QueueTicket,
    SianOperation,
    SianOperationCode,
    SupplierPayment,
    TankMovement,
    Weighing,
)
from oilmill.services import purchases, weighings
from oilmill.services.einvoicing import drafts
from oilmill.services.einvoicing.common import EInvoiceError
from oilmill.services.purchases import PurchaseError
from oilmill.services.sian import checks, register, review, sources
from oilmill.services.weighings import LifecycleError
from oilmill.tests import sian_helpers
from oilmill.tests.factories import (
    OilAnalysisFactory,
    OilSampleFactory,
    SianOperationFactory,
    UserFactory,
    WeighingFactory,
)
from oilmill.tests.own_account_helpers import (
    NOW,
    REASON,
    ROME,
    TODAY,
    compensation,
    intake_of,
    mill,
    office,
    own_partita,
    own_weighing,
    policy,
    setup,
    supplier,
    tank,
)

D = Decimal
pytestmark = pytest.mark.django_db
ACK = ["code_unverified", "older_drafts_pending", "chronological_order", "document_required", "deadline", "needs_review",
       "dop_fields_required", "density_range", "establishment_code"]


@pytest.fixture(autouse=True)
def _setup(monkeypatch):
    setup(monkeypatch)


def _json(client, method, url, body=None, **extra):
    return getattr(client, method)(url, json.dumps(body if body is not None else {}), content_type="application/json", **extra)


def _login(client, role):
    user = UserFactory(role=role)
    client.force_login(user)
    return user


def _contract(counterparty, *, mode="per_kg_olives", prices=(), start=date(2026, 9, 1), end=date(2027, 8, 31), **fields):
    contract, _warnings = purchases.create_contract({
        "counterparty_id": counterparty.id, "subject": fields.pop("subject", "olives"), "price_mode": mode,
        "start_date": start.isoformat(), "end_date": end.isoformat(), "signed_on": fields.pop("signed_on", "2026-08-30"),
        "prices": list(prices), **fields,
    }, actor=UserFactory(role="admin"))
    return contract


# --- P-01: the intake and its A1/A2/A3, AP ---------------------------------------------------------


def test_p01_the_validation_of_an_own_weighing_records_the_intake_and_its_a1():
    seller = supplier("IT")
    weighing = own_weighing(seller, "1250.000")
    intake = intake_of(weighing)
    assert (intake.kind, intake.supplier_id, intake.kg, intake.price_status) == ("purchase", seller.id, D("1250.000"), "open")
    assert intake.received_at == weighing.occurred_at and intake.sian_key == f"intake:{intake.id}"
    receipt = DeliveryReceipt.objects.get(weighing=weighing)  # numbered now: the A1's document
    line = sian_helpers.line(intake.sian_key)
    assert (line.code.code, line.status, str(line.olives_kg), line.oil_kg, line.customer_id, line.is_third_party) == (
        "A1", "draft", "1250.00", None, seller.id, False)
    assert (line.origin_code, line.origin_specific, line.document_type, line.document_number, line.document_date) == (
        "1", "", "receipt", str(receipt.number), TODAY)
    assert line.operation_date == TODAY and line.tank_id is None and line.ticket_id is None
    # the checks of an A1: olives only, the supplier's subject code and CUAA, the receipt as a document
    results = {result["code"]: result for result in checks.run([line], policy=AdminPolicy.get_current())[line.id]}
    assert results["unit_consistency"]["passed"] and results["quantity_positive"]["passed"]
    assert results["subject_code"]["passed"] and results["document_required"]["passed"]
    assert "category_consistent" not in results and "stock_non_negative" not in results
    # the supplier's own DDT, when given, is the document
    with_ddt = own_weighing(seller, "100.000", customer_document_number="DDT-7", customer_document_date=TODAY)
    line = sian_helpers.line(intake_of(with_ddt).sian_key)
    assert (line.document_type, line.document_number) == ("customer_ddt", "DDT-7")


# the domain fix of wave H (B-3, guida v6 pp. 55-56): the origin specific names the State in Italian
@pytest.mark.parametrize(("country", "code", "origin"), [("ES", "A2", ("2", "Spagna")), ("TN", "A3", ("4", "Tunisia")),
                                                          ("SM", "A3", ("4", "San Marino")), ("EL", "A2", ("2", "Grecia"))])
def test_p01_the_supplier_area_gives_a2_and_a3(country, code, origin):
    weighing = own_weighing(supplier(country), "400.000")
    line = sian_helpers.line(intake_of(weighing).sian_key)
    assert (line.code.code, (line.origin_code, line.origin_specific)) == (code, origin)


def test_p01_the_own_harvest_registers_ap_without_a_counterparty():
    weighing = own_weighing(None, "300.000")
    intake = intake_of(weighing)
    assert (intake.kind, intake.supplier_id, intake.warnings) == ("own_harvest", None, [])
    line = sian_helpers.line(intake.sian_key)
    assert (line.code.code, line.customer_id, str(line.olives_kg)) == ("AP", None, "300.00")
    results = {result["code"]: result for result in checks.run([line], policy=AdminPolicy.get_current())[line.id]}
    assert "subject_code" not in results  # AP has no counterparty


def test_a_dop_intake_notes_the_time_it_was_taken_in_charge():
    weighing = own_weighing(supplier(), "500.000", certification="dop", certification_name="Terra di Bari",
                            harvest_date=TODAY - timedelta(days=1))
    line = sian_helpers.line(intake_of(weighing).sian_key)
    local = weighing.occurred_at.astimezone(ROME)
    assert (line.origin_code, line.origin_specific, line.certification) == ("13", "Terra di Bari", "dop")
    assert line.notes == f"Ora di presa in carico: {local:%H:%M}." and line.harvest_date == TODAY - timedelta(days=1)
    assert line.vintage == 2026


def test_the_validation_is_idempotent_and_a_third_party_weighing_has_no_intake():
    weighing = own_weighing(supplier())
    intake = intake_of(weighing)
    assert purchases.record_intake(weighing, actor=office()).pk == intake.pk
    assert OliveIntake.objects.count() == 1
    third = WeighingFactory(is_validated=False, validated_at=None)
    weighings.validate(third.pk, actor=office())
    assert not OliveIntake.objects.filter(weighing=third).exists()
    with pytest.raises(PurchaseError) as refused:
        purchases.record_intake(third, actor=office())
    assert refused.value.code == "weighing_not_own"


def test_an_intake_and_its_edit_need_a_positive_net():
    weighing = own_weighing(supplier(), validate=False)
    Weighing.objects.filter(pk=weighing.pk).update(net_kg=D("0.000"), is_validated=True, validated_at=NOW)  # no API leaves it
    weighing.refresh_from_db()
    with pytest.raises(PurchaseError) as refused:
        purchases.record_intake(weighing, actor=office())
    assert (refused.value.status, refused.value.code, refused.value.extra["weighing_id"]) == (400, "invalid_quantity", weighing.id)
    assert not OliveIntake.objects.filter(weighing=weighing).exists()
    intake = intake_of(own_weighing(supplier()))
    edited = intake.weighing
    edited.net_kg = D("0.000")
    with pytest.raises(PurchaseError) as refused:
        purchases.on_weighing_edited(intake, edited, {"net_kg"}, actor=office())
    assert (refused.value.status, refused.value.code) == (400, "invalid_quantity")
    intake.refresh_from_db()
    assert intake.kg == D("1250.000")


# --- P-02: the daily A1 of a supplier ---------------------------------------------------------------


def test_p02_the_daily_aggregation_gives_one_a1_with_the_receipts():
    policy(a1_aggregation="daily_per_supplier")
    seller = supplier()
    loads = [own_weighing(seller, kg, when=NOW - timedelta(hours=hours)) for kg, hours in (("400.000", 3), ("350.000", 2),
                                                                                         ("500.000", 1))]
    key = sources.intake_day_key(seller.id, TODAY)
    assert {intake_of(weighing).sian_key for weighing in loads} == {key}
    numbers = sorted(DeliveryReceipt.objects.filter(weighing__in=loads).values_list("number", flat=True))
    assert numbers == list(range(numbers[0], numbers[0] + 3))
    rows = SianOperation.objects.filter(source_key=key)
    assert rows.count() == 1
    line = rows.get()
    assert (line.code.code, str(line.olives_kg), line.document_type, line.document_number) == (
        "A1", "1250.00", "receipt", f"da {numbers[0]} a {numbers[2]}")
    # another supplier the same day: its own line; the own harvest stays per weighing
    other = own_weighing(supplier(), "200.000")
    assert intake_of(other).sian_key == sources.intake_day_key(intake_of(other).supplier_id, TODAY)
    harvest = own_weighing(None, "50.000")
    assert intake_of(harvest).sian_key == f"intake:{intake_of(harvest).id}"
    # a voided intake leaves the day's line
    purchases.void_intake(intake_of(loads[1]).id, {"reason": "Pesata registrata due volte"}, actor=office())
    line.refresh_from_db()
    assert str(line.olives_kg) == "900.00" and line.document_number == f"{numbers[0]}/{numbers[2]}"


def test_receipt_numbers_text():
    assert sources.receipt_numbers([12, 13, 14]) == "da 12 a 14"
    assert sources.receipt_numbers([12, 13, 15]) == "12/13/15"
    assert sources.receipt_numbers([7]) == "7" and sources.receipt_numbers([]) == ""


# --- P-14: the olive trader's six hours ---------------------------------------------------------------


def _trader_weighing(acquired, delivered):
    seller = supplier(is_olive_trader=True)
    weighing = own_weighing(seller, "800.000", when=delivered, validate=False)
    if acquired is not None:
        Weighing.objects.filter(pk=weighing.pk).update(trader_acquired_at=acquired)
    weighings.validate(weighing.pk, actor=office())
    intake = intake_of(weighing)
    intake.warnings = [w for w in intake.warnings if w["code"] in ("olive_trader_delivery_late", "trader_time_missing")]
    return intake


def test_p14_the_trader_delivers_within_six_hours_from_the_hour_after_its_purchase():
    day = TODAY - timedelta(days=1)
    at = lambda hour, minute=0: datetime(day.year, day.month, day.day, hour, minute, tzinfo=ROME)  # noqa: E731
    assert [w["code"] for w in _trader_weighing(at(8, 10), at(15)).warnings] == []  # 08:10 → 09:00, +6 h = 15:00
    late = _trader_weighing(at(8, 10), at(15, 30)).warnings
    assert late[0]["code"] == "olive_trader_delivery_late" and (late[0]["hours"], late[0]["limit_hours"]) == ("6.5", "6")
    assert [w["code"] for w in _trader_weighing(None, at(15)).warnings] == ["trader_time_missing"]
    # two acquisitions: the first counts (allegato 1, punto 3)
    seller = supplier(is_olive_trader=True)
    weighing = own_weighing(seller, "500.000", when=at(15, 30), validate=False)
    purchases.set_weighing_account(weighing.pk, {"account": "own", "trader_acquisitions": [at(11).isoformat(),
                                                                                           at(8, 10).isoformat()]},
                                   actor=office())
    weighing.refresh_from_db()
    assert weighing.trader_acquired_at == at(8, 10)
    assert purchases.weighing_checks(weighing.pk)[0]["code"] == "olive_trader_delivery_late"
    # a third-party delivery of a trader is checked too, never blocked
    third = WeighingFactory(customer=seller, occurred_at=at(15, 30), trader_acquired_at=at(8, 10))
    assert purchases.weighing_checks(third.pk)[0]["code"] == "olive_trader_delivery_late"


def test_the_account_of_a_weighing_is_chosen_before_its_validation(client):
    _login(client, "office")
    weighing = WeighingFactory(is_validated=False, validated_at=None)
    response = _json(client, "post", f"/api/v1/purchases/weighings/{weighing.pk}/account/", {"account": "own"})
    assert response.status_code == 200, response.content
    assert response.json()["account"] == "own" and Weighing.objects.get(pk=weighing.pk).account == "own"
    assert _json(client, "post", f"/api/v1/purchases/weighings/{weighing.pk}/account/", {"account": "x"}).status_code == 400
    future = (NOW + timedelta(hours=1)).isoformat()
    refused = _json(client, "post", f"/api/v1/purchases/weighings/{weighing.pk}/account/",
                    {"account": "own", "trader_acquired_at": future})
    assert (refused.status_code, refused.json()["code"], refused.json()["field"]) == (400, "date_in_future", "trader_acquired_at")
    weighings.validate(weighing.pk, actor=office())
    refused = _json(client, "post", f"/api/v1/purchases/weighings/{weighing.pk}/account/", {"account": "third_party"})
    assert (refused.status_code, refused.json()["code"]) == (409, "weighing_validated")
    assert AuditEvent.objects.filter(event_type="purchase.weighing_account_set").exists()


# --- contracts (P-13) and the contract's warnings -------------------------------------------------------


def test_p13_a_contract_shorter_than_twelve_months_needs_its_derogation(client):
    _login(client, "admin")
    seller = supplier()
    body = {"counterparty_id": seller.id, "subject": "olives", "price_mode": "per_kg_olives", "start_date": "2026-10-01",
            "end_date": "2027-01-31", "prices": [{"unit_price": "0.8000"}]}
    # the domain fix of wave H (B-6, art. 3 c. 4): without a derogation a confirmation, the law counting 12 months
    refused = _json(client, "post", "/api/v1/purchases/contracts/", body)
    assert (refused.status_code, refused.json()["code"]) == (409, "confirmation_required")
    (asked,) = refused.json()["warnings"]
    assert (asked["code"], asked["minimum_months"], asked["conventional_end_date"], asked["confirm"]) == (
        "contract_duration_below_minimum", 12, "2027-09-30", True)
    created = _json(client, "post", "/api/v1/purchases/contracts/", {**body, "derogation_reason": "Stagionalità della campagna"})
    assert created.status_code == 201, created.content
    data = created.json()
    assert [w["code"] for w in data["warnings"]] == ["contract_duration_below_minimum"]
    assert (data["number_text"], data["prices"][0]["unit_price"], data["counterparty"]["id"]) == (
        "1/2026", "0.8000", seller.id)
    # twelve months exactly: no derogation
    year = _json(client, "post", "/api/v1/purchases/contracts/", {**body, "end_date": "2027-09-30"})
    assert year.status_code == 201 and year.json()["warnings"] == [] and year.json()["number"] == 2
    # confirmed without a derogation: it keeps its end and the conventional one of the law
    confirmed = _json(client, "post", "/api/v1/purchases/contracts/", {**body, "acknowledge": ["contract_duration_below_minimum"]})
    assert confirmed.status_code == 201, confirmed.content
    assert (confirmed.json()["end_date"], confirmed.json()["conventional_end_date"], confirmed.json()["number"]) == (
        "2027-01-31", "2027-09-30", 3)
    assert created.json()["conventional_end_date"] is None  # a motivated derogation keeps its end
    # a later change that leaves the length alone asks nothing again; a new end asks again
    contract_id = confirmed.json()["id"]
    assert _json(client, "patch", f"/api/v1/purchases/contracts/{contract_id}/", {"notes": "Consegne settimanali"}).status_code == 200
    assert _json(client, "patch", f"/api/v1/purchases/contracts/{contract_id}/", {"end_date": "2027-02-28"}).status_code == 409
    assert _json(client, "patch", f"/api/v1/purchases/contracts/{contract_id}/",
                 {"end_date": "2027-02-28", "acknowledge": ["contract_duration_below_minimum"]}).status_code == 200


def test_a_short_contract_without_a_derogation_covers_the_deliveries_up_to_its_conventional_end():
    seller = supplier()
    contract = _contract(seller, prices=[{"unit_price": "0.8000"}], start=date(2026, 9, 1), end=date(2026, 10, 31),
                         acknowledge=["contract_duration_below_minimum"])
    assert purchases.conventional_end(contract) == date(2027, 8, 31)
    intake = intake_of(own_weighing(seller, "500.000"))  # delivered on 25/11/2026, after the end written
    assert (intake.contract_id, [w["code"] for w in intake.warnings]) == (contract.id, [])
    assert purchases.active_contract(seller.id, date(2027, 8, 31)) == contract
    assert purchases.active_contract(seller.id, date(2027, 9, 1)) is None
    # a motivated derogation keeps the end written
    other = supplier()
    _contract(other, prices=[{"unit_price": "0.8000"}], start=date(2026, 9, 1), end=date(2026, 10, 31),
              derogation_reason="Stagionalità della campagna")
    assert intake_of(own_weighing(other, "100.000")).contract_id is None


def test_p13_a_delivery_before_the_signature_warns():
    seller = supplier()
    contract = _contract(seller, signed_on="2026-11-04", prices=[{"unit_price": "0.8000"}])
    intake = intake_of(own_weighing(seller, "500.000", when=datetime(2026, 11, 3, 9, 0, tzinfo=ROME)))
    assert intake.contract_id == contract.id
    assert [w["code"] for w in intake.warnings] == ["contract_signed_after_delivery"]
    assert purchases.pending_confirmations(intake) == []


def test_without_a_contract_the_policy_asks_a_confirmation_warns_or_blocks():
    seller = supplier()
    intake = intake_of(own_weighing(seller, "300.000"))
    assert [(w["code"], w["confirm"]) for w in intake.warnings] == [("contract_missing", True)]
    with pytest.raises(PurchaseError) as refused:
        purchases.price_intake(intake.id, {"unit_price": "0.8000"}, actor=office())
    assert (refused.value.code, refused.value.extra["warnings"][0]["code"]) == ("confirmation_required", "contract_missing")
    with pytest.raises(PurchaseError) as refused:
        purchases.confirm_intake(intake.id, {"acknowledge": [], "reason": REASON}, actor=office())
    assert refused.value.code == "confirmation_required"
    with pytest.raises(PurchaseError) as refused:
        purchases.confirm_intake(intake.id, {"acknowledge": ["contract_missing"], "reason": "corto"}, actor=office())
    assert refused.value.code == "reason_required"
    purchases.confirm_intake(intake.id, {"acknowledge": ["contract_missing"], "reason": REASON}, actor=office())
    priced, _warnings = purchases.price_intake(intake.id, {"unit_price": "0.8000"}, actor=office())
    assert priced.amount == D("240.00") and priced.amount_fixed_on == TODAY
    with pytest.raises(PurchaseError) as refused:
        purchases.confirm_intake(intake.id, {"acknowledge": ["contract_missing"], "reason": REASON}, actor=office())
    assert refused.value.code == "nothing_to_confirm"
    policy(purchase_contract_required="warn")
    assert intake_of(own_weighing(seller, "100.000")).warnings[0]["confirm"] is False
    policy(purchase_contract_required="block")
    weighing = own_weighing(seller, "100.000", validate=False)
    with pytest.raises(LifecycleError) as blocked:
        weighings.validate(weighing.pk, actor=office())
    assert (blocked.value.status, blocked.value.code) == (409, "contract_missing")
    assert not Weighing.objects.get(pk=weighing.pk).is_validated  # rolled back


def test_a_supplier_without_fascicolo_asks_a_confirmation_and_the_quantity_is_watched():
    seller = supplier(fascicolo=False)
    _contract(seller, prices=[{"unit_price": "0.8000"}], max_kg="1000.000")
    first = intake_of(own_weighing(seller, "800.000"))
    assert [(w["code"], w.get("confirm")) for w in first.warnings] == [("FASCICOLO_REQUIRED", True)]
    second = intake_of(own_weighing(seller, "300.000"))
    codes = {w["code"]: w for w in second.warnings}
    assert codes["contract_quantity_exceeded"]["total_kg"] == "1100.000" and "FASCICOLO_REQUIRED" in codes


def test_the_contract_of_an_intake_is_the_suppliers(client):
    seller, other = supplier(), supplier()
    intake = intake_of(own_weighing(seller, "300.000"))
    foreign = _contract(other, prices=[{"unit_price": "0.8000"}])
    _login(client, "office")
    refused = _json(client, "patch", f"/api/v1/purchases/intakes/{intake.id}/", {"contract_id": foreign.id})
    assert (refused.status_code, refused.json()["code"]) == (409, "contract_supplier_mismatch")
    mine = _contract(seller, prices=[{"unit_price": "0.8000"}])
    response = _json(client, "patch", f"/api/v1/purchases/intakes/{intake.id}/", {"contract_id": mine.id})
    assert response.status_code == 200 and response.json()["contract_id"] == mine.id
    assert response.json()["warnings"] == [] and response.json()["pending_confirmations"] == []
    assert _json(client, "patch", f"/api/v1/purchases/intakes/{intake.id}/", {"kg": "1"}).status_code == 400


def test_contract_validation_and_void():
    seller = supplier()
    admin = UserFactory(role="admin")
    for body, code in (({"subject": "olives", "price_mode": "per_kg_olives", "start_date": "2026-10-01", "end_date": "2026-09-01"},
                        "invalid_dates"),
                       ({"subject": "bulk_oil", "price_mode": "per_yield", "start_date": "2026-10-01", "end_date": "2027-10-01"},
                        "invalid_price_mode"),
                       ({"subject": "olives", "price_mode": "to_be_fixed", "start_date": "2026-10-01", "end_date": "2027-10-01"},
                        "price_criterion_required"),
                       ({"subject": "nope", "price_mode": "per_kg_olives", "start_date": "2026-10-01"}, "invalid_value")):
        with pytest.raises(PurchaseError) as refused:
            purchases.create_contract({"counterparty_id": seller.id, **body}, actor=admin)
        assert (refused.value.status, refused.value.code) == (400, code), body
    contract = _contract(seller, mode="per_quality", prices=[{"category": "evo", "unit_price": "9.5000"}])
    with pytest.raises(PurchaseError) as refused:
        purchases.add_price(contract.id, {"unit_price": "1.0000"}, actor=admin)
    assert refused.value.code == "invalid_category"
    with pytest.raises(PurchaseError) as refused:
        purchases.add_price(contract.id, {"category": "evo", "unit_price": "9.0000", "valid_from": "2026-09-01"}, actor=admin)
    assert refused.value.code == "price_exists"
    purchases.add_price(contract.id, {"kind": "premium", "premium": "organic", "unit_price": "0.5000"}, actor=admin)
    intake = intake_of(own_weighing(seller, "100.000"))
    with pytest.raises(PurchaseError) as refused:
        purchases.void_contract(contract.id, {"reason": "Contratto sostituito da un altro"}, actor=admin)
    assert (refused.value.code, refused.value.extra["intakes"]) == ("contract_in_use", 1)
    purchases.void_intake(intake.id, {"reason": "Pesata di prova da annullare"}, actor=admin)
    voided = purchases.void_contract(contract.id, {"reason": "Contratto sostituito da un altro"}, actor=admin)
    assert voided.voided_at is not None
    with pytest.raises(PurchaseError) as refused:
        purchases.update_contract(contract.id, {"notes": "x"}, actor=admin)
    assert refused.value.code == "contract_voided"


def test_p16_the_signed_contract_is_served_to_the_staff_only_with_no_store(client):
    contract = _contract(supplier(), prices=[{"unit_price": "0.8000"}])
    _login(client, "office")
    upload = SimpleUploadedFile("contratto.pdf", b"%PDF-1.4 contratto firmato", content_type="application/pdf")
    assert client.post(f"/api/v1/purchases/contracts/{contract.id}/signed-file/", {"file": upload}).status_code == 403
    _login(client, "admin")
    upload = SimpleUploadedFile("contratto.pdf", b"%PDF-1.4 contratto firmato", content_type="application/pdf")
    response = client.post(f"/api/v1/purchases/contracts/{contract.id}/signed-file/", {"file": upload})
    assert response.status_code == 201, response.content
    _login(client, "office")
    download = client.get(f"/api/v1/purchases/contracts/{contract.id}/signed-file/")
    assert download.status_code == 200 and download["Cache-Control"] == "no-store"
    assert download.content == b"%PDF-1.4 contratto firmato"
    for role in ("viewer", "tablet", "forklift"):
        _login(client, role)
        assert client.get(f"/api/v1/purchases/contracts/{contract.id}/signed-file/").status_code == 403, role


# --- P-06, P-07: the valuation -----------------------------------------------------------------------


def _milled_intake(seller, contract_prices, *, mode, olives="1000.000", oil="180.00", storage=None):
    _contract(seller, mode=mode, prices=contract_prices)
    weighing = own_weighing(seller, olives)
    ticket = own_partita([weighing])
    batch = mill(ticket, storage or tank(), oil_kg=oil)
    return intake_of(weighing), ticket, batch


def test_p06_the_price_per_kg_of_olives_per_yield_and_per_quality():
    per_kg = supplier()
    _contract(per_kg, prices=[{"unit_price": "0.8000"}])
    intake = intake_of(own_weighing(per_kg, "1000.000"))
    priced, _warnings = purchases.price_intake(intake.id, {}, actor=office())
    assert (priced.amount, priced.unit_price, priced.price_mode, priced.amount_fixed_on) == (
        D("800.00"), D("0.8000"), "per_kg_olives", TODAY)
    yielded, _ticket, batch = _milled_intake(supplier(), [{"unit_price": "0.0500"}], mode="per_yield")
    priced, _warnings = purchases.price_intake(yielded.id, {}, actor=office())
    assert (priced.yield_percent, priced.yield_basis, priced.amount, priced.oil_kg) == (D("18.00"), "industrial", D("900.00"),
                                                                                       D("180.00"))
    assert priced.amount_fixed_on == batch.completed_at.astimezone(ROME).date()
    batch.refresh_from_db()
    assert batch.oil_kg == D("180.00")  # the price's yield never touches the batch
    quality, ticket, _batch = _milled_intake(supplier(), [{"category": "evo", "unit_price": "9.5000"},
                                                          {"category": "virgin", "unit_price": "7.0000"},
                                                          {"category": "lampante", "unit_price": "4.0000"}], mode="per_quality")
    with pytest.raises(PurchaseError) as refused:
        purchases.price_intake(quality.id, {}, actor=office())
    assert refused.value.code == "analysis_missing_for_price"
    sample = OilSampleFactory(ticket=ticket, tank=None, owner=None)
    analysis = OilAnalysisFactory(sample=sample, proposed_category="virgin")
    priced, _warnings = purchases.price_intake(quality.id, {}, actor=office())
    assert (priced.category, priced.amount, priced.analysis_id) == ("virgin", D("1260.00"), analysis.id)
    assert priced.price_lines[0] == {"kind": "base", "basis": "oil_kg", "basis_kg": "180.00", "category": "virgin",
                                     "unit_price": "7.0000", "amount": "1260.00"}


def test_the_premiums_the_lab_and_the_conventional_yield():
    seller = supplier()
    contract = _contract(seller, mode="per_yield", prices=[{"unit_price": "0.0500"},
                                                          {"kind": "premium", "premium": "organic", "unit_price": "0.1000"}],
                         conventional_yield_percent="20.00")
    weighing = own_weighing(seller, "1000.000", is_organic=True)
    mill(own_partita([weighing]), tank(), oil_kg="180.00")
    intake = intake_of(weighing)
    priced, _warnings = purchases.price_intake(intake.id, {}, actor=office())
    assert priced.amount == D("1000.00")  # 900.00 + 1000 kg × 0.1000
    priced, warnings = purchases.price_intake(intake.id, {"yield_basis": "conventional"}, actor=office())
    assert priced.amount == D("1100.00") and warnings[0] == {"code": "price_yield_differs_from_register", "severity": "info",
                                                            "yield_percent": "20.00", "register_yield_percent": "18.00"}
    with pytest.raises(PurchaseError) as refused:
        purchases.price_intake(intake.id, {"yield_basis": "lab"}, actor=office())
    assert refused.value.code == "yield_missing"
    priced, _warnings = purchases.price_intake(intake.id, {"yield_basis": "lab", "yield_percent": "19.00"}, actor=office())
    assert priced.amount == D("1050.00") and contract.id == priced.contract_id


def test_p07_a_price_on_the_yield_of_a_pooled_partita_is_refused():
    policy(own_milling_pooling="pooled")
    first, second = supplier(), supplier()
    _contract(first, mode="per_yield", prices=[{"unit_price": "0.0500"}])
    weighings_list = [own_weighing(first, "600.000"), own_weighing(second, "400.000")]
    mill(own_partita(weighings_list), tank(), oil_kg="180.00")
    with pytest.raises(PurchaseError) as refused:
        purchases.price_intake(intake_of(weighings_list[0]).id, {}, actor=office())
    assert (refused.value.code, refused.value.extra["supplier_count"]) == ("yield_not_individual", 2)


def test_a_yield_before_the_milling_is_missing_and_the_approval_freezes_the_valuation():
    seller = supplier()
    _contract(seller, mode="per_yield", prices=[{"unit_price": "0.0500"}])
    intake = intake_of(own_weighing(seller, "500.000"))
    with pytest.raises(PurchaseError) as refused:
        purchases.price_intake(intake.id, {}, actor=office())
    assert refused.value.code == "yield_missing"
    with pytest.raises(PurchaseError) as refused:
        purchases.approve_intake(intake.id, actor=UserFactory(role="admin"))
    assert refused.value.code == "intake_not_priced"
    flat = supplier()
    _contract(flat, prices=[{"unit_price": "0.8000"}])
    intake = intake_of(own_weighing(flat, "500.000"))
    purchases.price_intake(intake.id, {}, actor=office())
    approved = purchases.approve_intake(intake.id, actor=UserFactory(role="admin"))
    assert approved.price_status == "approved" and approved.approved_at is not None
    for call in (lambda: purchases.price_intake(intake.id, {}, actor=office()),
                 lambda: purchases.update_intake(intake.id, {"contract_id": None}, actor=office()),
                 lambda: purchases.approve_intake(intake.id, actor=UserFactory(role="admin"))):
        with pytest.raises(PurchaseError) as refused:
            call()
        assert refused.value.code == "price_approved_immutable"
    revoked = purchases.revoke_approval(intake.id, {"reason": "Prezzo da correggere col fornitore"}, actor=UserFactory(role="admin"))
    assert revoked.price_status == "priced"


# --- own partite and their milling (P-03, P-04, P-05) ---------------------------------------------------


def test_p03_an_own_partita_milled_gives_its_b3_and_nothing_of_the_third_party():
    seller = supplier()
    weighing = own_weighing(seller, "2000.000")
    ticket = own_partita([weighing])
    assert (ticket.account, ticket.customer_id, ticket.olives_kg, ticket.status) == ("own", None, D("2000.00"), "queued")
    p1 = tank("P1")
    batch = mill(ticket, p1, oil_kg="300.00")
    assert (batch.sian_mode, batch.storage_tank_id, batch.own_codes) == ("own", p1.id, "b3")
    movement = TankMovement.objects.get(ticket=ticket)
    assert (movement.kind, movement.owner_id, movement.kg, movement.storage_tank_id) == ("own_milling_load", None, D("300.00"), p1.id)
    line = sian_helpers.line(sources.batch_key(batch.id, "B3"))
    assert (line.code.code, str(line.olives_kg), str(line.oil_kg), line.tank_id, line.category, line.customer_id) == (
        "B3", "2000.00", "300.00", p1.id, "pending", None)
    assert (line.ticket_id, line.milling_batch_id, line.is_third_party, line.origin_code) == (ticket.id, batch.id, False, "1")
    assert not SianOperation.objects.filter(source_key__in=register.batch_keys(batch.id)).exists()  # no T0A/T0B
    assert not PartitaCredit.objects.exists()
    ticket.refresh_from_db()
    from oilmill.services import queue as queue_service

    queue_service.transition(ticket.id, QueueTicket.STATUS_COLLECTED, actor=office())
    assert not PartitaCredit.objects.exists()


def test_the_milling_of_an_own_partita_needs_a_tank_of_the_mill():
    weighing = own_weighing(supplier(), "500.000")
    ticket = own_partita([weighing])
    from oilmill.services import queue as queue_service
    from oilmill.services.stock import StockError

    queue_service.transition(ticket.id, QueueTicket.STATUS_MILLING, actor=office())
    for destination, tank_id, code in ((None, None, "tank_required"), ("t0b", None, "invalid_destination"),
                                       ("own", 999999, "invalid_tank")):
        with pytest.raises(StockError) as refused:
            queue_service.transition(ticket.id, QueueTicket.STATUS_COMPLETED, actor=office(), destination=destination,
                                     tank_id=tank_id, oil_kg=D("75.00"))
        assert (refused.value.status, refused.value.code) == (400, code)
    reserved = tank(reserved_for="third_party")
    ticket_after, _event = queue_service.transition(ticket.id, QueueTicket.STATUS_COMPLETED, actor=office(), destination="own",
                                                    tank_id=reserved.id, oil_kg=D("75.00"))
    assert [w["code"] for w in ticket_after.warnings] == ["tank_reserved_mismatch"]
    # the reopening (with the oil not locked at the completion) reverses the load, the next completion loads again
    policy(oil_edit_lock="delivery")
    queue_service.transition(ticket.id, QueueTicket.STATUS_MILLING, actor=office())
    assert stock_balance(reserved) == D("0.00")
    queue_service.transition(ticket.id, QueueTicket.STATUS_COMPLETED, actor=office())  # its oil and tank kept
    assert stock_balance(reserved) == D("75.00")


def stock_balance(storage):
    from oilmill.services import stock

    return stock.balance(storage, owner=None)


def test_own_partite_take_one_supplier_and_one_provenance(client):
    first, second = supplier(), supplier()
    a, b = own_weighing(first, "300.000"), own_weighing(second, "200.000")
    with pytest.raises(PurchaseError) as refused:
        own_partita([a, b])
    assert (refused.value.code, refused.value.extra["supplier_ids"]) == ("own_partita_mixed_supplier", sorted([first.id, second.id]))
    third = WeighingFactory()
    with pytest.raises(PurchaseError) as refused:
        own_partita([a, third])
    assert refused.value.code == "own_partita_account_mismatch"
    organic = own_weighing(first, "100.000", is_organic=True)
    with pytest.raises(PurchaseError) as refused:
        own_partita([a, organic])
    assert refused.value.code == "invalid_partita"
    ticket = own_partita([a])
    with pytest.raises(PurchaseError) as refused:
        own_partita([a])
    assert refused.value.code == "already_enqueued"
    _login(client, "office")
    response = _json(client, "post", f"/api/v1/purchases/partite/{ticket.id}/weighings/",
                     {"intake_ids": [intake_of(own_weighing(first, "150.000")).id]})
    assert response.status_code == 200, response.content
    assert response.json()["olives_kg"] == "450.00"
    refused = _json(client, "post", f"/api/v1/purchases/partite/{ticket.id}/weighings/", {"weighing_ids": [b.id]})
    assert (refused.status_code, refused.json()["code"]) == (409, "own_partita_mixed_supplier")
    third_ticket = sian_helpers.complete()[0]
    refused = _json(client, "post", f"/api/v1/purchases/partite/{third_ticket.id}/weighings/", {"weighing_ids": [b.id]})
    assert (refused.status_code, refused.json()["code"]) == (409, "own_partita_account_mismatch")
    # the queue's undo of the enqueue removes the own partita
    created = _json(client, "post", "/api/v1/purchases/partite/", {"weighing_ids": [b.id]})
    assert created.status_code == 201, created.content
    from oilmill.services import queue as queue_service

    queue_service.undo(created.json()["event_id"], actor=office())
    assert not QueueTicket.objects.filter(pk=created.json()["id"]).exists()
    assert Weighing.objects.get(pk=b.id).queue_ticket_id is None


def test_p04_a_b3_without_its_olives_is_refused_and_passes_with_them():
    p1 = tank("P1")
    weighing = own_weighing(supplier(), "2000.000")
    batch = mill(own_partita([weighing]), p1, oil_kg="300.00")
    b3 = sian_helpers.line(sources.batch_key(batch.id, "B3"))
    a1 = sian_helpers.line(intake_of(weighing).sian_key)
    admin = UserFactory(role="admin")
    results, _status = review.confirm([b3.id], actor=admin, acknowledge=ACK)
    outcome = results[0]
    assert outcome["outcome"] == "check_failed"
    failed = {check["code"]: check for check in outcome["checks"]}
    assert failed["olive_stock_non_negative"]["required_kg"] == "2000.00" and failed["olive_stock_non_negative"]["available_kg"] == "0.00"
    results, _status = review.confirm([a1.id, b3.id], actor=admin, acknowledge=ACK)
    assert {row["outcome"] for row in results} == {"confirmed"}, results


def test_p05_a_dop_partita_is_always_b3_and_b0_is_refused_on_dop_olives():
    policy(own_milling_codes="b0_b1_b2")
    plain = own_weighing(supplier(), "1000.000")
    batch = mill(own_partita([plain]), tank(), oil_kg="150.00")
    assert batch.own_codes == "b0_b2"
    b0, b2 = sian_helpers.line(sources.batch_key(batch.id, "B0")), sian_helpers.line(sources.batch_key(batch.id, "B2"))
    assert (b0.code.code, str(b0.olives_kg), b0.oil_kg, b0.tank_id) == ("B0", "1000.00", None, None)
    assert (b2.code.code, b2.olives_kg, str(b2.oil_kg), b2.category) == ("B2", None, "150.00", "pending")
    assert not SianOperation.objects.filter(source_key=sources.batch_key(batch.id, "B3")).exists()
    dop = own_weighing(supplier(), "800.000", certification="dop", certification_name="Terra di Bari")
    ticket = own_partita([dop])
    from oilmill.services import queue as queue_service

    queue_service.transition(ticket.id, QueueTicket.STATUS_MILLING, actor=office())
    completed, _event = queue_service.transition(ticket.id, QueueTicket.STATUS_COMPLETED, actor=office(), destination="own",
                                                 tank_id=tank().id, oil_kg=D("120.00"))
    assert {"code": "dop_requires_b3", "severity": "info"} in completed.warnings
    batch = MillingBatch.objects.get(ticket=ticket)
    line = sian_helpers.line(sources.batch_key(batch.id, "B3"))
    assert (batch.own_codes, line.code.code, line.origin_code, line.certification) == ("b3", "B3", "13", "dop")
    manual = SianOperationFactory(code=SianOperationCode.objects.get(code="B0", valid_from=date(2014, 1, 1)), customer=None,
                                  is_third_party=False, olives_kg=D("800.00"), oil_kg=None, certification="dop",
                                  source_key="batch:999999:B0")
    results = {r["code"]: r for r in checks.run([manual], policy=AdminPolicy.get_current())[manual.id]}
    assert results["code_valid"]["passed"] is False and results["code_valid"]["problem"] == "dop_code_not_allowed"


# --- P-17: voiding an intake -------------------------------------------------------------------------


def test_p17_voiding_an_intake_cancels_its_a1_and_a_milled_one_is_in_use():
    seller = supplier()
    weighing = own_weighing(seller, "1250.000")
    intake = intake_of(weighing)
    a1 = sian_helpers.mark_sent(sian_helpers.line(intake.sian_key))
    with pytest.raises(PurchaseError) as refused:
        purchases.void_intake(intake.id, {"reason": "corto"}, actor=office())
    assert refused.value.code == "reason_required"
    purchases.void_intake(intake.id, {"reason": "Olive restituite al fornitore"}, actor=office())
    cancel = sian_helpers.line(intake.sian_key)
    assert (cancel.revision, cancel.action, cancel.corrects_id, str(cancel.olives_kg)) == (1, "cancel", a1.id, "1250.00")
    with pytest.raises(PurchaseError) as refused:
        purchases.void_intake(intake.id, {"reason": "Olive restituite al fornitore"}, actor=office())
    assert refused.value.code == "intake_voided"
    # the validation again brings the intake back (the same row, its kg)
    weighings.invalidate(weighing.pk, actor=UserFactory(role="admin"))
    weighings.validate(weighing.pk, actor=office())
    intake.refresh_from_db()
    assert intake.voided_at is None
    # the source is back as the SIAN holds it: the cancellation never sent is no longer needed
    assert sian_helpers.line(intake.sian_key, revision=0).status == "accepted"
    assert sian_helpers.line(intake.sian_key).status == "cancelled"
    queued = own_weighing(seller, "300.000")
    own_partita([queued])
    with pytest.raises(PurchaseError) as refused:
        purchases.void_intake(intake_of(queued).id, {"reason": "Olive restituite al fornitore"}, actor=office())
    assert refused.value.code == "intake_in_partita"
    milled = own_weighing(seller, "400.000")
    mill(own_partita([milled]), tank(), oil_kg="60.00")
    with pytest.raises(PurchaseError) as refused:
        purchases.void_intake(intake_of(milled).id, {"reason": "Olive restituite al fornitore"}, actor=office())
    assert refused.value.code == "intake_in_use"
    # a validated own weighing with its intake is invalidated, never deleted
    with pytest.raises(LifecycleError) as refused:
        weighings.delete(weighing.pk, actor=UserFactory(role="admin"))
    assert refused.value.code == "weighing_has_intake"


def test_a_contribution_approved_as_a_purchase_is_revoked_and_never_self_invoiced():
    from oilmill.tests.factories import OliveIntakeFactory

    seller = supplier()
    admin = UserFactory(role="admin")
    # approved before the valuation was the purchases' only
    legacy = OliveIntakeFactory(weighing=own_weighing(seller, "300.000", validate=False), supplier=seller,
                                kind=OliveIntake.KIND_CONTRIBUTION, price_status=OliveIntake.PRICE_APPROVED,
                                amount=D("240.00"), approved_at=NOW)
    bought = intake_of(own_weighing(seller, "100.000"))
    OliveIntake.objects.filter(pk=bought.pk).update(price_status=OliveIntake.PRICE_APPROVED, amount=D("80.00"), approved_at=NOW)
    offered = [row["intake_id"] for row in drafts.candidates(seller, "purchase") if row["kind"] == "intake"]
    assert offered == [bought.id]
    purchases.revoke_approval(legacy.id, {"reason": "Conferimento approvato come acquisto"}, actor=admin)
    # back to "open" without its valuation: a settlement plan takes it, as the contributions never valued here
    revoked = OliveIntake.objects.get(pk=legacy.pk)
    assert (revoked.price_status, revoked.amount, revoked.approved_at, revoked.priced_at, revoked.price_lines) == (
        OliveIntake.PRICE_OPEN, None, None, None, [])
    event = AuditEvent.objects.filter(event_type="purchase.intake_approval_revoked").latest("id")
    assert (event.payload["price_status"], event.before["amount"], event.after["amount"]) == ("open", "240.00", None)


def test_the_intake_names_its_partita_by_its_number(client):
    seller = supplier()
    weighing = own_weighing(seller, "300.000")
    ticket = own_partita([weighing])
    intake = intake_of(weighing)
    client.force_login(office())
    body = client.get(f"/api/v1/purchases/intakes/{intake.id}/").json()
    assert (body["queue_ticket_id"], body["queue_number"]) == (ticket.id, ticket.queue_number)
    listed = {row["id"]: row for row in client.get("/api/v1/purchases/intakes/").json()["results"]}
    assert listed[intake.id]["queue_number"] == ticket.queue_number


def test_an_own_harvest_approved_before_the_rule_goes_back_to_open_when_revoked():
    from oilmill.tests.factories import OliveIntakeFactory

    # valued and approved when the own harvest still was; today only the purchases are valued
    legacy = OliveIntakeFactory(weighing=own_weighing(supplier(), "200.000", validate=False), supplier=None,
                                kind=OliveIntake.KIND_OWN_HARVEST, price_status=OliveIntake.PRICE_APPROVED,
                                amount=D("100.00"), approved_at=NOW)
    purchases.revoke_approval(legacy.id, {"reason": "Olive proprie approvate come acquisto"}, actor=UserFactory(role="admin"))
    revoked = OliveIntake.objects.get(pk=legacy.pk)
    assert (revoked.price_status, revoked.amount, revoked.approved_at, revoked.price_lines) == (
        OliveIntake.PRICE_OPEN, None, None, [])


def test_an_own_partita_takes_one_dop_whatever_the_case_of_its_name():
    seller = supplier()
    first = own_weighing(seller, "300.000", certification="dop", certification_name="Terra di Bari")
    second = own_weighing(seller, "200.000", certification="dop", certification_name="terra di  BARI")
    ticket = own_partita([first, second])
    assert sorted(Weighing.objects.filter(queue_ticket=ticket).values_list("id", flat=True)) == sorted([first.id, second.id])


def test_an_approved_intake_is_voided_only_after_revoking_its_approval(client):
    seller = supplier()
    _contract(seller, prices=[{"unit_price": "0.8000"}])
    weighing = own_weighing(seller, "100.000")
    intake = intake_of(weighing)
    purchases.price_intake(intake.id, {}, actor=office())
    admin = UserFactory(role="admin")
    purchases.approve_intake(intake.id, actor=admin)
    client.force_login(admin)
    url = f"/api/v1/purchases/intakes/{intake.id}/void/"
    refused = _json(client, "post", url, {"reason": "Olive restituite al fornitore"})
    assert (refused.status_code, refused.json().get("code"), refused.json().get("intake_id")) == (409, "intake_approved", intake.id)
    assert refused.json()["detail"] == "Revoca prima l'approvazione del prezzo."
    intake.refresh_from_db()
    assert (intake.voided_at, intake.price_status) == (None, OliveIntake.PRICE_APPROVED)
    assert not AuditEvent.objects.filter(event_type="purchase.intake_voided").exists()
    # the invalidation of its weighing voids the intake: refused the same way
    with pytest.raises(LifecycleError) as invalidated:
        weighings.invalidate(weighing.pk, actor=admin)
    assert (invalidated.value.status, invalidated.value.code) == (409, "intake_approved")
    assert Weighing.objects.get(pk=weighing.pk).is_validated
    purchases.revoke_approval(intake.id, {"reason": "Prezzo da correggere col fornitore"}, actor=admin)
    voided = _json(client, "post", url, {"reason": "Olive restituite al fornitore"})
    assert voided.status_code == 200, voided.content
    assert OliveIntake.objects.get(pk=intake.id).voided_at is not None


def test_the_invalidation_of_a_paid_intake_is_refused():
    seller = supplier()
    _contract(seller, prices=[{"unit_price": "0.8000"}])
    weighing = own_weighing(seller, "100.000")
    intake = intake_of(weighing)
    purchases.price_intake(intake.id, {}, actor=office())
    purchases.approve_intake(intake.id, actor=UserFactory(role="admin"))
    purchases.record_supplier_payment({"supplier_id": seller.id, "amount": "80.00", "method": "bank_transfer"}, actor=office())
    with pytest.raises(LifecycleError) as refused:
        weighings.invalidate(weighing.pk, actor=UserFactory(role="admin"))
    assert (refused.value.status, refused.value.code) == (409, "intake_paid")
    with pytest.raises(PurchaseError) as refused:
        purchases.revoke_approval(intake.id, {"reason": "Prezzo da correggere col fornitore"}, actor=UserFactory(role="admin"))
    assert refused.value.code == "intake_paid"


# --- P-10: the self-invoice ----------------------------------------------------------------------------


def _approved(seller, kg="1250.000", price="0.8000"):
    _contract(seller, prices=[{"unit_price": price}])
    intake = intake_of(own_weighing(seller, kg))
    purchases.price_intake(intake.id, {}, actor=office())
    return purchases.approve_intake(intake.id, actor=UserFactory(role="admin"))


def _contribution():
    """A member's delivery validated with the cooperative on: its intake, of kind ``contribution``."""
    from oilmill.tests import cooperative_helpers

    cooperative_helpers.SEED.seed(django_apps, None)
    cooperative_helpers.FIX_SEED.seed(django_apps, None)
    policy(cooperative_mode="on")
    return cooperative_helpers.contribution(cooperative_helpers.member(), "2000.000")


def test_a_contribution_and_the_own_harvest_are_never_valued_nor_approved_as_purchases(client):
    contribution = _contribution()
    harvest = intake_of(own_weighing(None, "300.000"))
    assert (contribution.kind, harvest.kind) == ("contribution", "own_harvest")
    _login(client, "office")
    for intake in (contribution, harvest):
        refused = _json(client, "post", f"/api/v1/purchases/intakes/{intake.id}/price/", {"unit_price": "0.8000"})
        assert refused.status_code == 409, refused.content
        assert (refused.json()["code"], refused.json()["intake_id"], refused.json()["kind"]) == (
            "intake_not_purchase", intake.id, intake.kind)
    _login(client, "admin")
    refused = _json(client, "post", f"/api/v1/purchases/intakes/{contribution.id}/approve/")
    assert (refused.status_code, refused.json()["code"]) == (409, "intake_not_purchase")
    assert list(OliveIntake.objects.filter(pk__in=[contribution.id, harvest.id]).values_list("price_status", "amount")) == [
        ("open", None), ("open", None)]
    assert not AuditEvent.objects.filter(event_type__in=["purchase.intake_priced", "purchase.intake_approved"]).exists()


def test_a_contribution_approved_before_is_never_a_payable_of_the_supplier():
    contribution = _contribution()
    # a contribution valued and approved from the intakes before the fix: the plan pays it, never the payables
    OliveIntake.objects.filter(pk=contribution.pk).update(price_status="approved", amount=D("1600.00"), amount_fixed_on=TODAY,
                                                         approved_at=NOW)
    member_customer = contribution.supplier
    assert purchases.payables(supplier_id=member_customer.id, include_members=True) == []
    payment, warnings = purchases.record_supplier_payment(
        {"supplier_id": member_customer.id, "amount": "100.00", "method": "pos"}, actor=office())
    assert (payment.allocations.count(), warnings[0]["code"]) == (0, "payment_unallocated")
    with pytest.raises(PurchaseError) as refused:
        purchases.record_supplier_payment({"supplier_id": member_customer.id, "amount": "100.00", "method": "pos",
                                           "allocations": [{"intake_id": contribution.id, "amount": "100.00"}]},
                                          actor=office())
    assert (refused.value.status, refused.value.code, refused.value.extra["intake_id"]) == (
        409, "intake_not_purchase", contribution.id)


def test_the_approval_of_an_intake_in_a_document_of_the_supplier_is_not_revoked(client):
    seller = supplier(regime="ordinary")
    intake = _approved(seller, kg="500.000")
    client.force_login(office())
    assert client.get(f"/api/v1/purchases/intakes/{intake.id}/").json()["invoiced"] is False
    purchases.record_purchase_document({"supplier_id": seller.id, "number": "FT-12", "issued_on": TODAY.isoformat(),
                                        "taxable_amount": "400.00", "vat_amount": "16.00", "total_amount": "416.00",
                                        "intake_ids": [intake.id]}, actor=office())
    with pytest.raises(PurchaseError) as refused:
        purchases.revoke_approval(intake.id, {"reason": "Prezzo da rivedere con il fornitore"}, actor=UserFactory(role="admin"))
    assert (refused.value.status, refused.value.code, refused.value.extra["intake_id"]) == (409, "intake_invoiced", intake.id)
    assert OliveIntake.objects.get(pk=intake.pk).price_status == "approved"
    # the page hides the revocation of an invoiced intake
    assert client.get(f"/api/v1/purchases/intakes/{intake.id}/").json()["invoiced"] is True


def test_p10_the_self_invoice_of_an_exempt_producer():
    seller = supplier(regime="agri_exempt")
    intake = _approved(seller)
    admin = UserFactory(role="admin")
    with pytest.raises(EInvoiceError) as refused:
        drafts.create({"source": "purchase", "intake_ids": [intake.id]}, actor=admin)
    assert (refused.value.code, refused.value.extra["threshold"]) == ("compensation_rate_missing", "AGRI_COMPENSATION_OLIVES")
    compensation("AGRI_COMPENSATION_OLIVES", "6.40")
    einvoice, _warnings = drafts.create({"source": "purchase", "intake_ids": [intake.id]}, actor=admin)
    line = einvoice.lines.get()
    assert (einvoice.document_type, einvoice.series.code, einvoice.self_invoice, einvoice.customer_id) == ("TD01", "AF", True,
                                                                                                          seller.id)
    assert (line.kind, line.quantity, line.total_price, line.vat_rate, line.olive_intake_id) == (
        "olives_purchase", D("1250.000"), D("1000.00"), D("6.40"), intake.id)
    assert (einvoice.taxable_amount, einvoice.vat_amount, einvoice.total_amount) == (D("1000.00"), D("64.00"), D("1064.00"))
    with pytest.raises(EInvoiceError) as refused:
        drafts.create({"source": "purchase", "intake_ids": [intake.id]}, actor=admin)
    assert refused.value.code == "already_invoiced"
    with pytest.raises(PurchaseError) as refused:
        purchases.revoke_approval(intake.id, {"reason": "Prezzo da correggere col fornitore"}, actor=admin)
    assert refused.value.code == "intake_invoiced"
    other = _approved(supplier(regime="agri_special"))
    with pytest.raises(EInvoiceError) as refused:
        drafts.create({"source": "purchase", "intake_ids": [other.id]}, actor=admin)
    assert refused.value.code == "self_invoice_not_exempt"
    open_intake = intake_of(own_weighing(seller, "10.000"))
    with pytest.raises(EInvoiceError) as refused:
        drafts.create({"source": "purchase", "intake_ids": [open_intake.id]}, actor=admin)
    assert refused.value.code == "intake_not_approved"


# --- the suppliers' documents ----------------------------------------------------------------------------


def test_a_purchase_document_links_the_intakes_and_the_missing_one_opens_after_the_16th(client):
    seller = supplier(regime="ordinary")
    delivered = datetime(2026, 10, 5, 9, 0, tzinfo=ROME)
    intake = intake_of(own_weighing(seller, "500.000", when=delivered))
    policy(document_unmatched_grace_days=7)
    assert purchases.document_due_day(date(2026, 10, 5), AdminPolicy.get_current()) == date(2026, 11, 23)
    items = purchases.missing_documents(today=date(2026, 11, 23))
    assert [(item["code"], item["intake_id"], item["since"]) for item in items] == [
        ("PURCHASE_DOCUMENT_MISSING", intake.id, "2026-11-23")]
    assert purchases.missing_documents(today=date(2026, 11, 22)) == []
    exempt = intake_of(own_weighing(supplier(regime="agri_exempt"), "100.000", when=delivered))
    assert exempt.id not in [item["intake_id"] for item in purchases.missing_documents(today=date(2026, 11, 25))]
    _login(client, "office")
    body = {"supplier_id": seller.id, "number": "FT-12", "issued_on": "2026-10-31", "taxable_amount": "400.00",
            "vat_amount": "16.00", "total_amount": "416.00", "intake_ids": [intake.id]}
    refused = _json(client, "post", "/api/v1/purchases/documents/", {**body, "total_amount": "415.00"})
    assert (refused.status_code, refused.json()["code"]) == (400, "amounts_mismatch")
    refused = _json(client, "post", "/api/v1/purchases/documents/", {**body, "intake_ids": [exempt.id]})
    assert (refused.status_code, refused.json()["code"]) == (400, "invalid_intake")
    response = _json(client, "post", "/api/v1/purchases/documents/", body)
    assert response.status_code == 201, response.content
    assert response.json()["intake_ids"] == [intake.id]
    assert purchases.missing_documents(today=date(2026, 11, 25)) == []
    again = _json(client, "post", "/api/v1/purchases/documents/", body)
    assert (again.status_code, again.json()["code"]) == (409, "document_exists")
    listing = client.get("/api/v1/purchases/documents/missing/").json()
    assert listing["count"] == 0
    voided = _json(client, "post", f"/api/v1/purchases/documents/{response.json()['id']}/void/", {"reason": "Fattura errata"})
    assert voided.status_code == 200 and voided.json()["voided_at"] is not None
    assert [item["intake_id"] for item in purchases.missing_documents(today=date(2026, 11, 25))] == [intake.id]


# --- supplier payments (P-11, P-12) ------------------------------------------------------------------


def test_p11_the_cash_limit_also_when_the_mill_pays(client):
    seller = supplier()
    intake = _approved(seller, kg="7500.000", price="0.8000")  # 6000.00 EUR
    _login(client, "office")
    body = {"supplier_id": seller.id, "amount": "5000.00", "method": "cash"}
    refused = _json(client, "post", "/api/v1/supplier-payments/", body)
    assert refused.status_code == 400 and (refused.json()["code"], refused.json()["limit"]) == ("cash_limit", "5000.00")
    response = _json(client, "post", "/api/v1/supplier-payments/", {**body, "amount": "4999.99"})
    assert response.status_code == 201, response.content
    # WH-C: an allocation names a member's settlement too (none here)
    assert response.json()["allocations"] == [{"id": response.json()["allocations"][0]["id"], "intake_id": intake.id,
                                               "oil_purchase_id": None, "member_settlement_id": None, "amount": "4999.99"}]
    # the cash already paid on the same intake counts
    refused = _json(client, "post", "/api/v1/supplier-payments/", {**body, "amount": "10.00"})
    assert (refused.status_code, refused.json()["code"], refused.json()["intake_id"]) == (400, "cash_limit", intake.id)
    assert _json(client, "post", "/api/v1/supplier-payments/", {**body, "method": "bank_transfer"}).status_code == 201
    assert _json(client, "post", "/api/v1/supplier-payments/", {**body, "method": "oil"}).json()["code"] == "invalid_method"


def test_payment_allocations_validation():
    seller = supplier()
    intake = _approved(seller, kg="1000.000", price="0.8000")  # 800.00
    open_intake = intake_of(own_weighing(seller, "10.000"))
    other = _approved(supplier())
    for allocations, code in (([{"intake_id": intake.id, "amount": "900.00"}], "allocation_exceeds_residual"),
                              ([{"intake_id": other.id, "amount": "10.00"}], "invalid_allocation"),
                              ([{"intake_id": open_intake.id, "amount": "1.00"}], "intake_not_approved"),
                              ([{"amount": "1.00"}], "invalid_allocation"),
                              ([{"intake_id": intake.id, "amount": "60.00"}], "allocation_exceeds_payment")):
        with pytest.raises(PurchaseError) as refused:
            purchases.record_supplier_payment({"supplier_id": seller.id, "amount": "50.00", "method": "bank_transfer",
                                               "allocations": allocations}, actor=office())
        assert refused.value.code == code, allocations
    payment, warnings = purchases.record_supplier_payment({"supplier_id": seller.id, "amount": "900.00", "method": "pos"},
                                                          actor=office())
    assert payment.allocations.get().amount == D("800.00") and warnings == [
        {"code": "payment_unallocated", "severity": "info", "residual": "100.00"}]


def test_p12_the_due_date_runs_from_the_day_the_amount_is_established():
    seller = supplier()
    intake = _approved(seller, kg="100.000")
    OliveIntake.objects.filter(pk=intake.pk).update(received_at=datetime(2026, 11, 3, 9, 0, tzinfo=ROME),
                                                   amount_fixed_on=date(2026, 11, 5))
    intake.refresh_from_db()
    current = AdminPolicy.get_current()
    row = purchases.payable_of(intake, policy=current, today=date(2026, 12, 5))
    assert (row["base_date"], row["terms_days"], row["due_date"], row["state"]) == ("2026-11-05", 30, "2026-12-05", "due_soon")
    row = purchases.payable_of(intake, policy=current, today=date(2026, 12, 6))
    assert row["state"] == "overdue" and row["warnings"][0] == {
        "code": "supplier_payment_overdue", "severity": "warning", "due_date": "2026-12-05", "days_late": 1,
        "late_interest_extra_points": "4.00"}
    assert purchases.payable_of(intake, policy=current, today=date(2026, 11, 20))["warnings"] == []
    policy(perishable_olives=False)
    assert purchases.payable_of(intake, policy=AdminPolicy.get_current(), today=date(2026, 12, 6))["due_date"] == "2027-01-04"


def test_a_supplier_payment_is_voided_by_the_policys_roles(client):
    seller = supplier()
    _approved(seller, kg="100.000")
    payment, _warnings = purchases.record_supplier_payment({"supplier_id": seller.id, "amount": "80.00", "method": "pos"},
                                                           actor=office())
    _login(client, "office")
    assert _json(client, "post", f"/api/v1/supplier-payments/{payment.id}/void/",
                 {"void_kind": "entry_error", "reason": "Importo errato"}).status_code == 403
    _login(client, "admin")
    refused = _json(client, "post", f"/api/v1/supplier-payments/{payment.id}/void/", {"reason": "Importo errato"})
    assert (refused.status_code, refused.json()["code"]) == (400, "void_kind_required")
    response = _json(client, "post", f"/api/v1/supplier-payments/{payment.id}/void/",
                     {"void_kind": "entry_error", "reason": "Importo errato"})
    assert response.status_code == 200 and response.json()["void_kind"] == "entry_error"
    assert _json(client, "post", f"/api/v1/supplier-payments/{payment.id}/void/",
                 {"void_kind": "entry_error", "reason": "Importo errato"}).json()["code"] == "payment_voided"
    payables = client.get("/api/v1/supplier-payments/payables/", {"supplier_id": seller.id}).json()
    assert payables["results"][0]["residual"] == "80.00"
    policy(supplier_payment_void_roles="staff")
    second, _warnings = purchases.record_supplier_payment({"supplier_id": seller.id, "amount": "80.00", "method": "pos"},
                                                          actor=office())
    _login(client, "office")
    assert _json(client, "post", f"/api/v1/supplier-payments/{second.id}/void/",
                 {"void_kind": "entry_error", "reason": "Importo errato"}).status_code == 200
    assert SupplierPayment.objects.filter(voided_at__isnull=False).count() == 2


# --- permissions and validation of the API -----------------------------------------------------------------


@pytest.mark.parametrize("role", ["viewer", "tablet", "forklift"])
def test_the_own_account_is_the_offices(client, role):
    seller = supplier()
    intake = intake_of(own_weighing(seller, "100.000"))
    _login(client, role)
    for method, url in (("get", "/api/v1/purchases/intakes/"), ("get", f"/api/v1/purchases/intakes/{intake.id}/"),
                        ("post", f"/api/v1/purchases/intakes/{intake.id}/price/"), ("get", "/api/v1/purchases/contracts/"),
                        ("post", "/api/v1/purchases/contracts/"), ("get", "/api/v1/supplier-payments/"),
                        ("post", "/api/v1/supplier-payments/"), ("get", "/api/v1/purchases/oil-purchases/"),
                        ("post", "/api/v1/purchases/bulk-sales/"), ("get", "/api/v1/purchases/documents/"),
                        ("post", "/api/v1/purchases/partite/"), ("get", "/api/v1/supplier-payments/payables/")):
        response = _json(client, method, url) if method == "post" else client.get(url)
        assert response.status_code == 403, (role, url)


def test_anonymous_users_are_refused(client):
    for url in ("/api/v1/purchases/intakes/", "/api/v1/supplier-payments/", "/api/v1/purchases/contracts/"):
        assert client.get(url).status_code in (401, 403)


def test_the_office_values_the_admins_approve_and_set_the_prices(client):
    seller = supplier()
    _contract(seller, prices=[{"unit_price": "0.8000"}])
    intake = intake_of(own_weighing(seller, "100.000"))
    _login(client, "office")
    assert client.get("/api/v1/purchases/contracts/").status_code == 200
    assert _json(client, "post", "/api/v1/purchases/contracts/", {}).status_code == 403
    priced = _json(client, "post", f"/api/v1/purchases/intakes/{intake.id}/price/")
    assert priced.status_code == 200 and priced.json()["amount"] == "80.00" and priced.json()["price_status"] == "priced"
    assert _json(client, "post", f"/api/v1/purchases/intakes/{intake.id}/approve/").status_code == 403
    _login(client, "admin")
    approved = _json(client, "post", f"/api/v1/purchases/intakes/{intake.id}/approve/")
    assert approved.status_code == 200 and approved.json()["price_status"] == "approved"
    assert approved.json()["payable"]["state"] == "open"
    listing = client.get("/api/v1/purchases/intakes/", {"supplier_id": seller.id}).json()
    assert [row["id"] for row in listing["results"]] == [intake.id]


def test_the_deferred_self_invoice_cannot_be_turned_on_while_nothing_implements_it(client):
    _login(client, "admin")
    url = "/api/v1/admin-policy/own_account/"
    refused = _json(client, "patch", url, {"self_invoice_deferred": "on"})
    assert (refused.status_code, refused.json()["code"], list(refused.json()["errors"])) == (
        400, "invalid_policy", ["self_invoice_deferred"])
    assert _json(client, "patch", url, {"self_invoice_deferred": "off"}).status_code == 200
    assert client.get(url).json()["self_invoice_deferred"] == "off"
    # a policy that had it on before: back to off
    migration = importlib.import_module("oilmill.migrations.0142_self_invoice_deferred_off")
    AdminPolicy.objects.filter(pk=AdminPolicy.get_current().pk).update(self_invoice_deferred="on")
    migration.to_off(django_apps, None)
    assert AdminPolicy.objects.get(pk=AdminPolicy.get_current().pk).self_invoice_deferred == "off"


def test_api_validation_errors(client):
    _login(client, "office")
    for url, body, code in (("/api/v1/purchases/intakes/", {}, "invalid_value"),
                            ("/api/v1/supplier-payments/", {"supplier_id": 1, "method": "cash", "amount": "1.001"},
                             "invalid_decimal"),
                            ("/api/v1/supplier-payments/", {"supplier_id": 999999, "method": "cash", "amount": "1.00"},
                             "invalid_customer"),
                            ("/api/v1/purchases/partite/", {"weighing_ids": []}, "invalid_value"),
                            ("/api/v1/purchases/documents/", {"supplier_id": 1}, "invalid_value")):
        response = _json(client, "post", url, body)
        assert (response.status_code, response.json()["code"]) == (400, code), (url, response.content)
    assert client.get("/api/v1/purchases/intakes/999999/").status_code == 404
    assert client.get("/api/v1/purchases/intakes/", {"date_from": "nope"}).status_code == 400


# --- P-16: privacy -------------------------------------------------------------------------------------


def test_p16_audit_and_events_carry_ids_never_the_suppliers_name(monkeypatch):
    from oilmill import realtime

    published = []
    monkeypatch.setattr(realtime, "publish_after_commit", lambda group, payload, **kwargs: published.append(payload))
    seller = supplier(full_name="Giuseppe Verdi Riservato", tax_code="VRDGPP80A01H501U")
    intake = _approved(seller, kg="100.000")
    purchases.record_supplier_payment({"supplier_id": seller.id, "amount": "80.00", "method": "pos"}, actor=office())
    events = AuditEvent.objects.filter(event_type__startswith="purchase.") | AuditEvent.objects.filter(
        event_type__startswith="supplier_payment.")
    assert events.filter(event_type="purchase.intake_recorded", target_id=str(intake.id)).exists()
    for event in events:
        text = json.dumps([event.payload, event.before, event.after])
        assert "Verdi" not in text and "VRDGPP80A01H501U" not in text, event.event_type
    purchase_events = [payload for payload in published if payload.get("event") == "purchases.updated"]
    assert purchase_events and all("Verdi" not in json.dumps(payload) for payload in purchase_events)
    assert all(set(payload) <= {"event", "intake_id", "weighing_id", "supplier_payment_id", "supplier_id", "contract_id",
                                "actor_id", "ticket_id", "batch_id"} for payload in purchase_events)
