"""The lock orders of the payments, the pomace and the partite (docs/specs/amministrazione-sian-
pacchetti.md §1.4). The foreign keys are deferred: a transaction that writes a row citing another
row takes that row FOR KEY SHARE at its COMMIT, so a path that holds other rows and writes such a
row locks the cited row first, or locks it in a mode the KEY SHARE never waits for. Every race is a
forced interleaving (oilmill.tests.lock_helpers.interleave): with the opposite order Postgres aborts
one of the two paths (DeadlockDetected).

1. The pomace: ``set_ownership`` takes the ledger before the partita, and a customer return (whose
   movement cites the partita) reads the owner again under the ledger.
2. The customer: ``credits.record_payment``, the e-invoice's generation and the RT void (whose
   FiscalDocument cites the customer) lock the customer first, FOR NO KEY UPDATE: it serialises
   them, and the KEY SHARE of the paths that hold a partita or a credit and write a row citing the
   customer (the pickup's credit, a new document of a payment) never waits for it. With the
   customer FOR UPDATE the generation would deadlock against the pickup of its own partita, and so
   would the queue's lock of the partita that joins its customer (``queue._ticket_for_update``).
3. The by-product sale: ``byproducts.record_sale`` takes the customer with ``credits.lock_customer``,
   as ``credits.void_document`` does before it opens a reconciliation item citing the customer.
4. The partita: ``link_credit``, ``create_document`` and a payment with its document write rows
   citing the partita (the link, the reconciliation items) while the queue and the molenda hold
   the partita FOR UPDATE and then wait for its credit: they take the partite of their credits
   first, FOR NO KEY UPDATE.
5. The document's void takes the customers of the document and of its payments first, then the
   payments, then all the partite together by id; the RT void locks the same rows in the same order,
   as the paths of a payment (its void, an allocation, the RT void of its document) do. What it read
   before the document's lock is read again under it: a payment or a link written meanwhile makes it
   answer 409 ``document_changed``.
6. The receipt of an e-invoice: its import takes the document's customers, payments, partite,
   credits and the document before the items, as an allocation of one of those payments holds the
   customer and the payment before it refreshes the payment's items.
7. The partite a payment path refreshes: a payment naming an existing document, an allocation and
   its removal, a payment's void, a document's confirmation and void write the items of the partite
   of the document and of the payments' credits while the undo of a delivery or an oil correction
   holds one of them FOR UPDATE: they lock those partite with the credits' partite, by id. A delivery,
   which holds its partita, takes those of an advance's document with SKIP LOCKED.
"""

import importlib
from datetime import timedelta
from decimal import Decimal
from functools import partial

import pytest
from django.apps import apps as django_apps
from django.db import connection
from django.utils import timezone

from oilmill.models import (
    AdminPolicy,
    AuditEvent,
    BulkOilSale,
    ByProductSale,
    CustomerCampaignProfile,
    EInvoice,
    FiscalDocument,
    FiscalDocumentCredit,
    MillingBatch,
    OilSettlement,
    PartitaCredit,
    Payment,
    PaymentAllocation,
    PomaceMovement,
    PriceList,
    PriceListItem,
    QueueTicket,
    ReconciliationItem,
    StorageTank,
    UserProfile,
)
from oilmill.services import byproducts, compliance, credits, molenda, pomace, pricing, reconciliation
from oilmill.services import queue as queue_service
from oilmill.services.einvoicing import drafts, issue, rt
from oilmill.services.einvoicing.common import EInvoiceError
from oilmill.tests import einvoice_helpers as eh
from oilmill.tests import pomace_helpers as wh
from oilmill.tests import stock_helpers
from oilmill.tests.credit_helpers import collected_partita
from oilmill.tests.factories import (
    ByProductFactory,
    ByProductMovementFactory,
    CustomerCampaignProfileFactory,
    FiscalDocumentFactory,
    PaymentFactory,
    PriceListFactory,
    PriceListItemFactory,
    QueueTicketFactory,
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
# the first point it passed, with the customer held); of the void: the customer too, then its document
SALE_LOCKS = ((credits, "lock_customer"), (byproducts, "lock_products"))
VOID_LOCKS = ((credits, "lock_customer"), (credits, "_locked_document"))


@pytest.mark.django_db(transaction=True)
@pytest.mark.parametrize("first", ["sale", "void"])
def test_a_byproduct_sale_racing_the_void_of_its_document_never_deadlocks(monkeypatch, first):
    """A sale of the customer names an existing commercial document of its own, which certifies a
    payment of 27.00; an administrator voids that document meanwhile. The sale holds the customer
    and waits for the document; the void holds the payment and the document and opens the payment's
    PAYMENT_WITHOUT_DOCUMENT, a row citing the customer (FOR KEY SHARE at its commit). Before the
    fix the sale held the customer FOR UPDATE: a deadlock in either order. Now both take the customer
    FOR NO KEY UPDATE first: the second one waits there, and a sale after the void is refused (409
    ``document_voided``), nothing sold."""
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
    assert result["overlap"] == "follower_waiting", result  # the same first lock: the customer
    assert FiscalDocument.objects.get(pk=document.id).voided_at is not None
    if first == "sale":
        # sold with the document, which the void then voided
        assert result["outcomes"] == {"sale": "ok", "void": "ok"}
        assert ByProductSale.objects.get().fiscal_document_id == document.id
        assert byproducts.balance(product.id)[0] == 48
    else:
        assert result["outcomes"] == {"void": "ok", "sale": "document_voided"}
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


# --- 5. a document's void against the paths of its payments ---------------------------------------

# the first lock of a payment's void, allocation or unallocation: its customer and the payment; of a
# document's void: the customers of its payments now, before the fix the partite of its links
HELD_PAYMENT = ((credits, "_locked_payment"),)
DOCUMENT_VOID_LOCKS = ((credits, "lock_customer"), (credits, "_lock_partite_of"), (credits, "lock_document_payments"))
ENTRY_ERROR = {"void_kind": "entry_error", "reason": "Numero errato"}


def _documented_payment(customer, credit, amount, number, *, allocated=None):
    """A POS payment on the partita's credit with its new commercial document, which links the partita."""
    allocated = amount if allocated is None else allocated
    body = {**_payment_body(customer, credit, allocated), "amount": str(amount), "document_pending_reason": None,
            "fiscal_document": {"kind": "commercial", "rt_serial": "99MEY123456", "number": number,
                                "issued_on": timezone.localdate().isoformat()}}
    paid, _warnings = credits.record_payment(body, actor=None)
    assert list(FiscalDocumentCredit.objects.filter(document=paid.fiscal_document).values_list("ticket_id", flat=True)) == [
        credit.ticket_id]
    return paid, paid.fiscal_document


@pytest.mark.django_db(transaction=True)
@pytest.mark.parametrize("first", ["payment", "document"])
def test_the_void_of_a_payment_racing_the_void_of_its_document_never_deadlocks(monkeypatch, first):
    """The payment's document links the partita of the payment's credit. The void of the payment holds the
    customer and the payment, then waits for the partita; the void of the document held the partita and
    waited for the payment. The document's void takes the customers of its payments first, and the second
    one waits there."""
    _reseed()
    customer = eh.company_customer()
    _ticket, credit = collected_partita(customer)
    paid, document = _documented_payment(customer, credit, D("10.00"), "0042-0051")
    admin = UserFactory(role=R.ROLE_ADMIN)
    payment_void = ("payment", lambda: credits.void_payment(paid.id, ENTRY_ERROR, actor=admin), HELD_PAYMENT)
    document_void = ("document", lambda: credits.void_document(document.id, ENTRY_ERROR, actor=admin),
                     DOCUMENT_VOID_LOCKS)
    leader, follower = (payment_void, document_void) if first == "payment" else (document_void, payment_void)
    result = interleave(monkeypatch, leader, follower, refusals=REFUSALS)
    assert not result["errors"], result
    assert result["overlap"] == "follower_waiting", result  # the same first lock: the customer
    assert result["outcomes"] == {"payment": "ok", "document": "ok"}
    assert Payment.objects.get(pk=paid.id).voided_at is not None
    assert FiscalDocument.objects.get(pk=document.id).voided_at is not None
    voided = AuditEvent.objects.get(event_type="fiscal_document.voided")
    assert (voided.actor, voided.payload["document_id"], voided.payload["payment_ids"]) == (admin, document.id, [paid.id])
    assert AuditEvent.objects.get(event_type="payment.voided").payload["credit_ids"] == [credit.id]
    connection.close()


@pytest.mark.django_db(transaction=True)
@pytest.mark.parametrize("path", ["allocate", "unallocate"])
@pytest.mark.parametrize("first", ["payment", "document"])
def test_an_allocation_of_a_payment_racing_the_void_of_its_document_never_deadlocks(monkeypatch, path, first):
    """A payment of 10.00 with 4.00 on the partita's credit; its document links the partita. Allocating the
    rest, or taking the 4.00 back, holds the customer and the payment and then waits for the partita of the
    credit, while the void of the document held that partita and waited for the payment."""
    _reseed()
    customer = eh.company_customer()
    _ticket, credit = collected_partita(customer)
    paid, document = _documented_payment(customer, credit, D("10.00"), "0042-0052", allocated=D("4.00"))
    admin = UserFactory(role=R.ROLE_ADMIN)
    if path == "allocate":
        call = partial(credits.allocate, paid.id, {"credit_id": credit.id, "amount": "6.00"}, actor=admin)
    else:
        call = partial(credits.unallocate, paid.id, PaymentAllocation.objects.get(payment=paid).id, actor=admin)
    allocation_path = ("payment", call, HELD_PAYMENT)
    document_void = ("document", lambda: credits.void_document(document.id, ENTRY_ERROR, actor=admin),
                     DOCUMENT_VOID_LOCKS)
    leader, follower = (allocation_path, document_void) if first == "payment" else (document_void, allocation_path)
    result = interleave(monkeypatch, leader, follower, refusals=REFUSALS)
    assert not result["errors"], result
    assert result["overlap"] == "follower_waiting", result
    assert result["outcomes"] == {"payment": "ok", "document": "ok"}
    allocated = list(PaymentAllocation.objects.filter(payment=paid).values_list("credit_id", "amount"))
    assert allocated == ([(credit.id, D("10.00"))] if path == "allocate" else [])
    assert FiscalDocument.objects.get(pk=document.id).voided_at is not None
    connection.close()


# the first lock of a payment or of a link on an existing document, and of a document's void: that document
DOCUMENT_LOCKS = ((credits, "_existing_document"), (credits, "_locked_document"))


@pytest.mark.django_db(transaction=True)
@pytest.mark.parametrize("path", ["payment", "link"])
def test_a_payment_or_a_link_added_to_an_anonymous_document_while_it_is_voided_makes_the_void_try_again(monkeypatch, path):
    """An anonymous commercial document without payments nor links: a payment of the customer names it, or the office
    links it to the customer's partita, while an administrator voids it. The void reads the document's customers,
    payments and links (none) before it waits for the document the other one holds, then the other one commits: the
    void would leave the new payment on a voided document without its PAYMENT_WITHOUT_DOCUMENT, or refresh a partita
    it never locked. It finds them changed and answers 409 ``document_changed``, nothing voided; tried again, it voids
    the document with them."""
    _reseed()
    customer = eh.company_customer()
    _ticket, credit = collected_partita(customer)
    document = FiscalDocumentFactory(customer=None, amount=D("10.00"))
    admin = UserFactory(role=R.ROLE_ADMIN)
    if path == "payment":
        body = {"customer_id": customer.id, "amount": "10.00", "method": "pos", "auto_allocate": False,
                "fiscal_document_id": document.id}
        call = partial(credits.record_payment, body, actor=None)
    else:
        call = partial(credits.link_credit, document.id, {"credit_id": credit.id, "amount": "10.00"}, actor=None)
    writer = (path, call, DOCUMENT_LOCKS)
    void = ("void", partial(credits.void_document, document.id, ENTRY_ERROR, actor=admin), DOCUMENT_LOCKS)
    result = interleave(monkeypatch, writer, void, refusals=REFUSALS)
    assert not result["errors"], result
    assert result["overlap"] == "follower_waiting", result  # the void waits for the document
    assert result["outcomes"] == {path: "ok", "void": "document_changed"}
    assert FiscalDocument.objects.get(pk=document.id).voided_at is None
    assert not AuditEvent.objects.filter(event_type="fiscal_document.voided").exists()
    credits.void_document(document.id, ENTRY_ERROR, actor=admin)
    voided = AuditEvent.objects.get(event_type="fiscal_document.voided")
    if path == "payment":
        paid = Payment.objects.get(customer=customer)
        assert (voided.payload["payment_ids"], voided.payload["credit_ids"]) == ([paid.id], [])
        assert ReconciliationItem.objects.get(code=reconciliation.PAYMENT_WITHOUT_DOCUMENT, payment=paid).status == (
            ReconciliationItem.STATUS_OPEN)
    else:
        assert (voided.payload["payment_ids"], voided.payload["credit_ids"]) == ([], [credit.id])
    connection.close()


def _rt_sale(credit, paid, number, **extra):
    """An RT sale document that certifies ``paid`` (and links the partita of its credit)."""
    body = {"rt_serial": "99MEY123456", "number": number, "amount_electronic": str(paid.amount),
            "payment_ids": [paid.id], **extra}
    document = rt.record(body, actor=None)[0]
    assert Payment.objects.get(pk=paid.id).fiscal_document_id == document.id
    assert list(document.credit_links.values_list("ticket_id", flat=True)) == [credit.ticket_id]
    return document


def _rt_void(original, number):
    return rt.record({"rt_serial": "99MEY123456", "number": number, "amount_electronic": str(original.amount),
                      "rt_document_kind": "void", "rt_original_id": original.id}, actor=None)


# the RT void locks its customers, then the original's payments: its first lock with a payment held
RT_VOID_LOCKS = ((credits, "lock_document_payments"),)


@pytest.mark.django_db(transaction=True)
@pytest.mark.parametrize("first", ["rt", "manual"])
def test_the_rt_void_of_a_document_racing_its_manual_void_never_deadlocks(monkeypatch, first):
    """The RT void of the original holds its customer and payments and then waits for the partita of its
    links; the manual void of the same document held the partita and waited for the payment. Now both take
    the customer first: the first one voids the document, the second finds it voided (409)."""
    _reseed()
    customer = eh.company_customer()
    _ticket, credit = collected_partita(customer)
    paid, _warnings = credits.record_payment(_payment_body(customer, credit, D("20.00")), actor=None)
    original = _rt_sale(credit, paid, "0042-0061", customer_id=customer.id,
                        credits=[{"credit_id": credit.id, "amount": "20.00"}])
    admin = UserFactory(role=R.ROLE_ADMIN)
    rt_void = ("rt", lambda: _rt_void(original, "0042-0062"), RT_VOID_LOCKS)
    manual = ("manual", lambda: credits.void_document(original.id, ENTRY_ERROR, actor=admin), DOCUMENT_VOID_LOCKS)
    leader, follower = (rt_void, manual) if first == "rt" else (manual, rt_void)
    result = interleave(monkeypatch, leader, follower, refusals=REFUSALS)
    assert not result["errors"], result
    assert result["overlap"] == "follower_waiting", result
    second = "manual" if first == "rt" else "rt"
    assert result["outcomes"] == {first: "ok", second: "document_voided"}
    voided = FiscalDocument.objects.get(pk=original.id)
    assert voided.void_kind == ("fiscal_cancellation" if first == "rt" else "entry_error")
    assert FiscalDocument.objects.filter(rt_original=original).count() == (1 if first == "rt" else 0)
    assert AuditEvent.objects.filter(event_type="fiscal_document.voided").count() == 1
    connection.close()


@pytest.mark.django_db(transaction=True)
@pytest.mark.parametrize("first", ["rt", "payment"])
def test_the_rt_void_of_a_document_without_customer_racing_the_void_of_its_payment_never_deadlocks(monkeypatch, first):
    """An RT sale without a customer certifies a payment of the customer. Its void takes the customers of
    the original's payments first, as the void of the document inside it does: taking that customer only
    there, after the payment and the partita, it waited for the payment's void, which held the customer and
    waited for the payment."""
    _reseed()
    customer = eh.company_customer()
    _ticket, credit = collected_partita(customer)
    paid, _warnings = credits.record_payment(_payment_body(customer, credit, D("20.00")), actor=None)
    original = _rt_sale(credit, paid, "0042-0071")
    assert original.customer_id is None
    admin = UserFactory(role=R.ROLE_ADMIN)
    rt_void = ("rt", lambda: _rt_void(original, "0042-0072"), ((credits, "lock_customer"), *RT_VOID_LOCKS))
    payment_void = ("payment", lambda: credits.void_payment(paid.id, ENTRY_ERROR, actor=admin), HELD_PAYMENT)
    leader, follower = (rt_void, payment_void) if first == "rt" else (payment_void, rt_void)
    result = interleave(monkeypatch, leader, follower, refusals=REFUSALS)
    assert not result["errors"], result
    assert result["overlap"] == "follower_waiting", result  # the same first lock: the payment's customer
    assert result["outcomes"] == {"rt": "ok", "payment": "ok"}
    assert FiscalDocument.objects.get(pk=original.id).voided_at is not None
    assert Payment.objects.get(pk=paid.id).voided_at is not None
    connection.close()


@pytest.mark.django_db(transaction=True)
@pytest.mark.parametrize("first", ["generate", "void"])
def test_the_generation_of_an_einvoice_racing_a_second_void_of_its_payments_document_never_deadlocks(monkeypatch, first):
    """The payment's commercial document, which links the partita, is voided: the invoice of the partita
    will document the payment. Its generation holds the customer, then the partita, then the payment; a
    second void of the voided document (a page not reloaded) locks the payment and the partita before its
    409. The void takes the payment's customer first, and the second one waits there."""
    _reseed()
    customer = eh.company_customer()
    ticket, credit = collected_partita(customer)
    pricing.close(ticket, None)
    credit.refresh_from_db()
    half = (credit.amount_due / 2).quantize(D("0.01"))
    paid, document = _documented_payment(customer, credit, half, "0042-0081")
    admin = UserFactory(role=R.ROLE_ADMIN)
    credits.void_document(document.id, ENTRY_ERROR, actor=admin)
    draft = eh.partita_draft([ticket])
    # the generation's first lock with the partita held (after its customer): a void without the customer, its
    # first lock the payment, then waited for that partita while the generation waited for the payment
    generation = ("generate", lambda: issue.generate(draft.id, actor=None), ((drafts, "_lock_tickets"),))
    void = ("void", lambda: credits.void_document(document.id, ENTRY_ERROR, actor=admin), DOCUMENT_VOID_LOCKS)
    leader, follower = (generation, void) if first == "generate" else (void, generation)
    result = interleave(monkeypatch, leader, follower, refusals=REFUSALS)
    assert not result["errors"], result
    assert result["overlap"] == "follower_waiting", result
    assert result["outcomes"] == {"generate": "ok", "void": "document_voided"}
    einvoice = EInvoice.objects.get(pk=draft.id)
    assert einvoice.status == "generated"
    assert Payment.objects.get(pk=paid.id).fiscal_document_id == einvoice.fiscal_document_id
    connection.close()


@pytest.mark.django_db(transaction=True)
@pytest.mark.parametrize("first", ["rt", "unlink"])
def test_the_rt_void_of_a_document_racing_the_unlink_of_one_of_its_partite_never_deadlocks(monkeypatch, first):
    """The original links a partita through its credit and an older partita without a credit (a delivery paid in
    oil). The RT void held the first partita and the document, then the void inside it waited for the older one;
    the unlink took the older one, by id, and waited for the first. The RT void takes all the partite of the
    original's links together, by id, as the unlink does."""
    _reseed()
    customer = eh.company_customer()
    older = QueueTicketFactory(customer=customer)
    ticket, credit = collected_partita(customer)
    assert older.id < ticket.id
    original = rt.record({"rt_serial": "99MEY123456", "number": "0042-0091", "amount_electronic": "20.00",
                          "customer_id": customer.id, "credits": [{"credit_id": credit.id, "amount": "15.00"}]},
                         actor=None)[0]
    FiscalDocumentCredit.objects.create(document=original, ticket=older, credit=None, amount=D("5.00"))
    link = original.credit_links.get(credit=credit)
    partite = ((credits, "_lock_partite_of"),)
    rt_void = ("rt", lambda: _rt_void(original, "0042-0092"), partite)
    unlink = ("unlink", lambda: credits.unlink_credit(original.id, link.id, actor=None), partite)
    leader, follower = (rt_void, unlink) if first == "rt" else (unlink, rt_void)
    result = interleave(monkeypatch, leader, follower, refusals=REFUSALS)
    assert not result["errors"], result
    assert result["overlap"] == "follower_waiting", result  # the same first lock: the older partita
    assert result["outcomes"] == ({"rt": "ok", "unlink": "document_voided"} if first == "rt" else {"unlink": "ok", "rt": "ok"})
    assert FiscalDocument.objects.get(pk=original.id).voided_at is not None
    assert original.credit_links.filter(pk=link.id).exists() == (first == "rt")
    connection.close()


# --- 6. the receipt of an e-invoice against an allocation of its payment ---------------------------

# the import's first lock: the customer of its document; the document's items, should it lock no customer
RECEIPT_LOCKS = ((credits, "lock_customer"), (reconciliation, "_refresh_documents"))
# the allocation's first lock the import can meet: the items of its payment
PAYMENT_ITEMS = ((reconciliation, "_sync"),)


@pytest.mark.django_db(transaction=True)
@pytest.mark.parametrize("first", ["receipt", "allocate"])
def test_the_rejection_of_an_einvoice_racing_an_allocation_of_its_payment_never_deadlocks(monkeypatch, first):
    """The invoice documents a payment larger than it (an open DOCUMENT_AMOUNT_MISMATCH on the document, an
    open PAYMENT_WITHOUT_DOCUMENT on the payment until the SdI delivers it). The import of the NS refreshes the
    document's items and then the payment's; the allocation of the payment's advance holds the customer and the
    payment, then refreshes the payment's items and then the document's. The import takes the customer, the
    payments, the partite, the credits and the document before the items, and the second one waits there."""
    _reseed()
    customer = eh.company_customer()
    ticket, credit = collected_partita(customer)
    pricing.close(ticket, None)
    credit.refresh_from_db()
    half = (credit.amount_due / 2).quantize(D("0.01"))
    body = {**_payment_body(customer, credit, half), "amount": str(credit.amount_due + D("10.00"))}
    paid, _warnings = credits.record_payment(body, actor=None)
    einvoice = eh.generated(eh.partita_draft([ticket]))
    document = einvoice.fiscal_document
    assert Payment.objects.get(pk=paid.id).fiscal_document_id == document.id
    opened = set(ReconciliationItem.objects.filter(status=ReconciliationItem.STATUS_OPEN).values_list("code", "subject_key"))
    assert {(reconciliation.PAYMENT_WITHOUT_DOCUMENT, f"payment:{paid.id}"),
            (reconciliation.DOCUMENT_AMOUNT_MISMATCH, f"document:{document.id}")} <= opened
    rejection = ("receipt", lambda: eh.import_kind(einvoice, "NS", errors=[("00404", "Fattura duplicata")]),
                 RECEIPT_LOCKS)
    allocation = ("allocate", partial(credits.allocate, paid.id, {"credit_id": credit.id, "amount": "1.00"}, actor=None),
                  PAYMENT_ITEMS)
    leader, follower = (rejection, allocation) if first == "receipt" else (allocation, rejection)
    result = interleave(monkeypatch, leader, follower, refusals=REFUSALS)
    assert not result["errors"], result
    assert result["overlap"] == "follower_waiting", result  # the same first lock: the customer
    assert result["outcomes"] == {"receipt": "ok", "allocate": "ok"}
    assert EInvoice.objects.get(pk=einvoice.id).status == EInvoice.STATUS_REJECTED
    assert PaymentAllocation.objects.get(payment=paid, credit=credit).amount == half + D("1.00")
    assert ReconciliationItem.objects.get(code=reconciliation.PAYMENT_WITHOUT_DOCUMENT, payment=paid).status == (
        ReconciliationItem.STATUS_OPEN)
    connection.close()


# --- 7. the partite a payment path refreshes against the paths that hold one of them ----------------

# the first lock of the payment's paths the other side can meet: the items of the partite they refresh, which
# cite the partita (before the fix they locked only the partite of their credits); of the undo of a delivery,
# of an oil correction and of a delivery: the partita
REFRESHED_ITEMS = ((reconciliation, "_refresh_certification"),)
DELIVERY_LOCKS = ((molenda, "_lock"),)
CORRECTION_LOCKS = ((compliance, "_locked_batch"),)
DOCUMENT_PATHS = ("record", "allocate", "allocate_bulk", "unallocate", "unallocate_bulk", "void", "confirm")


def _certification_setup():
    """A company with its fascicolo, an office user and an administrator."""
    _reseed()
    AdminPolicy.get_current()  # its row, before two transactions would both insert it
    customer = eh.company_customer()
    CustomerCampaignProfileFactory(customer=customer, fascicolo_status=CustomerCampaignProfile.FASCICOLO_PRESENT)
    stock_helpers.price_list(mode=PriceList.MOLENDA_VALUE)
    return customer, UserFactory(role=R.ROLE_OFFICE), UserFactory(role=R.ROLE_ADMIN)


def _delivered_partita(customer, office):
    """The partita of stock_helpers delivered with the molenda (55.00 €) on the milling line and two tins
    (8.00 €) in cash: its credit is 8.00, its MILLING_NOT_CERTIFIED opens from the day after."""
    ticket = _milled_with_tins(customer)
    molenda.record(ticket.id, actor=office, payment_mode="oil", covered=["auto-0"], tank_id=_mill_tank().id)
    return ticket


def _milled_with_tins(customer):
    ticket, _batch = stock_helpers.milled(customer=customer)
    pricing.add_line(ticket, PriceListItem.objects.get(code="LAT5").id, "2", actor=None)
    return ticket


def _mill_tank():
    return StorageTank.objects.filter(code="M1").first() or stock_helpers.tank(code="M1")


def _day_after_the_delivery(*tickets):
    """The day after the deliveries, before any refresh of their partite: no item open yet."""
    OilSettlement.objects.filter(ticket__in=tickets).update(delivered_at=timezone.now() - timedelta(days=1))
    assert not ReconciliationItem.objects.filter(code=reconciliation.MILLING_NOT_CERTIFIED).exists()


def _pos_payment(customer, document, **extra):
    body = {"customer_id": customer.id, "amount": "10.00", "method": "pos", "auto_allocate": False,
            "fiscal_document_id": document.id, **extra}
    return credits.record_payment(body, actor=None)[0]


def _milling_items(ticket):
    return list(ReconciliationItem.objects.filter(code=reconciliation.MILLING_NOT_CERTIFIED, ticket=ticket)
                .values_list("status", flat=True))


@pytest.mark.django_db(transaction=True)
@pytest.mark.parametrize("path", DOCUMENT_PATHS)
@pytest.mark.parametrize("first", ["payment", "undo"])
def test_a_payment_path_refreshing_the_partite_of_its_document_racing_the_undo_of_their_delivery_never_deadlocks(
        monkeypatch, path, first):
    """The document of 10.00 links the delivered partita Q, whose molenda is not certified. A payment path on
    that document (a payment that names it; an allocation of its payment to another partita or to a bulk sale,
    and its removal; the payment's void; the document's confirmation) refreshes the items of the document's
    partite and writes Q's item, a row citing Q (FOR KEY SHARE at its commit); the undo of the delivery holds Q
    FOR UPDATE and writes the same item, waiting for the first one's. The payment paths take the document's
    partite with their credits' partite, by id, and the second one waits there."""
    customer, office, admin = _certification_setup()
    ticket = _delivered_partita(customer, office)
    _other, other_credit = collected_partita(customer)
    sale = BulkOilSale.objects.create(buyer=customer, campaign=ticket.campaign, delivered_at=timezone.now(),
                                      total_amount=D("50.00"))
    kind = {"kind": FiscalDocument.KIND_OTHER, "other_kind": FiscalDocument.OTHER_OTHER,
            "notes": "Ricevuta del frantoio"} if path == "confirm" else {}
    document = FiscalDocumentFactory(customer=customer, amount=D("10.00"), **kind)
    credits.link_credit(document.id, {"ticket_id": ticket.id, "amount": "10.00"}, actor=None)
    paid = None
    if path == "unallocate":
        paid = _pos_payment(customer, document, allocations=[{"credit_id": other_credit.id, "amount": "5.00"}])
    elif path != "record":
        paid = _pos_payment(customer, document)
    if path == "unallocate_bulk":
        credits.allocate(paid.id, {"bulk_sale_id": sale.id, "amount": "5.00"}, actor=None)
    _day_after_the_delivery(ticket)
    calls = {
        "record": lambda: _pos_payment(customer, document, amount="5.00"),
        "allocate": lambda: credits.allocate(paid.id, {"credit_id": other_credit.id, "amount": "5.00"}, actor=None),
        "allocate_bulk": lambda: credits.allocate(paid.id, {"bulk_sale_id": sale.id, "amount": "5.00"}, actor=None),
        "unallocate": lambda: credits.unallocate(paid.id, PaymentAllocation.objects.get(payment=paid).id, actor=None),
        "unallocate_bulk": lambda: credits.unallocate(paid.id, PaymentAllocation.objects.get(payment=paid).id, actor=None),
        "void": lambda: credits.void_payment(paid.id, ENTRY_ERROR, actor=admin),
        "confirm": lambda: credits.confirm_document(document.id, actor=admin),
    }
    payment_path = ("payment", calls[path], REFRESHED_ITEMS)
    undo = ("undo", partial(molenda.undo, ticket.id, actor=office), DELIVERY_LOCKS)
    leader, follower = (payment_path, undo) if first == "payment" else (undo, payment_path)
    result = interleave(monkeypatch, leader, follower, refusals=REFUSALS + (molenda.DeliveryError,))
    assert not result["errors"], result
    assert result["overlap"] == "follower_waiting", result  # the same first lock: the partita
    assert result["outcomes"] == {"payment": "ok", "undo": "ok"}
    assert not OilSettlement.objects.filter(ticket=ticket).exists()
    # opened by the first one, resolved by the undo once the partita is no longer delivered
    assert _milling_items(ticket) == [ReconciliationItem.STATUS_RESOLVED]
    connection.close()


def _correct_oil(ticket, admin):
    """41.25 L → 41.00 L (0.61 %, below the second approval): applied at once, the partita held FOR UPDATE."""
    return compliance.request_correction(ticket.batch.id, {"oil_liters": "41.00", "reason": "Lettura del contalitri"},
                                         actor=admin)


# the first point of a document's void or confirmation the correction can meet: the certification of the partite of
# its payments' credits (its links are gone: nothing else is certified before)
PAYMENT_PARTITE = ((reconciliation, "detect_milling"),)


@pytest.mark.django_db(transaction=True)
@pytest.mark.parametrize("path", ["void", "confirm"])
@pytest.mark.parametrize("first", ["document", "correction"])
def test_the_void_or_the_confirmation_of_a_document_racing_the_oil_correction_of_a_partita_of_its_payment_never_deadlocks(
        monkeypatch, path, first):
    """The payment of 10.00 pays 5.00 of the delivered partita R, whose molenda is not certified; its document's
    link to R was removed. Voiding or confirming the document refreshes the payment's items and those of R, the
    partita of its credit (what the payment's document certifies of R changes), and writes R's item; an oil
    correction holds R FOR UPDATE and writes the same item. They take the partite of the payments' credits with
    those of the links."""
    customer, office, admin = _certification_setup()
    ticket = _delivered_partita(customer, office)
    credit = PartitaCredit.objects.get(ticket=ticket)
    kind = {"kind": FiscalDocument.KIND_OTHER, "other_kind": FiscalDocument.OTHER_OTHER,
            "notes": "Ricevuta del frantoio"} if path == "confirm" else {}
    document = FiscalDocumentFactory(customer=customer, amount=D("10.00"), **kind)
    _pos_payment(customer, document, allocations=[{"credit_id": credit.id, "amount": "5.00"}])
    credits.unlink_credit(document.id, FiscalDocumentCredit.objects.get(document=document).id, actor=None)
    _day_after_the_delivery(ticket)
    call = (partial(credits.void_document, document.id, ENTRY_ERROR, actor=admin) if path == "void"
            else partial(credits.confirm_document, document.id, actor=admin))
    document_path = ("document", call, PAYMENT_PARTITE)
    correction = ("correction", partial(_correct_oil, ticket, admin), CORRECTION_LOCKS)
    leader, follower = (document_path, correction) if first == "document" else (correction, document_path)
    result = interleave(monkeypatch, leader, follower, refusals=REFUSALS + (compliance.ComplianceError,))
    assert not result["errors"], result
    assert result["overlap"] == "follower_waiting", result  # the same first lock: the partita
    assert result["outcomes"] == {"document": "ok", "correction": "ok"}
    assert MillingBatch.objects.get(ticket=ticket).oil_liters == D("41.00")
    assert _milling_items(ticket) == [ReconciliationItem.STATUS_OPEN]
    connection.close()


@pytest.mark.django_db(transaction=True)
def test_an_advance_allocated_at_a_delivery_racing_the_oil_correction_of_a_partita_of_its_document_never_deadlocks(
        monkeypatch):
    """The customer's advance of 10.00 has a document that links its delivered partita P, whose molenda is not
    certified. The delivery of its partita Q allocates the advance to Q's credit and refreshes the payment's
    items, writing P's item; an oil correction holds P FOR UPDATE and writes the same item. The delivery holds
    Q: it takes P without waiting (SKIP LOCKED, as the advances), and leaves an advance whose partite another
    transaction holds."""
    customer, office, admin = _certification_setup()
    paid_partita = _delivered_partita(customer, office)
    document = FiscalDocumentFactory(customer=customer, amount=D("10.00"))
    credits.link_credit(document.id, {"ticket_id": paid_partita.id, "amount": "10.00"}, actor=None)
    advance = _pos_payment(customer, document)
    ticket = _milled_with_tins(customer)
    _day_after_the_delivery(paid_partita)
    delivery = ("delivery", partial(molenda.record, ticket.id, actor=office, payment_mode="oil", covered=["auto-0"],
                                    tank_id=_mill_tank().id), ((credits, "_apply_allocations"),))
    correction = ("correction", partial(_correct_oil, paid_partita, admin), CORRECTION_LOCKS)
    result = interleave(monkeypatch, delivery, correction, refusals=REFUSALS + (molenda.DeliveryError,
                                                                                   compliance.ComplianceError))
    assert not result["errors"], result
    assert result["overlap"] == "follower_waiting", result  # the delivery took P first
    assert result["outcomes"] == {"delivery": "ok", "correction": "ok"}
    allocation = PaymentAllocation.objects.get(payment=advance)
    assert (allocation.credit.ticket_id, allocation.amount) == (ticket.id, D("8.00"))
    assert _milling_items(paid_partita) == [ReconciliationItem.STATUS_OPEN]
    connection.close()


def _advance_paying(customer, credit):
    """A POS payment of 10.00 whose document is still to be issued, 5.00 of it on ``credit``: 5.00 left as an
    advance."""
    body = {"customer_id": customer.id, "amount": "10.00", "method": "pos", "auto_allocate": False,
            "document_pending_reason": "Ricevuta da emettere", "allocations": [{"credit_id": credit.id, "amount": "5.00"}]}
    return credits.record_payment(body, actor=None)[0]


@pytest.mark.django_db(transaction=True)
@pytest.mark.parametrize("path", ["allocate", "unallocate"])
@pytest.mark.parametrize("first", ["payment", "correction"])
def test_an_allocation_of_a_payment_racing_the_oil_correction_of_a_partita_it_already_pays_never_deadlocks(
        monkeypatch, path, first):
    """The payment of 10.00, its document still to be issued, pays 5.00 of the delivered partita R, whose molenda is not
    certified. Allocating 3.00 of it to another partita, or removing that allocation, refreshes the payment's
    items and those of R, the partita of its earlier allocation, writing R's item; an oil correction holds R
    FOR UPDATE and writes the same item. The allocation takes the partite of the payment's allocations with
    those of its document."""
    customer, office, admin = _certification_setup()
    ticket = _delivered_partita(customer, office)
    _other, other_credit = collected_partita(customer)
    paid = _advance_paying(customer, PartitaCredit.objects.get(ticket=ticket))
    if path == "unallocate":
        credits.allocate(paid.id, {"credit_id": other_credit.id, "amount": "3.00"}, actor=None)
    _day_after_the_delivery(ticket)
    call = (partial(credits.allocate, paid.id, {"credit_id": other_credit.id, "amount": "3.00"}, actor=None)
            if path == "allocate" else
            lambda: credits.unallocate(paid.id, PaymentAllocation.objects.get(payment=paid, credit=other_credit).id,
                                       actor=None))
    payment_path = ("payment", call, REFRESHED_ITEMS)
    correction = ("correction", partial(_correct_oil, ticket, admin), CORRECTION_LOCKS)
    leader, follower = (payment_path, correction) if first == "payment" else (correction, payment_path)
    result = interleave(monkeypatch, leader, follower, refusals=REFUSALS + (compliance.ComplianceError,))
    assert not result["errors"], result
    assert result["overlap"] == "follower_waiting", result  # the same first lock: the partita
    assert result["outcomes"] == {"payment": "ok", "correction": "ok"}
    assert MillingBatch.objects.get(ticket=ticket).oil_liters == D("41.00")
    on_other = PaymentAllocation.objects.filter(payment=paid, credit=other_credit).values_list("amount", flat=True)
    assert list(on_other) == ([D("3.00")] if path == "allocate" else [])
    assert _milling_items(ticket) == [ReconciliationItem.STATUS_OPEN]
    connection.close()


@pytest.mark.django_db(transaction=True)
def test_an_advance_allocated_at_a_delivery_racing_the_oil_correction_of_a_partita_it_already_pays_never_deadlocks(
        monkeypatch):
    """The customer's payment of 10.00, its document still to be issued, pays 5.00 of its delivered partita P, whose molenda
    is not certified. The delivery of its partita Q allocates the other 5.00 to Q's credit and refreshes the
    payment's items, writing P's item; an oil correction holds P FOR UPDATE and writes the same item. The delivery
    takes P, the partita of the payment's allocation, without waiting (SKIP LOCKED) before the advance."""
    customer, office, admin = _certification_setup()
    paid_partita = _delivered_partita(customer, office)
    advance = _advance_paying(customer, PartitaCredit.objects.get(ticket=paid_partita))
    ticket = _milled_with_tins(customer)
    _day_after_the_delivery(paid_partita)
    delivery = ("delivery", partial(molenda.record, ticket.id, actor=office, payment_mode="oil", covered=["auto-0"],
                                    tank_id=_mill_tank().id), ((credits, "_apply_allocations"),))
    correction = ("correction", partial(_correct_oil, paid_partita, admin), CORRECTION_LOCKS)
    result = interleave(monkeypatch, delivery, correction, refusals=REFUSALS + (molenda.DeliveryError,
                                                                                   compliance.ComplianceError))
    assert not result["errors"], result
    assert result["overlap"] == "follower_waiting", result  # the delivery took P first
    assert result["outcomes"] == {"delivery": "ok", "correction": "ok"}
    assert PaymentAllocation.objects.get(payment=advance, credit__ticket=ticket).amount == D("5.00")
    assert _milling_items(paid_partita) == [ReconciliationItem.STATUS_OPEN]
    connection.close()
