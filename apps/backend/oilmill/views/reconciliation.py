"""WP-PAG+ADM-5, reconciliation per partita (docs/specs/amministrazione-sian-pacchetti.md §5.4).

Paths: /reconciliation/partite/[export.csv], /reconciliation/items/[{id}/close/],
/reconciliation/scan/.

Included by config/urls.py under /api/v1/ before the router (FEATURE_URL_MODULES). Permissions
are declarative: reads for the STAFF, the closing of an item for the policy's roles
(``reconciliation_close_roles``: ``admins`` by default), the immediate scan for the ADMINS. The
logic stays in services.reconciliation. Amounts and kg are decimal strings with 2 decimals.
"""

import csv
import io
from datetime import timedelta

from django.http import HttpResponse
from django.urls import path
from django.utils import timezone
from rest_framework import status
from rest_framework.response import Response
from rest_framework.views import APIView

from ..idempotency import idempotent
from ..models import Campaign, ReconciliationItem
from ..permissions import ADMINS, STAFF, policy_role_set, policy_roles, roles_required, user_role
from ..services import reconciliation, reconciliation_sian
from ..services.audit import record as audit
from ..services.credits import CreditError, parse_day, text
from ..services.reconciliation import ReconciliationError
from ..spreadsheet import number_cell, text_cell
from .credits import document_link_fields

DEFAULT_PAGE_SIZE = 25
MAX_PAGE_SIZE = 200
EXPORT_MAX_ROWS = 5000
BOM = "﻿"  # Excel opens a UTF-8 CSV with the right accents only with it
ITEM_STATUSES = ("open", "resolved", "closed", "all")


def _error(exc):
    return Response(exc.as_dict(), status=exc.status)


def _int(request, name, *, default=None):
    value = request.query_params.get(name)
    if value in (None, ""):
        return default
    try:
        return int(value)
    except (TypeError, ValueError):
        raise CreditError(400, "invalid_parameter", f"Parametro non valido: {name}.", field=name) from None


def _paging(request):
    page = max(1, _int(request, "page", default=1))
    size = min(MAX_PAGE_SIZE, max(1, _int(request, "page_size", default=DEFAULT_PAGE_SIZE)))
    return page, size


def _iso(value):
    return timezone.localtime(value).isoformat() if value else None


def _filters(request):
    """The partite filters of the query string (the campaign: the current one by default)."""
    value = request.query_params.get("campaign")
    if value in (None, ""):
        campaign = Campaign.current()
    else:
        try:
            campaign = Campaign.objects.filter(pk=int(value)).first()
        except (TypeError, ValueError):
            campaign = None
        if campaign is None:
            raise CreditError(400, "invalid_campaign", "Campagna non trovata.", field="campaign")
    date_from = request.query_params.get("date_from")
    date_to = request.query_params.get("date_to")
    code = request.query_params.get("code") or None
    if code and code not in reconciliation.CODES:
        raise CreditError(400, "invalid_parameter", "Codice non valido.", field="code")
    return {
        "campaign": campaign,
        "date_from": parse_day(date_from, "date_from", allow_future=True) if date_from else None,
        "date_to": parse_day(date_to, "date_to", allow_future=True) if date_to else None,
        "with_items": (request.query_params.get("with_items") or "").lower() in {"1", "true", "yes"},
        "code": code,
        "q": request.query_params.get("q") or None,
    }


class PartiteView(APIView):
    """The partite with a completed milling: olives, oil, SIAN, due, paid, certified, items."""

    permission_classes = [roles_required(*STAFF)]

    def get(self, request):
        try:
            filters = _filters(request)
            page, size = _paging(request)
        except CreditError as exc:
            return _error(exc)
        queryset = reconciliation.partite_queryset(**filters)
        count = queryset.count()
        start = (page - 1) * size
        rows = reconciliation.partite_rows(queryset, offset=start, limit=size)
        campaign = filters["campaign"]
        return Response({
            "count": count,
            "page": page,
            "page_size": size,
            "results": rows,
            "sian_available": reconciliation_sian.AVAILABLE,
            "campaign": {"id": campaign.id, "label": campaign.label},
            "campaigns": [{"id": item.id, "label": item.label} for item in Campaign.objects.order_by("-start_date")],
        })


EXPORT_COLUMNS = (
    "Partita", "Campagna", "Cliente", "Nome", "Data molitura", "Olive kg", "Olio kg", "Olio corretto", "SIAN kg",
    "Dovuto", "Stima", "Incassato", "Da certificare", "Valore molenda", "Certificato", "Ritardo certificazione (giorni)",
    "Punti aperti",
)
def _cell(value):
    """A text cell (oilmill.spreadsheet: the apostrophe before what a spreadsheet would run as
    a formula); a flag is "sì" or "no"."""
    if isinstance(value, bool):
        return "sì" if value else "no"
    return text_cell(value)


_number = number_cell


SIAN_KG_ORDER = ("accepted_kg", "exported_kg", "confirmed_kg", "draft_kg")


def _sian_kg(sian):
    """The kg of the partita in the SIAN register (reconciliation_sian.oil_registered): what the
    SIAN accepted, else what was sent, else what is confirmed, else the draft's."""
    return next((sian.get(key) for key in SIAN_KG_ORDER if sian.get(key) is not None), None)


class PartiteExportView(APIView):
    """The same rows as CSV (``;``, decimal comma, UTF-8 BOM), with the audit
    ``reconciliation.exported`` (no personal data in it nor in the file name). Amounts gross
    (review C2), with the amount to certify, the molenda's value and the certification delay
    for the commercialista (C1, C5)."""

    permission_classes = [roles_required(*STAFF)]

    def get(self, request):
        try:
            filters = _filters(request)
        except CreditError as exc:
            return _error(exc)
        rows = reconciliation.partite_rows(reconciliation.partite_queryset(**filters), limit=EXPORT_MAX_ROWS)
        buffer = io.StringIO()
        writer = csv.writer(buffer, delimiter=";", lineterminator="\r\n")
        writer.writerow(EXPORT_COLUMNS)
        for row in rows:
            sian = row["sian"]
            writer.writerow([
                row["queue_number"], row["campaign"]["label"], _cell(row["customer"]["customer_number"]),
                _cell(row["customer"]["full_name"]), row["milling_date"], _number(row["olives_kg"]), _number(row["oil_kg"]),
                _cell(row["oil_corrected"]), _number(_sian_kg(sian)) if sian.get("available") else "",
                _number(row["amount_due"]), _cell(row["amount_estimated"]), _number(row["paid"]),
                _number(row["amount_to_certify"]), _number(row["oil_value"]), _number(row["certified"]),
                row["certification_delay_days"] if row["certification_delay_days"] is not None else "",
                " ".join(item["code"] for item in row["items"]),
            ])
        campaign = filters["campaign"]
        audit("reconciliation.exported",
              {"campaign_id": campaign.id, "rows": len(rows), "with_items": filters["with_items"], "code": filters["code"]},
              actor=request.user)
        label = campaign.label.replace("/", "-")
        response = HttpResponse(BOM + buffer.getvalue(), content_type="text/csv; charset=utf-8")
        response["Content-Disposition"] = f'attachment; filename="riconciliazione-{label}.csv"'
        response["Cache-Control"] = "no-store"
        return response


def _item_payload(item, *, can_close, admin, sian_confirm=False):
    payment, document, ticket, customer, sale = item.payment, item.document, item.ticket, item.customer, item.sale
    container = item.vegetation_water_container
    counter, close = item.retail_sale, item.rt_daily_close
    return {
        "id": item.id,
        "code": item.code,
        "status": item.status,
        "severity": item.severity,
        "subject_key": item.subject_key,
        "campaign": {"id": item.campaign_id, "label": item.campaign.label},
        "customer": {"id": customer.id, "customer_number": customer.customer_number, "full_name": customer.full_name}
        if customer else None,
        "ticket": {"id": ticket.id, "queue_number": ticket.queue_number} if ticket else None,
        "payment": {"id": payment.id, "received_on": payment.received_on.isoformat(), "amount": text(payment.amount),
                    "method": payment.method, "voided": payment.voided_at is not None,
                    "fiscal_document_id": payment.fiscal_document_id} if payment else None,
        # wave G (WG-F): what the document allows (an SdI e-invoice keeps its links, a correction
        # certifies nothing), as the fiscal documents say it
        "document": {"id": document.id, "kind": document.kind, "number": document.number,
                     "issued_on": document.issued_on.isoformat(), "amount": text(document.amount),
                     "voided": document.voided_at is not None, **document_link_fields(document)} if document else None,
        # wave F (ADM-6): the by-product sale of SALE_WITHOUT_DOCUMENT
        "sale": {"id": sale.id, "sold_on": sale.sold_on.isoformat(), "amount": text(sale.amount), "method": sale.method,
                 "voided": sale.voided_at is not None, "fiscal_document_id": sale.fiscal_document_id} if sale else None,
        # wave G (WG-S): the vegetation water container of AV_STORAGE_OVER_30_DAYS
        "vegetation_water_container": {"id": container.id, "code": container.code, "name": container.name}
        if container else None,
        # wave H (WH-R): the counter sale of RETAIL_WITHOUT_RT_DOCUMENT, the daily close of RT_DAILY_TOTAL_MISMATCH
        "retail_sale": {"id": counter.id, "status": counter.status, "sold_on": counter.sold_on.isoformat() if counter.sold_on else None,
                        "total_amount": text(counter.total_amount)} if counter else None,
        "rt_daily_close": {"id": close.id, "rt_serial": close.rt_serial, "closed_on": close.closed_on.isoformat(),
                           "z_number": close.z_number, "total_amount": text(close.total_amount)} if close else None,
        "details": item.details,
        "detected_at": _iso(item.detected_at),
        "age_days": max(0, (timezone.localdate() - timezone.localtime(item.detected_at).date()).days),
        "resolved_at": _iso(item.resolved_at),
        "closed_at": _iso(item.closed_at),
        "closed_by": item.closed_by.get_username() if item.closed_by else None,
        "close_reason": item.close_reason,
        "actions": reconciliation.actions_for(item, can_close=can_close, admin=admin, sian_confirm=sian_confirm),
    }


class ItemsView(APIView):
    """The items (``status`` open by default, ``code``, ``customer_id``, ``older_than_days``),
    each with the actions allowed to the user."""

    permission_classes = [roles_required(*STAFF)]

    def get(self, request):
        try:
            item_status = request.query_params.get("status") or "open"
            if item_status not in ITEM_STATUSES:
                raise CreditError(400, "invalid_parameter", "Stato non valido.", field="status")
            code = request.query_params.get("code") or None
            if code and code not in reconciliation.CODES:
                raise CreditError(400, "invalid_parameter", "Codice non valido.", field="code")
            customer_id = _int(request, "customer_id")
            older = _int(request, "older_than_days")
            page, size = _paging(request)
        except CreditError as exc:
            return _error(exc)
        queryset = ReconciliationItem.objects.select_related("campaign", "customer", "ticket", "payment", "document",
                                                             "document__einvoice", "sale", "vegetation_water_container",
                                                             "retail_sale", "rt_daily_close", "closed_by")
        if item_status != "all":
            queryset = queryset.filter(status=item_status)
        if code:
            queryset = queryset.filter(code=code)
        if customer_id is not None:
            queryset = queryset.filter(customer_id=customer_id)
        if older is not None:
            queryset = queryset.filter(detected_at__lt=timezone.now() - timedelta(days=max(0, older)))
        queryset = queryset.order_by("-detected_at", "-id")
        count = queryset.count()
        start = (page - 1) * size
        role = user_role(request.user)
        can_close = role in policy_role_set("reconciliation_close_roles")
        admin = role in ADMINS
        sian_confirm = role in policy_role_set("sian_confirm_roles")
        rows = [_item_payload(item, can_close=can_close, admin=admin, sian_confirm=sian_confirm)
                for item in queryset[start:start + size]]
        return Response({"count": count, "page": page, "page_size": size, "results": rows,
                         "sian_available": reconciliation_sian.AVAILABLE, "can_close": can_close})


class ItemCloseView(APIView):
    """Close an open item with a reason (at least 10 characters)."""

    permission_classes = [policy_roles("reconciliation_close_roles")]

    # what a replay keeps: ids, codes and states (never the reason nor the customer's name)
    @idempotent(projection=("id", "code", "status", "severity", "subject_key", "closed_at"))
    def post(self, request, pk):
        try:
            item = reconciliation.close_item(pk, request.data.get("reason"), actor=request.user)
        except ReconciliationError as exc:
            return _error(exc)
        item = ReconciliationItem.objects.select_related(
            "campaign", "customer", "ticket", "payment", "document", "document__einvoice", "sale",
            "vegetation_water_container", "retail_sale", "rt_daily_close", "closed_by",
        ).get(pk=item.pk)
        role = user_role(request.user)
        return Response(_item_payload(item, can_close=True, admin=role in ADMINS,
                                      sian_confirm=role in policy_role_set("sian_confirm_roles")))


class ScanView(APIView):
    """An immediate scan (ADMINS): 202 with the counts."""

    permission_classes = [roles_required(*ADMINS)]

    def post(self, request):
        counts = reconciliation.scan(actor=request.user)
        audit("reconciliation.scanned", {key: counts[key] for key in ("opened", "resolved", "open")}, actor=request.user)
        return Response(counts, status=status.HTTP_202_ACCEPTED)


urlpatterns = [
    path("reconciliation/partite/", PartiteView.as_view(), name="reconciliation-partite"),
    path("reconciliation/partite/export.csv", PartiteExportView.as_view(), name="reconciliation-partite-export"),
    path("reconciliation/items/", ItemsView.as_view(), name="reconciliation-items"),
    path("reconciliation/items/<int:pk>/close/", ItemCloseView.as_view(), name="reconciliation-item-close"),
    path("reconciliation/scan/", ScanView.as_view(), name="reconciliation-scan"),
]
