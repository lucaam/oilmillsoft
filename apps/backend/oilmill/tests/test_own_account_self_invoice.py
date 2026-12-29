"""The domain fix of wave H, the own account (the esperto-frantoio's review of wave H):

- M-6: the self-invoice of a purchase from an exempt producer (art. 34 c. 6, TU art. 133 c. 5) warns
  ``self_invoice_late`` after the 12 days of art. 21 from the earliest of the delivery and a payment before
  it, never a block;
- M-5: the policy ``bulk_sale_unclassified`` takes ``block`` only (its migration maps a ``confirm``), and
  the policy panel's PATCH refuses ``confirm``;
- the migrations 0131-0133 forward and back (the units, the reseed, the policy)."""

import importlib
import json
from datetime import timedelta
from decimal import Decimal

import pytest
from django.db import connection
from django.db.migrations.executor import MigrationExecutor
from django.utils import timezone

from oilmill.models import AdminPolicy, SupplierPaymentAllocation
from oilmill.services import purchases
from oilmill.services.einvoicing import drafts, issue
from oilmill.tests.factories import UserFactory
from oilmill.tests.own_account_helpers import compensation, intake_of, office, own_weighing, setup, supplier

pytestmark = pytest.mark.django_db
D = Decimal
POLICY = "/api/v1/admin-policy/own_account/"


@pytest.fixture(autouse=True)
def _setup(monkeypatch):
    setup(monkeypatch)


def _approved(seller, kg="1250.000", price="0.8000"):
    from datetime import date

    purchases.create_contract({"counterparty_id": seller.id, "subject": "olives", "price_mode": "per_kg_olives",
                               "start_date": date(2026, 9, 1).isoformat(), "end_date": date(2027, 8, 31).isoformat(),
                               "signed_on": "2026-08-30", "prices": [{"unit_price": price}]}, actor=UserFactory(role="admin"))
    intake = intake_of(own_weighing(seller, kg))
    purchases.price_intake(intake.id, {}, actor=office())
    return purchases.approve_intake(intake.id, actor=UserFactory(role="admin"))


def test_m6_the_self_invoice_of_a_purchase_is_late_after_twelve_days_from_the_delivery_or_a_payment():
    seller = supplier(regime="agri_exempt")
    intake = _approved(seller)
    compensation("AGRI_COMPENSATION_OLIVES", "6.40")
    einvoice, _warnings = drafts.create({"source": "purchase", "intake_ids": [intake.id]}, actor=UserFactory(role="admin"))
    delivered = timezone.localtime(intake.received_at).date()
    assert issue.purchase_term_start(einvoice) == delivered

    def late(day):
        return [warning for warning in issue.checks(einvoice, today=day)["warnings"] if warning["code"] == "self_invoice_late"]

    assert late(delivered + timedelta(days=12)) == []
    (warning,) = late(delivered + timedelta(days=13))
    assert (warning["days"], warning["term_days"], warning["effettuazione"], warning["severity"]) == (
        13, 12, delivered.isoformat(), "warning")
    errors = issue.checks(einvoice, today=delivered + timedelta(days=13))["errors"]
    assert "self_invoice_late" not in {error["code"] for error in errors}  # never a block
    # a payment before the delivery effects the operation (art. 6 c. 4): the term runs from it
    payment, _warnings = purchases.record_supplier_payment(
        {"supplier_id": seller.id, "amount": "100.00", "method": "bank_transfer", "auto_allocate": False,
         "paid_on": (delivered - timedelta(days=3)).isoformat()}, actor=office())
    SupplierPaymentAllocation.objects.create(payment=payment, intake=intake, amount=D("100.00"))
    assert issue.purchase_term_start(einvoice) == delivered - timedelta(days=3)
    assert late(delivered + timedelta(days=10))[0]["effettuazione"] == (delivered - timedelta(days=3)).isoformat()
    # a voided payment does not count
    type(payment).objects.filter(pk=payment.pk).update(voided_at=timezone.now(), void_reason="Pagamento registrato per errore",
                                                       void_kind="error")
    assert issue.purchase_term_start(einvoice) == delivered
    # the molenda's self-invoice is not a purchase
    einvoice.source = "self_invoice"
    assert issue.purchase_term_start(einvoice) is None


def test_m5_the_own_account_policy_refuses_the_confirmation_of_the_pending_oil(client):
    client.force_login(UserFactory(role="admin"))
    refused = client.patch(POLICY, json.dumps({"bulk_sale_unclassified": "confirm"}), content_type="application/json")
    assert refused.status_code == 400 and "bulk_sale_unclassified" in refused.json()["errors"]
    assert client.patch(POLICY, json.dumps({"bulk_sale_unclassified": "block"}), content_type="application/json").status_code == 200
    assert [value for value, _label in AdminPolicy._meta.get_field("bulk_sale_unclassified").choices] == ["block"]


SCHEMA = "0131_hfd_schema"
DATA = "0132_hfd_bulk_sale_unclassified_block"
RESEED = "0133_hfd_reseed_codes_references"


@pytest.mark.django_db(transaction=True)
def test_the_hfd_migrations_go_back_and_forward():
    reseed = importlib.import_module(f"oilmill.migrations.{RESEED}")
    executor = MigrationExecutor(connection)
    leaf = executor.loader.graph.leaf_nodes("oilmill")
    try:
        # back to before the fix, a policy with "confirm" and the codes of 0111
        executor.migrate([("oilmill", "0130_whp_fix_payment_allocation_bulk_sale")])
        apps = executor.loader.project_state([("oilmill", "0130_whp_fix_payment_allocation_bulk_sale")]).apps
        apps.get_model("oilmill", "AdminPolicy").objects.update_or_create(pk=1, defaults={"bulk_sale_unclassified": "confirm"})
        own = importlib.import_module("oilmill.migrations.0111_h0_seed_own_account_codes")
        own.seed_codes(apps, None)
        code = apps.get_model("oilmill", "SianOperationCode")
        assert code.objects.get(code="S1", valid_from="2014-01-01").unit == "kg"
        # forward: the policy blocks, the codes take the units and the words of the guide
        executor = MigrationExecutor(connection)
        executor.migrate([("oilmill", RESEED)])
        apps = executor.loader.project_state([("oilmill", RESEED)]).apps
        assert apps.get_model("oilmill", "AdminPolicy").objects.get(pk=1).bulk_sale_unclassified == "block"
        code = apps.get_model("oilmill", "SianOperationCode")
        s1 = code.objects.get(code="S1", valid_from="2014-01-01")
        assert (s1.unit, s1.description) == ("kg_or_l", reseed.CODES["S1"][0])
        assert code.objects.get(code="A16", valid_from="2014-01-01").description == "Cambio origine/qualifica olive"
        # a code a superuser verified is left alone
        code.objects.filter(code="S2", valid_from="2014-01-01").update(verified=True, unit="kg", description="Verificato")
        reseed.reseed(apps, None)
        assert code.objects.get(code="S2", valid_from="2014-01-01").description == "Verificato"
        code.objects.filter(code="S2", valid_from="2014-01-01").update(verified=False)
        reseed.reseed(apps, None)
        # back: the units and the words of 0111 come back, the 4 characters of the unit fit again
        executor = MigrationExecutor(connection)
        executor.migrate([("oilmill", "0130_whp_fix_payment_allocation_bulk_sale")])
        apps = executor.loader.project_state([("oilmill", "0130_whp_fix_payment_allocation_bulk_sale")]).apps
        code = apps.get_model("oilmill", "SianOperationCode")
        s1 = code.objects.get(code="S1", valid_from="2014-01-01")
        assert (s1.unit, s1.description) == ("kg", "Vendita di olio sfuso a ditta italiana")
        reference = apps.get_model("oilmill", "TaxLegalReference").objects.filter(concept="agri_exemption", valid_from="2027-01-01").first()
        assert reference is None or (reference.verified, reference.source_url) == (False, "")
    finally:
        executor = MigrationExecutor(connection)
        executor.migrate(leaf)
    assert [value for value, _label in AdminPolicy._meta.get_field("bulk_sale_unclassified").choices] == ["block"]
