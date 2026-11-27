"""WH-C fix round under concurrency (code review A1, A3, B5; docs/specs/amministrazione-sian-pacchetti.md §1.4).

- A3: the refresh of a member's draft locked the e-invoice and then the payment, the void of the payment the
  customer, the payment and then the e-invoice: the two went in deadlock. Now the refresh only reads the
  payment and the void locks the payment's e-invoices first, as their generation does (the draft's row, then
  the customer); the void against the generation went in deadlock too (B5).
- B5: the draft on the member's behalf created inside the payment's transaction, against the plan's approval.
- A1: a contribution voided while its plan is approved: one of the two, never a balance without it.

On the code before the fix the two tests of A3/B5 end in a deadlock (Postgres aborts one of the two:
``result["errors"]``), whatever the order: the void's marker is ``on_payment_voided``'s start (the customer
and the payment held), the refresh's and the generation's first lock is the draft's row."""

from datetime import timedelta
from decimal import Decimal

import pytest

from oilmill.models import Customer, EInvoice, MemberSettlement, OliveIntake, SupplierPayment
from oilmill.services import cooperative_settlement, credits, purchases
from oilmill.services.einvoicing import drafts, issue
from oilmill.services.einvoicing.common import EInvoiceError
from oilmill.services.purchases import PurchaseError
from oilmill.services.weighings import LifecycleError
from oilmill.tests import einvoice_helpers
from oilmill.tests.lock_helpers import interleave
from oilmill.tests.whc_helpers import NOW, admin, advance, contribution, member, plan, setup
from oilmill.tests.whp_helpers import compensation, policy, supplier

D = Decimal
REFUSALS = (PurchaseError, LifecycleError, credits.CreditError, EInvoiceError)
OLIVES_RATE = "AGRI_COMPENSATION_OLIVES"


@pytest.fixture
def cooperative_issues(monkeypatch):
    """The invoice on the member's behalf at each payment: the series and code tables of the e-invoices (a
    transactional test starts from a flushed database), the mill's fiscal data, the compensation rate."""
    setup(monkeypatch)
    einvoice_helpers.reseed()
    einvoice_helpers.configure_mill()
    compensation(OLIVES_RATE, "6.40")
    policy(member_invoice_mode="cooperative_issues")


def _member_with_invoice_data():
    """An exempt member the invoice on its behalf can be generated for (the seller of the file)."""
    customer = supplier(first_name="Giuseppe", last_name="Verdi", full_name="Giuseppe Verdi",
                        vat_number=einvoice_helpers.PRODUCER_VAT, fiscal_regime_code="RF01", address="Via degli Ulivi 3",
                        postal_code="70100", city="Bari", province="BA", customer_type=1,
                        regime=Customer.VAT_REGIME_AGRI_EXEMPT)
    return member(customer)


def _paid_with_draft():
    joined = _member_with_invoice_data()
    contribution(joined, "2000.000", when=NOW - timedelta(hours=2))
    plan()
    settlement = advance(joined, "1000.00")
    payment, warnings = cooperative_settlement.pay_settlement(settlement.id, {"method": "bank_transfer"}, actor=admin())
    draft_id = next(warning["einvoice_id"] for warning in warnings if warning["code"] == "member_invoice_draft")
    return payment, draft_id


class VoidMarker:
    """The void's point: the start of ``on_payment_voided``, the customer and the payment held."""

    @staticmethod
    def held():
        return None


def _marked_void(monkeypatch):
    marker = VoidMarker
    original = cooperative_settlement.on_payment_voided

    def on_payment_voided(payment, **kwargs):
        marker.held()
        return original(payment, **kwargs)

    monkeypatch.setattr(cooperative_settlement, "on_payment_voided", on_payment_voided)
    return marker


VOID = {"void_kind": "entry_error", "reason": "Pagamento registrato per errore"}


@pytest.mark.django_db(transaction=True)
@pytest.mark.parametrize("first", ["refresh", "void"])
def test_a_draft_refreshed_while_its_payment_is_voided_never_deadlocks(monkeypatch, cooperative_issues, first):
    payment, draft_id = _paid_with_draft()
    marker = _marked_void(monkeypatch)
    user = admin()
    refresh = ("refresh", lambda: drafts.refresh(draft_id, actor=user), [(drafts, "locked")])
    void = ("void", lambda: purchases.void_supplier_payment(payment.id, VOID, actor=user), [(marker, "held")])
    leader, follower = (refresh, void) if first == "refresh" else (void, refresh)
    result = interleave(monkeypatch, leader, follower, refusals=REFUSALS)
    assert result["errors"] == [] and result["overlap"] == "follower_waiting"
    # the refresh first: the void then deletes the refreshed draft; the void first: the draft is gone
    assert result["outcomes"] == ({"refresh": "ok", "void": "ok"} if first == "refresh" else {"void": "ok", "refresh": "not_found"})
    assert SupplierPayment.objects.get(pk=payment.id).voided_at is not None
    assert not EInvoice.objects.filter(pk=draft_id).exists()


@pytest.mark.django_db(transaction=True)
@pytest.mark.parametrize("first", ["generate", "void"])
def test_a_payment_voided_while_its_invoice_is_generated_never_deadlocks(monkeypatch, cooperative_issues, first):
    payment, draft_id = _paid_with_draft()
    user = admin()
    generation = ("generate", lambda: issue.generate(draft_id, actor=user), [(drafts, "locked")])
    void = ("void", lambda: purchases.void_supplier_payment(payment.id, VOID, actor=user), [(credits, "lock_customer")])
    leader, follower = (generation, void) if first == "generate" else (void, generation)
    result = interleave(monkeypatch, leader, follower, refusals=REFUSALS)
    assert result["errors"] == [] and result["overlap"] == "follower_waiting"
    if first == "generate":
        # generated first: the void refuses (a credit note first), the payment stays
        assert result["outcomes"] == {"generate": "ok", "void": "payment_invoiced"}
        assert EInvoice.objects.get(pk=draft_id).status == EInvoice.STATUS_GENERATED
        assert SupplierPayment.objects.get(pk=payment.id).voided_at is None
    else:
        assert result["outcomes"] == {"void": "ok", "generate": "not_found"}
        assert not EInvoice.objects.filter(pk=draft_id).exists()


@pytest.mark.django_db(transaction=True)
@pytest.mark.parametrize("first", ["approval", "payment"])
def test_a_plan_approved_while_its_member_is_paid_with_the_invoice_on_its_behalf(monkeypatch, cooperative_issues, first):
    joined, other = _member_with_invoice_data(), member()
    contribution(joined, "2000.000")
    contribution(other, "1000.000")
    created = plan()
    settlement = advance(joined, "1000.00")
    user = admin()
    approval = ("approval", lambda: cooperative_settlement.approve_plan(created.id, {}, actor=user), [(credits, "lock_customer")])
    payment = ("payment", lambda: cooperative_settlement.pay_settlement(settlement.id, {"method": "bank_transfer"}, actor=user),
               [(credits, "lock_customer")])
    leader, follower = (approval, payment) if first == "approval" else (payment, approval)
    result = interleave(monkeypatch, leader, follower, refusals=REFUSALS)
    assert result["errors"] == [] and result["overlap"] == "follower_waiting"
    assert result["outcomes"] == {"approval": "ok", "payment": "ok"}
    balances = {row.member_id: row.amount for row in MemberSettlement.objects.filter(kind="balance")}
    assert balances == {joined.id: D("1800.00"), other.id: D("1400.00")}
    # the draft created inside the payment's transaction: it totals the payment, VAT included
    draft = EInvoice.objects.get(source=EInvoice.SOURCE_MEMBER_SETTLEMENT)
    assert (draft.total_amount, draft.taxable_amount) == (D("1064.00"), D("1000.00"))
    assert cooperative_settlement.member_payable(MemberSettlement.objects.get(pk=settlement.id))["state"] == "settled"


@pytest.mark.django_db(transaction=True)
@pytest.mark.parametrize("first", ["void", "approval"])
def test_a_contribution_voided_while_its_plan_is_approved_is_one_or_the_other(monkeypatch, first):
    setup(monkeypatch)
    policy(member_invoice_mode="member_issues")
    joined, other = member(), member()
    intake = contribution(joined, "1000.000")
    contribution(other, "1000.000")
    created = plan()
    user = admin()
    approval = ("approval", lambda: cooperative_settlement.approve_plan(created.id, {}, actor=user), [(credits, "lock_customer")])
    void = ("void", lambda: purchases.void_intake(intake.id, {"reason": "Pesata registrata per errore"}, actor=user),
            [(credits, "lock_customer")])
    leader, follower = (void, approval) if first == "void" else (approval, void)
    result = interleave(monkeypatch, leader, follower, refusals=REFUSALS)
    assert result["errors"] == []
    if first == "void":
        assert result["outcomes"] == {"void": "ok", "approval": "ok"}
        assert OliveIntake.objects.get(pk=intake.id).voided_at is not None
        assert set(MemberSettlement.objects.filter(kind="balance").values_list("member_id", flat=True)) == {other.id}
    else:
        assert result["outcomes"] == {"approval": "ok", "void": "intake_settled"}
        assert OliveIntake.objects.get(pk=intake.id).voided_at is None
        assert set(MemberSettlement.objects.filter(kind="balance").values_list("member_id", flat=True)) == {joined.id, other.id}
