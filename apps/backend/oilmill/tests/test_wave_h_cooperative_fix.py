"""WH-C fix round (docs/specs/revisione-dominio-ondata-h.md, "Cooperativa (WH-C)", and the code review of the
package): a contribution valued is never voided and an adjustment takes back a voided one (A1), the customers
read again under their locks (B1), the void of a payment with its e-invoices locked (M1), the members'
settlements out of the office's payments (M2) and of its contributions (M4); the cooperative's VAT regime
(A-1), the ristorno of the services (A-2), ALI-COMP (M-1), the advance without an estimate (M-5), the series
(M-6), the part to capital (M-7), the deduction note by financial year (B-1), the member's invoice of every
payment (B-2), the exempt member's Causale (B-4), the services on their taxable (B-5), the investor (B-6), the
prevalence (M-4), the delivery a member's weighing will get (the UI's condition)."""

import json
from datetime import date, timedelta
from decimal import Decimal

import pytest

from oilmill.models import (
    AdminPolicy,
    AuditEvent,
    EInvoice,
    MemberSettlement,
    OliveIntake,
    Ristorno,
    RistornoAllocation,
    SettlementLine,
    Weighing,
)
from oilmill.services import cooperative, cooperative_settlement, purchases
from oilmill.services.einvoicing import issue
from oilmill.services.purchases import PurchaseError
from oilmill.tests.factories import OliveIntakeFactory, UserFactory
from oilmill.tests.whc_helpers import (
    NOW,
    REASON,
    TODAY,
    admin,
    advance,
    contribution,
    member,
    office,
    plan,
    setup,
    third_party_weighing,
)
from oilmill.tests.whp_helpers import compensation, policy, supplier

D = Decimal
pytestmark = pytest.mark.django_db
OLIVES_RATE = "AGRI_COMPENSATION_OLIVES"


@pytest.fixture(autouse=True)
def _setup(monkeypatch):
    setup(monkeypatch)


def _json(client, method, url, body=None):
    return getattr(client, method)(url, json.dumps(body if body is not None else {}), content_type="application/json")


def _login(client, role):
    user = UserFactory(role=role)
    client.force_login(user)
    return user


def _refused(call, *args, **kwargs):
    with pytest.raises(PurchaseError) as refused:
        call(*args, **kwargs)
    return refused.value


def _pay(settlement, amount=None, **body):
    data = {"method": "bank_transfer", **body}
    if amount is not None:
        data["amount"] = amount
    return cooperative_settlement.pay_settlement(settlement.id, data, actor=admin())


def _codes(warnings):
    return [warning["code"] for warning in warnings]


VOID = {"reason": "Pesata registrata per errore"}


# --- A1: a contribution valued stays, an adjustment takes back a voided one ------------------------------------


def test_a1_a_contribution_with_live_advances_or_in_an_approved_plan_is_never_voided():
    policy(member_invoice_mode="member_issues")
    joined = member()
    intake = contribution(joined, "1000.000")
    plan()
    settlement = advance(joined, "500.00")
    refused = _refused(purchases.void_intake, intake.id, VOID, actor=office())
    assert (refused.status, refused.code, refused.extra["settlement_ids"]) == (409, "intake_settled", [settlement.id])
    # the weighing's invalidation goes through the same check
    assert OliveIntake.objects.get(pk=intake.id).voided_at is None
    cooperative_settlement.void_settlement(settlement.id, {"reason": "Errore"}, actor=admin())
    voided = purchases.void_intake(intake.id, VOID, actor=office())
    assert voided.voided_at is not None
    # in an approved plan: refused with the plan
    other = member()
    valued = contribution(other, "1000.000")
    approved, _w = cooperative_settlement.approve_plan(cooperative_settlement.regular_plan(valued.campaign).id, {}, actor=admin())
    refused = _refused(purchases.void_intake, valued.id, VOID, actor=office())
    assert (refused.code, refused.extra["plan_ids"]) == ("intake_settled", [approved.id])


def test_a1_a_member_with_advances_and_no_line_gets_its_balance():
    """The advance never drops out of the balance: a member whose contributions are no longer in the plan (a
    contribution voided before this round's check) is the member's debt."""
    policy(member_invoice_mode="member_issues")
    joined, other = member(), member()
    intake = contribution(joined, "1000.000")
    contribution(other, "1000.000")
    created = plan()
    advance(joined, "500.00")
    OliveIntake.objects.filter(pk=intake.id).update(voided_at=NOW, void_reason="Storno prima della correzione")
    approved, warnings = cooperative_settlement.approve_plan(created.id, {}, actor=admin())
    balances = {row.member_id: row.amount for row in MemberSettlement.objects.filter(plan=approved, kind="balance")}
    assert balances == {joined.id: D("-500.00"), other.id: D("1400.00")}
    assert "negative_balance" in _codes(warnings)


def test_a1_an_adjustment_takes_back_the_value_of_a_contribution_voided_since():
    policy(member_invoice_mode="member_issues")
    joined, other = member(), member()
    intake = contribution(joined, "1000.000")
    contribution(other, "1000.000")
    approved, _w = cooperative_settlement.approve_plan(plan().id, {}, actor=admin())
    OliveIntake.objects.filter(pk=intake.id).update(voided_at=NOW, void_reason="Storno prima della correzione")
    adjustment = cooperative_settlement.create_adjustment(approved.id, {}, actor=admin())
    computed, _w, errors = cooperative_settlement.compute_plan(adjustment.id, actor=admin())
    assert errors == []
    line = computed.lines.get()
    assert (line.intake_id, line.kg, line.base_value, line.value) == (intake.id, D("0.000"), D("1400.00"), D("-1400.00"))
    assert _codes(line.warnings) == ["contribution_voided"]
    cooperative_settlement.approve_plan(adjustment.id, {}, actor=admin())
    assert MemberSettlement.objects.get(plan=adjustment).amount == D("-1400.00")
    assert cooperative_settlement.approved_values(approved.campaign) == {joined.id: D("0.00"), other.id: D("1400.00")}


# --- B1: the customers read again under their locks --------------------------------------------------------------


def test_b1_a_member_come_in_between_the_read_and_the_locks_is_a_409_to_retry(monkeypatch):
    policy(member_invoice_mode="member_issues")
    joined, late = member(), member()
    contribution(joined, "1000.000")
    contribution(late, "1000.000")
    created = plan()
    original = cooperative_settlement._plan_customers
    calls = {"n": 0}

    def first_without_the_late_member(found):
        calls["n"] += 1
        customers = original(found)
        return [pk for pk in customers if pk != late.customer_id] if calls["n"] == 1 else customers

    monkeypatch.setattr(cooperative_settlement, "_plan_customers", first_without_the_late_member)
    refused = _refused(cooperative_settlement.approve_plan, created.id, {}, actor=admin())
    assert (refused.code, refused.extra["customer_ids"]) == ("plan_members_changed", [late.customer_id])
    assert not MemberSettlement.objects.filter(kind="balance").exists()
    approved, _w = cooperative_settlement.approve_plan(created.id, {}, actor=admin())  # the retry
    assert approved.status == "approved"


def test_b1_a_ristorno_allocated_again_between_the_read_and_the_locks_is_a_409_to_retry(monkeypatch):
    policy(member_invoice_mode="member_issues")
    first, second = member(), member()
    contribution(first, "1000.000")
    contribution(second, "1000.000")
    ristorno = cooperative_settlement.create_ristorno({"resolution_date": TODAY.isoformat(), "resolution_ref": "Assemblea",
                                                       "total_amount": "100.00", "basis": "kg"}, actor=admin())
    cooperative_settlement.allocate_ristorno(ristorno.id, {"allocations": [{"member_id": first.id, "amount": "50.00"}]},
                                             actor=admin())
    original = cooperative_settlement.lock_customers

    def allocated_meanwhile(customers):
        # a new allocation, written after the customers were read and before their locks
        RistornoAllocation.objects.create(ristorno=ristorno, member=second, amount=D("50.00"), capital_amount=D("0.00"),
                                          cash_amount=D("50.00"))
        monkeypatch.setattr(cooperative_settlement, "lock_customers", original)
        return original(customers)

    monkeypatch.setattr(cooperative_settlement, "lock_customers", allocated_meanwhile)
    refused = _refused(cooperative_settlement.approve_ristorno, ristorno.id, {}, actor=admin())
    assert (refused.code, refused.extra["customer_ids"]) == ("plan_members_changed", [second.customer_id])
    # nothing written (the allocation of the simulation went with the refused transaction); the retry approves
    assert not MemberSettlement.objects.filter(kind="ristorno").exists()
    approved, _w = cooperative_settlement.approve_ristorno(ristorno.id, {}, actor=admin())
    assert approved.status == "approved" and MemberSettlement.objects.filter(kind="ristorno").count() == 1


# --- M1, M2, M4 ------------------------------------------------------------------------------------------------


def test_m1_the_void_of_a_payment_whose_invoice_is_generated_is_a_409_never_a_500(monkeypatch):
    from oilmill.tests import einvoice_helpers

    compensation(OLIVES_RATE, "6.40")
    einvoice_helpers.configure_mill()
    customer = supplier(first_name="Giuseppe", last_name="Verdi", full_name="Giuseppe Verdi", customer_type=1,
                        vat_number=einvoice_helpers.PRODUCER_VAT, fiscal_regime_code="RF01", address="Via degli Ulivi 3",
                        postal_code="70100", city="Bari", province="BA")
    joined = member(customer)
    contribution(joined, "1000.000")
    plan()
    payment, warnings = _pay(advance(joined, "500.00"))
    draft = EInvoice.objects.get(pk=warnings[0]["einvoice_id"])
    issue.generate(draft.id, actor=admin())
    void = {"void_kind": "entry_error", "reason": "Errore"}
    refused = _refused(purchases.void_supplier_payment, payment.id, void, actor=admin())
    assert (refused.status, refused.code, refused.extra["einvoice_id"]) == (409, "payment_invoiced", draft.id)
    assert EInvoice.objects.get(pk=draft.id).status == EInvoice.STATUS_GENERATED
    # an e-invoice born after the void read the payment's: a 409 to retry
    other, warnings = _pay(advance(joined, "100.00"))
    monkeypatch.setattr(cooperative_settlement, "lock_payment_invoices", lambda payment_id: [])
    assert _refused(purchases.void_supplier_payment, other.id, void, actor=admin()).code == "payment_changed"
    assert EInvoice.objects.filter(pk=warnings[0]["einvoice_id"]).exists()


def test_m4_the_settled_value_of_a_contribution_is_the_settlements(client):
    policy(member_invoice_mode="member_issues")
    joined = member()
    contribution(joined, "1000.000")
    cooperative_settlement.approve_plan(plan().id, {}, actor=admin())
    _login(client, "office")
    row = client.get("/api/v1/cooperative/contributions/").json()["results"][0]
    assert "settled_value" not in row and row["member"]["number"] == joined.number
    _login(client, "admin")
    assert client.get("/api/v1/cooperative/contributions/").json()["results"][0]["settled_value"] == "1400.00"


def test_the_payment_invoice_action_is_the_settlements_and_audited(client):
    joined = member()
    contribution(joined, "1000.000")
    plan()
    payment, warnings = _pay(advance(joined, "500.00"), "500.00")
    assert "member_invoice_not_created" in _codes(warnings)
    url = f"/api/v1/cooperative/payments/{payment.id}/member-invoice/"
    _login(client, "office")
    assert _json(client, "post", url).status_code == 403
    _login(client, "admin")
    missing = _json(client, "post", url)
    assert missing.status_code == 409 and missing.json()["code"] == "compensation_rate_missing"
    assert _json(client, "post", url, {"member_vat_rate": "x"}).status_code == 400
    compensation(OLIVES_RATE, "6.40")
    created = _json(client, "post", url)
    assert created.status_code == 201, created.content
    assert (created.json()["total_amount"], created.json()["taxable_amount"]) == ("500.00", "469.92")
    assert _json(client, "post", url).json()["code"] == "already_invoiced"
    assert _json(client, "post", "/api/v1/cooperative/payments/999999/member-invoice/").status_code == 404


# --- A-1, M-1, M-3, M-6: the rate of the invoice on the member's behalf ---------------------------------------


def test_a1_the_compensation_rate_follows_the_cooperatives_vat_regime():
    compensation(OLIVES_RATE, "6.40")
    special = member(regime="agri_special")
    exempt = member(regime="agri_exempt")
    for row in (special, exempt):
        contribution(row, "1000.000")
    plan()
    # unknown (the default): the compensation rate, with the warning
    _payment, warnings = _pay(advance(special, "100.00"))
    assert "cooperative_vat_regime_unknown" in _codes(warnings)
    draft = EInvoice.objects.get(pk=next(w["einvoice_id"] for w in warnings if w["code"] == "member_invoice_draft"))
    line = draft.lines.get()
    # M-1: ALI-COMP on every line of a member in the special regime, whatever einvoice_ali_comp says
    assert AdminPolicy.get_current().einvoice_ali_comp == "off"
    assert (line.vat_rate, line.other_data) == (D("6.40"), [{"type": "ALI-COMP", "text": "Aliquota di compensazione",
                                                              "number": "6.40"}])
    assert "member_series_unverified" in _codes(warnings)
    # an ordinary cooperative: the product's rate entered for the member in the special regime
    policy(cooperative_vat_regime="ordinary")
    settlement = advance(special, "100.00")
    assert cooperative_settlement.member_payable(settlement)["vat_pending"] is True
    _payment, warnings = _pay(settlement, member_vat_rate="10.00")
    assert {"vat_rate_unverified", "member_invoice_draft"} <= set(_codes(warnings))
    assert "member_ordinary_effettuazione_unverified" not in _codes(warnings)
    draft = EInvoice.objects.get(pk=next(w["einvoice_id"] for w in warnings if w["code"] == "member_invoice_draft"))
    assert (draft.lines.get().vat_rate, draft.total_amount, draft.taxable_amount) == (D("10.00"), D("110.00"), D("100.00"))
    # the exempt member always at the compensation rate (cc. 1 and 6)
    _payment, warnings = _pay(advance(exempt, "100.00"))
    draft = EInvoice.objects.get(pk=next(w["einvoice_id"] for w in warnings if w["code"] == "member_invoice_draft"))
    assert draft.lines.get().vat_rate == D("6.40") and draft.lines.get().other_data == []


def test_b4_the_exempt_members_causale_cites_c6_too():
    compensation(OLIVES_RATE, "6.40")
    exempt = member(regime="agri_exempt")
    contribution(exempt, "1000.000")
    plan()
    _payment, warnings = _pay(advance(exempt, "100.00"))
    draft = EInvoice.objects.get(pk=warnings[0]["einvoice_id"])
    texts = " ".join(issue._causale(draft, date(2026, 12, 31)))
    assert "per conto del socio conferente (art. 34, c. 7, DPR 633/72)" in texts
    assert "Socio produttore agricolo esonerato (art. 34, c. 6, DPR 633/72)" in texts
    assert "art. 133, c. 5" in " ".join(issue._causale(draft, date(2027, 1, 2)))


# --- A-2, M-7: the ristorni ----------------------------------------------------------------------------------


def _services_ristorno(joined, total="50.00"):
    from oilmill.tests.einvoice_helpers import closed_partita

    closed_partita(joined.customer, nets=("1000.000",), price="0.2000")
    ristorno = cooperative_settlement.create_ristorno({"resolution_date": TODAY.isoformat(), "resolution_ref": "Assemblea",
                                                       "total_amount": total, "basis": "services"}, actor=admin())
    cooperative_settlement.allocate_ristorno(ristorno.id, {}, actor=admin())
    return ristorno


def test_a2_a_ristorno_of_the_services_never_makes_an_invoice_on_the_members_behalf():
    compensation(OLIVES_RATE, "6.40")
    joined = member()
    contribution(joined, "1000.000")
    ristorno = _services_ristorno(joined)
    allocation = ristorno.allocations.get()
    # B-5: the basis is the taxable of the services (200.00 at 4 % VAT included: 192.31)
    assert allocation.basis_amount == D("192.310")
    _r, warnings = cooperative_settlement.approve_ristorno(ristorno.id, {}, actor=admin())
    assert "ristorno_service_credit_note" in _codes(warnings) and "ristorno_capital_vat_unverified" not in _codes(warnings)
    cash = MemberSettlement.objects.get(kind="ristorno")
    assert cooperative_settlement.nature_of(cash) == "service"
    assert cooperative_settlement.member_payable(cash)["amount"] == "50.00"  # no VAT on the member's behalf
    _payment, warnings = _pay(cash)
    assert "ristorno_service_credit_note" in _codes(warnings) and not EInvoice.objects.exists()
    assert cooperative_settlement.invoices_missing(cash, AdminPolicy.get_current(), TODAY + timedelta(days=30)) == []


def test_a2_a_payment_of_the_goods_and_of_a_ristorno_of_the_services_is_split_by_nature(client):
    compensation(OLIVES_RATE, "6.40")
    joined = member()
    contribution(joined, "1000.000")
    plan()
    goods = advance(joined, "100.00")
    ristorno = _services_ristorno(joined, total="20.00")
    cooperative_settlement.approve_ristorno(ristorno.id, {}, actor=admin())
    services = MemberSettlement.objects.get(kind="ristorno")
    _login(client, "admin")
    response = _json(client, "post", "/api/v1/supplier-payments/", {
        "supplier_id": joined.customer_id, "amount": "126.40", "method": "bank_transfer",
        "allocations": [{"member_settlement_id": goods.id, "amount": "106.40"},
                        {"member_settlement_id": services.id, "amount": "20.00"}]})
    assert response.status_code == 201, response.content
    codes = _codes(response.json()["result_warnings"])
    assert "ristorno_service_credit_note" in codes and "member_invoice_draft" in codes
    draft = EInvoice.objects.get(source="member_settlement")
    assert [line.member_allocation.member_settlement_id for line in draft.lines.all()] == [goods.id]
    assert (draft.total_amount, draft.taxable_amount) == (D("106.40"), D("100.00"))


def test_m7_a_ristorno_to_capital_warns_of_its_vat():
    policy(member_invoice_mode="member_issues")
    joined = member()
    contribution(joined, "1000.000")
    ristorno = cooperative_settlement.create_ristorno({"resolution_date": TODAY.isoformat(), "resolution_ref": "Assemblea",
                                                       "total_amount": "100.00", "basis": "kg", "capital_percent": "40"},
                                                      actor=admin())
    cooperative_settlement.allocate_ristorno(ristorno.id, {}, actor=admin())
    _r, warnings = cooperative_settlement.approve_ristorno(ristorno.id, {}, actor=admin())
    capital = next(warning for warning in warnings if warning["code"] == "ristorno_capital_vat_unverified")
    assert capital["capital"] == "40.00"


def test_b1_the_deduction_note_follows_the_financial_year_not_the_resolution(client):
    """A ristorno of the campaign 2026/27 resolved in 2027 keeps art. 12 DPR 601/1973 (its financial year
    starts on 1/7/2026); a financial year from January moves it."""
    policy(member_invoice_mode="member_issues")
    joined = member()
    contribution(joined, "1000.000")
    ristorno = cooperative_settlement.create_ristorno({"resolution_date": TODAY.isoformat(), "resolution_ref": "Assemblea",
                                                       "total_amount": "10.00", "basis": "kg"}, actor=admin())
    Ristorno.objects.filter(pk=ristorno.pk).update(resolution_date=date(2027, 3, 10))  # resolved next year
    ristorno.refresh_from_db()
    assert cooperative_settlement.ristorno_legal_note(ristorno) == "art. 12 DPR 601/1973"
    assert cooperative_settlement.legal_note(ristorno.resolution_date) == "art. 266 D.Lgs. 117/2026"
    _login(client, "admin")
    assert client.get(f"/api/v1/cooperative/ristorni/{ristorno.id}/").json()["legal_note"] == "art. 12 DPR 601/1973"
    assert cooperative.social_year(date(2026, 11, 27)) == (date(2026, 7, 1), date(2027, 6, 30))
    policy(social_year_start_month=1)
    assert cooperative.social_year(date(2026, 11, 27)) == (date(2026, 1, 1), date(2026, 12, 31))


# --- M-5: an advance without a full estimate -------------------------------------------------------------------


def test_m5_an_advance_without_a_plan_asks_a_confirmation_one_on_part_of_the_contributions_is_estimated_on_it():
    policy(member_invoice_mode="member_issues")
    joined = member()
    contribution(joined, "1000.000")
    refused = _refused(advance, joined, "100.00")
    assert (refused.code, refused.extra["warnings"][0]["code"]) == ("confirmation_required", "advance_without_estimate")
    confirmed = advance(joined, "100.00", acknowledge=["advance_without_estimate"], reason=REASON)
    assert (confirmed.plan_id, confirmed.estimate_value, confirmed.acknowledged) == (None, None, ["advance_without_estimate"])
    # a plan that values one contribution of two (per yield: the second is not milled)
    from oilmill.tests.whp_helpers import mill, own_partita, tank

    milled = contribution(joined, "2000.000")
    mill(own_partita([milled.weighing]), tank(), oil_kg="350.00")
    plan([{"method": "per_yield", "unit_price": "8.0000"}])
    settlement, warnings = cooperative_settlement.create_advance({"member_id": joined.id, "basis": "flat", "amount": "500.00"},
                                                                 actor=admin())
    partial = next(warning for warning in warnings if warning["code"] == "estimate_partial")
    assert (partial["estimate"], partial["errors"], settlement.estimate_value) == ("2800.00", ["yield_missing"], D("2800.00"))
    # the second's kg count for an advance per kg
    per_kg, _w = cooperative_settlement.create_advance({"member_id": joined.id, "basis": "per_kg", "rate_per_kg": "0.1000"},
                                                       actor=admin())
    assert (per_kg.kg, per_kg.amount) == (D("3000.000"), D("300.00"))


# --- B-2: the member's invoice of every payment ----------------------------------------------------------------


def test_b2_member_invoice_missing_names_every_payment_without_its_invoice():
    policy(member_invoice_mode="member_issues")
    joined = member(regime="ordinary")
    contribution(joined, "1000.000")
    plan()
    settlement = advance(joined, "500.00")
    first, _w = _pay(settlement, "200.00", member_vat_rate="10.00")
    later = TODAY + timedelta(days=13)
    document, _w = purchases.record_purchase_document({"supplier_id": joined.customer_id, "number": "1/2026",
                                                       "issued_on": TODAY.isoformat(), "taxable_amount": "181.82",
                                                       "vat_amount": "18.18", "total_amount": "200.00"}, actor=admin())
    cooperative_settlement.link_member_invoice(settlement.id, {"document_id": document.id}, actor=admin())
    second, _w = _pay(settlement, "100.00")
    missing = [w for w in cooperative_settlement.member_payable(settlement, today=later)["warnings"]
               if w["code"] == "MEMBER_INVOICE_MISSING"]
    assert [w["supplier_payment_id"] for w in missing] == [second.id]
    another, _w = purchases.record_purchase_document({"supplier_id": joined.customer_id, "number": "2/2026",
                                                      "issued_on": TODAY.isoformat(), "taxable_amount": "90.91",
                                                      "vat_amount": "9.09", "total_amount": "100.00"}, actor=admin())
    cooperative_settlement.link_member_invoice(settlement.id, {"document_id": another.id, "supplier_payment_id": second.id},
                                               actor=admin())
    assert "MEMBER_INVOICE_MISSING" not in _codes(cooperative_settlement.member_payable(settlement, today=later)["warnings"])
    assert _refused(cooperative_settlement.link_member_invoice, settlement.id,
                    {"document_id": another.id, "supplier_payment_id": 999999}, actor=admin()).code == "invalid_payment"
    statement = cooperative_settlement.statement(joined, settlement.campaign)
    assert {row["supplier_payment_id"]: row["member_document_id"] for row in statement["payments"]} == {
        first.id: document.id, second.id: another.id}


# --- B-6, the UI's condition: the delivery a member's weighing will get ---------------------------------------


def test_b6_an_investor_contributing_warns():
    investor = member()
    cooperative.update_member(investor.id, {"category": "investor"}, actor=admin())
    intake = contribution(investor, "500.000")
    assert "investor_contribution" in _codes(intake.warnings)


def test_the_checks_say_what_the_validation_will_make_of_a_members_weighing(client):
    joined = member()
    weighing = third_party_weighing(joined.customer)
    _login(client, "office")
    url = f"/api/v1/purchases/weighings/{weighing.id}/checks/"
    assert client.get(url).json()["member_delivery"] == {"member_number": joined.number, "member_active": True,
                                                         "mode": "contribution", "source": "policy", "sian": "A1"}
    cooperative.save_commitment({"member_id": joined.id, "delivery_mode": "service"}, actor=admin())
    assert client.get(url).json()["member_delivery"]["mode"] == "service"
    assert client.get(url).json()["member_delivery"]["source"] == "commitment"
    cooperative.set_weighing_delivery(weighing.id, {"mode": "contribution"}, actor=office())
    assert (client.get(url).json()["member_delivery"]["mode"], client.get(url).json()["member_delivery"]["source"]) == (
        "contribution", "chosen")
    stranger = third_party_weighing(supplier())
    assert client.get(f"/api/v1/purchases/weighings/{stranger.id}/checks/").json()["member_delivery"] is None
    policy(cooperative_mode="off")
    assert client.get(url).json()["member_delivery"] is None
    _login(client, "tablet")
    assert client.get(url).status_code == 403
    assert Weighing.objects.get(pk=weighing.id).is_validated is False


# --- M-4: the prevalence ---------------------------------------------------------------------------------------


def test_m4_the_prevalence_counts_the_own_production_and_warns_only_with_kg_and_value_below():
    joined = member()
    member_intake = OliveIntakeFactory(weighing__customer=joined.customer, weighing__net_kg=D("400"), kind="contribution")
    campaign = member_intake.campaign
    OliveIntakeFactory(weighing__customer=supplier(), weighing__net_kg=D("300"), kind="purchase",
                       amount=D("100.00"))
    OliveIntakeFactory(weighing__customer=None, weighing__net_kg=D("300"), kind="own_harvest", supplier=None)
    result = cooperative.prevalence(campaign)
    # 400 over 400 + 300 + 300: the own harvest in the total
    assert (result["own_kg"], result["kg_ratio_percent"]) == ("300.000", "40.0")
    assert [warning["basis"] for warning in result["warnings"]] == ["goods"]
    # the members' value above the threshold: no warning, though the kg are below it
    pool = cooperative_settlement.create_plan({"campaign_id": campaign.id, "pools": [
        {"method": "per_kg_olives", "unit_price": "1.0000"}]}, actor=admin())
    SettlementLine.objects.create(plan=pool, pool=pool.pools.get(), member=joined, intake=member_intake, kg=D("400"),
                                  unit_price=D("1.0000"), gross_value=D("400.00"), value=D("400.00"))
    pool.__class__.objects.filter(pk=pool.pk).update(status="approved", approved_at=NOW)
    result = cooperative.prevalence(campaign)
    assert (result["value_ratio_percent"], result["warnings"]) == ("80.0", [])
    assert (result["period_start"], result["period_end"]) == (campaign.start_date.isoformat(), campaign.end_date.isoformat())


def test_m4_the_services_exchange_and_the_weighted_mean():
    from oilmill.tests.einvoice_helpers import closed_partita

    policy(member_invoice_mode="member_issues")
    joined = member()
    closed_partita(joined.customer, nets=("1000.000",), price="0.2000")  # 192.31 taxable
    closed_partita(supplier(), nets=("1000.000",), price="0.2000")
    result = cooperative.prevalence()
    assert (result["services_members"], result["services_total"], result["services_ratio_percent"]) == (
        "192.31", "384.62", "50.0")
    assert result["weighted_ratio_percent"] is None and result["warnings"] == []
    # with a goods exchange too: the weighted mean on the values (400 + 192.31) / (500 + 384.62) = 67.0 %
    intake = contribution(joined, "400.000")
    OliveIntakeFactory(weighing__customer=supplier(), weighing__net_kg=D("100"), kind="purchase", amount=D("100.00"))
    cooperative_settlement.approve_plan(plan([{"method": "per_kg_olives", "unit_price": "1.0000"}]).id, {}, actor=admin())
    result = cooperative.prevalence(intake.campaign)
    assert result["weighted_ratio_percent"] == "67.0" and result["warnings"] == []


def test_the_prevalence_api_takes_the_year():
    admin_user = UserFactory(role="admin")
    from django.test import Client

    client = Client()
    client.force_login(admin_user)
    assert client.get("/api/v1/cooperative/prevalence/?year=2026").json()["period_start"] == "2026-07-01"
    assert client.get("/api/v1/cooperative/prevalence/?year=1900").status_code == 400


# --- the policy and the privacy ---------------------------------------------------------------------------------


def test_the_policy_section_takes_the_vat_mode_the_cooperatives_regime_and_the_financial_year(client):
    _login(client, "admin")
    data = client.get("/api/v1/admin-policy/cooperative/").json()
    assert (data["member_price_vat_mode"], data["cooperative_vat_regime"], data["social_year_start_month"]) == (
        "net", "unknown", 7)
    saved = _json(client, "patch", "/api/v1/admin-policy/cooperative/", {"member_price_vat_mode": "gross",
                                                                        "cooperative_vat_regime": "special",
                                                                        "social_year_start_month": 1})
    assert saved.status_code == 200, saved.content
    current = AdminPolicy.get_current()
    assert (current.member_price_vat_mode, current.cooperative_vat_regime, current.social_year_start_month) == (
        "gross", "special", 1)
    wrong = _json(client, "patch", "/api/v1/admin-policy/cooperative/", {"social_year_start_month": 13,
                                                                        "member_price_vat_mode": "half"})
    assert wrong.status_code == 400 and {"social_year_start_month", "member_price_vat_mode"} <= set(wrong.json()["errors"])
    overview = client.get("/api/v1/cooperative/overview/").json()
    assert overview["member_price_vat_mode"] == "gross"


def test_the_audit_of_the_round_never_names_the_member():
    compensation(OLIVES_RATE, "6.40")
    joined = member(full_name="Lucia Verdi Privata", tax_code="VRDLCU70A41A662Y")
    cooperative.update_member(joined.id, {"withholding_eligible": True}, actor=admin())
    contribution(joined, "1000.000")
    plan()
    _pay(advance(joined, "100.00"), "100.00")
    text = json.dumps([[event.payload, event.before, event.after] for event in AuditEvent.objects.all()])
    assert "Lucia" not in text and "VRDLCU70A41A662Y" not in text
