"""The quality endpoints: processing lines, limits, laboratories, panels, samples, analyses and certificates,
the millings' "a freddo", the temperature readings (also from the probes), the tanks and their sign,
the retention report. Samples, analyses and readings are voided, never edited.
"""

from django.http import HttpResponse
from django.urls import path
from django.utils.http import content_disposition_header
from rest_framework import status
from rest_framework.response import Response
from rest_framework.views import APIView

from ..device_auth import DeviceTokenAuthentication
from ..errors import DomainError
from ..idempotency import idempotent
from ..models import MillingBatch, OilAnalysis, OilSample, ProcessingLine, StorageTank
from ..pagination import StandardPagination
from ..permissions import QUEUE_OPERATORS, STAFF, capability, device_required, has_role
from ..services import quality, quality_cold, quality_tanks, vegetation_water
from ..services.quality_common import parse_day
from .archive import ProtectedFileView, no_store
from .common import error_response, flag, paginate, request_body
from .policy_sections import section_view

READ = capability("quality.read")
WRITE = capability("quality.write", read=STAFF)
LINES = capability("quality.policy", read=STAFF)
ID_PROJECTION = ("id", "code", "status", "voided")


def _error(exc):
    return Response(exc.as_dict(), status=exc.status)


def _not_found(detail="Non trovato."):
    return error_response(detail, code="not_found", http_status=status.HTTP_404_NOT_FOUND)


def _projection(*keys):
    def project(data):
        inner = data.get("analysis") or data.get("reading") or data
        return {key: inner.get(key) for key in (*keys, "id") if key in inner}

    return project


# --- processing lines ----------------------------------------------------------------------------


class ProcessingLineListView(APIView):
    """GET (STAFF; the queue operators: id, code and name of the lines): the processing lines (``?active=``); POST
    (ADMINS): a new line."""

    permission_classes = [capability("quality.policy", read=QUEUE_OPERATORS)]

    def get(self, request):
        items = list(quality_cold.lines(request.query_params))
        if not has_role(request.user, *STAFF):
            return Response([{"id": item.id, "code": item.code, "name": item.name} for item in items])
        return Response([quality_cold.line_body(item) for item in items])

    @idempotent(projection=("id", "code", "extraction_system", "is_active"))
    def post(self, request):
        line = quality_cold.save_line(request_body(request), actor=request.user)
        return Response(quality_cold.line_body(line), status=status.HTTP_201_CREATED)


class ProcessingLineDetailView(APIView):
    """GET (STAFF), PATCH (ADMINS): a processing line (never deleted: ``is_active``)."""

    permission_classes = [LINES]

    def get(self, request, pk):
        line = ProcessingLine.objects.filter(pk=pk).first()
        return _not_found("Linea non trovata.") if line is None else Response(quality_cold.line_body(line))

    @idempotent(projection=("id", "code", "extraction_system", "is_active"))
    def patch(self, request, pk):
        line = quality_cold.save_line(request_body(request), actor=request.user, pk=pk)
        return Response(quality_cold.line_body(line))


# --- limits, laboratories and panels -------------------------------------------------------------


class LimitsView(APIView):
    """GET ``?on=`` (STAFF): the limits in force on a day (default today)."""

    permission_classes = [READ]

    def get(self, request):
        from django.utils import timezone

        day = parse_day(request.query_params.get("on"), "on", required=False, not_future=False, default=timezone.localdate())
        return Response({"on": day.isoformat(), "limits": quality.limits_body(day)})


def _registry_views(kind, model, save, body, items):
    class ListView(APIView):
        permission_classes = [WRITE]

        def get(self, request):
            rows = list(items(request.query_params))
            return Response([body(row) for row in rows])

        @idempotent(projection=("id", "is_active", "state"))
        def post(self, request):
            row = save(request_body(request), actor=request.user)
            return Response(body(row), status=status.HTTP_201_CREATED)

    class DetailView(APIView):
        permission_classes = [WRITE]

        def get(self, request, pk):
            row = model.objects.filter(pk=pk).first()
            return _not_found() if row is None else Response(body(row))

        @idempotent(projection=("id", "is_active", "state"))
        def patch(self, request, pk):
            row = save(request_body(request), actor=request.user, pk=pk)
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
        queryset = quality.samples(request.query_params)
        return paginate(self, request, queryset, quality.sample_bodies)

    @idempotent(projection=ID_PROJECTION)
    def post(self, request):
        sample = quality.create_sample(request_body(request), actor=request.user)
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
        sample = quality.update_sample(pk, request_body(request), actor=request.user)
        return Response(quality.sample_bodies([_sample(sample.pk)])[0])


class SampleVoidView(APIView):
    """POST ``{reason}`` (STAFF): the sample voided (409 ``sample_has_analyses``)."""

    permission_classes = [WRITE]

    @idempotent(projection=ID_PROJECTION)
    def post(self, request, pk):
        sample = quality.void_sample(pk, reason=request_body(request).get("reason"), actor=request.user)
        return Response(quality.sample_bodies([_sample(sample.pk)])[0])


# --- analyses ------------------------------------------------------------------------------------


def _analysis(pk):
    return quality.analysis_queryset().filter(pk=pk).first()


class AnalysisListView(APIView):
    """GET (STAFF, paginated): the analyses; POST (STAFF): a new analysis with its proposal,
    ``{analysis, warnings}``."""

    permission_classes = [WRITE]

    def get(self, request):
        queryset = quality.analyses(request.query_params)
        return paginate(self, request, queryset, quality.analysis_bodies)

    @idempotent(projection=_projection("proposed_category"))
    def post(self, request):
        analysis, warnings = quality.create_analysis(request_body(request), actor=request.user)
        return Response({"analysis": quality.analysis_bodies([_analysis(analysis.pk)])[0], "warnings": warnings},
                        status=status.HTTP_201_CREATED)


class AnalysisPreviewView(APIView):
    """POST (STAFF): the proposal of the parameters of the body (not saved), with ``on``."""

    permission_classes = [WRITE]

    def post(self, request):
        return Response(quality.preview(request_body(request)))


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
        analysis = quality.void_analysis(pk, reason=request_body(request).get("reason"), actor=request.user)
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
        except DomainError as exc:  # the archive's refusals too
            return no_store(_error(exc))
        return no_store(Response(quality.analysis_bodies([_analysis(analysis.pk)])[0], status=status.HTTP_201_CREATED))


# --- millings and temperature readings -----------------------------------------------------------


def _batch(pk):
    return MillingBatch.objects.select_related("ticket", "ticket__customer", "line").filter(pk=pk).first()


class MillingListView(APIView):
    """GET (STAFF, paginated): the millings with their "a freddo" eligibility; ``without_water_production``:
    the completed ones without their vegetation water."""

    permission_classes = [READ]

    def get(self, request):
        queryset = quality_cold.millings(request.query_params)
        if flag(request, "without_water_production"):
            queryset = vegetation_water.without_production(queryset)
        policy = quality_cold.AdminPolicy.get_current()
        return paginate(self, request, queryset, lambda page: [quality_cold.batch_body(batch, policy=policy) for batch in page])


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
        queryset = quality_cold.readings(request.query_params)
        return paginate(self, request, queryset, lambda page: [quality_cold.reading_body(reading) for reading in page])

    @idempotent(projection=_projection("celsius", "milling_batch_id"))
    def post(self, request):
        reading, warnings = quality_cold.record_reading(request_body(request), actor=request.user)
        return Response({"reading": quality_cold.reading_body(reading), "warnings": warnings}, status=status.HTTP_201_CREATED)


class ReadingVoidView(APIView):
    """POST ``{reason}`` (STAFF): the reading voided, its milling recomputed."""

    permission_classes = [WRITE]

    @idempotent(projection=("id", "voided"))
    def post(self, request, pk):
        reading = quality_cold.void_reading(pk, reason=request_body(request).get("reason"), actor=request.user)
        return Response(quality_cold.reading_body(reading))


class ReadingIngestView(APIView):
    """POST ``{readings: [{source_ref, line, point, measured_at, celsius, probe_ref?,
    milling_batch_id?}]}`` from a probe (``Authorization: Device``, scope ``temperature``)."""

    authentication_classes = [DeviceTokenAuthentication]
    permission_classes = [device_required(quality_cold.TEMPERATURE_SCOPE)]

    def post(self, request):
        result = quality_cold.ingest(request_body(request).get("readings"), actor=request.user)
        return Response(result, status=status.HTTP_201_CREATED if result["created"] else status.HTTP_200_OK)


# --- tanks ---------------------------------------------------------------------------------------


class TankQualityListView(APIView):
    """GET (STAFF, paginated): the quality view of the tanks."""

    permission_classes = [READ]

    def get(self, request):
        paginator = StandardPagination()
        items = quality_tanks.visible(quality_tanks.tanks(request.query_params))
        if quality_tanks.needs_all(request.query_params):
            # the deadlines and the signs filter on every view, then the page
            views = quality_tanks.tank_views(items, params=request.query_params)
            return paginator.get_paginated_response(paginator.paginate_queryset(views, request, view=self))
        page = paginator.paginate_queryset(items, request, view=self)
        return paginator.get_paginated_response(quality_tanks.tank_views(page))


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
        tank, document = quality_tanks.print_sign(pk, actor=request.user)
        response = HttpResponse(document, content_type="application/pdf")
        # the tank's code is free text: RFC 6266/5987 encoded (a quote, CR/LF or non-ASCII never break
        # the header)
        response["Content-Disposition"] = content_disposition_header(False, f"cartello-{tank.code.replace('/', '-')}.pdf")
        response["X-Content-Type-Options"] = "nosniff"
        return no_store(response)


class RetentionView(APIView):
    """GET (ADMINS): the quality documents past ``quality_document_retention_years`` (counts only)."""

    permission_classes = [capability("quality.policy")]

    def get(self, request):
        return Response(quality.retention_report())


urlpatterns = [
    path("admin-policy/quality/", section_view("quality").as_view(), name="admin-policy-quality"),
    path("quality/retention/", RetentionView.as_view(), name="quality-retention"),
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
