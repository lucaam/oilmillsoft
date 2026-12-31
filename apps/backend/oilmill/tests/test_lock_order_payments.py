"""The lock orders of the final review of the wave G fix round (docs/specs/amministrazione-sian-
pacchetti.md §1.4). The foreign keys are deferred: a transaction that writes a row citing another
row takes that row FOR KEY SHARE at its COMMIT, so a path that holds other rows and writes such a
row locks the cited row first, or locks it in a mode the KEY SHARE never waits for. Every race is a
forced interleaving (oilmill.tests.lock_helpers.interleave): before the fix the two paths held
opposite rows and Postgres aborted one of them (DeadlockDetected).

1. The pomace (MEDIO 1): ``set_ownership`` held the partita FOR UPDATE and then waited for the
   ledger, while a customer return held the ledger and took the partita FOR KEY SHARE at its
   commit (its movement cites it). Now ``set_ownership`` takes the ledger first, and the return
   reads the owner again under the ledger.
2. The customer (MEDIO 2): ``credits.record_payment`` held the customer FOR UPDATE and then waited
   for its credits, while the e-invoice's generation and the RT void held those credits (and
   payments) and took the customer FOR KEY SHARE at their commit (their FiscalDocument cites it).
   Now the customer is locked first by all of them, FOR NO KEY UPDATE: it serialises them, and the
   KEY SHARE of the paths that hold a partita or a credit and write a row citing the customer (the
   pickup's credit, a new document of a payment) never waits for it. The last test is why: with
   the customer FOR UPDATE the generation deadlocks against the pickup of its own partita, and so
   it does when the queue's lock of the partita joins its customer (``queue._ticket_for_update``
   locked both FOR UPDATE until this round, at the partita's place in the order).
3. The by-product sale (review of f3bc569, MEDIO): ``byproducts.record_sale`` held the customer
   FOR UPDATE and then waited for the existing fiscal document, while ``credits.void_document``
   held that document and opened a reconciliation item citing the customer (FOR KEY SHARE at its
   commit). Now the sale takes the customer with ``credits.lock_customer`` too.
4. The partita: ``link_credit``, ``create_document`` and a payment with its document held the credits
   and wrote rows citing the partita (the link, the reconciliation items: FOR KEY SHARE at their
   commit), while the queue and the molenda hold the partita FOR UPDATE and then wait for its
   credit. Now they take the partite of their credits first, FOR NO KEY UPDATE.
"""

import importlib
from datetime import timedelta
from decimal import Decimal

import pytest
from django.apps import apps as django_apps
from django.db import connection
from django.utils import timezone

from oilmill.models import (
    AdminPolicy,
    ByProductSale,
    EInvoice,
    FiscalDocument,
    FiscalDocumentCredit,
    PartitaCredit,
    Payment,
    PomaceMovement,
    QueueTicket,
    ReconciliationItem,
    UserProfile,
)
from oilmill.services import byproducts, credits, pomace, pricing, reconciliation
from oilmill.services import queue as queue_service
from oilmill.services.einvoicing import issue, rt
from oilmill.services.einvoicing.common import EInvoiceError
from oilmill.tests import einvoice_helpers as eh
from oilmill.tests import pomace_helpers as wh
from oilmill.tests.credit_helpers import collected_partita
from oilmill.tests.factories import (
    ByProductFactory,
    ByProductMovementFactory,
    FiscalDocumentFactory,
    PaymentFactory,
    PriceListFactory,
    PriceListItemFactory,
    UserFactory,
)
from oilmill.tests.lock_helpers import interleave

D = Decimal
PM = PomaceMovement
R = UserProfile
THRESHOLDS = importlib.import_module("oilmill.migrations.0061_e0_seed_thresholds")
NO_BROADBAND = importlib.import_module("oilmill.migrations.0072_seed_sian_reg_days_no_broadband")
VAT_SEED = importlib.import_module("oilmill.migrations.0077_fiscal_review_seed_vat_rate")
CODES = importlib.import_module("oilmill.migrations.0082_adm4_seed_operation_codes")
CODE_O0 = importlib.import_module("oilmill.migrations.0085_sian_fix_seed_code_o0")


# --- 1. the pomace: the owner of a partita against a customer return ------------------------------

# the first lock of each path: the ledger now; before the fix set_ownership took the partita first
POMACE_LOCKS = ((pomace, "lock_ledger"), (pomace, "_lock_partita"))


@pytest.mark.django_db(transaction=True)
@pytest.mark.parametrize("first", ["ownership", "return"])
def test_the_owner_of_the_pomace_changed_while_the_customer_takes_it_never_deadlocks(monkeypatch, first):
    """The customer keeps the pomace of its partita (400.00 kg); the office gives it back to the
    mill while the customer takes 100.00 kg of it. Whichever comes first wins; the other one is
    refused with its 409 once the first committed, never a deadlock."""
    wh.setup(monkeypatch)
    customer = wh.sian_helpers.producer()
    ticket, _batch = wh.complete(customer=customer)
    office = wh.user(R.ROLE_OFFICE)
    pomace.set_ownership(ticket.id, True, actor=office)  # the ledger's row exists from here on
    assert pomace.book_stock(customer.id) == D("400.00")
    ownership = ("ownership", lambda: pomace.set_ownership(ticket.id, False, actor=office), POMACE_LOCKS)
    taken = ("return", lambda: pomace.record_customer_return({"ticket_id": ticket.id, "kg": "100.00"}, actor=office),
             POMACE_LOCKS)
    leader, follower = (ownership, taken) if first == "ownership" else (taken, ownership)
    result = interleave(monkeypatch, leader, follower, refusals=(pomace.PomaceError,))
    assert not result["errors"], result
    assert result["overlap"] == "follower_waiting", result  # the same first lock: the ledger
    returns = PM.objects.filter(ticket=ticket, kind=PM.KIND_CUSTOMER_RETURN)
    if first == "ownership":
        # the return read the owner again under the ledger: the pomace is the mill's now
        assert result["outcomes"] == {"ownership": "ok", "return": "pomace_not_customer"}
        assert not returns.exists()
        assert (pomace.book_stock(), pomace.book_stock(customer.id)) == (D("400.00"), D("0.00"))
        assert QueueTicket.objects.get(pk=ticket.id).customer_keeps_pomace is False
    else:
        assert result["outcomes"] == {"return": "ok", "ownership": "pomace_already_moved"}
        assert returns.count() == 1
        assert (pomace.book_stock(), pomace.book_stock(customer.id)) == (D("0.00"), D("300.00"))
        assert QueueTicket.objects.get(pk=ticket.id).customer_keeps_pomace is True
    connection.close()


# --- 2. the customer: the e-invoice and the RT against a payment -----------------------------------


def _reseed():
    """The data of the migrations a transactional test needs after a flush."""
    THRESHOLDS.seed_thresholds(django_apps, None)
    NO_BROADBAND.seed(django_apps, None)
    VAT_SEED.seed(django_apps, None)
    CODES.seed_codes(django_apps, None)
    CODE_O0.seed(django_apps, None)
    eh.reseed()
    eh.configure_mill()


def _payment_body(customer, credit, amount):
    return {"customer_id": customer.id, "amount": str(amount), "method": "pos", "auto_allocate": False,
            "allocations": [{"credit_id": credit.id, "amount": str(amount)}],
            "document_pending_reason": "Fattura elettronica da emettere"}


# the first lock of a payment: the customer; of the generation and the RT void: the customer now,
# before the fix the credits (after the partite, and the original's payments: free here)
PAYMENT_LOCKS = ((credits, "lock_customer"),)
CUSTOMER_LOCKS = ((credits, "lock_customer"), (credits, "_locked_credits"))
REFUSALS = (credits.CreditError, EInvoiceError)


@pytest.mark.django_db(transaction=True)
@pytest.mark.parametrize("first", ["generate", "payment"])
def test_the_generation_of_an_einvoice_racing_a_payment_of_its_customer_never_deadlocks(monkeypatch, first):
    """The generation locks the partita's credit (to link its document) and writes the
    FiscalDocument citing the customer; a payment of the same customer locks the customer, then
    the same credit. Before the fix the generation held the credit and waited at its commit for
    the customer the payment held, the payment for the credit."""
    _reseed()
    customer = eh.company_customer()
    ticket, credit = collected_partita(customer)
    pricing.close(ticket, None)
    credit.refresh_from_db()
    half = (credit.amount_due / 2).quantize(D("0.01"))
    credits.record_payment(_payment_body(customer, credit, half), actor=None)  # documented by the invoice
    draft = eh.partita_draft([ticket])
    generation = ("generate", lambda: issue.generate(draft.id, actor=None), CUSTOMER_LOCKS)
    payment = ("payment", lambda: credits.record_payment(_payment_body(customer, credit, D("1.00")), actor=None),
               PAYMENT_LOCKS)
    leader, follower = (generation, payment) if first == "generate" else (payment, generation)
    result = interleave(monkeypatch, leader, follower, refusals=REFUSALS)
    assert not result["errors"], result
    assert result["overlap"] == "follower_waiting", result  # the same first lock: the customer
    assert result["outcomes"] == {"generate": "ok", "payment": "ok"}
    einvoice = EInvoice.objects.get(pk=draft.id)
    assert (einvoice.status, einvoice.fiscal_document.customer_id) == ("generated", customer.id)
    assert Payment.objects.filter(customer=customer, voided_at__isnull=True).count() == 2
    assert PartitaCredit.objects.get(pk=credit.id).amount_due == credit.amount_due
    connection.close()


@pytest.mark.django_db(transaction=True)
@pytest.mark.parametrize("first", ["void", "payment"])
def test_the_rt_void_of_a_document_racing_a_payment_of_its_customer_never_deadlocks(monkeypatch, first):
    """The RT void locks the original's payments and credits, then writes the void's
    FiscalDocument citing the customer; a payment of the same customer locks the customer, then
    the credit the original certifies. Before the fix the void held the credit and waited at its
    commit for the customer, the payment for the credit."""
    _reseed()
    customer = eh.company_customer()
    _ticket, credit = collected_partita(customer)
    sale = rt.record({"rt_serial": "99MEY123456", "number": "0042-0007", "amount_electronic": "20.00",
                      "customer_id": customer.id, "credits": [{"credit_id": credit.id, "amount": "20.00"}]}, actor=None)[0]
    body = {"rt_serial": "99MEY123456", "number": "0042-0008", "amount_electronic": "20.00", "rt_document_kind": "void",
            "rt_original_id": sale.id}
    void = ("void", lambda: rt.record(body, actor=None), CUSTOMER_LOCKS)
    payment = ("payment", lambda: credits.record_payment(_payment_body(customer, credit, D("5.00")), actor=None),
               PAYMENT_LOCKS)
    leader, follower = (void, payment) if first == "void" else (payment, void)
    result = interleave(monkeypatch, leader, follower, refusals=REFUSALS)
    assert not result["errors"], result
    assert result["overlap"] == "follower_waiting", result
    assert result["outcomes"] == {"void": "ok", "payment": "ok"}
    assert FiscalDocument.objects.get(pk=sale.id).voided_at is not None
    voided = FiscalDocument.objects.get(rt_original_id=sale.id)
    assert (voided.rt_document_kind, voided.customer_id) == ("void", customer.id)
    assert Payment.objects.filter(customer=customer, voided_at__isnull=True).count() == 1
    connection.close()


@pytest.mark.django_db(transaction=True)
@pytest.mark.parametrize("first", ["link", "payment"])
def test_a_new_document_of_a_payment_racing_another_payment_of_its_customer_never_deadlocks(monkeypatch, first):
    """``link_payment_document`` with a new document writes the FiscalDocument citing the customer: it
    takes the customer first, FOR NO KEY UPDATE, as the payment of the same customer does, and the
    second one waits there (with the customer FOR UPDATE and no lock of its own, a deadlock)."""
    _reseed()
    customer = eh.company_customer()
    _ticket, credit = collected_partita(customer)
    paid, _warnings = credits.record_payment(_payment_body(customer, credit, D("10.00")), actor=None)
    document = {"kind": "commercial", "rt_serial": "99MEY123456", "number": "0042-0011",
                "issued_on": paid.received_on.isoformat(), "amount": "10.00"}
    link = ("link", lambda: credits.link_payment_document(paid.id, {"fiscal_document": document}, actor=None),
            PAYMENT_LOCKS)
    payment = ("payment", lambda: credits.record_payment(_payment_body(customer, credit, D("1.00")), actor=None),
               PAYMENT_LOCKS)
    leader, follower = (link, payment) if first == "link" else (payment, link)
    result = interleave(monkeypatch, leader, follower, refusals=REFUSALS)
    assert not result["errors"], result
    assert result["overlap"] == "follower_waiting", result  # the same first lock: the customer
    assert result["outcomes"] == {"link": "ok", "payment": "ok"}
    paid.refresh_from_db()
    assert paid.fiscal_document.customer_id == customer.id
    assert Payment.objects.filter(customer=customer, voided_at__isnull=True).count() == 2
    connection.close()


# the first lock of a pickup: the partita (after the queue's capacity, which the generation never takes)
PICKUP_LOCKS = ((queue_service, "_ticket_for_update"),)


@pytest.mark.django_db(transaction=True)
@pytest.mark.parametrize("first", ["generate", "pickup"])
def test_the_generation_of_an_einvoice_racing_the_pickup_of_its_partita_never_deadlocks(monkeypatch, first):
    """The pickup of a partita without a delivery holds the partita and opens its provisional
    credit, a row citing the customer (FOR KEY SHARE at its commit); the generation of its invoice
    locks the customer, then the partita. With the customer FOR UPDATE the two deadlock in either
    order, and with the queue's lock of the partita joining its customer FOR UPDATE (before this
    round) when the generation comes first: the customer is locked FOR NO KEY UPDATE, which the KEY
    SHARE never waits for, and the queue locks the partita's row only."""
    _reseed()
    customer = eh.company_customer()
    ticket = eh.closed_partita(customer)
    draft = eh.partita_draft([ticket])
    generation = ("generate", lambda: issue.generate(draft.id, actor=None), PAYMENT_LOCKS)
    pickup = ("pickup", lambda: queue_service.transition(ticket.id, QueueTicket.STATUS_COLLECTED, actor=None),
              PICKUP_LOCKS)
    leader, follower = (generation, pickup) if first == "generate" else (pickup, generation)
    result = interleave(monkeypatch, leader, follower, refusals=REFUSALS)
    assert not result["errors"], result
    # the generation holds its draft and the customer, the pickup the partita: both first locks at once
    assert result["overlap"] == "both_locked", result
    assert result["outcomes"] == {"generate": "ok", "pickup": "ok"}
    assert EInvoice.objects.get(pk=draft.id).status == "generated"
    assert QueueTicket.objects.get(pk=ticket.id).status == QueueTicket.STATUS_COLLECTED
    assert PartitaCredit.objects.get(ticket=ticket).customer_id == customer.id
    connection.close()


# --- 3. the by-product sale against the void of its document ---------------------------------------

# the first lock of a sale: the customer (before the fix an inline FOR UPDATE, so the articles were
# the first point it passed, with the customer held); of the void: its document (after its payments)
SALE_LOCKS = ((credits, "lock_customer"), (byproducts, "lock_products"))
VOID_LOCKS = ((credits, "_locked_document"),)


@pytest.mark.django_db(transaction=True)
@pytest.mark.parametrize("first", ["sale", "void"])
def test_a_byproduct_sale_racing_the_void_of_its_document_never_deadlocks(monkeypatch, first):
    """A sale of the customer names an existing commercial document of its own, which certifies a
    payment of 27.00; an administrator voids that document meanwhile. The sale holds the customer
    and waits for the document; the void holds the payment and the document and opens the payment's
    PAYMENT_WITHOUT_DOCUMENT, a row citing the customer (FOR KEY SHARE at its commit). Before the
    fix the sale held the customer FOR UPDATE: a deadlock in either order. Now the void commits and
    the sale is refused (409 ``document_voided``), nothing sold."""
    _reseed()
    AdminPolicy.get_current()  # its row, before two transactions would both insert it
    product = ByProductFactory(classification="by_product", classification_note="Scheda tecnica del fornitore")
    price_list = PriceListFactory(valid_from=timezone.localdate() - timedelta(days=60))
    PriceListItemFactory(price_list=price_list, kind="by_product", code="NOC", unit="piece", price_member=D("4.0000"),
                         price_non_member=D("4.0000"), vat_rate=D("22.00"), by_product=product)
    ByProductMovementFactory(product=product, units=50)
    customer = eh.company_customer()
    document = FiscalDocumentFactory(customer=customer, amount=D("27.00"))
    paid = PaymentFactory(customer=customer, amount=D("27.00"), method=Payment.METHOD_POS, fiscal_document=document)
    admin = UserFactory(role=R.ROLE_ADMIN)
    body = {"customer_id": customer.id, "lines": [{"product_id": product.id, "units": 2}], "method": "pos",
            "fiscal_document_id": document.id}
    sale = ("sale", lambda: byproducts.record_sale(body, actor=admin), SALE_LOCKS)
    void = ("void", lambda: credits.void_document(document.id, {"void_kind": "entry_error", "reason": "Numero errato"},
                                                  actor=admin), VOID_LOCKS)
    leader, follower = (sale, void) if first == "sale" else (void, sale)
    result = interleave(monkeypatch, leader, follower, refusals=(byproducts.ByProductError, credits.CreditError))
    assert not result["errors"], result
    # the sale holds the customer, the void the payment and the document: both first locks at once
    assert result["overlap"] == "both_locked", result
    assert result["outcomes"] == {"void": "ok", "sale": "document_voided"}
    assert FiscalDocument.objects.get(pk=document.id).voided_at is not None
    assert not ByProductSale.objects.exists()
    assert byproducts.balance(product.id)[0] == 50
    # the void wrote the row citing the customer that made it wait at its commit before the fix
    item = ReconciliationItem.objects.get(code=reconciliation.PAYMENT_WITHOUT_DOCUMENT, payment=paid)
    assert (item.status, item.customer_id) == (ReconciliationItem.STATUS_OPEN, customer.id)
    connection.close()


# --- 4. the partita: a document's links against the queue that holds it ---------------------------

# the first lock of a link: its partite, then their credits (with the credits alone, the link that
# cites the partita takes it FOR KEY SHARE at its commit); of the queue: the partita
LINK_LOCKS = ((credits, "_locked_credits"),)


def _undo_pickup(ticket):
    return queue_service.transition(ticket.id, QueueTicket.STATUS_COMPLETED, actor=None)


@pytest.mark.django_db(transaction=True)
@pytest.mark.parametrize("first", ["link", "undo"])
def test_a_document_linked_to_a_partita_racing_the_undo_of_its_pickup_never_deadlocks(monkeypatch, first):
    """``link_credit`` holds the partita's credit and writes the link citing the partita (FOR KEY SHARE
    at its commit); the undo of the pickup holds the partita FOR UPDATE and then cancels its credit.
    Holding one row each, they would wait for the other's: the link takes the partita first, the
    queue's own first lock, and the second one waits there."""
    _reseed()
    customer = eh.company_customer()
    ticket, credit = collected_partita(customer)
    document = FiscalDocumentFactory(customer=customer, amount=D("10.00"))
    link = ("link", lambda: credits.link_credit(document.id, {"credit_id": credit.id, "amount": "10.00"}, actor=None),
            LINK_LOCKS)
    undo = ("undo", lambda: _undo_pickup(ticket), PICKUP_LOCKS)
    leader, follower = (link, undo) if first == "link" else (undo, link)
    result = interleave(monkeypatch, leader, follower, refusals=REFUSALS)
    assert not result["errors"], result
    assert result["overlap"] == "follower_waiting", result  # the same first lock: the partita
    assert result["outcomes"] == {"link": "ok", "undo": "ok"}
    assert list(document.credit_links.values_list("ticket_id", "credit_id", "amount")) == [(ticket.id, credit.id, D("10.00"))]
    assert (QueueTicket.objects.get(pk=ticket.id).status, PartitaCredit.objects.get(pk=credit.id).status) == (
        QueueTicket.STATUS_COMPLETED, PartitaCredit.STATUS_CANCELLED)
    connection.close()


@pytest.mark.django_db(transaction=True)
@pytest.mark.parametrize("first", ["document", "undo"])
def test_a_new_document_of_a_partita_racing_the_undo_of_its_pickup_never_deadlocks(monkeypatch, first):
    """``create_document`` with a link to the partita: the same rows as ``link_credit``, and the new
    document cites the customer too (never locked FOR UPDATE by the queue)."""
    _reseed()
    customer = eh.company_customer()
    ticket, credit = collected_partita(customer)
    body = {"kind": "commercial", "rt_serial": "99MEY123456", "number": "0042-0021", "issued_on": timezone.localdate().isoformat(),
            "amount": "10.00", "credits": [{"ticket_id": ticket.id, "amount": "10.00"}]}
    document = ("document", lambda: credits.create_document(body, actor=None), LINK_LOCKS)
    undo = ("undo", lambda: _undo_pickup(ticket), PICKUP_LOCKS)
    leader, follower = (document, undo) if first == "document" else (undo, document)
    result = interleave(monkeypatch, leader, follower, refusals=REFUSALS)
    assert not result["errors"], result
    assert result["overlap"] == "follower_waiting", result
    created = FiscalDocument.objects.filter(number="0042-0021")
    if first == "document":
        # the link names the live credit of the partita, which the undo cancels after it
        assert result["outcomes"] == {"document": "ok", "undo": "ok"}
        assert list(created.get().credit_links.values_list("ticket_id", "credit_id")) == [(ticket.id, credit.id)]
    else:
        # the credit cancelled first: a partita neither delivered nor owing has nothing to certify
        assert result["outcomes"] == {"undo": "ok", "document": "nothing_to_certify"}
        assert not created.exists()
    assert PartitaCredit.objects.get(pk=credit.id).status == PartitaCredit.STATUS_CANCELLED
    connection.close()


@pytest.mark.django_db(transaction=True)
@pytest.mark.parametrize("first", ["payment", "undo"])
def test_a_payment_with_its_document_racing_the_undo_of_the_pickup_of_its_partita_never_deadlocks(monkeypatch, first):
    """A payment on the partita's credit with a new document writes the link citing the partita (and its
    reconciliation items). Holding the credit, it would wait at its commit for the partita the undo of
    the pickup holds, and the undo for the credit: the payment takes the partita after the customer and
    before the credit, where it waits for the undo in either order. The undo cancels the credit, and the
    payment finds it no longer open."""
    _reseed()
    customer = eh.company_customer()
    ticket, credit = collected_partita(customer)
    body = {**_payment_body(customer, credit, D("5.00")), "document_pending_reason": None,
            "fiscal_document": {"kind": "commercial", "rt_serial": "99MEY123456", "number": "0042-0031",
                                "issued_on": timezone.localdate().isoformat()}}
    payment = ("payment", lambda: credits.record_payment(body, actor=None), PAYMENT_LOCKS)
    undo = ("undo", lambda: _undo_pickup(ticket), PICKUP_LOCKS)
    leader, follower = (payment, undo) if first == "payment" else (undo, payment)
    result = interleave(monkeypatch, leader, follower, refusals=REFUSALS)
    assert not result["errors"], result
    # the payment holds the customer, the undo the partita: both first locks at once
    assert result["overlap"] == "both_locked", result
    assert result["outcomes"] == {"undo": "ok", "payment": "credit_not_open"}
    assert not Payment.objects.filter(customer=customer).exists()
    assert not FiscalDocument.objects.filter(number="0042-0031").exists()
    assert (QueueTicket.objects.get(pk=ticket.id).status, PartitaCredit.objects.get(pk=credit.id).status) == (
        QueueTicket.STATUS_COMPLETED, PartitaCredit.STATUS_CANCELLED)
    connection.close()


@pytest.mark.django_db(transaction=True)
@pytest.mark.parametrize("first", ["link", "undo"])
def test_the_document_of_a_payment_linked_later_racing_the_undo_of_the_pickup_of_its_partita_never_deadlocks(
        monkeypatch, first):
    """``link_payment_document`` with a new document writes the links citing the partite of the payment's credits.
    Holding the credit, it would wait at its commit for the partita the undo of the pickup holds, and the undo for the
    credit: the link takes the partita before the credit. The undo is refused while the payment is allocated."""
    _reseed()
    customer = eh.company_customer()
    ticket, credit = collected_partita(customer)
    paid, _warnings = credits.record_payment(_payment_body(customer, credit, D("10.00")), actor=None)
    document = {"kind": "commercial", "rt_serial": "99MEY123456", "number": "0042-0041",
                "issued_on": paid.received_on.isoformat(), "amount": "10.00"}
    link = ("link", lambda: credits.link_payment_document(paid.id, {"fiscal_document": document}, actor=None),
            PAYMENT_LOCKS)
    undo = ("undo", lambda: _undo_pickup(ticket), PICKUP_LOCKS)
    leader, follower = (link, undo) if first == "link" else (undo, link)
    result = interleave(monkeypatch, leader, follower, refusals=REFUSALS)
    assert not result["errors"], result
    # the link holds the customer, the undo the partita: both first locks at once
    assert result["overlap"] == "both_locked", result
    assert result["outcomes"] == {"link": "ok", "undo": "credit_has_payments"}
    paid.refresh_from_db()
    links = FiscalDocumentCredit.objects.filter(document=paid.fiscal_document).values_list("ticket_id", "credit_id")
    assert list(links) == [(ticket.id, credit.id)]
    assert (QueueTicket.objects.get(pk=ticket.id).status, PartitaCredit.objects.get(pk=credit.id).status) == (
        QueueTicket.STATUS_COLLECTED, PartitaCredit.STATUS_OPEN)
    connection.close()
