"""WG-Q, quality: laboratories and panels, samples, analyses and their certificates, the temperature
readings of the millings and the "a freddo", the processing lines, the quality view of the tanks
with their deadlines and sign (docs/specs/parere-ondata-g.md §1).

Included by config/urls.py under /api/v1/ before the router (FEATURE_URL_MODULES). Permissions are
declarative (oilmill.permissions): reads ``quality.read`` (STAFF), writes ``quality.write`` (STAFF),
the processing lines ``quality.policy`` (ADMINS, read STAFF), the probes ``device_required
("temperature")`` with ``Authorization: Device``. The logic is in services.quality,
services.quality_cold and services.quality_tanks. Errors ``{detail, code, ...}``: 400 validation,
404, 409 rules and confirmations. Decimals are strings at the decimals of their column; moments ISO
in Europe/Rome. Nothing here is edited after the fact but the shipping of a sample, the registries
and the lines: samples, analyses and readings are voided with a reason (PUT/PATCH/DELETE 405).

- ``admin-policy/quality/`` GET (STAFF), PATCH (ADMINS): the section ``quality`` (G0).
- ``processing-lines/`` GET, POST; ``processing-lines/{id}/`` GET, PATCH.
- ``quality/limits/?on=`` GET: the limits of table A in force on a day.
- ``quality/laboratories/`` GET (``?active=``), POST; ``quality/laboratories/{id}/`` GET, PATCH; the same
  for ``quality/panels/``.
- ``quality/samples/`` GET (filters of services.quality.samples, paginated), POST;
  ``quality/samples/{id}/`` GET, PATCH (shipping); ``quality/samples/{id}/void/`` POST ``{reason}``.
- ``quality/analyses/`` GET (filters, paginated), POST → ``{analysis, warnings}``;
  ``quality/analyses/preview/`` POST (the proposal of values not saved); ``quality/analyses/{id}/``
  GET; ``.../void/`` POST ``{reason}``; ``.../certificate/`` GET (the file: attachment, no-store) and
  POST (multipart ``file``).
- ``quality/millings/`` GET (``?cold_status=&ticket_id=&from=&to=``, paginated): the millings with
  their eligibility; ``quality/millings/{batch_id}/`` GET (with the readings);
  ``.../evaluate/`` POST: recomputed now.
- ``quality/temperature-readings/`` GET (filters), POST (by hand) → ``{reading, warnings}``;
  ``.../{id}/void/`` POST ``{reason}``; ``quality/temperature-readings/ingest/`` POST ``{readings:
  [...]}`` (the probes: 201 when something was created, else 200).
- ``quality/tanks/`` GET (``?tank_id=&due_state=overdue|soon&outdated=true``, paginated): the
  quality view of the tanks; ``quality/tanks/{id}/`` GET; ``quality/tanks/{id}/sign/`` POST: the
  sign printed now (PDF, ``no-store``), its content recorded.

The writes accept ``Idempotency-Key`` (bodies of ids, codes and values only are stored).
"""

from django.http import HttpResponse
from django.urls import path
from django.utils.http import content_disposition_header
from rest_framework import status
from rest_framework.response import Response
from rest_framework.views import APIView

from ..device_auth import DeviceTokenAuthentication
from ..idempotency import idempotent
from ..models import MillingBatch, OilAnalysis, OilSample, ProcessingLine, StorageTank
from ..pagination import StandardPagination
from ..permissions import STAFF, capability, device_required
from ..services import quality, quality_cold, quality_tanks
from ..services.quality_common import QualityError, parse_day
from .archive import ProtectedFileView, no_store
from .policy_sections import section_view

READ = capability("quality.read")
WRITE = capability("quality.write", read=STAFF)
LINES = capability("quality.policy", read=STAFF)
ID_PROJECTION = ("id", "code", "status", "voided")


def _error(exc):
    return Response(exc.as_dict(), status=exc.status)


def _body(request):
    return request.data if isinstance(request.data, dict) else {}


def _not_found(detail="Non trovato."):
    return Response({"detail": detail, "code": "not_found"}, status=status.HTTP_404_NOT_FOUND)


def _page(view, request, queryset, render):
    paginator = StandardPagination()
    page = paginator.paginate_queryset(queryset, request, view=view)
    return paginator.get_paginated_response(render(page))


def _projection(*keys):
    def project(data):
        inner = data.get("analysis") or data.get("reading") or data
        return {key: inner.get(key) for key in (*keys, "id") if key in inner}

    return project


# --- processing lines ----------------------------------------------------------------------------


class ProcessingLineListView(APIView):
    """GET (STAFF): the processing lines (``?active=``); POST (ADMINS): a new line."""

    permission_classes = [LINES]

    def get(self, request):
        try:
            items = list(quality_cold.lines(request.query_params))
        except QualityError as exc:
            return _error(exc)
        return Response([quality_cold.line_body(item) for item in items])

    @idempotent(projection=("id", "code", "extraction_system", "is_active"))
    def post(self, request):
        try:
            line = quality_cold.save_line(_body(request), actor=request.user)
        except QualityError as exc:
            return _error(exc)
        return Response(quality_cold.line_body(line), status=status.HTTP_201_CREATED)


class ProcessingLineDetailView(APIView):
    """GET (STAFF), PATCH (ADMINS): a processing line (never deleted: ``is_active``)."""

    permission_classes = [LINES]

    def get(self, request, pk):
        line = ProcessingLine.objects.filter(pk=pk).first()
        return _not_found("Linea non trovata.") if line is None else Response(quality_cold.line_body(line))

    @idempotent(projection=("id", "code", "extraction_system", "is_active"))
    def patch(self, request, pk):
        try:
            line = quality_cold.save_line(_body(request), actor=request.user, pk=pk)
        except QualityError as exc:
            return _error(exc)
        return Response(quality_cold.line_body(line))


# --- limits, laboratories and panels -------------------------------------------------------------


class LimitsView(APIView):
    """GET ``?on=`` (STAFF): the limits in force on a day (default today)."""

    permission_classes = [READ]

    def get(self, request):
        from django.utils import timezone

        try:
            day = parse_day(request.query_params.get("on"), "on", required=False, not_future=False, default=timezone.localdate())
        except QualityError as exc:
            return _error(exc)
        return Response({"on": day.isoformat(), "limits": quality.limits_body(day)})


def _registry_views(kind, model, save, body, items):
    class ListView(APIView):
        permission_classes = [WRITE]

        def get(self, request):
            try:
                rows = list(items(request.query_params))
            except QualityError as exc:
                return _error(exc)
            return Response([body(row) for row in rows])

        @idempotent(projection=("id", "is_active", "state"))
        def post(self, request):
            try:
                row = save(_body(request), actor=request.user)
            except QualityError as exc:
                return _error(exc)
            return Response(body(row), status=status.HTTP_201_CREATED)

    class DetailView(APIView):
        permission_classes = [WRITE]

        def get(self, request, pk):
            row = model.objects.filter(pk=pk).first()
            return _not_found() if row is None else Response(body(row))

        @idempotent(projection=("id", "is_active", "state"))
        def patch(self, request, pk):
            try:
                row = save(_body(request), actor=request.user, pk=pk)
            except QualityError as exc:
                return _error(exc)
            return Response(body(row))

    ListView.__name__ = f"{kind}ListView"
    ListView.__doc__ = f"GET (STAFF, ``?active=``), POST (STAFF): the {kind.lower()}s."
    DetailView.__name__ = f"{kind}DetailView"
    DetailView.__doc__ = f"GET, PATCH (STAFF): one {kind.lower()} (never deleted: ``is_active``)."
    return ListView, DetailView


LaboratoryListView, LaboratoryDetailView = _registry_views(
    "Laboratory", quality.Laboratory, quality.save_laboratory, quality.laboratory_body, quality.laboratories)
PanelListView, PanelDetailView = _registry_views(
    "Panel", quality.TastingPanel, quality.save_panel, quality.panel_body, quality.panels)


# --- samples -------------------------------------------------------------------------------------


class SampleListView(APIView):
    """GET (STAFF, paginated): the samples; POST (STAFF): a new sample with its code."""

    permission_classes = [WRITE]

    def get(self, request):
        try:
            queryset = quality.samples(request.query_params)
        except QualityError as exc:
            return _error(exc)
        return _page(self, request, queryset, quality.sample_bodies)

    @idempotent(projection=ID_PROJECTION)
    def post(self, request):
        try:
            sample = quality.create_sample(_body(request), actor=request.user)
        except QualityError as exc:
            return _error(exc)
        return Response(quality.sample_bodies([_sample(sample.pk)])[0], status=status.HTTP_201_CREATED)


def _sample(pk):
    return OilSample.objects.select_related(*quality.SAMPLE_RELATED).filter(pk=pk).first()


class SampleDetailView(APIView):
    """GET (STAFF): a sample with its analyses; PATCH (STAFF): its shipping fields."""

    permission_classes = [WRITE]

    def get(self, request, pk):
        sample = _sample(pk)
        return _not_found("Campione non trovato.") if sample is None else Response(quality.sample_bodies([sample])[0])

    @idempotent(projection=ID_PROJECTION)
    def patch(self, request, pk):
        try:
            sample = quality.update_sample(pk, _body(request), actor=request.user)
        except QualityError as exc:
            return _error(exc)
        return Response(quality.sample_bodies([_sample(sample.pk)])[0])


class SampleVoidView(APIView):
    """POST ``{reason}`` (STAFF): the sample voided (409 ``sample_has_analyses``)."""

    permission_classes = [WRITE]

    @idempotent(projection=ID_PROJECTION)
    def post(self, request, pk):
        try:
            sample = quality.void_sample(pk, reason=_body(request).get("reason"), actor=request.user)
        except QualityError as exc:
            return _error(exc)
        return Response(quality.sample_bodies([_sample(sample.pk)])[0])


# --- analyses ------------------------------------------------------------------------------------


def _analysis(pk):
    return quality.analysis_queryset().filter(pk=pk).first()


class AnalysisListView(APIView):
    """GET (STAFF, paginated): the analyses; POST (STAFF): a new analysis with its proposal,
    ``{analysis, warnings}``."""

    permission_classes = [WRITE]

    def get(self, request):
        try:
            queryset = quality.analyses(request.query_params)
        except QualityError as exc:
            return _error(exc)
        return _page(self, request, queryset, quality.analysis_bodies)

    @idempotent(projection=_projection("proposed_category"))
    def post(self, request):
        try:
            analysis, warnings = quality.create_analysis(_body(request), actor=request.user)
        except QualityError as exc:
            return _error(exc)
        return Response({"analysis": quality.analysis_bodies([_analysis(analysis.pk)])[0], "warnings": warnings},
                        status=status.HTTP_201_CREATED)


class AnalysisPreviewView(APIView):
    """POST (STAFF): the proposal of the parameters of the body (not saved), with ``on``."""

    permission_classes = [WRITE]

    def post(self, request):
        try:
            return Response(quality.preview(_body(request)))
        except QualityError as exc:
            return _error(exc)


class AnalysisDetailView(APIView):
    """GET (STAFF): an analysis with its proposal explained."""

    permission_classes = [READ]

    def get(self, request, pk):
        analysis = _analysis(pk)
        return _not_found("Analisi non trovata.") if analysis is None else Response(quality.analysis_bodies([analysis])[0])


class AnalysisVoidView(APIView):
    """POST ``{reason}`` (STAFF): the analysis voided (409 ``analysis_in_use``)."""

    permission_classes = [WRITE]

    @idempotent(projection=ID_PROJECTION)
    def post(self, request, pk):
        try:
            analysis = quality.void_analysis(pk, reason=_body(request).get("reason"), actor=request.user)
        except QualityError as exc:
            return _error(exc)
        return Response(quality.analysis_bodies([_analysis(analysis.pk)])[0])


class AnalysisCertificateView(ProtectedFileView):
    """GET (STAFF): the certificate of an analysis (attachment, ``no-store``); POST (STAFF,
    multipart ``file``): attached once."""

    permission_classes = [WRITE]

    def get_file(self, request, pk):
        analysis = OilAnalysis.objects.select_related("certificate").filter(pk=pk).first()
        return analysis.certificate if analysis is not None and analysis.certificate_id else None

    def post(self, request, pk):
        try:
            analysis = quality.attach_certificate(pk, request.FILES.get("file"), actor=request.user)
        except QualityError as exc:
            return no_store(_error(exc))
        return no_store(Response(quality.analysis_bodies([_analysis(analysis.pk)])[0], status=status.HTTP_201_CREATED))


# --- millings and temperature readings -----------------------------------------------------------


def _batch(pk):
    return MillingBatch.objects.select_related("ticket", "ticket__customer", "line").filter(pk=pk).first()


class MillingListView(APIView):
    """GET (STAFF, paginated): the millings with their "a freddo" eligibility."""

    permission_classes = [READ]

    def get(self, request):
        try:
            queryset = quality_cold.millings(request.query_params)
        except QualityError as exc:
            return _error(exc)
        policy = quality_cold.AdminPolicy.get_current()
        return _page(self, request, queryset, lambda page: [quality_cold.batch_body(batch, policy=policy) for batch in page])


class MillingDetailView(APIView):
    """GET (STAFF): a milling with its eligibility and its readings."""

    permission_classes = [READ]

    def get(self, request, pk):
        batch = _batch(pk)
        if batch is None:
            return _not_found("Molitura non trovata.")
        readings = list(quality_cold.readings({"milling_batch_id": str(batch.pk)}))
        return Response(quality_cold.batch_body(batch, readings=readings))


class MillingEvaluateView(APIView):
    """POST (STAFF): the eligibility of a completed milling recomputed now (after the line's
    system or the declaration changed)."""

    permission_classes = [WRITE]

    def post(self, request, pk):
        if _batch(pk) is None:
            return _not_found("Molitura non trovata.")
        quality_cold.recompute(pk, actor=request.user, cause="requested")
        batch = _batch(pk)
        readings = list(quality_cold.readings({"milling_batch_id": str(batch.pk)}))
        return Response(quality_cold.batch_body(batch, readings=readings))


class ReadingListView(APIView):
    """GET (STAFF, paginated): the readings; POST (STAFF): a reading by hand, ``{reading,
    warnings}``."""

    permission_classes = [WRITE]

    def get(self, request):
        try:
            queryset = quality_cold.readings(request.query_params)
        except QualityError as exc:
            return _error(exc)
        return _page(self, request, queryset, lambda page: [quality_cold.reading_body(reading) for reading in page])

    @idempotent(projection=_projection("celsius", "milling_batch_id"))
    def post(self, request):
        try:
            reading, warnings = quality_cold.record_reading(_body(request), actor=request.user)
        except QualityError as exc:
            return _error(exc)
        return Response({"reading": quality_cold.reading_body(reading), "warnings": warnings}, status=status.HTTP_201_CREATED)


class ReadingVoidView(APIView):
    """POST ``{reason}`` (STAFF): the reading voided, its milling recomputed."""

    permission_classes = [WRITE]

    @idempotent(projection=("id", "voided"))
    def post(self, request, pk):
        try:
            reading = quality_cold.void_reading(pk, reason=_body(request).get("reason"), actor=request.user)
        except QualityError as exc:
            return _error(exc)
        return Response(quality_cold.reading_body(reading))


class ReadingIngestView(APIView):
    """POST ``{readings: [{source_ref, line, point, measured_at, celsius, probe_ref?,
    milling_batch_id?}]}`` from a probe (``Authorization: Device``, scope ``temperature``)."""

    authentication_classes = [DeviceTokenAuthentication]
    permission_classes = [device_required(quality_cold.TEMPERATURE_SCOPE)]

    def post(self, request):
        try:
            result = quality_cold.ingest(_body(request).get("readings"), actor=request.user)
        except QualityError as exc:
            return _error(exc)
        return Response(result, status=status.HTTP_201_CREATED if result["created"] else status.HTTP_200_OK)


# --- tanks ---------------------------------------------------------------------------------------


class TankQualityListView(APIView):
    """GET (STAFF, paginated): the quality view of the tanks."""

    permission_classes = [READ]

    def get(self, request):
        paginator = StandardPagination()
        try:
            items = quality_tanks.visible(quality_tanks.tanks(request.query_params))
            if quality_tanks.needs_all(request.query_params):
                # the deadlines and the signs filter on every view, then the page
                views = quality_tanks.tank_views(items, params=request.query_params)
                return paginator.get_paginated_response(paginator.paginate_queryset(views, request, view=self))
            page = paginator.paginate_queryset(items, request, view=self)
            return paginator.get_paginated_response(quality_tanks.tank_views(page))
        except QualityError as exc:
            return _error(exc)


class TankQualityDetailView(APIView):
    """GET (STAFF): the quality view of one tank."""

    permission_classes = [READ]

    def get(self, request, pk):
        tank = StorageTank.objects.filter(pk=pk).first()
        return _not_found("Botte non trovata.") if tank is None else Response(quality_tanks.tank_view(tank))


class TankSignView(APIView):
    """POST (STAFF): the tank's sign printed now (PDF, ``no-store``), its content recorded."""

    permission_classes = [WRITE]

    def post(self, request, pk):
        try:
            tank, document = quality_tanks.print_sign(pk, actor=request.user)
        except QualityError as exc:
            return _error(exc)
        response = HttpResponse(document, content_type="application/pdf")
        # the tank's code is free text: RFC 6266/5987 encoded (a quote, CR/LF or non-ASCII never break
        # the header)
        response["Content-Disposition"] = content_disposition_header(False, f"cartello-{tank.code.replace('/', '-')}.pdf")
        response["X-Content-Type-Options"] = "nosniff"
        return no_store(response)


urlpatterns = [
    path("admin-policy/quality/", section_view("quality").as_view(), name="admin-policy-quality"),
    path("processing-lines/", ProcessingLineListView.as_view(), name="processing-lines"),
    path("processing-lines/<int:pk>/", ProcessingLineDetailView.as_view(), name="processing-line-detail"),
    path("quality/limits/", LimitsView.as_view(), name="quality-limits"),
    path("quality/laboratories/", LaboratoryListView.as_view(), name="quality-laboratories"),
    path("quality/laboratories/<int:pk>/", LaboratoryDetailView.as_view(), name="quality-laboratory-detail"),
    path("quality/panels/", PanelListView.as_view(), name="quality-panels"),
    path("quality/panels/<int:pk>/", PanelDetailView.as_view(), name="quality-panel-detail"),
    path("quality/samples/", SampleListView.as_view(), name="quality-samples"),
    path("quality/samples/<int:pk>/", SampleDetailView.as_view(), name="quality-sample-detail"),
    path("quality/samples/<int:pk>/void/", SampleVoidView.as_view(), name="quality-sample-void"),
    path("quality/analyses/", AnalysisListView.as_view(), name="quality-analyses"),
    path("quality/analyses/preview/", AnalysisPreviewView.as_view(), name="quality-analysis-preview"),
    path("quality/analyses/<int:pk>/", AnalysisDetailView.as_view(), name="quality-analysis-detail"),
    path("quality/analyses/<int:pk>/void/", AnalysisVoidView.as_view(), name="quality-analysis-void"),
    path("quality/analyses/<int:pk>/certificate/", AnalysisCertificateView.as_view(), name="quality-analysis-certificate"),
    path("quality/millings/", MillingListView.as_view(), name="quality-millings"),
    path("quality/millings/<int:pk>/", MillingDetailView.as_view(), name="quality-milling-detail"),
    path("quality/millings/<int:pk>/evaluate/", MillingEvaluateView.as_view(), name="quality-milling-evaluate"),
    path("quality/temperature-readings/", ReadingListView.as_view(), name="quality-readings"),
    path("quality/temperature-readings/ingest/", ReadingIngestView.as_view(), name="quality-readings-ingest"),
    path("quality/temperature-readings/<int:pk>/void/", ReadingVoidView.as_view(), name="quality-reading-void"),
    path("quality/tanks/", TankQualityListView.as_view(), name="quality-tanks"),
    path("quality/tanks/<int:pk>/", TankQualityDetailView.as_view(), name="quality-tank-detail"),
    path("quality/tanks/<int:pk>/sign/", TankSignView.as_view(), name="quality-tank-sign"),
]
