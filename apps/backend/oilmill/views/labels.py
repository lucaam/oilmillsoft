"""WH-E, the finished product and its labels: articles, category and origin texts, templates, prints,
the lots of the mill and their stock (docs/specs/parere-ondata-h.md §4).

Included by config/urls.py under /api/v1/ before the router (FEATURE_URL_MODULES): the paths are
relative to it, under ``labels/`` and ``finished-goods/``. Permissions are declarative
(oilmill.permissions); the rules are in services.labels, services.finished_goods,
services.bottling (``record_mill_run``) and services.delivery_notes (``issue_product_sale``); errors
``{detail, code, ...}`` (400 validation, 403 role, 404, 409 rules).

Labels (``labels.write`` STAFF; the prints ``labels.print`` STAFF):

- ``labels/articles/`` GET (``?active=1``), POST; ``labels/articles/{id}/`` GET, PATCH: the articles with
  their format, template, the warnings of their label and their ``finished_product`` price items;
- ``labels/category-texts/`` and ``labels/origin-texts/`` GET, POST; ``…/{id}/`` PATCH (``verified``:
  ADMINS);
- ``labels/templates/`` GET (``?active=1``), POST; ``labels/templates/{id}/`` GET, PATCH (a template
  printed changes into a new version: the answer is the new one);
- ``labels/articles/{id}/organic-logo/`` GET (STAFF, ``no-store``), POST (multipart ``file``, PNG or JPEG):
  the EU organic logo of the article (domain fix of wave H, A-4);
- ``labels/lots/{run_id}/label-data/`` GET, PATCH: the maximum values at the TMC of a lot (A-5);
- ``labels/legibility/`` GET: the font's x-height, the threshold and the least body of the origin;
- ``labels/tmc-proposal/`` GET (``?performed_on=``): the TMC proposed by the policy;
- ``labels/preview/`` POST ``{run_id, article_id?, template_id?, format_id?, units?, spare?,
  best_before_style?}``: ``{content, warnings, counts}``, nothing saved;
- ``labels/prints/`` GET (``?run_id=``), POST (same body): 201 ``{print, warnings}``;
  ``labels/prints/{id}/`` GET; ``labels/prints/{id}/pdf/`` POST: ``application/pdf`` from the frozen
  snapshot (a reprint is identical), ``Cache-Control: no-store``, ``nosniff``.

Finished goods (the reads STAFF, the writes ``labels.write``, the reversal policy
``stock_adjustment_roles``):

- ``finished-goods/lots/`` GET (``?open=1``: with units in stock; ``?run_id=``): the lots of the mill
  with their stock per format; POST: a lot of the mill, the body of a TL (``tank_id``, ``bulk_kg``,
  ``lines``, ``category``, ``labelled``, ``best_before``, ``harvest_campaign``, ``origin_code``,
  ``performed_at``, ``reason``, ``acknowledge``) → 201 ``{run, lot_code, warnings}``;
- ``finished-goods/stock/`` GET (``?article_id=&format_id=``): the stock per lot and format with
  units, the units in quarantine and the litres (what WH-R sells from);
- ``finished-goods/movements/`` GET (``?run_id=&kind=``), POST ``{run_id, format_id, kind, units,
  occurred_at?, reason?, tank_id?, kg?, category_end?}`` (``gift``, ``shop_transfer``, ``emptying``,
  ``breakage``, ``return``) → 201 ``{movement, warnings}``;
  ``finished-goods/movements/{id}/reverse/`` POST ``{reason}``;
- ``finished-goods/sales/`` POST ``{customer_id, lines: [{run_id, format_id, units}], issued_on?,
  backdate_reason?, reason?, transport_by?, carrier_name?, packages_count?, notes?}``: the DDT
  ``product_sale`` → 201 ``{note, warnings}`` (then the DDT's own endpoints: PDF, void).

- ``admin-policy/labels/`` GET (STAFF), PATCH (ADMINS, ``labels.policy``): ``tmc_default_months``,
  ``tmc_warning_months``, ``third_party_label_mode``.
"""

from django.http import HttpResponse
from django.shortcuts import get_object_or_404
from django.urls import path
from django.utils import timezone
from django.utils.http import content_disposition_header
from rest_framework import status
from rest_framework.response import Response
from rest_framework.views import APIView

from ..idempotency import idempotent
from ..models import (
    AdminPolicy,
    BottlingRun,
    CategoryLabelText,
    FinishedGoodsMovement,
    LabelPrint,
    LabelTemplate,
    OriginLabelText,
    PriceListItem,
    ProductArticle,
)
from ..pagination import StandardPagination
from ..permissions import ADMINS, STAFF, capability, fields_require, policy_roles, roles_required
from ..services import bottling, delivery_notes, finished_goods, labels, stock
from ..services.bottling import BottlingError, text
from ..services.finished_goods import FinishedGoodsError
from ..services.labels import LabelError
from . import bottling as bottling_views
from .archive import ProtectedFileView
from .policy_sections import section_view

ERRORS = (LabelError, FinishedGoodsError, BottlingError, stock.StockError)
FGM = FinishedGoodsMovement


def _error(exc):
    return Response(exc.as_dict(), status=exc.status)


def _body(request):
    return request.data if isinstance(request.data, dict) else {}


def _datetime(value):
    return timezone.localtime(value).isoformat() if value else None


def _username(user):
    return user.username if user else None


def _flag(request, name):
    return (request.query_params.get(name) or "").strip().lower() in {"1", "true", "yes"}


def _id_param(request, name):
    raw = request.query_params.get(name)
    if raw in (None, ""):
        return None
    value = bottling.as_id(raw)
    if value is None:
        raise LabelError(400, "invalid_parameter", f"{name}: un id.", field=name)
    return value


def _paginate(view, request, queryset, serialize):
    paginator = StandardPagination()
    page = paginator.paginate_queryset(queryset, request, view=view)
    return paginator.get_paginated_response(serialize(page))


def without_snapshot(data):
    """What ``@idempotent`` keeps of an answer: no snapshot nor content (they may name the food
    business operator), no free text (the client reads the record again)."""
    return bottling_views.without_personal({key: value for key, value in data.items() if key not in ("content",)}) if isinstance(
        data, dict) else data


def _strip_print(data):
    if isinstance(data, dict) and isinstance(data.get("print"), dict):
        data = {**data, "print": {key: value for key, value in data["print"].items() if key != "content"}}
    return without_snapshot(data)


# --- articles -------------------------------------------------------------------------------------


def _price_items(article_ids) -> dict:
    today = timezone.localdate()
    items = (PriceListItem.objects.filter(product_article_id__in=list(article_ids), kind="finished_product", is_active=True,
                                          price_list__valid_from__lte=today)
             .select_related("price_list").order_by("-price_list__valid_from", "id"))
    result = {}
    for item in items:
        result.setdefault(item.product_article_id, []).append({
            "id": item.id, "price_list_id": item.price_list_id, "price_list_name": item.price_list.name,
            "valid_from": item.price_list.valid_from.isoformat(), "code": item.code, "unit": item.unit,
            "price_member": text(item.price_member), "price_non_member": text(item.price_non_member),
            "vat_rate": text(item.vat_rate) if item.vat_rate is not None else None,
        })
    return result


def template_ref(template):
    if template is None:
        return None
    return {"id": template.id, "code": template.code, "name": template.name, "version": template.version,
            "is_active": template.is_active}


def article_payload(article, prices):
    return {
        "id": article.id,
        "code": article.code,
        "name": article.name,
        "category": article.category,
        "category_label": bottling.CATEGORIES.get(article.category, ""),
        "format": bottling_views.format_ref(article.format),
        "is_active": article.is_active,
        "brand": article.brand,
        "ean": article.ean,
        "storage_text": article.storage_text,
        "fbo_mode": article.fbo_mode,
        "claim_cold": article.claim_cold,
        "claim_vintage": article.claim_vintage,
        "claim_acidity": article.claim_acidity,
        "organoleptic_terms": article.organoleptic_terms,
        "claim_organic": article.claim_organic,
        "organic_control_code": article.organic_control_code,
        # domain fix A-4: the EU organic logo's file (downloaded from ``labels/articles/{id}/organic-logo/``)
        "organic_logo": ({"id": article.organic_logo.id, "content_type": article.organic_logo.content_type,
                          "size_bytes": article.organic_logo.size_bytes} if article.organic_logo_id else None),
        "claim_dop": article.claim_dop,
        "nutrition_basis": article.nutrition_basis,
        "nutrition": article.nutrition or {},
        "nutrition_exempt_reason": article.nutrition_exempt_reason,
        "template": template_ref(article.template),
        "created_at": _datetime(article.created_at),
        "updated_at": _datetime(article.updated_at),
        "warnings": labels.article_warnings(article),
        # the finished_product items of the price lists in force (WH-R sells at these prices)
        "prices": prices.get(article.id, []),
    }


def articles_payload(articles):
    articles = list(articles)
    prices = _price_items(article.id for article in articles)
    return [article_payload(article, prices) for article in articles]


def _articles():
    return (ProductArticle.objects.select_related("format", "template", "organic_logo").defer("organic_logo__content")
            .order_by("code"))


class ArticlesView(APIView):
    """GET (STAFF, ``?active=1``, ``?category=``), POST (``labels.write``): 201 the article."""

    permission_classes = [capability("labels.write")]

    def get(self, request):
        queryset = _articles()
        if _flag(request, "active"):
            queryset = queryset.filter(is_active=True)
        category = request.query_params.get("category")
        if category:
            queryset = queryset.filter(category=category)
        return _paginate(self, request, queryset, articles_payload)

    def post(self, request):
        try:
            article = labels.save_article(_body(request), actor=request.user)
        except ERRORS as exc:
            return _error(exc)
        return Response(articles_payload([_articles().get(pk=article.pk)])[0], status=status.HTTP_201_CREATED)


class ArticleDetailView(APIView):
    permission_classes = [capability("labels.write")]

    def get(self, request, pk):
        return Response(articles_payload([get_object_or_404(_articles(), pk=pk)])[0])

    def patch(self, request, pk):
        try:
            article = labels.save_article(_body(request), actor=request.user, pk=pk)
        except ERRORS as exc:
            return _error(exc)
        return Response(articles_payload([_articles().get(pk=article.pk)])[0])


class ArticleLogoView(ProtectedFileView):
    """GET (STAFF, ``no-store``): the EU organic logo of an article; POST (``labels.write``, multipart
    ``file``, PNG or JPEG): 201 the article (domain fix A-4)."""

    def get_permissions(self):
        if self.request.method == "POST":
            return [capability("labels.write")()]
        return super().get_permissions()

    def get_file(self, request, pk=None, **kwargs):
        article = ProductArticle.objects.select_related("organic_logo").filter(pk=pk).first()
        return article.organic_logo if article is not None else None

    def post(self, request, pk):
        files = getattr(request, "FILES", None)
        try:
            labels.attach_organic_logo(pk, files.get("file") if files else None, actor=request.user)
        except ERRORS as exc:
            return _error(exc)
        return Response(articles_payload([_articles().get(pk=pk)])[0], status=status.HTTP_201_CREATED)


class LotLabelDataView(APIView):
    """GET, PATCH (``labels.write``) ``{tmc_max_acidity, tmc_max_peroxides, tmc_max_waxes, tmc_max_k232,
    tmc_max_k270}``: the maximum values at the TMC of a lot that a label with the acidity prints (domain fix
    A-5), with the lot's analysis for comparison."""

    permission_classes = [capability("labels.write")]

    def _payload(self, run):
        analysis = labels.lot_analysis(run)
        return {"run_id": run.id, "lot_code": run.lot_code, **labels.lot_data(run),
                "analysis": ({"id": analysis.id, "report_number": analysis.report_number,
                              "report_date": analysis.report_date.isoformat() if analysis.report_date else None,
                              **{field: (None if getattr(analysis, field) is None else str(getattr(analysis, field)))
                                 for _lot, field, *_rest in labels.TMC_MAXIMA}} if analysis is not None else None)}

    def get(self, request, pk):
        return Response(self._payload(get_object_or_404(BottlingRun, pk=pk)))

    def patch(self, request, pk):
        try:
            run = labels.update_lot_data(pk, _body(request), actor=request.user)
        except ERRORS as exc:
            return _error(exc)
        return Response(self._payload(run))


# --- texts ----------------------------------------------------------------------------------------


def text_payload(kind, row):
    _model, key = labels.TEXT_MODELS[kind]
    data = {
        "id": row.id,
        "kind": kind,
        key: getattr(row, key),
        "text": row.text,
        "source": row.source,
        "verified": row.verified,
        "verified_at": _datetime(row.verified_at),
        "verified_by": _username(row.verified_by),
        "is_active": row.is_active,
        "created_at": _datetime(row.created_at),
        "updated_at": _datetime(row.updated_at),
    }
    if kind == "category":
        data["category_label"] = bottling.CATEGORIES.get(row.category, "")
    else:
        data["origin_label"] = bottling.ORIGIN_LABELS.get(row.origin_code, row.origin_code)
    return data


def text_views(kind, model):
    """The list and detail views of the texts of ``kind`` (``category`` or ``origin``)."""

    class TextsView(APIView):
        permission_classes = [capability("labels.write"), fields_require(ADMINS, "verified")]

        def get(self, request):
            queryset = model.objects.select_related("verified_by").order_by(labels.TEXT_MODELS[kind][1], "-is_active", "-id")
            if _flag(request, "active"):
                queryset = queryset.filter(is_active=True)
            return Response([text_payload(kind, row) for row in queryset])

        def post(self, request):
            try:
                row = labels.save_text(kind, _body(request), actor=request.user)
            except ERRORS as exc:
                return _error(exc)
            return Response(text_payload(kind, row), status=status.HTTP_201_CREATED)

    class TextDetailView(APIView):
        permission_classes = [capability("labels.write"), fields_require(ADMINS, "verified")]

        def get(self, request, pk):
            return Response(text_payload(kind, get_object_or_404(model, pk=pk)))

        def patch(self, request, pk):
            try:
                row = labels.save_text(kind, _body(request), actor=request.user, pk=pk)
            except ERRORS as exc:
                return _error(exc)
            return Response(text_payload(kind, model.objects.select_related("verified_by").get(pk=row.pk)))

    TextsView.__name__ = f"{kind.title()}TextsView"
    TextDetailView.__name__ = f"{kind.title()}TextDetailView"
    return TextsView, TextDetailView


CategoryTextsView, CategoryTextDetailView = text_views("category", CategoryLabelText)
OriginTextsView, OriginTextDetailView = text_views("origin", OriginLabelText)


# --- templates ------------------------------------------------------------------------------------


def template_payload(template):
    columns, rows = labels.grid(template)
    return {
        **template_ref(template),
        "page": template.page,
        "width_mm": text(template.width_mm, labels.TENTH),
        "height_mm": text(template.height_mm, labels.TENTH),
        "margin_mm": text(template.margin_mm, labels.TENTH),
        "fields": labels.template_fields(template),
        "supersedes_id": template.supersedes_id,
        "columns": columns,
        "rows": rows,
        "printed": template.prints.exists(),
        "created_at": _datetime(template.created_at),
    }


class TemplatesView(APIView):
    """GET (STAFF, ``?active=1``), POST (``labels.write``)."""

    permission_classes = [capability("labels.write")]

    def get(self, request):
        queryset = LabelTemplate.objects.order_by("code", "-version")
        if _flag(request, "active"):
            queryset = queryset.filter(is_active=True)
        return Response([template_payload(template) for template in queryset])

    def post(self, request):
        try:
            template = labels.save_template(_body(request), actor=request.user)
        except ERRORS as exc:
            return _error(exc)
        return Response(template_payload(template), status=status.HTTP_201_CREATED)


class TemplateDetailView(APIView):
    permission_classes = [capability("labels.write")]

    def get(self, request, pk):
        return Response(template_payload(get_object_or_404(LabelTemplate, pk=pk)))

    def patch(self, request, pk):
        try:
            template = labels.save_template(_body(request), actor=request.user, pk=pk)
        except ERRORS as exc:
            return _error(exc)
        return Response(template_payload(template))


class LegibilityView(APIView):
    """GET (STAFF): ``{font, x_height_em, threshold_mm, min_body_pt}``."""

    permission_classes = [roles_required(*STAFF)]

    def get(self, request):
        try:
            return Response(labels.legibility())
        except LabelError as exc:
            return _error(exc)


class TmcProposalView(APIView):
    """GET (STAFF, ``?performed_on=YYYY-MM-DD``, today by default): the proposed TMC and the warning."""

    permission_classes = [roles_required(*STAFF)]

    def get(self, request):
        try:
            day = labels.parse_day(request.query_params.get("performed_on"), "performed_on") or timezone.localdate()
        except LabelError as exc:
            return _error(exc)
        policy = AdminPolicy.get_current()
        return Response({"performed_on": day.isoformat(), "best_before": bottling.tmc_proposal(day, policy).isoformat(),
                         "tmc_default_months": policy.tmc_default_months, "tmc_warning_months": policy.tmc_warning_months,
                         "warning_after": bottling.add_months(day, policy.tmc_warning_months).isoformat()})


# --- prints ---------------------------------------------------------------------------------------


def print_payload(label_print, *, content=True):
    data = {
        "id": label_print.id,
        "run_id": label_print.run_id,
        "lot_code": label_print.run.lot_code,
        "mill_lot": label_print.run.owner_id is None,
        "mode": label_print.mode,
        "format": bottling_views.format_ref(label_print.format),
        "article": {"id": label_print.article_id, "code": label_print.article.code, "name": label_print.article.name}
        if label_print.article_id else None,
        "template": template_ref(label_print.template),
        "units": label_print.units,
        "spare": label_print.spare,
        "labels": label_print.units + label_print.spare,
        "warnings": label_print.warnings,
        "print_count": label_print.print_count,
        "printed_by": _username(label_print.printed_by),
        "printed_at": _datetime(label_print.printed_at),
        "last_printed_at": _datetime(label_print.last_printed_at),
    }
    if content:
        data["content"] = label_print.snapshot
    return data


def _prints():
    return LabelPrint.objects.select_related("run", "format", "article", "template", "printed_by")


class PreviewView(APIView):
    """POST (``labels.print``): the composition of a print not made, ``{content, warnings, counts}``."""

    permission_classes = [capability("labels.print")]

    def post(self, request):
        try:
            content, warnings, counts = labels.preview(_body(request))
        except ERRORS as exc:
            return _error(exc)
        return Response({"content": content, "warnings": warnings, "counts": {**counts, "grid": list(counts["grid"])}})


class PrintsView(APIView):
    """GET (STAFF, ``?run_id=``), POST (``labels.print``): 201 ``{print, warnings}``."""

    permission_classes = [capability("labels.print")]

    def get(self, request):
        try:
            queryset = _prints().order_by("-printed_at", "-id")
            run_id = _id_param(request, "run_id")
            if run_id is not None:
                queryset = queryset.filter(run_id=run_id)
        except LabelError as exc:
            return _error(exc)
        return _paginate(self, request, queryset, lambda page: [print_payload(item, content=False) for item in page])

    @idempotent(projection=_strip_print)
    def post(self, request):
        try:
            label_print, warnings = labels.create_print(_body(request), actor=request.user)
        except ERRORS as exc:
            return _error(exc)
        return Response({"print": print_payload(_prints().get(pk=label_print.pk)), "warnings": warnings},
                        status=status.HTTP_201_CREATED)


class PrintDetailView(APIView):
    permission_classes = [capability("labels.print")]

    def get(self, request, pk):
        return Response(print_payload(get_object_or_404(_prints(), pk=pk)))


class PrintPdfView(APIView):
    """POST (``labels.print``): the PDF of a print from its snapshot (every call is a print)."""

    permission_classes = [capability("labels.print")]

    def post(self, request, pk):
        try:
            label_print, document = labels.print_pdf(pk, actor=request.user)
        except LabelError as exc:
            return _error(exc)
        filename = f"etichette-{label_print.run.lot_code.replace('/', '-')}-{label_print.id}.pdf"
        response = HttpResponse(document, content_type="application/pdf")
        response["Content-Disposition"] = content_disposition_header(False, filename)
        response["Cache-Control"] = "no-store"
        response["X-Content-Type-Options"] = "nosniff"
        response["X-Print-Count"] = str(label_print.print_count)
        return response


# --- finished goods -------------------------------------------------------------------------------


def mill_lot_payload(run, balance, warehouse):
    data = bottling_views.run_payload(run, balance)
    stock_units = warehouse.get(run.id, {"available": {}, "quarantine": {}})
    data["proposed_best_before"] = bottling.tmc_proposal(run.performed_on).isoformat()
    data["stock"] = [
        {"format": bottling_views.format_ref(line.format), "produced_units": line.units,
         "available_units": max(stock_units["available"].get(line.format_id, 0), 0),
         "quarantine_units": max(stock_units["quarantine"].get(line.format_id, 0), 0)}
        for line in run.lines.all()
    ]
    data["available_units"] = sum(item["available_units"] for item in data["stock"])
    return data


def mill_lots_payload(runs):
    runs = list(runs)
    computed = bottling.balances(runs)
    warehouse = finished_goods.stocks([run.id for run in runs])
    return [mill_lot_payload(run, computed[run.id], warehouse) for run in runs]


def _mill_lots():
    return (BottlingRun.objects.filter(owner__isnull=True).select_related(*bottling_views.RUN_RELATED)
            .prefetch_related(*bottling_views.RUN_PREFETCH).order_by("-performed_at", "-id"))


class MillLotsView(APIView):
    """GET (STAFF, ``?open=1``, ``?run_id=``), POST (``labels.write``): a lot of the mill."""

    permission_classes = [capability("labels.write")]

    def get(self, request):
        try:
            queryset = _mill_lots()
            run_id = _id_param(request, "run_id")
            if run_id is not None:
                queryset = queryset.filter(pk=run_id)
            if _flag(request, "open"):
                with_stock = [run_id for run_id, units in finished_goods.stocks(queryset.filter(reversed_at__isnull=True)
                                                                                .values_list("id", flat=True)).items()
                              if sum(units["available"].values()) + sum(units["quarantine"].values()) > 0]
                queryset = queryset.filter(pk__in=with_stock)
        except LabelError as exc:
            return _error(exc)
        return _paginate(self, request, queryset, mill_lots_payload)

    @idempotent(projection=bottling_views.without_personal)
    def post(self, request):
        data = _body(request)
        try:
            run, warnings = bottling.record_mill_run(
                tank_id=data.get("tank_id"), bulk_kg=data.get("bulk_kg"), lines=data.get("lines"),
                performed_at=bottling_views.parse_moment(data.get("performed_at")), category=data.get("category"),
                labelled=data.get("labelled"), best_before=data.get("best_before"), harvest_campaign=data.get("harvest_campaign"),
                origin_code=data.get("origin_code"), notes=data.get("notes"), reason=data.get("reason"),
                acknowledge=bottling_views._acknowledge(data), actor=request.user,
            )
        except ERRORS as exc:
            return _error(exc)
        run = _mill_lots().get(pk=run.pk)
        return Response({"run": mill_lots_payload([run])[0], "lot_code": run.lot_code, "warnings": warnings},
                        status=status.HTTP_201_CREATED)


class StockView(APIView):
    """GET (STAFF, ``?article_id=&format_id=``): the stock of the mill's packaged oil per lot and
    format, the lots with units (available or in quarantine) only, oldest TMC first."""

    permission_classes = [roles_required(*STAFF)]

    def get(self, request):
        try:
            format_id = _id_param(request, "format_id")
            article_id = _id_param(request, "article_id")
        except LabelError as exc:
            return _error(exc)
        article = None
        if article_id is not None:
            article = ProductArticle.objects.filter(pk=article_id).first()
            if article is None:
                return _error(LabelError(400, "invalid_parameter", "Articolo non trovato.", field="article_id"))
            format_id = article.format_id
        runs = list(BottlingRun.objects.filter(owner__isnull=True, reversed_at__isnull=True).prefetch_related("lines__format")
                    .order_by("best_before", "performed_at", "id"))
        if article is not None:
            runs = [run for run in runs if run.category == article.category]
        warehouse = finished_goods.stocks([run.id for run in runs])
        rows = []
        for run in runs:
            for line in run.lines.all():
                if format_id is not None and line.format_id != format_id:
                    continue
                units = max(warehouse[run.id]["available"].get(line.format_id, 0), 0)
                quarantine = max(warehouse[run.id]["quarantine"].get(line.format_id, 0), 0)
                if not units and not quarantine:
                    continue
                rows.append({
                    "run_id": run.id, "lot_code": run.lot_code, "category": run.category, "labelled": run.labelled or run.labelled_at is not None,
                    "best_before": run.best_before.isoformat() if run.best_before else None,
                    "harvest_campaign": run.harvest_campaign, "is_organic": run.is_organic, "certification": run.certification,
                    "format": bottling_views.format_ref(line.format), "available_units": units, "quarantine_units": quarantine,
                    "available_liters": text(finished_goods.liters_of(units, line.format.capacity_liters)),
                })
        return Response({"results": rows, "total_units": sum(row["available_units"] for row in rows)})


def movement_payload(movement):
    load = movement.tank_movement
    return {
        "id": movement.id,
        "run_id": movement.run_id,
        "lot_code": movement.run.lot_code,
        "format": bottling_views.format_ref(movement.format),
        "kind": movement.kind,
        "direction": movement.direction,
        "units": movement.units,
        "liters": text(movement.liters),
        "occurred_at": _datetime(movement.occurred_at),
        "quarantine": movement.quarantine,
        "delivery_note": {"id": movement.delivery_note_id, "label": f"{movement.delivery_note.number}/{movement.delivery_note.year}"}
        if movement.delivery_note_id else None,
        "reverses_id": movement.reverses_id,
        "reversed": _reversed(movement),
        "tank": bottling_views.tank_ref(load.storage_tank) if load is not None else None,
        "kg": text(load.kg) if load is not None else None,
        "category_end": movement.category_end,
        "reason": movement.reason,
        "created_by": _username(movement.created_by),
        # wave H (WH-R): a return at the counter is reversed by its sale, never from here
        "retail_sale_id": movement.retail_sale_id,
        # domain fix M-2: the wholesale customer of a return (number only) and its transport document
        "counterparty": ({"id": movement.counterparty_id, "customer_number": movement.counterparty.customer_number}
                         if movement.counterparty_id else None),
        "document_number": movement.document_number,
        "document_date": movement.document_date.isoformat() if movement.document_date else None,
        "reversible": movement.kind in finished_goods.OFFICE_KINDS and movement.retail_sale_id is None and not _reversed(movement),
    }


def _reversed(movement):
    try:
        return movement.reversed_by is not None
    except FGM.DoesNotExist:
        return False


def _movements():
    return FGM.objects.select_related("run", "format", "delivery_note", "tank_movement__storage_tank", "created_by", "reversed_by",
                                      "counterparty")


class MovementsView(APIView):
    """GET (STAFF, ``?run_id=&kind=``), POST (``labels.write``): 201 ``{movement, warnings}``."""

    permission_classes = [capability("labels.write")]

    def get(self, request):
        try:
            queryset = _movements().order_by("-occurred_at", "-id")
            run_id = _id_param(request, "run_id")
            if run_id is not None:
                queryset = queryset.filter(run_id=run_id)
            kind = request.query_params.get("kind")
            if kind:
                queryset = queryset.filter(kind=kind)
        except LabelError as exc:
            return _error(exc)
        return _paginate(self, request, queryset, lambda page: [movement_payload(item) for item in page])

    @idempotent(projection=bottling_views.without_personal)
    def post(self, request):
        try:
            movement, warnings = finished_goods.record(_body(request), actor=request.user)
        except ERRORS as exc:
            return _error(exc)
        return Response({"movement": movement_payload(_movements().get(pk=movement.pk)), "warnings": warnings},
                        status=status.HTTP_201_CREATED)


class MovementReverseView(APIView):
    """POST ``{reason}`` (policy ``stock_adjustment_roles``): the reversal of a movement of the office."""

    permission_classes = [policy_roles("stock_adjustment_roles")]

    @idempotent(projection=bottling_views.without_personal)
    def post(self, request, pk):
        try:
            reversal = finished_goods.reverse_movement(pk, _body(request), actor=request.user)
        except ERRORS as exc:
            return _error(exc)
        return Response({"movement": movement_payload(_movements().get(pk=pk)),
                         "reversal": movement_payload(_movements().get(pk=reversal.pk))})


class SalesView(bottling_views.NoStoreMixin, APIView):
    """POST (``labels.write``): the DDT ``product_sale`` of packages of the mill's lots."""

    permission_classes = [capability("labels.write")]

    @idempotent(projection=bottling_views.without_personal)
    def post(self, request):
        data = _body(request)
        try:
            note, warnings = delivery_notes.issue_product_sale(
                customer=data.get("customer_id"), lines=data.get("lines"), issued_on=data.get("issued_on"),
                backdate_reason=data.get("backdate_reason"), reason=data.get("reason"), transport_by=data.get("transport_by"),
                carrier_name=data.get("carrier_name"), packages_count=data.get("packages_count"), notes=data.get("notes"),
                actor=request.user,
            )
        except ERRORS as exc:
            return _error(exc)
        note = bottling_views._note_queryset().get(pk=note.pk)
        return Response({"note": bottling_views.note_payload(note, detail=True), "warnings": warnings}, status=status.HTTP_201_CREATED)


urlpatterns = [
    path("admin-policy/labels/", section_view("labels").as_view(), name="admin-policy-labels"),
    path("labels/articles/", ArticlesView.as_view(), name="labels-articles"),
    path("labels/articles/<int:pk>/", ArticleDetailView.as_view(), name="labels-article-detail"),
    path("labels/articles/<int:pk>/organic-logo/", ArticleLogoView.as_view(), name="labels-article-organic-logo"),
    path("labels/lots/<int:pk>/label-data/", LotLabelDataView.as_view(), name="labels-lot-label-data"),
    path("labels/category-texts/", CategoryTextsView.as_view(), name="labels-category-texts"),
    path("labels/category-texts/<int:pk>/", CategoryTextDetailView.as_view(), name="labels-category-text-detail"),
    path("labels/origin-texts/", OriginTextsView.as_view(), name="labels-origin-texts"),
    path("labels/origin-texts/<int:pk>/", OriginTextDetailView.as_view(), name="labels-origin-text-detail"),
    path("labels/templates/", TemplatesView.as_view(), name="labels-templates"),
    path("labels/templates/<int:pk>/", TemplateDetailView.as_view(), name="labels-template-detail"),
    path("labels/legibility/", LegibilityView.as_view(), name="labels-legibility"),
    path("labels/tmc-proposal/", TmcProposalView.as_view(), name="labels-tmc-proposal"),
    path("labels/preview/", PreviewView.as_view(), name="labels-preview"),
    path("labels/prints/", PrintsView.as_view(), name="labels-prints"),
    path("labels/prints/<int:pk>/", PrintDetailView.as_view(), name="labels-print-detail"),
    path("labels/prints/<int:pk>/pdf/", PrintPdfView.as_view(), name="labels-print-pdf"),
    path("finished-goods/lots/", MillLotsView.as_view(), name="finished-goods-lots"),
    path("finished-goods/stock/", StockView.as_view(), name="finished-goods-stock"),
    path("finished-goods/movements/", MovementsView.as_view(), name="finished-goods-movements"),
    path("finished-goods/movements/<int:pk>/reverse/", MovementReverseView.as_view(), name="finished-goods-movement-reverse"),
    path("finished-goods/sales/", SalesView.as_view(), name="finished-goods-sales"),
]
