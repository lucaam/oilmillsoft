"""ADM-6, by-products: the olive pit in bags, its stock and its sales (docs/specs/
amministrazione-sian-pacchetti.md §10.4, with the domain opinion of wave F §3).

Paths (under /api/v1/, before the router; FEATURE_URL_MODULES):
- ``byproducts/`` GET (STAFF: the articles with their stock in bags and kg), POST (ADMINS);
- ``byproducts/{id}/`` GET (STAFF), PATCH (ADMINS: the classification with its note);
- ``byproducts/{id}/movements/`` GET (STAFF, paginated), POST: a production for the STAFF, an
  adjustment (``adjustment_in``/``adjustment_out``, with a reason) for the roles of the policy
  ``stock_adjustment_roles``;
- ``byproducts/movements/{id}/reverse/`` POST (policy ``stock_adjustment_roles``, ``{reason}``);
- ``byproducts/price/?product_id=&customer_id=&date=&units=`` GET (STAFF): the price of the sale;
- ``byproducts/sales/`` GET (STAFF, paginated, filters ``date_from``, ``date_to``,
  ``customer_id``, ``include_voided``, ``without_document``), POST (STAFF): a sale with its
  fiscal document;
- ``byproducts/sales/{id}/`` GET (STAFF); ``.../fiscal-document/`` POST (STAFF): the document
  issued after the sale; ``.../void/`` POST (ADMINS, ``{reason}``);
- ``byproducts/report/?date_from=&date_to=&group=month|day&kind=nocciolino|other|all`` GET
  (STAFF): the kg sold per period;
- ``admin-policy/byproducts/`` GET (STAFF), PATCH (ADMINS): ``byproduct_unverified_sale``,
  audited ``policy.changed``.
Movements and sales are never edited or deleted (PUT, PATCH, DELETE: 405): they are reversed or
voided. Tablet, forklift, viewer and anonymous users get 403. Permissions are declarative
(oilmill.permissions); the logic is in services.byproducts. Errors ``{detail, code, ...}``: 400
validation, 404, 409 rules and confirmations (``confirmation_required`` with ``warnings``).
Amounts and kg are decimal strings (2 decimals; the unit weight 3, the unit price 4); every
amount of a sale is gross (``vat_included: true``), its lines say their VAT. The writes accept
``Idempotency-Key``.
"""

from datetime import date

from django.db import transaction
from django.db.models import Prefetch, Q
from django.urls import path
from django.utils import timezone
from rest_framework import status
from rest_framework.permissions import SAFE_METHODS
from rest_framework.response import Response
from rest_framework.views import APIView

from ..idempotency import idempotent
from ..models import (
    AdminPolicy,
    ByProduct,
    ByProductMovement,
    ByProductSale,
    ByProductSaleLine,
    Customer,
    FiscalDocument,
)
from ..permissions import ADMINS, STAFF, policy_roles, roles_required
from ..services import byproducts, credits, pricing
from ..services.audit import record as audit
from ..services.byproducts import ByProductError, text, weight_text
from .credits import document_brief

BM = ByProductMovement
DEFAULT_PAGE_SIZE = 25
MAX_PAGE_SIZE = 200
# what @idempotent keeps of a successful body: ids, kinds, units, kg, amounts and codes
MOVEMENT_PROJECTION = ("id", "product_id", "kind", "direction", "units", "kg", "reverses_id", "sale_id")
SALE_PROJECTION = ("id", "customer_id", "amount", "method", "sold_on", "fiscal_document_id", "voided_at", "warnings")


def _error(exc):
    return Response(exc.as_dict(), status=exc.status)


def _iso(value):
    return timezone.localtime(value).isoformat() if value else None


def _username(user):
    return user.get_username() if user is not None else None


def _int_param(request, name):
    value = request.query_params.get(name)
    if value in (None, ""):
        return None
    try:
        return int(value)
    except (TypeError, ValueError):
        raise ByProductError(400, "invalid_parameter", f"Parametro non valido: {name}.", field=name) from None


def _bool_param(request, name, default=False):
    value = request.query_params.get(name)
    if value in (None, ""):
        return default
    return value.strip().lower() in {"1", "true", "yes", "on"}


def _date_param(request, name):
    value = request.query_params.get(name)
    if value in (None, ""):
        return None
    try:
        return date.fromisoformat(value)
    except ValueError:
        raise ByProductError(400, "invalid_date", f"Data non valida (AAAA-MM-GG): {name}.", field=name) from None


def _paging(request):
    page = max(1, _int_param(request, "page") or 1)
    size = min(MAX_PAGE_SIZE, max(1, _int_param(request, "page_size") or DEFAULT_PAGE_SIZE))
    return page, size


def _page(request, queryset, serialize):
    page, size = _paging(request)
    start = (page - 1) * size
    return {"count": queryset.count(), "page": page, "page_size": size,
            "results": [serialize(row) for row in queryset[start:start + size]]}


def _body(request):
    return request.data if isinstance(request.data, dict) else {}


# --- payloads -----------------------------------------------------------------------------------


def product_payload(product):
    """An article annotated by ``byproducts.products_queryset()``."""
    return {
        "id": product.id,
        "code": product.code,
        "name": product.name,
        "kind": product.kind,
        "unit_weight_kg": weight_text(product.unit_weight_kg),
        "is_active": product.is_active,
        "classification": product.classification,
        "classification_note": product.classification_note,
        "classified_by": _username(product.classified_by),
        "classified_at": _iso(product.classified_at),
        "stock_units": int(getattr(product, "stock_units", 0) or 0),
        "stock_kg": text(getattr(product, "stock_kg", 0) or 0),
        "in_use": bool(getattr(product, "movements_count", 0)),
    }


def _product_or_404(pk):
    product = byproducts.products_queryset().filter(pk=pk).first()
    if product is None:
        raise ByProductError(404, "not_found", "Articolo non trovato.")
    return product


def movement_payload(movement):
    reversal = getattr(movement, "reversed_by", None) if movement.kind != BM.KIND_REVERSAL else None
    reversed_by_id = reversal.id if reversal is not None else None
    return {
        "id": movement.id,
        "product_id": movement.product_id,
        "kind": movement.kind,
        "direction": movement.direction,
        "units": movement.units,
        "signed_units": movement.units * movement.direction,
        "kg": text(movement.kg),
        "occurred_at": _iso(movement.occurred_at),
        "reason": movement.reason,
        "sale_id": movement.sale_id,
        "reverses_id": movement.reverses_id,
        "reversed_by_id": reversed_by_id,
        # a movement recorded by hand, not reversed yet (a sale's: void the sale)
        "reversible": movement.kind in byproducts.MANUAL_KINDS and reversed_by_id is None,
        "created_by": _username(movement.created_by),
        "created_at": _iso(movement.created_at),
    }


def _movements_queryset():
    return BM.objects.select_related("created_by", "reversed_by")


def _line_payload(line):
    # the VAT frozen with the line: on top of the amount, or the part of it (pricing.vat_of)
    vat = line.amount_gross - line.amount if not line.vat_included else pricing.vat_of(line.amount, line.vat_rate, True)[1]
    return {
        "id": line.id,
        "product_id": line.product_id,
        "product_code": line.product.code,
        "product_name": line.product.name,
        "units": line.units,
        "kg": text(byproducts.kg_of(line.units, line.product.unit_weight_kg)),
        "unit_price": str(line.unit_price),
        "amount": text(line.amount),
        "vat_rate": text(line.vat_rate),
        "vat_included": line.vat_included,
        "vat_amount": text(vat),
        "amount_gross": text(line.amount_gross),
        "price_list_item_id": line.price_list_item_id,
    }


def sale_payload(sale, *, warnings=None):
    lines = [_line_payload(line) for line in sale.lines.all()]
    document = sale.fiscal_document
    customer = sale.customer
    data = {
        "id": sale.id,
        "campaign": {"id": sale.campaign_id, "label": sale.campaign.label},
        "sold_on": sale.sold_on.isoformat(),
        "customer_id": sale.customer_id,
        "customer": {"id": customer.id, "customer_number": customer.customer_number, "full_name": customer.full_name,
                     "is_member": customer.is_member} if customer else None,
        "method": sale.method,
        "amount": text(sale.amount),
        "vat_included": True,  # the amount is gross (review of wave E, C2)
        "prices_include_vat": all(line["vat_included"] for line in lines) if lines else None,
        "vat_total": text(sum((byproducts.money(line["vat_amount"]) for line in lines), byproducts.ZERO)),
        "reference": sale.reference,
        "notes": sale.notes,
        "fiscal_document_id": sale.fiscal_document_id,
        "fiscal_document": document_brief(document),
        "has_document": document is not None and document.voided_at is None,
        "document_certifies": document is not None and document.certifies,
        "document_pending_reason": sale.document_pending_reason,
        "voided_at": _iso(sale.voided_at),
        "voided_by": _username(sale.voided_by),
        "void_reason": sale.void_reason,
        "created_by": _username(sale.created_by),
        "created_at": _iso(sale.created_at),
        "lines": lines,
        "units": sum(line["units"] for line in lines),
        "kg": text(sum((byproducts.money(line["kg"]) for line in lines), byproducts.ZERO)),
    }
    if warnings is not None:
        data["warnings"] = warnings
    return data


def _sales_queryset():
    return ByProductSale.objects.select_related(
        "campaign", "customer", "fiscal_document", "voided_by", "created_by"
    ).prefetch_related(Prefetch("lines", queryset=ByProductSaleLine.objects.select_related("product").order_by("id")))


def _sale_body(pk, **extra):
    return sale_payload(_sales_queryset().get(pk=pk), **extra)


# --- articles -----------------------------------------------------------------------------------


class ByProductsView(APIView):
    """GET the articles with their stock (``include_inactive``, default true); POST one (ADMINS)."""

    permission_classes = [roles_required(*ADMINS, read=STAFF)]

    def get(self, request):
        queryset = byproducts.products_queryset()
        if not _bool_param(request, "include_inactive", default=True):
            queryset = queryset.filter(is_active=True)
        return Response([product_payload(product) for product in queryset])

    def post(self, request):
        try:
            product = byproducts.create_product(_body(request), actor=request.user)
            return Response(product_payload(_product_or_404(product.pk)), status=status.HTTP_201_CREATED)
        except ByProductError as exc:
            return _error(exc)


class ByProductDetailView(APIView):
    """GET an article (STAFF); PATCH it (ADMINS). Never deleted: deactivated."""

    permission_classes = [roles_required(*ADMINS, read=STAFF)]

    def get(self, request, pk):
        try:
            return Response(product_payload(_product_or_404(pk)))
        except ByProductError as exc:
            return _error(exc)

    def patch(self, request, pk):
        try:
            byproducts.update_product(pk, _body(request), actor=request.user)
            return Response(product_payload(_product_or_404(pk)))
        except ByProductError as exc:
            return _error(exc)


def _movement_kind(request):
    data = request.data if isinstance(request.data, dict) else {}
    return data.get("kind") or BM.KIND_PRODUCTION


class ProductMovementsView(APIView):
    """GET the movements of an article (paginated, newest first); POST a production (STAFF) or an
    adjustment (the STAFF in the roles of ``stock_adjustment_roles``)."""

    def get_permissions(self):
        if self.request.method not in SAFE_METHODS and _movement_kind(self.request) in byproducts.ADJUSTMENT_KINDS:
            return [roles_required(*STAFF)(), policy_roles("stock_adjustment_roles")()]
        return [roles_required(*STAFF)()]

    def get(self, request, pk):
        try:
            if not ByProduct.objects.filter(pk=pk).exists():
                raise ByProductError(404, "not_found", "Articolo non trovato.")
            queryset = _movements_queryset().filter(product_id=pk).order_by("-occurred_at", "-id")
            return Response(_page(request, queryset, movement_payload))
        except ByProductError as exc:
            return _error(exc)

    @idempotent(projection=MOVEMENT_PROJECTION)
    def post(self, request, pk):
        try:
            movement = byproducts.record_movement(pk, _body(request), actor=request.user)
        except ByProductError as exc:
            return _error(exc)
        return Response(movement_payload(_movements_queryset().get(pk=movement.pk)), status=status.HTTP_201_CREATED)


class MovementReverseView(APIView):
    permission_classes = [roles_required(*STAFF), policy_roles("stock_adjustment_roles")]

    @idempotent(projection=MOVEMENT_PROJECTION)
    def post(self, request, pk):
        try:
            reversal = byproducts.reverse_movement(pk, _body(request), actor=request.user)
        except ByProductError as exc:
            return _error(exc)
        return Response(movement_payload(_movements_queryset().get(pk=reversal.pk)), status=status.HTTP_201_CREATED)


# --- prices -------------------------------------------------------------------------------------


class PriceView(APIView):
    """The price of an article for a customer (or a passer-by) on a day, and of ``units`` units."""

    permission_classes = [roles_required(*STAFF)]

    def get(self, request):
        try:
            product_id = _int_param(request, "product_id")
            product = ByProduct.objects.filter(pk=product_id).first() if product_id else None
            if product is None:
                raise ByProductError(400, "invalid_product", "Articolo non trovato.", field="product_id")
            customer_id = _int_param(request, "customer_id")
            customer = None
            if customer_id is not None:
                customer = Customer.objects.filter(pk=customer_id).first()
                if customer is None:
                    raise ByProductError(400, "invalid_customer", "Cliente non trovato.", field="customer_id")
            day = _date_param(request, "date") or timezone.localdate()
            units = request.query_params.get("units")
            units = byproducts.parse_units(units) if units not in (None, "") else None
            price = byproducts.quote(product, customer, day)
        except ByProductError as exc:
            return _error(exc)
        item, price_list = price["item"], price["price_list"]
        data = {
            "product_id": product.id, "date": day.isoformat(),
            "price_list": {"id": price_list.id, "name": price_list.name, "valid_from": price_list.valid_from.isoformat()},
            "item_id": item.id, "item_code": item.code, "unit_price": str(price["unit_price"]), "member_price": price["member"],
            "vat_rate": text(price["vat_rate"]), "vat_included": price["vat_included"],
            "units": units, "amount": None, "vat_amount": None, "amount_gross": None,
        }
        if units is not None:
            amount, gross, vat = byproducts.line_amounts(price, units)
            data.update({"amount": text(amount), "vat_amount": text(vat), "amount_gross": text(gross),
                         "kg": text(byproducts.kg_of(units, product.unit_weight_kg))})
        return Response(data)


# --- sales --------------------------------------------------------------------------------------


class SalesView(APIView):
    """GET the sales (newest first); POST a sale paid on the spot with its fiscal document."""

    permission_classes = [roles_required(*STAFF)]

    def get(self, request):
        try:
            queryset = _sales_queryset()
            date_from, date_to = _date_param(request, "date_from"), _date_param(request, "date_to")
            if date_from:
                queryset = queryset.filter(sold_on__gte=date_from)
            if date_to:
                queryset = queryset.filter(sold_on__lte=date_to)
            customer_id = _int_param(request, "customer_id")
            if customer_id is not None:
                queryset = queryset.filter(customer_id=customer_id)
            if not _bool_param(request, "include_voided", default=True):
                queryset = queryset.filter(voided_at__isnull=True)
            if _bool_param(request, "without_document"):
                queryset = queryset.filter(voided_at__isnull=True).filter(
                    Q(fiscal_document__isnull=True) | ~FiscalDocument.certifying_q("fiscal_document__"))
            return Response(_page(request, queryset.order_by("-sold_on", "-id"), sale_payload))
        except ByProductError as exc:
            return _error(exc)

    @idempotent(projection=SALE_PROJECTION)
    def post(self, request):
        try:
            sale, warnings = byproducts.record_sale(_body(request), actor=request.user)
        except (ByProductError, credits.CreditError) as exc:
            return _error(exc)
        return Response(_sale_body(sale.pk, warnings=warnings), status=status.HTTP_201_CREATED)


class SaleDetailView(APIView):
    """A sale; never edited or deleted (PUT, PATCH, DELETE: 405): it is voided."""

    permission_classes = [roles_required(*STAFF)]

    def get(self, request, pk):
        sale = _sales_queryset().filter(pk=pk).first()
        if sale is None:
            return Response({"detail": "Vendita non trovata.", "code": "not_found"}, status=status.HTTP_404_NOT_FOUND)
        return Response(sale_payload(sale))


class SaleDocumentView(APIView):
    """The fiscal document issued after the sale: ``{fiscal_document_id}`` or ``{fiscal_document:
    {kind, number, issued_on, rt_serial?, amount?}}``."""

    permission_classes = [roles_required(*STAFF)]

    @idempotent(projection=SALE_PROJECTION)
    def post(self, request, pk):
        try:
            byproducts.link_document(pk, _body(request), actor=request.user)
        except (ByProductError, credits.CreditError) as exc:
            return _error(exc)
        return Response(_sale_body(pk))


class SaleVoidView(APIView):
    permission_classes = [roles_required(*ADMINS)]

    @idempotent(projection=SALE_PROJECTION)
    def post(self, request, pk):
        try:
            byproducts.void_sale(pk, _body(request), actor=request.user)
        except ByProductError as exc:
            return _error(exc)
        return Response(_sale_body(pk))


class ReportView(APIView):
    """The kg of by-products sold per period (default: the pit, per month, in the current campaign
    up to today), for a manual registration should the ICQRF ask for one."""

    permission_classes = [roles_required(*STAFF)]

    def get(self, request):
        try:
            start, end = byproducts.report_bounds(_date_param(request, "date_from"), _date_param(request, "date_to"))
            data = byproducts.sales_report(start, end, group=request.query_params.get("group") or "month",
                                           kind=request.query_params.get("kind") or ByProduct.KIND_NOCCIOLINO)
        except ByProductError as exc:
            return _error(exc)
        return Response(data)


# --- the "byproducts" section of the administrative policies (§1.3) ----------------------------

SECTION = "byproducts"
CHOICES = {"byproduct_unverified_sale": tuple(value for value, _label in AdminPolicy.BYPRODUCT_SALE_CHOICES)}


def _policy_data(policy):
    data = {field: getattr(policy, field) for field in AdminPolicy.SECTIONS[SECTION]}
    data["updated_at"] = _iso(policy.updated_at)
    data["updated_by_username"] = policy.updated_by.get_username() if policy.updated_by_id else None
    return data


def _policy_errors(body):
    errors = {}
    for key, value in body.items():
        if key not in AdminPolicy.SECTIONS[SECTION]:
            errors[key] = "Campo non di questa sezione."
        elif key in CHOICES and value not in CHOICES[key]:
            errors[key] = f"Valori ammessi: {', '.join(CHOICES[key])}."
    return errors


class ByProductsPolicyView(APIView):
    """GET (STAFF) and PATCH (ADMINS) of the ``byproducts`` section."""

    permission_classes = [roles_required(*ADMINS, read=STAFF)]

    def get(self, request):
        return Response(_policy_data(AdminPolicy.get_current()))

    def patch(self, request):
        body = _body(request)
        errors = _policy_errors(body)
        if errors or not body:
            return Response({"detail": "Regole dei sottoprodotti non valide.", "code": "invalid_policy", "errors": errors},
                            status=status.HTTP_400_BAD_REQUEST)
        with transaction.atomic():
            AdminPolicy.get_current()
            policy = AdminPolicy.objects.select_for_update().get(pk=1)
            before = {field: getattr(policy, field) for field in AdminPolicy.SECTIONS[SECTION]}
            for key, value in body.items():
                setattr(policy, key, value)
            policy.updated_by = request.user if getattr(request.user, "pk", None) else None
            policy.save()
            after = {field: getattr(policy, field) for field in AdminPolicy.SECTIONS[SECTION]}
            if before != after:
                audit("policy.changed", {"section": SECTION, "fields": sorted(key for key in after if after[key] != before[key])},
                      actor=request.user, target=policy, before=before, after=after)
        return Response(_policy_data(policy))


urlpatterns = [
    path("byproducts/", ByProductsView.as_view(), name="byproducts"),
    path("byproducts/price/", PriceView.as_view(), name="byproducts-price"),
    path("byproducts/report/", ReportView.as_view(), name="byproducts-report"),
    path("byproducts/sales/", SalesView.as_view(), name="byproducts-sales"),
    path("byproducts/sales/<int:pk>/", SaleDetailView.as_view(), name="byproducts-sale"),
    path("byproducts/sales/<int:pk>/fiscal-document/", SaleDocumentView.as_view(), name="byproducts-sale-document"),
    path("byproducts/sales/<int:pk>/void/", SaleVoidView.as_view(), name="byproducts-sale-void"),
    path("byproducts/movements/<int:pk>/reverse/", MovementReverseView.as_view(), name="byproducts-movement-reverse"),
    path("byproducts/<int:pk>/", ByProductDetailView.as_view(), name="byproduct"),
    path("byproducts/<int:pk>/movements/", ProductMovementsView.as_view(), name="byproduct-movements"),
    path("admin-policy/byproducts/", ByProductsPolicyView.as_view(), name="admin-policy-byproducts"),
]
