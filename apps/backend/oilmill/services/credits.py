"""Credits of the partite, payments and their fiscal documents (WP-PAG+ADM-5,
docs/specs/amministrazione-sian-pacchetti.md §5, fase-2-pagamenti-e-limiti.md §2).

Hooks (§1.5; every one runs inside the caller's transaction, after its writes; lock order of
§1.4: the credit after the ticket, its charges and delivery)
- ``on_delivered(settlement, *, actor)``: services.molenda, when a delivery is recorded: the
  credit is ``settlement.amount_due_cash`` (none for 0), final.
- ``on_collected(ticket, *, actor)``: ``queue.transition`` (→ collected), after the ticket is
  saved: the provisional credit of a pickup without delivery, ``pricing.summary(ticket).total``.
- ``on_amount_changed(ticket, *, actor)``: ``pricing.close`` and ``pricing.reopen``: a
  provisional credit follows the charges.
- ``on_delivery_undone(ticket, *, actor)``: services.molenda; refuses with
  ``CreditError(409, "credit_has_payments")`` while payments are allocated, else cancels.
- ``on_pickup_undone(ticket, *, actor)``: a pickup without delivery undone (collected →
  completed): the provisional credit is cancelled, with the same refusal. The queue has no hook
  for that move: a ``post_save`` receiver of the ticket calls it (``_ticket_saved``).
- ``pickup_warnings(ticket, *, user) -> list[dict]``: the ``set-status`` view (→ collected), in
  the transaction of the move: ``[{"code": "open_balance", "residual"?}]`` (the residual for
  the STAFF only); ``CreditError(409, "open_balance")`` refuses the pickup of a non-STAFF user
  under the policy ``block_tablet`` and rolls the move back.
- ``summaries(customer_ids) -> dict[int, dict]``: ``{customer_id: {"state", "residual",
  "overdue_days"}}`` of the customers with a residual, for the weighing and queue lists (STAFF
  only, once per page, constant queries).

Writes (the views of views/credits.py): ``record_payment``, ``void_payment``, ``allocate``,
``unallocate``, ``link_payment_document``, ``create_document``, ``void_document``,
``link_credit``, ``unlink_credit``, ``change_due_date``, ``set_payment_terms``. Each one runs in
one transaction with the locks of §1.4 (payment, then credits by id, documents, reconciliation
items), writes its audit with the actor, calls ``reconciliation.refresh`` on what it changed and
publishes ``payment.recorded`` / ``payment.voided`` / ``payment.updated`` (document linked)
``{id, customer_id}`` and ``credit.updated {id}`` to the ``staff`` group after the commit.

Rules: residual = ``amount_due`` − allocations of payments not voided; a residual of 0 settles
the credit; an amount lowered under what is allocated gives the excess back to the payments
(most recent allocation first). Cash (R6): a payment, or the cash allocated to one partita, at
or above ``CASH_LIMIT`` (in force on ``received_on``) is refused; the customer's cash on other
partite within ``cash_split_window_days`` reaching it asks a confirmation with a note. Every
payment has a fiscal document (a new one, an existing one, or the reason it is still to be
issued: then the reconciliation item ``PAYMENT_WITHOUT_DOCUMENT`` opens). Never a rule between
fiscal documents and the SIAN.

Amounts are Decimal at the cent (HALF_UP), strings in the API; never a debt outside the office
(tablet, public pages, websocket, push).
"""

from datetime import date, timedelta
from decimal import ROUND_HALF_UP, Decimal, InvalidOperation

from django.db import IntegrityError, transaction
from django.db.models import Min, Sum
from django.db.models.signals import post_save
from django.dispatch import receiver
from django.utils import timezone
from django.utils.dateparse import parse_date

from config.current_user import get_current_user

from ..models import (
    AdminPolicy,
    Campaign,
    Customer,
    FiscalDocument,
    FiscalDocumentCredit,
    OilSettlement,
    PartitaCredit,
    Payment,
    PaymentAllocation,
    QueueTicket,
)
from . import staff_alerts, thresholds
from .audit import record as audit

CENT = Decimal("0.01")
ZERO = Decimal("0.00")
MAX_AMOUNT = Decimal("99999999.99")
MAX_OIL_VALUE = Decimal("999999.99")
REASON_MIN_LENGTH = 10
REASON_MAX_LENGTH = 200
CUSTOMER_TYPE_PERSON = 1
CUSTOMER_TYPE_COMPANY = 2
MAX_TERMS_DAYS = 365

STATE_OPEN = "open"
STATE_OVERDUE = "overdue"


class CreditError(Exception):
    """A credit operation refused: HTTP ``status``, a stable ``code``, ``extra`` data (ids
    and amounts as strings). The queue view answers ``{"detail", "code", **extra}``."""

    def __init__(self, status, code, detail=None, **extra):
        super().__init__(detail or "Operazione sui crediti non consentita.")
        self.status = status
        self.code = code
        self.extra = extra

    def as_dict(self):
        return {"detail": str(self), "code": self.code, **self.extra}


# --- values --------------------------------------------------------------------------------


def money(value) -> Decimal:
    return Decimal(value).quantize(CENT, rounding=ROUND_HALF_UP)


def text(value):
    """A decimal as the API string (2 decimals), None as None."""
    return None if value is None else str(money(value))


def parse_amount(value, field="amount", *, required=True, maximum=MAX_AMOUNT):
    """A positive amount at the cent: 400 ``invalid_decimal`` for anything that is not a number
    or has more decimals than the column, 400 ``invalid_amount`` for 0, a negative or too big
    one."""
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


def parse_day(value, field, *, default=None, allow_future=False):
    """An ISO date (``YYYY-MM-DD``); ``default`` when absent; 400 ``invalid_date`` otherwise or
    when it is after today (Europe/Rome) and the future is not allowed."""
    if value is None or value == "":
        if default is not None:
            return default
        raise CreditError(400, "invalid_date", f"Data mancante ({field}).", field=field)
    if isinstance(value, date):
        day = value
    else:
        try:
            day = parse_date(str(value).strip())
        except ValueError:
            day = None
    if day is None:
        raise CreditError(400, "invalid_date", f"Data non valida ({field}).", field=field)
    if not allow_future and day > timezone.localdate():
        raise CreditError(400, "invalid_date", f"La data non può essere futura ({field}).", field=field)
    return day


def reason_text(value, *, code, field="reason", minimum=REASON_MIN_LENGTH):
    """A free reason of at least ``minimum`` characters (400 ``code``) and at most 200."""
    reason = value.strip() if isinstance(value, str) else ""
    if len(reason) < minimum:
        raise CreditError(400, code, f"Scrivi un motivo di almeno {minimum} caratteri.", field=field, min_length=minimum)
    if len(reason) > REASON_MAX_LENGTH:
        raise CreditError(400, "reason_too_long", f"Il motivo supera i {REASON_MAX_LENGTH} caratteri.", field=field)
    return reason


def _user(actor):
    return actor if getattr(actor, "pk", None) else None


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


def _refresh(**subjects):
    from . import reconciliation  # at call time: reconciliation reads the credits' models

    reconciliation.refresh(**subjects)


# --- residuals and due dates -------------------------------------------------------------------


def allocated_amount(credit) -> Decimal:
    total = PaymentAllocation.objects.filter(credit=credit, payment__voided_at__isnull=True).aggregate(
        total=Sum("amount")
    )["total"]
    return money(total or ZERO)


def residual_of(credit) -> Decimal:
    return money(credit.amount_due - allocated_amount(credit))


def payment_allocated(payment) -> Decimal:
    total = payment.allocations.aggregate(total=Sum("amount"))["total"]
    return money(total or ZERO)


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


def terms_for(customer, campaign, base, policy=None):
    """``(due_date, days, basis)`` of a credit of ``customer`` from ``base`` (payments §2.4):
    the customer's own days (beyond ``B2B_TERMS_AGREEMENT_OVER`` for a business only with the
    written agreement), then the members' rule, then the B2B or private days of the policy."""
    policy = policy or AdminPolicy.get_current()
    b2b = is_b2b(customer)
    days = customer.payment_terms_days
    if days is not None:
        over = int(thresholds.value(thresholds.B2B_TERMS_AGREEMENT_OVER, on=base))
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
            allocation.amount = money(allocation.amount - released)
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
    amount = money(amount)
    credit = _locked_credit(ticket.pk)
    policy = AdminPolicy.get_current()
    if credit is None:
        if amount <= 0:
            return None
        credit = PartitaCredit.objects.create(
            ticket=ticket, customer=ticket.customer, campaign=ticket.campaign, amount_due=amount,
            is_provisional=provisional, created_by=_user(actor),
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
        _refresh(ticket=ticket)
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
    _refresh(ticket=ticket)
    for link in credit.document_links.select_related("document"):  # "linked only to cancelled credits"
        _refresh(document=link.document)
    _publish_credit(credit.id)
    return credit


def _charges_total(ticket) -> Decimal:
    from . import pricing  # at call time: pricing calls these hooks

    return money(pricing.summary(ticket)["total"])


def on_delivered(settlement, *, actor):
    """The credit of a delivered partita: ``amount_due_cash`` (F6), final."""
    return _upsert_credit(settlement.ticket, settlement.amount_due_cash or ZERO, provisional=False, actor=actor,
                          cause="delivered")


def on_collected(ticket, *, actor):
    """A pickup without delivery: a provisional credit of the charges' total (payments §2.2).
    A delivered partita has its credit from ``on_delivered``."""
    if OilSettlement.objects.filter(ticket_id=ticket.pk).exists():
        return None
    return _upsert_credit(ticket, _charges_total(ticket), provisional=True, actor=actor, cause="collected")


def on_amount_changed(ticket, *, actor):
    """The charges were closed or reopened: the provisional credit of a collected partita
    follows their total (one is opened when the charges were at 0 at the pickup). A partita not
    collected owes nothing yet: its credit (cancelled by an undone pickup) stays as it is."""
    if ticket.status != QueueTicket.STATUS_COLLECTED or OilSettlement.objects.filter(ticket_id=ticket.pk).exists():
        return None
    credit = PartitaCredit.objects.filter(ticket_id=ticket.pk).only("id", "is_provisional").first()
    if credit is not None and not credit.is_provisional:
        return None
    return _upsert_credit(ticket, _charges_total(ticket), provisional=True, actor=actor, cause="charges")


def on_delivery_undone(ticket, *, actor):
    """The delivery was undone (F6): refused while payments are allocated to the credit (they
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
    own undo (``on_delivery_undone``). Wired to the ticket's save (``_ticket_saved``): the
    queue has no hook for this move."""
    if not PartitaCredit.objects.filter(ticket_id=ticket.pk, is_provisional=True).exclude(
        status=PartitaCredit.STATUS_CANCELLED
    ).exists():
        return None
    if OilSettlement.objects.filter(ticket_id=ticket.pk).exists():
        return None
    credit = _locked_credit(ticket.pk)
    return _cancel(credit, ticket, actor=actor, cause="pickup_undone",
                   refusal="La partita ha incassi imputati: stornali o spostali prima di annullare il ritiro.")


@receiver(post_save, sender=QueueTicket, dispatch_uid="credits_pickup_undone")
def _ticket_saved(sender, instance, created=False, update_fields=None, raw=False, **kwargs):
    """A partita that leaves "collected" (its status saved, in the queue's transaction, ticket
    locked): ``on_pickup_undone`` with the user of the request (the signal has no actor)."""
    if created or raw or instance.status == QueueTicket.STATUS_COLLECTED:
        return
    if update_fields is not None and "status" not in update_fields:
        return
    on_pickup_undone(instance, actor=get_current_user())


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
    _refresh(ticket=ticket)
    for link in credit.document_links.all():
        _refresh(document=link.document)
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
    return money(sum((row[3] for row in open_residuals([customer_id])), ZERO))


def customer_advances(customer_id) -> Decimal:
    """What the customer paid and is not allocated yet (advances), every campaign."""
    return unallocated_by_customer([customer_id]).get(customer_id, ZERO)


def pickup_check(ticket) -> dict:
    """What a pickup of ``ticket`` would leave open (STAFF, before the move): the customer's
    open residual plus this partita's charges when it has no credit yet (an estimate), net of
    the advances not allocated yet (payments §2.4: an advance at the olives' delivery)."""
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
    ``block_tablet`` refuses the pickup of a non-STAFF user (409 ``open_balance``, without
    amounts)."""
    from ..permissions import STAFF, has_role

    residual = customer_residual(ticket.customer_id)
    if residual > 0:
        residual = max(residual - customer_advances(ticket.customer_id), ZERO)
    if residual <= 0:
        return []
    if has_role(user, *STAFF):
        return [{"code": "open_balance", "severity": "warning", "residual": text(residual)}]
    if AdminPolicy.get_current().pickup_open_balance_policy == AdminPolicy.PICKUP_BLOCK_TABLET:
        raise CreditError(409, "open_balance", "Saldo da regolare in ufficio prima del ritiro.", ticket_id=ticket.pk)
    staff_alerts.publish("pickup.open_balance", ticket_id=ticket.pk)
    return [{"code": "open_balance", "severity": "warning"}]


# --- payments ---------------------------------------------------------------------------------


def _locked_credits(credit_ids):
    """The credits, locked by increasing id (§1.4 point 8)."""
    ids = sorted(set(credit_ids))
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
    return money(queryset.aggregate(total=Sum("amount"))["total"] or ZERO)


def _cash_limit(day) -> Decimal:
    try:
        return money(thresholds.value(thresholds.CASH_LIMIT, on=day))
    except thresholds.ThresholdMissing as exc:
        raise CreditError(409, "threshold_missing", str(exc), threshold=thresholds.CASH_LIMIT) from None


def _check_cash(customer, received_on, amount, plan, *, acknowledge, notes, policy):
    """R6: 400 ``cash_limit`` for a payment, or the cash of one partita, at or above the limit;
    409 ``confirmation_required`` (``cash_split_suspect``) for the customer's cash within the
    window reaching it, unless acknowledged with a note. Returns the acknowledged codes."""
    limit = _cash_limit(received_on)
    if amount >= limit:
        raise CreditError(400, "cash_limit", f"Pagamento in contanti non ammesso da {limit} € in su.", limit=text(limit))
    for credit, share in plan:
        if _cash_on_credit(credit.id) + share >= limit:
            raise CreditError(400, "cash_limit", f"I contanti imputati alla partita raggiungerebbero {limit} €.",
                              limit=text(limit), credit_id=credit.id, ticket_id=credit.ticket_id)
    window = policy.cash_split_window_days
    others = Payment.objects.filter(
        customer=customer, method=Payment.METHOD_CASH, voided_at__isnull=True,
        received_on__gte=received_on - timedelta(days=window), received_on__lte=received_on + timedelta(days=window),
    ).aggregate(total=Sum("amount"))["total"] or ZERO
    total = money(others + amount)
    if total < limit:
        return []
    warning = {"code": "cash_split_suspect", "severity": "warning", "total": text(total), "limit": text(limit),
               "window_days": window}
    if "cash_split_suspect" not in acknowledge:
        raise CreditError(409, "confirmation_required",
                          "Contanti dello stesso cliente vicini alla soglia: conferma con una nota.", warnings=[warning])
    if not notes:
        raise CreditError(400, "note_required", "Per confermare scrivi una nota.", field="notes")
    return ["cash_split_suspect"]


def _plan_allocations(customer, amount, manual, *, auto):
    """``[(credit, amount)]``: the manual allocations (each within its credit's residual, their
    sum within the payment), or the automatic ones on the customer's open credits by due date.
    The credits are locked by id."""
    if manual is not None:
        credits = _locked_credits([credit_id for credit_id, _ in manual])
        plan = []
        for credit_id, share in manual:
            credit = credits.get(credit_id)
            if credit is None or credit.customer_id != customer.id:
                raise CreditError(400, "invalid_allocation", "Credito non trovato per questo cliente.", credit_id=credit_id)
            if credit.status != PartitaCredit.STATUS_OPEN:
                raise CreditError(400, "credit_not_open", "Il credito non è aperto.", credit_id=credit_id)
            residual = residual_of(credit)
            if share > residual:
                raise CreditError(400, "allocation_exceeds_residual", "L'imputazione supera il residuo del credito.",
                                  credit_id=credit_id, residual=text(residual))
            plan.append((credit, share))
        if sum((share for _, share in plan), ZERO) > amount:
            raise CreditError(400, "allocation_exceeds_payment", "Le imputazioni superano l'importo dell'incasso.")
        return plan
    if not auto:
        return []
    ids = PartitaCredit.objects.filter(customer=customer, status=PartitaCredit.STATUS_OPEN).values_list("id", flat=True)
    credits = sorted(_locked_credits(ids).values(), key=lambda credit: (credit.due_date or date.max, credit.id))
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
    if kind not in dict(FiscalDocument.KIND_CHOICES):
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
    return {"kind": kind, "number": number, "rt_serial": rt_serial, "issued_on": issued_on, "amount": amount, "notes": notes}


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
                amount=fields["amount"], customer=customer, notes=fields.get("notes", ""), created_by=_user(actor),
            )
    except IntegrityError:
        existing = _duplicate(fields)
        raise CreditError(409, "document_duplicate", "Esiste già un documento con lo stesso tipo, matricola, numero e data.",
                          document_id=existing.id if existing else None) from None
    audit(
        "fiscal_document.created",
        {"document_id": document.id, "kind": document.kind, "issued_on": document.issued_on.isoformat(),
         "amount": text(document.amount), "customer_number": customer.customer_number if customer else None,
         "cause": cause},
        actor=actor, target=document,
    )
    return document


def _linked_total(document, *, exclude_link=None) -> Decimal:
    queryset = document.credit_links.all()
    if exclude_link is not None:
        queryset = queryset.exclude(pk=exclude_link)
    return money(queryset.aggregate(total=Sum("amount"))["total"] or ZERO)


def _link_document_to_credits(document, plan, *, actor):
    """The links of ``document`` copying a payment's allocations (only the credits not linked
    yet, within what is left of the document's amount). Returns the credits linked."""
    linked = []
    available = money(document.amount - _linked_total(document))
    already = set(document.credit_links.values_list("credit_id", flat=True))
    for credit, share in plan:
        if available <= 0:
            break
        if credit.id in already:
            continue
        amount = min(share, available)
        link = FiscalDocumentCredit.objects.create(document=document, credit=credit, amount=amount, created_by=_user(actor))
        available -= amount
        linked.append(credit)
        audit(
            "fiscal_document.linked",
            {"document_id": document.id, "link_id": link.id, "credit_id": credit.id, "ticket_id": credit.ticket_id,
             "amount": text(amount)},
            actor=actor, target=document,
        )
    return linked


def _existing_document(document_id, customer):
    document = FiscalDocument.objects.select_for_update().filter(pk=document_id).first() if document_id else None
    if document is None:
        raise CreditError(400, "document_not_found", "Documento fiscale non trovato.", document_id=document_id)
    if document.customer_id is not None and document.customer_id != customer.id:
        raise CreditError(400, "document_customer_mismatch", "Il documento è di un altro cliente.", document_id=document.id)
    if document.voided_at is not None:
        raise CreditError(409, "document_voided", "Il documento è stornato.", document_id=document.id)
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
    if method not in dict(Payment.METHOD_CHOICES):
        raise CreditError(400, "invalid_method", "Metodo di pagamento non valido.", field="method")
    amount = parse_amount(data.get("amount"))
    received_on = parse_day(data.get("received_on"), "received_on", default=timezone.localdate())
    oil_kg = oil_value = None
    if method == Payment.METHOD_OIL:
        oil_kg = parse_amount(data.get("oil_kg"), "oil_kg", required=False)
        oil_value = parse_amount(data.get("oil_value_per_kg"), "oil_value_per_kg", required=False, maximum=MAX_OIL_VALUE)
        if oil_kg is None or oil_value is None:
            raise CreditError(400, "invalid_oil_payment", "Per l'incasso in olio servono i kg e il valore al kg.")
        if money(oil_kg * oil_value) != amount:
            raise CreditError(400, "invalid_oil_payment", "L'importo deve essere kg × valore al kg.",
                              expected=text(money(oil_kg * oil_value)))
    elif data.get("oil_kg") not in (None, "") or data.get("oil_value_per_kg") not in (None, ""):
        raise CreditError(400, "invalid_oil_payment", "Kg e valore dell'olio solo per l'incasso in olio.")
    reference = data.get("reference").strip() if isinstance(data.get("reference"), str) else ""
    if len(reference) > 64:
        raise CreditError(400, "invalid_reference", "Riferimento troppo lungo.", field="reference")
    notes = data.get("notes").strip() if isinstance(data.get("notes"), str) else ""
    raw_acknowledge = data.get("acknowledge") or []
    acknowledge = [code for code in raw_acknowledge if isinstance(code, str)] if isinstance(raw_acknowledge, list) else []
    manual = _parse_allocations(data.get("allocations"))
    auto = data.get("auto_allocate", True) is not False
    choice, document_value = _document_choice(data)

    with transaction.atomic():
        customer = Customer.objects.filter(pk=customer_id).first()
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

        plan = _plan_allocations(customer, amount, manual, auto=auto)
        acknowledged = []
        if method == Payment.METHOD_CASH:
            acknowledged = _check_cash(customer, received_on, amount, plan, acknowledge=acknowledge, notes=notes, policy=policy)

        document = None
        if choice == "existing":
            document = _existing_document(document_value, customer)
        payment = Payment.objects.create(
            customer=customer, campaign=Campaign.for_date(received_on), received_on=received_on, amount=amount, method=method,
            oil_kg=oil_kg, oil_value_per_kg=oil_value, reference=reference, notes=notes,
            document_pending_reason=document_value if choice == "pending" else "",
            recorded_by=_user(actor), recorded_by_username=actor.get_username() if _user(actor) else "",
        )
        for credit, share in plan:
            allocation = PaymentAllocation.objects.create(payment=payment, credit=credit, amount=share, created_by=_user(actor))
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
        _refresh(payment=payment)
        staff_alerts.publish("payment.recorded", id=payment.id, customer_id=customer.id)
        for credit, _share in plan:
            _publish_credit(credit.id)

    warnings = []
    if document is None:
        warnings.append({"code": "PAYMENT_WITHOUT_DOCUMENT", "severity": "warning"})
    if method == Payment.METHOD_OIL:
        from . import compliance

        warnings.extend(compliance.advisories_for_oil_transfer(customer, kind="oil_payment") or [])
    return payment, warnings


def _locked_payment(payment_id):
    payment = Payment.objects.select_for_update(of=("self",)).select_related("customer", "fiscal_document").filter(
        pk=payment_id
    ).first()
    if payment is None:
        raise CreditError(404, "not_found", "Incasso non trovato.")
    return payment


def void_payment(payment_id, reason, *, actor):
    """Void a payment (ADMINS): its allocations stop counting, its credits reopen."""
    reason = reason_text(reason, code="reason_required", minimum=3)
    with transaction.atomic():
        payment = _locked_payment(payment_id)
        if payment.voided_at is not None:
            raise CreditError(409, "payment_voided", "L'incasso è già stornato.", payment_id=payment.id)
        credits = _locked_credits(payment.allocations.values_list("credit_id", flat=True))
        payment.voided_at = timezone.now()
        payment.voided_by = _user(actor)
        payment.void_reason = reason
        payment.save(update_fields=["voided_at", "voided_by", "void_reason"])
        for credit in credits.values():
            _save_credit(credit)
        audit(
            "payment.voided",
            {"payment_id": payment.id, "customer_number": payment.customer.customer_number, "amount": text(payment.amount),
             "method": payment.method, "credit_ids": sorted(credits), "reason": reason},
            actor=actor, target=payment,
        )
        _refresh(payment=payment)
        staff_alerts.publish("payment.voided", id=payment.id, customer_id=payment.customer_id)
        for credit_id in credits:
            _publish_credit(credit_id)
    return payment


def allocate(payment_id, data, *, actor):
    """Allocate what is left of a payment (an advance): ``{credit_id, amount}`` or
    ``{auto: true}`` (the customer's open credits by due date). Returns the allocations."""
    auto = data.get("auto") is True
    manual = None if auto else _parse_allocations([data])
    with transaction.atomic():
        payment = _locked_payment(payment_id)
        if payment.voided_at is not None:
            raise CreditError(409, "payment_voided", "L'incasso è stornato.", payment_id=payment.id)
        available = money(payment.amount - payment_allocated(payment))
        if available <= 0:
            raise CreditError(409, "payment_fully_allocated", "L'incasso è già tutto imputato.", payment_id=payment.id)
        if manual is not None and manual[0][1] > available:
            raise CreditError(400, "allocation_exceeds_payment", "L'imputazione supera la parte non imputata dell'incasso.",
                              available=text(available))
        plan = _plan_allocations(payment.customer, available, manual, auto=auto)
        if not plan:
            raise CreditError(409, "nothing_to_allocate", "Nessun credito aperto da imputare.")
        if payment.method == Payment.METHOD_CASH:
            limit = _cash_limit(payment.received_on)
            for credit, share in plan:
                if _cash_on_credit(credit.id, exclude_payment=payment.id) + share + _existing_share(payment, credit) >= limit:
                    raise CreditError(400, "cash_limit", f"I contanti imputati alla partita raggiungerebbero {limit} €.",
                                      limit=text(limit), credit_id=credit.id)
        allocations = []
        for credit, share in plan:
            allocation = PaymentAllocation.objects.select_for_update().filter(payment=payment, credit=credit).first()
            if allocation is None:
                allocation = PaymentAllocation.objects.create(payment=payment, credit=credit, amount=share, created_by=_user(actor))
            else:
                allocation.amount = money(allocation.amount + share)
                allocation.save(update_fields=["amount"])
            _save_credit(credit)
            allocations.append(allocation)
            audit(
                "payment.allocated",
                {"payment_id": payment.id, "allocation_id": allocation.id, "credit_id": credit.id,
                 "ticket_id": credit.ticket_id, "amount": text(share)},
                actor=actor, target=payment,
            )
        if payment.fiscal_document is not None and payment.fiscal_document.voided_at is None:
            FiscalDocument.objects.select_for_update().filter(pk=payment.fiscal_document_id).first()
            _link_document_to_credits(payment.fiscal_document, plan, actor=actor)
        _refresh(payment=payment)
        for credit, _share in plan:
            _publish_credit(credit.id)
    return allocations


def _existing_share(payment, credit) -> Decimal:
    if payment.method != Payment.METHOD_CASH:
        return ZERO
    allocation = PaymentAllocation.objects.filter(payment=payment, credit=credit).first()
    return allocation.amount if allocation is not None else ZERO


def unallocate(payment_id, allocation_id, *, actor):
    """Remove an allocation (the undo of a manual one): the amount goes back to the payment."""
    with transaction.atomic():
        payment = _locked_payment(payment_id)
        allocation = PaymentAllocation.objects.filter(payment=payment, pk=allocation_id).first()
        if allocation is None:
            raise CreditError(404, "not_found", "Imputazione non trovata.")
        credit = _locked_credits([allocation.credit_id])[allocation.credit_id]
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
        _refresh(payment=payment)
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
        payment = _locked_payment(payment_id)
        if payment.voided_at is not None:
            raise CreditError(409, "payment_voided", "L'incasso è stornato.", payment_id=payment.id)
        if payment.fiscal_document is not None and payment.fiscal_document.voided_at is None:
            raise CreditError(409, "payment_has_document", "L'incasso ha già un documento fiscale.",
                              document_id=payment.fiscal_document_id)
        allocations = list(payment.allocations.all())
        credits = _locked_credits([allocation.credit_id for allocation in allocations])
        plan = [(credits[allocation.credit_id], allocation.amount) for allocation in allocations]
        if choice == "new":
            if value["amount"] is None:
                if value["kind"] == FiscalDocument.KIND_INVOICE:
                    raise CreditError(400, "document_amount_required", "Indica l'importo della fattura.",
                                      field="fiscal_document.amount")
                value["amount"] = payment.amount
            document = _create_document(value, customer=payment.customer, actor=actor, cause="payment_link")
        else:
            document = _existing_document(value, payment.customer)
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
        _refresh(payment=payment, document=document)
        staff_alerts.publish("payment.updated", id=payment.id, customer_id=payment.customer_id)
    return payment


# --- fiscal documents -------------------------------------------------------------------------


def _parse_links(raw):
    if raw in (None, ""):
        return []
    return _parse_allocations(raw) or []


def create_document(data, *, actor):
    """A fiscal document (POST /fiscal-documents/): kind, number, date, amount, the customer and
    optional links to credits (their sum within the amount)."""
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
        credits = _locked_credits([credit_id for credit_id, _ in links])
        for credit_id, _share in links:
            credit = credits.get(credit_id)
            if credit is None:
                raise CreditError(400, "invalid_allocation", "Credito non trovato.", credit_id=credit_id)
            if customer is None:
                customer = credit.customer
            if credit.customer_id != customer.id:
                raise CreditError(400, "document_customer_mismatch", "Il credito è di un altro cliente.", credit_id=credit_id)
        if sum((share for _, share in links), ZERO) > fields["amount"]:
            raise CreditError(400, "link_exceeds_document", "I collegamenti superano l'importo del documento.")
        document = _create_document(fields, customer=customer, actor=actor, cause="manual")
        policy = AdminPolicy.get_current()
        for credit_id, share in links:
            credit = credits[credit_id]
            link = FiscalDocumentCredit.objects.create(document=document, credit=credit, amount=share, created_by=_user(actor))
            audit(
                "fiscal_document.linked",
                {"document_id": document.id, "link_id": link.id, "credit_id": credit.id, "ticket_id": credit.ticket_id,
                 "amount": text(share)},
                actor=actor, target=document,
            )
            if is_b2b(credit.customer):
                _refresh_due(credit, policy)
                _save_credit(credit, "due_date", "terms_days", "terms_basis")
            _publish_credit(credit.id)
        _refresh(document=document)
    return document


def _locked_document(document_id):
    document = FiscalDocument.objects.select_for_update(of=("self",)).select_related("customer").filter(pk=document_id).first()
    if document is None:
        raise CreditError(404, "not_found", "Documento fiscale non trovato.")
    return document


def void_document(document_id, reason, *, actor):
    """Void a document (ADMINS, with a reason): its payments are without a document again (the
    reconciliation item reopens), its links stop certifying."""
    reason = reason_text(reason, code="reason_required", minimum=3)
    with transaction.atomic():
        # lock order §1.4: payments, then credits by id, then the document
        payments = list(Payment.objects.select_for_update().filter(fiscal_document_id=document_id).order_by("id"))
        credit_ids = FiscalDocumentCredit.objects.filter(document_id=document_id).values_list("credit_id", flat=True)
        credits = _locked_credits(credit_ids)
        document = _locked_document(document_id)
        if document.voided_at is not None:
            raise CreditError(409, "document_voided", "Il documento è già stornato.", document_id=document.id)
        document.voided_at = timezone.now()
        document.voided_by = _user(actor)
        document.void_reason = reason
        document.save(update_fields=["voided_at", "voided_by", "void_reason"])
        policy = AdminPolicy.get_current()
        for credit in credits.values():
            if is_b2b(credit.customer):
                _refresh_due(credit, policy)
                _save_credit(credit, "due_date", "terms_days", "terms_basis")
            _publish_credit(credit.id)
        audit(
            "fiscal_document.voided",
            {"document_id": document.id, "kind": document.kind, "amount": text(document.amount),
             "payment_ids": [payment.id for payment in payments], "credit_ids": sorted(credits), "reason": reason},
            actor=actor, target=document,
        )
        _refresh(document=document)
        for payment in payments:
            _refresh(payment=payment)
    return document


def link_credit(document_id, data, *, actor):
    """Link a document to a credit (an invoice → its partita): ``{credit_id, amount}``, the sum of
    the links within the document's amount."""
    (credit_id, amount), = _parse_allocations([data])
    with transaction.atomic():
        credits = _locked_credits([credit_id])
        credit = credits.get(credit_id)
        if credit is None:
            raise CreditError(400, "invalid_allocation", "Credito non trovato.", credit_id=credit_id)
        document = _locked_document(document_id)
        if document.voided_at is not None:
            raise CreditError(409, "document_voided", "Il documento è stornato.", document_id=document.id)
        if document.customer_id is not None and document.customer_id != credit.customer_id:
            raise CreditError(400, "document_customer_mismatch", "Il credito è di un altro cliente.", credit_id=credit_id)
        if document.credit_links.filter(credit=credit).exists():
            raise CreditError(409, "link_exists", "Il documento è già collegato a questo credito.", credit_id=credit_id)
        if _linked_total(document) + amount > document.amount:
            raise CreditError(400, "link_exceeds_document", "I collegamenti superano l'importo del documento.",
                              available=text(document.amount - _linked_total(document)))
        if document.customer_id is None:
            document.customer = credit.customer
            document.save(update_fields=["customer"])
        link = FiscalDocumentCredit.objects.create(document=document, credit=credit, amount=amount, created_by=_user(actor))
        if is_b2b(credit.customer):
            _refresh_due(credit)
            _save_credit(credit, "due_date", "terms_days", "terms_basis")
        audit(
            "fiscal_document.linked",
            {"document_id": document.id, "link_id": link.id, "credit_id": credit.id, "ticket_id": credit.ticket_id,
             "amount": text(amount)},
            actor=actor, target=document,
        )
        _refresh(document=document)
        _publish_credit(credit.id)
    return link


def unlink_credit(document_id, link_id, *, actor):
    with transaction.atomic():
        link = FiscalDocumentCredit.objects.filter(document_id=document_id, pk=link_id).first()
        if link is None:
            raise CreditError(404, "not_found", "Collegamento non trovato.")
        credit = _locked_credits([link.credit_id])[link.credit_id]
        document = _locked_document(document_id)
        amount = link.amount
        FiscalDocumentCredit.objects.filter(pk=link.pk).delete()
        if is_b2b(credit.customer):
            _refresh_due(credit)
            _save_credit(credit, "due_date", "terms_days", "terms_basis")
        audit(
            "fiscal_document.unlinked",
            {"document_id": document.id, "link_id": link_id, "credit_id": credit.id, "ticket_id": credit.ticket_id,
             "amount": text(amount)},
            actor=actor, target=document,
        )
        _refresh(document=document)
        _publish_credit(credit.id)
    return document


# --- credits and customers --------------------------------------------------------------------


def change_due_date(credit_id, data, *, actor):
    """An agreed due date (ADMINS): ``{due_date, agreement_note}``, the note required."""
    due = parse_day(data.get("due_date"), "due_date", allow_future=True)
    note = reason_text(data.get("agreement_note"), code="agreement_note_required", field="agreement_note", minimum=3)
    with transaction.atomic():
        credits = _locked_credits([credit_id])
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
    with terms beyond ``B2B_TERMS_AGREEMENT_OVER`` days needs the written agreement (400
    ``terms_agreement_required``)."""
    with transaction.atomic():
        customer = Customer.objects.select_for_update().filter(pk=customer_id).first()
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
            if regime not in dict(Customer.VAT_REGIME_CHOICES):
                raise CreditError(400, "invalid_vat_regime", "Regime IVA non valido.", field="vat_regime")
            if regime != customer.vat_regime:
                customer.vat_regime_checked_at = timezone.now()
            customer.vat_regime = regime
        over = int(thresholds.value(thresholds.B2B_TERMS_AGREEMENT_OVER))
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


# --- cash summary -----------------------------------------------------------------------------


def cash_summary(day):
    """The payments of ``day`` (not voided) by method: count and amount, with the documented and
    undocumented amounts (a voided document counts as none)."""
    payments = Payment.objects.filter(received_on=day, voided_at__isnull=True).values_list(
        "method", "amount", "fiscal_document_id", "fiscal_document__voided_at"
    )
    methods = {}
    documented = undocumented = ZERO
    for method, amount, document_id, document_voided in payments:
        entry = methods.setdefault(method, {"method": method, "count": 0, "amount": ZERO, "documented": ZERO,
                                            "undocumented": ZERO})
        entry["count"] += 1
        entry["amount"] += amount
        if document_id is not None and document_voided is None:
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
    return {customer_id: money((paid.get(customer_id) or ZERO) - (allocated.get(customer_id) or ZERO)) for customer_id in customer_ids}

