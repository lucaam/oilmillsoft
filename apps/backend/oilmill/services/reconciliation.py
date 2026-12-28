"""Reconciliation per partita: open points recomputed from their causes (WP-PAG+ADM-5,
docs/specs/amministrazione-sian-pacchetti.md §5.3).

Contract (§1.5)
- ``refresh(*, ticket=None, payment=None, document=None, sale=None)``: recompute the
  ``ReconciliationItem`` of the subject, inside the caller's transaction (credits, molenda,
  compliance, sian, byproducts call it after their writes).
- ``delivery_blockers(ticket) -> list[dict]``: the open items of the partita's customer whose
  code the policy ``reconciliation_item_policies`` sets to ``block_delivery``
  (``[{"id", "code"}]``); services.molenda refuses the delivery with 409
  ``reconciliation_open`` when it is not empty. The only configurable block: nothing here ever
  conditions the SIAN on the fiscal documents, or the other way round.
- ``count_open(*, older_than_days, now=None) -> int``: open items detected more than that many
  days before ``now`` (``staff_alerts.daily_digest``, which marks the same items reminded:
  ``open_items_older_than``).
- task ``nightly_scan()`` (Celery beat, 06:45 Europe/Rome): recompute every subject of the
  current and the previous campaign, and every subject with an open item; idempotent.

Life of an item: a condition found opens it (one ``open`` item per ``code`` and
``subject_key``, e.g. ``payment:12``); an open item whose condition is gone becomes
``resolved``; an item closed by hand with a reason (``close_item``) stays closed for that pair,
a later scan never reopens it. A condition found again after a resolution opens a new item.
``details`` hold ids, amounts and codes only.

Detectors: the fiscal ones here (payments without a document, documents whose payments exceed
them, documents without a match, deliveries not certified), which never read the SIAN; the SIAN
ones from ``reconciliation_sian.detect`` (ADM-4, wave F), which never read payments and
documents; from wave F, ``byproducts.detect_items`` (ADM-6); from wave G, ``spreading.detect_items``
(WG-S: ``AV_STORAGE_OVER_30_DAYS``, the vegetation water stored beyond 30 days, severity high).

Review of wave E (amministrazione-revisione-ondata-e.md):
- C1 ``MILLING_NOT_CERTIFIED`` (subject the partita): a delivery whose certified amount is below
  what has been paid, in oil (the molenda's gross value at the delivery) or in cash with a
  document (``credits.certification``), from ``milling_certification_grace_days`` days after
  the delivery (1, the default: from the next day; 0: at once). No SIAN read;
- C3: a payment whose document is an ``other`` of subtype ``other`` not confirmed by an
  administrator stays ``PAYMENT_WITHOUT_DOCUMENT`` (``details.cause``: ``no_document``,
  ``document_voided``, ``document_unconfirmed``);
- C5: the rows per partita carry the certification delay (``certification_delay_days``), the
  CSV too;
- C6: a POS payment without a document has the severity ``high`` (the cash register sees the
  POS), unless the policy makes the code block the delivery.
"""

import logging
from datetime import timedelta
from decimal import ROUND_HALF_UP, Decimal

from celery import shared_task
from django.db import IntegrityError, transaction
from django.db.models import DecimalField, Exists, Min, OuterRef, Prefetch, Q, Subquery, Sum
from django.db.models.functions import Coalesce
from django.utils import timezone

from ..errors import DomainError
from ..models import (
    AdminPolicy,
    AppConfiguration,
    ByProductSale,
    Campaign,
    EInvoice,
    FiscalDocument,
    FiscalDocumentCredit,
    OilCorrection,
    OilSettlement,
    PartitaCharge,
    PartitaCredit,
    Payment,
    PaymentAllocation,
    QueueTicket,
    ReconciliationItem,
    RetailSale,
)
from . import byproducts, reconciliation_sian, staff_alerts
from .audit import record as audit
from .common import CENT, text

logger = logging.getLogger(__name__)

PAYMENT_WITHOUT_DOCUMENT = "PAYMENT_WITHOUT_DOCUMENT"
DOCUMENT_AMOUNT_MISMATCH = "DOCUMENT_AMOUNT_MISMATCH"
DOCUMENT_UNMATCHED = "DOCUMENT_UNMATCHED"
MILLING_WITHOUT_SIAN = "MILLING_WITHOUT_SIAN"
SIAN_OIL_MISMATCH = "SIAN_OIL_MISMATCH"
SALE_WITHOUT_DOCUMENT = "SALE_WITHOUT_DOCUMENT"
MILLING_NOT_CERTIFIED = "MILLING_NOT_CERTIFIED"
# wave G (WG-S): the vegetation water of a container stored beyond the limit (L. 574/1996 art. 6)
AV_STORAGE_OVER_30_DAYS = "AV_STORAGE_OVER_30_DAYS"
# wave G (WG-F, §3.6, F-17): a commercial document of the cash register whose electronic part
# differs from the POS payments recorded with it (the RT transmits the POS data since 2026)
RT_POS_MISMATCH = "RT_POS_MISMATCH"
# wave H (WH-R, docs/specs/parere-ondata-h.md §5.2 points 4 and 8): a counter sale confirmed without the
# commercial document of the till (high under ``retail_require_rt_document=require``); a daily close
# ("Z") whose totals are not the documents of its register and day (a warning)
RETAIL_WITHOUT_RT_DOCUMENT = "RETAIL_WITHOUT_RT_DOCUMENT"
RT_DAILY_TOTAL_MISMATCH = "RT_DAILY_TOTAL_MISMATCH"

PAYMENT_CODES = (PAYMENT_WITHOUT_DOCUMENT,)
DOCUMENT_CODES = (DOCUMENT_AMOUNT_MISMATCH, DOCUMENT_UNMATCHED, RT_POS_MISMATCH)
TICKET_CODES = (MILLING_WITHOUT_SIAN, SIAN_OIL_MISMATCH)
CERTIFICATION_CODES = (MILLING_NOT_CERTIFIED,)  # also on the partita, never from the SIAN
SALE_CODES = (SALE_WITHOUT_DOCUMENT,)
CONTAINER_CODES = (AV_STORAGE_OVER_30_DAYS,)
RETAIL_CODES = (RETAIL_WITHOUT_RT_DOCUMENT,)
CLOSE_CODES = (RT_DAILY_TOTAL_MISMATCH,)
CODES = (PAYMENT_CODES + DOCUMENT_CODES + CERTIFICATION_CODES + TICKET_CODES + SALE_CODES + CONTAINER_CODES + RETAIL_CODES
         + CLOSE_CODES)

# the actions each code proposes (§5.3); the UI shows those allowed to the user (actions_for)
# a payment without its fiscal document stays open until it is resolved (decision of the owner,
# piano-ripresa §4): no closing by hand, and one closed before this rule opens again
NOT_CLOSABLE = frozenset({PAYMENT_WITHOUT_DOCUMENT})
ACTIONS = {
    PAYMENT_WITHOUT_DOCUMENT: ("link_document", "create_document", "void_payment"),
    DOCUMENT_AMOUNT_MISMATCH: ("open_document", "void_document", "close"),
    DOCUMENT_UNMATCHED: ("link_credit", "link_payment", "void_document", "close"),
    MILLING_WITHOUT_SIAN: ("create_sian_draft", "open_sian_line", "record_manual_sian", "close"),
    SIAN_OIL_MISMATCH: ("create_sian_draft", "open_sian_line", "record_manual_sian", "close"),
    SALE_WITHOUT_DOCUMENT: ("link_document", "close"),
    RT_POS_MISMATCH: ("open_document", "close"),
    # link an existing document to the partita, or record a new one for it
    MILLING_NOT_CERTIFIED: ("link_partita_document", "close"),
    # spread, send away or move the water (the by-products page), or close with a reason
    AV_STORAGE_OVER_30_DAYS: ("open_vegetation_water", "close"),
    # wave H (WH-R): record the document of the sale, or check the close (the counter page)
    RETAIL_WITHOUT_RT_DOCUMENT: ("open_retail_sale", "close"),
    RT_DAILY_TOTAL_MISMATCH: ("open_retail_close", "close"),
}
ADMIN_ACTIONS = frozenset({"void_payment", "void_document", "confirm_document"})
SIAN_ACTIONS = frozenset({"create_sian_draft", "open_sian_line", "record_manual_sian"})
# wave G (WG-F): the actions a document's kind refuses, never offered: no link to a document that
# certifies nothing (credits.linkable False: an RT void or return, a TD04, a self-invoice; 409
# document_not_linkable); the partite of an e-invoice of the SdI are those it bills and only its
# credit note voids it (409 einvoice_links_immutable, einvoice_credit_note_required)
NOT_LINKABLE_ACTIONS = frozenset({"link_credit", "link_payment"})
SDI_DOCUMENT_ACTIONS = frozenset({"link_credit", "void_document"})

CLOSE_REASON_MIN_LENGTH = 10
CLOSE_REASON_MAX_LENGTH = 200
MONEY = {"max_digits": 12, "decimal_places": 2}
ZERO = Decimal("0.00")


class ReconciliationError(DomainError):
    """A refused reconciliation operation: HTTP ``status`` and a stable ``code``."""

    default_detail = "Operazione di riconciliazione non consentita."


def subject_key(kind, pk) -> str:
    return f"{kind}:{pk}"


def severity_for(code, policy=None, details=None) -> str:
    """``block`` when the policy makes the code block the delivery; ``high`` for a POS payment
    without a document (review C6); else ``warning``."""
    policy = policy or AdminPolicy.get_current()
    value = (policy.reconciliation_item_policies or {}).get(code)
    if value == AdminPolicy.RECONCILIATION_BLOCK_DELIVERY:
        return ReconciliationItem.SEVERITY_BLOCK
    if code == PAYMENT_WITHOUT_DOCUMENT and (details or {}).get("method") == Payment.METHOD_POS:
        return ReconciliationItem.SEVERITY_HIGH
    if code in (AV_STORAGE_OVER_30_DAYS, RT_POS_MISMATCH):  # wave G: WG-S legal limit (§2.3), WG-F POS mismatch (§3.6)
        return ReconciliationItem.SEVERITY_HIGH
    if code == RETAIL_WITHOUT_RT_DOCUMENT and policy.retail_require_rt_document == AdminPolicy.DOCUMENT_REQUIRE:
        return ReconciliationItem.SEVERITY_HIGH  # wave H (WH-R, §5.2 point 4)
    return ReconciliationItem.SEVERITY_WARNING


def _finding(code, kind, pk, *, customer_id, campaign_id, **details):
    return {"code": code, "subject": (kind, pk), "customer_id": customer_id, "campaign_id": campaign_id,
            "details": details}


# --- detectors ---------------------------------------------------------------------------------


def _payment_cause(document_id, voided_at):
    if document_id is None:
        return "no_document"
    return "document_voided" if voided_at is not None else "document_unconfirmed"


def detect_payments(payments):
    """``PAYMENT_WITHOUT_DOCUMENT``: a payment not voided without a document, with a voided one,
    or with an ``other`` document still to be confirmed by an administrator (C3)."""
    rows = payments.filter(voided_at__isnull=True).filter(
        Q(fiscal_document__isnull=True) | ~FiscalDocument.certifying_q("fiscal_document__")
    ).values_list("id", "customer_id", "campaign_id", "amount", "method", "fiscal_document_id", "fiscal_document__voided_at")
    return [
        _finding(PAYMENT_WITHOUT_DOCUMENT, "payment", pk, customer_id=customer_id, campaign_id=campaign_id,
                 payment_id=pk, amount=text(amount), method=method, cause=_payment_cause(document_id, voided_at))
        for pk, customer_id, campaign_id, amount, method, document_id, voided_at in rows
    ]


def _campaigns_by_day(days):
    """``{day: campaign_id}`` (``Campaign.for_date`` once per distinct day)."""
    return {day: Campaign.for_date(day).id for day in set(days)}


def detect_documents(documents, *, today=None, policy=None):
    """``DOCUMENT_AMOUNT_MISMATCH``: the payments not voided linked to a document exceed its
    amount. ``DOCUMENT_UNMATCHED``: a document with no payment and no credit more than
    ``document_unmatched_grace_days`` after its date, or linked only to cancelled credits.
    Wave F (ADM-6): a by-product sale not voided is paid with its document as a payment is
    (it counts in what the document covers and matches it); a document left only with voided
    sales is unmatched at once (``cause: voided_sales``).
    Wave G (WG-F): a document that is a correction or a purchase (an RT void or return, an
    e-invoice credit note or self-invoice: ``credits.linkable`` False) is never unmatched;
    ``RT_POS_MISMATCH``: an RT sale with payments whose POS total differs from its electronic
    part (``amount_electronic``).
    Wave H (WH-R): a counter sale confirmed with the document pays it as a sale does (its total, its
    electronic part collected counts with the POS payments; its by-product sale counts with it, not
    on its own); an e-invoice of a counter sale (the invoice on request) is matched by its sale."""
    today = today or timezone.localdate()
    policy = policy or AdminPolicy.get_current()
    money = DecimalField(**MONEY)
    paid = (
        Payment.objects.filter(fiscal_document=OuterRef("pk"), voided_at__isnull=True)
        .order_by().values("fiscal_document").annotate(total=Sum("amount")).values("total")
    )
    pos = (
        Payment.objects.filter(fiscal_document=OuterRef("pk"), voided_at__isnull=True, method=Payment.METHOD_POS)
        .order_by().values("fiscal_document").annotate(total=Sum("amount")).values("total")
    )
    correction = Exists(EInvoice.objects.filter(fiscal_document=OuterRef("pk")).filter(
        Q(document_type=EInvoice.TD04) | Q(self_invoice=True)))
    sold = (
        ByProductSale.objects.filter(fiscal_document=OuterRef("pk"), voided_at__isnull=True, retail_sale__isnull=True)
        .order_by().values("fiscal_document").annotate(total=Sum("amount")).values("total")
    )
    # wave H (WH-R): the counter sales the document certifies
    counter = RetailSale.objects.filter(fiscal_document=OuterRef("pk"), status=RetailSale.STATUS_CONFIRMED)
    counter_sold = counter.order_by().values("fiscal_document").annotate(total=Sum("total_amount")).values("total")
    counter_pos = counter.order_by().values("fiscal_document").annotate(total=Sum("amount_electronic")).values("total")
    rows = documents.filter(voided_at__isnull=True).annotate(
        paid=Coalesce(Subquery(paid, output_field=money), ZERO, output_field=money),
        sold=Coalesce(Subquery(sold, output_field=money), ZERO, output_field=money)
        + Coalesce(Subquery(counter_sold, output_field=money), ZERO, output_field=money),
        has_payment=Exists(Payment.objects.filter(fiscal_document=OuterRef("pk"), voided_at__isnull=True))
        | Exists(ByProductSale.objects.filter(fiscal_document=OuterRef("pk"), voided_at__isnull=True))
        | Exists(counter) | Exists(EInvoice.objects.filter(fiscal_document=OuterRef("pk"), retail_sale__isnull=False)),
        has_voided_sale=Exists(ByProductSale.objects.filter(fiscal_document=OuterRef("pk"), voided_at__isnull=False)),
        has_link=Exists(FiscalDocumentCredit.objects.filter(document=OuterRef("pk"))),
        has_live_link=Exists(FiscalDocumentCredit.objects.filter(document=OuterRef("pk")).exclude(
            credit__status=PartitaCredit.STATUS_CANCELLED
        )),
        pos=Coalesce(Subquery(pos, output_field=money), ZERO, output_field=money)
        + Coalesce(Subquery(counter_pos, output_field=money), ZERO, output_field=money),
        is_correction=correction,
    ).values_list("id", "customer_id", "issued_on", "amount", "paid", "sold", "has_payment", "has_voided_sale", "has_link",
                  "has_live_link", "rt_document_kind", "amount_electronic", "pos", "is_correction")
    rows = list(rows)
    campaigns = _campaigns_by_day(row[2] for row in rows)
    grace = policy.document_unmatched_grace_days
    findings = []
    for (pk, customer_id, issued_on, amount, paid_total, sold, has_payment, has_voided_sale, has_link, has_live_link,
         rt_kind, electronic, pos_total, is_correction) in rows:
        campaign_id = campaigns[issued_on]
        paid_total += sold
        if paid_total > amount:
            findings.append(_finding(DOCUMENT_AMOUNT_MISMATCH, "document", pk, customer_id=customer_id,
                                     campaign_id=campaign_id, document_id=pk, amount=text(amount),
                                     paid=text(paid_total), difference=text(paid_total - amount)))
        if rt_kind == FiscalDocument.RT_SALE and electronic is not None and has_payment and pos_total != electronic:
            findings.append(_finding(RT_POS_MISMATCH, "document", pk, customer_id=customer_id, campaign_id=campaign_id,
                                     document_id=pk, amount_electronic=text(electronic), pos_payments=text(pos_total),
                                     difference=text(electronic - pos_total)))
        if is_correction or rt_kind in (FiscalDocument.RT_VOID, FiscalDocument.RT_RETURN):
            continue
        if not has_payment:
            if has_link and not has_live_link:
                findings.append(_finding(DOCUMENT_UNMATCHED, "document", pk, customer_id=customer_id,
                                         campaign_id=campaign_id, document_id=pk, amount=text(amount),
                                         cause="cancelled_credits"))
            elif has_voided_sale and not has_link:
                findings.append(_finding(DOCUMENT_UNMATCHED, "document", pk, customer_id=customer_id,
                                         campaign_id=campaign_id, document_id=pk, amount=text(amount),
                                         cause="voided_sales"))
            elif not has_link and (today - issued_on).days > grace:
                findings.append(_finding(DOCUMENT_UNMATCHED, "document", pk, customer_id=customer_id,
                                         campaign_id=campaign_id, document_id=pk, amount=text(amount),
                                         cause="no_match"))
    return findings


def detect_milling(ticket_ids, *, today=None, policy=None):
    """``MILLING_NOT_CERTIFIED`` (C1): a delivered partita whose certified amount is below what has
    been paid (``credits.certification``: the molenda's value plus the cash with a document),
    from ``milling_certification_grace_days`` days after the delivery (1, the default: from the
    next day, when the office has had the day to record its documents; 0: at once). Never reads
    the SIAN."""
    from . import credits

    today = today or timezone.localdate()
    policy = policy or AdminPolicy.get_current()
    grace = policy.milling_certification_grace_days
    states = credits.certification(ticket_ids)
    if not states:
        return []
    customers = dict(QueueTicket.objects.filter(pk__in=list(states)).values_list("id", "customer_id"))
    campaigns = dict(QueueTicket.objects.filter(pk__in=list(states)).values_list("id", "campaign_id"))
    findings = []
    for ticket_id, state in states.items():
        delivered_on = state["delivered_on"]
        if delivered_on is None or state["missing"] <= 0 or (today - delivered_on).days < grace:
            continue
        findings.append(_finding(
            MILLING_NOT_CERTIFIED, "ticket", ticket_id, customer_id=customers.get(ticket_id),
            campaign_id=campaigns.get(ticket_id), ticket_id=ticket_id,
            amount_to_certify=text(state["amount_to_certify"]), oil_value=text(state["oil_value"]),
            certified=text(state["certified"]), missing=text(state["missing"]),
        ))
    return findings


def detect_tickets(tickets):
    """The SIAN side (ADM-4): ``MILLING_WITHOUT_SIAN``, ``SIAN_OIL_MISMATCH``; nothing while the
    register is not available (wave E)."""
    tickets = list(tickets)
    if not tickets:
        return []
    return list(reconciliation_sian.detect(tickets) or [])


def sale_providers():
    """The providers of the by-product sales' findings (§1.5, wave F), each
    ``(sale_ids=None) -> list[Finding]`` of subject ``("sale", id)``: ``byproducts.detect_items``
    (ADM-6). Read at call time: the providers may import this module."""
    return (byproducts.detect_items,)


def detect_sales(sale_ids=None):
    """The findings of the sales ``sale_ids`` (a refresh: that sale, the other sales of a
    document), or of every sale (None: the nightly scan)."""
    return [finding for provider in sale_providers() for finding in (provider(sale_ids=sale_ids) or [])]


def detect_containers(container_ids=None):
    """Wave G (WG-S): ``AV_STORAGE_OVER_30_DAYS`` of the vegetation water containers
    (``spreading.detect_items``), never reading payments or documents."""
    from . import spreading  # at call time: spreading reaches this module through vegetation_water

    return list(spreading.detect_items(container_ids=container_ids) or [])


# --- synchronisation ---------------------------------------------------------------------------


def _subject_fields(kind, pk):
    return {"ticket": {"ticket_id": pk}, "payment": {"payment_id": pk}, "document": {"document_id": pk},
            "sale": {"sale_id": pk}, "vegetation_water_container": {"vegetation_water_container_id": pk},
            "retail_sale": {"retail_sale_id": pk}, "rt_daily_close": {"rt_daily_close_id": pk}}.get(kind, {})


def _sync(subjects, codes, findings, *, actor=None, policy=None):
    """Make the items of ``subjects`` (``{subject_key: (kind, pk)}``) and ``codes`` match the
    ``findings``: open the new ones (unless closed by hand for that pair), update the open
    ones, resolve the open ones whose condition is gone. Returns ``(opened, resolved, changed_ids)``."""
    if not subjects:
        return 0, 0, []
    policy = policy or AdminPolicy.get_current()
    found = {}
    for finding in findings:
        kind, pk = finding["subject"]
        key = subject_key(kind, pk)
        if key in subjects and finding["code"] in codes:
            found[(finding["code"], key)] = finding
    existing = list(
        ReconciliationItem.objects.select_for_update().filter(
            code__in=codes, subject_key__in=list(subjects),
            status__in=[ReconciliationItem.STATUS_OPEN, ReconciliationItem.STATUS_CLOSED],
        ).order_by("id")
    )
    open_items = {(item.code, item.subject_key): item for item in existing if item.status == ReconciliationItem.STATUS_OPEN}
    closed = {(item.code, item.subject_key) for item in existing
              if item.status == ReconciliationItem.STATUS_CLOSED and item.code not in NOT_CLOSABLE}
    opened = resolved = 0
    changed = []
    now = timezone.now()
    for pair, finding in found.items():
        code, key = pair
        severity = severity_for(code, policy, finding["details"])
        item = open_items.get(pair)
        if item is not None:
            fields = []
            if item.details != finding["details"]:
                item.details = finding["details"]
                fields.append("details")
            if item.severity != severity:
                item.severity = severity
                fields.append("severity")
            if fields:
                item.save(update_fields=fields)
                changed.append(item.id)
            continue
        if pair in closed:
            continue
        kind, pk = finding["subject"]
        try:
            with transaction.atomic():
                item = ReconciliationItem.objects.create(
                    code=code, subject_key=key, severity=severity, campaign_id=finding["campaign_id"],
                    customer_id=finding.get("customer_id"), details=finding["details"], **_subject_fields(kind, pk),
                )
        except IntegrityError:  # opened meanwhile by another transaction
            continue
        opened += 1
        changed.append(item.id)
        audit("reconciliation.item_opened",
              {"item_id": item.id, "code": code, "subject_key": key, "severity": severity, "details": finding["details"]},
              actor=actor, target=item)
    for pair, item in open_items.items():
        if pair in found:
            continue
        item.status = ReconciliationItem.STATUS_RESOLVED
        item.resolved_at = now
        item.save(update_fields=["status", "resolved_at"])
        resolved += 1
        changed.append(item.id)
        audit("reconciliation.item_resolved", {"item_id": item.id, "code": item.code, "subject_key": item.subject_key},
              actor=actor, target=item)
    if changed:
        staff_alerts.publish("reconciliation.updated", item_ids=sorted(changed))
    return opened, resolved, changed


def _payment_subjects(payment_ids):
    return {subject_key("payment", pk): ("payment", pk) for pk in payment_ids}


def _document_subjects(document_ids):
    return {subject_key("document", pk): ("document", pk) for pk in document_ids}


def _ticket_subjects(ticket_ids):
    return {subject_key("ticket", pk): ("ticket", pk) for pk in ticket_ids}


def _sale_subjects(sale_ids):
    return {subject_key("sale", pk): ("sale", pk) for pk in sale_ids}


def _container_subjects(container_ids):
    return {subject_key("vegetation_water_container", pk): ("vegetation_water_container", pk) for pk in container_ids}


def _retail_subjects(sale_ids):
    return {subject_key("retail_sale", pk): ("retail_sale", pk) for pk in sale_ids}


def _close_subjects(close_ids):
    return {subject_key("rt_daily_close", pk): ("rt_daily_close", pk) for pk in close_ids}


def _sync_retail(sale_ids, *, actor=None, policy=None):
    from . import retail  # at call time: services.retail calls this module

    return _sync(_retail_subjects(sale_ids), RETAIL_CODES, retail.detect_sale_items(sale_ids), actor=actor, policy=policy)


def _sync_closes(close_ids, *, actor=None, policy=None):
    from . import retail

    return _sync(_close_subjects(close_ids), CLOSE_CODES, retail.detect_close_items(close_ids), actor=actor, policy=policy)


def refresh(*, ticket=None, payment=None, document=None, sale=None, container=None, retail_sale=None, rt_daily_close=None,
            actor=None):
    """Recompute the items of the given subjects in the caller's transaction (a payment also
    recomputes its document; a payment and a document also the certification of their partite,
    C1). ``sale``: a by-product sale (wave F, ADM-6), from ``sale_providers()``; ``container``: a
    vegetation water container (wave G, WG-S), ``detect_containers``. Wave H (WH-R): ``retail_sale``
    a counter sale, ``rt_daily_close`` a daily close; a document also recomputes the closes of its
    register and day and its counter sales."""
    policy = AdminPolicy.get_current()
    with transaction.atomic():
        certify = set()
        if payment is not None:
            _sync(_payment_subjects([payment.pk]), PAYMENT_CODES,
                  detect_payments(Payment.objects.filter(pk=payment.pk)), actor=actor, policy=policy)
            document_id = Payment.objects.filter(pk=payment.pk).values_list("fiscal_document_id", flat=True).first()
            if document_id is not None and (document is None or document.pk != document_id):
                certify |= _refresh_documents([document_id], actor=actor, policy=policy)
            # the partite of its credits (an allocation to a bulk sale, wave H, has no partita)
            certify |= set(PaymentAllocation.objects.filter(payment_id=payment.pk, credit__isnull=False)
                           .values_list("credit__ticket_id", flat=True))
        if document is not None:
            certify |= _refresh_documents([document.pk], actor=actor, policy=policy)
            # wave F (ADM-6): the by-product sales paid with the document (voiding it reopens theirs)
            sale_ids = set(ByProductSale.objects.filter(fiscal_document_id=document.pk).values_list("id", flat=True))
            sale_ids.discard(getattr(sale, "pk", None))
            if sale_ids:
                _sync(_sale_subjects(sale_ids), SALE_CODES, detect_sales(sale_ids), actor=actor, policy=policy)
        if ticket is not None:
            _sync(_ticket_subjects([ticket.pk]), TICKET_CODES, detect_tickets([ticket]), actor=actor, policy=policy)
            certify.add(ticket.pk)
        if sale is not None:
            _sync(_sale_subjects([sale.pk]), SALE_CODES, detect_sales([sale.pk]), actor=actor, policy=policy)
        if container is not None:
            _sync(_container_subjects([container.pk]), CONTAINER_CODES, detect_containers([container.pk]), actor=actor,
                  policy=policy)
        retail_ids = {retail_sale.pk} if retail_sale is not None else set()
        close_ids = {rt_daily_close.pk} if rt_daily_close is not None else set()
        if document is not None:
            from . import retail

            retail_ids |= set(RetailSale.objects.filter(fiscal_document_id=document.pk).values_list("id", flat=True))
            close_ids |= {close.pk for close in retail.closes_of_documents([document.pk])}
        if retail_ids:
            _sync_retail(retail_ids, actor=actor, policy=policy)
        if close_ids:
            _sync_closes(close_ids, actor=actor, policy=policy)
        _refresh_certification(certify, actor=actor, policy=policy)


def _refresh_documents(document_ids, *, actor=None, policy=None):
    """Recompute the documents' items; returns the ids of their partite (C1)."""
    _sync(_document_subjects(document_ids), DOCUMENT_CODES,
          detect_documents(FiscalDocument.objects.filter(pk__in=document_ids), policy=policy), actor=actor, policy=policy)
    return set(FiscalDocumentCredit.objects.filter(document_id__in=document_ids, ticket__isnull=False).values_list(
        "ticket_id", flat=True))


def _refresh_certification(ticket_ids, *, actor=None, policy=None, today=None):
    ids = {pk for pk in ticket_ids if pk is not None}
    if not ids:
        return 0, 0, []
    return _sync(_ticket_subjects(ids), CERTIFICATION_CODES, detect_milling(ids, today=today, policy=policy),
                 actor=actor, policy=policy)


def delivery_blockers(ticket) -> list:
    """The open items of the partita's customer whose code blocks the delivery (policy)."""
    policy = AdminPolicy.get_current()
    codes = [code for code, value in (policy.reconciliation_item_policies or {}).items()
             if value == AdminPolicy.RECONCILIATION_BLOCK_DELIVERY]
    if not codes:
        return []
    items = ReconciliationItem.objects.filter(
        status=ReconciliationItem.STATUS_OPEN, customer_id=ticket.customer_id, code__in=codes
    ).order_by("id").values_list("id", "code")
    return [{"id": pk, "code": code} for pk, code in items]


def open_items_older_than(older_than_days, *, now=None):
    """The open items detected more than ``older_than_days`` days before ``now`` (default: now):
    the one rule of ``count_open`` and of the items the morning digest marks reminded (the
    ``older_than_days`` filter of ``GET /reconciliation/items/`` applies the same cutoff)."""
    cutoff = (now or timezone.now()) - timedelta(days=max(0, int(older_than_days or 0)))
    return ReconciliationItem.objects.filter(status=ReconciliationItem.STATUS_OPEN, detected_at__lt=cutoff)


def count_open(*, older_than_days, now=None) -> int:
    """How many items ``open_items_older_than`` gives (``staff_alerts.daily_digest``, with the
    digest's ``now``)."""
    return open_items_older_than(older_than_days, now=now).count()


def apply_policy_severity(policy=None):
    """The severity of every open item from the policy (after it changed)."""
    policy = policy or AdminPolicy.get_current()
    changed = []
    # by increasing id, as _sync locks them (the model orders by -detected_at)
    for item in ReconciliationItem.objects.select_for_update().filter(status=ReconciliationItem.STATUS_OPEN).order_by("id"):
        severity = severity_for(item.code, policy, item.details)
        if item.severity != severity:
            item.severity = severity
            item.save(update_fields=["severity"])
            changed.append(item.id)
    if changed:
        staff_alerts.publish("reconciliation.updated", item_ids=sorted(changed))
    return changed


# --- scan --------------------------------------------------------------------------------------


def scan_campaigns(today=None):
    today = today or timezone.localdate()
    current = Campaign.for_date(today)
    previous = Campaign.for_date(current.start_date - timedelta(days=1))
    return previous, current


def scan(*, actor=None, today=None):
    """Recompute every subject of the current and the previous campaign, and every subject with
    an open item. Idempotent (one open item per code and subject). Returns the counts."""
    today = today or timezone.localdate()
    previous, current = scan_campaigns(today)
    policy = AdminPolicy.get_current()
    opened = resolved = 0
    with transaction.atomic():
        open_items = ReconciliationItem.objects.filter(status=ReconciliationItem.STATUS_OPEN)
        payment_ids = set(Payment.objects.filter(campaign__in=[previous, current]).values_list("id", flat=True))
        payment_ids |= set(open_items.filter(payment__isnull=False).values_list("payment_id", flat=True))
        document_ids = set(FiscalDocument.objects.filter(
            issued_on__gte=previous.start_date, issued_on__lte=current.end_date
        ).values_list("id", flat=True))
        document_ids |= set(open_items.filter(document__isnull=False).values_list("document_id", flat=True))
        result = _sync(_payment_subjects(payment_ids), PAYMENT_CODES,
                       detect_payments(Payment.objects.filter(pk__in=payment_ids)), actor=actor, policy=policy)
        opened += result[0]
        resolved += result[1]
        result = _sync(_document_subjects(document_ids), DOCUMENT_CODES,
                       detect_documents(FiscalDocument.objects.filter(pk__in=document_ids), today=today, policy=policy),
                       actor=actor, policy=policy)
        opened += result[0]
        resolved += result[1]
        delivered = set(OilSettlement.objects.filter(
            delivered_at__date__gte=previous.start_date, delivered_at__date__lte=current.end_date
        ).values_list("ticket_id", flat=True))
        delivered |= set(open_items.filter(ticket__isnull=False, code__in=CERTIFICATION_CODES).values_list(
            "ticket_id", flat=True))
        result = _refresh_certification(delivered, actor=actor, policy=policy, today=today)
        opened += result[0]
        resolved += result[1]
        ticket_ids = set(open_items.filter(ticket__isnull=False, code__in=TICKET_CODES).values_list("ticket_id", flat=True))
        if reconciliation_sian.AVAILABLE:
            ticket_ids |= set(QueueTicket.objects.filter(
                batch__completed_at__date__gte=previous.start_date, batch__completed_at__date__lte=current.end_date
            ).values_list("id", flat=True))
        if ticket_ids:
            tickets = QueueTicket.objects.filter(pk__in=ticket_ids).select_related("customer", "batch")
            result = _sync(_ticket_subjects(ticket_ids), TICKET_CODES, detect_tickets(tickets), actor=actor, policy=policy)
            opened += result[0]
            resolved += result[1]
        sale_findings = detect_sales()
        sale_ids = {finding["subject"][1] for finding in sale_findings if finding["subject"][0] == "sale"}
        sale_ids |= set(open_items.filter(sale__isnull=False).values_list("sale_id", flat=True))
        if sale_ids:
            result = _sync(_sale_subjects(sale_ids), SALE_CODES, sale_findings, actor=actor, policy=policy)
            opened += result[0]
            resolved += result[1]
        # wave G (WG-S): every container (the age grows with the days, nothing else touches it)
        container_findings = detect_containers()
        container_ids = {finding["subject"][1] for finding in container_findings}
        container_ids |= set(open_items.filter(vegetation_water_container__isnull=False).values_list(
            "vegetation_water_container_id", flat=True))
        if container_ids:
            result = _sync(_container_subjects(container_ids), CONTAINER_CODES, container_findings, actor=actor, policy=policy)
            opened += result[0]
            resolved += result[1]
        # wave H (WH-R): the counter sales of the two campaigns and those with an open item, the closes
        from . import retail

        retail_ids = retail.recent_sale_ids(previous.start_date)
        retail_ids |= set(open_items.filter(retail_sale__isnull=False).values_list("retail_sale_id", flat=True))
        if retail_ids:
            result = _sync_retail(retail_ids, actor=actor, policy=policy)
            opened += result[0]
            resolved += result[1]
        close_ids = retail.close_ids_since(previous.start_date)
        close_ids |= set(open_items.filter(rt_daily_close__isnull=False).values_list("rt_daily_close_id", flat=True))
        if close_ids:
            result = _sync_closes(close_ids, actor=actor, policy=policy)
            opened += result[0]
            resolved += result[1]
        still_open = ReconciliationItem.objects.filter(status=ReconciliationItem.STATUS_OPEN).count()
    return {"opened": opened, "resolved": resolved, "open": still_open,
            "campaign_ids": [previous.id, current.id], "sian_available": reconciliation_sian.AVAILABLE}


@shared_task
def nightly_scan():
    """The nightly recomputation (CELERY_BEAT_SCHEDULE, 06:45 Europe/Rome); the counts go to the
    log (``POST /reconciliation/scan/`` answers them)."""
    counts = scan()
    logger.info("Reconciliation scan: %s opened, %s resolved, %s open", counts["opened"], counts["resolved"], counts["open"])


# --- closing -----------------------------------------------------------------------------------


def close_item(item_id, reason, *, actor):
    """Close an open item with a reason (the policy's roles, checked by the view)."""
    reason = reason.strip() if isinstance(reason, str) else ""
    if len(reason) < CLOSE_REASON_MIN_LENGTH:
        raise ReconciliationError(400, "close_reason_required",
                                  f"Scrivi un motivo di almeno {CLOSE_REASON_MIN_LENGTH} caratteri.",
                                  min_length=CLOSE_REASON_MIN_LENGTH)
    if len(reason) > CLOSE_REASON_MAX_LENGTH:
        raise ReconciliationError(400, "reason_too_long", f"Il motivo supera i {CLOSE_REASON_MAX_LENGTH} caratteri.")
    with transaction.atomic():
        item = ReconciliationItem.objects.select_for_update().filter(pk=item_id).first()
        if item is None:
            raise ReconciliationError(404, "not_found", "Punto non trovato.")
        if item.status != ReconciliationItem.STATUS_OPEN:
            raise ReconciliationError(409, "item_not_open", "Il punto non è aperto.", current_status=item.status)
        if item.code in NOT_CLOSABLE:
            raise ReconciliationError(409, "item_not_closable", "Questo punto si chiude solo risolvendolo.", item_code=item.code)
        item.status = ReconciliationItem.STATUS_CLOSED
        item.closed_at = timezone.now()
        item.closed_by = actor if getattr(actor, "pk", None) else None
        item.close_reason = reason
        item.save(update_fields=["status", "closed_at", "closed_by", "close_reason"])
        audit("reconciliation.item_closed",
              {"item_id": item.id, "code": item.code, "subject_key": item.subject_key, "reason": reason},
              actor=actor, target=item)
        staff_alerts.publish("reconciliation.updated", item_ids=[item.id])
    return item


def _refused_by_document(item):
    """The actions the document of a document's item refuses (``NOT_LINKABLE_ACTIONS``,
    ``SDI_DOCUMENT_ACTIONS``); no query when the caller selected ``document__einvoice``."""
    if item.code not in DOCUMENT_CODES or item.document_id is None:
        return frozenset()
    from . import credits  # at call time, as detect_milling

    document = item.document
    refused = set()
    if not credits.linkable(document):
        refused |= NOT_LINKABLE_ACTIONS
    if document.source == FiscalDocument.SOURCE_SDI:
        refused |= SDI_DOCUMENT_ACTIONS
    return refused


def actions_for(item, *, can_close, admin, sian_confirm=False):
    """The actions of an open item allowed to a user who may (``can_close``) or may not close
    items, is or is not an administrator, and may or may not confirm SIAN lines
    (``sian_confirm``: the policy ``sian_confirm_roles``); none for a resolved or closed item.
    The SIAN actions follow the register's permissions: ``create_sian_draft`` is a ``rebuild``
    (ADMINS), ``record_manual_sian`` a manual entry (``sian_confirm_roles``), ``open_sian_line``
    a read (STAFF). Wave G: never an action the item's document refuses (an e-invoice of the SdI:
    neither ``link_credit`` nor ``void_document``; a document that certifies nothing: neither
    ``link_credit`` nor ``link_payment``)."""
    if item.status != ReconciliationItem.STATUS_OPEN:
        return []
    actions = ACTIONS.get(item.code, ("close",))
    if item.code == PAYMENT_WITHOUT_DOCUMENT and (item.details or {}).get("cause") == "document_unconfirmed":
        # the payment has its "other" document: an administrator confirms it (C3), nothing to link
        actions = ("confirm_document", "void_payment")
    refused = _refused_by_document(item)
    allowed = []
    for action in actions:
        if action in refused:
            continue
        if action == "close" and not can_close:
            continue
        if action in ADMIN_ACTIONS and not admin:
            continue
        if action in SIAN_ACTIONS and not reconciliation_sian.AVAILABLE:
            continue
        if action == "create_sian_draft" and not admin:
            continue
        if action == "record_manual_sian" and not sian_confirm:
            continue
        allowed.append(action)
    return allowed


# --- the view per partita ----------------------------------------------------------------------


def partite_queryset(*, campaign, date_from=None, date_to=None, with_items=False, code=None, q=None):
    """The partite with a completed milling in ``campaign`` (by the date of the milling's end,
    Europe/Rome), filtered; newest first. The third-party ones only (wave H, H0-1: an own partita has
    no customer, no credit and nothing to certify)."""
    queryset = QueueTicket.objects.filter(
        account=QueueTicket.ACCOUNT_THIRD_PARTY,
        batch__completed_at__isnull=False,
        batch__completed_at__date__gte=max(campaign.start_date, date_from) if date_from else campaign.start_date,
        batch__completed_at__date__lte=min(campaign.end_date, date_to) if date_to else campaign.end_date,
    )
    if with_items or code:
        items = ReconciliationItem.objects.filter(status=ReconciliationItem.STATUS_OPEN)
        if code:
            items = items.filter(code=code)
        queryset = queryset.filter(
            Exists(items.filter(ticket=OuterRef("pk")))
            | Exists(items.filter(payment__allocations__credit__ticket=OuterRef("pk")))
            | Exists(items.filter(document__credit_links__ticket=OuterRef("pk")))
        )
    if q:
        term = q.strip()
        condition = Q(customer__customer_number__icontains=term) | Q(customer__full_name__icontains=term)
        if term.isdigit():
            condition |= Q(queue_number=int(term))
        queryset = queryset.filter(condition)
    return queryset.order_by("-batch__completed_at", "-id")


def _oil_kg(batch, density):
    """The batch's kg; for a batch recorded in litres only (before F1), litres × its density at
    the cent, HALF_UP as services.oil computes it."""
    if batch.oil_kg is not None:
        return Decimal(batch.oil_kg).quantize(CENT, rounding=ROUND_HALF_UP)
    liters = Decimal(batch.oil_liters or 0)
    if liters <= 0:
        return None
    return (liters * Decimal(batch.oil_density_kg_per_l or density)).quantize(CENT, rounding=ROUND_HALF_UP)


def partite_rows(queryset, *, offset=0, limit=None):
    """The rows of §5.3 for the partite of ``queryset`` (unsliced: the page is ``offset`` and
    ``limit``), in a constant number of queries: olives, oil (corrected or not), the SIAN (or
    ``{"available": false}``), the amount due (the credit, or the charges as an estimate), paid,
    certified and the open items. Review C1, C2, C5: ``amount_to_certify`` (the delivery's gross
    total, cash plus ``oil_value``), ``prices_include_vat`` and the certification delay
    (``certification_delay_days``); all the amounts are gross."""
    from . import credits as credits_service
    from . import oil as oil_service
    from . import pricing

    page = (
        queryset.select_related("customer", "campaign", "batch")
        .annotate(first_weighing_at=Min("weighings__occurred_at"))
        .prefetch_related("weighings", Prefetch("charges", queryset=PartitaCharge.objects.select_related("item")))
    )
    tickets = list(page[offset:offset + limit] if limit is not None else page[offset:])
    ids = [ticket.id for ticket in tickets]
    if not ids:
        return []
    credits = {credit.ticket_id: credit for credit in PartitaCredit.objects.with_residual().filter(ticket_id__in=ids)}
    vat = pricing.VatContext(eager=True)
    certification = credits_service.certification(ids, vat=vat)
    certified = dict(
        FiscalDocumentCredit.objects.filter(ticket_id__in=ids).filter(FiscalDocument.certifying_q("document__"))
        .values("ticket_id").annotate(total=Sum("amount")).values_list("ticket_id", "total")
    )
    corrected = set(OilCorrection.objects.filter(
        batch__ticket_id__in=ids, status=OilCorrection.STATUS_APPLIED
    ).values_list("batch__ticket_id", flat=True))
    sian = reconciliation_sian.oil_registered(ids) if reconciliation_sian.AVAILABLE else {}
    payments_of = {}
    for payment_id, ticket_id in PaymentAllocation.objects.filter(credit__ticket_id__in=ids).values_list(
        "payment_id", "credit__ticket_id"
    ):
        payments_of.setdefault(payment_id, set()).add(ticket_id)
    documents_of = {}
    items_by_ticket = {}
    for document_id, ticket_id in FiscalDocumentCredit.objects.filter(ticket_id__in=ids).values_list("document_id", "ticket_id"):
        documents_of.setdefault(document_id, set()).add(ticket_id)
    items = ReconciliationItem.objects.filter(status=ReconciliationItem.STATUS_OPEN).filter(
        Q(ticket_id__in=ids) | Q(payment_id__in=list(payments_of)) | Q(document_id__in=list(documents_of))
    ).order_by("id").values_list("id", "code", "severity", "ticket_id", "payment_id", "document_id")
    for item_id, code, severity, ticket_id, payment_id, document_id in items:
        targets = set()
        if ticket_id in ids:
            targets.add(ticket_id)
        targets |= payments_of.get(payment_id, set())
        targets |= documents_of.get(document_id, set())
        for target in targets:
            items_by_ticket.setdefault(target, []).append({"id": item_id, "code": code, "severity": severity})

    config = AppConfiguration.get_current()
    catalog = pricing.PriceCatalog()
    density = oil_service.configured_density(config)
    rows = []
    for ticket in tickets:
        batch = ticket.batch
        credit = credits.get(ticket.id)
        live_credit = credit is not None and credit.status != PartitaCredit.STATUS_CANCELLED
        state = certification.get(ticket.id)
        if live_credit:
            amount_due = credit.amount_due
            estimate = credit.is_provisional
        elif state is not None:  # delivered and paid with the molenda only: nothing due in cash
            amount_due = ZERO
            estimate = False
        else:
            amount_due = pricing.gross_total(ticket, vat=vat, catalog=catalog, config=config)
            estimate = True
        completed = timezone.localtime(batch.completed_at)
        rows.append({
            "ticket_id": ticket.id,
            "queue_number": ticket.queue_number,
            "campaign": {"id": ticket.campaign_id, "label": ticket.campaign.label},
            "customer": {"id": ticket.customer_id, "customer_number": ticket.customer.customer_number,
                         "full_name": ticket.customer.full_name},
            "status": ticket.status,
            "completed_at": completed.isoformat(),
            "milling_date": completed.date().isoformat(),
            "olives_kg": text(ticket.olives_kg),
            "oil_kg": text(_oil_kg(batch, density)),
            "oil_corrected": ticket.id in corrected,
            "sian": sian.get(ticket.id, {"available": True}) if reconciliation_sian.AVAILABLE else {"available": False},
            "credit_id": credit.id if live_credit else None,
            "credit_status": credit.status if credit is not None else None,
            "amount_due": text(amount_due),
            "amount_estimated": estimate,
            "paid": text(credit.allocated if live_credit else ZERO),
            "certified": text(certified.get(ticket.id) or ZERO),
            "amount_to_certify": text(state["amount_to_certify"] if state else amount_due),
            "oil_value": text(state["oil_value"] if state else ZERO),
            "certification_missing": text(state["missing"] if state else ZERO),
            "certification_delay_days": state["delay_days"] if state else None,
            "prices_include_vat": vat.included,
            "vat_included": True,  # every amount of the row is gross (review C2)
            "items": items_by_ticket.get(ticket.id, []),
        })
    return rows
