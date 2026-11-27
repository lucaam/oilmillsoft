"""WP-PAG+ADM-5, credits, payments and fiscal documents
(docs/specs/amministrazione-sian-pacchetti.md §5.4, fase-2-pagamenti-e-limiti.md §2.9).

Paths: /credits/[{id}/], /credits/cash-summary/, /credits/pickup-check/{ticket_id}/,
/customers/{id}/account/, /customers/{id}/payment-terms/,
/payments/[{id}/void|allocations|fiscal-document/], /fiscal-documents/[{id}/void|confirm|credits/],
/admin-policy/credits/. /credits/remind/ is in views/reminders.py, /regulatory-thresholds/ in
views/compliance.py.

Included by config/urls.py under /api/v1/ before the router (FEATURE_URL_MODULES). Permissions
are declarative: everything for the STAFF, voids and agreed due dates for the ADMINS, the policy
read by the STAFF and written by the ADMINS; tablet, forklift, viewer and anonymous users get
403. The logic stays in services.credits. Errors: ``{detail, code, ...}`` (400 validation, 404,
405 for PUT/PATCH/DELETE of payments and documents, 409 conflicts and confirmations). Amounts
are decimal strings with 2 decimals. The writes of payments and documents accept
``Idempotency-Key``.

Review of wave E (amministrazione-revisione-ondata-e.md): every amount is gross
(``vat_included: true``, C2); a credit carries the certification of its partita (C1:
``certification {amount_to_certify, oil_value, certified, missing, delay_days}``); a payment its
certification delay (C5) and why it was voided (C4); a document its subtype and confirmation
(C3: ``POST /fiscal-documents/{id}/confirm/``, ADMINS) and the corrective document of its void.
The policy section has ``price_list_vat_mode`` and ``milling_certification_grace_days``.

Wave F (ADM-6): a document pays the by-product sales recorded with it, as the reconciliation
counts them: ``paid_amount`` includes the sales not voided (``sales_amount``, ``sales_count``;
the detail lists them in ``sales``) and ``unlinked`` leaves out the documents with a sale.
"""

import csv
import io
import re

from django.db import transaction
from django.db.models import Count, ExpressionWrapper, F, Max, OuterRef, Prefetch, Q, Subquery, Sum
from django.db.models.functions import Coalesce
from django.http import HttpResponse
from django.urls import path
from django.utils import timezone
from rest_framework import status
from rest_framework.response import Response
from rest_framework.views import APIView

from ..idempotency import idempotent
from ..models import (
    AdminPolicy,
    ByProductSale,
    Campaign,
    Customer,
    FiscalDocument,
    FiscalDocumentCredit,
    PartitaCredit,
    Payment,
    PaymentAllocation,
    QueueTicket,
)
from ..permissions import ADMINS, STAFF, roles_required
from ..services import credits, pricing, reconciliation, thresholds
from ..services.audit import record as audit
from ..services.credits import CreditError, money, text
from ..spreadsheet import number_cell, text_cell

DEFAULT_PAGE_SIZE = 25
MAX_PAGE_SIZE = 200
PAYMENT_PROJECTION = (
    "id", "customer_id", "amount", "method", "received_on", "fiscal_document_id", "allocated", "unallocated", "warnings",
)
DOCUMENT_PROJECTION = ("id", "kind", "number", "issued_on", "amount", "customer_id", "voided_at")
# what @idempotent keeps of a credit and of the payment terms: ids, amounts, dates and codes (the
# agreement notes are free texts that may name a person)
CREDIT_PROJECTION = ("id", "ticket_id", "customer_id", "amount_due", "residual", "status", "due_date", "terms_basis")
TERMS_PROJECTION = ("payment_terms_days", "vat_regime", "b2b", "kind")


def _error(exc):
    return Response(exc.as_dict(), status=exc.status)


def _bad_request(detail, code, **extra):
    return Response({"detail": detail, "code": code, **extra}, status=status.HTTP_400_BAD_REQUEST)


def _int_param(request, name):
    value = request.query_params.get(name)
    if value in (None, ""):
        return None
    try:
        return int(value)
    except (TypeError, ValueError):
        raise CreditError(400, "invalid_parameter", f"Parametro non valido: {name}.", field=name) from None


def _bool_param(request, name):
    return (request.query_params.get(name) or "").strip().lower() in {"1", "true", "yes", "on"}


def _paging(request):
    page = max(1, _int_param(request, "page") or 1)
    size = min(MAX_PAGE_SIZE, max(1, _int_param(request, "page_size") or DEFAULT_PAGE_SIZE))
    return page, size


def _page(request, rows):
    """Manual pagination of a list already in memory: ``{count, page, page_size, results}``."""
    page, size = _paging(request)
    start = (page - 1) * size
    return {"count": len(rows), "page": page, "page_size": size, "results": rows[start:start + size]}


def _page_queryset(request, queryset, serialize):
    """The pagination of a queryset in the database (the count and one page of rows, whatever
    the total): ``{count, page, page_size, results}``."""
    page, size = _paging(request)
    start = (page - 1) * size
    return {"count": queryset.count(), "page": page, "page_size": size,
            "results": [serialize(row) for row in queryset[start:start + size]]}


def _campaign_param(request, *, default_current=False):
    value = request.query_params.get("campaign")
    if value in (None, "", "all"):
        return Campaign.current() if default_current and value != "all" else None
    try:
        campaign = Campaign.objects.filter(pk=int(value)).first()
    except (TypeError, ValueError):
        campaign = None
    if campaign is None:
        raise CreditError(400, "invalid_campaign", "Campagna non trovata.", field="campaign")
    return campaign


def _iso(value):
    return timezone.localtime(value).isoformat() if value else None


# --- payloads ---------------------------------------------------------------------------------


def document_brief(document):
    if document is None:
        return None
    return {
        "id": document.id, "kind": document.kind, "other_kind": document.other_kind, "number": document.number,
        "rt_serial": document.rt_serial, "issued_on": document.issued_on.isoformat(), "amount": text(document.amount),
        "voided": document.voided_at is not None,
        "needs_confirmation": document.needs_confirmation,
        "confirmed_at": _iso(document.confirmed_at),
        "certifies": document.certifies,
    }


def _void_payload(row):
    return {
        "void_kind": row.void_kind,
        "corrective_number": row.corrective_number,
        "corrective_date": row.corrective_date.isoformat() if row.corrective_date else None,
    }


def allocation_payload(allocation):
    """An allocation: to a partita's credit (``credit_id``, ``ticket_id``, ``queue_number``) or, wave H
    (WH-P), to a bulk oil sale (``bulk_sale_id``; the credit's fields null)."""
    credit = allocation.credit if allocation.credit_id else None
    return {
        "id": allocation.id, "payment_id": allocation.payment_id, "credit_id": allocation.credit_id,
        "ticket_id": credit.ticket_id if credit else None, "queue_number": credit.ticket.queue_number if credit else None,
        "bulk_sale_id": allocation.bulk_sale_id, "amount": text(allocation.amount),
    }


def payment_payload(payment, *, warnings=None):
    allocations = list(payment.allocations.all())
    allocated = money(sum((allocation.amount for allocation in allocations), money(0)))
    document = payment.fiscal_document
    data = {
        "id": payment.id,
        "customer_id": payment.customer_id,
        "campaign_id": payment.campaign_id,
        "received_on": payment.received_on.isoformat(),
        "amount": text(payment.amount),
        "method": payment.method,
        "oil_kg": text(payment.oil_kg),
        "oil_value_per_kg": text(payment.oil_value_per_kg),
        "reference": payment.reference,
        "notes": payment.notes,
        "fiscal_document_id": payment.fiscal_document_id,
        "fiscal_document": document_brief(document),
        "has_document": document is not None and document.voided_at is None,
        "document_certifies": document is not None and document.certifies,
        # review C5: the days the document came after the payment (None without a document)
        "certification_delay_days": credits.certification_delay(payment.received_on, document.issued_on)
        if document is not None and document.voided_at is None else None,
        "document_pending_reason": payment.document_pending_reason,
        "recorded_by_username": payment.recorded_by_username,
        "recorded_at": _iso(payment.recorded_at),
        "voided_at": _iso(payment.voided_at),
        "void_reason": payment.void_reason,
        **_void_payload(payment),
        "allocated": text(allocated),
        "unallocated": text(payment.amount - allocated) if payment.voided_at is None else text(0),
        "allocations": [allocation_payload(allocation) for allocation in allocations],
    }
    if warnings is not None:
        data["warnings"] = warnings
    return data


def _payments_queryset():
    return Payment.objects.select_related("fiscal_document").prefetch_related(
        Prefetch("allocations", queryset=PaymentAllocation.objects.select_related("credit__ticket").order_by("id"))
    )


def credit_payload(credit, today=None, certification=None):
    """A credit annotated by ``with_residual()``, with its document links prefetched;
    ``certification``: ``credits.certification`` of its partita (computed once per page)."""
    today = today or timezone.localdate()
    is_open = credit.status == PartitaCredit.STATUS_OPEN
    residual = credit.residual if is_open else money(0)
    return {
        "id": credit.id,
        "ticket_id": credit.ticket_id,
        "queue_number": credit.ticket.queue_number,
        "customer_id": credit.customer_id,
        "campaign": {"id": credit.campaign_id, "label": credit.campaign.label},
        "amount_due": text(credit.amount_due),
        "allocated": text(credit.allocated),
        "residual": text(residual),
        "is_provisional": credit.is_provisional,
        "status": credit.status,
        "due_date": credit.due_date.isoformat() if credit.due_date else None,
        "terms_days": credit.terms_days,
        "terms_basis": credit.terms_basis,
        "agreement_note": credit.agreement_note,
        "overdue_days": credits.overdue_days(credit.due_date, today) if is_open and residual > 0 else 0,
        "created_at": _iso(credit.created_at),
        "settled_at": _iso(credit.settled_at),
        "documents": [
            {"link_id": link.id, "amount": text(link.amount), **document_brief(link.document)}
            for link in credit.document_links.all()
        ],
        "vat_included": True,  # the amounts are gross (review C2)
        "certification": credits.certification_payload(certification),
    }


def certification_map(credit_list):
    """``credits.certification`` of the partite of ``credit_list`` (constant queries)."""
    return credits.certification([credit.ticket_id for credit in credit_list])


def _credits_queryset():
    return PartitaCredit.objects.with_residual().select_related("ticket", "campaign").prefetch_related(
        Prefetch("document_links", queryset=FiscalDocumentCredit.objects.select_related("document").order_by("id"))
    )


# --- credits ----------------------------------------------------------------------------------

LIST_STATUSES = ("with_residual", "overdue", "not_overdue", "all")
CUSTOMER_KINDS = ("person", "company", "unknown")


def _customer_filter(request):
    condition = Q()
    member = request.query_params.get("member")
    if member in ("true", "1"):
        condition &= Q(is_member=True)
    elif member in ("false", "0"):
        condition &= Q(is_member=False)
    kind = request.query_params.get("type")
    if kind:
        if kind not in CUSTOMER_KINDS:
            raise CreditError(400, "invalid_parameter", "Tipo di cliente non valido.", field="type")
        company = Q(customer_type=credits.CUSTOMER_TYPE_COMPANY) | ~Q(vat_number="")
        if kind == "company":
            condition &= company
        elif kind == "person":
            condition &= Q(customer_type=credits.CUSTOMER_TYPE_PERSON) & Q(vat_number="")
        else:
            condition &= ~Q(customer_type__in=[credits.CUSTOMER_TYPE_PERSON, credits.CUSTOMER_TYPE_COMPANY]) & Q(vat_number="")
    term = (request.query_params.get("q") or "").strip()
    if term:
        condition &= Q(customer_number__icontains=term) | Q(full_name__icontains=term)
    return condition


def _undocumented(queryset):
    """The payments not voided whose document is missing, voided or still to be confirmed (C3)."""
    return queryset.filter(voided_at__isnull=True).filter(
        Q(fiscal_document__isnull=True) | ~FiscalDocument.certifying_q("fiscal_document__")
    )


class CreditsView(APIView):
    """One row per customer with its totals (payments §2.8 ``CreditsPage``)."""

    permission_classes = [roles_required(*STAFF)]

    def get(self, request):
        try:
            return Response(self._list(request))
        except CreditError as exc:
            return _error(exc)

    def _list(self, request):
        rows = credit_rows(request)
        body = _page(request, rows)
        body["vat_included"] = True  # every amount is gross (review C2)
        body["totals"] = {
            "residual": text(sum((money(row["residual"]) for row in rows), money(0))),
            "overdue": text(sum((money(row["overdue_residual"]) for row in rows), money(0))),
            "customers_overdue": sum(1 for row in rows if row["overdue_days"] > 0),
        }
        return body


def credit_rows(request):
    """The rows of the credits list (one per customer) for the filters of the query string."""
    today = timezone.localdate()
    campaign = _campaign_param(request)
    list_status = request.query_params.get("status") or "with_residual"
    if list_status not in LIST_STATUSES:
        raise CreditError(400, "invalid_parameter", "Stato non valido.", field="status")
    min_days = _int_param(request, "min_days")
    min_residual = request.query_params.get("min_residual")
    min_residual = credits.parse_amount(min_residual, "min_residual") if min_residual not in (None, "") else None

    queryset = PartitaCredit.objects.with_residual().exclude(status=PartitaCredit.STATUS_CANCELLED)
    if campaign is not None:
        queryset = queryset.filter(campaign=campaign)
    totals = {}
    for credit_id, customer_id, ticket_id, queue_number, amount_due, allocated, residual, due, credit_status in (
        queryset.values_list("id", "customer_id", "ticket_id", "ticket__queue_number", "amount_due", "allocated",
                             "residual", "due_date", "status")
    ):
        entry = totals.setdefault(customer_id, {
            "charged": money(0), "paid": money(0), "residual": money(0), "overdue_residual": money(0),
            "open_partite": 0, "oldest_due": None, "open_credits": [],
        })
        entry["charged"] += amount_due
        entry["paid"] += allocated
        if credit_status == PartitaCredit.STATUS_OPEN and residual > 0:
            entry["residual"] += residual
            entry["open_partite"] += 1
            entry["open_credits"].append({
                "id": credit_id, "customer_id": customer_id, "ticket_id": ticket_id, "queue_number": queue_number,
                "residual": text(residual), "due_date": due.isoformat() if due else None,
                "overdue_days": credits.overdue_days(due, today) if due else 0,
            })
            if due is not None and (entry["oldest_due"] is None or due < entry["oldest_due"]):
                entry["oldest_due"] = due
            if due is not None and due < today:
                entry["overdue_residual"] += residual

    customers = {customer.id: customer for customer in Customer.objects.filter(_customer_filter(request), id__in=list(totals))}
    ids = list(customers)
    advances = credits.unallocated_by_customer(ids, campaign=campaign) if ids else {}
    payments = Payment.objects.filter(customer_id__in=ids, voided_at__isnull=True)
    last_payment = dict(payments.values("customer_id").annotate(last=Max("received_on")).values_list("customer_id", "last"))
    undocumented = dict(
        _undocumented(Payment.objects.filter(customer_id__in=ids)).values("customer_id").annotate(n=Count("id"))
        .values_list("customer_id", "n")
    )
    from ..services import compliance

    badges = compliance.badges(ids) if ids else {}
    rows = []
    for customer_id, customer in customers.items():
        entry = totals[customer_id]
        days = credits.overdue_days(entry["oldest_due"], today) if entry["oldest_due"] else 0
        residual = entry["residual"]
        if list_status == "with_residual" and residual <= 0:
            continue
        if list_status == "overdue" and days <= 0:
            continue
        if list_status == "not_overdue" and (residual <= 0 or days > 0):
            continue
        if min_days is not None and days < min_days:
            continue
        if min_residual is not None and residual < min_residual:
            continue
        if _bool_param(request, "no_document") and not undocumented.get(customer_id):
            continue
        warnings = []
        if undocumented.get(customer_id):
            warnings.append({"code": "PAYMENT_WITHOUT_DOCUMENT", "count": undocumented[customer_id]})
        warnings.extend({"code": badge.get("code"), "severity": badge.get("severity")}
                        for badge in badges.get(customer_id, []) if isinstance(badge, dict))
        rows.append({
            "customer": {"id": customer.id, "customer_number": customer.customer_number, "full_name": customer.full_name,
                         "is_member": customer.is_member, "kind": credits.customer_kind(customer)},
            "open_partite": entry["open_partite"],
            "charged": text(entry["charged"]),
            "paid": text(entry["paid"]),
            "residual": text(residual),
            "overdue_residual": text(entry["overdue_residual"]),
            "advances": text(advances.get(customer_id, money(0))),
            "oldest_due_date": entry["oldest_due"].isoformat() if entry["oldest_due"] else None,
            "overdue_days": days,
            "last_payment_on": last_payment[customer_id].isoformat() if last_payment.get(customer_id) else None,
            "state": "overdue" if days > 0 else ("open" if residual > 0 else "settled"),
            "open_credits": sorted(entry["open_credits"], key=lambda credit: (credit["due_date"] or "", credit["id"])),
            "warnings": warnings,
        })
    rows.sort(key=lambda row: (-row["overdue_days"], -money(row["residual"]), row["customer"]["customer_number"]))
    return rows


EXPORT_COLUMNS = (
    "Cliente", "Nome", "Socio", "Tipo", "Partite aperte", "Addebitato", "Incassato", "Residuo", "Scaduto", "Acconti",
    "Scadenza più vecchia", "Giorni di ritardo", "Ultimo incasso",
)
_csv_text = text_cell  # the one rule of the exports (oilmill.spreadsheet)
_csv_number = number_cell


class CreditsExportView(APIView):
    """The credits list as CSV (``;``, decimal comma, UTF-8 BOM), audit ``credits.exported``
    with the filters and the count only."""

    permission_classes = [roles_required(*STAFF)]

    def get(self, request):
        try:
            rows = credit_rows(request)
        except CreditError as exc:
            return _error(exc)
        buffer = io.StringIO()
        writer = csv.writer(buffer, delimiter=";", lineterminator="\r\n")
        writer.writerow(EXPORT_COLUMNS)
        for row in rows:
            customer = row["customer"]
            writer.writerow([
                _csv_text(customer["customer_number"]), _csv_text(customer["full_name"]), "sì" if customer["is_member"] else "no",
                customer["kind"], row["open_partite"], _csv_number(row["charged"]), _csv_number(row["paid"]),
                _csv_number(row["residual"]), _csv_number(row["overdue_residual"]), _csv_number(row["advances"]),
                row["oldest_due_date"] or "", row["overdue_days"], row["last_payment_on"] or "",
            ])
        audit("credits.exported", {"rows": len(rows), "status": request.query_params.get("status") or "with_residual",
                                   "campaign": request.query_params.get("campaign") or None}, actor=request.user)
        response = HttpResponse("\ufeff" + buffer.getvalue(), content_type="text/csv; charset=utf-8")
        response["Content-Disposition"] = f'attachment; filename="crediti-{timezone.localdate().isoformat()}.csv"'
        response["Cache-Control"] = "no-store"
        return response


class CreditDetailView(APIView):
    """A credit (STAFF); PATCH: an agreed due date with its note (ADMINS)."""

    permission_classes = [roles_required(*ADMINS, read=STAFF)]

    def get(self, request, pk):
        credit = _credits_queryset().filter(pk=pk).first()
        if credit is None:
            return Response({"detail": "Credito non trovato.", "code": "not_found"}, status=404)
        return Response(credit_payload(credit, certification=certification_map([credit]).get(credit.ticket_id)))

    @idempotent(projection=CREDIT_PROJECTION)
    def patch(self, request, pk):
        try:
            credits.change_due_date(pk, request.data, actor=request.user)
        except CreditError as exc:
            return _error(exc)
        credit = _credits_queryset().get(pk=pk)
        return Response(credit_payload(credit, certification=certification_map([credit]).get(credit.ticket_id)))


class CashSummaryView(APIView):
    permission_classes = [roles_required(*STAFF)]

    def get(self, request):
        try:
            day = credits.parse_day(request.query_params.get("date"), "date", default=timezone.localdate(), allow_future=True)
        except CreditError as exc:
            return _error(exc)
        return Response(credits.cash_summary(day))


class PickupCheckView(APIView):
    """What a pickup would leave open (STAFF, before the move: the queue's confirmation)."""

    permission_classes = [roles_required(*STAFF)]

    def get(self, request, ticket_id):
        ticket = QueueTicket.objects.select_related("customer").filter(pk=ticket_id).first()
        if ticket is None:
            return Response({"detail": "Partita non trovata.", "code": "not_found"}, status=404)
        return Response(credits.pickup_check(ticket))


class CustomerAccountView(APIView):
    """The customer's statement for a campaign (or all): totals, credits, payments, terms."""

    permission_classes = [roles_required(*STAFF)]

    def get(self, request, pk):
        customer = Customer.objects.filter(pk=pk).first()
        if customer is None:
            return Response({"detail": "Cliente non trovato.", "code": "not_found"}, status=404)
        try:
            campaign = _campaign_param(request)
        except CreditError as exc:
            return _error(exc)
        today = timezone.localdate()
        credit_rows = _credits_queryset().filter(customer=customer).order_by("-created_at", "-id")
        payments = _payments_queryset().filter(customer=customer).order_by("-received_on", "-id")
        if campaign is not None:
            credit_rows = credit_rows.filter(campaign=campaign)
            payments = payments.filter(campaign=campaign)
        credit_rows = list(credit_rows)
        states = certification_map(credit_rows)
        credit_list = [credit_payload(credit, today, states.get(credit.ticket_id)) for credit in credit_rows]
        payment_list = [payment_payload(payment) for payment in payments]
        live = [row for row in credit_list if row["status"] != PartitaCredit.STATUS_CANCELLED]
        campaign_ids = set(PartitaCredit.objects.filter(customer=customer).values_list("campaign_id", flat=True))
        campaign_ids |= set(Payment.objects.filter(customer=customer).values_list("campaign_id", flat=True))
        campaigns = Campaign.objects.filter(pk__in=campaign_ids).order_by("-start_date")
        return Response({
            "customer": {"id": customer.id, "customer_number": customer.customer_number, "full_name": customer.full_name,
                         "is_member": customer.is_member},
            "campaign": {"id": campaign.id, "label": campaign.label} if campaign else None,
            "campaigns": [{"id": item.id, "label": item.label} for item in campaigns],
            "totals": {
                "charged": text(sum((money(row["amount_due"]) for row in live), money(0))),
                "paid": text(sum((money(row["allocated"]) for row in live), money(0))),
                "residual": text(sum((money(row["residual"]) for row in live), money(0))),
                "overdue": text(sum((money(row["residual"]) for row in live if row["overdue_days"] > 0), money(0))),
                "advances": text(sum((money(row["unallocated"]) for row in payment_list if row["voided_at"] is None), money(0))),
            },
            "credits": credit_list,
            "payments": payment_list,
            "terms": credits.terms_payload(customer),
            "reminders_opt_out": customer.reminders_opt_out,
            "vat_included": True,
        })


class CustomerPaymentTermsView(APIView):
    """The customer's payment terms, written agreement and VAT regime (STAFF)."""

    permission_classes = [roles_required(*STAFF)]

    @idempotent(projection=TERMS_PROJECTION)
    def patch(self, request, pk):
        try:
            customer = credits.set_payment_terms(pk, request.data, actor=request.user)
        except CreditError as exc:
            return _error(exc)
        return Response(credits.terms_payload(customer))


# --- payments ---------------------------------------------------------------------------------


class PaymentsView(APIView):
    """GET: payments filtered (``customer_id``, ``date``, ``without_document``); POST: record one."""

    permission_classes = [roles_required(*STAFF)]

    def get(self, request):
        try:
            queryset = _payments_queryset()
            customer_id = _int_param(request, "customer_id")
            if customer_id is not None:
                queryset = queryset.filter(customer_id=customer_id)
            if request.query_params.get("date"):
                queryset = queryset.filter(received_on=credits.parse_day(request.query_params["date"], "date", allow_future=True))
            if _bool_param(request, "without_document"):
                queryset = _undocumented(queryset)
        except CreditError as exc:
            return _error(exc)
        return Response(_page_queryset(request, queryset.order_by("-received_on", "-id"), payment_payload))

    @idempotent(projection=PAYMENT_PROJECTION)
    def post(self, request):
        try:
            payment, warnings = credits.record_payment(request.data, actor=request.user)
        except CreditError as exc:
            return _error(exc)
        return Response(payment_payload(_payments_queryset().get(pk=payment.pk), warnings=warnings),
                        status=status.HTTP_201_CREATED)


class PaymentDetailView(APIView):
    """A payment; never edited or deleted (PUT, PATCH, DELETE: 405): it is voided."""

    permission_classes = [roles_required(*STAFF)]

    def get(self, request, pk):
        payment = _payments_queryset().filter(pk=pk).first()
        if payment is None:
            return Response({"detail": "Incasso non trovato.", "code": "not_found"}, status=404)
        return Response(payment_payload(payment))


class PaymentVoidView(APIView):
    permission_classes = [roles_required(*ADMINS)]

    @idempotent(projection=PAYMENT_PROJECTION)
    def post(self, request, pk):
        """``{void_kind, reason, corrective_number?, corrective_date?}`` (review C4)."""
        try:
            credits.void_payment(pk, request.data if isinstance(request.data, dict) else {}, actor=request.user)
        except CreditError as exc:
            return _error(exc)
        return Response(payment_payload(_payments_queryset().get(pk=pk)))


class PaymentAllocationsView(APIView):
    """Allocate what is left of a payment: ``{credit_id, amount}``, ``{auto: true}`` or, wave H (WH-P),
    ``{bulk_sale_id, amount}`` (a bulk oil sale of the payment's customer)."""

    permission_classes = [roles_required(*STAFF)]

    @idempotent(projection=PAYMENT_PROJECTION + ("allocation_ids",))
    def post(self, request, pk):
        try:
            allocations = credits.allocate(pk, request.data, actor=request.user)
        except CreditError as exc:
            return _error(exc)
        body = payment_payload(_payments_queryset().get(pk=pk))
        body["allocation_ids"] = [allocation.id for allocation in allocations]
        return Response(body, status=status.HTTP_201_CREATED)


class PaymentAllocationDetailView(APIView):
    """DELETE an allocation (the undo of a manual one)."""

    permission_classes = [roles_required(*STAFF)]

    @idempotent(projection=PAYMENT_PROJECTION)
    def delete(self, request, pk, allocation_id):
        try:
            credits.unallocate(pk, allocation_id, actor=request.user)
        except CreditError as exc:
            return _error(exc)
        return Response(payment_payload(_payments_queryset().get(pk=pk)))


class PaymentFiscalDocumentView(APIView):
    """The fiscal document issued after the payment: ``{fiscal_document_id}`` or
    ``{fiscal_document: {kind, number, issued_on, rt_serial?, amount?}}``."""

    permission_classes = [roles_required(*STAFF)]

    @idempotent(projection=PAYMENT_PROJECTION)
    def post(self, request, pk):
        try:
            credits.link_payment_document(pk, request.data, actor=request.user)
        except CreditError as exc:
            return _error(exc)
        return Response(payment_payload(_payments_queryset().get(pk=pk)))


# --- fiscal documents -------------------------------------------------------------------------


def _documents_queryset():
    """The documents with what pays them and what they are linked to. Wave F (ADM-6): a by-product
    sale not voided is paid with its document as a payment is, as the reconciliation counts it
    (``detect_documents``): ``paid_amount`` is the payments' plus the sales' (``sales_amount``,
    ``sales_count``), and a document with a sale is never ``unlinked``."""
    money_field = PartitaCredit._meta.get_field("amount_due").clone()
    paid = (
        Payment.objects.filter(fiscal_document=OuterRef("pk"), voided_at__isnull=True)
        .order_by().values("fiscal_document").annotate(total=Sum("amount")).values("total")
    )
    sold = (
        ByProductSale.objects.filter(fiscal_document=OuterRef("pk"), voided_at__isnull=True)
        .order_by().values("fiscal_document").annotate(total=Sum("amount")).values("total")
    )
    linked = (
        FiscalDocumentCredit.objects.filter(document=OuterRef("pk"))
        .order_by().values("document").annotate(total=Sum("amount")).values("total")
    )
    # wave G (WG-F): the e-invoice the document is (reverse one-to-one), for ``linkable`` and
    # ``einvoice_id`` without a query per row
    return FiscalDocument.objects.select_related("customer", "confirmed_by", "einvoice").annotate(
        payments_amount=Coalesce(Subquery(paid, output_field=money_field), money(0), output_field=money_field),
        sales_amount=Coalesce(Subquery(sold, output_field=money_field), money(0), output_field=money_field),
        linked_amount=Coalesce(Subquery(linked, output_field=money_field), money(0), output_field=money_field),
        payments_count=Coalesce(Subquery(
            Payment.objects.filter(fiscal_document=OuterRef("pk"), voided_at__isnull=True)
            .order_by().values("fiscal_document").annotate(n=Count("id")).values("n")
        ), 0),
        sales_count=Coalesce(Subquery(
            ByProductSale.objects.filter(fiscal_document=OuterRef("pk"), voided_at__isnull=True)
            .order_by().values("fiscal_document").annotate(n=Count("id")).values("n")
        ), 0),
        links_count=Coalesce(Subquery(
            FiscalDocumentCredit.objects.filter(document=OuterRef("pk"))
            .order_by().values("document").annotate(n=Count("id")).values("n")
        ), 0),
    ).annotate(
        paid_amount=ExpressionWrapper(F("payments_amount") + F("sales_amount"), output_field=money_field),
    )


def document_link_fields(document):
    """What a document is for its links (wave G, WG-F): its ``source``, whether payments, partite and
    sales may be linked to it (``linkable``: services.credits.linkable) and the e-invoice it is
    (``einvoice_id``, an SdI document only). The fiscal documents and the reconciliation items
    name it so; no query when the caller selected ``einvoice``."""
    einvoice = credits.einvoice_of(document)
    return {"source": document.source, "linkable": credits.linkable(document),
            "einvoice_id": einvoice.id if einvoice is not None else None}


def document_payload(document, *, detail=False):
    customer = document.customer
    data = {
        **document_brief(document),
        "customer_id": document.customer_id,
        "customer": {"id": customer.id, "customer_number": customer.customer_number, "full_name": customer.full_name}
        if customer else None,
        "external_id": document.external_id,
        "notes": document.notes,
        "created_at": _iso(document.created_at),
        "voided_at": _iso(document.voided_at),
        "void_reason": document.void_reason,
        **_void_payload(document),
        "confirmed_by": document.confirmed_by.get_username() if document.confirmed_by_id else None,
        "paid_amount": text(getattr(document, "paid_amount", 0)),
        "sales_amount": text(getattr(document, "sales_amount", 0)),
        "linked_amount": text(getattr(document, "linked_amount", 0)),
        "payments_count": getattr(document, "payments_count", 0),
        "sales_count": getattr(document, "sales_count", 0),
        "links_count": getattr(document, "links_count", 0),
        # wave G (WG-F): the cash register's document (kind, original, split by payment), whether
        # payments and partite may be linked to it, the e-invoice it is
        "rt_document_kind": document.rt_document_kind,
        "rt_original_id": document.rt_original_id,
        "amount_cash": text(document.amount_cash) if document.amount_cash is not None else None,
        "amount_electronic": text(document.amount_electronic) if document.amount_electronic is not None else None,
        "amount_not_collected": text(document.amount_not_collected) if document.amount_not_collected is not None else None,
        **document_link_fields(document),
    }
    if detail:
        data["payments"] = [
            {"id": payment.id, "received_on": payment.received_on.isoformat(), "amount": text(payment.amount),
             "method": payment.method, "voided": payment.voided_at is not None}
            for payment in document.payments.order_by("id")
        ]
        # wave F (ADM-6): the by-product sales paid with it (ids, day, amount, method: no names)
        data["sales"] = [
            {"id": sale.id, "sold_on": sale.sold_on.isoformat(), "amount": text(sale.amount), "method": sale.method,
             "voided": sale.voided_at is not None}
            for sale in document.byproduct_sales.order_by("id")
        ]
        data["credits"] = [
            {"link_id": link.id, "credit_id": link.credit_id, "ticket_id": link.ticket_id,
             "queue_number": link.ticket.queue_number if link.ticket_id else None, "amount": text(link.amount),
             "credit_status": link.credit.status if link.credit_id else None}
            for link in document.credit_links.select_related("credit", "ticket").order_by("id")
        ]
    return data


class FiscalDocumentsView(APIView):
    """GET (``customer_id``, ``for_customer`` (the customer's or nobody's), ``kind``,
    ``date_from``, ``date_to``, ``unlinked``, ``include_voided``, ``q``), POST a document."""

    permission_classes = [roles_required(*STAFF)]

    def get(self, request):
        try:
            queryset = _documents_queryset()
            customer_id = _int_param(request, "customer_id")
            if customer_id is not None:
                queryset = queryset.filter(customer_id=customer_id)
            for_customer = _int_param(request, "for_customer")
            if for_customer is not None:  # the documents a payment of this customer may use
                queryset = queryset.filter(Q(customer_id=for_customer) | Q(customer__isnull=True))
            kind = request.query_params.get("kind")
            if kind:
                if kind not in dict(FiscalDocument.KIND_CHOICES):
                    raise CreditError(400, "invalid_parameter", "Tipo non valido.", field="kind")
                queryset = queryset.filter(kind=kind)
            if request.query_params.get("date_from"):
                queryset = queryset.filter(issued_on__gte=credits.parse_day(request.query_params["date_from"], "date_from",
                                                                            allow_future=True))
            if request.query_params.get("date_to"):
                queryset = queryset.filter(issued_on__lte=credits.parse_day(request.query_params["date_to"], "date_to",
                                                                            allow_future=True))
            if _bool_param(request, "unlinked"):  # nothing pays it (payments, by-product sales) nor links it
                queryset = queryset.filter(voided_at__isnull=True, payments_count=0, sales_count=0, links_count=0)
            if (request.query_params.get("include_voided") or "").strip().lower() in {"0", "false", "no"}:
                queryset = queryset.filter(voided_at__isnull=True)
            if _bool_param(request, "to_confirm"):  # C3: the "other" documents an administrator confirms
                queryset = queryset.filter(voided_at__isnull=True, confirmed_at__isnull=True, kind=FiscalDocument.KIND_OTHER).exclude(
                    other_kind__in=FiscalDocument.OTHER_KINDS_CERTIFYING)
            term = (request.query_params.get("q") or "").strip()
            if term:
                queryset = queryset.filter(Q(number__icontains=term) | Q(customer__customer_number__icontains=term)
                                           | Q(customer__full_name__icontains=term))
        except CreditError as exc:
            return _error(exc)
        return Response(_page_queryset(request, queryset.order_by("-issued_on", "-id"), document_payload))

    @idempotent(projection=DOCUMENT_PROJECTION)
    def post(self, request):
        try:
            document = credits.create_document(request.data, actor=request.user)
        except CreditError as exc:
            return _error(exc)
        return Response(document_payload(_documents_queryset().get(pk=document.pk), detail=True), status=status.HTTP_201_CREATED)


class FiscalDocumentDetailView(APIView):
    """A document with its payments and credits; never edited or deleted (405): it is voided."""

    permission_classes = [roles_required(*STAFF)]

    def get(self, request, pk):
        document = _documents_queryset().filter(pk=pk).first()
        if document is None:
            return Response({"detail": "Documento non trovato.", "code": "not_found"}, status=404)
        return Response(document_payload(document, detail=True))


class FiscalDocumentVoidView(APIView):
    """``{void_kind, reason, corrective_number?, corrective_date?}`` (ADMINS, review C4)."""

    permission_classes = [roles_required(*ADMINS)]

    @idempotent(projection=DOCUMENT_PROJECTION)
    def post(self, request, pk):
        try:
            credits.void_document(pk, request.data if isinstance(request.data, dict) else {}, actor=request.user)
        except CreditError as exc:
            return _error(exc)
        return Response(document_payload(_documents_queryset().get(pk=pk), detail=True))


class FiscalDocumentConfirmView(APIView):
    """An administrator confirms an ``other`` document of subtype ``other`` (review C3)."""

    permission_classes = [roles_required(*ADMINS)]

    @idempotent(projection=DOCUMENT_PROJECTION)
    def post(self, request, pk):
        try:
            credits.confirm_document(pk, actor=request.user)
        except CreditError as exc:
            return _error(exc)
        return Response(document_payload(_documents_queryset().get(pk=pk), detail=True))


class FiscalDocumentCreditsView(APIView):
    """Link the document to a partita: ``{credit_id, amount}`` or ``{ticket_id, amount}`` (C1)."""

    permission_classes = [roles_required(*STAFF)]

    @idempotent(projection=DOCUMENT_PROJECTION + ("link_id",))
    def post(self, request, pk):
        try:
            link = credits.link_credit(pk, request.data, actor=request.user)
        except CreditError as exc:
            return _error(exc)
        body = document_payload(_documents_queryset().get(pk=pk), detail=True)
        body["link_id"] = link.id
        return Response(body, status=status.HTTP_201_CREATED)


class FiscalDocumentCreditDetailView(APIView):
    permission_classes = [roles_required(*STAFF)]

    @idempotent(projection=DOCUMENT_PROJECTION)
    def delete(self, request, pk, link_id):
        try:
            credits.unlink_credit(pk, link_id, actor=request.user)
        except CreditError as exc:
            return _error(exc)
        return Response(document_payload(_documents_queryset().get(pk=pk), detail=True))


# --- policy -----------------------------------------------------------------------------------

SECTION = "credits"
DAY_FIELDS = {
    "payment_terms_private_days": (0, 365),
    "cash_split_window_days": (1, 60),
    "reconciliation_reminder_days": (0, 365),
    "document_unmatched_grace_days": (0, 365),
    "milling_certification_grace_days": (0, 365),
}
CHOICE_FIELDS = {
    "member_due_rule": dict(AdminPolicy.MEMBER_DUE_CHOICES),
    "pickup_open_balance_policy": dict(AdminPolicy.PICKUP_CHOICES),
    "payment_document_policy": dict(AdminPolicy.DOCUMENT_CHOICES),
    "reconciliation_close_roles": dict(AdminPolicy.ROLE_GROUP_CHOICES),
    "price_list_vat_mode": dict(AdminPolicy.VAT_MODE_CHOICES),
}


def _default_vat_rate():
    """The default VAT rate in force today (C2), with its source; None without one."""
    try:
        row = thresholds.in_force(thresholds.DEFAULT_VAT_RATE)
    except thresholds.ThresholdMissing:
        return None
    return {"value": str(pricing.rate_value(row.value)), "valid_from": row.valid_from.isoformat(),
            "source_title": row.source_title, "source_url": row.source_url}


def policy_payload(policy):
    data = {field: getattr(policy, field) for field in AdminPolicy.SECTIONS[SECTION]}
    data["reconciliation_item_policies"] = {
        code: (policy.reconciliation_item_policies or {}).get(code, AdminPolicy.RECONCILIATION_WARN)
        for code in reconciliation.CODES
    }
    data["item_codes"] = list(reconciliation.CODES)
    data["default_vat_rate"] = _default_vat_rate()
    data["updated_at"] = _iso(policy.updated_at)
    return data


def _day_value(value, low, high):
    if isinstance(value, str) and re.fullmatch(r"\d+", value.strip()):
        value = int(value)
    if not isinstance(value, int) or isinstance(value, bool) or not (low <= value <= high):
        raise ValueError(f"Un numero intero da {low} a {high}.")
    return value


def _validate_policy(data, policy):
    """The new values of the section, or ``{field: message}``."""
    values, errors = {}, {}
    if not isinstance(data, dict):
        return {}, {"_": "Corpo non valido."}
    over = int(credits.threshold(thresholds.B2B_TERMS_AGREEMENT_OVER))  # 409 threshold_missing
    for field, value in data.items():
        if field not in AdminPolicy.SECTIONS[SECTION]:
            errors[field] = "Campo non di questa sezione."
            continue
        try:
            if field == "payment_terms_b2b_days":
                values[field] = _day_value(value, 0, over)
            elif field in DAY_FIELDS:
                values[field] = _day_value(value, *DAY_FIELDS[field])
            elif field == "member_payment_terms_days":
                values[field] = None if value in (None, "") else _day_value(value, 0, 365)
            elif field in CHOICE_FIELDS:
                if not credits.is_choice(value, CHOICE_FIELDS[field]):  # a list is a 400, never a TypeError
                    raise ValueError("Valore non ammesso.")
                values[field] = value
            elif field == "reconciliation_item_policies":
                if not isinstance(value, dict):
                    raise ValueError("Un oggetto {codice: warn | block_delivery}.")
                policies = {}
                for code, choice in value.items():
                    if code not in reconciliation.CODES:
                        raise ValueError(f"Codice sconosciuto: {code}.")
                    if choice not in AdminPolicy.RECONCILIATION_ITEM_POLICIES:
                        raise ValueError("Ammessi solo warn e block_delivery.")
                    if choice != AdminPolicy.RECONCILIATION_WARN:
                        policies[code] = choice
                values[field] = policies
        except ValueError as exc:
            errors[field] = str(exc)
    if values.get("price_list_vat_mode") == AdminPolicy.VAT_EXCLUDED and _default_vat_rate() is None:
        # prices without VAT need a rate for every item: no gross amount is ever guessed
        errors["price_list_vat_mode"] = "Manca l'aliquota IVA di default (soglia DEFAULT_VAT_RATE) in vigore oggi."
    rule = values.get("member_due_rule", policy.member_due_rule)
    days = values.get("member_payment_terms_days", policy.member_payment_terms_days)
    if rule == AdminPolicy.MEMBER_DUE_DAYS and days is None and "member_payment_terms_days" not in errors:
        errors["member_payment_terms_days"] = "Indica i giorni dei soci."
    return values, errors


class CreditsPolicyView(APIView):
    """``GET`` (STAFF) and ``PATCH`` (ADMINS) of the ``credits`` section of the AdminPolicy."""

    permission_classes = [roles_required(*ADMINS, read=STAFF)]

    def get(self, request):
        return Response(policy_payload(AdminPolicy.get_current()))

    def patch(self, request):
        try:
            return self._patch(request)
        except CreditError as exc:
            return _error(exc)

    def _patch(self, request):
        with transaction.atomic():
            AdminPolicy.get_current()
            policy = AdminPolicy.objects.select_for_update().get(pk=1)
            values, errors = _validate_policy(request.data, policy)
            if errors:
                return Response({"detail": "Regole non valide.", "code": "invalid_policy", "errors": errors},
                                status=status.HTTP_400_BAD_REQUEST)
            before = {field: getattr(policy, field) for field in values}
            for field, value in values.items():
                setattr(policy, field, value)
            policy.updated_by = request.user if getattr(request.user, "pk", None) else None
            policy.save()
            after = {field: getattr(policy, field) for field in values}
            if before != after:
                audit("policy.changed", {"section": SECTION, "before": before, "after": after}, actor=request.user,
                      target=policy, before=before, after=after)
                reconciliation.apply_policy_severity(policy)
        return Response(policy_payload(policy))


urlpatterns = [
    path("credits/", CreditsView.as_view(), name="credits"),
    path("credits/export.csv", CreditsExportView.as_view(), name="credits-export"),
    path("credits/cash-summary/", CashSummaryView.as_view(), name="credits-cash-summary"),
    path("credits/pickup-check/<int:ticket_id>/", PickupCheckView.as_view(), name="credits-pickup-check"),
    path("credits/<int:pk>/", CreditDetailView.as_view(), name="credit-detail"),
    path("customers/<int:pk>/account/", CustomerAccountView.as_view(), name="customer-account"),
    path("customers/<int:pk>/payment-terms/", CustomerPaymentTermsView.as_view(), name="customer-payment-terms"),
    path("payments/", PaymentsView.as_view(), name="payments"),
    path("payments/<int:pk>/", PaymentDetailView.as_view(), name="payment-detail"),
    path("payments/<int:pk>/void/", PaymentVoidView.as_view(), name="payment-void"),
    path("payments/<int:pk>/allocations/", PaymentAllocationsView.as_view(), name="payment-allocations"),
    path("payments/<int:pk>/allocations/<int:allocation_id>/", PaymentAllocationDetailView.as_view(),
         name="payment-allocation-detail"),
    path("payments/<int:pk>/fiscal-document/", PaymentFiscalDocumentView.as_view(), name="payment-fiscal-document"),
    path("fiscal-documents/", FiscalDocumentsView.as_view(), name="fiscal-documents"),
    path("fiscal-documents/<int:pk>/", FiscalDocumentDetailView.as_view(), name="fiscal-document-detail"),
    path("fiscal-documents/<int:pk>/void/", FiscalDocumentVoidView.as_view(), name="fiscal-document-void"),
    path("fiscal-documents/<int:pk>/confirm/", FiscalDocumentConfirmView.as_view(), name="fiscal-document-confirm"),
    path("fiscal-documents/<int:pk>/credits/", FiscalDocumentCreditsView.as_view(), name="fiscal-document-credits"),
    path("fiscal-documents/<int:pk>/credits/<int:link_id>/", FiscalDocumentCreditDetailView.as_view(),
         name="fiscal-document-credit-detail"),
    path("admin-policy/credits/", CreditsPolicyView.as_view(), name="admin-policy-credits"),
]
