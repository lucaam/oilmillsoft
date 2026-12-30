"""The cooperative (docs/specs/parere-ondata-h.md §2, docs/specs/revisione-dominio-ondata-h.md): the members'
book and the shares, the commitments, the members' deliveries (contribution or service), the settlement plans,
the advances and balances, the payments with the invoice on the member's behalf, the ristorni, the prevalence,
the permissions by role and the privacy. Acceptance criteria C-01...C-10."""

import importlib
import json
from datetime import date, datetime, time, timedelta
from decimal import Decimal

import pytest
from django.apps import apps as django_apps
from django.core.files.uploadedfile import SimpleUploadedFile
from django.db import connection
from django.db.models import Q
from django.test.utils import CaptureQueriesContext
from django.utils import timezone

from oilmill.models import (
    AdminPolicy,
    AuditEvent,
    Customer,
    EInvoice,
    EInvoiceSeries,
    Member,
    MemberSettlement,
    MemberShareMovement,
    OliveIntake,
    RegulatoryThreshold,
    Ristorno,
    RistornoAllocation,
    SettlementLine,
    SettlementPlan,
    SupplierPayment,
    SupplierPaymentAllocation,
    Weighing,
)
from oilmill.services import cooperative, cooperative_settlement, purchases, weighings
from oilmill.services.cooperative import CooperativeError
from oilmill.services.einvoicing import issue, tables
from oilmill.services.purchases import PurchaseError
from oilmill.services.weighings import LifecycleError
from oilmill.tests import sian_helpers
from oilmill.tests.cooperative_helpers import (
    FIX_SEED,
    NOW,
    REASON,
    RESOLUTION,
    TODAY,
    admin,
    advance,
    contribution,
    member,
    office,
    plan,
    setup,
    third_party_weighing,
    validate,
)
from oilmill.tests.factories import OilAnalysisFactory, OilSampleFactory, OliveIntakeFactory, UserFactory
from oilmill.tests.own_account_helpers import compensation, mill, own_partita, own_weighing, policy, supplier, tank

D = Decimal
pytestmark = pytest.mark.django_db
OLIVES_RATE = "AGRI_COMPENSATION_OLIVES"
QUALIFIED_CONFIRMED = {"acknowledge": ["withholding_qualified_participation"], "reason": "Ritenuta confermata dal commercialista"}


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


# --- the mode -------------------------------------------------------------------------------------------


def test_with_the_mode_off_every_write_is_refused_and_a_members_delivery_stays_a_service():
    seller = supplier()
    joined = member(seller)
    policy(cooperative_mode="off")
    assert _refused(cooperative.admit_member, {"customer_id": supplier().id, "admission_resolution": RESOLUTION},
                    actor=admin()).code == "cooperative_mode_off"
    assert _refused(plan).code == "cooperative_mode_off"
    weighing = third_party_weighing(seller)
    validate(weighing)
    weighing.refresh_from_db()
    assert weighing.account == Weighing.ACCOUNT_THIRD_PARTY and not OliveIntake.objects.filter(weighing=weighing).exists()
    assert joined.customer.is_member


def test_the_overview_says_the_mode_to_the_staff_and_is_denied_to_the_others(client):
    _login(client, "office")
    data = client.get("/api/v1/cooperative/overview/").json()
    assert (data["cooperative_mode"], data["enabled"], data["member_delivery_default"]) == ("on", True, "contribution")
    assert data["campaign"]["label"] == "2026/27"
    for role in ("tablet", "forklift", "viewer"):
        _login(client, role)
        assert client.get("/api/v1/cooperative/overview/").status_code == 403
    client.logout()
    assert client.get("/api/v1/cooperative/overview/").status_code in (401, 403)


# --- the members' book ---------------------------------------------------------------------------------------


def test_the_admission_numbers_the_member_marks_the_customer_and_never_reuses_a_number():
    first = member()
    second = member()
    assert (first.number, second.number) == (1, 2) and first.customer.is_member and second.status == "active"
    customer = Customer.objects.get(pk=first.customer_id)
    assert customer.is_member is True
    given = member(number=10)
    assert given.number == 10 and member().number == 11
    refused = _refused(member, number=10)
    assert (refused.code, refused.extra["number"]) == ("member_number_taken", 10)
    again = _refused(cooperative.admit_member, {"customer_id": first.customer_id, "admission_resolution": RESOLUTION},
                     actor=admin())
    assert (again.code, again.extra["member_number"]) == ("member_exists", 1)
    # an exited member's number is never given again
    cooperative.exit_member(second.id, {"status": "withdrawn", "exit_cause": "Recesso volontario",
                                        "exit_resolution": "Delibera n. 9"}, actor=admin())
    assert _refused(member, number=2).code == "member_number_taken"


def test_the_admission_validates_its_dates_and_resolution():
    seller = supplier()
    base = {"customer_id": seller.id, "admission_resolution": RESOLUTION}
    assert _refused(cooperative.admit_member, {**base, "admission_date": "2099-01-01"}, actor=admin()).code == "date_in_future"
    assert _refused(cooperative.admit_member, {**base, "admission_date": "2026-10-01", "application_date": "2026-10-05"},
                    actor=admin()).code == "invalid_date"
    assert _refused(cooperative.admit_member, {"customer_id": seller.id}, actor=admin()).code == "invalid_value"
    assert _refused(cooperative.admit_member, {**base, "customer_id": 999999}, actor=admin()).code == "invalid_customer"


def test_the_exit_turns_is_member_off_and_refuses_with_later_contributions():
    joined = member()
    contribution(joined, "500.000", when=NOW - timedelta(days=3))
    refused = _refused(cooperative.exit_member, joined.id, {"status": "withdrawn", "exit_date": (TODAY - timedelta(days=5))
                       .isoformat(), "exit_cause": "Recesso", "exit_resolution": "Delibera n. 3"}, actor=admin())
    assert refused.code == "member_has_later_contributions"
    future = _refused(cooperative.exit_member, joined.id, {"status": "withdrawn", "exit_cause": "Recesso", "exit_resolution": "Delibera n. 3",
                                                           "exit_resolution_date": (TODAY + timedelta(days=1)).isoformat()}, actor=admin())
    assert (future.status, future.code, future.extra["field"]) == (400, "date_in_future", "exit_resolution_date")
    assert _refused(cooperative.exit_member, joined.id, {"status": "excluded", "exit_cause": "Inadempienza"},
                    actor=admin()).code == "invalid_value"  # the resolution is required, but for a death
    left = cooperative.exit_member(joined.id, {"status": "deceased", "exit_cause": "Decesso"}, actor=admin())
    assert (left.status, left.exit_date) == ("deceased", TODAY)
    assert Customer.objects.get(pk=joined.customer_id).is_member is False
    assert _refused(cooperative.exit_member, joined.id, {"status": "withdrawn", "exit_cause": "Recesso",
                                                         "exit_resolution": "x"}, actor=admin()).code == "member_not_active"


def test_the_members_documents_go_to_the_protected_archive_and_are_served_no_store(client):
    joined = member()
    _login(client, "admin")
    upload = SimpleUploadedFile("domanda.pdf", b"%PDF-1.4 domanda", content_type="application/pdf")
    response = client.post(f"/api/v1/cooperative/members/{joined.id}/documents/application/", {"file": upload})
    assert response.status_code == 201, response.content
    stored = response.json()["files"]["application"]
    assert stored["filename"] == "domanda.pdf"
    joined.refresh_from_db()
    assert joined.application_file.kind == "member_document"
    download = client.get(f"/api/v1/cooperative/members/{joined.id}/documents/application/")
    assert download.status_code == 200 and download["Cache-Control"] == "no-store"
    assert client.post(f"/api/v1/cooperative/members/{joined.id}/documents/exit/",
                       {"file": SimpleUploadedFile("x.pdf", b"%PDF-1.4 x")}).json()["code"] == "member_not_exited"
    _login(client, "office")
    assert client.get(f"/api/v1/cooperative/members/{joined.id}/documents/application/").status_code == 403


# --- the shares ---------------------------------------------------------------------------------------------


def test_the_shares_follow_the_nominal_value_and_the_statute_asks_a_confirmation():
    policy(share_nominal_value=D("25.00"), share_value_min=D("50.00"), share_value_max=D("500.00"))
    joined = member()
    movement, warnings = cooperative.record_share_movement(joined.id, {"kind": "subscription", "shares": 4}, actor=admin())
    assert (movement.amount, movement.shares, warnings) == (D("100.00"), 4, [])
    assert _refused(cooperative.record_share_movement, joined.id, {"kind": "subscription", "amount": "30.00"},
                    actor=admin()).code == "share_amount_mismatch"
    assert _refused(cooperative.record_share_movement, joined.id, {"kind": "subscription", "shares": 2, "amount": "60.00"},
                    actor=admin()).code == "share_amount_mismatch"
    # 100 + 500 = 600 above the statute's 500: a confirmation with a reason
    refused = _refused(cooperative.record_share_movement, joined.id, {"kind": "subscription", "shares": 20}, actor=admin())
    assert refused.code == "confirmation_required" and refused.extra["warnings"][0]["code"] == "share_value_out_of_statute"
    movement, warnings = cooperative.record_share_movement(joined.id, {"kind": "subscription", "shares": 20,
                                                                       "acknowledge": ["share_value_out_of_statute"],
                                                                       "reason": REASON}, actor=admin())
    assert movement.acknowledged == ["share_value_out_of_statute"] and movement.confirmation_reason == REASON
    # payments within what is subscribed and unpaid
    cooperative.record_share_movement(joined.id, {"kind": "payment", "amount": "100.00"}, actor=admin())
    assert _refused(cooperative.record_share_movement, joined.id, {"kind": "payment", "amount": "500.01"},
                    actor=admin()).code == "share_payment_exceeds_subscribed"
    assert _refused(cooperative.record_share_movement, joined.id, {"kind": "refund", "amount": "100.01"},
                    actor=admin()).code == "share_refund_exceeds_paid"
    assert _refused(cooperative.record_share_movement, joined.id, {"kind": "ristorno_capital", "amount": "1.00"},
                    actor=admin()).code == "invalid_value"
    totals = cooperative.share_totals(joined.share_movements.all())
    assert totals == {"shares": 24, "subscribed": D("600.00"), "paid": D("100.00"), "outstanding": D("500.00")}


def test_a_share_movement_is_voided_with_a_reason_never_below_the_payments():
    joined = member()
    subscription, _w = cooperative.record_share_movement(joined.id, {"kind": "subscription", "amount": "100.00"}, actor=admin())
    payment, _w = cooperative.record_share_movement(joined.id, {"kind": "payment", "amount": "100.00"}, actor=admin())
    assert _refused(cooperative.void_share_movement, subscription.id, {"reason": "Errore"},
                    actor=admin()).code == "share_payment_exceeds_subscribed"
    voided = cooperative.void_share_movement(payment.id, {"reason": "Errore di battitura"}, actor=admin())
    assert voided.voided_at is not None
    assert _refused(cooperative.void_share_movement, payment.id, {"reason": "Ancora"}, actor=admin()).code == "movement_voided"


# --- C-01, C-09: the deliveries ----------------------------------------------------------------------------


def test_c01_a_members_weighing_is_a_contribution_by_default_with_its_a1_and_the_members_cuaa():
    joined = member(tax_code="VRDLGU70A01A662X")
    weighing = third_party_weighing(joined.customer, "2000.000")
    validate(weighing)
    weighing.refresh_from_db()
    intake = OliveIntake.objects.get(weighing=weighing)
    assert weighing.account == "own" and (intake.kind, intake.supplier_id, intake.kg) == ("contribution", joined.customer_id,
                                                                                            D("2000.000"))
    line = sian_helpers.line(intake.sian_key)
    assert (line.code.code, str(line.olives_kg), line.customer_id, line.is_third_party) == ("A1", "2000.00",
                                                                                           joined.customer_id, False)
    assert Customer.objects.get(pk=line.customer_id).tax_code == "VRDLGU70A01A662X"
    assert AuditEvent.objects.filter(event_type="cooperative.delivery_defaulted", target_id=str(weighing.id)).exists()


def test_c01_an_exited_member_and_a_non_member_cannot_contribute():
    joined = member()
    cooperative.exit_member(joined.id, {"status": "withdrawn", "exit_date": (TODAY - timedelta(days=3)).isoformat(),
                                        "exit_cause": "Recesso", "exit_resolution": "Delibera n. 4"}, actor=admin())
    later = third_party_weighing(joined.customer)
    refused = _refused(cooperative.set_weighing_delivery, later.id, {"mode": "contribution"}, actor=office())
    assert (refused.code, refused.extra["member_number"]) == ("member_not_active", joined.number)
    # without a choice an exited member's delivery stays a service
    validate(later)
    later.refresh_from_db()
    assert later.account == "third_party" and not OliveIntake.objects.filter(weighing=later).exists()
    stranger = third_party_weighing(supplier())
    assert _refused(cooperative.set_weighing_delivery, stranger.id, {"mode": "contribution"},
                    actor=office()).code == "not_a_member"
    # an own purchase of a non-member cannot be made a contribution
    bought = own_weighing(supplier(), "300.000")
    assert _refused(cooperative.record_contribution, {"weighing_id": bought.id}, actor=office()).code == "not_a_member"
    assert OliveIntake.objects.get(weighing=bought).kind == "purchase"


def test_a_contribution_chosen_is_checked_again_at_the_validation():
    joined = member()
    weighing = third_party_weighing(joined.customer)
    cooperative.set_weighing_delivery(weighing.id, {"mode": "contribution"}, actor=office())
    weighing.refresh_from_db()
    assert (weighing.account, weighing.member_delivery) == ("own", "contribution")
    Member.objects.filter(pk=joined.id).update(status="withdrawn", exit_date=TODAY - timedelta(days=1))
    with pytest.raises(LifecycleError) as refused:
        validate(weighing)
    assert refused.value.code == "member_not_active"
    policy(cooperative_mode="off")
    with pytest.raises(LifecycleError) as refused:
        validate(weighing)
    assert refused.value.code == "cooperative_mode_off"


def test_c09_a_service_stays_conto_terzi_with_the_member_price_and_no_intake():
    joined = member()
    weighing = third_party_weighing(joined.customer)
    cooperative.set_weighing_delivery(weighing.id, {"mode": "service"}, actor=office())
    validate(weighing)
    weighing.refresh_from_db()
    assert (weighing.account, weighing.member_delivery) == ("third_party", "service")
    assert not OliveIntake.objects.filter(weighing=weighing).exists()
    # the commitment of the campaign may make service the member's default
    other = member()
    cooperative.save_commitment({"member_id": other.id, "delivery_mode": "service", "expected_kg": "1000"}, actor=admin())
    service = third_party_weighing(other.customer)
    validate(service)
    service.refresh_from_db()
    assert service.account == "third_party"


def test_an_open_purchase_of_a_member_becomes_a_contribution_once_and_never_once_priced():
    joined = member()
    policy(member_delivery_default="service")
    weighing = own_weighing(joined.customer, "400.000")
    intake = OliveIntake.objects.get(weighing=weighing)
    assert intake.kind == "purchase"
    converted = cooperative.record_contribution({"weighing_id": weighing.id}, actor=office())
    assert converted.id == intake.id and converted.kind == "contribution" and converted.contract_id is None
    assert cooperative.record_contribution({"weighing_id": weighing.id}, actor=office()).id == intake.id
    priced = OliveIntake.objects.get(weighing=own_weighing(joined.customer, "300.000"))
    purchases.confirm_intake(priced.id, {"acknowledge": ["contract_missing"], "reason": REASON}, actor=office())
    purchases.price_intake(priced.id, {"unit_price": "0.8000"}, actor=office())
    assert _refused(cooperative.record_contribution, {"weighing_id": priced.weighing_id},
                    actor=office()).code == "intake_not_convertible"


def _customer_audit(event_type, weighing):
    event = AuditEvent.objects.filter(event_type=event_type, target_id=str(weighing.id)).latest("id")
    return ({key: event.before[key] for key in ("account", "member_delivery")},
            {key: event.after[key] for key in ("account", "member_delivery")})


def test_a_contribution_chosen_for_a_member_is_cleared_when_the_customer_becomes_a_non_member():
    weighing = third_party_weighing(member().customer)
    cooperative.set_weighing_delivery(weighing.id, {"mode": "contribution"}, actor=office())
    weighings.assign_customer(weighing.id, supplier(), actor=office())
    weighing.refresh_from_db()
    assert (weighing.account, weighing.member_delivery) == ("third_party", "")
    assert _customer_audit("weighing.customer_assigned", weighing) == (
        {"account": "own", "member_delivery": "contribution"}, {"account": "third_party", "member_delivery": ""})
    validate(weighing)  # the non-member's delivery is a service, not a refused contribution
    assert not OliveIntake.objects.filter(weighing=weighing).exists()


def test_a_contribution_chosen_for_a_member_gives_way_to_the_default_of_the_next_member():
    weighing = third_party_weighing(member().customer)
    cooperative.set_weighing_delivery(weighing.id, {"mode": "contribution"}, actor=office())
    other = member()
    cooperative.save_commitment({"member_id": other.id, "delivery_mode": "service", "expected_kg": "1000"}, actor=admin())
    weighings.assign_customer(weighing.id, other.customer, actor=office())
    weighing.refresh_from_db()
    assert (weighing.account, weighing.member_delivery) == ("third_party", "")
    validate(weighing)
    weighing.refresh_from_db()
    assert weighing.account == "third_party" and not OliveIntake.objects.filter(weighing=weighing).exists()


def test_the_edit_of_the_customer_clears_the_delivery_chosen_for_the_previous_one():
    weighing = third_party_weighing(member().customer)
    cooperative.set_weighing_delivery(weighing.id, {"mode": "contribution"}, actor=office())
    weighings.edit(weighing.id, {"customer": supplier()}, actor=office())
    weighing.refresh_from_db()
    assert (weighing.account, weighing.member_delivery) == ("third_party", "")
    assert _customer_audit("weighing.edited", weighing) == (
        {"account": "own", "member_delivery": "contribution"}, {"account": "third_party", "member_delivery": ""})
    validate(weighing)
    assert not OliveIntake.objects.filter(weighing=weighing).exists()


def test_a_delivery_is_chosen_only_before_the_validation_and_out_of_a_partita():
    joined = member()
    weighing = own_weighing(joined.customer, "100.000")
    assert _refused(cooperative.set_weighing_delivery, weighing.id, {"mode": "service"}, actor=office()).code == "weighing_validated"
    assert _refused(cooperative.set_weighing_delivery, weighing.id, {"mode": "elsewhere"}, actor=office()).code == "invalid_value"


def test_the_third_party_account_chosen_for_a_members_weighing_is_its_service(client):
    joined = member()
    weighing = own_weighing(joined.customer, "800.000", validate=False)
    _login(client, "office")
    url = f"/api/v1/purchases/weighings/{weighing.id}/account/"
    assert _json(client, "post", url, {"account": "third_party"}).status_code == 200
    weighing.refresh_from_db()
    assert (weighing.account, weighing.member_delivery) == ("third_party", "service")
    chosen = AuditEvent.objects.get(event_type="cooperative.weighing_delivery_set", target_id=str(weighing.id))
    assert (chosen.payload["mode"], chosen.payload["source"]) == ("service", "account")
    validate(weighing)
    weighing.refresh_from_db()
    assert weighing.account == "third_party" and not OliveIntake.objects.filter(weighing=weighing).exists()
    # back to own before the validation: the member's default decides again (a contribution)
    other = third_party_weighing(joined.customer)
    assert _json(client, "post", f"/api/v1/purchases/weighings/{other.id}/account/", {"account": "third_party"}).status_code == 200
    assert _json(client, "post", f"/api/v1/purchases/weighings/{other.id}/account/", {"account": "own"}).status_code == 200
    other.refresh_from_db()
    assert (other.account, other.member_delivery) == ("own", "")
    validate(other)
    assert OliveIntake.objects.get(weighing=other).kind == "contribution"


# --- commitments ----------------------------------------------------------------------------------------------


def test_a_commitment_per_campaign_and_its_shortfall():
    joined = member()
    commitment = cooperative.save_commitment({"member_id": joined.id, "hectares": "3.50", "expected_kg": "5000"}, actor=admin())
    assert _refused(cooperative.save_commitment, {"member_id": joined.id}, actor=admin()).code == "commitment_exists"
    contribution(joined, "2000.000")
    status = cooperative.commitment_status(commitment, cooperative.contributed(campaign=commitment.campaign)[joined.customer_id])
    assert status["delivered_kg"] == "2000.000" and status["shortfall_kg"] == "3000.000"
    assert status["warnings"][0]["code"] == "commitment_shortfall" and status["warnings"][0]["final"] is False
    assert cooperative.commitment_status(commitment, D("2000"), today=date(2027, 7, 1))["warnings"][0]["final"] is True
    updated = cooperative.save_commitment({"expected_kg": "1500"}, actor=admin(), commitment_id=commitment.id)
    assert cooperative.commitment_status(updated, D("2000"))["warnings"] == []


# --- C-02: the plan's methods ----------------------------------------------------------------------------------


def _milled(joined, *, kg="2000.000", oil="350.00", acidity=None, storage=None):
    """A contribution of ``joined`` milled alone (its own partita), with an analysis when asked."""
    intake = contribution(joined, kg)
    ticket = own_partita([intake.weighing])
    mill(ticket, storage or tank(), oil_kg=oil)
    if acidity is not None:
        sample = OilSampleFactory(ticket=ticket, tank=None, owner=None)
        OilAnalysisFactory(sample=sample, free_acidity=D(acidity), proposed_category="evo")
    return intake


GRID = [{"acidity_max": "0.50", "coefficient": "1.00"}, {"acidity_max": "0.80", "coefficient": "0.95"}]


@pytest.mark.parametrize(("acidity", "value", "coefficient"), [("0.30", "2800.00", "1.0000"), ("0.60", "2660.00", "0.9500")])
def test_c02_per_quality_the_members_yield_times_the_price_times_the_grids_coefficient(acidity, value, coefficient):
    joined = member()
    _milled(joined, acidity=acidity)
    created = plan([{"category": "evo", "method": "per_quality", "unit_price": "8.0000", "quality_grid": GRID}])
    computed, warnings, errors = cooperative_settlement.compute_plan(created.id, actor=admin())
    assert (warnings, errors) == ([], [])
    line = computed.lines.get()
    assert (line.kg, line.yield_percent, line.oil_kg, line.category) == (D("2000.000"), D("17.50"), D("350.00"), "evo")
    assert (str(line.coefficient), line.value) == (coefficient, D(value))


def test_the_plans_refusals_yield_missing_quality_out_of_grid_and_a_pooled_partita():
    joined = member()
    contribution(joined, "1000.000")  # not milled
    created = plan([{"method": "per_yield", "unit_price": "8.0000"}])
    _plan, _warnings, errors = cooperative_settlement.compute_plan(created.id, actor=admin())
    assert [error["code"] for error in errors] == ["yield_missing"]
    refused = _refused(cooperative_settlement.approve_plan, created.id, {}, actor=admin())
    assert refused.code == "yield_missing" and refused.extra["errors"][0]["member_number"] == joined.number
    # two members milled together: the yield of one does not exist
    SettlementPlan.objects.all().delete()
    policy(own_milling_pooling="pooled")
    OliveIntake.objects.update(voided_at=NOW, void_reason="Prova")
    first, second = contribution(joined, "800.000"), contribution(member(), "1200.000")
    ticket = own_partita([first.weighing, second.weighing])
    mill(ticket, tank(), oil_kg="300.00")
    pooled = plan([{"method": "per_yield", "unit_price": "8.0000"}])
    assert _refused(cooperative_settlement.approve_plan, pooled.id, {}, actor=admin()).code == "yield_not_individual"
    # per kg of olives needs no yield
    cooperative_settlement.update_plan(pooled.id, {"pools": [{"method": "per_kg_olives", "unit_price": "1.0000"}]}, actor=admin())
    approved, _warnings = cooperative_settlement.approve_plan(pooled.id, {}, actor=admin())
    assert approved.status == "approved" and approved.lines.count() == 2


def test_a_contribution_valued_as_a_purchase_is_never_settled_by_a_plan_too():
    joined = member()
    intake = contribution(joined, "1000.000")
    # valued and approved from the intakes as a purchase: a payable of the supplier already
    OliveIntake.objects.filter(pk=intake.pk).update(price_status="approved", unit_price=D("0.9000"), amount=D("900.00"),
                                                    priced_at=NOW, approved_at=NOW)
    created = plan()
    _plan, _warnings, errors = cooperative_settlement.compute_plan(created.id, actor=admin())
    assert [(error["code"], error["intake_id"], error["price_status"]) for error in errors] == [
        ("contribution_priced_as_purchase", intake.id, "approved")]
    refused = _refused(cooperative_settlement.approve_plan, created.id, {}, actor=admin())
    assert (refused.status, refused.code) == (409, "contribution_priced_as_purchase")
    assert not MemberSettlement.objects.filter(member=joined).exists()
    assert SettlementPlan.objects.get(pk=created.id).status == "draft"


def test_quality_out_of_grid_and_analysis_missing():
    joined = member()
    _milled(joined, acidity="1.20")
    created = plan([{"method": "per_quality", "unit_price": "8.0000", "quality_grid": GRID}])
    assert _refused(cooperative_settlement.approve_plan, created.id, {}, actor=admin()).code == "quality_out_of_grid"
    bare = member()
    _milled(bare)
    _plan, _w, errors = cooperative_settlement.compute_plan(created.id, actor=admin())
    assert {error["code"] for error in errors} == {"quality_out_of_grid", "analysis_missing_for_price"}


def test_pools_an_organic_contribution_in_a_conventional_pool_asks_a_confirmation_a_classified_one_is_refused():
    joined = member()
    contribution(joined, "1000.000", is_organic=True)
    created = plan([{"method": "per_kg_olives", "unit_price": "1.0000"}])
    refused = _refused(cooperative_settlement.approve_plan, created.id, {}, actor=admin())
    assert refused.code == "confirmation_required" and refused.extra["warnings"][0]["code"] == "pool_mismatch"
    approved, warnings = cooperative_settlement.approve_plan(created.id, {"acknowledge": ["pool_mismatch"], "reason": REASON},
                                                            actor=admin())
    assert approved.acknowledged == ["pool_mismatch"] and approved.lines.get().value == D("1000.00")
    # an EVO pool with a contribution classified lampante: refused, no confirmation
    other = member()
    intake = _milled(other, acidity="0.30")
    ticket = Weighing.objects.get(pk=intake.weighing_id).queue_ticket
    OilAnalysisFactory(sample=OilSampleFactory(ticket=ticket, tank=None, owner=None),
                       free_acidity=D("3.00"), proposed_category="lampante", report_date=TODAY + timedelta(days=1))
    adjustment = cooperative_settlement.create_adjustment(approved.id, {"pools": [
        {"category": "evo", "method": "per_kg_olives", "unit_price": "1.0000"},
        {"category": "evo", "is_organic": True, "method": "per_kg_olives", "unit_price": "1.0000"}]}, actor=admin())
    _plan, _w, errors = cooperative_settlement.compute_plan(adjustment.id, actor=admin())
    assert "pool_category_mismatch" in {error["code"] for error in errors}


def test_the_pools_are_validated():
    assert _refused(cooperative_settlement.create_plan, {"pools": []}, actor=admin()).code == "pools_required"
    assert _refused(plan, [{"method": "per_quality", "unit_price": "8.0000"}]).code == "grid_required"
    assert _refused(plan, [{"method": "per_kg_olives", "unit_price": "0"}]).code == "invalid_value"
    assert _refused(plan, [{"method": "per_kg_olives", "unit_price": "1.0000"},
                           {"method": "per_kg_olives", "unit_price": "2.0000"}]).code == "duplicate_pool"
    assert _refused(plan, [{"category": "unknown", "method": "per_kg_olives", "unit_price": "1"}]).code == "invalid_value"
    plan()
    assert _refused(plan).code == "plan_exists"


# --- C-03, C-07, advances, balance, payments --------------------------------------------------------------------


def _pay(settlement, amount=None, **body):
    data = {"method": "bank_transfer", **body}
    if amount is not None:
        data["amount"] = amount
    return cooperative_settlement.pay_settlement(settlement.id, data, actor=admin())


def test_c03_each_payment_gets_a_draft_td01_cc_on_the_members_behalf_at_the_compensation_rate():
    """Domain review B-1 (net, the default): the deliberated value is the taxable, the member is owed it with the
    VAT; each payment's invoice totals the payment, the taxables the settled value."""
    compensation(OLIVES_RATE, "6.40")
    joined = member()
    contribution(joined, "2000.000")
    created = plan()  # 1.4000 €/kg: 2,800.00
    first = advance(joined, "1500.00")
    second = advance(joined, "500.00")
    assert cooperative_settlement.member_payable(first)["amount"] == "1596.00"
    payment, warnings = _pay(first)  # the residual, the VAT included
    codes = [warning["code"] for warning in warnings]
    assert codes[0] == "member_invoice_draft" and "member_series_unverified" in codes
    draft = EInvoice.objects.get(pk=warnings[0]["einvoice_id"])
    line = draft.lines.get()
    assert (draft.source, draft.document_type, draft.self_invoice, draft.series.code, draft.status) == (
        "member_settlement", "TD01", True, "AS", "draft")
    assert payment.amount == D("1596.00")
    assert (draft.customer_id, draft.issued_on, draft.taxable_amount, draft.vat_amount, draft.total_amount) == (
        joined.customer_id, TODAY, D("1500.00"), D("96.00"), D("1596.00"))
    assert (line.kind, line.vat_rate, line.member_allocation.payment_id) == ("member_settlement", D("6.40"), payment.id)
    first.refresh_from_db()
    assert (first.vat_rate, first.taxable_amount, first.payable_amount) == (D("6.40"), D("1500.00"), D("1596.00"))
    assert cooperative_settlement.member_payable(first)["state"] == "settled"
    _pay(second)
    approved, _w = cooperative_settlement.approve_plan(created.id, {}, actor=admin())
    balance = MemberSettlement.objects.get(plan=approved, kind="balance")
    assert balance.amount == D("800.00")
    _payment, warnings = _pay(balance)
    invoices = EInvoice.objects.filter(source="member_settlement")
    assert invoices.count() == 3
    assert EInvoice.objects.get(pk=warnings[0]["einvoice_id"]).taxable_amount == D("800.00")
    assert cooperative_settlement.member_payable(balance)["state"] == "settled"
    # the equality: the invoices total the payments, their taxables the settled value
    paid = sum(SupplierPayment.objects.filter(supplier_id=joined.customer_id).values_list("amount", flat=True))
    assert sum(invoices.values_list("total_amount", flat=True)) == paid == D("2979.20")
    assert sum(invoices.values_list("taxable_amount", flat=True)) == D("2800.00") == cooperative_settlement.approved_values(
        approved.campaign)[joined.id]


def test_c03_gross_the_payment_includes_the_vat_and_the_invoice_takes_it_out():
    """``member_price_vat_mode=gross``: what is owed is the value, each invoice totals its payment and takes the
    VAT out; the taxables add up to the settlements' taxable."""
    compensation(OLIVES_RATE, "6.40")
    policy(member_price_vat_mode="gross")
    joined = member()
    contribution(joined, "2000.000")
    created = plan()
    first = advance(joined, "1500.00")
    assert cooperative_settlement.member_payable(first)["amount"] == "1500.00"
    _pay(first)
    approved, _w = cooperative_settlement.approve_plan(created.id, {}, actor=admin())
    balance = MemberSettlement.objects.get(plan=approved, kind="balance")
    assert (balance.amount, balance.vat_mode) == (D("1300.00"), "gross")
    _pay(balance)
    invoices = EInvoice.objects.filter(source="member_settlement")
    paid = sum(SupplierPayment.objects.filter(supplier_id=joined.customer_id).values_list("amount", flat=True))
    assert sum(invoices.values_list("total_amount", flat=True)) == paid == D("2800.00")
    settled = MemberSettlement.objects.filter(member=joined).values_list("taxable_amount", flat=True)
    assert sum(invoices.values_list("taxable_amount", flat=True)) == sum(settled) == D("1409.77") + D("1221.80")
    # a mode changed with live settlements of the other refuses the next one
    policy(member_price_vat_mode="net")
    ristorno = cooperative_settlement.create_ristorno({"resolution_date": TODAY.isoformat(), "resolution_ref": "Assemblea",
                                                       "total_amount": "100.00", "basis": "kg"}, actor=admin())
    cooperative_settlement.allocate_ristorno(ristorno.id, {}, actor=admin())
    assert _refused(cooperative_settlement.approve_ristorno, ristorno.id, {}, actor=admin()).code == "vat_mode_mixed"


def test_c03_without_the_compensation_rate_the_payment_is_recorded_and_its_invoice_made_later():
    """Domain review M-2: an unverified datum never refuses a payment already made; the invoice is created
    afterwards, its refusal stays a 409."""
    joined = member()
    contribution(joined, "2000.000")
    plan()
    settlement = advance(joined, "1500.00")
    payable = cooperative_settlement.member_payable(settlement)
    assert (payable["amount"], payable["vat_pending"]) == ("1500.00", True)
    assert "member_vat_rate_pending" in [warning["code"] for warning in payable["warnings"]]
    payment, warnings = _pay(settlement, "1500.00")
    missing = next(warning for warning in warnings if warning["code"] == "member_invoice_not_created")
    assert (missing["reason"], missing["threshold"], missing["supplier_payment_id"]) == (
        "compensation_rate_missing", OLIVES_RATE, payment.id)
    assert SupplierPayment.objects.filter(pk=payment.id).exists() and not EInvoice.objects.exists()
    refused = _refused(cooperative_settlement.create_payment_invoice, payment.id, {}, actor=admin())
    assert (refused.status, refused.code) == (409, "compensation_rate_missing")
    later = TODAY + timedelta(days=13)
    assert "MEMBER_INVOICE_MISSING" in [w["code"] for w in cooperative_settlement.member_payable(settlement, today=later)["warnings"]]
    compensation(OLIVES_RATE, "6.40")
    einvoice, created = cooperative_settlement.create_payment_invoice(payment.id, {}, actor=admin())
    assert (einvoice.total_amount, einvoice.taxable_amount, einvoice.vat_amount) == (D("1500.00"), D("1409.77"), D("90.23"))
    assert "member_invoice_draft" in [warning["code"] for warning in created]
    settlement.refresh_from_db()
    # the rate frozen by the invoice: the member is owed the VAT still (net)
    assert (settlement.vat_rate, settlement.payable_amount) == (D("6.40"), D("1596.00"))
    payable = cooperative_settlement.member_payable(settlement, today=later)
    assert payable["residual"] == "96.00" and "MEMBER_INVOICE_MISSING" not in [w["code"] for w in payable["warnings"]]
    assert _refused(cooperative_settlement.create_payment_invoice, payment.id, {}, actor=admin()).code == "already_invoiced"
    event = AuditEvent.objects.get(event_type="cooperative.member_invoice_created")
    assert event.payload["supplier_payment_id"] == payment.id and event.payload["member_number"] == joined.number


def test_without_the_series_AS_the_payment_is_recorded_and_its_invoice_refused():
    compensation(OLIVES_RATE, "6.40")
    EInvoiceSeries.objects.filter(code="AS").update(is_active=False)
    joined = member()
    contribution(joined, "2000.000")
    plan()
    payment, warnings = _pay(advance(joined, "1500.00"))
    missing = next(warning for warning in warnings if warning["code"] == "member_invoice_not_created")
    assert (missing["reason"], missing["series"], missing["supplier_payment_id"]) == ("member_series_missing", "AS",
                                                                                     payment.id)
    assert SupplierPayment.objects.filter(pk=payment.id).exists() and not EInvoice.objects.exists()
    refused = _refused(cooperative_settlement.create_payment_invoice, payment.id, {}, actor=admin())
    assert (refused.status, refused.code, refused.extra["series"]) == (409, "member_series_missing", "AS")
    assert str(refused) == "La serie dei soci (AS) non è attiva: un amministratore la attiva in Impostazioni, «Serie dei soci (AS)»."
    assert not EInvoice.objects.exists()
    EInvoiceSeries.objects.filter(code="AS").update(is_active=True)
    einvoice, _warnings = cooperative_settlement.create_payment_invoice(payment.id, {}, actor=admin())
    assert (einvoice.series.code, einvoice.source) == ("AS", "member_settlement")


def test_the_admins_switch_the_series_AS_on_with_a_reason(client):
    EInvoiceSeries.objects.filter(code="AS").update(is_active=False)
    url = "/api/v1/einvoices/series/AS/"
    body = {"is_active": True, "reason": "Serie verificata con il commercialista"}
    _login(client, "office")
    assert _json(client, "patch", url, body).status_code == 403
    _login(client, "admin")
    assert _json(client, "patch", url, {"is_active": True}).json()["code"] == "reason_required"
    assert _json(client, "patch", url, {**body, "is_active": "yes"}).json()["code"] == "invalid_value"
    other = EInvoiceSeries.objects.exclude(code="AS").order_by("code").first()
    refused = _json(client, "patch", f"/api/v1/einvoices/series/{other.code}/", body)
    assert (refused.status_code, refused.json()["code"]) == (409, "series_not_editable")
    assert not EInvoiceSeries.objects.get(code="AS").is_active
    assert not AuditEvent.objects.filter(event_type="cooperative.member_series_changed").exists()
    switched = _json(client, "patch", url, body)
    assert switched.status_code == 200, switched.content
    assert (switched.json()["code"], switched.json()["is_active"], switched.json()["member_settlement"]) == ("AS", True, True)
    assert EInvoiceSeries.objects.get(code="AS").is_active
    event = AuditEvent.objects.get(event_type="cooperative.member_series_changed")
    assert (event.payload, event.before, event.after) == (
        {"series": "AS", "is_active": True, "reason": "Serie verificata con il commercialista"}, {"is_active": False},
        {"is_active": True})


def test_the_vat_regime_of_the_member_decides_the_invoice():
    compensation(OLIVES_RATE, "6.40")
    ordinary = member(regime="ordinary")
    contribution(ordinary, "1000.000")
    plan()
    settlement = advance(ordinary, "500.00")
    assert cooperative_settlement.member_payable(settlement)["vat_pending"] is True
    assert _refused(_pay, settlement, "500.00", member_vat_rate="abc").code == "invalid_decimal"
    # without the product's rate the payment is recorded, the invoice waits for it (M-2)
    payment, warnings = _pay(settlement, "100.00")
    assert [w["reason"] for w in warnings if w["code"] == "member_invoice_not_created"] == ["vat_rate_required"]
    assert _refused(cooperative_settlement.create_payment_invoice, payment.id, {}, actor=admin()).code == "vat_rate_required"
    # with the rate the residual includes the VAT (net): 520.00 − 100.00
    _payment, warnings = _pay(settlement, member_vat_rate="4.00")
    codes = [warning["code"] for warning in warnings]
    assert {"vat_rate_unverified", "member_ordinary_effettuazione_unverified", "member_invoice_draft"} <= set(codes)
    assert _payment.amount == D("420.00")
    assert EInvoice.objects.get(pk=next(w for w in warnings if w["code"] == "member_invoice_draft")["einvoice_id"]).lines.get(
        ).vat_rate == D("4.00")
    unknown = member(regime="unknown")
    contribution(unknown, "1000.000")
    _payment, warnings = _pay(advance(unknown, "100.00"), "100.00")
    assert [w["reason"] for w in warnings if w["code"] == "member_invoice_not_created"] == ["member_vat_regime_unknown"]
    flat = member(regime="flat_rate")
    contribution(flat, "1000.000")
    _payment, warnings = _pay(advance(flat, "100.00"), "100.00")
    assert [w["reason"] for w in warnings if w["code"] == "member_invoice_not_created"] == ["member_flat_rate_unsupported"]
    private = member(regime="private")
    contribution(private, "1000.000")
    _payment, warnings = _pay(advance(private, "100.00"), "100.00")
    assert [warning["code"] for warning in warnings] == ["member_invoice_not_due"]


def test_an_advance_above_the_ratio_asks_a_confirmation():
    joined = member()
    contribution(joined, "2000.000")
    created = plan()  # 2,800.00, 0.80 → 2,240.00
    advance(joined, "2000.00")
    refused = _refused(advance, joined, "300.00")
    warning = refused.extra["warnings"][0]
    assert (refused.code, warning["code"], warning["limit"], warning["advances"]) == (
        "confirmation_required", "advance_exceeds_estimate", "2240.00", "2000.00")
    confirmed = advance(joined, "300.00", acknowledge=["advance_exceeds_estimate"], reason=REASON)
    assert confirmed.acknowledged == ["advance_exceeds_estimate"] and confirmed.estimate_value == D("2800.00")
    cooperative_settlement.approve_plan(created.id, {}, actor=admin())
    assert _refused(advance, joined, "10.00").code == "settlement_approved_immutable"


def test_an_advance_per_kg_and_its_refusals():
    joined = member()
    assert _refused(advance, joined, "10.00").code == "no_contributions"
    plan()
    assert _refused(advance, joined, "10.00").code == "no_contributions"
    contribution(joined, "2000.000")
    settlement, _w = cooperative_settlement.create_advance({"member_id": joined.id, "basis": "per_kg", "rate_per_kg": "0.5000"},
                                                           actor=admin())
    assert (settlement.kg, settlement.amount, settlement.basis) == (D("2000.000"), D("1000.00"), "per_kg")
    voided = cooperative_settlement.void_settlement(settlement.id, {"reason": "Errore"}, actor=admin())
    assert voided.voided_at is not None


def test_c07_a_negative_balance_warns_and_is_neither_paid_nor_invoiced():
    policy(member_invoice_mode="member_issues")
    joined = member()
    contribution(joined, "1000.000")
    created = plan()  # 1,400.00
    paid = advance(joined, "1120.00")
    _pay(paid, "1120.00")
    cooperative_settlement.update_plan(created.id, {"pools": [{"method": "per_kg_olives", "unit_price": "1.0000"}]}, actor=admin())
    _plan, warnings = cooperative_settlement.approve_plan(created.id, {}, actor=admin())
    assert [warning["code"] for warning in warnings] == ["negative_balance"]
    balance = MemberSettlement.objects.get(kind="balance")
    assert balance.amount == D("-120.00") and cooperative_settlement.member_payable(balance)["state"] == "debit"
    assert _refused(_pay, balance, "1.00").code == "settlement_negative"
    assert not EInvoice.objects.exists()
    assert _refused(cooperative_settlement.void_settlement, paid.id, {"reason": "x" * 5},
                    actor=admin()).code == "settlement_approved_immutable"


def test_a_paid_advance_is_not_voided_and_a_payment_void_deletes_its_draft():
    compensation(OLIVES_RATE, "6.40")
    joined = member()
    contribution(joined, "2000.000")
    plan()
    settlement = advance(joined, "1000.00")
    payment, warnings = _pay(settlement)
    assert _refused(cooperative_settlement.void_settlement, settlement.id, {"reason": "Errore"},
                    actor=admin()).code == "settlement_paid"
    # code review M2: the office never voids the payment of a member's settlement
    assert _refused(purchases.void_supplier_payment, payment.id, {"void_kind": "entry_error", "reason": "Errore"},
                    actor=office()).status == 403
    purchases.void_supplier_payment(payment.id, {"void_kind": "entry_error", "reason": "Errore"}, actor=admin())
    assert not EInvoice.objects.filter(pk=warnings[0]["einvoice_id"]).exists()
    # the rate stays frozen at the first payment: the residual is what the member is owed, the VAT included
    assert cooperative_settlement.member_payable(settlement)["residual"] == "1064.00"


def test_the_cash_limit_applies_to_the_payments_to_the_members():
    compensation(OLIVES_RATE, "6.40")
    joined = member()
    contribution(joined, "5000.000")
    plan([{"method": "per_kg_olives", "unit_price": "2.0000"}])
    settlement = advance(joined, "6000.00")
    refused = _refused(_pay, settlement, "5000.00", method="cash")
    assert (refused.code, refused.extra["limit"]) == ("cash_limit", "5000.00")
    _pay(settlement, "4999.99", method="cash")
    assert _refused(_pay, settlement, "1.00", method="cash").code == "cash_limit"  # the same target's cash


def test_member_issues_the_members_invoice_is_linked_else_missing_after_twelve_days(monkeypatch):
    policy(member_invoice_mode="member_issues")
    joined = member(regime="ordinary")
    contribution(joined, "1000.000")
    plan()
    settlement = advance(joined, "500.00")
    _payment, warnings = _pay(settlement, "500.00")
    assert [warning["code"] for warning in warnings] == ["member_invoice_expected"]
    later = TODAY + timedelta(days=13)
    payable = cooperative_settlement.member_payable(settlement, today=later)
    assert "MEMBER_INVOICE_MISSING" in [warning["code"] for warning in payable["warnings"]]
    document, _w = purchases.record_purchase_document({"supplier_id": joined.customer_id, "number": "1/2026",
                                                       "issued_on": TODAY.isoformat(), "taxable_amount": "480.77",
                                                       "vat_amount": "19.23", "total_amount": "500.00"}, actor=admin())
    cooperative_settlement.link_member_invoice(settlement.id, {"document_id": document.id}, actor=admin())
    settlement.refresh_from_db()
    assert "MEMBER_INVOICE_MISSING" not in [w["code"] for w in cooperative_settlement.member_payable(settlement, today=later)["warnings"]]


def test_member_payment_terms_198_is_an_info_on_a_settlement_due_beyond_the_legal_days():
    joined = member()
    contribution(joined, "1000.000")
    plan()
    settlement = advance(joined, "100.00", due_on=(TODAY + timedelta(days=45)).isoformat())
    codes = [warning["code"] for warning in cooperative_settlement.member_payable(settlement)["warnings"]]
    assert "member_payment_terms_198" in codes


def test_the_supplier_payments_api_takes_a_members_settlement_with_exactly_one_target(client):
    """Code review M2: the members' settlements are cooperative.settlement's (the ADMINS'), in WH-P's payables,
    payments and automatic allocation too."""
    policy(member_invoice_mode="member_issues")
    joined = member()
    contribution(joined, "1000.000")
    plan()
    settlement = advance(joined, "500.00")
    body = {"supplier_id": joined.customer_id, "amount": "100.00", "method": "bank_transfer",
            "allocations": [{"member_settlement_id": settlement.id, "amount": "100.00"}]}
    _login(client, "office")
    denied = _json(client, "post", "/api/v1/supplier-payments/", body)
    assert (denied.status_code, denied.json()["code"], denied.json()["member_settlement_id"]) == (
        403, "member_settlement_admins_only", settlement.id)
    rows = client.get(f"/api/v1/supplier-payments/payables/?supplier_id={joined.customer_id}").json()
    assert [row for row in rows["results"] if row["kind"] == "member_settlement"] == []
    # the office's automatic allocation leaves the member's settlement out
    auto = _json(client, "post", "/api/v1/supplier-payments/", {**body, "allocations": None, "auto_allocate": True})
    assert auto.status_code == 201 and auto.json()["allocations"] == []
    _login(client, "admin")
    both = _json(client, "post", "/api/v1/supplier-payments/", {
        **body, "allocations": [{"member_settlement_id": settlement.id, "intake_id": 1, "amount": "100.00"}]})
    assert both.status_code == 400 and both.json()["code"] == "invalid_allocation"
    response = _json(client, "post", "/api/v1/supplier-payments/", body)
    assert response.status_code == 201, response.content
    paid_id = response.json()["id"]
    assert response.json()["allocations"][0]["member_settlement_id"] == settlement.id
    rows = client.get(f"/api/v1/supplier-payments/payables/?supplier_id={joined.customer_id}").json()
    assert [(row["kind"], row["residual"], row["settlement_kind"]) for row in rows["results"]
            if row["kind"] == "member_settlement"] == [("member_settlement", "400.00", "advance")]
    listed = client.get("/api/v1/supplier-payments/").json()["results"]
    assert paid_id in [row["id"] for row in listed]
    _login(client, "office")
    listed = client.get("/api/v1/supplier-payments/").json()["results"]
    assert paid_id not in [row["id"] for row in listed]
    assert client.get(f"/api/v1/supplier-payments/{paid_id}/").status_code == 404
    # with the cooperative off, the administrator's automatic allocation refuses the member's settlement
    _login(client, "admin")
    policy(cooperative_mode="off")
    off = _json(client, "post", "/api/v1/supplier-payments/", {**body, "allocations": None, "auto_allocate": True})
    assert off.status_code == 409 and off.json()["code"] == "cooperative_mode_off"


# --- C-04: the approval and the adjustment -----------------------------------------------------------------------


def test_the_plans_life_a_draft_deleted_unless_an_advance_rests_on_it_only_an_approved_one_adjusted():
    joined = member()
    contribution(joined, "1000.000")
    created = plan()
    assert _refused(cooperative_settlement.create_adjustment, created.id, {}, actor=admin()).code == "plan_not_approved"
    settlement = advance(joined, "100.00")
    assert _refused(cooperative_settlement.delete_plan, created.id, actor=admin()).code == "plan_in_use"
    cooperative_settlement.void_settlement(settlement.id, {"reason": "Errore"}, actor=admin())
    assert _refused(cooperative_settlement.void_settlement, settlement.id, {"reason": "Ancora"},
                    actor=admin()).code == "settlement_voided"
    # a voided advance still names the plan: the plan stays (its estimate is in the advance's history)
    assert _refused(cooperative_settlement.delete_plan, created.id, actor=admin()).code == "plan_in_use"


def test_a_contribution_is_an_own_weighing_of_an_active_member_in_no_partita():
    joined = member()
    third = third_party_weighing(joined.customer)
    validate(third)  # the default makes it own and records the contribution
    assert OliveIntake.objects.get(weighing=third).kind == "contribution"
    service = third_party_weighing(joined.customer)
    cooperative.set_weighing_delivery(service.id, {"mode": "service"}, actor=office())
    validate(service)
    assert _refused(cooperative.record_contribution, {"weighing_id": service.id}, actor=office()).code == "weighing_not_own"
    pending = third_party_weighing(joined.customer)
    Weighing.objects.filter(pk=pending.pk).update(account="own")
    assert _refused(cooperative.record_contribution, {"weighing_id": pending.id}, actor=office()).code == "weighing_not_validated"


def test_c04_an_approved_plan_is_immutable_and_an_adjustment_holds_only_the_differences():
    first, second = member(), member()
    contribution(first, "2000.000")
    contribution(second, "1000.000")
    created = plan()
    approved, _w = cooperative_settlement.approve_plan(created.id, {}, actor=admin())
    assert _refused(cooperative_settlement.update_plan, approved.id, {"pools": [{"method": "per_kg_olives",
                                                                                "unit_price": "1.5000"}]},
                    actor=admin()).code == "settlement_approved_immutable"
    assert _refused(cooperative_settlement.compute_plan, approved.id, actor=admin()).code == "settlement_approved_immutable"
    assert _refused(cooperative_settlement.approve_plan, approved.id, {}, actor=admin()).code == "settlement_approved_immutable"
    adjustment = cooperative_settlement.create_adjustment(approved.id, {"pools": [{"method": "per_kg_olives",
                                                                                   "unit_price": "1.5000"}]}, actor=admin())
    assert _refused(cooperative_settlement.create_adjustment, approved.id, {}, actor=admin()).code == "adjustment_open"
    computed, _w, _e = cooperative_settlement.compute_plan(adjustment.id, actor=admin())
    values = {line.member_id: (line.base_value, line.gross_value, line.value) for line in computed.lines.all()}
    assert values == {first.id: (D("2800.00"), D("3000.00"), D("200.00")), second.id: (D("1400.00"), D("1500.00"), D("100.00"))}
    cooperative_settlement.approve_plan(adjustment.id, {}, actor=admin())
    balances = {row.member_id: row.amount for row in MemberSettlement.objects.filter(plan=adjustment)}
    assert balances == {first.id: D("200.00"), second.id: D("100.00")}
    # an adjustment at the same prices holds nothing
    again = cooperative_settlement.create_adjustment(approved.id, {}, actor=admin())
    assert _refused(cooperative_settlement.approve_plan, again.id, {}, actor=admin()).code == "plan_empty"
    assert cooperative_settlement.approved_values(approved.campaign) == {first.id: D("3000.00"), second.id: D("1500.00")}


# --- C-05: the ristorni ------------------------------------------------------------------------------------------


def test_c05_a_ristorno_by_value_with_half_to_capital_never_above_the_resolution():
    policy(member_invoice_mode="member_issues")
    first, second = member(), member()
    contribution(first, "2800.000")
    contribution(second, "277200.000")
    cooperative_settlement.approve_plan(plan([{"method": "per_kg_olives", "unit_price": "1.0000"}]).id, {}, actor=admin())
    ristorno = cooperative_settlement.create_ristorno({"resolution_date": TODAY.isoformat(), "resolution_ref": "Assemblea 2026",
                                                       "total_amount": "40000.00", "capital_percent": "50"}, actor=admin())
    allocated, _w = cooperative_settlement.allocate_ristorno(ristorno.id, {}, actor=admin())
    rows = {row.member_id: row for row in allocated.allocations.all()}
    assert (rows[first.id].amount, rows[first.id].capital_amount, rows[first.id].cash_amount) == (
        D("400.00"), D("200.00"), D("200.00"))
    assert sum(row.amount for row in rows.values()) == D("40000.00")
    refused = _refused(cooperative_settlement.allocate_ristorno, ristorno.id, {"allocations": [
        {"member_id": first.id, "amount": "30000.00"}, {"member_id": second.id, "amount": "10000.01"}]}, actor=admin())
    assert (refused.code, refused.extra["allocated"]) == ("ristorno_exceeds_resolution", "40000.01")
    approved, warnings = cooperative_settlement.approve_ristorno(ristorno.id, {}, actor=admin())
    assert "ristorno_vat_unverified" in [warning["code"] for warning in warnings]
    capital = MemberShareMovement.objects.get(member=first, kind="ristorno_capital")
    assert capital.amount == D("200.00") and rows[first.id].pk == capital.ristorno_allocation.pk
    cash = MemberSettlement.objects.get(member=first, kind="ristorno")
    assert cash.amount == D("200.00")
    assert _refused(cooperative.void_share_movement, capital.id, {"reason": "Errore"}, actor=admin()).code == \
        "share_movement_from_ristorno"
    assert _refused(cooperative_settlement.allocate_ristorno, ristorno.id, {}, actor=admin()).code == \
        "settlement_approved_immutable"
    assert approved.status == "approved"


def test_a_ristorno_names_only_the_members_active_in_the_campaign():
    joined = member()
    old = member(admitted=date(2024, 1, 10))
    Member.objects.filter(pk=old.id).update(status="withdrawn", exit_date=date(2025, 5, 1))
    ristorno = cooperative_settlement.create_ristorno({"resolution_date": TODAY.isoformat(), "resolution_ref": "Assemblea",
                                                       "total_amount": "100.00", "basis": "kg"}, actor=admin())
    refused = _refused(cooperative_settlement.allocate_ristorno, ristorno.id, {"allocations": [
        {"member_id": old.id, "amount": "10.00"}]}, actor=admin())
    assert refused.code == "ristorno_member_not_eligible"
    assert _refused(cooperative_settlement.allocate_ristorno, ristorno.id, {}, actor=admin()).code == "ristorno_empty"
    contribution(joined, "100.000")
    allocated, _w = cooperative_settlement.allocate_ristorno(ristorno.id, {}, actor=admin())
    assert [(row.member_id, row.amount) for row in allocated.allocations.all()] == [(joined.id, D("100.00"))]


def test_the_withholding_on_the_capital_part_of_a_member_confirmed_eligible():
    """Domain review A-3: the 12.50 % exists before 2027 (DL 63/2002 art. 6 c. 2, seeded from 2021 by 0124); it
    applies to the members whose eligibility the user confirmed, never by the VAT regime; no rate, no
    withholding."""
    policy(ristorno_withholding="on", member_invoice_mode="member_issues")
    private = member(regime="private")
    contribution(private, "1000.000")
    assert cooperative.withholding_proposal(private) == {"proposed": True, "reason": "natural_person"}

    def approved():
        ristorno = cooperative_settlement.create_ristorno({"resolution_date": TODAY.isoformat(), "resolution_ref": "Assemblea",
                                                           "total_amount": "100.00", "basis": "kg", "capital_percent": "100"},
                                                          actor=admin())
        cooperative_settlement.allocate_ristorno(ristorno.id, {}, actor=admin())
        # after the first ristorno the only member holds the whole capital: its qualified participation is confirmed
        approved_row, warnings = cooperative_settlement.approve_ristorno(ristorno.id, QUALIFIED_CONFIRMED, actor=admin())
        return approved_row, [warning["code"] for warning in warnings], warnings

    first, codes, _w = approved()
    assert first.allocations.get().withholding_amount is None and "withholding_eligibility_unconfirmed" in codes
    assert "ristorno_capital_vat_unverified" in codes and "ristorno_withholding_rate_missing" not in codes
    cooperative.update_member(private.id, {"withholding_eligible": True}, actor=admin())
    second, codes, warnings = approved()
    assert second.allocations.get().withholding_amount == D("12.50") and second.withholding is True
    due = next(warning for warning in warnings if warning["code"] == "ristorno_withholding_due")
    assert due["due_on"] == "2027-01-16"
    assert cooperative_settlement.withholding_due(date(2026, 3, 31)) == date(2026, 4, 16)
    # a company never, an exempt producer proposed with its agrarian income to verify
    assert cooperative.withholding_proposal(member(tax_code="01234567890"))["proposed"] is False
    assert cooperative.withholding_proposal(member())["reason"] == "agrarian_income_to_verify"
    assert _refused(cooperative.update_member, private.id, {"withholding_eligible": "si"}, actor=admin()).code == "invalid_value"
    RegulatoryThreshold.objects.filter(code="COOP_RISTORNO_WITHHOLDING_PERCENT").delete()
    third, codes, _w = approved()
    assert "ristorno_withholding_rate_missing" in codes and third.withholding is False
    assert third.allocations.get().withholding_amount is None


def test_the_largest_remainder_split_always_sums_to_the_total():
    parts = cooperative_settlement.split(D("100.00"), {1: D("1"), 2: D("1"), 3: D("1")})
    assert sum(parts.values()) == D("100.00") and sorted(parts.values()) == [D("33.33"), D("33.33"), D("33.34")]


# --- the withholding on the ristorni to capital ------------------------------------------------------------------


def _withheld_ristorno(joined, *, total="200.00", capital="50", resolution=TODAY):
    ristorno = cooperative_settlement.create_ristorno(
        {"resolution_date": resolution.isoformat(), "resolution_ref": "Assemblea", "total_amount": total, "basis": "kg",
         "capital_percent": capital}, actor=admin())
    cooperative_settlement.allocate_ristorno(ristorno.id, {}, actor=admin())
    # the few members of these tests hold the capital: their qualified participation is confirmed
    approved, _warnings = cooperative_settlement.approve_ristorno(ristorno.id, QUALIFIED_CONFIRMED, actor=admin())
    return approved


def test_the_withholding_is_taken_from_the_capital_attributed_and_its_debt_shown(client):
    policy(ristorno_withholding="on", member_invoice_mode="member_issues")
    private = member(regime="private")
    cooperative.update_member(private.id, {"withholding_eligible": True}, actor=admin())
    contribution(private, "1000.000")
    ristorno = _withheld_ristorno(private)
    allocation = ristorno.allocations.get()
    assert (allocation.capital_amount, allocation.withholding_amount, allocation.cash_amount) == (
        D("100.00"), D("12.50"), D("100.00"))
    # the member's capital grows by the net, the cash is paid in full
    assert MemberShareMovement.objects.get(member=private, kind="ristorno_capital").amount == D("87.50")
    assert cooperative.share_totals(private.share_movements.all())["subscribed"] == D("87.50")
    assert MemberSettlement.objects.get(member=private, kind="ristorno").amount == D("100.00")
    _login(client, "admin")
    data = client.get(f"/api/v1/cooperative/ristorni/{ristorno.id}/").json()
    assert (data["withholding_total"], data["withholding_due_on"]) == ("12.50", "2027-01-16")
    assert data["allocations"][0]["capital_credited"] == "87.50"
    approved = AuditEvent.objects.get(event_type="cooperative.ristorno_approved")
    assert approved.payload["withholding_total"] == "12.50" and approved.payload["members"][0]["capital_credited"] == "87.50"


def test_without_the_withholding_the_whole_capital_part_is_attributed(client):
    policy(member_invoice_mode="member_issues")
    private = member(regime="private")
    cooperative.update_member(private.id, {"withholding_eligible": True}, actor=admin())
    contribution(private, "1000.000")
    ristorno = _withheld_ristorno(private)
    assert MemberShareMovement.objects.get(member=private, kind="ristorno_capital").amount == D("100.00")
    _login(client, "admin")
    data = client.get(f"/api/v1/cooperative/ristorni/{ristorno.id}/").json()
    assert (data["withholding_total"], data["withholding_due_on"]) == (None, None)
    assert data["allocations"][0]["capital_credited"] == "100.00"


@pytest.mark.parametrize(("today", "resolution", "source"), [
    (date(2026, 12, 20), date(2026, 12, 15), "DL 63/2002 art. 6 c. 2 (verificato)"),
    (date(2027, 1, 20), date(2027, 1, 15), "D.Lgs. 117/2026 (TU imposte sui redditi) art. 266 c. 2"),
])
def test_the_withholding_cites_the_rule_in_force_on_the_day_of_the_attribution(client, monkeypatch, today, resolution,
                                                                                source):
    policy(ristorno_withholding="on", member_invoice_mode="member_issues")
    private = member(regime="private")
    cooperative.update_member(private.id, {"withholding_eligible": True}, actor=admin())
    contribution(private, "1000.000")
    moment = datetime.combine(today, time(10), tzinfo=sian_helpers.ROME)
    monkeypatch.setattr(timezone, "now", lambda: moment)
    ristorno = _withheld_ristorno(private, resolution=resolution)
    assert AuditEvent.objects.get(event_type="cooperative.ristorno_approved").payload["withholding_source"] == source
    _login(client, "admin")
    reference = client.get(f"/api/v1/cooperative/ristorni/{ristorno.id}/").json()["withholding_reference"]
    assert (reference["source_title"], reference["valid_from"]) == (source, "2021-01-01" if today.year == 2026 else "2027-01-01")
    overview = client.get("/api/v1/cooperative/overview/").json()
    assert overview["ristorno_withholding_reference"]["source_title"] == source


def test_a_ristorno_is_never_created_without_the_date_of_its_resolution():
    policy(ristorno_withholding="on")
    refused = _refused(cooperative_settlement.create_ristorno, {"resolution_ref": "Assemblea", "total_amount": "100.00",
                                                                "capital_percent": "100"}, actor=admin())
    assert (refused.status, refused.code, refused.extra["field"]) == (400, "invalid_date", "resolution_date")
    assert not Ristorno.objects.exists()


@pytest.mark.parametrize(("own", "others", "reason"), [("300.00", "175.00", "qualified_participation"),
                                                       ("250.00", "187.50", "natural_person")])
def test_a_member_holding_more_than_a_quarter_of_the_capital_is_not_proposed_for_the_withholding(client, own, others,
                                                                                                 reason):
    holder = member(regime="private")
    rest = [member(regime="private") for _index in range(4)]
    cooperative.record_share_movement(holder.id, {"kind": "subscription", "amount": own}, actor=admin())
    for row in rest:
        cooperative.record_share_movement(row.id, {"kind": "subscription", "amount": others}, actor=admin())
    assert cooperative.withholding_proposal(holder) == {"proposed": reason == "natural_person", "reason": reason}
    assert cooperative.withholding_proposal(rest[0]) == {"proposed": True, "reason": "natural_person"}
    _login(client, "admin")
    rows = {row["id"]: row for row in client.get("/api/v1/cooperative/members/").json()["results"]}
    assert rows[holder.id]["withholding_proposal"]["reason"] == reason
    assert client.get(f"/api/v1/cooperative/members/{holder.id}/").json()["withholding_proposal"]["reason"] == reason


def test_a_withholding_confirmed_before_the_participation_became_qualified_is_confirmed_again_at_the_approval():
    policy(ristorno_withholding="on", member_invoice_mode="member_issues")
    holder = member(regime="private")
    cooperative.update_member(holder.id, {"withholding_eligible": True}, actor=admin())  # "Si applica"
    for row, amount in ((holder, "300.00"), *((member(regime="private"), "175.00") for _index in range(4))):
        cooperative.record_share_movement(row.id, {"kind": "subscription", "amount": amount}, actor=admin())
    assert cooperative.withholding_proposal(holder)["reason"] == "qualified_participation"
    contribution(holder, "1000.000")
    ristorno = cooperative_settlement.create_ristorno(
        {"resolution_date": TODAY.isoformat(), "resolution_ref": "Assemblea", "total_amount": "200.00", "basis": "kg",
         "capital_percent": "50"}, actor=admin())
    cooperative_settlement.allocate_ristorno(ristorno.id, {}, actor=admin())
    refused = _refused(cooperative_settlement.approve_ristorno, ristorno.id, {}, actor=admin())
    assert (refused.status, refused.code) == (409, "confirmation_required")
    assert [(warning["code"], warning["member_numbers"]) for warning in refused.extra["warnings"]] == [
        ("withholding_qualified_participation", [holder.number])]
    assert Ristorno.objects.get(pk=ristorno.id).status == "draft"
    assert not MemberShareMovement.objects.filter(member=holder, kind="ristorno_capital").exists()
    approved, _warnings = cooperative_settlement.approve_ristorno(
        ristorno.id, {"acknowledge": ["withholding_qualified_participation"], "reason": "Ritenuta confermata dal commercialista"},
        actor=admin())
    assert approved.allocations.get().withholding_amount == D("12.50")
    event = AuditEvent.objects.get(event_type="cooperative.ristorno_approved")
    assert (event.payload["acknowledged"], event.payload["confirmation_reason"]) == (
        ["withholding_qualified_participation"], "Ritenuta confermata dal commercialista")


def _queries(client, url):
    with CaptureQueriesContext(connection) as queries:
        assert client.get(url).status_code == 200
    return len(queries)


def test_the_members_list_runs_the_same_queries_for_one_member_and_for_many(client):
    first = member(regime="private")
    cooperative.record_share_movement(first.id, {"kind": "subscription", "amount": "100.00"}, actor=admin())
    _login(client, "admin")
    one = _queries(client, "/api/v1/cooperative/members/")
    for _index in range(5):
        cooperative.record_share_movement(member(regime="private").id, {"kind": "subscription", "amount": "50.00"},
                                           actor=admin())
    assert _queries(client, "/api/v1/cooperative/members/") == one


def test_the_ristorni_list_runs_the_same_queries_for_one_ristorno_and_for_many(client):
    policy(ristorno_withholding="on", member_invoice_mode="member_issues")
    for _index in range(3):
        joined = member(regime="private")
        cooperative.update_member(joined.id, {"withholding_eligible": True}, actor=admin())
        contribution(joined, "1000.000")
    _withheld_ristorno(joined)
    _login(client, "admin")
    one = _queries(client, "/api/v1/cooperative/ristorni/")
    _withheld_ristorno(joined)
    _withheld_ristorno(joined, total="300.00")
    assert _queries(client, "/api/v1/cooperative/ristorni/") == one


def test_with_the_void_open_to_the_staff_the_office_still_never_voids_a_members_payment(client):
    policy(supplier_payment_void_roles="staff")
    compensation(OLIVES_RATE, "6.40")
    joined = member()
    contribution(joined, "2000.000")
    plan()
    payment, _warnings = _pay(advance(joined, "1000.00"))
    _login(client, "office")
    body = {"void_kind": "entry_error", "reason": "Pagamento registrato per errore"}
    refused = _json(client, "post", f"/api/v1/supplier-payments/{payment.id}/void/", body)
    assert (refused.status_code, refused.json()["code"]) == (403, "member_settlement_admins_only")
    assert SupplierPayment.objects.get(pk=payment.id).voided_at is None
    assert not AuditEvent.objects.filter(event_type="supplier_payment.voided").exists()
    _login(client, "admin")
    assert _json(client, "post", f"/api/v1/supplier-payments/{payment.id}/void/", body).status_code == 200


# --- C-06: the prevalence -----------------------------------------------------------------------------------------


@pytest.mark.parametrize(("members_kg", "others_kg", "percent", "warned"), [("450000", "550000", "45.0", True),
                                                                            ("600000", "400000", "60.0", False)])
def test_c06_the_prevalence_of_the_members_contributions(members_kg, others_kg, percent, warned):
    joined = member()
    OliveIntakeFactory(weighing__customer=joined.customer, weighing__net_kg=D(members_kg), kind="contribution")
    OliveIntakeFactory(weighing__customer=supplier(), weighing__net_kg=D(others_kg), kind="purchase")
    result = cooperative.prevalence(OliveIntake.objects.first().campaign)
    assert result["kg_ratio_percent"] == percent and result["threshold_percent"] == "50.0"
    # no value yet (no approved plan): the kg alone decide (domain review M-4)
    assert bool([warning for warning in result["warnings"] if warning["basis"] == "goods"]) is warned


# --- C-08: permissions and privacy --------------------------------------------------------------------------------


def test_c08_the_members_book_is_the_admins_and_the_audit_never_names_the_member(client):
    joined = member(full_name="Lucia Verdi Privata", tax_code="VRDLCU70A41A662Y")
    _login(client, "office")
    assert client.get("/api/v1/cooperative/members/").status_code == 403
    assert client.get(f"/api/v1/cooperative/members/{joined.id}/statement/").status_code == 403
    assert client.get("/api/v1/cooperative/plans/").status_code == 403
    assert client.get("/api/v1/cooperative/contributions/").status_code == 200  # the intakes are the staff's
    for role in ("tablet", "forklift", "viewer"):
        _login(client, role)
        assert client.get("/api/v1/cooperative/members/").status_code == 403
        assert client.get("/api/v1/cooperative/contributions/").status_code == 403
    _login(client, "admin")
    listed = client.get("/api/v1/cooperative/members/").json()
    assert listed["results"][0]["customer"]["full_name"] == "Lucia Verdi Privata"
    statement = client.get(f"/api/v1/cooperative/members/{joined.id}/statement/")
    assert statement.status_code == 200 and statement["Cache-Control"] == "no-store"
    pdf = client.get(f"/api/v1/cooperative/members/{joined.id}/statement/?output=pdf")
    assert pdf.status_code == 200 and pdf["Cache-Control"] == "no-store" and pdf.content.startswith(b"%PDF")
    contribution(joined, "500.000")
    cooperative.record_share_movement(joined.id, {"kind": "subscription", "amount": "50.00"}, actor=admin())
    events = AuditEvent.objects.filter(event_type__startswith="cooperative.")
    assert events.filter(event_type="cooperative.member_admitted").get().payload["member_number"] == joined.number
    text = json.dumps([event.payload for event in events] + [event.after for event in events])
    assert "Lucia" not in text and "VRDLCU70A41A662Y" not in text and "Verdi" not in text


def test_c08_the_office_never_reads_the_audit_of_the_members_settlements(client):
    from oilmill.tests import einvoice_helpers

    compensation(OLIVES_RATE, "6.40")
    einvoice_helpers.configure_mill()
    customer = supplier(customer_type=1, vat_number=einvoice_helpers.PRODUCER_VAT, fiscal_regime_code="RF01",
                        address="Via degli Ulivi 3", postal_code="70100", city="Bari", province="BA")
    joined = member(customer)
    contribution(joined, "1000.000")
    plan()
    payment, warnings = _pay(advance(joined, "500.00"))
    invoice = EInvoice.objects.get(pk=warnings[0]["einvoice_id"])
    issue.generate(invoice.id, actor=admin())
    invoice.refresh_from_db()
    members = AuditEvent.objects.filter(
        Q(event_type__startswith="cooperative.") | Q(target_type="einvoice", target_id=str(invoice.id))
        | Q(target_type="fiscaldocument", target_id=str(invoice.fiscal_document_id))
        | Q(target_type="supplierpayment", target_id=str(payment.id)))
    hidden = {"cooperative.member_admitted", "cooperative.advance_recorded", "supplier_payment.recorded",
              "einvoice.draft_created", "einvoice.generated", "fiscal_document.created"}
    assert hidden <= set(members.values_list("event_type", flat=True))
    _login(client, "office")
    office_rows = client.get("/api/v1/audit-events/", {"limit": 200}).json()
    assert office_rows and not {row["id"] for row in office_rows} & set(members.values_list("id", flat=True))
    assert "weighing.validated" in {row["event_type"] for row in office_rows}  # the rest of the audit stays
    for event_type in hidden:
        assert client.get("/api/v1/audit-events/", {"event_type": event_type}).json() == [], event_type
    assert not hidden & set(client.get("/api/v1/audit-events/types/").json())  # no other event of these types
    _login(client, "admin")
    admin_ids = {row["id"] for row in client.get("/api/v1/audit-events/", {"limit": 200}).json()}
    assert set(members.values_list("id", flat=True)) <= admin_ids
    assert hidden <= set(client.get("/api/v1/audit-events/types/").json())


def test_the_admission_and_the_shares_through_the_api(client):
    seller = supplier()
    _login(client, "office")
    assert _json(client, "post", "/api/v1/cooperative/members/", {"customer_id": seller.id}).status_code == 403
    _login(client, "admin")
    response = _json(client, "post", "/api/v1/cooperative/members/", {"customer_id": seller.id,
                                                                     "admission_resolution": RESOLUTION})
    assert response.status_code == 201, response.content
    created = response.json()
    assert (created["number"], created["status"], created["admission_date"]) == (1, "active", TODAY.isoformat())
    bad = _json(client, "post", f"/api/v1/cooperative/members/{created['id']}/shares/", {"kind": "subscription"})
    assert bad.status_code == 400 and bad.json()["code"] == "invalid_value"
    shares = _json(client, "post", f"/api/v1/cooperative/members/{created['id']}/shares/", {"kind": "subscription",
                                                                                         "amount": "250.00"})
    assert shares.status_code == 201 and shares.json()["shares"]["subscribed"] == "250.00"
    exited = _json(client, "post", f"/api/v1/cooperative/members/{created['id']}/exit/", {"status": "withdrawn",
                                                                                       "exit_cause": "Recesso",
                                                                                       "exit_resolution": "Delibera n. 2"})
    assert exited.status_code == 200 and exited.json()["status"] == "withdrawn"
    assert client.get("/api/v1/cooperative/members/?status=withdrawn").json()["count"] == 1


def test_the_settlement_through_the_api(client):
    policy(member_invoice_mode="member_issues")
    joined = member()
    intake = contribution(joined, "2000.000")
    _login(client, "admin")
    created = _json(client, "post", "/api/v1/cooperative/plans/", {"pools": [{"method": "per_kg_olives",
                                                                            "unit_price": "1.4000"}]})
    assert created.status_code == 201, created.content
    plan_id = created.json()["id"]
    computed = _json(client, "post", f"/api/v1/cooperative/plans/{plan_id}/compute/").json()
    assert computed["members"][0]["value"] == "2800.00" and computed["lines"][0]["intake_id"] == intake.id
    over = _json(client, "post", "/api/v1/cooperative/advances/", {"member_id": joined.id, "amount": "2240.01"})
    assert over.status_code == 409 and over.json()["code"] == "confirmation_required"
    ok = _json(client, "post", "/api/v1/cooperative/advances/", {"member_id": joined.id, "amount": "2000.00"})
    assert ok.status_code == 201 and ok.json()["payable"]["residual"] == "2000.00"
    paid = _json(client, "post", f"/api/v1/cooperative/settlements/{ok.json()['id']}/pay/", {"method": "bank_transfer"})
    assert paid.status_code == 201, paid.content
    assert paid.json()["payable"]["state"] == "settled"
    approved = _json(client, "post", f"/api/v1/cooperative/plans/{plan_id}/approve/")
    assert approved.status_code == 200 and approved.json()["status"] == "approved"
    balances = client.get("/api/v1/cooperative/settlements/?kind=balance").json()["results"]
    assert [(row["kind"], row["amount"]) for row in balances] == [("balance", "800.00")]
    contributions = client.get("/api/v1/cooperative/contributions/").json()["results"]
    assert contributions[0]["settled_value"] == "2800.00" and contributions[0]["member"]["number"] == joined.number
    prevalence = client.get("/api/v1/cooperative/prevalence/").json()
    assert prevalence["kg_ratio_percent"] == "100.0"
    _login(client, "office")
    assert _json(client, "post", "/api/v1/cooperative/advances/", {"member_id": joined.id, "amount": "1"}).status_code == 403


# --- C-10: the legal references follow the date -------------------------------------------------------------------


def test_c10_the_references_of_the_invoice_on_behalf_and_of_the_ristorni_follow_the_date():
    assert tables.legal_reference(tables.COOP_INVOICE_ON_BEHALF, date(2026, 12, 31)) == "art. 34, c. 7, DPR 633/72"
    assert tables.legal_reference(tables.COOP_INVOICE_ON_BEHALF, date(2027, 1, 2)) == "art. 133, c. 6, D.Lgs. 10/2026"
    assert cooperative_settlement.legal_note(date(2026, 12, 31)) == "art. 12 DPR 601/1973"
    assert cooperative_settlement.legal_note(date(2027, 1, 2)) == "art. 266 D.Lgs. 117/2026"
    compensation(OLIVES_RATE, "6.40")
    joined = member()
    contribution(joined, "2000.000")
    plan()
    _payment, warnings = _pay(advance(joined, "1000.00"), "1000.00")
    draft = EInvoice.objects.get(pk=warnings[0]["einvoice_id"])
    assert "per conto del socio conferente (art. 34, c. 7, DPR 633/72)" in " ".join(issue._causale(draft, date(2026, 12, 31)))
    assert "(art. 133, c. 6, D.Lgs. 10/2026)" in " ".join(issue._causale(draft, date(2027, 1, 2)))


def test_the_withholding_row_from_2021_names_the_qualified_participations_too():
    notes = importlib.import_module("oilmill.migrations.0136_coop_withholding_qualified_notes")
    row = RegulatoryThreshold.objects.get(code="COOP_RISTORNO_WITHHOLDING_PERCENT", valid_from=date(2021, 1, 1))
    seeded = FIX_SEED.ROW["notes"]
    RegulatoryThreshold.objects.filter(pk=row.pk).update(notes=seeded)
    notes.forwards(django_apps, None)
    row.refresh_from_db()
    assert "esclusi gli imprenditori dell'art. 65 c. 1 TUIR e i titolari di partecipazioni qualificate (art. 67 c. 1 " \
           "lett. c TUIR)" in row.notes
    notes.backwards(django_apps, None)
    row.refresh_from_db()
    assert row.notes == seeded
    # notes edited by hand are left alone
    RegulatoryThreshold.objects.filter(pk=row.pk).update(notes="Note del commercialista")
    notes.forwards(django_apps, None)
    assert RegulatoryThreshold.objects.get(pk=row.pk).notes == "Note del commercialista"


def test_the_member_invoice_passes_the_checks_of_the_generation_for_a_non_exempt_member():
    compensation(OLIVES_RATE, "6.40")
    special = member(regime="agri_special")
    contribution(special, "1000.000")
    plan()
    _payment, warnings = _pay(advance(special, "500.00"), "500.00")
    # the cooperative's regime not stated: the compensation rate, with its warning (domain review A-1)
    assert warnings[0]["code"] == "cooperative_vat_regime_unknown"
    draft = EInvoice.objects.get(pk=next(w["einvoice_id"] for w in warnings if w["code"] == "member_invoice_draft"))
    codes = {error["code"] for error in issue.checks(draft)["errors"]}
    assert "self_invoice_not_exempt" not in codes and "compensation_rate_missing" not in codes


def test_the_policy_section_of_the_cooperative_keeps_its_values_in_order(client):
    _login(client, "admin")
    wrong = _json(client, "patch", "/api/v1/admin-policy/cooperative/", {"share_value_min": "100.00", "share_value_max": "50.00"})
    assert wrong.status_code == 400 and "share_value_min" in wrong.json()["errors"]
    saved = _json(client, "patch", "/api/v1/admin-policy/cooperative/", {"advance_max_ratio": "0.70"})
    assert saved.status_code == 200 and AdminPolicy.get_current().advance_max_ratio == D("0.70")
    _login(client, "office")
    assert _json(client, "patch", "/api/v1/admin-policy/cooperative/", {"advance_max_ratio": "0.60"}).status_code == 403


def test_the_development_wipe_removes_the_cooperatives_rows_children_first(client, settings):
    settings.ENABLE_DEBUG_ENDPOINTS = True
    compensation(OLIVES_RATE, "6.40")
    joined = member()
    _milled(joined, acidity="0.30")
    cooperative.record_share_movement(joined.id, {"kind": "subscription", "amount": "100.00"}, actor=admin())
    cooperative.save_commitment({"member_id": joined.id, "expected_kg": "100"}, actor=admin())
    cooperative.attach_member_document(joined.id, "application", SimpleUploadedFile("domanda.pdf", b"%PDF-1.4 x"), actor=admin())
    created = plan([{"method": "per_quality", "unit_price": "8.0000", "quality_grid": GRID}])
    _pay(advance(joined, "500.00"), "500.00")  # a draft on the member's behalf names the allocation
    approved, _w = cooperative_settlement.approve_plan(created.id, {}, actor=admin())
    cooperative_settlement.create_adjustment(approved.id, {"pools": [
        {"method": "per_quality", "unit_price": "9.0000", "quality_grid": GRID}]}, actor=admin())
    ristorno = cooperative_settlement.create_ristorno({"resolution_date": TODAY.isoformat(), "resolution_ref": "Assemblea",
                                                       "total_amount": "100.00", "basis": "kg", "capital_percent": "50"},
                                                      actor=admin())
    cooperative_settlement.allocate_ristorno(ristorno.id, {}, actor=admin())
    cooperative_settlement.approve_ristorno(ristorno.id, {}, actor=admin())
    client.force_login(UserFactory(role="superuser"))
    assert client.post("/api/v1/debug/reset-production-clean/").status_code == 200
    from oilmill import models

    for name in ("Member", "MemberShareMovement", "MemberCommitment", "SettlementPlan", "SettlementPool", "SettlementLine",
                 "MemberSettlement", "Ristorno", "RistornoAllocation", "SupplierPaymentAllocation", "EInvoice", "OliveIntake",
                 "Customer"):
        assert not getattr(models, name).objects.exists(), name
    assert models.EInvoiceSeries.objects.filter(code="AS").exists()  # the series are configuration


def test_the_cooperatives_refusals_are_the_purchases_errors_the_views_answer():
    refused = CooperativeError(409, "not_a_member", "Non socio.", customer_id=3)
    assert isinstance(refused, PurchaseError)
    assert refused.as_dict() == {"detail": "Non socio.", "code": "not_a_member", "customer_id": 3}


def _codes(warnings):
    return [warning["code"] for warning in warnings]


VOID = {"reason": "Pesata registrata per errore"}


# --- a contribution valued stays, an adjustment takes back a voided one ------------------------------------


def test_a_contribution_with_live_advances_or_in_an_approved_plan_is_never_voided():
    policy(member_invoice_mode="member_issues")
    joined = member()
    intake = contribution(joined, "1000.000")
    plan()
    settlement = advance(joined, "500.00")
    refused = _refused(purchases.void_intake, intake.id, VOID, actor=office())
    assert (refused.status, refused.code, refused.extra["settlement_ids"]) == (409, "intake_settled", [settlement.id])
    # only the advances hold it: the detail says what to do
    assert str(refused) == "Il socio ha acconti nella campagna: stornali prima, poi storna il conferimento."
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
    assert str(refused) == "Il conferimento è in un piano di liquidazione approvato: non si storna più."


def test_a_member_with_advances_and_no_line_gets_its_balance():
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


def test_an_adjustment_takes_back_the_value_of_a_contribution_voided_since():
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


# --- the customers read again under their locks --------------------------------------------------------------


def test_a_member_come_in_between_the_read_and_the_locks_is_a_409_to_retry(monkeypatch):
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


def test_a_ristorno_allocated_again_between_the_read_and_the_locks_is_a_409_to_retry(monkeypatch):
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


# --- the payments and the settled values --------------------------------------------------------------------------


def test_the_void_of_a_payment_whose_invoice_is_generated_is_a_409_never_a_500(monkeypatch):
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


def test_the_settled_value_of_a_contribution_is_the_settlements(client):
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


# --- the rate of the invoice on the member's behalf ---------------------------------------


def test_the_compensation_rate_follows_the_cooperatives_vat_regime():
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


def test_the_exempt_members_causale_cites_c6_too():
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


# --- the ristorni of the services and to capital ------------------------------------------------------------------


def _services_ristorno(joined, total="50.00"):
    from oilmill.tests.einvoice_helpers import closed_partita

    closed_partita(joined.customer, nets=("1000.000",), price="0.2000")
    ristorno = cooperative_settlement.create_ristorno({"resolution_date": TODAY.isoformat(), "resolution_ref": "Assemblea",
                                                       "total_amount": total, "basis": "services"}, actor=admin())
    cooperative_settlement.allocate_ristorno(ristorno.id, {}, actor=admin())
    return ristorno


def test_a_ristorno_of_the_services_never_makes_an_invoice_on_the_members_behalf():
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


def test_a_payment_of_the_goods_and_of_a_ristorno_of_the_services_is_split_by_nature(client):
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


def test_a_ristorno_to_capital_warns_of_its_vat():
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


def test_the_deduction_note_follows_the_financial_year_not_the_resolution(client):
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


# --- an advance without a full estimate -------------------------------------------------------------------


def test_an_advance_without_a_plan_asks_a_confirmation_one_on_part_of_the_contributions_is_estimated_on_it():
    policy(member_invoice_mode="member_issues")
    joined = member()
    contribution(joined, "1000.000")
    refused = _refused(advance, joined, "100.00")
    assert (refused.code, refused.extra["warnings"][0]["code"]) == ("confirmation_required", "advance_without_estimate")
    confirmed = advance(joined, "100.00", acknowledge=["advance_without_estimate"], reason=REASON)
    assert (confirmed.plan_id, confirmed.estimate_value, confirmed.acknowledged) == (None, None, ["advance_without_estimate"])
    # a plan that values one contribution of two (per yield: the second is not milled)
    from oilmill.tests.own_account_helpers import mill, own_partita, tank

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


# --- the member's invoice of every payment ----------------------------------------------------------------


def test_member_invoice_missing_names_every_payment_without_its_invoice():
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


def test_a_members_invoice_is_linked_once_and_to_a_payment_of_its_total():
    policy(member_invoice_mode="member_issues")
    joined = member(regime="ordinary")
    contribution(joined, "1000.000")
    plan()
    settlement = advance(joined, "500.00")
    first, _w = _pay(settlement, "100.00")
    second, _w = _pay(settlement, "100.00")

    def invoice(number, total):
        document, _warnings = purchases.record_purchase_document(
            {"supplier_id": joined.customer_id, "number": number, "issued_on": TODAY.isoformat(), "taxable_amount": total,
             "vat_amount": "0.00", "total_amount": total}, actor=admin())
        return document

    document = invoice("1/2026", "100.00")
    cooperative_settlement.link_member_invoice(settlement.id, {"document_id": document.id, "supplier_payment_id": first.id},
                                               actor=admin())
    taken = _refused(cooperative_settlement.link_member_invoice, settlement.id,
                     {"document_id": document.id, "supplier_payment_id": second.id}, actor=admin())
    assert (taken.status, taken.code, taken.extra["supplier_payment_ids"]) == (409, "member_invoice_in_use", [first.id])
    other = invoice("2/2026", "120.00")
    wrong = _refused(cooperative_settlement.link_member_invoice, settlement.id,
                     {"document_id": other.id, "supplier_payment_id": second.id}, actor=admin())
    assert (wrong.status, wrong.code, wrong.extra["total_amount"], wrong.extra["expected_amount"]) == (
        409, "member_invoice_total_mismatch", "120.00", "100.00")
    assert not SupplierPaymentAllocation.objects.filter(payment=second, member_document__isnull=False).exists()


def test_a_members_document_names_its_live_payments_to_the_settlements_holders_and_its_queries_never_grow(
        client, django_assert_max_num_queries):
    policy(member_invoice_mode="member_issues")
    joined = member(regime="ordinary")
    contribution(joined, "1000.000")
    plan()
    settlement = advance(joined, "900.00")
    payments, documents = [], []

    def linked(number):
        payment, _w = _pay(settlement, "100.00")
        document, _w = purchases.record_purchase_document(
            {"supplier_id": joined.customer_id, "number": number, "issued_on": TODAY.isoformat(), "taxable_amount": "100.00",
             "vat_amount": "0.00", "total_amount": "100.00"}, actor=admin())
        cooperative_settlement.link_member_invoice(settlement.id, {"document_id": document.id, "supplier_payment_id": payment.id},
                                                   actor=admin())
        payments.append(payment.id)
        documents.append(document.id)

    url = f"/api/v1/purchases/documents/?supplier_id={joined.customer_id}"
    _login(client, "admin")
    linked("1/2026")
    with CaptureQueriesContext(connection) as one:
        body = client.get(url).json()
    budget = len(one)  # now: the next request empties the log of the queries (request_started)
    assert [(row["id"], row["member_payment_ids"]) for row in body["results"]] == [(documents[0], [payments[0]])]
    for number in ("2/2026", "3/2026", "4/2026"):
        linked(number)
    purchases.void_supplier_payment(payments[1], {"void_kind": "entry_error", "reason": "Errore"}, actor=admin())

    with django_assert_max_num_queries(budget):
        body = client.get(url).json()

    assert {row["id"]: row["member_payment_ids"] for row in body["results"]} == {
        documents[0]: [payments[0]], documents[1]: [], documents[2]: [payments[2]], documents[3]: [payments[3]]}
    detail = client.get(f"/api/v1/purchases/documents/{documents[2]}/").json()
    assert detail["member_payment_ids"] == [payments[2]]
    # the payments of a member's settlement are the settlement's holders' (cooperative.settlement)
    _login(client, "office")
    assert {row["member_payment_ids"] == [] for row in client.get(url).json()["results"]} == {True}


# --- the investor and the delivery a member's weighing will get ---------------------------------------


def test_an_investor_contributing_warns():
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


# --- the prevalence by financial year -----------------------------------------------------------------------------


def test_the_prevalence_counts_the_own_production_and_warns_only_with_kg_and_value_below():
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


def test_the_services_exchange_and_the_weighted_mean():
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
