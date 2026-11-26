"""WG-S, the spreading of the vegetation water and of the wet pomace (docs/specs/parere-ondata-g.md
§2.3, §2.5-§2.6; L. 574/1996): included by views/pomace.py (the module of FEATURE_URL_MODULES),
paths under /api/v1/. Permissions are declarative: ``capability("spreading.write")`` (STAFF) for
reads and writes, the void of an event and the revocation of an ordinance also
``policy_roles("stock_adjustment_roles")``; the policy section ``admin-policy/spreading/`` GET
(STAFF), PATCH (ADMINS, ``spreading.policy``). The cadastre and the holders of the plots are
personal data: STAFF only, never in the audit or events.

- ``spreading/status/`` GET: ``enabled`` (a region with a rule set), the rule set, the plant
  cycle, the limits per material, the days of notice and of storage, the mayors' ordinances in
  force today (``ordinances``);
- ``spreading/rule-sets/`` GET: every versioned rule set (for the policy panel);
- ``spreading/parcels/`` GET (``include_inactive``), POST; ``spreading/parcels/{id}/`` GET (with
  the usage of the year per material, ``ordinance_id`` and ``suspended_by``), PATCH;
- ``spreading/ordinances/`` GET (``comune_code``, ``include_revoked``), POST ``{comune_code,
  reference, issued_on, valid_from, valid_to?, suspended?, av_limit_m3_ha?,
  wet_pomace_limit_m3_ha?, notes?}`` → 201 (400 ``ordinance_empty``); ``.../{id}/revoke/`` POST
  ``{reason}`` (also ``stock_adjustment_roles``; 409 ``already_revoked``): the mayor's ordinance of
  L. 574/1996 art. 2 c. 2 that suspends the spreading or reduces the limit in a comune;
- ``spreading/notices/`` GET (paginated; ``status``, ``comune_code``), POST;
  ``spreading/notices/{id}/`` GET (with ``year_from``, ``year_to``: the spreading year it covers),
  PATCH (a draft); ``.../send/`` POST ``{sent_on?, protocol_number?, protocol_date?,
  acknowledge?}`` (without the technical report 409 ``confirmation_required {warnings}`` until
  ``acknowledge: ["technical_report_missing"]``); ``.../withdraw/`` POST ``{reason}``;
  ``.../report/`` POST (multipart ``report_file`` and the professional's fields), GET (download);
  ``.../pdf/`` POST (one print, ``no-store``);
- ``spreading/events/`` GET (paginated; ``parcel_id``, ``notice_id``, ``comune_code``,
  ``include_voided``), POST ``{spread_on?, parcel_id, material, m3, notice_id?, container_id?,
  pomace_movement_id?, transport_document?, vehicle_plate?, performed_by_text?, notes?,
  declared_no_vegetable_crops: true, declared_soil_suitable: true}`` → 201 ``{event, warnings}``;
  400 ``declaration_required {missing}``; 409 ``region_not_configured``, ``notice_missing`` (with
  ``reason: "outside_notice_year"``, ``year_from``, ``year_to`` when the plot's notice is of
  another spreading year), ``notice_too_recent``, ``spreading_limit_exceeded``, ``limit_missing``,
  ``parcel_excluded``, ``spreading_suspended``, ``stock_negative``;
  ``spreading/events/{id}/void/`` POST ``{reason}``; ``spreading/events/export/`` GET (CSV,
  ``comune_code`` or ``notice_id``).

Errors ``{detail, code, ...}``; m³ strings with 3 decimals, hectares with 4. The writes accept
``Idempotency-Key``.
"""

from django.http import HttpResponse
from django.urls import path
from django.utils import timezone
from rest_framework import status
from rest_framework.response import Response
from rest_framework.views import APIView

from ..idempotency import idempotent
from ..models import SpreadingEvent, SpreadingNotice, SpreadingOrdinance, SpreadingParcel
from ..permissions import capability, policy_roles
from ..services import spreading
from ..services.pomace import PomaceError, m3_text
from .archive import ProtectedFileView, no_store
from .policy_sections import section_view

WRITE = capability("spreading.write")
ADJUST = policy_roles("stock_adjustment_roles")
DEFAULT_PAGE_SIZE = 25
MAX_PAGE_SIZE = 200


def _error(exc):
    return Response(exc.as_dict(), status=exc.status)


def _iso(value):
    return timezone.localtime(value).isoformat() if value else None


def _day(value):
    return value.isoformat() if value else None


def _body(request):
    data = request.data
    if hasattr(data, "getlist"):
        return {key: data.get(key) for key in data.keys()}
    return data if isinstance(data, dict) else {}


def _int(request, name):
    value = request.query_params.get(name)
    if value in (None, ""):
        return None
    try:
        return int(value)
    except (TypeError, ValueError):
        raise PomaceError(400, "invalid_parameter", f"Parametro non valido: {name}.", field=name) from None


def _page(request, queryset, serialize):
    number = max(1, _int(request, "page") or 1)
    size = min(MAX_PAGE_SIZE, max(1, _int(request, "page_size") or DEFAULT_PAGE_SIZE))
    start = (number - 1) * size
    return {"count": queryset.count(), "page": number, "page_size": size,
            "results": [serialize(row) for row in queryset[start:start + size]]}


def _ha(value):
    return None if value is None else str(value)


# --- payloads -----------------------------------------------------------------------------------


def parcel_payload(parcel, *, usage=False):
    holder = parcel.holder
    data = {
        "id": parcel.id,
        "comune_code": parcel.comune_code,
        "section": parcel.section,
        "sheet": parcel.sheet,
        "parcel": parcel.parcel,
        "area_ha": _ha(parcel.area_ha),
        "utilized_area_ha": _ha(parcel.utilized_area_ha),
        "holder": {"id": holder.id, "customer_number": holder.customer_number, "full_name": holder.full_name} if holder else None,
        "holder_text": parcel.holder_text,
        "tenure": parcel.tenure,
        **{field: getattr(parcel, field) for field in SpreadingParcel.EXCLUSION_FIELDS},
        "exclusions": spreading.exclusions_of(parcel),
        "is_excluded": parcel.is_excluded,
        "exclusions_checked_on": _day(parcel.exclusions_checked_on),
        "check_stale": spreading.check_stale(parcel),
        "is_active": parcel.is_active,
        "notes": parcel.notes,
        "created_at": _iso(parcel.created_at),
    }
    if usage:
        data["usage"] = spreading.parcel_usage(parcel)
    return data


def plot_payload(plot):
    parcel = plot.parcel
    return {"id": plot.id, "parcel_id": parcel.id, "comune_code": parcel.comune_code, "section": parcel.section,
            "sheet": parcel.sheet, "parcel": parcel.parcel, "area_ha": _ha(parcel.area_ha), "material": plot.material,
            "planned_m3": m3_text(plot.planned_m3)}


def notice_payload(notice):
    plots = list(notice.plots.all())
    year_from, year_to = spreading.notice_year(notice)
    return {
        "id": notice.id,
        "comune_code": notice.comune_code,
        "recipient": notice.recipient,
        "rule_set": {"id": notice.rule_set_id, "name": notice.rule_set.name, "region": notice.rule_set.region},
        "year_start": _day(notice.year_start),
        # the days its events may fall on (S-1): beyond them a new notice is needed
        "year_from": _day(year_from),
        "year_to": _day(year_to),
        "period_from": _day(notice.period_from),
        "period_to": _day(notice.period_to),
        "form": notice.form,
        "status": notice.status,
        "sent_on": _day(notice.sent_on),
        "protocol_number": notice.protocol_number,
        "protocol_date": _day(notice.protocol_date),
        "professional_kind": notice.professional_kind,
        "professional_registration": notice.professional_registration,
        "report_date": _day(notice.report_date),
        "has_report": bool(notice.report_file_id),
        "notes": notice.notes,
        "plots": [plot_payload(plot) for plot in plots],
        "planned_m3": {material: m3_text(sum((plot.planned_m3 for plot in plots if plot.material == material), 0))
                       for material in spreading.MATERIALS},
        "warnings": spreading.notice_warnings(notice),
        "withdrawn_at": _iso(notice.withdrawn_at),
        "withdraw_reason": notice.withdraw_reason,
        "created_at": _iso(notice.created_at),
    }


def _notices():
    return SpreadingNotice.objects.select_related("rule_set").prefetch_related("plots__parcel")


def event_payload(event, *, warnings=None):
    parcel = event.parcel
    data = {
        "id": event.id,
        "spread_on": _day(event.spread_on),
        "parcel": {"id": parcel.id, "comune_code": parcel.comune_code, "section": parcel.section, "sheet": parcel.sheet,
                   "parcel": parcel.parcel, "area_ha": _ha(parcel.area_ha)},
        "notice": {"id": event.notice_id, "protocol_number": event.notice.protocol_number,
                   "sent_on": _day(event.notice.sent_on)},
        "material": event.material,
        "m3": m3_text(event.m3),
        "container": {"id": event.container_id, "code": event.container.code} if event.container_id else None,
        "water_movement_id": event.water_movement_id,
        "pomace_movement_id": event.pomace_movement_id,
        "transport_document": event.transport_document,
        "vehicle_plate": event.vehicle_plate,
        "performed_by_text": event.performed_by_text,
        "performed_by": event.performed_by.get_username() if event.performed_by_id else None,
        # S-4: art. 5 c) and e) declared on the day (null on the events recorded before)
        "declared_no_vegetable_crops": event.declared_no_vegetable_crops,
        "declared_soil_suitable": event.declared_soil_suitable,
        "notes": event.notes,
        "voided_at": _iso(event.voided_at),
        "void_reason": event.void_reason,
        "created_at": _iso(event.created_at),
    }
    if warnings is not None:
        data["warnings"] = warnings
    return data


def _events():
    return SpreadingEvent.objects.select_related("parcel", "notice", "container", "performed_by")


def _filtered_events(request):
    queryset = _events()
    parcel_id, notice_id = _int(request, "parcel_id"), _int(request, "notice_id")
    if parcel_id is not None:
        queryset = queryset.filter(parcel_id=parcel_id)
    if notice_id is not None:
        queryset = queryset.filter(notice_id=notice_id)
    comune = request.query_params.get("comune_code")
    if comune:
        queryset = queryset.filter(parcel__comune_code=comune)
    if (request.query_params.get("include_voided") or "true").lower() in ("0", "false"):
        queryset = queryset.filter(voided_at__isnull=True)
    return queryset


# --- views --------------------------------------------------------------------------------------


class StatusView(APIView):
    permission_classes = [WRITE]

    def get(self, request):
        return Response(spreading.status())


class RuleSetsView(APIView):
    permission_classes = [WRITE]

    def get(self, request):
        return Response(spreading.rule_sets())


class ParcelsView(APIView):
    permission_classes = [WRITE]

    def get(self, request):
        queryset = SpreadingParcel.objects.select_related("holder").order_by("comune_code", "sheet", "parcel", "id")
        if (request.query_params.get("include_inactive") or "false").lower() not in ("1", "true"):
            queryset = queryset.filter(is_active=True)
        # the cadastre and the holders: personal data, never cached
        return no_store(Response([parcel_payload(parcel) for parcel in queryset]))

    @idempotent(projection=("id", "is_active", "is_excluded"))
    def post(self, request):
        try:
            parcel = spreading.create_parcel(_body(request), actor=request.user)
        except PomaceError as exc:
            return _error(exc)
        return Response(parcel_payload(parcel, usage=True), status=status.HTTP_201_CREATED)


class ParcelDetailView(APIView):
    permission_classes = [WRITE]

    def get(self, request, pk):
        parcel = SpreadingParcel.objects.select_related("holder").filter(pk=pk).first()
        if parcel is None:
            return Response({"detail": "Terreno non trovato.", "code": "not_found"}, status=status.HTTP_404_NOT_FOUND)
        return no_store(Response(parcel_payload(parcel, usage=True)))

    @idempotent(projection=("id", "is_active", "is_excluded"))
    def patch(self, request, pk):
        try:
            parcel = spreading.update_parcel(pk, _body(request), actor=request.user)
        except PomaceError as exc:
            return _error(exc)
        return Response(parcel_payload(parcel, usage=True))


ORDINANCE_PROJECTION = ("id", "comune_code", "valid_from", "valid_to", "suspended", "revoked_at")


class OrdinancesView(APIView):
    """GET the mayors' ordinances (``comune_code``; ``include_revoked``, default true), newest first;
    POST one (services.spreading.create_ordinance)."""

    permission_classes = [WRITE]

    def get(self, request):
        queryset = SpreadingOrdinance.objects.order_by("-valid_from", "-id")
        comune = request.query_params.get("comune_code")
        if comune:
            queryset = queryset.filter(comune_code=comune)
        if (request.query_params.get("include_revoked") or "true").lower() in ("0", "false"):
            queryset = queryset.filter(revoked_at__isnull=True)
        return Response([spreading.ordinance_body(row) for row in queryset])

    @idempotent(projection=ORDINANCE_PROJECTION)
    def post(self, request):
        try:
            ordinance = spreading.create_ordinance(_body(request), actor=request.user)
        except PomaceError as exc:
            return _error(exc)
        return Response(spreading.ordinance_body(ordinance), status=status.HTTP_201_CREATED)


class OrdinanceRevokeView(APIView):
    """POST ``{reason}``: revoke an ordinance (STAFF with the policy's stock_adjustment_roles)."""

    permission_classes = [WRITE, ADJUST]

    @idempotent(projection=ORDINANCE_PROJECTION)
    def post(self, request, pk):
        try:
            ordinance = spreading.revoke_ordinance(pk, _body(request), actor=request.user)
        except PomaceError as exc:
            return _error(exc)
        return Response(spreading.ordinance_body(ordinance))


NOTICE_PROJECTION = ("id", "status", "form", "sent_on", "warnings")


class NoticesView(APIView):
    permission_classes = [WRITE]

    def get(self, request):
        queryset = _notices().order_by("-year_start", "comune_code", "-id")
        wanted = request.query_params.get("status")
        if wanted:
            queryset = queryset.filter(status=wanted)
        comune = request.query_params.get("comune_code")
        if comune:
            queryset = queryset.filter(comune_code=comune)
        try:
            return no_store(Response(_page(request, queryset, notice_payload)))
        except PomaceError as exc:
            return _error(exc)

    @idempotent(projection=NOTICE_PROJECTION)
    def post(self, request):
        try:
            notice = spreading.create_notice(_body(request), actor=request.user)
        except PomaceError as exc:
            return _error(exc)
        return Response(notice_payload(_notices().get(pk=notice.pk)), status=status.HTTP_201_CREATED)


class NoticeDetailView(APIView):
    permission_classes = [WRITE]

    def get(self, request, pk):
        notice = _notices().filter(pk=pk).first()
        if notice is None:
            return Response({"detail": "Comunicazione non trovata.", "code": "not_found"}, status=status.HTTP_404_NOT_FOUND)
        return Response(notice_payload(notice))

    @idempotent(projection=NOTICE_PROJECTION)
    def patch(self, request, pk):
        try:
            notice = spreading.update_notice(pk, _body(request), actor=request.user)
        except PomaceError as exc:
            return _error(exc)
        return Response(notice_payload(_notices().get(pk=notice.pk)))


class NoticeSendView(APIView):
    permission_classes = [WRITE]

    @idempotent(projection=NOTICE_PROJECTION)
    def post(self, request, pk):
        try:
            notice, warnings = spreading.send_notice(pk, _body(request), actor=request.user)
        except PomaceError as exc:
            return _error(exc)
        return Response({**notice_payload(_notices().get(pk=notice.pk)), "warnings": warnings})


class NoticeWithdrawView(APIView):
    permission_classes = [WRITE]

    @idempotent(projection=NOTICE_PROJECTION)
    def post(self, request, pk):
        try:
            notice = spreading.withdraw_notice(pk, _body(request), actor=request.user)
        except PomaceError as exc:
            return _error(exc)
        return Response(notice_payload(_notices().get(pk=notice.pk)))


class NoticeReportView(ProtectedFileView):
    """GET (STAFF: spreading.write) the technical report; POST (multipart) attaches it."""

    permission_classes = [WRITE]

    def get_file(self, request, pk=None, **kwargs):
        notice = SpreadingNotice.objects.select_related("report_file").filter(pk=pk).first()
        return notice.report_file if notice is not None else None

    @idempotent(projection=NOTICE_PROJECTION)
    def post(self, request, pk):
        try:
            notice = spreading.attach_report(pk, _body(request), request.FILES, actor=request.user)
        except PomaceError as exc:
            return _error(exc)
        return Response(notice_payload(_notices().get(pk=notice.pk)))


class NoticePdfView(APIView):
    """POST: the PDF of the notice to sign and send (never stored; audit ``spreading.notice_printed``)."""

    permission_classes = [WRITE]

    def post(self, request, pk):
        try:
            notice, document = spreading.print_notice(pk, actor=request.user)
        except PomaceError as exc:
            return _error(exc)
        response = HttpResponse(document, content_type="application/pdf")
        response["Content-Disposition"] = f'inline; filename="comunicazione-spandimento-{notice.pk}.pdf"'
        response["X-Content-Type-Options"] = "nosniff"
        return no_store(response)


class EventsView(APIView):
    permission_classes = [WRITE]

    def get(self, request):
        try:
            queryset = _filtered_events(request).order_by("-spread_on", "-id")
            return Response(_page(request, queryset, event_payload))
        except PomaceError as exc:
            return _error(exc)

    @idempotent(projection=("id", "spread_on", "material", "m3", "notice", "warnings"))
    def post(self, request):
        try:
            event, warnings = spreading.record_event(_body(request), actor=request.user)
        except PomaceError as exc:
            return _error(exc)
        return Response(event_payload(_events().get(pk=event.pk), warnings=warnings), status=status.HTTP_201_CREATED)


class EventVoidView(APIView):
    permission_classes = [WRITE, ADJUST]

    @idempotent(projection=("id", "voided_at"))
    def post(self, request, pk):
        try:
            event = spreading.void_event(pk, _body(request), actor=request.user)
        except PomaceError as exc:
            return _error(exc)
        return Response(event_payload(_events().get(pk=event.pk)))


class EventsExportView(APIView):
    """The register as CSV (``comune_code`` or ``notice_id``; the voided ones flagged)."""

    permission_classes = [WRITE]

    def get(self, request):
        try:
            queryset = _filtered_events(request)
        except PomaceError as exc:
            return _error(exc)
        content = spreading.export_csv(queryset, actor=request.user)
        response = HttpResponse(content, content_type="text/csv; charset=utf-8")
        response["Content-Disposition"] = f'attachment; filename="registro-spandimenti-{timezone.localdate().isoformat()}.csv"'
        return no_store(response)


urlpatterns = [
    path("admin-policy/spreading/", section_view("spreading").as_view(), name="admin-policy-spreading"),
    path("spreading/status/", StatusView.as_view(), name="spreading-status"),
    path("spreading/rule-sets/", RuleSetsView.as_view(), name="spreading-rule-sets"),
    path("spreading/parcels/", ParcelsView.as_view(), name="spreading-parcels"),
    path("spreading/parcels/<int:pk>/", ParcelDetailView.as_view(), name="spreading-parcel"),
    path("spreading/ordinances/", OrdinancesView.as_view(), name="spreading-ordinances"),
    path("spreading/ordinances/<int:pk>/revoke/", OrdinanceRevokeView.as_view(), name="spreading-ordinance-revoke"),
    path("spreading/notices/", NoticesView.as_view(), name="spreading-notices"),
    path("spreading/notices/<int:pk>/", NoticeDetailView.as_view(), name="spreading-notice"),
    path("spreading/notices/<int:pk>/send/", NoticeSendView.as_view(), name="spreading-notice-send"),
    path("spreading/notices/<int:pk>/withdraw/", NoticeWithdrawView.as_view(), name="spreading-notice-withdraw"),
    path("spreading/notices/<int:pk>/report/", NoticeReportView.as_view(), name="spreading-notice-report"),
    path("spreading/notices/<int:pk>/pdf/", NoticePdfView.as_view(), name="spreading-notice-pdf"),
    path("spreading/events/", EventsView.as_view(), name="spreading-events"),
    path("spreading/events/export/", EventsExportView.as_view(), name="spreading-events-export"),
    path("spreading/events/<int:pk>/void/", EventVoidView.as_view(), name="spreading-event-void"),
]
