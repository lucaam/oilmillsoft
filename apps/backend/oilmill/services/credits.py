"""Credits of the partite, payments and their fiscal documents. Residual = amount due less the allocations
of the payments not voided; every payment has a fiscal document or the reason it is still to be issued.
Cash at or above ``CASH_LIMIT`` is refused, the customer's cash near it within the window asks a note
(D.Lgs. 231/2007 art. 49). Amounts are gross, Decimal at the cent. Lock order (§1.4): the customer FOR NO
KEY UPDATE first, then the payment, the partite of its credits and documents, the credits by id, the
documents, the reconciliation items.
"""

from datetime import date, timedelta
from decimal import ROUND_HALF_UP, Decimal, InvalidOperation
from functools import partial

from django.db import IntegrityError, transaction
from django.db.models import Min, Sum
from django.utils import timezone

from ..errors import DomainError
from ..models import (
    VOID_FISCAL_CANCELLATION,
    VOID_KIND_CHOICES,
    AdminPolicy,
    BulkOilSale,
    ByProductSale,
    Campaign,
    Customer,
    EInvoice,
    FiscalDocument,
    FiscalDocumentCredit,
    OilSettlement,
    PartitaCharge,
    PartitaCredit,
    Payment,
    PaymentAllocation,
    QueueTicket,
    RetailSale,
)
from . import common, staff_alerts, thresholds
from .audit import record as audit
from .common import CENT, quantize, refresh_reconciliation, text, user_or_none
from .einvoicing.common import visible_fiscal_documents
from .partita import is_third_party, require_third_party

ZERO = Decimal("0.00")
MAX_AMOUNT = Decimal("99999999.99")
REASON_MIN_LENGTH = 10
REASON_MAX_LENGTH = 200
CUSTOMER_TYPE_PERSON = 1
CUSTOMER_TYPE_COMPANY = 2
MAX_TERMS_DAYS = 365

STATE_OPEN = "open"
STATE_OVERDUE = "overdue"


class CreditError(DomainError):
    """A credit operation refused: HTTP ``status``, a stable ``code``, ``extra`` data (ids
    and amounts as strings). The queue view answers ``{"detail", "code", **extra}``."""

    default_detail = "Operazione sui crediti non consentita."


# --- values --------------------------------------------------------------------------------


def parse_amount(value, field="amount", *, required=True, maximum=MAX_AMOUNT):
    """A positive amount at the cent, at most ``maximum``."""
    if value is None or value == "":
        if required:
            raise CreditError(400, "invalid_amount", f"Importo mancante ({field}).", field=field)
        return None
    if isinstance(value, bool):
        raise CreditError(400, "invalid_decimal", f"Importo non valido ({field}).", field=field)
    try:
        number = Decimal(str(value).strip())
    except (InvalidOperation, ValueError):
        raise CreditError(400, "invalid_decimal", f"Importo non valido ({field}).", field=field) from None
    if not number.is_finite():
        raise CreditError(400, "invalid_decimal", f"Importo non valido ({field}).", field=field)
    try:
        rounded = number.quantize(CENT, rounding=ROUND_HALF_UP)
    except InvalidOperation:
        raise CreditError(400, "invalid_amount", f"Importo troppo grande ({field}).", field=field) from None
    if rounded != number:
        raise CreditError(400, "invalid_decimal", f"Al massimo due decimali ({field}).", field=field)
    if rounded <= 0 or rounded > maximum:
        raise CreditError(400, "invalid_amount", f"L'importo deve essere maggiore di zero ({field}).", field=field)
    return rounded


parse_day = partial(common.parse_day, error=CreditError, details={"invalid": "Data non valida ({field})."})


def is_choice(value, choices) -> bool:
    """``value`` is one of the codes of ``choices`` (Django choices, or a collection of codes): a
    list or an object sent where a code is expected is a 400 of the caller, never the TypeError
    of a dict lookup (500)."""
    if not isinstance(value, str):
        return False
    return any(value == (choice[0] if isinstance(choice, (list, tuple)) else choice) for choice in choices)


def reason_text(value, *, code, field="reason", minimum=REASON_MIN_LENGTH):
    """A free reason of at least ``minimum`` characters and at most 200."""
    reason = value.strip() if isinstance(value, str) else ""
    if len(reason) < minimum:
        raise CreditError(400, code, f"Scrivi un motivo di almeno {minimum} caratteri.", field=field, min_length=minimum)
    if len(reason) > REASON_MAX_LENGTH:
        raise CreditError(400, "reason_too_long", f"Il motivo supera i {REASON_MAX_LENGTH} caratteri.", field=field)
    return reason


def is_b2b(customer) -> bool:
    """A business customer (R11): a VAT number, or the company type."""
    return bool((customer.vat_number or "").strip()) or customer.customer_type == CUSTOMER_TYPE_COMPANY


def customer_kind(customer) -> str:
    if customer.customer_type == CUSTOMER_TYPE_COMPANY or (customer.vat_number or "").strip():
        return "company"
    if customer.customer_type == CUSTOMER_TYPE_PERSON:
        return "person"
    return "unknown"


def _publish_credit(credit_id):
    staff_alerts.publish("credit.updated", id=credit_id)


# --- residuals and due dates -------------------------------------------------------------------


def allocated_amount(credit) -> Decimal:
    total = PaymentAllocation.objects.filter(credit=credit, payment__voided_at__isnull=True).aggregate(
        total=Sum("amount")
    )["total"]
    return quantize(total or ZERO)


def residual_of(credit) -> Decimal:
    return quantize(credit.amount_due - allocated_amount(credit))


def payment_allocated(payment) -> Decimal:
    total = payment.allocations.aggregate(total=Sum("amount"))["total"]
    return quantize(total or ZERO)


def _base_date(credit, *, b2b):
    """The day the terms run from: for a B2B customer the first invoice linked to the credit
    (the approximation of its receipt, R11), else the delivery, else the pickup."""
    if b2b and credit.pk:
        first = FiscalDocumentCredit.objects.filter(
            credit=credit, document__kind=FiscalDocument.KIND_INVOICE, document__voided_at__isnull=True
        ).aggregate(first=Min("document__issued_on"))["first"]
        if first is not None:
            return first
    settlement = OilSettlement.objects.filter(ticket_id=credit.ticket_id).only("delivered_at").first()
    if settlement is not None and settlement.delivered_at is not None:
        return timezone.localtime(settlement.delivered_at).date()
    if credit.created_at is not None:
        return timezone.localtime(credit.created_at).date()
    return timezone.localdate()


def threshold(code, *, on=None) -> Decimal:
    """The legal threshold ``code`` in force ``on`` (services.thresholds); a missing one is a 409
    ``threshold_missing {threshold}`` (the superuser adds it), never a 500 nor a silent default."""
    try:
        return thresholds.value(code, on=on)
    except thresholds.ThresholdMissing as exc:
        raise CreditError(409, "threshold_missing", str(exc), threshold=code) from None


def terms_for(customer, campaign, base, policy=None):
    """``(due_date, days, basis)`` of a credit of ``customer`` from ``base`` (payments §2.4):
    the customer's own days (beyond ``B2B_TERMS_AGREEMENT_OVER`` for a business only with the
    written agreement), then the members' rule, then the B2B or private days of the policy."""
    policy = policy or AdminPolicy.get_current()
    b2b = is_b2b(customer)
    days = customer.payment_terms_days
    if days is not None:
        over = int(threshold(thresholds.B2B_TERMS_AGREEMENT_OVER, on=base))
        agreed = bool((customer.payment_terms_agreement or "").strip())
        if not (b2b and days > over and not agreed):
            basis = PartitaCredit.TERMS_AGREEMENT if (b2b and days > over) else PartitaCredit.TERMS_CUSTOMER
            return base + timedelta(days=days), days, basis
    if customer.is_member and policy.member_due_rule == AdminPolicy.MEMBER_DUE_CAMPAIGN_END:
        due = max(campaign.end_date, base)
        return due, (due - base).days, PartitaCredit.TERMS_MEMBER
    if customer.is_member and policy.member_due_rule == AdminPolicy.MEMBER_DUE_DAYS and policy.member_payment_terms_days is not None:
        days = policy.member_payment_terms_days
        return base + timedelta(days=days), days, PartitaCredit.TERMS_MEMBER
    if b2b:
        days = policy.payment_terms_b2b_days
        return base + timedelta(days=days), days, PartitaCredit.TERMS_B2B
    days = policy.payment_terms_private_days
    return base + timedelta(days=days), days, PartitaCredit.TERMS_PRIVATE


def _refresh_due(credit, policy=None):
    """Recompute the due date (not for one an administrator agreed by hand)."""
    if credit.agreement_note:
        return
    customer = credit.customer
    base = _base_date(credit, b2b=is_b2b(customer))
    credit.due_date, credit.terms_days, credit.terms_basis = terms_for(customer, credit.campaign, base, policy)


def _sync_status(credit, residual):
    """open / settled from the residual; a cancelled credit stays cancelled."""
    if credit.status == PartitaCredit.STATUS_CANCELLED:
        return
    if credit.amount_due > 0 and residual <= 0:
        credit.status = PartitaCredit.STATUS_SETTLED
        credit.settled_at = credit.settled_at or timezone.now()
    else:
        credit.status = PartitaCredit.STATUS_OPEN
        credit.settled_at = None


def _save_credit(credit, *fields):
    _sync_status(credit, residual_of(credit))
    credit.save(update_fields=sorted({"status", "settled_at", *fields}))


def _credit_snapshot(credit):
    return {
        "amount_due": text(credit.amount_due),
        "is_provisional": credit.is_provisional,
        "status": credit.status,
        "due_date": credit.due_date.isoformat() if credit.due_date else None,
    }


# --- hooks ------------------------------------------------------------------------------------


def lock_customer(customer_id):
    """The customer's row locked FOR NO KEY UPDATE, or None (§1.4: the customer first, before the
    partite, the tanks, the payments and the credits). It serialises the writers of the customer's
    money: two payments (the cash already received in the window, R6), a payment and an e-invoice's
    generation or an RT document of the customer. Never FOR UPDATE: the
    foreign keys are deferred, and a path that holds a partita, a credit or a payment and writes a
    row citing the customer (the pickup's credit, a FiscalDocument, a reconciliation item) takes the
    customer FOR KEY SHARE at its commit; FOR UPDATE would make it wait for this holder, which waits
    for that partita or credit (a deadlock). FOR NO KEY UPDATE conflicts with the other writers'
    lock and with an UPDATE of the row, never with a KEY SHARE."""
    if customer_id is None:
        return None
    return Customer.objects.select_for_update(of=("self",), no_key=True).filter(pk=customer_id).first()


def lock_customers(customer_ids) -> dict:
    """``{id: customer}`` of ``customer_ids`` locked one by one by increasing id (``lock_customer``)."""
    locked = {}
    for pk in sorted(customer_ids):
        customer = lock_customer(pk)
        if customer is not None:
            locked[pk] = customer
    return locked


def _locked_credit(ticket_id):
    return PartitaCredit.objects.select_for_update(of=("self",)).select_related("customer", "campaign").filter(
        ticket_id=ticket_id
    ).first()


def _release_excess(credit, amount, *, actor):
    """Allocations above ``amount`` go back to their payments (as advances), the most recent
    first, each with an audit."""
    excess = allocated_amount(credit) - amount
    if excess <= 0:
        return
    allocations = (
        PaymentAllocation.objects.select_for_update(of=("self",))
        .filter(credit=credit, payment__voided_at__isnull=True)
        .order_by("-created_at", "-id")
    )
    for allocation in allocations:
        if excess <= 0:
            break
        released = min(allocation.amount, excess)
        if released == allocation.amount:
            allocation.delete()
        else:
            allocation.amount = quantize(allocation.amount - released)
            allocation.save(update_fields=["amount"])
        excess -= released
        audit(
            "payment.unallocated",
            {"payment_id": allocation.payment_id, "credit_id": credit.id, "ticket_id": credit.ticket_id,
             "amount": text(released), "cause": "amount_changed"},
            actor=actor, target=credit,
        )


def _upsert_credit(ticket, amount, *, provisional, actor, cause):
    """The credit of ``ticket`` at ``amount``: created when missing (none for 0), otherwise
    updated (reopened when cancelled, the excess given back, ``cancelled`` at 0)."""
    amount = quantize(amount)
    credit = _locked_credit(ticket.pk)
    policy = AdminPolicy.get_current()
    if credit is None:
        if amount <= 0:
            return None
        credit = PartitaCredit.objects.create(
            ticket=ticket, customer=ticket.customer, campaign=ticket.campaign, amount_due=amount,
            is_provisional=provisional, created_by=user_or_none(actor),
        )
        _refresh_due(credit, policy)
        _save_credit(credit, "due_date", "terms_days", "terms_basis")
        audit(
            "credit.opened",
            {"credit_id": credit.id, "ticket_id": ticket.id, "queue_number": ticket.queue_number,
             "customer_number": ticket.customer.customer_number, "amount_due": text(amount),
             "is_provisional": provisional, "due_date": credit.due_date.isoformat() if credit.due_date else None,
             "cause": cause},
            actor=actor, target=credit, after=_credit_snapshot(credit),
        )
        refresh_reconciliation(ticket=ticket)
        _publish_credit(credit.id)
        return credit

    before = _credit_snapshot(credit)
    if amount == credit.amount_due and provisional == credit.is_provisional and credit.status != PartitaCredit.STATUS_CANCELLED:
        return credit
    if amount <= 0:
        _release_excess(credit, ZERO, actor=actor)
        credit.amount_due = ZERO
        credit.status = PartitaCredit.STATUS_CANCELLED
        credit.settled_at = None
    else:
        _release_excess(credit, amount, actor=actor)
        credit.amount_due = amount
        if credit.status == PartitaCredit.STATUS_CANCELLED:
            credit.status = PartitaCredit.STATUS_OPEN
    credit.is_provisional = provisional
    _refresh_due(credit, policy)
    _save_credit(credit, "amount_due", "is_provisional", "due_date", "terms_days", "terms_basis")
    audit(
        "credit.amount_changed",
        {"credit_id": credit.id, "ticket_id": ticket.id, "queue_number": ticket.queue_number,
         "customer_number": ticket.customer.customer_number, "before": before["amount_due"],
         "after": text(credit.amount_due), "is_provisional": provisional, "cause": cause},
        actor=actor, target=credit, before=before, after=_credit_snapshot(credit),
    )
    refresh_reconciliation(ticket=ticket)
    for link in credit.document_links.select_related("document"):  # "linked only to cancelled credits"
        refresh_reconciliation(document=link.document)
    _publish_credit(credit.id)
    return credit


def _gross(value):
    """A gross amount, refused when it cannot be computed (prices without VAT, an item without
    its rate and no ``DEFAULT_VAT_RATE`` in force): never a net amount taken for a gross one."""
    if value is None:
        raise CreditError(409, "threshold_missing", "Aliquota IVA di default non definita: impossibile calcolare il lordo.",
                          threshold=thresholds.DEFAULT_VAT_RATE)
    return quantize(value)


def _charges_total(ticket) -> Decimal:
    """The gross total of the partita's charges."""
    from . import pricing  # at call time: pricing calls these hooks

    return _gross(pricing.summary(ticket)["total_gross"])


def delivery_amounts(settlement) -> dict:
    """``{"total", "oil", "cash"}`` gross of a delivery (Decimal): ``pricing.delivery_amounts``
    on the partita's charges; 409 ``threshold_missing`` when a gross cannot be computed."""
    from . import pricing

    # the partita as stored now: the delivery's caller holds an instance from before the charges
    # closed (pricing.close locks and saves its own), whose lines would read as still open
    ticket = QueueTicket.objects.select_related("customer", "charges_closed_by").get(pk=settlement.ticket_id)
    amounts = pricing.delivery_amounts(settlement, pricing.summary(ticket))
    return {key: _gross(value) for key, value in amounts.items()}


def on_delivered(settlement, *, actor):
    """The final credit of a delivered partita, the gross of its lines paid in cash, with the advances on it."""
    credit = _upsert_credit(settlement.ticket, delivery_amounts(settlement)["cash"], provisional=False, actor=actor,
                            cause="delivered")
    if credit is not None:
        _allocate_advances(credit, actor=actor)
    return credit


def on_collected(ticket, *, actor):
    """A pickup without delivery: a provisional credit of the charges' total (payments §2.2).
    A delivered partita has its credit from ``on_delivered``; an own partita none."""
    if not is_third_party(ticket) or OilSettlement.objects.filter(ticket_id=ticket.pk).exists():
        return None
    return _upsert_credit(ticket, _charges_total(ticket), provisional=True, actor=actor, cause="collected")


def on_amount_changed(ticket, *, actor):
    """The charges were closed or reopened: the provisional credit of a collected partita
    follows their total (one is opened when the charges were at 0 at the pickup). A partita not
    collected owes nothing yet: its credit (cancelled by an undone pickup) stays as it is."""
    if not is_third_party(ticket) or ticket.status != QueueTicket.STATUS_COLLECTED or OilSettlement.objects.filter(
            ticket_id=ticket.pk).exists():
        return None
    credit = PartitaCredit.objects.filter(ticket_id=ticket.pk).only("id", "is_provisional").first()
    if credit is not None and not credit.is_provisional:
        return None
    return _upsert_credit(ticket, _charges_total(ticket), provisional=True, actor=actor, cause="charges")


def on_delivery_undone(ticket, *, actor):
    """The delivery was undone: refused while payments are allocated to the credit (they
    are voided or moved first), else the credit is cancelled."""
    credit = _locked_credit(ticket.pk)
    if credit is None:
        return None
    return _cancel(credit, ticket, actor=actor, cause="delivery_undone",
                   refusal="La partita ha incassi imputati: stornali o spostali prima di annullare la consegna.")


def on_pickup_undone(ticket, *, actor):
    """A pickup without delivery undone (collected → completed, e.g. the queue's undo): its
    provisional credit is cancelled, and refused (409 ``credit_has_payments``, the move rolls
    back) while payments are allocated to it. A delivered partita is left to the delivery's
    own undo (``on_delivery_undone``). Called by ``queue.transition`` (collected → completed),
    after the ticket is saved, inside its transaction. An own partita has no credit."""
    if not is_third_party(ticket):
        return None
    if not PartitaCredit.objects.filter(ticket_id=ticket.pk, is_provisional=True).exclude(
        status=PartitaCredit.STATUS_CANCELLED
    ).exists():
        return None
    if OilSettlement.objects.filter(ticket_id=ticket.pk).exists():
        return None
    credit = _locked_credit(ticket.pk)
    return _cancel(credit, ticket, actor=actor, cause="pickup_undone",
                   refusal="La partita ha incassi imputati: stornali o spostali prima di annullare il ritiro.")


def _cancel(credit, ticket, *, actor, cause, refusal):
    allocated = allocated_amount(credit)
    if allocated > 0:
        raise CreditError(409, "credit_has_payments", refusal, credit_id=credit.id, allocated=text(allocated))
    if credit.status == PartitaCredit.STATUS_CANCELLED:
        return credit
    before = _credit_snapshot(credit)
    credit.status = PartitaCredit.STATUS_CANCELLED
    credit.settled_at = None
    credit.save(update_fields=["status", "settled_at"])
    audit(
        "credit.cancelled",
        {"credit_id": credit.id, "ticket_id": ticket.id, "queue_number": ticket.queue_number,
         "customer_number": credit.customer.customer_number, "amount_due": text(credit.amount_due),
         "cause": cause},
        actor=actor, target=credit, before=before, after=_credit_snapshot(credit),
    )
    refresh_reconciliation(ticket=ticket)
    for link in credit.document_links.all():
        refresh_reconciliation(document=link.document)
    _publish_credit(credit.id)
    return credit


# --- reads ------------------------------------------------------------------------------------


def open_residuals(customer_ids=None):
    """``[(credit_id, customer_id, ticket_id, residual, due_date)]`` of the open credits with a
    residual, in one query."""
    queryset = PartitaCredit.objects.with_residual().open().filter(residual__gt=0)
    if customer_ids is not None:
        queryset = queryset.filter(customer_id__in=list(customer_ids))
    return list(queryset.values_list("id", "customer_id", "ticket_id", "residual", "due_date"))


def overdue_days(due, today=None) -> int:
    today = today or timezone.localdate()
    return max(0, (today - due).days) if due is not None else 0


def summaries(customer_ids) -> dict:
    """``{customer_id: {"state": "open"|"overdue", "residual", "overdue_days"}}`` of the
    customers with an open residual (the others are left out), in one query."""
    ids = [customer_id for customer_id in customer_ids if customer_id is not None]
    if not ids:
        return {}
    today = timezone.localdate()
    totals = {}
    for _credit_id, customer_id, _ticket_id, residual, due in open_residuals(ids):
        entry = totals.setdefault(customer_id, {"residual": ZERO, "oldest_due": None})
        entry["residual"] += residual
        if due is not None and (entry["oldest_due"] is None or due < entry["oldest_due"]):
            entry["oldest_due"] = due
    result = {}
    for customer_id, entry in totals.items():
        days = overdue_days(entry["oldest_due"], today) if entry["oldest_due"] else 0
        result[customer_id] = {
            "state": STATE_OVERDUE if days > 0 else STATE_OPEN,
            "residual": text(entry["residual"]),
            "overdue_days": days,
        }
    return result


def customer_residual(customer_id) -> Decimal:
    return quantize(sum((row[3] for row in open_residuals([customer_id])), ZERO))


def customer_advances(customer_id) -> Decimal:
    """What the customer paid and is not allocated yet (advances), every campaign."""
    return unallocated_by_customer([customer_id]).get(customer_id, ZERO)


def pickup_check(ticket) -> dict:
    """What a pickup of ``ticket`` would leave open (STAFF, before the move): the customer's
    open residual plus this partita's charges when it has no credit yet (an estimate), net of
    the advances not allocated yet (payments §2.4: an advance at the olives' delivery). 409
    ``own_partita_not_supported`` for an own partita."""
    require_third_party(ticket)
    customer_open = customer_residual(ticket.customer_id)
    credit = PartitaCredit.objects.filter(ticket_id=ticket.pk).first()
    if credit is None and not OilSettlement.objects.filter(ticket_id=ticket.pk).exists():
        partita = _charges_total(ticket)
        estimated = True
    else:
        partita = residual_of(credit) if credit is not None and credit.status == PartitaCredit.STATUS_OPEN else ZERO
        estimated = False
        customer_open = customer_open - partita  # already in the customer's residual
    advances = customer_advances(ticket.customer_id)
    gross = max(customer_open, ZERO) + partita
    return {
        "ticket_id": ticket.pk,
        "customer_id": ticket.customer_id,
        "partita_amount": text(partita),
        "partita_estimated": estimated,
        "other_residual": text(max(customer_open, ZERO)),
        "advances": text(advances),
        "residual": text(max(gross - advances, ZERO)),
    }


def pickup_warnings(ticket, *, user) -> list:
    """``open_balance`` when the customer still owes money after the pickup, net of its
    advances: with the residual for the STAFF, without it for anyone else; the policy
    ``block_tablet`` refuses the pickup of a non-STAFF user (without amounts)."""
    from ..permissions import STAFF, has_role

    if not is_third_party(ticket):  # the mill's own partita leaves no balance
        return []
    residual = customer_residual(ticket.customer_id)
    if residual > 0:
        residual = max(residual - customer_advances(ticket.customer_id), ZERO)
    if residual <= 0:
        return []
    if has_role(user, *STAFF):
        return [{"code": "open_balance", "severity": "warning", "residual": text(residual)}]
    if AdminPolicy.get_current().pickup_open_balance_policy == AdminPolicy.PICKUP_BLOCK_TABLET:
        raise CreditError(409, "open_balance", "Saldo da regolare in ufficio prima del ritiro.", ticket_id=ticket.pk)
    staff_alerts.publish("pickup.open_balance", actor=user, ticket_id=ticket.pk)
    return [{"code": "open_balance", "severity": "warning"}]


# --- payments ---------------------------------------------------------------------------------


def _lock_partite_of(credit_ids, ticket_ids=()):
    """The partite of ``credit_ids`` and ``ticket_ids`` locked by id, after the payment, before the credits (§1.4)."""
    # a row citing a partita (a document's link, a reconciliation item) takes it FOR KEY SHARE at the
    # commit (deferred foreign keys), which would wait for the queue and the molenda that hold it FOR
    # UPDATE and then wait for its credit: a deadlock. FOR NO KEY UPDATE waits for theirs, and the
    # KEY SHARE of another commit never waits for it
    partite = set(ticket_ids) | set(PartitaCredit.objects.filter(pk__in=list(credit_ids), ticket__isnull=False)
                                    .values_list("ticket_id", flat=True))
    list(QueueTicket.objects.select_for_update(no_key=True).filter(pk__in=partite).order_by("id").values_list("id", flat=True))


def document_partite(document_id) -> set:
    """The partite a document's links name: its reconciliation refresh writes their items."""
    if document_id is None:
        return set()
    links = FiscalDocumentCredit.objects.filter(document_id=document_id, ticket__isnull=False)
    return set(links.values_list("ticket_id", flat=True))


def _payments_partite(payments) -> set:
    """The partite of the payments' credits: the refresh of a payment writes their items."""
    allocations = PaymentAllocation.objects.filter(payment__in=list(payments), credit__ticket__isnull=False)
    return set(allocations.values_list("credit__ticket_id", flat=True))


def _payment_partite(payment) -> set:
    """The partite of the payment's document and of its credits."""
    return document_partite(payment.fiscal_document_id) | _payments_partite([payment])


def _lock_free_partite(ticket_ids) -> bool:
    """Whether the partite are all locked now, FOR NO KEY UPDATE and without waiting for those another transaction holds."""
    ids = set(ticket_ids)
    locked = QueueTicket.objects.select_for_update(no_key=True, skip_locked=True).filter(pk__in=ids).values_list("id", flat=True)
    return set(locked) == ids


def lock_document_payments(document_id) -> list:
    """The payments of a document, locked by id."""
    return list(Payment.objects.select_for_update(of=("self",)).filter(fiscal_document_id=document_id).order_by("id"))


def document_customers(document_id) -> set:
    """The customers of a document and of its payments, read without a lock: its void locks them first (§1.4)."""
    found = set(Payment.objects.filter(fiscal_document_id=document_id).values_list("customer_id", flat=True))
    found |= set(FiscalDocument.objects.filter(pk=document_id).values_list("customer_id", flat=True))
    return {pk for pk in found if pk is not None}


def locked_credits(credit_ids, *, ticket_ids=()):
    """The credits, locked by increasing id after their partite and ``ticket_ids`` (§1.4 point 10)."""
    ids = sorted(set(credit_ids))
    _lock_partite_of(ids, ticket_ids)
    if not ids:
        return {}
    credits = PartitaCredit.objects.select_for_update(of=("self",)).select_related("customer", "campaign", "ticket").filter(
        pk__in=ids
    ).order_by("id")
    return {credit.id: credit for credit in credits}


def _parse_allocations(raw):
    if raw in (None, ""):
        return None
    if not isinstance(raw, list):
        raise CreditError(400, "invalid_allocation", "Le imputazioni devono essere un elenco.")
    parsed = []
    for entry in raw:
        if not isinstance(entry, dict):
            raise CreditError(400, "invalid_allocation", "Imputazione non valida.")
        credit_id = entry.get("credit_id")
        if isinstance(credit_id, str) and credit_id.strip().isdigit():
            credit_id = int(credit_id)
        if not isinstance(credit_id, int) or isinstance(credit_id, bool):
            raise CreditError(400, "invalid_allocation", "Imputazione senza credito.")
        parsed.append((credit_id, parse_amount(entry.get("amount"), "allocations.amount")))
    if len({credit_id for credit_id, _ in parsed}) != len(parsed):
        raise CreditError(400, "invalid_allocation", "Un credito compare due volte nelle imputazioni.")
    return parsed


def _cash_on_credit(credit_id, *, exclude_payment=None) -> Decimal:
    queryset = PaymentAllocation.objects.filter(
        credit_id=credit_id, payment__method=Payment.METHOD_CASH, payment__voided_at__isnull=True
    )
    if exclude_payment is not None:
        queryset = queryset.exclude(payment_id=exclude_payment)
    return quantize(queryset.aggregate(total=Sum("amount"))["total"] or ZERO)


def _cash_limit(day) -> Decimal:
    return quantize(threshold(thresholds.CASH_LIMIT, on=day))


def cash_split_warning(total, limit, day, window_days) -> dict:
    """``cash_split_suspect`` of the cash ``total`` around ``day``: the window runs both ways (a payment recorded late
    still meets the cash of the days after it)."""
    return {"code": "cash_split_suspect", "severity": "warning", "total": text(total), "limit": text(limit),
            "window_days": window_days, "window_from": (day - timedelta(days=window_days)).isoformat(),
            "window_to": (day + timedelta(days=window_days)).isoformat()}


def cash_in_window(customer, day, window_days) -> Decimal:
    """The customer's cash within ``window_days`` of ``day`` (R6, ``cash_split_suspect``): the
    payments in cash, the by-product sales in cash (their gross ``amount``) and the cash of
    the counter sales confirmed, none voided. One sum for all: a payment counts the
    sales and a sale the payments (services.byproducts, services.retail). The callers hold the
    customer's lock (§1.4)."""
    since, until = day - timedelta(days=window_days), day + timedelta(days=window_days)
    payments = Payment.objects.filter(
        customer=customer, method=Payment.METHOD_CASH, voided_at__isnull=True, received_on__gte=since, received_on__lte=until,
    ).aggregate(total=Sum("amount"))["total"]
    # the by-product lines of a counter sale count with the cash of the counter sale
    sales = ByProductSale.objects.filter(
        customer=customer, method=Payment.METHOD_CASH, voided_at__isnull=True, sold_on__gte=since, sold_on__lte=until,
        retail_sale__isnull=True,
    ).aggregate(total=Sum("amount"))["total"]
    counter = RetailSale.objects.filter(
        customer=customer, status=RetailSale.STATUS_CONFIRMED, sold_on__gte=since, sold_on__lte=until,
    ).aggregate(total=Sum("amount_cash"))["total"]
    return quantize((payments or ZERO) + (sales or ZERO) + (counter or ZERO))


def _check_cash(customer, received_on, amount, plan, *, acknowledge, notes, policy):
    """R6: no cash payment, nor cash of one partita, at or above the limit; the customer's cash
    within the window (payments and by-product sales, ``cash_in_window``) reaching it only with
    ``cash_split_suspect`` acknowledged and a note. Returns the acknowledged codes."""
    limit = _cash_limit(received_on)
    if amount >= limit:
        raise CreditError(400, "cash_limit", f"Pagamento in contanti non ammesso da {limit} € in su.", limit=text(limit))
    for credit, share in plan:
        if _cash_on_credit(credit.id) + share >= limit:
            raise CreditError(400, "cash_limit", f"I contanti imputati alla partita raggiungerebbero {limit} €.",
                              limit=text(limit), credit_id=credit.id, ticket_id=credit.ticket_id)
    window = policy.cash_split_window_days
    total = quantize(cash_in_window(customer, received_on, window) + amount)  # the by-product sales count too
    if total < limit:
        return []
    warning = cash_split_warning(total, limit, received_on, window)
    if "cash_split_suspect" not in acknowledge:
        raise CreditError(409, "confirmation_required",
                          f"Contanti dello stesso cliente nei {window} giorni prima e dopo vicini alla soglia: conferma con una nota.",
                          warnings=[warning])
    if not notes:
        raise CreditError(400, "note_required", "Per confermare scrivi una nota.", field="notes")
    return ["cash_split_suspect"]


def _plan_allocations(customer, amount, manual, *, auto, ticket_ids=()):
    """``[(credit, amount)]``: the manual allocations (each within its credit's residual, their
    sum within the payment), or the automatic ones on the customer's open credits by due date.
    Their partite and ``ticket_ids`` (the partite of the payment's document), then the credits, are locked by id."""
    if manual is not None:
        credits = locked_credits([credit_id for credit_id, _ in manual], ticket_ids=ticket_ids)
        plan = []
        for credit_id, share in manual:
            credit = credits.get(credit_id)
            if credit is None or credit.customer_id != customer.id:
                raise CreditError(400, "invalid_allocation", "Credito non trovato per questo cliente.", credit_id=credit_id)
            if credit.status != PartitaCredit.STATUS_OPEN:
                raise CreditError(409, "credit_not_open", "Il credito non è aperto.", credit_id=credit_id)
            residual = residual_of(credit)
            if share > residual:
                raise CreditError(400, "allocation_exceeds_residual", "L'imputazione supera il residuo del credito.",
                                  credit_id=credit_id, residual=text(residual))
            plan.append((credit, share))
        if sum((share for _, share in plan), ZERO) > amount:
            raise CreditError(400, "allocation_exceeds_payment", "Le imputazioni superano l'importo dell'incasso.")
        return plan
    if not auto:
        locked_credits((), ticket_ids=ticket_ids)
        return []
    ids = list(PartitaCredit.objects.filter(customer=customer, status=PartitaCredit.STATUS_OPEN).values_list("id", flat=True))
    credits = sorted(locked_credits(ids, ticket_ids=ticket_ids).values(),
                     key=lambda credit: (credit.due_date or date.max, credit.id))
    plan = []
    remaining = amount
    for credit in credits:
        if remaining <= 0:
            break
        if credit.status != PartitaCredit.STATUS_OPEN:  # changed before we got its lock
            continue
        residual = residual_of(credit)
        if residual <= 0:
            continue
        share = min(residual, remaining)
        plan.append((credit, share))
        remaining -= share
    return plan


def _document_fields(raw):
    if not isinstance(raw, dict):
        raise CreditError(400, "invalid_document", "Documento fiscale non valido.")
    kind = raw.get("kind")
    if not is_choice(kind, FiscalDocument.KIND_CHOICES):
        raise CreditError(400, "invalid_document", "Tipo di documento non valido.", field="kind")
    number = raw.get("number").strip() if isinstance(raw.get("number"), str) else ""
    if not number or len(number) > 40:
        raise CreditError(400, "invalid_document", "Numero del documento mancante o troppo lungo.", field="number")
    rt_serial = raw.get("rt_serial").strip() if isinstance(raw.get("rt_serial"), str) else ""
    if len(rt_serial) > 20:
        raise CreditError(400, "invalid_document", "Matricola del registratore troppo lunga.", field="rt_serial")
    issued_on = parse_day(raw.get("issued_on"), "issued_on")
    amount = parse_amount(raw.get("amount"), "fiscal_document.amount", required=False)
    notes = raw.get("notes").strip() if isinstance(raw.get("notes"), str) else ""
    other_kind = ""
    if kind == FiscalDocument.KIND_OTHER:
        # what the "other" document is, and a note that explains it
        other_kind = raw.get("other_kind")
        if not is_choice(other_kind, FiscalDocument.OTHER_KIND_CHOICES):
            raise CreditError(400, "document_subtype_required",
                              "Indica il sottotipo del documento: autofattura, operazione esonerata o altro.",
                              field="other_kind")
        if len(notes) < REASON_MIN_LENGTH:
            raise CreditError(400, "document_note_required",
                              f"Per un documento di tipo \"altro\" scrivi una nota di almeno {REASON_MIN_LENGTH} caratteri.",
                              field="notes", min_length=REASON_MIN_LENGTH)
    return {"kind": kind, "number": number, "rt_serial": rt_serial, "issued_on": issued_on, "amount": amount, "notes": notes,
            "other_kind": other_kind}


def _duplicate(fields):
    return FiscalDocument.objects.filter(
        kind=fields["kind"], rt_serial=fields["rt_serial"], number=fields["number"], issued_on=fields["issued_on"],
        voided_at__isnull=True,
    ).first()


def _create_document(fields, *, customer, actor, cause):
    existing = _duplicate(fields)
    if existing is not None:
        raise CreditError(409, "document_duplicate", "Esiste già un documento con lo stesso tipo, matricola, numero e data.",
                          document_id=existing.id)
    try:
        with transaction.atomic():
            document = FiscalDocument.objects.create(
                kind=fields["kind"], number=fields["number"], rt_serial=fields["rt_serial"], issued_on=fields["issued_on"],
                amount=fields["amount"], customer=customer, notes=fields.get("notes", ""), created_by=user_or_none(actor),
                other_kind=fields.get("other_kind", ""),
            )
    except IntegrityError:
        existing = _duplicate(fields)
        raise CreditError(409, "document_duplicate", "Esiste già un documento con lo stesso tipo, matricola, numero e data.",
                          document_id=existing.id if existing else None) from None
    audit(
        "fiscal_document.created",
        {"document_id": document.id, "kind": document.kind, "other_kind": document.other_kind,
         "issued_on": document.issued_on.isoformat(), "amount": text(document.amount),
         "customer_number": customer.customer_number if customer else None, "cause": cause},
        actor=actor, target=document,
    )
    return document


def _linked_total(document, *, exclude_link=None) -> Decimal:
    queryset = document.credit_links.all()
    if exclude_link is not None:
        queryset = queryset.exclude(pk=exclude_link)
    return quantize(queryset.aggregate(total=Sum("amount"))["total"] or ZERO)


def _link_document_to_credits(document, plan, *, actor):
    """The links of ``document`` copying a payment's allocations (only the credits not linked
    yet, within what is left of the document's amount); then, with the amount still left, the
    molenda's value of those partite that is not certified yet. Returns the credits linked. An e-invoice of the
    SdI keeps the links of its generation: none is added, the payment is documented."""
    linked = []
    if document.source == FiscalDocument.SOURCE_SDI:
        return linked
    available = quantize(document.amount - _linked_total(document))
    already = set(document.credit_links.values_list("credit_id", flat=True))
    for credit, share in plan:
        if available <= 0:
            break
        if credit.id in already:
            continue
        amount = min(share, available)
        link = FiscalDocumentCredit.objects.create(document=document, credit=credit, ticket_id=credit.ticket_id,
                                                   amount=amount, created_by=user_or_none(actor))
        available -= amount
        linked.append(credit)
        audit(
            "fiscal_document.linked",
            {"document_id": document.id, "link_id": link.id, "credit_id": credit.id, "ticket_id": credit.ticket_id,
             "amount": text(amount)},
            actor=actor, target=document,
        )
    if available > 0 and document.certifies:
        ticket_ids = [credit.ticket_id for credit, _share in plan]
        state = certification(ticket_ids)
        for ticket_id in ticket_ids:
            entry = state.get(ticket_id)
            if available <= 0 or entry is None or entry["oil_value"] <= 0 or entry["missing"] <= 0:
                continue
            extra = min(entry["missing"], available)
            link = FiscalDocumentCredit.objects.select_for_update().filter(document=document, ticket_id=ticket_id).first()
            if link is None:
                continue  # the partita is linked through another document's credit link: left as it is
            link.amount = quantize(link.amount + extra)
            link.save(update_fields=["amount"])
            available -= extra
            audit(
                "fiscal_document.linked",
                {"document_id": document.id, "link_id": link.id, "credit_id": link.credit_id, "ticket_id": ticket_id,
                 "amount": text(extra), "cause": "molenda_value"},
                actor=actor, target=document,
            )
    return linked


def einvoice_of(document):
    """The e-invoice ``document`` is, or None: the reverse one-to-one, without a query when
    the caller selected it (``select_related("einvoice")``), never for a document not of the SdI."""
    if document.source != FiscalDocument.SOURCE_SDI:
        return None
    try:
        return document.einvoice
    except EInvoice.DoesNotExist:
        return None


def linkable(document) -> bool:
    """Whether payments, partite and sales may be linked to ``document``: never a
    void or a return of the cash register (RT), nor an e-invoice that is a credit note (TD04) or a
    self-invoice (the mill buys the oil of the molenda): they certify nothing."""
    if document.rt_document_kind in (FiscalDocument.RT_VOID, FiscalDocument.RT_RETURN):
        return False
    einvoice = einvoice_of(document)
    if einvoice is not None and (einvoice.document_type == EInvoice.TD04 or einvoice.self_invoice):
        return False
    return True


def check_linkable(document):
    if not linkable(document):
        raise CreditError(409, "document_not_linkable",
                          "Il documento è una rettifica o un'autofattura: non certifica incassi né partite.",
                          document_id=document.id)


def _existing_document(document_id, customer, *, actor):
    documents = visible_fiscal_documents(FiscalDocument.objects.select_for_update(), actor)
    document = documents.filter(pk=document_id).first() if document_id else None
    if document is None:
        raise CreditError(400, "document_not_found", "Documento fiscale non trovato.", document_id=document_id)
    if document.customer_id is not None and document.customer_id != customer.id:
        raise CreditError(400, "document_customer_mismatch", "Il documento è di un altro cliente.", document_id=document.id)
    if document.voided_at is not None:
        raise CreditError(409, "document_voided", "Il documento è stornato.", document_id=document.id)
    check_linkable(document)
    return document


def _document_choice(data):
    """``("new", fields)``, ``("existing", id)``, ``("pending", reason)`` or ``(None, None)``."""
    raw_document = data.get("fiscal_document")
    document_id = data.get("fiscal_document_id")
    reason = data.get("document_pending_reason")
    given = [raw_document not in (None, "", {}), document_id not in (None, ""),
             isinstance(reason, str) and reason.strip() != ""]
    if sum(given) > 1:
        raise CreditError(400, "invalid_document",
                          "Indica un solo documento: nuovo, esistente oppure il motivo per cui è da emettere.")
    if given[0]:
        return "new", _document_fields(raw_document)
    if given[1]:
        if isinstance(document_id, str) and document_id.strip().isdigit():
            document_id = int(document_id)
        if not isinstance(document_id, int) or isinstance(document_id, bool):
            raise CreditError(400, "document_not_found", "Documento fiscale non trovato.")
        return "existing", document_id
    if given[2]:
        return "pending", reason_text(reason, code="document_reason_required", field="document_pending_reason")
    return None, None


def record_payment(data, *, actor):
    """A payment (POST /payments/): validation, cash rules, allocations, its fiscal document and
    the reconciliation, in one transaction. Returns ``(payment, warnings)``."""
    customer_id = data.get("customer_id")
    if isinstance(customer_id, str) and customer_id.strip().isdigit():
        customer_id = int(customer_id)
    if not isinstance(customer_id, int) or isinstance(customer_id, bool):
        raise CreditError(400, "invalid_customer", "Cliente mancante.", field="customer_id")
    method = data.get("method")
    if not is_choice(method, Payment.METHOD_CHOICES):
        raise CreditError(400, "invalid_method", "Metodo di pagamento non valido.", field="method")
    if method == Payment.METHOD_OIL:
        # the oil would enter the mill outside its stock and its register; the payment
        # in oil is the molenda, recorded with the delivery (T6/C4)
        raise CreditError(409, "payment_method_disabled",
                          "Il pagamento in olio si registra con la molenda alla consegna, non come incasso.",
                          field="method")
    amount = parse_amount(data.get("amount"))
    received_on = parse_day(data.get("received_on"), "received_on", default=timezone.localdate())
    oil_kg = oil_value = None
    if data.get("oil_kg") not in (None, "") or data.get("oil_value_per_kg") not in (None, ""):
        raise CreditError(400, "invalid_oil_payment", "Kg e valore dell'olio solo per l'incasso in olio.")
    reference = data.get("reference").strip() if isinstance(data.get("reference"), str) else ""
    if len(reference) > 64:
        raise CreditError(400, "invalid_reference", "Riferimento troppo lungo.", field="reference")
    notes = data.get("notes").strip() if isinstance(data.get("notes"), str) else ""
    acknowledge = common.acknowledged(data)
    manual = _parse_allocations(data.get("allocations"))
    auto = data.get("auto_allocate", True) is not False
    choice, document_value = _document_choice(data)

    with transaction.atomic():
        # the customer's row first, then the credits by id (§1.4): two payments of one customer
        # are serialized, so the cash already received in the window (R6, cash_split_suspect) and
        # the advances are read after the other one committed (lock_customer: FOR NO KEY UPDATE)
        customer = lock_customer(customer_id)
        if customer is None:
            raise CreditError(400, "invalid_customer", "Cliente non trovato.", field="customer_id")
        policy = AdminPolicy.get_current()
        if choice is None and policy.payment_document_policy == AdminPolicy.DOCUMENT_REQUIRE:
            raise CreditError(400, "fiscal_document_required",
                              "Indica il documento fiscale dell'incasso, oppure il motivo per cui è ancora da emettere.")
        if choice == "new" and document_value["amount"] is None:
            if document_value["kind"] == FiscalDocument.KIND_INVOICE:
                raise CreditError(400, "document_amount_required", "Indica l'importo della fattura.",
                                  field="fiscal_document.amount")
            document_value["amount"] = amount

        # an existing document's partite too: the reconciliation of the payment writes their items
        partite = document_partite(document_value) if choice == "existing" else ()
        plan = _plan_allocations(customer, amount, manual, auto=auto, ticket_ids=partite)
        acknowledged = []
        if method == Payment.METHOD_CASH:
            acknowledged = _check_cash(customer, received_on, amount, plan, acknowledge=acknowledge, notes=notes, policy=policy)

        document = None
        if choice == "existing":
            document = _existing_document(document_value, customer, actor=actor)
        payment = Payment.objects.create(
            customer=customer, campaign=Campaign.for_date(received_on), received_on=received_on, amount=amount, method=method,
            oil_kg=oil_kg, oil_value_per_kg=oil_value, reference=reference, notes=notes,
            document_pending_reason=document_value if choice == "pending" else "",
            recorded_by=user_or_none(actor), recorded_by_username=actor.get_username() if user_or_none(actor) else "",
        )
        for credit, share in plan:
            allocation = PaymentAllocation.objects.create(payment=payment, credit=credit, amount=share, created_by=user_or_none(actor))
            _save_credit(credit)
            audit(
                "payment.allocated",
                {"payment_id": payment.id, "allocation_id": allocation.id, "credit_id": credit.id,
                 "ticket_id": credit.ticket_id, "amount": text(share)},
                actor=actor, target=payment,
            )
        if choice == "new":
            document = _create_document(document_value, customer=customer, actor=actor, cause="payment")
        if document is not None:
            payment.fiscal_document = document
            payment.save(update_fields=["fiscal_document"])
            linked = _link_document_to_credits(document, plan, actor=actor)
            for credit in linked:
                if is_b2b(credit.customer):
                    _refresh_due(credit, policy)
                    _save_credit(credit, "due_date", "terms_days", "terms_basis")

        audit(
            "payment.recorded",
            {"payment_id": payment.id, "customer_number": customer.customer_number, "amount": text(amount),
             "method": method, "received_on": received_on.isoformat(), "campaign_id": payment.campaign_id,
             "fiscal_document_id": document.id if document else None, "document_pending": document is None,
             "acknowledged": acknowledged, "allocated": text(sum((share for _, share in plan), ZERO))},
            actor=actor, target=payment,
        )
        refresh_reconciliation(payment=payment)
        staff_alerts.publish("payment.recorded", actor=actor, id=payment.id, customer_id=customer.id)
        for credit, _share in plan:
            _publish_credit(credit.id)

    warnings = []
    if document is None or not document.certifies:
        warnings.append({"code": "PAYMENT_WITHOUT_DOCUMENT", "severity": "warning"})
    return payment, warnings


def _locked_payment(payment_id, *, lock_owner=False):
    """The payment locked; with ``lock_owner`` after its customer (§1.4: the customer FOR NO KEY UPDATE
    first, as ``record_payment``: allocations and voids touch the customer's money)."""
    if lock_owner:
        customer_id = Payment.objects.filter(pk=payment_id).values_list("customer_id", flat=True).first()
        if customer_id is None:
            raise CreditError(404, "not_found", "Incasso non trovato.")
        lock_customer(customer_id)
    payment = Payment.objects.select_for_update(of=("self",)).select_related("customer", "fiscal_document").filter(
        pk=payment_id
    ).first()
    if payment is None:
        raise CreditError(404, "not_found", "Incasso non trovato.")
    return payment


def void_fields(data, *, earliest):
    """``{void_kind, reason, corrective_number, corrective_date}`` of a void: the
    kind is required (``entry_error`` or ``fiscal_cancellation``), the reason too (3 to 200
    characters); a fiscal cancellation names its corrective document (RT void or return, credit
    note art. 26): number and date, not in the future nor before ``earliest``."""
    data = data if isinstance(data, dict) else {}
    kind = data.get("void_kind")
    if not is_choice(kind, VOID_KIND_CHOICES):
        raise CreditError(400, "void_kind_required",
                          "Indica se è un errore di inserimento o un annullamento fiscale.", field="void_kind")
    reason = reason_text(data.get("reason"), code="reason_required", minimum=3)
    number, day = "", None
    if kind == VOID_FISCAL_CANCELLATION:
        number = data.get("corrective_number").strip() if isinstance(data.get("corrective_number"), str) else ""
        if not number or len(number) > 40 or data.get("corrective_date") in (None, ""):
            raise CreditError(400, "corrective_document_required",
                              "Per un annullamento fiscale indica numero e data del documento rettificativo.",
                              field="corrective_number" if not number or len(number) > 40 else "corrective_date")
        day = parse_day(data.get("corrective_date"), "corrective_date")
        if day < earliest:
            raise CreditError(400, "corrective_before_voided", "Il documento rettificativo non può precedere quello annullato.",
                              field="corrective_date")
    return {"void_kind": kind, "reason": reason, "corrective_number": number, "corrective_date": day}


def _void_audit(fields):
    return {"void_kind": fields["void_kind"], "corrective_number": fields["corrective_number"] or None,
            "corrective_date": fields["corrective_date"].isoformat() if fields["corrective_date"] else None}


def void_payment(payment_id, data, *, actor):
    """Void a payment (ADMINS, ``void_fields``): its allocations stop counting, its credits
    reopen (and the residual of its bulk sales). The customer first (§1.4), then the payment, its
    credits and its bulk sales by id."""
    with transaction.atomic():
        payment = _locked_payment(payment_id, lock_owner=True)
        if payment.voided_at is not None:
            raise CreditError(409, "payment_voided", "L'incasso è già stornato.", payment_id=payment.id)
        fields = void_fields(data, earliest=payment.received_on)
        reason = fields["reason"]
        credits = locked_credits(payment.allocations.filter(credit__isnull=False).values_list("credit_id", flat=True),
                                 ticket_ids=document_partite(payment.fiscal_document_id))
        sale_ids = sorted(lock_bulk_sales(payment.allocations.filter(bulk_sale__isnull=False).values_list("bulk_sale_id", flat=True)))
        payment.voided_at = timezone.now()
        payment.voided_by = user_or_none(actor)
        payment.void_reason = reason
        payment.void_kind = fields["void_kind"]
        payment.corrective_number = fields["corrective_number"]
        payment.corrective_date = fields["corrective_date"]
        payment.save(update_fields=["voided_at", "voided_by", "void_reason", "void_kind", "corrective_number",
                                    "corrective_date"])
        for credit in credits.values():
            _save_credit(credit)
        audit(
            "payment.voided",
            {"payment_id": payment.id, "customer_number": payment.customer.customer_number, "amount": text(payment.amount),
             "method": payment.method, "credit_ids": sorted(credits), "reason": reason, **_void_audit(fields),
             **({"bulk_sale_ids": sale_ids} if sale_ids else {})},
            actor=actor, target=payment,
        )
        refresh_reconciliation(payment=payment)
        staff_alerts.publish("payment.voided", id=payment.id, customer_id=payment.customer_id)
        for credit_id in credits:
            _publish_credit(credit_id)
        for sale_id in sale_ids:
            _publish_bulk_sale(sale_id, actor=actor)
    return payment


# --- the payments of the bulk oil sold ----------


def _publish_bulk_sale(sale_id, *, actor=None):
    staff_alerts.publish("purchases.updated", actor=actor, bulk_sale_id=sale_id)


def lock_bulk_sales(sale_ids) -> dict:
    """``{id: BulkOilSale}`` locked by increasing id (after the customer and the payment, §1.4)."""
    ids = sorted({sale_id for sale_id in sale_ids if sale_id is not None})
    if not ids:
        return {}
    return {sale.id: sale for sale in BulkOilSale.objects.select_for_update(of=("self",)).filter(pk__in=ids).order_by("id")}


def bulk_sale_allocated(sale, *, method=None, exclude_payment=None) -> Decimal:
    """What the payments not voided allocate to the bulk sale ``sale`` (of ``method`` only, when given)."""
    queryset = PaymentAllocation.objects.filter(bulk_sale=sale, payment__voided_at__isnull=True)
    if method is not None:
        queryset = queryset.filter(payment__method=method)
    if exclude_payment is not None:
        queryset = queryset.exclude(payment_id=exclude_payment)
    return quantize(queryset.aggregate(total=Sum("amount"))["total"] or ZERO)


def bulk_sale_residual(sale) -> Decimal | None:
    """What the buyer still owes of a bulk sale (its total, VAT included, less the allocations), or None
    for a sale without amounts (a transfer, a deposit, a sale not priced)."""
    if sale.total_amount is None:
        return None
    return quantize(sale.total_amount - bulk_sale_allocated(sale))


def _plan_bulk_sale(payment, sale_id, share, available):
    """``(sale, share)`` of an allocation of ``payment`` to the bulk sale ``sale_id`` (locked): the buyer's
    sale, not voided, a sale with its total, within its residual and the payment's available part."""
    sale = lock_bulk_sales([sale_id]).get(sale_id)
    if sale is None or sale.buyer_id != payment.customer_id:
        raise CreditError(400, "invalid_allocation", "Vendita di sfuso non trovata per questo cliente.", bulk_sale_id=sale_id)
    if sale.voided_at is not None:
        raise CreditError(409, "sale_voided", "La vendita di sfuso è stornata.", bulk_sale_id=sale.id)
    if sale.destination != BulkOilSale.DEST_SALE:
        raise CreditError(409, "not_a_sale", "Un trasferimento o un deposito non si incassa.", bulk_sale_id=sale.id)
    residual = bulk_sale_residual(sale)
    if residual is None:
        raise CreditError(409, "amount_missing", "La vendita di sfuso non ha un importo.", bulk_sale_id=sale.id)
    if share > residual:
        raise CreditError(400, "allocation_exceeds_residual", "L'imputazione supera il residuo della vendita.",
                          bulk_sale_id=sale.id, residual=text(max(residual, ZERO)))
    if share > available:
        raise CreditError(400, "allocation_exceeds_payment", "L'imputazione supera la parte non imputata dell'incasso.",
                          available=text(available))
    if payment.method == Payment.METHOD_CASH:
        limit = _cash_limit(payment.received_on)
        if bulk_sale_allocated(sale, method=Payment.METHOD_CASH) + share >= limit:
            raise CreditError(400, "cash_limit", f"I contanti imputati alla vendita raggiungerebbero {limit} €.",
                              limit=text(limit), bulk_sale_id=sale.id)
    return sale, share


def _allocate_bulk_sale(payment, sale_id, share, available, *, actor):
    sale, share = _plan_bulk_sale(payment, sale_id, share, available)
    allocation = PaymentAllocation.objects.select_for_update().filter(payment=payment, bulk_sale=sale).first()
    if allocation is None:
        allocation = PaymentAllocation.objects.create(payment=payment, bulk_sale=sale, amount=share, created_by=user_or_none(actor))
    else:
        allocation.amount = quantize(allocation.amount + share)
        allocation.save(update_fields=["amount"])
    audit("payment.allocated", {"payment_id": payment.id, "allocation_id": allocation.id, "bulk_sale_id": sale.id,
                                "amount": text(share), "residual": text(bulk_sale_residual(sale))},
          actor=actor, target=payment)
    refresh_reconciliation(payment=payment)
    staff_alerts.publish("payment.updated", actor=actor, id=payment.id, customer_id=payment.customer_id)
    _publish_bulk_sale(sale.id, actor=actor)
    return [allocation]


def _bulk_sale_entry(data):
    """``(bulk_sale_id, amount)`` of an allocation body naming a bulk sale, or None."""
    raw = data.get("bulk_sale_id")
    if raw in (None, ""):
        return None
    if isinstance(raw, str) and raw.strip().isdigit():
        raw = int(raw)
    if not isinstance(raw, int) or isinstance(raw, bool):
        raise CreditError(400, "invalid_allocation", "Vendita di sfuso non valida.", field="bulk_sale_id")
    if data.get("credit_id") not in (None, "") or data.get("auto") is True:
        raise CreditError(400, "invalid_allocation", "Un'imputazione indica un credito oppure una vendita di sfuso.")
    return raw, parse_amount(data.get("amount"), "amount")


def allocate(payment_id, data, *, actor):
    """Allocate what is left of a payment (an advance): ``{credit_id, amount}``, ``{auto: true}`` (the
    customer's open credits by due date) or ``{bulk_sale_id, amount}`` (a bulk oil sale
    of the customer, within its residual). Returns the allocations. The customer first (§1.4), then
    the payment, the credits or the bulk sale."""
    data = data if isinstance(data, dict) else {}
    sale_entry = _bulk_sale_entry(data)
    auto = data.get("auto") is True
    manual = None if auto or sale_entry is not None else _parse_allocations([data])
    with transaction.atomic():
        payment = _locked_payment(payment_id, lock_owner=True)
        if payment.voided_at is not None:
            raise CreditError(409, "payment_voided", "L'incasso è stornato.", payment_id=payment.id)
        available = quantize(payment.amount - payment_allocated(payment))
        if available <= 0:
            raise CreditError(409, "payment_fully_allocated", "L'incasso è già tutto imputato.", payment_id=payment.id)
        partite = _payment_partite(payment)
        if sale_entry is not None:
            locked_credits((), ticket_ids=partite)
            return _allocate_bulk_sale(payment, *sale_entry, available, actor=actor)
        if manual is not None and manual[0][1] > available:
            raise CreditError(400, "allocation_exceeds_payment", "L'imputazione supera la parte non imputata dell'incasso.",
                              available=text(available))
        plan = _plan_allocations(payment.customer, available, manual, auto=auto, ticket_ids=partite)
        if not plan:
            raise CreditError(409, "nothing_to_allocate", "Nessun credito aperto da imputare.")
        if payment.method == Payment.METHOD_CASH:
            limit = _cash_limit(payment.received_on)
            for credit, share in plan:
                if _cash_on_credit(credit.id, exclude_payment=payment.id) + share + _existing_share(payment, credit) >= limit:
                    raise CreditError(400, "cash_limit", f"I contanti imputati alla partita raggiungerebbero {limit} €.",
                                      limit=text(limit), credit_id=credit.id)
        return _apply_allocations(payment, plan, actor=actor)


def _apply_allocations(payment, plan, *, actor, cause=None):
    """The allocations of ``plan`` ``[(credit, share)]`` for ``payment`` (both locked), each with its
    audit, the payment's document linked to the credits, the reconciliation refreshed."""
    allocations = []
    for credit, share in plan:
        allocation = PaymentAllocation.objects.select_for_update().filter(payment=payment, credit=credit).first()
        if allocation is None:
            allocation = PaymentAllocation.objects.create(payment=payment, credit=credit, amount=share, created_by=user_or_none(actor))
        else:
            allocation.amount = quantize(allocation.amount + share)
            allocation.save(update_fields=["amount"])
        _save_credit(credit)
        allocations.append(allocation)
        payload = {"payment_id": payment.id, "allocation_id": allocation.id, "credit_id": credit.id,
                   "ticket_id": credit.ticket_id, "amount": text(share)}
        audit("payment.allocated", {**payload, "cause": cause} if cause else payload, actor=actor, target=payment)
    if payment.fiscal_document is not None and payment.fiscal_document.voided_at is None:
        FiscalDocument.objects.select_for_update().filter(pk=payment.fiscal_document_id).first()
        _link_document_to_credits(payment.fiscal_document, plan, actor=actor)
    refresh_reconciliation(payment=payment)
    for credit, _share in plan:
        _publish_credit(credit.id)
    return allocations


def _allocate_advances(credit, *, actor):
    """The customer's advances (what its payments not voided left unallocated), oldest first, on
    ``credit``, locked by the caller. The payments and the partite of their documents and allocations are taken with
    SKIP LOCKED: one that another transaction is allocating or voiding is left to it, and the caller
    (who holds the partita and the credit, against the order of §1.4) never waits for their locks."""
    residual = residual_of(credit)
    if credit.status != PartitaCredit.STATUS_OPEN or residual <= 0:
        return []
    paid = Payment.objects.filter(customer_id=credit.customer_id, voided_at__isnull=True)
    allocated = dict(PaymentAllocation.objects.filter(payment__in=paid).values("payment_id")
                     .annotate(total=Sum("amount")).values_list("payment_id", "total"))
    candidates = [pk for pk, amount in paid.values_list("id", "amount") if amount > (allocated.get(pk) or ZERO)]
    payments = (Payment.objects.select_for_update(of=("self",), skip_locked=True).select_related("fiscal_document")
                .filter(pk__in=candidates, voided_at__isnull=True).order_by("received_on", "id"))
    allocations = []
    for payment in payments:
        if residual <= 0:
            break
        share = min(quantize(payment.amount - payment_allocated(payment)), residual)
        if share <= 0:
            continue
        # R6: the cash allocated to one partita stays below the limit
        if payment.method == Payment.METHOD_CASH and _cash_on_credit(credit.id) + share >= _cash_limit(payment.received_on):
            continue
        # the refresh writes the items of the partite of the payment's document and of its allocations: one
        # another transaction holds leaves the advance to it, as a payment's lock does
        if not _lock_free_partite(_payment_partite(payment)):
            continue
        allocations += _apply_allocations(payment, [(credit, share)], actor=actor, cause="advance")
        residual -= share
    return allocations


def _existing_share(payment, credit) -> Decimal:
    if payment.method != Payment.METHOD_CASH:
        return ZERO
    allocation = PaymentAllocation.objects.filter(payment=payment, credit=credit).first()
    return allocation.amount if allocation is not None else ZERO


def unallocate(payment_id, allocation_id, *, actor):
    """Remove an allocation (the undo of a manual one): the amount goes back to the payment. Returns the
    credit, or the bulk sale the allocation paid. The customer first (§1.4)."""
    with transaction.atomic():
        payment = _locked_payment(payment_id, lock_owner=True)
        allocation = PaymentAllocation.objects.filter(payment=payment, pk=allocation_id).first()
        if allocation is None:
            raise CreditError(404, "not_found", "Imputazione non trovata.")
        partite = _payment_partite(payment)
        if allocation.bulk_sale_id is not None:
            locked_credits((), ticket_ids=partite)
            sale = lock_bulk_sales([allocation.bulk_sale_id])[allocation.bulk_sale_id]
            allocation = PaymentAllocation.objects.select_for_update().get(pk=allocation.pk)
            amount = allocation.amount
            allocation.delete()
            audit("payment.unallocated", {"payment_id": payment.id, "bulk_sale_id": sale.id, "amount": text(amount),
                                          "cause": "manual"}, actor=actor, target=payment)
            refresh_reconciliation(payment=payment)
            staff_alerts.publish("payment.updated", actor=actor, id=payment.id, customer_id=payment.customer_id)
            _publish_bulk_sale(sale.id, actor=actor)
            return sale
        credit = locked_credits([allocation.credit_id], ticket_ids=partite)[allocation.credit_id]
        allocation = PaymentAllocation.objects.select_for_update().get(pk=allocation.pk)
        amount = allocation.amount
        allocation.delete()
        _save_credit(credit)
        audit(
            "payment.unallocated",
            {"payment_id": payment.id, "credit_id": credit.id, "ticket_id": credit.ticket_id, "amount": text(amount),
             "cause": "manual"},
            actor=actor, target=payment,
        )
        refresh_reconciliation(payment=payment)
        _publish_credit(credit.id)
    return credit


def link_payment_document(payment_id, data, *, actor):
    """The fiscal document of a payment issued later: ``{fiscal_document_id}`` or
    ``{fiscal_document: {...}}``. Refused for a voided payment or one that has a document."""
    choice, value = _document_choice({
        "fiscal_document": data.get("fiscal_document"), "fiscal_document_id": data.get("fiscal_document_id"),
    })
    if choice is None:
        raise CreditError(400, "fiscal_document_required", "Indica il documento fiscale da collegare.")
    with transaction.atomic():
        # the customer first, as the other writers of its payments: the partite of the credits come after it
        payment = _locked_payment(payment_id, lock_owner=True)
        if payment.voided_at is not None:
            raise CreditError(409, "payment_voided", "L'incasso è stornato.", payment_id=payment.id)
        if payment.fiscal_document is not None and payment.fiscal_document.voided_at is None:
            raise CreditError(409, "payment_has_document", "L'incasso ha già un documento fiscale.",
                              document_id=payment.fiscal_document_id)
        # the credits only: a bulk sale's allocation has its own invoice
        allocations = list(payment.allocations.filter(credit__isnull=False))
        credits = locked_credits([allocation.credit_id for allocation in allocations],
                                 ticket_ids=document_partite(value) if choice == "existing" else ())
        plan = [(credits[allocation.credit_id], allocation.amount) for allocation in allocations]
        if choice == "new":
            if value["amount"] is None:
                if value["kind"] == FiscalDocument.KIND_INVOICE:
                    raise CreditError(400, "document_amount_required", "Indica l'importo della fattura.",
                                      field="fiscal_document.amount")
                value["amount"] = payment.amount
            document = _create_document(value, customer=payment.customer, actor=actor, cause="payment_link")
        else:
            document = _existing_document(value, payment.customer, actor=actor)
        previous = payment.fiscal_document_id
        payment.fiscal_document = document
        payment.save(update_fields=["fiscal_document"])
        _link_document_to_credits(document, plan, actor=actor)
        policy = AdminPolicy.get_current()
        for credit in credits.values():
            if is_b2b(credit.customer):
                _refresh_due(credit, policy)
                _save_credit(credit, "due_date", "terms_days", "terms_basis")
        audit(
            "payment.document_linked",
            {"payment_id": payment.id, "document_id": document.id, "previous_document_id": previous,
             "kind": document.kind, "customer_number": payment.customer.customer_number},
            actor=actor, target=payment,
        )
        refresh_reconciliation(payment=payment, document=document)
        staff_alerts.publish("payment.updated", id=payment.id, customer_id=payment.customer_id)
    return payment


# --- fiscal documents -------------------------------------------------------------------------


def _int_id(value):
    if isinstance(value, str) and value.strip().isdigit():
        value = int(value)
    return value if isinstance(value, int) and not isinstance(value, bool) else None


def _parse_links(raw):
    """``[(("credit"|"ticket", id), amount)]`` of ``[{credit_id | ticket_id, amount}]`` (a
    document links to a partita through its credit, or to the partita itself)."""
    if raw in (None, ""):
        return []
    if not isinstance(raw, list):
        raise CreditError(400, "invalid_allocation", "I collegamenti devono essere un elenco.")
    parsed = []
    for entry in raw:
        if not isinstance(entry, dict):
            raise CreditError(400, "invalid_allocation", "Collegamento non valido.")
        credit_id, ticket_id = _int_id(entry.get("credit_id")), _int_id(entry.get("ticket_id"))
        if (credit_id is None) == (ticket_id is None):
            raise CreditError(400, "invalid_allocation", "Indica il credito oppure la partita del collegamento.")
        key = ("credit", credit_id) if credit_id is not None else ("ticket", ticket_id)
        parsed.append((key, parse_amount(entry.get("amount"), "credits.amount")))
    if len({key for key, _ in parsed}) != len(parsed):
        raise CreditError(400, "invalid_allocation", "Un credito o una partita compare due volte nei collegamenti.")
    return parsed


def _link_targets(keys, *, document_id=None):
    """``{key: (ticket, credit | None)}`` of the links' targets (partite, then credits, locked by id, §1.4):
    a credit and its partita, or a partita and its credit when it has a live one."""
    credit_ids = {pk for kind, pk in keys if kind == "credit"}
    ticket_ids = {pk for kind, pk in keys if kind == "ticket"}
    # the partite before reading their live credit: a pickup undone meanwhile has cancelled it
    _lock_partite_of(credit_ids, ticket_ids | document_partite(document_id))
    live_by_ticket = dict(
        PartitaCredit.objects.filter(ticket_id__in=ticket_ids).exclude(status=PartitaCredit.STATUS_CANCELLED)
        .values_list("ticket_id", "id")
    )
    credits = locked_credits(credit_ids | set(live_by_ticket.values()))
    tickets = {ticket.id: ticket for ticket in QueueTicket.objects.select_related("customer").filter(pk__in=ticket_ids)}
    delivered = set(OilSettlement.objects.filter(ticket_id__in=ticket_ids).values_list("ticket_id", flat=True))
    targets = {}
    for kind, pk in keys:
        if kind == "credit":
            credit = credits.get(pk)
            if credit is None:
                raise CreditError(400, "invalid_allocation", "Credito non trovato.", credit_id=pk)
            targets[(kind, pk)] = (credit.ticket, credit)
            continue
        ticket = tickets.get(pk)
        if ticket is None:
            raise CreditError(400, "invalid_allocation", "Partita non trovata.", ticket_id=pk)
        require_third_party(ticket)  # nothing to certify for the mill's own partita
        credit = credits.get(live_by_ticket.get(pk))
        if credit is None and pk not in delivered:
            raise CreditError(400, "nothing_to_certify", "La partita non ha né una consegna né un credito da certificare.",
                              ticket_id=pk)
        targets[(kind, pk)] = (ticket, credit)
    return targets


def _create_link(document, ticket, credit, amount, *, actor):
    link = FiscalDocumentCredit.objects.create(document=document, credit=credit, ticket=ticket, amount=amount,
                                               created_by=user_or_none(actor))
    audit(
        "fiscal_document.linked",
        {"document_id": document.id, "link_id": link.id, "credit_id": credit.id if credit else None,
         "ticket_id": ticket.id, "amount": text(amount)},
        actor=actor, target=document,
    )
    return link


def create_document(data, *, actor):
    """A fiscal document (POST /fiscal-documents/): kind, number, date, amount, the customer and
    optional links to credits or partite (``credits: [{credit_id | ticket_id, amount}]``, their
    sum within the amount)."""
    fields = _document_fields(data)
    if fields["amount"] is None:
        raise CreditError(400, "document_amount_required", "Indica l'importo del documento.", field="amount")
    links = _parse_links(data.get("credits"))
    customer_id = data.get("customer_id")
    if isinstance(customer_id, str) and customer_id.strip().isdigit():
        customer_id = int(customer_id)
    with transaction.atomic():
        customer = None
        if customer_id not in (None, ""):
            customer = Customer.objects.filter(pk=customer_id).first() if isinstance(customer_id, int) else None
            if customer is None:
                raise CreditError(400, "invalid_customer", "Cliente non trovato.", field="customer_id")
        targets = _link_targets([key for key, _ in links])
        for key, _share in links:
            ticket, _credit = targets[key]
            if customer is None:
                customer = ticket.customer
            if ticket.customer_id != customer.id:
                raise CreditError(400, "document_customer_mismatch", "Il credito è di un altro cliente.",
                                  **{f"{key[0]}_id": key[1]})
        if len({targets[key][0].id for key, _ in links}) != len(links):
            raise CreditError(400, "invalid_allocation", "Una partita compare due volte nei collegamenti.")
        if sum((share for _, share in links), ZERO) > fields["amount"]:
            raise CreditError(400, "link_exceeds_document", "I collegamenti superano l'importo del documento.")
        document = _create_document(fields, customer=customer, actor=actor, cause="manual")
        policy = AdminPolicy.get_current()
        for key, share in links:
            ticket, credit = targets[key]
            _create_link(document, ticket, credit, share, actor=actor)
            if credit is not None:
                if is_b2b(credit.customer):
                    _refresh_due(credit, policy)
                    _save_credit(credit, "due_date", "terms_days", "terms_basis")
                _publish_credit(credit.id)
        refresh_reconciliation(document=document)
    return document


def _document_rows(document_id):
    """The ids of the document's payments and of its links."""
    return (set(Payment.objects.filter(fiscal_document_id=document_id).values_list("id", flat=True)),
            set(FiscalDocumentCredit.objects.filter(document_id=document_id).values_list("id", flat=True)))


def _locked_document(document_id):
    document = FiscalDocument.objects.select_for_update(of=("self",)).select_related("customer").filter(pk=document_id).first()
    if document is None:
        raise CreditError(404, "not_found", "Documento fiscale non trovato.")
    return document


def void_document(document_id, data, *, actor, allow_sdi=False, allow_counter=False):
    """Void a document (ADMINS, ``void_fields``): its payments are without a document again (the
    reconciliation item reopens), its links stop certifying. ``data``: the request's body (a bare
    reason counts as a data entry error). An e-invoice of the SdI is voided only by
    services.einvoicing (``allow_sdi``: its credit note certified, or its rejection discarded),
    never by hand."""
    if isinstance(data, str) or data is None:
        data = {"void_kind": "entry_error", "reason": data}
    if not allow_sdi and FiscalDocument.objects.filter(pk=document_id, source=FiscalDocument.SOURCE_SDI).exists():
        raise CreditError(409, "einvoice_credit_note_required",
                          "Una fattura elettronica si annulla con una nota di credito (TD04).", document_id=document_id)
    sale = (RetailSale.objects.filter(fiscal_document_id=document_id).order_by("-id").values("id", "sold_on").first()
            if not allow_counter else None)
    if sale is not None and data.get("void_kind") == VOID_FISCAL_CANCELLATION:
        # a fiscal cancellation of a counter sale's document is the counter's: its goods, its by-products and its S0
        raise CreditError(409, "use_source_action", "Il documento è di una vendita al banco: annullo e reso si registrano "
                          "dal banco.", document_id=document_id, retail_sale_id=sale["id"],
                          sold_on=sale["sold_on"].isoformat() if sale["sold_on"] else None, action="void_retail_sale")
    with transaction.atomic():
        # §1.4: the customers first, as every path that locks a payment and then a partita (the generation of an
        # invoice holds the customer, then the partite, then the payments it documents)
        lock_customers(document_customers(document_id))
        locked_sale = None
        if sale is not None:
            # a document entered wrong (the till's slip is right): the sale stays and waits for its document again;
            # the sale after its customer and before its document, as the counter takes them
            locked_sale = RetailSale.objects.select_for_update(of=("self",)).filter(pk=sale["id"]).first()
        # then the payments, the partite of their credits and of the links together by id, the credits, the document
        payments = lock_document_payments(document_id)
        links = list(FiscalDocumentCredit.objects.filter(document_id=document_id).values_list("id", "credit_id"))
        credits = locked_credits([credit_id for _pk, credit_id in links if credit_id is not None],
                                 ticket_ids=document_partite(document_id) | _payments_partite(payments))
        document = _locked_document(document_id)
        if document.voided_at is not None:
            raise CreditError(409, "document_voided", "Il documento è già stornato.", document_id=document.id)
        # customers, payments and links were read before the document's lock, which their writers take: one written
        # meanwhile would be voided with rows this void never locked
        if _document_rows(document_id) != ({payment.id for payment in payments}, {pk for pk, _credit in links}):
            raise CreditError(409, "document_changed", "Il documento è cambiato nel frattempo: riprova.",
                              document_id=document.id)
        fields = void_fields(data, earliest=document.issued_on)
        reason = fields["reason"]
        document.voided_at = timezone.now()
        document.voided_by = user_or_none(actor)
        document.void_reason = reason
        document.void_kind = fields["void_kind"]
        document.corrective_number = fields["corrective_number"]
        document.corrective_date = fields["corrective_date"]
        document.save(update_fields=["voided_at", "voided_by", "void_reason", "void_kind", "corrective_number",
                                     "corrective_date"])
        policy = AdminPolicy.get_current()
        for credit in credits.values():
            if is_b2b(credit.customer):
                _refresh_due(credit, policy)
                _save_credit(credit, "due_date", "terms_days", "terms_basis")
            _publish_credit(credit.id)
        if sale is not None:
            RetailSale.objects.filter(pk=sale["id"]).update(fiscal_document=None, rt_document_pending=True)
        audit(
            "fiscal_document.voided",
            {"document_id": document.id, "kind": document.kind, "amount": text(document.amount),
             "payment_ids": [payment.id for payment in payments], "credit_ids": sorted(credits), "reason": reason,
             **_void_audit(fields), **({"retail_sale_id": sale["id"]} if sale is not None else {})},
            actor=actor, target=document,
        )
        # the sale is no longer the document's: named, or its item would wait for the nightly scan
        refresh_reconciliation(document=document, retail_sale=locked_sale)
        for payment in payments:
            refresh_reconciliation(payment=payment)
    return document


def confirm_document(document_id, *, actor):
    """An administrator confirms an ``other`` document of subtype ``other``: from now
    on it certifies its payments and partite (``PAYMENT_WITHOUT_DOCUMENT`` resolves)."""
    with transaction.atomic():
        payments = lock_document_payments(document_id)
        # the partite of the links and of the payments' credits: confirmed, the document certifies them and their
        # items open or resolve
        _lock_partite_of((), document_partite(document_id) | _payments_partite(payments))
        document = _locked_document(document_id)
        if document.voided_at is not None:
            raise CreditError(409, "document_voided", "Il documento è stornato.", document_id=document.id)
        if not document.needs_confirmation:
            raise CreditError(409, "document_not_confirmable", "Il documento non richiede una conferma.",
                              document_id=document.id)
        if document.confirmed_at is not None:
            raise CreditError(409, "document_confirmed", "Il documento è già confermato.", document_id=document.id)
        document.confirmed_at = timezone.now()
        document.confirmed_by = user_or_none(actor)
        document.save(update_fields=["confirmed_at", "confirmed_by"])
        audit(
            "fiscal_document.confirmed",
            {"document_id": document.id, "kind": document.kind, "other_kind": document.other_kind,
             "amount": text(document.amount), "payment_ids": [payment.id for payment in payments],
             "customer_number": document.customer.customer_number if document.customer_id else None},
            actor=actor, target=document,
        )
        refresh_reconciliation(document=document)
        for payment in payments:
            refresh_reconciliation(payment=payment)
        for credit_id in sorted(set(document.credit_links.filter(credit__isnull=False).values_list("credit_id", flat=True))):
            _publish_credit(credit_id)
    return document


def _check_links_mutable(document):
    """An e-invoice of the SdI keeps its links: they are the partite it bills, written by services.einvoicing.issue at the generation; they change
    only with a credit note (TD04) and a new invoice."""
    if document.source == FiscalDocument.SOURCE_SDI:
        raise CreditError(409, "einvoice_links_immutable",
                          "Le partite di una fattura elettronica si cambiano solo con nota di credito e nuova fattura.",
                          document_id=document.id)


def link_credit(document_id, data, *, actor):
    """Link a document to a partita (an invoice → its partita): ``{credit_id, amount}``, or
    ``{ticket_id, amount}``; the sum of the links within the document's amount. An e-invoice of the SdI: 409
    ``einvoice_links_immutable`` (``unlink_credit`` too)."""
    (key, amount), = _parse_links([data if isinstance(data, dict) else {}])
    with transaction.atomic():
        ticket, credit = _link_targets([key], document_id=document_id)[key]
        document = _locked_document(document_id)
        if document.voided_at is not None:
            raise CreditError(409, "document_voided", "Il documento è stornato.", document_id=document.id)
        check_linkable(document)
        _check_links_mutable(document)
        if document.customer_id is not None and document.customer_id != ticket.customer_id:
            raise CreditError(400, "document_customer_mismatch", "Il credito è di un altro cliente.", **{f"{key[0]}_id": key[1]})
        if document.credit_links.filter(ticket=ticket).exists() or (
                credit is not None and document.credit_links.filter(credit=credit).exists()):
            raise CreditError(409, "link_exists", "Il documento è già collegato a questa partita.", **{f"{key[0]}_id": key[1]})
        if _linked_total(document) + amount > document.amount:
            raise CreditError(400, "link_exceeds_document", "I collegamenti superano l'importo del documento.",
                              available=text(document.amount - _linked_total(document)))
        if document.customer_id is None:
            document.customer = ticket.customer
            document.save(update_fields=["customer"])
        link = _create_link(document, ticket, credit, amount, actor=actor)
        if credit is not None and is_b2b(credit.customer):
            _refresh_due(credit)
            _save_credit(credit, "due_date", "terms_days", "terms_basis")
        refresh_reconciliation(document=document)
        if credit is not None:
            _publish_credit(credit.id)
    return link


def unlink_credit(document_id, link_id, *, actor):
    with transaction.atomic():
        link = FiscalDocumentCredit.objects.filter(document_id=document_id, pk=link_id).first()
        if link is None:
            raise CreditError(404, "not_found", "Collegamento non trovato.")
        locked = locked_credits([link.credit_id] if link.credit_id else [], ticket_ids=document_partite(document_id))
        credit = locked[link.credit_id] if link.credit_id else None
        document = _locked_document(document_id)
        if document.voided_at is not None:
            raise CreditError(409, "document_voided", "Il documento è stornato.", document_id=document.id)
        _check_links_mutable(document)
        amount = link.amount
        FiscalDocumentCredit.objects.filter(pk=link.pk).delete()
        if credit is not None and is_b2b(credit.customer):
            _refresh_due(credit)
            _save_credit(credit, "due_date", "terms_days", "terms_basis")
        audit(
            "fiscal_document.unlinked",
            {"document_id": document.id, "link_id": link_id, "credit_id": link.credit_id, "ticket_id": link.ticket_id,
             "amount": text(amount)},
            actor=actor, target=document,
        )
        # the partita is no longer among the document's links: refreshed by itself
        refresh_reconciliation(document=document, ticket=QueueTicket.objects.filter(pk=link.ticket_id).first() if link.ticket_id else None)
        if credit is not None:
            _publish_credit(credit.id)
    return document


# --- credits and customers --------------------------------------------------------------------


def change_due_date(credit_id, data, *, actor):
    """An agreed due date (ADMINS): ``{due_date, agreement_note}``, the note required."""
    due = parse_day(data.get("due_date"), "due_date", allow_future=True)
    note = reason_text(data.get("agreement_note"), code="agreement_note_required", field="agreement_note", minimum=3)
    with transaction.atomic():
        credits = locked_credits([credit_id])
        credit = credits.get(credit_id)
        if credit is None:
            raise CreditError(404, "not_found", "Credito non trovato.")
        if credit.status == PartitaCredit.STATUS_CANCELLED:
            raise CreditError(409, "credit_not_open", "Il credito è annullato.")
        before = _credit_snapshot(credit)
        base = _base_date(credit, b2b=is_b2b(credit.customer))
        credit.due_date = due
        credit.terms_days = max(0, min((due - base).days, 32767))
        credit.terms_basis = PartitaCredit.TERMS_AGREEMENT
        credit.agreement_note = note
        credit.overdue_notified_at = None
        credit.save(update_fields=["due_date", "terms_days", "terms_basis", "agreement_note", "overdue_notified_at"])
        audit(
            "credit.due_date_changed",
            {"credit_id": credit.id, "ticket_id": credit.ticket_id, "customer_number": credit.customer.customer_number,
             "before": before["due_date"], "after": due.isoformat()},
            actor=actor, target=credit, before=before, after=_credit_snapshot(credit),
        )
        _publish_credit(credit.id)
    return credit


def set_payment_terms(customer_id, data, *, actor):
    """The customer's payment terms and VAT regime (an attribute: no VAT is computed). A business
    with terms beyond ``B2B_TERMS_AGREEMENT_OVER`` days needs the written agreement."""
    with transaction.atomic():
        customer = lock_customer(customer_id)
        if customer is None:
            raise CreditError(404, "not_found", "Cliente non trovato.")
        before = _terms_snapshot(customer)
        if "payment_terms_days" in data:
            days = data.get("payment_terms_days")
            if days in (None, ""):
                customer.payment_terms_days = None
            else:
                if isinstance(days, str) and days.strip().isdigit():
                    days = int(days)
                if not isinstance(days, int) or isinstance(days, bool) or not (0 <= days <= MAX_TERMS_DAYS):
                    raise CreditError(400, "invalid_terms", f"Giorni da 0 a {MAX_TERMS_DAYS}.", field="payment_terms_days")
                customer.payment_terms_days = days
        if "payment_terms_agreement" in data:
            agreement = data.get("payment_terms_agreement")
            agreement = agreement.strip() if isinstance(agreement, str) else ""
            if len(agreement) > 200:
                raise CreditError(400, "reason_too_long", "L'accordo supera i 200 caratteri.", field="payment_terms_agreement")
            customer.payment_terms_agreement = agreement
        if "vat_regime" in data:
            regime = data.get("vat_regime")
            if not is_choice(regime, Customer.VAT_REGIME_CHOICES):
                raise CreditError(400, "invalid_vat_regime", "Regime IVA non valido.", field="vat_regime")
            if regime != customer.vat_regime:
                customer.vat_regime_checked_at = timezone.now()
            customer.vat_regime = regime
        over = int(threshold(thresholds.B2B_TERMS_AGREEMENT_OVER))
        if (is_b2b(customer) and customer.payment_terms_days is not None and customer.payment_terms_days > over
                and not customer.payment_terms_agreement):
            raise CreditError(400, "terms_agreement_required",
                              f"Oltre {over} giorni tra imprese serve il riferimento all'accordo scritto.",
                              field="payment_terms_agreement", limit_days=over)
        customer.save(update_fields=["payment_terms_days", "payment_terms_agreement", "vat_regime", "vat_regime_checked_at"])
        after = _terms_snapshot(customer)
        if after != before:
            audit("customer.payment_terms_changed", {"customer_number": customer.customer_number},
                  actor=actor, target=customer, before=before, after=after)
    return customer


def _terms_snapshot(customer):
    return {
        "payment_terms_days": customer.payment_terms_days,
        "has_agreement": bool(customer.payment_terms_agreement),
        "vat_regime": customer.vat_regime,
    }


def terms_payload(customer):
    return {
        "payment_terms_days": customer.payment_terms_days,
        "payment_terms_agreement": customer.payment_terms_agreement,
        "vat_regime": customer.vat_regime,
        "vat_regime_checked_at": timezone.localtime(customer.vat_regime_checked_at).isoformat()
        if customer.vat_regime_checked_at else None,
        "b2b": is_b2b(customer),
        "kind": customer_kind(customer),
    }


# --- certification ---------------------------------------------------------------


def certification_delay(received_on, issued_on):
    """The days a document came after its payment, 0 when not later."""
    if received_on is None or issued_on is None:
        return None
    return max(0, (issued_on - received_on).days)


def certification(ticket_ids, *, vat=None) -> dict:
    """``{ticket_id: {...}}`` of the partite with a delivery or a live credit, in a constant
    number of queries:

    - ``amount_to_certify``: the gross total of the delivery (cash plus the molenda's value), or
      the credit's amount for a pickup without delivery;
    - ``oil_value``: the gross value of the molenda at the delivery (0 without);
    - ``certified``: the links of the documents that certify (``FiscalDocument.certifying_q``);
    - ``documented_cash``: the cash allocated to it by payments not voided whose document
      certifies;
    - ``due``: ``oil_value + documented_cash``, what has been paid (in oil at the delivery, in
      cash) and must be certified; ``missing``: ``max(0, due − certified)``
      (``MILLING_NOT_CERTIFIED``: a cash payment without a document is already
      ``PAYMENT_WITHOUT_DOCUMENT``, and a credit not paid yet is not due);
    - ``delivered_on`` (local date) and ``delay_days``: the largest certification delay of its
      payments (document date − payment date) and, for the molenda, of its first document after
      the delivery (None without documents).

    Amounts are Decimal at the cent."""
    from . import pricing

    ids = sorted({pk for pk in ticket_ids if pk is not None})
    if not ids:
        return {}
    settlements = {
        settlement.ticket_id: settlement
        for settlement in OilSettlement.objects.filter(ticket_id__in=ids).only(
            "id", "ticket_id", "amount_total", "amount_settled_in_oil", "amount_due_cash", "delivered_at"
        )
    }
    live = dict(
        PartitaCredit.objects.filter(ticket_id__in=ids).exclude(status=PartitaCredit.STATUS_CANCELLED)
        .values_list("ticket_id", "amount_due")
    )
    lines_of = {}
    if settlements:
        for charge in PartitaCharge.objects.filter(ticket_id__in=list(settlements)).select_related("item").order_by("id"):
            lines_of.setdefault(charge.ticket_id, []).append(pricing._stored_line(charge))
    certified, first_issued = {}, {}
    for ticket_id, amount, issued_on in FiscalDocumentCredit.objects.filter(ticket_id__in=ids).filter(
        FiscalDocument.certifying_q("document__")
    ).values_list("ticket_id", "amount", "document__issued_on"):
        certified[ticket_id] = certified.get(ticket_id, ZERO) + amount
        if ticket_id not in first_issued or issued_on < first_issued[ticket_id]:
            first_issued[ticket_id] = issued_on
    documented, delays = {}, {}
    for ticket_id, amount, received_on, issued_on in PaymentAllocation.objects.filter(
        credit__ticket_id__in=ids, payment__voided_at__isnull=True, payment__fiscal_document__isnull=False,
    ).filter(FiscalDocument.certifying_q("payment__fiscal_document__")).values_list(
        "credit__ticket_id", "amount", "payment__received_on", "payment__fiscal_document__issued_on"
    ):
        documented[ticket_id] = documented.get(ticket_id, ZERO) + amount
        delays[ticket_id] = max(delays.get(ticket_id, 0), certification_delay(received_on, issued_on))

    vat = vat or pricing.VatContext()
    result = {}
    for ticket_id in ids:
        settlement = settlements.get(ticket_id)
        if settlement is None and ticket_id not in live:
            continue
        delivered_on = timezone.localtime(settlement.delivered_at).date() if settlement and settlement.delivered_at else None
        oil_value = ZERO
        if settlement is not None:
            lines = lines_of.get(ticket_id, [])
            day = delivered_on or timezone.localdate()
            pricing.apply_vat(lines, included=vat.included, default_rate=lambda day=day: vat.default_rate(day))
            amounts = pricing.delivery_amounts(settlement, {"lines": lines, **pricing.vat_totals(lines, included=vat.included)})
            to_certify = amounts["total"]
            oil_value = amounts["oil"] if amounts["oil"] is not None else ZERO
        else:
            to_certify = quantize(live[ticket_id])
        done = quantize(certified.get(ticket_id, ZERO))
        cash = quantize(documented.get(ticket_id, ZERO))
        due = quantize(oil_value + cash)
        delay = delays.get(ticket_id)
        if oil_value > 0 and delivered_on is not None and ticket_id in first_issued:
            oil_delay = certification_delay(delivered_on, first_issued[ticket_id])
            delay = oil_delay if delay is None else max(delay, oil_delay)
        result[ticket_id] = {
            "amount_to_certify": None if to_certify is None else quantize(to_certify),
            "oil_value": quantize(oil_value),
            "certified": done,
            "documented_cash": cash,
            "due": due,
            "missing": max(quantize(due - done), ZERO),
            "delivered_on": delivered_on,
            "delay_days": delay,
        }
    return result


def certification_payload(entry):
    """``certification`` of a partita as API strings."""
    if entry is None:
        return None
    return {
        "amount_to_certify": text(entry["amount_to_certify"]),
        "oil_value": text(entry["oil_value"]),
        "certified": text(entry["certified"]),
        "missing": text(entry["missing"]),
        "delay_days": entry["delay_days"],
    }


# --- cash summary -----------------------------------------------------------------------------


def cash_summary(day):
    """The payments of ``day`` (not voided) by method: count and amount, with the documented and
    undocumented amounts (a voided document, or one still to be confirmed, counts as none)."""
    certified = set(
        Payment.objects.filter(received_on=day, voided_at__isnull=True, fiscal_document__isnull=False)
        .filter(FiscalDocument.certifying_q("fiscal_document__")).values_list("id", flat=True)
    )
    payments = Payment.objects.filter(received_on=day, voided_at__isnull=True).values_list("id", "method", "amount")
    methods = {}
    documented = undocumented = ZERO
    for payment_id, method, amount in payments:
        entry = methods.setdefault(method, {"method": method, "count": 0, "amount": ZERO, "documented": ZERO,
                                            "undocumented": ZERO})
        entry["count"] += 1
        entry["amount"] += amount
        if payment_id in certified:  # a voided document, or an "other" to confirm, counts as none
            entry["documented"] += amount
            documented += amount
        else:
            entry["undocumented"] += amount
            undocumented += amount
    order = [code for code, _label in Payment.METHOD_CHOICES]
    rows = sorted(methods.values(), key=lambda entry: order.index(entry["method"]))
    return {
        "date": day.isoformat(),
        "methods": [{**entry, "amount": text(entry["amount"]), "documented": text(entry["documented"]),
                     "undocumented": text(entry["undocumented"])} for entry in rows],
        "count": sum(entry["count"] for entry in rows),
        "total": text(documented + undocumented),
        "documented": text(documented),
        "undocumented": text(undocumented),
    }


def unallocated_by_customer(customer_ids, *, campaign=None):
    """``{customer_id: advances}``: Σ payments not voided minus their allocations."""
    queryset = Payment.objects.filter(customer_id__in=list(customer_ids), voided_at__isnull=True)
    if campaign is not None:
        queryset = queryset.filter(campaign=campaign)
    paid = dict(queryset.values("customer_id").annotate(total=Sum("amount")).values_list("customer_id", "total"))
    allocated_queryset = PaymentAllocation.objects.filter(payment__customer_id__in=list(customer_ids),
                                                          payment__voided_at__isnull=True)
    if campaign is not None:
        allocated_queryset = allocated_queryset.filter(payment__campaign=campaign)
    allocated = dict(
        allocated_queryset.values("payment__customer_id").annotate(total=Sum("amount")).values_list("payment__customer_id", "total")
    )
    return {customer_id: quantize((paid.get(customer_id) or ZERO) - (allocated.get(customer_id) or ZERO)) for customer_id in customer_ids}

