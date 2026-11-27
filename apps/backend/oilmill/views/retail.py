"""WH-R, the counter: sales of the mill's finished product with the cash register (RT), returns, voids,
the daily close and the S0 drafts (docs/specs/parere-ondata-h.md §5; services.retail).

Included by config/urls.py under /api/v1/ before the router (FEATURE_URL_MODULES): the paths are relative
to it, under ``retail/``. Permissions are declarative (oilmill.permissions): the counter is
``retail.sell`` (STAFF, the reads too); the void, the return and the restock follow the policy
``retail_void_roles`` (ADMINS by default); the policy section is ``retail.policy``. Errors ``{detail,
code, ...}`` (400 validation, 403 role, 404, 409 rules). Amounts are decimal strings (2 decimals; the
unit prices 4), litres 2. The writes accept ``Idempotency-Key``.

- ``retail/catalogue/`` GET (``?customer_id=``): what the counter sells today: ``products`` (an
  article × a lot of the mill with units available net of the drafts' bookings, oldest TMC first,
  its price, VAT rate and unit gross) and ``byproducts``; ``price_list`` (None without one);
- ``retail/rt-status/`` GET: the RT adapter (``manual``: ``issues`` False) and its last document
  (``?rt_serial=``), to suggest the next number;
- ``retail/sales/`` GET (``?status=``, ``?date=``, ``?date_from=&date_to=``, ``?without_document=1``;
  paginated), POST: a draft ``{lines: [{article_id, run_id, units} | {byproduct_id, units}],
  customer_id?, invoice_requested?, amount_cash?, amount_electronic?, amount_not_collected?, notes?,
  acknowledge?}`` → 201 ``{sale, warnings}``;
- ``retail/sales/{id}/`` GET;
- ``retail/sales/{id}/confirm/`` POST ``{rt_serial, number, issued_on?, amount?, amount_cash?,
  amount_electronic?, amount_not_collected?}`` or ``{rt_document_pending: true}`` → 200 ``{sale,
  warnings}`` (409 ``rt_amount_mismatch``, ``sale_not_draft``, the stock's refusals);
- ``retail/sales/{id}/document/`` POST (the same body without ``rt_document_pending``): the document of a
  sale confirmed without it → 200;
- ``retail/sales/{id}/cancel/`` POST: a draft dropped → 200;
- ``retail/sales/{id}/void/`` POST ``{reason, rt_serial?, number?, issued_on?}`` (``retail_void_roles``)
  → 200 ``{sale, warnings}``;
- ``retail/sales/{id}/return/`` POST ``{lines: [{line_id, units}], reason, rt_serial, number,
  issued_on?, amount?, amount_cash?, …}`` (``retail_void_roles``) → 201 ``{sale, return, warnings}``;
- ``retail/sales/{id}/invoice/`` POST ``{customer_id?}`` (``retail.sell`` and ``einvoice.issue``): the
  TD01 draft of a confirmed sale → 201 ``{einvoice_id, warnings}`` (``invoice_requested_after_sale``);
- ``retail/quarantine/`` GET: the lots with returns in quarantine; ``retail/restock/`` POST ``{run_id,
  format_id, units, reason}`` (``retail_void_roles``) → 201 ``{movement_ids}``;
- ``retail/closes/`` GET (``?date_from=&date_to=``), POST ``{closed_on?, rt_serial, z_number,
  total_amount, amount_cash, amount_electronic, amount_not_collected?, notes?}`` → 201 ``{close,
  warnings}`` (``RT_DAILY_TOTAL_MISMATCH``); ``retail/closes/{id}/void/`` POST ``{reason}``
  (``retail_void_roles``);
- ``retail/day/`` GET (``?date=``): the day of the counter (sales, registers, closes);
- ``retail/s0/`` GET (``?date_from=&date_to=``): the SIAN lines of the counter's S0;
- ``admin-policy/retail/`` GET (STAFF), PATCH (ADMINS, ``retail.policy``):
  ``retail_require_rt_document`` (``require``), ``retail_s0_period`` (``weekly``),
  ``retail_return_restock`` (false), ``retail_bulk_sale`` (``confirm``), ``retail_void_roles``
  (``admins``).
"""

from datetime import date

from django.db.models import Prefetch, Q
from django.urls import path
from django.utils import timezone
from rest_framework import status
from rest_framework.response import Response
from rest_framework.views import APIView

from ..idempotency import idempotent
from ..models import (
    AdminPolicy,
    BottlingRun,
    ByProduct,
    Customer,
    EInvoice,
    PriceListItem,
    RetailReturn,
    RetailReturnLine,
    RetailSale,
    RetailSaleLine,
    RtDailyClose,
)
from ..pagination import StandardPagination
from ..permissions import capability, policy_roles
from ..services import finished_goods, pricing, retail
from ..services.einvoicing import rt
from ..services.retail import RetailError, text
from .bottling import format_ref, without_personal
from .credits import document_brief
from .policy_sections import section_view

SELL = capability("retail.sell")
VOID = policy_roles("retail_void_roles")
# what @idempotent keeps of an answer: ids, states, amounts and codes (never the customer's name)
PROJECTION = without_personal


def _error(exc):
    return Response(exc.as_dict(), status=exc.status)


def _body(request):
    return request.data if isinstance(request.data, dict) else {}


def _iso(value):
    return timezone.localtime(value).isoformat() if value else None


def _date_param(request, name):
    raw = request.query_params.get(name)
    if raw in (None, ""):
        return None
    try:
        return date.fromisoformat(raw)
    except ValueError:
        raise RetailError(400, "invalid_date", f"Data non valida (AAAA-MM-GG): {name}.", field=name) from None


def _id_param(request, name):
    raw = request.query_params.get(name)
    if raw in (None, ""):
        return None
    if not str(raw).isdigit():
        raise RetailError(400, "invalid_parameter", f"{name}: un id.", field=name)
    return int(raw)


# --- payloads -------------------------------------------------------------------------------------


def run_ref(run):
    if run is None:
        return None
    return {"id": run.id, "lot_code": run.lot_code, "category": run.category,
            "best_before": run.best_before.isoformat() if run.best_before else None, "harvest_campaign": run.harvest_campaign,
            "is_organic": run.is_organic, "certification": run.certification}


def article_ref(article):
    if article is None:
        return None
    return {"id": article.id, "code": article.code, "name": article.name, "category": article.category,
            "format": format_ref(article.format)}


def byproduct_ref(product):
    if product is None:
        return None
    return {"id": product.id, "code": product.code, "name": product.name, "kind": product.kind,
            "classification": product.classification}


def _returned(line):
    return sum(row.units for row in line.return_lines.all())


def line_payload(line):
    return {
        "id": line.id, "kind": line.kind, "article": article_ref(line.article), "run": run_ref(line.run),
        "format": format_ref(line.format), "byproduct": byproduct_ref(line.byproduct), "units": line.units,
        "returned_units": _returned(line), "liters": text(line.liters) if line.liters is not None else None,
        "unit_price": str(line.unit_price), "vat_rate": str(line.vat_rate), "vat_included": line.vat_included,
        "amount_gross": text(line.amount_gross), "s0_period": line.s0_period,
    }


def return_payload(row):
    return {
        "id": row.id, "returned_on": row.returned_on.isoformat(), "amount": text(row.amount), "restocked": row.restocked,
        "reason": row.reason, "document": document_brief(row.fiscal_document),
        "lines": [{"line_id": line.sale_line_id, "units": line.units, "amount_gross": text(line.amount_gross),
                   "movement_id": line.movement_id} for line in row.lines.all()],
        "created_by": row.created_by.get_username() if row.created_by else None, "created_at": _iso(row.created_at),
    }


def _rt_document(document):
    data = document_brief(document)
    if data is not None:
        data.update({"rt_document_kind": document.rt_document_kind, "amount_cash": text(document.amount_cash),
                     "amount_electronic": text(document.amount_electronic),
                     "amount_not_collected": text(document.amount_not_collected)})
    return data


def sale_payload(sale):
    customer = sale.customer
    einvoices = list(sale.einvoices.all())
    live = next((row for row in einvoices if row.status != EInvoice.STATUS_DISCARDED), None)
    return {
        "id": sale.id,
        "status": sale.status,
        "sold_on": sale.sold_on.isoformat() if sale.sold_on else None,
        "created_at": _iso(sale.created_at),
        "expires_at": _iso(sale.expires_at),
        "confirmed_at": _iso(sale.confirmed_at),
        "customer": {"id": customer.id, "customer_number": customer.customer_number, "full_name": customer.full_name}
        if customer else None,
        "invoice_requested": sale.invoice_requested,
        "total_amount": text(sale.total_amount),
        "amount_cash": text(sale.amount_cash),
        "amount_electronic": text(sale.amount_electronic),
        "amount_not_collected": text(sale.amount_not_collected),
        "fiscal_document": _rt_document(sale.fiscal_document),
        "rt_document_pending": sale.rt_document_pending,
        "void_document": _rt_document(sale.void_document),
        "voided_at": _iso(sale.voided_at),
        "void_reason": sale.void_reason,
        "acknowledged": list(sale.acknowledged or []),
        "notes": sale.notes,
        "idempotency_key": str(sale.idempotency_key),
        "lines": [line_payload(line) for line in sale.lines.all()],
        "returns": [return_payload(row) for row in sale.returns.all()],
        "returned_amount": text(sum((row.amount for row in sale.returns.all()), retail.ZERO)),
        "einvoice": {"id": live.id, "status": live.status, "document_type": live.document_type} if live else None,
        "created_by": sale.created_by.get_username() if sale.created_by else None,
    }


def _sales():
    return (RetailSale.objects.select_related("customer", "fiscal_document", "void_document", "created_by")
            .prefetch_related(
                Prefetch("lines", queryset=RetailSaleLine.objects.select_related("article__format", "run", "format", "byproduct")
                         .prefetch_related("return_lines")),
                Prefetch("returns", queryset=RetailReturn.objects.select_related("fiscal_document", "created_by")
                         .prefetch_related(Prefetch("lines", queryset=RetailReturnLine.objects.order_by("id")))),
                "einvoices"))


def close_payload(close, difference=None):
    difference = difference if difference is not None else retail.close_difference(close)
    return {
        "id": close.id, "closed_on": close.closed_on.isoformat(), "rt_serial": close.rt_serial, "z_number": close.z_number,
        "total_amount": text(close.total_amount), "amount_cash": text(close.amount_cash),
        "amount_electronic": text(close.amount_electronic), "amount_not_collected": text(close.amount_not_collected),
        "notes": close.notes, "voided": close.voided_at is not None, "void_reason": close.void_reason,
        "created_by": close.created_by.get_username() if close.created_by else None, "created_at": _iso(close.created_at),
        "comparison": difference,
    }


# --- views ----------------------------------------------------------------------------------------


class CatalogueView(APIView):
    """GET (``retail.sell``): what the counter sells today, with the prices of the customer (``?customer_id=``)."""

    permission_classes = [SELL]

    def get(self, request):
        try:
            customer_id = _id_param(request, "customer_id")
        except RetailError as exc:
            return _error(exc)
        customer = Customer.objects.filter(pk=customer_id).first() if customer_id else None
        today = timezone.localdate()
        policy = AdminPolicy.get_current()
        included = policy.price_list_vat_mode != AdminPolicy.VAT_EXCLUDED
        price_list = pricing.applicable_price_list(today)
        items = list(PriceListItem.objects.filter(price_list=price_list, kind=PriceListItem.KIND_FINISHED_PRODUCT, is_active=True,
                                                  product_article__is_active=True)
                     .select_related("product_article__format").order_by("position", "id")) if price_list else []
        runs = list(BottlingRun.objects.filter(owner__isnull=True, reversed_at__isnull=True).prefetch_related("lines")
                    .order_by("best_before", "performed_at", "id"))
        warehouse = finished_goods.stocks([run.id for run in runs])
        booked = retail.reserved_map([run.id for run in runs])
        products = []
        for item in items:
            article = item.product_article
            if item.vat_rate is None:
                continue
            price = {"item": item, "unit_price": pricing.item_price(item, customer), "vat_rate": pricing.rate_value(item.vat_rate),
                     "vat_included": included}
            for run in runs:
                if not any(line.format_id == article.format_id for line in run.lines.all()):
                    continue
                category = retail._lot_category(run)
                # domain fix of wave H (M-5, guida v6 §7.7 p. 56): a lot "in attesa di classificazione" is not
                # put on sale, so the counter never offers it
                if category != article.category:
                    continue
                if not run.labelled and run.labelled_at is None:
                    continue
                stock_units = max(warehouse[run.id]["available"].get(article.format_id, 0), 0)
                reserved = booked.get((run.id, article.format_id), 0)
                units = max(stock_units - reserved, 0)
                if units <= 0:
                    continue
                products.append({
                    "article": article_ref(article), "run": run_ref(run),
                    "available_units": units, "reserved_units": reserved, "price_list_item_id": item.id,
                    "unit_price": str(price["unit_price"]), "vat_rate": str(price["vat_rate"]), "vat_included": included,
                    "unit_gross": text(retail.unit_gross(price)),
                })
        by_products = []
        if price_list is not None:
            bp_items = (PriceListItem.objects.filter(price_list=price_list, kind=PriceListItem.KIND_BY_PRODUCT, is_active=True,
                                                     by_product__is_active=True)
                        .exclude(by_product__classification=ByProduct.CLASSIFICATION_WASTE).select_related("by_product")
                        .order_by("position", "id"))
            for item in bp_items:
                if item.vat_rate is None:
                    continue
                product = item.by_product
                units = retail._byproduct_available(product.id)
                if units <= 0:
                    continue
                price = {"item": item, "unit_price": pricing.item_price(item, customer), "vat_rate": pricing.rate_value(item.vat_rate),
                         "vat_included": included}
                by_products.append({"byproduct": byproduct_ref(product), "available_units": units, "price_list_item_id": item.id,
                                    "unit_price": str(price["unit_price"]), "vat_rate": str(price["vat_rate"]), "vat_included": included,
                                    "unit_gross": text(retail.unit_gross(price))})
        return Response({
            "date": today.isoformat(),
            "price_list": {"id": price_list.id, "name": price_list.name, "valid_from": price_list.valid_from.isoformat()}
            if price_list else None,
            "products": products, "byproducts": by_products,
        })


class RtStatusView(APIView):
    """GET (``retail.sell``): the RT adapter and its last document (``?rt_serial=``)."""

    permission_classes = [SELL]

    def get(self, request):
        adapter = rt.rt_adapter()
        if adapter is None:
            return Response({"adapter": AdminPolicy.get_current().rt_adapter, "available": False, "issues": False,
                             "last_document": None})
        serial = (request.query_params.get("rt_serial") or "").strip().upper() or None
        return Response({**adapter.status(), "available": True, "last_document": adapter.last_document(serial)})


class SalesView(APIView):
    """GET (``retail.sell``), POST: a draft of the counter."""

    permission_classes = [SELL]

    def get(self, request):
        queryset = _sales().order_by("-created_at", "-id")
        try:
            wanted = request.query_params.get("status")
            if wanted:
                statuses = [value for value in wanted.split(",") if value]
                if any(value not in dict(RetailSale.STATUS_CHOICES) for value in statuses):
                    raise RetailError(400, "invalid_parameter", "Stato non valido.", field="status")
                queryset = queryset.filter(status__in=statuses)
            day = _date_param(request, "date")
            if day is not None:
                queryset = queryset.filter(Q(sold_on=day) | Q(sold_on__isnull=True, created_at__date=day))
            date_from, date_to = _date_param(request, "date_from"), _date_param(request, "date_to")
            if date_from is not None:
                queryset = queryset.filter(sold_on__gte=date_from)
            if date_to is not None:
                queryset = queryset.filter(sold_on__lte=date_to)
            if (request.query_params.get("without_document") or "").lower() in {"1", "true"}:
                queryset = queryset.filter(status=RetailSale.STATUS_CONFIRMED, fiscal_document__isnull=True)
        except RetailError as exc:
            return _error(exc)
        paginator = StandardPagination()
        page = paginator.paginate_queryset(queryset, request, view=self)
        return paginator.get_paginated_response([sale_payload(sale) for sale in page])

    @idempotent(projection=PROJECTION)
    def post(self, request):
        try:
            sale, warnings = retail.create_sale(_body(request), actor=request.user)
        except RetailError as exc:
            return _error(exc)
        return Response({"sale": sale_payload(_sales().get(pk=sale.pk)), "warnings": warnings}, status=status.HTTP_201_CREATED)


class SaleDetailView(APIView):
    permission_classes = [SELL]

    def get(self, request, pk):
        sale = _sales().filter(pk=pk).first()
        if sale is None:
            return Response({"detail": "Vendita non trovata.", "code": "not_found"}, status=404)
        return Response(sale_payload(sale))


class _SaleAction(APIView):
    """A POST on a sale: ``call(pk, body, actor) -> (sale, warnings)``."""

    permission_classes = [SELL]
    created = False

    def call(self, pk, body, actor):
        raise NotImplementedError

    @idempotent(projection=PROJECTION)
    def post(self, request, pk):
        try:
            sale, warnings = self.call(pk, _body(request), request.user)
        except RetailError as exc:
            return _error(exc)
        return Response({"sale": sale_payload(_sales().get(pk=sale.pk)), "warnings": warnings},
                        status=status.HTTP_201_CREATED if self.created else status.HTTP_200_OK)


class ConfirmView(_SaleAction):
    def call(self, pk, body, actor):
        return retail.confirm(pk, body, actor=actor)


class DocumentView(_SaleAction):
    def call(self, pk, body, actor):
        return retail.record_document(pk, body, actor=actor)


class CancelView(_SaleAction):
    def call(self, pk, body, actor):
        return retail.cancel(pk, actor=actor), []


class VoidView(_SaleAction):
    permission_classes = [VOID]

    def call(self, pk, body, actor):
        return retail.void(pk, body, actor=actor), []


class ReturnView(APIView):
    permission_classes = [VOID]

    @idempotent(projection=PROJECTION)
    def post(self, request, pk):
        try:
            row, warnings = retail.return_sale(pk, _body(request), actor=request.user)
        except RetailError as exc:
            return _error(exc)
        row = RetailReturn.objects.select_related("fiscal_document", "created_by").prefetch_related("lines").get(pk=row.pk)
        return Response({"sale": sale_payload(_sales().get(pk=pk)), "return": return_payload(row), "warnings": warnings},
                        status=status.HTTP_201_CREATED)


class InvoiceView(APIView):
    """POST (``retail.sell`` and ``einvoice.issue``): the TD01 draft of a confirmed counter sale."""

    permission_classes = [SELL, capability("einvoice.issue")]

    @idempotent(projection=PROJECTION)
    def post(self, request, pk):
        try:
            einvoice, warnings = retail.request_invoice(pk, _body(request), actor=request.user)
        except RetailError as exc:
            return _error(exc)
        return Response({"einvoice_id": einvoice.id, "status": einvoice.status, "warnings": warnings}, status=status.HTTP_201_CREATED)


class QuarantineView(APIView):
    permission_classes = [SELL]

    def get(self, request):
        return Response({"results": [{"run": run_ref(row["run"]), "format": format_ref(row["format"]), "units": row["units"],
                                      "liters": text(finished_goods.liters_of(row["units"], row["format"].capacity_liters))}
                                     for row in retail.quarantine()]})


class RestockView(APIView):
    permission_classes = [VOID]

    @idempotent(projection=PROJECTION)
    def post(self, request):
        try:
            movements = retail.restock(_body(request), actor=request.user)
        except RetailError as exc:
            return _error(exc)
        return Response({"movement_ids": [movement.id for movement in movements], "units": movements[-1].units},
                        status=status.HTTP_201_CREATED)


class ClosesView(APIView):
    permission_classes = [SELL]

    def get(self, request):
        try:
            date_from, date_to = _date_param(request, "date_from"), _date_param(request, "date_to")
        except RetailError as exc:
            return _error(exc)
        queryset = RtDailyClose.objects.select_related("created_by").order_by("-closed_on", "-id")
        if date_from is not None:
            queryset = queryset.filter(closed_on__gte=date_from)
        if date_to is not None:
            queryset = queryset.filter(closed_on__lte=date_to)
        paginator = StandardPagination()
        page = paginator.paginate_queryset(queryset, request, view=self)
        return paginator.get_paginated_response([close_payload(close) for close in page])

    @idempotent(projection=PROJECTION)
    def post(self, request):
        try:
            close, warnings = retail.record_close(_body(request), actor=request.user)
        except RetailError as exc:
            return _error(exc)
        return Response({"close": close_payload(close), "warnings": warnings}, status=status.HTTP_201_CREATED)


class CloseVoidView(APIView):
    permission_classes = [VOID]

    @idempotent(projection=PROJECTION)
    def post(self, request, pk):
        try:
            close = retail.void_close(pk, _body(request), actor=request.user)
        except RetailError as exc:
            return _error(exc)
        return Response({"close": close_payload(close)})


class DayView(APIView):
    permission_classes = [SELL]

    def get(self, request):
        try:
            day = _date_param(request, "date") or timezone.localdate()
        except RetailError as exc:
            return _error(exc)
        summary = retail.day_summary(day)
        registers = [{**{key: value for key, value in register.items() if key not in ("close", "difference")},
                      "close": close_payload(register["close"], register["difference"]) if register["close"] else None}
                     for register in summary["registers"]]
        return Response({"date": day.isoformat(), "sales": summary["sales"], "registers": registers})


def s0_payload(line):
    run = line.bottling_run
    return {
        "id": line.id, "source_key": line.source_key, "period": line.source_key.split(":", 2)[2], "code": line.code.code if line.code else None,
        "status": line.status, "action": line.action, "revision": line.revision, "operation_date": line.operation_date.isoformat(),
        "due_date": line.due_date.isoformat(), "oil_liters": text(line.oil_liters) if line.oil_liters is not None else None,
        "run": run_ref(run),
    }


class S0View(APIView):
    permission_classes = [SELL]

    def get(self, request):
        try:
            date_from, date_to = _date_param(request, "date_from"), _date_param(request, "date_to")
        except RetailError as exc:
            return _error(exc)
        queryset = retail.s0_lines(date_from=date_from, date_to=date_to).select_related("code")
        paginator = StandardPagination()
        page = paginator.paginate_queryset(queryset, request, view=self)
        return paginator.get_paginated_response([s0_payload(line) for line in page])


urlpatterns = [
    path("admin-policy/retail/", section_view("retail").as_view(), name="admin-policy-retail"),
    path("retail/catalogue/", CatalogueView.as_view(), name="retail-catalogue"),
    path("retail/rt-status/", RtStatusView.as_view(), name="retail-rt-status"),
    path("retail/sales/", SalesView.as_view(), name="retail-sales"),
    path("retail/sales/<int:pk>/", SaleDetailView.as_view(), name="retail-sale-detail"),
    path("retail/sales/<int:pk>/confirm/", ConfirmView.as_view(), name="retail-sale-confirm"),
    path("retail/sales/<int:pk>/document/", DocumentView.as_view(), name="retail-sale-document"),
    path("retail/sales/<int:pk>/cancel/", CancelView.as_view(), name="retail-sale-cancel"),
    path("retail/sales/<int:pk>/void/", VoidView.as_view(), name="retail-sale-void"),
    path("retail/sales/<int:pk>/return/", ReturnView.as_view(), name="retail-sale-return"),
    path("retail/sales/<int:pk>/invoice/", InvoiceView.as_view(), name="retail-sale-invoice"),
    path("retail/quarantine/", QuarantineView.as_view(), name="retail-quarantine"),
    path("retail/restock/", RestockView.as_view(), name="retail-restock"),
    path("retail/closes/", ClosesView.as_view(), name="retail-closes"),
    path("retail/closes/<int:pk>/void/", CloseVoidView.as_view(), name="retail-close-void"),
    path("retail/day/", DayView.as_view(), name="retail-day"),
    path("retail/s0/", S0View.as_view(), name="retail-s0"),
]
