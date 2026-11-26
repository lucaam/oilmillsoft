"""WG-H, light HACCP: the registers and their entries, the non-conformities with their corrective
actions, the compliance documents and their expiries (docs/specs/parere-ondata-g.md §4; the rules
are in services.haccp).

Paths (under /api/v1/, before the router; FEATURE_URL_MODULES):
- ``haccp/registers/`` GET (STAFF): every register with how it is kept (``mode``: ``entries``,
  ``documents``, ``non_conformities``), its ``fields``, its activity and ``warnings``
  (``register_stale``, ``ko_without_nc``);
- ``haccp/registers/{id}/`` PATCH (``haccp.policy``, ADMINS): ``{is_active?,
  expected_frequency_days?, acknowledge?}``; 409 ``confirmation_required``
  (``obligation_deactivated``) when an obligation is switched off without ``acknowledge``;
- ``haccp/entries/`` GET (STAFF, paginated; ``register``, ``date_from``, ``date_to``, ``outcome``,
  ``non_conformity_id``, ``include_voided`` default true), POST (``haccp.write``, JSON or multipart
  with the file ``attachment`` and ``values`` as JSON text): 201 the entry with ``warnings`` and,
  for an outcome KO without a non-conformity, ``nc_proposal``;
- ``haccp/entries/{id}/`` GET; ``.../void/`` POST (``haccp.write``, ``{reason}``);
  ``.../attachment/`` GET (STAFF): the file, ``no-store``;
- ``haccp/non-conformities/`` GET (STAFF, paginated; ``status``, ``year``), POST (``haccp.write``);
- ``haccp/non-conformities/{id}/`` GET (with the forward ``traceability`` of its lots: the DDT and
  their recipients, H-04, and the ``history`` of its texts, H-2), PATCH (``haccp.write``, while
  open); ``.../close/`` POST (400 ``corrective_action_required``, H-02); ``.../verify/`` POST;
- ``haccp/documents/`` GET (STAFF; ``kind``, ``status``, ``include_voided`` and
  ``include_superseded`` default false): the documents but the training certificates, with
  ``training`` (their counts only); POST (``haccp.write``, JSON or multipart with ``file``;
  ``supersedes_id``: the older one becomes ``superseded``, H-1); ``.../{id}/void/`` POST (the ones
  it superseded back in force); ``.../{id}/file/`` GET;
- ``haccp/training/`` GET and POST, ``.../{id}/void/``, ``.../{id}/file/``: the training
  certificates, which name a person (``haccp.training``, ADMINS);
- ``haccp/temperatures/`` GET (STAFF, paginated; ``date_from``, ``date_to``, ``line_id``, ``point``,
  ``include_voided``): the millings' readings (WG-Q's), read only, with the "a freddo" limit;
- ``haccp/retention/`` GET (``haccp.policy``): what is past ``haccp_retention_years`` (counts only,
  nothing is deleted);
- ``admin-policy/haccp/`` GET (STAFF), PATCH (ADMINS): ``haccp_retention_years`` (5),
  ``haccp_expiry_warning_days`` (30), ``haccp_storage_min_celsius``, ``haccp_storage_max_celsius``.
Entries and documents are never edited or deleted (PUT, PATCH, DELETE: 405): they are voided.
Tablet, forklift, viewer and anonymous users get 403. Errors ``{detail, code, ...}``: 400
validation, 404, 409 rules. Decimals are strings, instants ISO in Europe/Rome.
"""

import json
from datetime import date, datetime, time, timedelta
from decimal import Decimal

from django.db.models import Prefetch
from django.urls import path
from django.utils import timezone
from rest_framework import status
from rest_framework.response import Response
from rest_framework.views import APIView

from ..models import (
    ComplianceDocument,
    HaccpEntry,
    HaccpRegisterType,
    MillingTemperatureReading,
    NonConformity,
    NonConformityVersion,
    QueueTicket,
)
from ..pagination import StandardPagination
from ..permissions import STAFF, capability, roles_required
from ..services import haccp
from ..services.haccp import HaccpError
from .archive import ProtectedFileView
from .policy_sections import section_view

# the fields of a multipart body that carry JSON (lists, objects, booleans)
JSON_FIELDS = frozenset({
    "values", "tank_ids", "lot_ids", "lot_codes", "ticket_ids", "ticket_numbers", "entry_ids",
    "open_non_conformity", "acknowledge",
})
FILE_FIELDS = frozenset({"attachment", "file"})
CENT = Decimal("0.01")


def _error(exc):
    return Response(exc.as_dict(), status=exc.status)


def _iso(value):
    return timezone.localtime(value).isoformat() if value else None


def _username(user):
    return user.get_username() if user is not None else None


def _body(request):
    """The body as a dict: JSON as it is; a multipart or form body with its JSON fields decoded."""
    data = request.data
    if hasattr(data, "getlist"):
        body = {}
        for key in data.keys():
            if key in FILE_FIELDS:
                continue
            value = data.get(key)
            if key in JSON_FIELDS and isinstance(value, str):
                try:
                    value = json.loads(value)
                except ValueError:
                    pass
            body[key] = value
        return body
    return data if isinstance(data, dict) else {}


def _upload(request, name):
    files = getattr(request, "FILES", None)
    return files.get(name) if files else None


def _flag(request, name, default=False):
    value = request.query_params.get(name)
    if value in (None, ""):
        return default
    return value.strip().lower() in {"1", "true", "yes", "on"}


def _int_param(request, name):
    value = request.query_params.get(name)
    if value in (None, ""):
        return None
    try:
        number = int(value)
    except (TypeError, ValueError):
        raise HaccpError(400, "invalid_parameter", f"Parametro non valido: {name}.", field=name) from None
    if number <= 0:
        raise HaccpError(400, "invalid_parameter", f"Parametro non valido: {name}.", field=name)
    return number


def _date_param(request, name):
    value = request.query_params.get(name)
    if value in (None, ""):
        return None
    try:
        return date.fromisoformat(value)
    except ValueError:
        raise HaccpError(400, "invalid_date", f"Data non valida (AAAA-MM-GG): {name}.", field=name) from None


def _day_start(day):
    return timezone.make_aware(datetime.combine(day, time.min))


def _paginate(view, request, queryset, serialize):
    paginator = StandardPagination()
    page = paginator.paginate_queryset(queryset, request, view=view)
    return paginator.get_paginated_response([serialize(row) for row in page])


def _file(protected):
    if protected is None:
        return None
    return {"id": protected.id, "filename": protected.filename, "content_type": protected.content_type,
            "size_bytes": protected.size_bytes}


def _tank(tank):
    return {"id": tank.id, "code": tank.code, "name": tank.name} if tank is not None else None


# --- registers -----------------------------------------------------------------------------------


def register_payload(register, activity):
    spec = haccp.spec_for(register.code)
    warnings = []
    if activity["stale"]:
        warnings.append(haccp.REGISTER_STALE)
    if activity["ko_without_nc"]:
        warnings.append(haccp.KO_WITHOUT_NC)
    return {
        "id": register.id,
        "code": register.code,
        "name": register.name,
        "obligation": register.obligation,
        "minimum_data": register.minimum_data,
        "legal_reference": register.legal_reference,
        "verified": register.verified,
        "is_active": register.is_active,
        "expected_frequency_days": register.expected_frequency_days,
        "position": register.position,
        "mode": spec["mode"],
        "document_kinds": list(spec["document_kinds"]),
        "fields": haccp.fields_payload(spec),
        "outcome_required": spec["outcome_required"],
        "area_required": spec["area_required"],
        "entries_count": activity["entries_count"],
        "last_entry_at": _iso(activity["last_entry_at"]),
        "ko_without_nc": activity["ko_without_nc"],
        "documents_count": activity["documents_count"],
        "non_conformities_open": activity["non_conformities_open"],
        "last_activity_at": _iso(activity["last_activity_at"]),
        "warnings": warnings,
    }


class RegistersView(APIView):
    """GET (STAFF): the registers of §4.2 in their order."""

    permission_classes = [roles_required(*STAFF)]

    def get(self, request):
        overview = haccp.registers_overview()
        return Response([register_payload(register, overview[register.id]) for register in HaccpRegisterType.objects.all()])


class RegisterDetailView(APIView):
    """GET (STAFF) a register; PATCH (ADMINS) its activation and frequency."""

    permission_classes = [capability("haccp.policy", read=STAFF)]

    def _payload(self, pk):
        register = HaccpRegisterType.objects.filter(pk=pk).first()
        if register is None:
            raise HaccpError(404, "not_found", "Registro non trovato.")
        return register_payload(register, haccp.registers_overview()[register.id])

    def get(self, request, pk):
        try:
            return Response(self._payload(pk))
        except HaccpError as exc:
            return _error(exc)

    def patch(self, request, pk):
        try:
            haccp.update_register(pk, _body(request), actor=request.user)
            return Response(self._payload(pk))
        except HaccpError as exc:
            return _error(exc)


# --- entries -------------------------------------------------------------------------------------


def _nc_brief(nc):
    if nc is None:
        return None
    return {"id": nc.id, "year": nc.year, "number": nc.number, "status": nc.status}


def entry_payload(entry, *, warnings=None, proposal=None):
    register = entry.register_type
    data = {
        "id": entry.id,
        "register_id": register.id,
        "register_code": register.code,
        "register_name": register.name,
        "occurred_at": _iso(entry.occurred_at),
        "area": entry.area,
        "tank": _tank(entry.tank),
        "values": entry.values or {},
        "outcome": entry.outcome,
        "operator_username": _username(entry.operator),
        "operator_text": entry.operator_text,
        "notes": entry.notes,
        "attachment": _file(entry.attachment),
        "non_conformity": _nc_brief(entry.non_conformity),
        "created_by": _username(entry.created_by),
        "created_at": _iso(entry.created_at),
        "voided_at": _iso(entry.voided_at),
        "voided_by": _username(entry.voided_by),
        "void_reason": entry.void_reason,
        "ko_without_nc": entry.outcome == HaccpEntry.OUTCOME_KO and entry.non_conformity_id is None
        and entry.voided_at is None,
    }
    if warnings is not None:
        data["warnings"] = warnings
        data["nc_proposal"] = proposal
    return data


def _entries():
    return HaccpEntry.objects.select_related(
        "register_type", "tank", "operator", "attachment", "non_conformity", "created_by", "voided_by"
    ).defer("attachment__content")


def _entry_or_404(pk):
    entry = _entries().filter(pk=pk).first()
    if entry is None:
        raise HaccpError(404, "not_found", "Registrazione non trovata.")
    return entry


class EntriesView(APIView):
    """GET the entries (newest first); POST one (``haccp.write``)."""

    permission_classes = [capability("haccp.write", read=STAFF)]

    def get(self, request):
        try:
            queryset = _entries()
            code = (request.query_params.get("register") or "").strip()
            if code:
                queryset = queryset.filter(register_type__code=code)
            date_from, date_to = _date_param(request, "date_from"), _date_param(request, "date_to")
            if date_from:
                queryset = queryset.filter(occurred_at__gte=_day_start(date_from))
            if date_to:
                queryset = queryset.filter(occurred_at__lt=_day_start(date_to + timedelta(days=1)))
            outcome = request.query_params.get("outcome")
            if outcome:
                queryset = queryset.filter(outcome=outcome)
            nc_id = _int_param(request, "non_conformity_id")
            if nc_id:
                queryset = queryset.filter(non_conformity_id=nc_id)
            if not _flag(request, "include_voided", default=True):
                queryset = queryset.filter(voided_at__isnull=True)
            return _paginate(self, request, queryset.order_by("-occurred_at", "-id"), entry_payload)
        except HaccpError as exc:
            return _error(exc)

    def post(self, request):
        try:
            entry, warnings, proposal = haccp.record_entry(_body(request), actor=request.user,
                                                           attachment=_upload(request, "attachment"))
        except HaccpError as exc:
            return _error(exc)
        return Response(entry_payload(_entry_or_404(entry.pk), warnings=warnings, proposal=proposal),
                        status=status.HTTP_201_CREATED)


class EntryDetailView(APIView):
    """GET an entry; never edited or deleted (405): voided."""

    permission_classes = [roles_required(*STAFF)]

    def get(self, request, pk):
        try:
            return Response(entry_payload(_entry_or_404(pk)))
        except HaccpError as exc:
            return _error(exc)


class EntryVoidView(APIView):
    permission_classes = [capability("haccp.write")]

    def post(self, request, pk):
        try:
            haccp.void_entry(pk, _body(request), actor=request.user)
            return Response(entry_payload(_entry_or_404(pk)))
        except HaccpError as exc:
            return _error(exc)


class EntryAttachmentView(ProtectedFileView):
    """GET (STAFF): the attachment of an entry."""

    def get_file(self, request, pk=None, **kwargs):
        entry = HaccpEntry.objects.select_related("attachment").filter(pk=pk).first()
        return entry.attachment if entry is not None else None


# --- non-conformities ----------------------------------------------------------------------------


def _ticket(ticket):
    return {"id": ticket.id, "queue_number": ticket.queue_number, "campaign": ticket.campaign.label if ticket.campaign_id else None,
            "customer_number": ticket.customer.customer_number if ticket.customer_id else None, "status": ticket.status}


def _lot(run):
    return {"id": run.id, "lot_code": run.lot_code, "performed_on": run.performed_on.isoformat(), "tank_id": run.tank_id,
            "liters_obtained": str(run.liters_obtained), "reversed": run.reversed_at is not None}


def nc_payload(nc, *, detail=False):
    data = {
        "id": nc.id,
        "year": nc.year,
        "number": nc.number,
        "opened_at": _iso(nc.opened_at),
        "opened_by": _username(nc.opened_by),
        "description": nc.description,
        "immediate_action": nc.immediate_action,
        "cause": nc.cause,
        "corrective_action": nc.corrective_action,
        "status": nc.status,
        "closed_at": _iso(nc.closed_at),
        "closed_by": _username(nc.closed_by),
        "verification": nc.verification,
        "verified_at": _iso(nc.verified_at),
        "verified_by": _username(nc.verified_by),
        "tanks": [_tank(tank) for tank in nc.tanks.all()],
        "lots": [_lot(run) for run in nc.bottling_runs.all()],
        "tickets": [_ticket(ticket) for ticket in nc.tickets.all()],
        "entries_count": sum(1 for _entry in nc.entries.all()),
    }
    if detail:
        data["entries"] = [{"id": entry.id, "register_code": entry.register_type.code, "register_name": entry.register_type.name,
                            "occurred_at": _iso(entry.occurred_at), "area": entry.area, "outcome": entry.outcome,
                            "voided": entry.voided_at is not None} for entry in nc.entries.all()]
        # H-2: the versions of its texts, oldest first (never who: the actor is in the audit)
        data["history"] = [{"version": version.version, "event": version.event, "recorded_at": _iso(version.recorded_at),
                            "changed_fields": list(version.changed_fields or []),
                            **{name: getattr(version, name) for name in haccp.NC_VERSION_TEXTS}}
                           for version in nc.versions.all()]
        data["traceability"] = [
            {"lot_id": item["run"].id, "lot_code": item["run"].lot_code,
             "delivery_notes": [
                 {"id": note["note"].id, "year": note["note"].year, "number": note["note"].number,
                  "issued_on": note["note"].issued_on.isoformat(), "status": note["note"].status,
                  "customer": {"id": note["note"].customer.id, "customer_number": note["note"].customer.customer_number,
                               "full_name": note["note"].customer.full_name},
                  "units": note["units"], "liters": str(note["liters"].quantize(CENT))}
                 for note in item["notes"]]}
            for item in haccp.forward_traceability(nc)
        ]
    return data


def _ncs():
    return NonConformity.objects.select_related("opened_by", "closed_by", "verified_by").prefetch_related(
        "tanks", "bottling_runs",
        Prefetch("tickets", queryset=_tickets_queryset()),
        Prefetch("entries", queryset=HaccpEntry.objects.select_related("register_type").order_by("occurred_at", "id")),
        Prefetch("versions", queryset=NonConformityVersion.objects.order_by("version")),
    )


def _tickets_queryset():
    return QueueTicket.objects.select_related("campaign", "customer").order_by("id")


def _nc_body(pk):
    nc = _ncs().filter(pk=pk).first()
    if nc is None:
        raise HaccpError(404, "not_found", "Non conformità non trovata.")
    return nc_payload(nc, detail=True)


class NonConformitiesView(APIView):
    """GET the non-conformities (newest first); POST one (``haccp.write``)."""

    permission_classes = [capability("haccp.write", read=STAFF)]

    def get(self, request):
        try:
            queryset = _ncs()
            state = request.query_params.get("status")
            if state in (NonConformity.STATUS_OPEN, NonConformity.STATUS_CLOSED):
                queryset = queryset.filter(status=state)
            elif state not in (None, "", "all"):
                raise HaccpError(400, "invalid_parameter", "Parametro non valido: status.", field="status")
            year = _int_param(request, "year")
            if year:
                queryset = queryset.filter(year=year)
            return _paginate(self, request, queryset.order_by("-year", "-number"), nc_payload)
        except HaccpError as exc:
            return _error(exc)

    def post(self, request):
        try:
            nc = haccp.open_non_conformity(_body(request), actor=request.user)
            return Response(_nc_body(nc.pk), status=status.HTTP_201_CREATED)
        except HaccpError as exc:
            return _error(exc)


class NonConformityDetailView(APIView):
    """GET (STAFF) with the traceability of its lots; PATCH (``haccp.write``) while open."""

    permission_classes = [capability("haccp.write", read=STAFF)]

    def get(self, request, pk):
        try:
            return Response(_nc_body(pk))
        except HaccpError as exc:
            return _error(exc)

    def patch(self, request, pk):
        try:
            haccp.update_non_conformity(pk, _body(request), actor=request.user)
            return Response(_nc_body(pk))
        except HaccpError as exc:
            return _error(exc)


class NonConformityCloseView(APIView):
    permission_classes = [capability("haccp.write")]

    def post(self, request, pk):
        try:
            haccp.close_non_conformity(pk, _body(request), actor=request.user)
            return Response(_nc_body(pk))
        except HaccpError as exc:
            return _error(exc)


class NonConformityVerifyView(APIView):
    permission_classes = [capability("haccp.write")]

    def post(self, request, pk):
        try:
            haccp.verify_non_conformity(pk, _body(request), actor=request.user)
            return Response(_nc_body(pk))
        except HaccpError as exc:
            return _error(exc)


# --- compliance documents ------------------------------------------------------------------------


def document_payload(document, *, day, days):
    data = {
        "id": document.id,
        "kind": document.kind,
        "register_code": document.register_type.code if document.register_type_id else None,
        "title": document.title,
        "issuer": document.issuer,
        "document_number": document.document_number,
        "version": document.version,
        "valid_from": document.valid_from.isoformat() if document.valid_from else None,
        "valid_to": document.valid_to.isoformat() if document.valid_to else None,
        "status": haccp.document_status(document, day, days),
        "days_left": (document.valid_to - day).days if document.valid_to else None,
        "responsible": document.responsible,
        "supplier": document.supplier,
        "material": document.material,
        "notes": document.notes,
        "file": _file(document.file),
        "created_by": _username(document.created_by),
        "created_at": _iso(document.created_at),
        "voided_at": _iso(document.voided_at),
        "voided_by": _username(document.voided_by),
        "void_reason": document.void_reason,
        # H-1: replaced by a newer document (not voided), and the ones this one replaced
        "superseded_at": _iso(document.superseded_at),
        "superseded_by_id": document.superseded_by_id,
        "supersedes_ids": sorted(older.id for older in document.superseded_documents.all()),
    }
    if document.kind in ComplianceDocument.PERSONAL_KINDS:
        data.update({"person_name": document.person_name, "person_id": document.person_id,
                     "person_username": _username(document.person), "course": document.course,
                     "hours": str(document.hours) if document.hours is not None else None})
    return data


STATUSES = ("valid", "expiring", "expired", "no_expiry", "voided", "superseded")


def _superseded_prefetch():
    """The ids of the documents a document superseded (H-1), without their files."""
    return Prefetch("superseded_documents", queryset=ComplianceDocument.objects.only("id", "superseded_by"))


def _documents_response(request, *, personal):
    day = timezone.localdate()
    days = haccp.warning_days()
    queryset = haccp.documents_queryset(personal=personal).defer("file__content")
    kind = request.query_params.get("kind")
    if kind:
        queryset = queryset.filter(kind=kind)
    if not _flag(request, "include_voided"):
        queryset = queryset.filter(voided_at__isnull=True)
    if not _flag(request, "include_superseded"):
        queryset = queryset.filter(superseded_at__isnull=True)
    queryset = queryset.prefetch_related(_superseded_prefetch())
    rows =[document_payload(document, day=day, days=days) for document in queryset.order_by("valid_to", "id")]
    wanted = request.query_params.get("status")
    if wanted:
        if wanted not in STATUSES:
            raise HaccpError(400, "invalid_parameter", "Parametro non valido: status.", field="status")
        rows = [row for row in rows if row["status"] == wanted]
    # documents without an expiry after the ones that expire
    rows.sort(key=lambda row: (row["valid_to"] is None, row["valid_to"] or "", row["id"]))
    data = {"count": len(rows), "results": rows, "warning_days": days}
    if not personal:
        data["training"] = haccp.documents_counts(haccp.documents_queryset(personal=True), day, days)
    return Response(data)


class DocumentsView(APIView):
    """GET the compliance documents but the training certificates (their counts in ``training``);
    POST one (``haccp.write``)."""

    permission_classes = [capability("haccp.write", read=STAFF)]
    personal = False

    def get(self, request):
        try:
            return _documents_response(request, personal=self.personal)
        except HaccpError as exc:
            return _error(exc)

    def post(self, request):
        try:
            document = haccp.record_document(_body(request), actor=request.user, file=_upload(request, "file"),
                                             personal=self.personal)
        except HaccpError as exc:
            return _error(exc)
        document = haccp.documents_queryset(personal=self.personal).get(pk=document.pk)
        return Response(document_payload(document, day=timezone.localdate(), days=haccp.warning_days()),
                        status=status.HTTP_201_CREATED)


class DocumentVoidView(APIView):
    permission_classes = [capability("haccp.write")]
    personal = False

    def post(self, request, pk):
        try:
            haccp.void_document(pk, _body(request), actor=request.user, personal=self.personal)
        except HaccpError as exc:
            return _error(exc)
        document = haccp.documents_queryset(personal=self.personal).get(pk=pk)
        return Response(document_payload(document, day=timezone.localdate(), days=haccp.warning_days()))


class DocumentFileView(ProtectedFileView):
    """GET (STAFF): the file of a document (a training certificate: 404 here)."""

    personal = False

    def get_file(self, request, pk=None, **kwargs):
        document = haccp.documents_queryset(personal=self.personal).filter(pk=pk).first()
        return document.file if document is not None else None


class TrainingView(DocumentsView):
    """The training certificates (ADMINS): GET with the names, POST one."""

    permission_classes = [capability("haccp.training")]
    personal = True


class TrainingVoidView(DocumentVoidView):
    permission_classes = [capability("haccp.training")]
    personal = True


class TrainingFileView(DocumentFileView):
    """GET (ADMINS): the certificate's file."""

    permission_classes = [capability("haccp.training")]
    personal = True


# --- temperatures and retention ------------------------------------------------------------------


def reading_payload(reading, limit):
    batch = reading.milling_batch
    ticket = batch.ticket if batch is not None else None
    return {
        "id": reading.id,
        "line": {"id": reading.line.id, "code": reading.line.code, "name": reading.line.name},
        "milling_batch_id": reading.milling_batch_id,
        "ticket_id": ticket.id if ticket is not None else None,
        "queue_number": ticket.queue_number if ticket is not None else None,
        "campaign": ticket.campaign.label if ticket is not None and ticket.campaign_id else None,
        "point": reading.point,
        "measured_at": _iso(reading.measured_at),
        "celsius": str(reading.celsius),
        "source": reading.source,
        "probe_ref": reading.probe_ref,
        "voided_at": _iso(reading.voided_at),
        "void_reason": reading.void_reason,
        # the "a freddo" limit is strict (Reg. UE 2022/2104 art. 10): at the limit it is not cold
        "at_or_above_cold_limit": limit is not None and reading.celsius >= limit,
    }


class TemperaturesView(APIView):
    """GET (STAFF): the millings' temperature readings, read only."""

    permission_classes = [roles_required(*STAFF)]

    def get(self, request):
        try:
            point = request.query_params.get("point") or None
            if point and point not in dict(MillingTemperatureReading.POINT_CHOICES):
                raise HaccpError(400, "invalid_parameter", "Parametro non valido: point.", field="point")
            queryset = haccp.temperature_readings(
                date_from=_date_param(request, "date_from"), date_to=_date_param(request, "date_to"),
                line_id=_int_param(request, "line_id"), point=point, include_voided=_flag(request, "include_voided"),
            )
        except HaccpError as exc:
            return _error(exc)
        limit = haccp.cold_limit()
        response = _paginate(self, request, queryset, lambda reading: reading_payload(reading, limit))
        response.data["cold_max_c"] = str(limit) if limit is not None else None
        return response


class RetentionView(APIView):
    """GET (ADMINS): the counts past the retention period."""

    permission_classes = [capability("haccp.policy")]

    def get(self, request):
        return Response(haccp.retention_report())


urlpatterns = [
    path("haccp/registers/", RegistersView.as_view(), name="haccp-registers"),
    path("haccp/registers/<int:pk>/", RegisterDetailView.as_view(), name="haccp-register"),
    path("haccp/entries/", EntriesView.as_view(), name="haccp-entries"),
    path("haccp/entries/<int:pk>/", EntryDetailView.as_view(), name="haccp-entry"),
    path("haccp/entries/<int:pk>/void/", EntryVoidView.as_view(), name="haccp-entry-void"),
    path("haccp/entries/<int:pk>/attachment/", EntryAttachmentView.as_view(), name="haccp-entry-attachment"),
    path("haccp/non-conformities/", NonConformitiesView.as_view(), name="haccp-non-conformities"),
    path("haccp/non-conformities/<int:pk>/", NonConformityDetailView.as_view(), name="haccp-non-conformity"),
    path("haccp/non-conformities/<int:pk>/close/", NonConformityCloseView.as_view(), name="haccp-non-conformity-close"),
    path("haccp/non-conformities/<int:pk>/verify/", NonConformityVerifyView.as_view(), name="haccp-non-conformity-verify"),
    path("haccp/documents/", DocumentsView.as_view(), name="haccp-documents"),
    path("haccp/documents/<int:pk>/void/", DocumentVoidView.as_view(), name="haccp-document-void"),
    path("haccp/documents/<int:pk>/file/", DocumentFileView.as_view(), name="haccp-document-file"),
    path("haccp/training/", TrainingView.as_view(), name="haccp-training"),
    path("haccp/training/<int:pk>/void/", TrainingVoidView.as_view(), name="haccp-training-void"),
    path("haccp/training/<int:pk>/file/", TrainingFileView.as_view(), name="haccp-training-file"),
    path("haccp/temperatures/", TemperaturesView.as_view(), name="haccp-temperatures"),
    path("haccp/retention/", RetentionView.as_view(), name="haccp-retention"),
    path("admin-policy/haccp/", section_view("haccp").as_view(), name="admin-policy-haccp"),
]
