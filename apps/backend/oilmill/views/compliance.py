"""ADM-1, customer position, self-use threshold and oil corrections
(docs/specs/amministrazione-sian-pacchetti.md §3.4).

Paths: /compliance/self-use/[export.csv], /customers/{id}/compliance/,
/weighings/{id}/customer-document/, /milling-batches/{id}/oil-corrections/,
/oil-corrections/[{id}/approve|reject|cancel/], /admin-policy/compliance/,
/compliance/campaigns/{id}/, /regulatory-thresholds/[{id}/].

Included by config/urls.py under /api/v1/ before the router (FEATURE_URL_MODULES): paths here
are relative to it and do not overlap those of another module. Permissions are declarative
(oilmill.permissions: ``roles_required``, ``policy_roles``); the rules stay in
services.compliance, whose refusals are ``{"detail", "code", **extra}`` with their status.
Everything here is for the office: names appear only in the "Autoconsumo" rows (the office's
own list), never a CF, CUAA or VAT number except the CUAA of the customer's own form.
"""

import csv
import io

from django.db.models import Q
from django.http import HttpResponse
from django.shortcuts import get_object_or_404
from django.urls import path
from django.utils import timezone
from rest_framework import status
from rest_framework.response import Response
from rest_framework.views import APIView

from ..idempotency import idempotent
from ..models import Campaign, Customer, OilCorrection
from ..pagination import StandardPagination
from ..permissions import (
    ADMIN,
    ADMINS,
    INTAKE,
    STAFF,
    SUPERUSER,
    policy_role_set,
    policy_roles,
    roles_required,
    user_role,
)
from ..preconditions import expected_version, with_etag
from ..services import compliance as service
from ..services import stock, thresholds
from ..spreadsheet import number_cell, text_cell

CORRECTION_PROJECTION = ("applied", "correction_id", "status")
DOCUMENT_PROJECTION = ("weighing_id", "version", "changed")
CSV_HEADER = (
    "Numero cliente", "Cliente", "Clienti con lo stesso CUAA", "Gruppo CUAA", "Destinazione", "Fascicolo", "Caricato kg", "Altrove kg",
    "Previsione kg", "Totale kg", "Soglia kg", "Residuo kg", "Stato", "Codici",
)
STATUS_LABELS = {"green": "verde", "yellow": "giallo", "red": "rosso"}


# the refusals of the service, and of the stock hook a correction calls (409 stock_negative)
REFUSALS = (service.ComplianceError, stock.StockError)


def _error(exc):
    return Response(exc.as_dict(), status=exc.status)


def _missing_threshold(exc):
    return Response({"detail": str(exc), "code": "threshold_missing", "threshold": exc.code}, status=status.HTTP_409_CONFLICT)


def _campaign_param(request):
    raw = (request.query_params.get("campaign") or "").strip()
    if not raw:
        return None
    campaign = Campaign.objects.filter(pk=int(raw)).first() if raw.isdigit() else None
    if campaign is None:
        raise service.ComplianceError(400, "invalid_filters", "Campagna non trovata.", errors={"campaign": "Campagna non trovata."})
    return campaign


# --- the "Autoconsumo" view -------------------------------------------------------------------


class SelfUsePagination(StandardPagination):
    """The rows of the view are computed together (one evaluation per request): a page as large as
    a campaign's customers, so the page reads them in one request instead of re-evaluating them
    page after page while the data moves."""

    max_page_size = 5000


class SelfUseView(APIView):
    """GET ``?campaign=&status=green|yellow|red&fascicolo=&destination=&q=&ordering=&page=``:
    one row per customer of the campaign (paginated, ``page_size`` up to 5000), the campaign, the
    counts per status (before the status filter) and the threshold. Constant queries."""

    permission_classes = [roles_required(*STAFF)]

    def get(self, request):
        try:
            filters = service.self_use_filters(request.query_params)
            ctx, unfiltered, positions = service.self_use_positions(filters)
        except service.ComplianceError as exc:
            return _error(exc)
        except thresholds.ThresholdMissing as exc:
            return _missing_threshold(exc)
        paginator = SelfUsePagination()
        page = paginator.paginate_queryset(positions, request, view=self)
        response = paginator.get_paginated_response([service.self_use_row(position) for position in page])
        stats = {key: 0 for key in service.STATUSES}
        for position in unfiltered:
            stats[position.status] += 1
        response.data.update({
            "campaign": service.campaign_body(ctx.campaign, ctx.current),
            "campaigns": service.campaigns_body(ctx),
            "threshold_kg": str(ctx.threshold_kg),
            "legal_threshold_kg": str(ctx.legal_kg),
            "prewarning_kg": str(ctx.prewarning_kg),
            "monthly_reg_max_kg": service._kg_text(ctx.monthly_kg),
            "stats": stats,
        })
        return response


_csv_text = text_cell  # the one rule of the exports (oilmill.spreadsheet)
_csv_kg = number_cell


class SelfUseExportView(APIView):
    """GET, the same filters: a CSV (";" separator, decimal comma, UTF-8 BOM) with the columns
    of the view, never a CF or a CUAA; audit ``compliance.exported {filters, rows}``."""

    permission_classes = [roles_required(*STAFF)]

    def get(self, request):
        try:
            filters = service.self_use_filters(request.query_params)
            ctx, _unfiltered, positions = service.self_use_positions(filters)
        except service.ComplianceError as exc:
            return _error(exc)
        except thresholds.ThresholdMissing as exc:
            return _missing_threshold(exc)
        buffer = io.StringIO()
        writer = csv.writer(buffer, delimiter=";", lineterminator="\r\n")
        writer.writerow(CSV_HEADER)
        for position in positions:
            writer.writerow([
                _csv_text(position.customer_number),
                _csv_text(position.display_name),
                position.group_size,
                # A12: the group's totals repeat on every member; the group is named by its first
                # member's customer number (never the CUAA)
                _csv_text(position.group_key),
                position.oil_destination,
                position.fascicolo_status,
                _csv_kg(position.loaded_kg),
                _csv_kg(position.external_kg),
                _csv_kg(position.forecast_kg),
                _csv_kg(position.total_kg),
                _csv_kg(position.threshold_kg),
                _csv_kg(position.residual_kg),
                STATUS_LABELS[position.status],
                " ".join(code["code"] for code in position.codes),
            ])
        service.export_audit(filters, len(positions), actor=request.user)
        response = HttpResponse("﻿" + buffer.getvalue(), content_type="text/csv; charset=utf-8")
        label = ctx.campaign.label.replace("/", "-")
        response["Content-Disposition"] = f'attachment; filename="autoconsumo-{label}.csv"'
        response["Cache-Control"] = "no-store"
        return response


# --- the customer's profile -------------------------------------------------------------------


class CustomerComplianceView(APIView):
    """GET and PATCH ``?campaign=`` (default: the current one): the profile of the campaign,
    the customer's CUAA, the evaluation and the sources of the thresholds. PATCH
    ``{oil_destination, fascicolo_status, fascicolo_checked_on, external_oil_kg,
    forecast_yield_percent, notes, cuaa}`` (any of them; the profile is created when missing):
    400 ``invalid_profile``; ``warnings`` (``forecast_below_history``)."""

    permission_classes = [roles_required(*STAFF)]

    def get(self, request, pk):
        customer = get_object_or_404(Customer, pk=pk)
        try:
            return Response(service.customer_compliance(customer, campaign=_campaign_param(request)))
        except service.ComplianceError as exc:
            return _error(exc)
        except thresholds.ThresholdMissing as exc:
            return _missing_threshold(exc)

    def patch(self, request, pk):
        get_object_or_404(Customer, pk=pk)
        try:
            campaign = _campaign_param(request)
            customer, warnings = service.update_profile(pk, request.data, campaign=campaign, actor=request.user)
            return Response(service.customer_compliance(customer, campaign=campaign, warnings=warnings))
        except service.ComplianceError as exc:
            return _error(exc)
        except thresholds.ThresholdMissing as exc:
            return _missing_threshold(exc)


# --- the customer's transport document on a weighing ---------------------------------------------


class WeighingCustomerDocumentView(APIView):
    """PUT ``{number, date}`` (both empty: none). Optional ``If-Match`` (412) and
    ``Idempotency-Key``. 400 ``invalid_document``; 403 ``weighing_validated`` (intake after the
    validation); 409 ``partita_milling`` (the office after the milling started)."""

    permission_classes = [roles_required(*INTAKE)]

    @idempotent(projection=DOCUMENT_PROJECTION)
    def put(self, request, pk):
        from ..models import Weighing

        get_object_or_404(Weighing, pk=pk)
        try:
            weighing, changed, warnings = service.update_customer_document(pk, request.data, actor=request.user,
                                                                           expected_version=expected_version(request))
        except service.ComplianceError as exc:
            return _error(exc)
        return with_etag(Response(service.customer_document_body(weighing, changed=changed, warnings=warnings)), weighing)


# --- oil corrections ----------------------------------------------------------------------------


def _correction_context(request):
    role = user_role(request.user)
    return {"user": request.user, "role": role, "policy_roles": policy_role_set("oil_correction_roles")}


def _correction_queryset():
    return OilCorrection.objects.select_related("batch__ticket__customer", "decided_by")


def _correction(correction_id, request):
    correction = _correction_queryset().get(pk=correction_id)
    return service.correction_body(correction, **_correction_context(request))


class BatchOilCorrectionsView(APIView):
    """POST ``{oil_kg | oil_liters, reason}``: 201 ``{correction, applied, warnings}``. Above the
    four-eyes threshold the correction waits for a second user (``applied: false``)."""

    permission_classes = [policy_roles("oil_correction_roles")]

    @idempotent(projection=lambda data: {"applied": data.get("applied"), "correction_id": (data.get("correction") or {}).get("id"),
                                         "status": (data.get("correction") or {}).get("status")})
    def post(self, request, pk):
        try:
            correction, applied, warnings = service.request_correction(pk, request.data, actor=request.user)
        except REFUSALS as exc:  # a stock refusal rolled everything back
            return _error(exc)
        return Response({"correction": _correction(correction.id, request), "applied": applied, "warnings": warnings},
                        status=status.HTTP_201_CREATED)


class OilCorrectionListView(APIView):
    """GET ``?status=&batch_id=&ticket_id=`` (STAFF), newest first, paginated."""

    permission_classes = [roles_required(*STAFF)]

    def get(self, request):
        queryset = _correction_queryset()
        errors = {}
        state = (request.query_params.get("status") or "").strip()
        if state:
            if state not in dict(OilCorrection.STATUS_CHOICES):
                errors["status"] = "Stato non valido."
            queryset = queryset.filter(status=state)
        for name, lookup in (("batch_id", "batch_id"), ("ticket_id", "batch__ticket_id")):
            raw = (request.query_params.get(name) or "").strip()
            if raw:
                if not raw.isdigit():
                    errors[name] = "Serve un id."
                    continue
                queryset = queryset.filter(Q(**{lookup: int(raw)}))
        if errors:
            return Response({"detail": "Filtri non validi.", "code": "invalid_filters", "errors": errors},
                            status=status.HTTP_400_BAD_REQUEST)
        paginator = StandardPagination()
        page = paginator.paginate_queryset(queryset.order_by("-requested_at", "-id"), request, view=self)
        context = _correction_context(request)
        return paginator.get_paginated_response([service.correction_body(item, **context) for item in page])


class OilCorrectionApproveView(APIView):
    permission_classes = [policy_roles("oil_correction_roles")]

    @idempotent(projection=CORRECTION_PROJECTION)
    def post(self, request, pk):
        try:
            correction, warnings = service.approve_correction(pk, actor=request.user)
        except REFUSALS as exc:
            return _error(exc)
        return Response({"correction": _correction(correction.id, request), "applied": True, "warnings": warnings,
                         "correction_id": correction.id, "status": correction.status})


class OilCorrectionRejectView(APIView):
    permission_classes = [policy_roles("oil_correction_roles")]

    @idempotent(projection=CORRECTION_PROJECTION)
    def post(self, request, pk):
        try:
            correction = service.reject_correction(pk, request.data, actor=request.user)
        except service.ComplianceError as exc:
            return _error(exc)
        return Response({"correction": _correction(correction.id, request), "applied": False,
                         "correction_id": correction.id, "status": correction.status})


class OilCorrectionCancelView(APIView):
    """The requester, or an administrator (403 ``not_requester`` otherwise)."""

    permission_classes = [roles_required(*STAFF)]

    @idempotent(projection=CORRECTION_PROJECTION)
    def post(self, request, pk):
        try:
            correction = service.cancel_correction(pk, request.data, actor=request.user)
        except service.ComplianceError as exc:
            return _error(exc)
        return Response({"correction": _correction(correction.id, request), "applied": False,
                         "correction_id": correction.id, "status": correction.status})


# --- the policy, the campaign's yield, the legal thresholds ------------------------------------------


class CompliancePolicyView(APIView):
    """GET (STAFF) and PATCH (ADMINS) of the ``compliance`` section of the AdminPolicy: 400
    ``invalid_policy`` (also a field of another section), ``cap_above_legal``; ``warnings``
    (``forecast_below_history``); audit ``policy.changed``."""

    permission_classes = [roles_required(*ADMINS, read=STAFF)]

    def get(self, request):
        try:
            return Response(service.policy_body())
        except thresholds.ThresholdMissing as exc:
            return _missing_threshold(exc)

    def patch(self, request):
        try:
            policy, warnings = service.update_policy(request.data, actor=request.user)
            return Response({**service.policy_body(policy), "warnings": warnings})
        except service.ComplianceError as exc:
            return _error(exc)
        except thresholds.ThresholdMissing as exc:
            return _missing_threshold(exc)


class ComplianceCampaignView(APIView):
    """PATCH ``{forecast_yield_percent}`` (null: none) of a campaign (ADMINS)."""

    permission_classes = [roles_required(*ADMINS)]

    def patch(self, request, pk):
        try:
            campaign, warnings = service.update_campaign_yield(pk, request.data, actor=request.user)
        except service.ComplianceError as exc:
            return _error(exc)
        return Response({**service.campaign_body(campaign, Campaign.current()), "warnings": warnings})


class RegulatoryThresholdListView(APIView):
    """GET (ADMINS): every version with its source and validity (``in_force``: the one applied
    today). POST (ADMINS, domain review A12): a new dated version, a past ``valid_from`` only with
    a ``reason``; audit ``threshold.changed``. The PATCH of a version stays the superuser's."""

    permission_classes = [roles_required(*ADMINS)]

    def get(self, request):
        return Response({"results": service.thresholds_body(), "today": timezone.localdate().isoformat()})

    def post(self, request):
        try:
            row = service.create_threshold(request.data, actor=request.user)
        except service.ComplianceError as exc:
            return _error(exc)
        return Response(service.threshold_body(row), status=status.HTTP_201_CREATED)


class RegulatoryThresholdDetailView(APIView):
    """PATCH (superuser): ``value`` only while not in force yet (409 ``threshold_in_force``),
    ``source_title``, ``source_url``, ``notes`` always."""

    permission_classes = [roles_required(SUPERUSER, read=(ADMIN,))]

    def get(self, request, pk):
        from ..models import RegulatoryThreshold

        return Response(service.threshold_body(get_object_or_404(RegulatoryThreshold, pk=pk)))

    def patch(self, request, pk):
        try:
            row = service.update_threshold(pk, request.data, actor=request.user)
        except service.ComplianceError as exc:
            return _error(exc)
        return Response(service.threshold_body(row))


urlpatterns = [
    path("compliance/self-use/", SelfUseView.as_view(), name="compliance-self-use"),
    path("compliance/self-use/export.csv", SelfUseExportView.as_view(), name="compliance-self-use-export"),
    path("compliance/campaigns/<int:pk>/", ComplianceCampaignView.as_view(), name="compliance-campaign"),
    path("customers/<int:pk>/compliance/", CustomerComplianceView.as_view(), name="customer-compliance"),
    path("weighings/<int:pk>/customer-document/", WeighingCustomerDocumentView.as_view(), name="weighing-customer-document"),
    path("milling-batches/<int:pk>/oil-corrections/", BatchOilCorrectionsView.as_view(), name="batch-oil-corrections"),
    path("oil-corrections/", OilCorrectionListView.as_view(), name="oil-correction-list"),
    path("oil-corrections/<int:pk>/approve/", OilCorrectionApproveView.as_view(), name="oil-correction-approve"),
    path("oil-corrections/<int:pk>/reject/", OilCorrectionRejectView.as_view(), name="oil-correction-reject"),
    path("oil-corrections/<int:pk>/cancel/", OilCorrectionCancelView.as_view(), name="oil-correction-cancel"),
    path("admin-policy/compliance/", CompliancePolicyView.as_view(), name="admin-policy-compliance"),
    path("regulatory-thresholds/", RegulatoryThresholdListView.as_view(), name="regulatory-threshold-list"),
    path("regulatory-thresholds/<int:pk>/", RegulatoryThresholdDetailView.as_view(), name="regulatory-threshold-detail"),
]
