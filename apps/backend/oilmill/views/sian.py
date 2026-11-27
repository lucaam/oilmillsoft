"""ADM-4, the SIAN register: drafts, review, confirmation, export (docs/specs/amministrazione-sian-
pacchetti.md §9.4; amministrazione-parere-ondata-f.md §2).

Paths (under /api/v1/, before the router):
- ``sian/operations/`` GET (STAFF): the lines, filtered and paginated;
- ``sian/operations/{id}/`` GET (STAFF) with source, revisions and history; PATCH (STAFF) of a draft;
- ``sian/operations/check/`` POST (STAFF);
- ``sian/operations/confirm/``, ``sian/operations/{id}/unconfirm/``, ``.../discard/``,
  ``.../rettifica/``, ``sian/operations/manual/`` POST (policy ``sian_confirm_roles``);
- ``sian/operations/rebuild/`` POST (ADMINS), 202 with the counts;
- ``sian/submissions/`` GET (STAFF), POST (policy); ``sian/submissions/{id}/`` GET (STAFF);
  ``.../file/`` GET (policy, ``Cache-Control: no-store``); ``.../uploaded/``, ``.../outcome/``
  POST (policy);
- ``sian/codes/`` GET (STAFF); ``sian/codes/{id}/`` PATCH (superuser);
- ``sian/classifications/`` GET, POST (STAFF); ``sian/classifications/{id}/`` GET (STAFF);
  ``.../reverse/`` POST (ADMINS): the classification of the oil (T10/O0, T11/O1);
- ``sian/certifications/`` GET, POST (STAFF); ``sian/certifications/{id}/`` GET (STAFF);
  ``.../void/`` POST (ADMINS): the certification of the mill's DOP/IGP oil (C9, domain fix of wave H A-2);
- ``sian/deadlines/`` GET (STAFF);
- ``customers/{id}/sian-subject/`` PUT (STAFF);
- ``admin-policy/sian/`` GET (STAFF), PATCH (ADMINS).

Permissions are declarative (oilmill.permissions); the logic is in services/sian/**. Errors
``{detail, code, ...}``: 400 validation, 403 role, 404, 409 rules and states. The writes the
office may retry accept an ``Idempotency-Key`` (stored without names or free texts). The file of
a submission is served from the database, never from MEDIA.
"""

from django.db.models import Exists, OuterRef
from django.http import HttpResponse
from django.urls import path
from django.utils import timezone
from rest_framework import status
from rest_framework.response import Response
from rest_framework.views import APIView

from ..idempotency import idempotent
from ..models import AdminPolicy, SianOperation, SianOperationCode, SianSubmission
from ..pagination import StandardPagination
from ..permissions import ADMINS, STAFF, SUPERUSER, policy_roles, roles_required
from ..services.sian import SianError, bodies, certifications, classifications, register, review, submissions
from ..services.sian.review import LINE_RELATED, parse_day

CONFIRM_ROLES = "sian_confirm_roles"
ORDERING_FIELDS = ("due_date", "operation_date", "id", "registration_seq", "created_at")
DEFAULT_ORDERING = ("due_date", "operation_date", "id")
STATUSES = tuple(value for value, _label in SianOperation.STATUS_CHOICES)
OUTCOME_FILE_MAX_BYTES = 2 * 1024 * 1024


def _error(exc):
    return Response(exc.as_dict(), status=exc.status)


def _bad(detail, code, **extra):
    return Response({"detail": detail, "code": code, **extra}, status=status.HTTP_400_BAD_REQUEST)


def _body(request):
    return request.data if isinstance(request.data, dict) else {}


def _context():
    policy = AdminPolicy.objects.filter(pk=1).first() or AdminPolicy()
    return {"today": timezone.localdate(), "warning_days": policy.sian_due_warning_days or 0}


def _line(pk, request, *, detail=True):
    line = SianOperation.objects.select_related(*LINE_RELATED).filter(pk=pk).first()
    if line is None:
        return None
    return bodies.line_body(line, is_head=bool(bodies.heads_of([line])), detail=detail, **_context())


def _ids_status(data):
    """What ``@idempotent`` stores of a line's answer: ids and states only."""
    return {key: data.get(key) for key in ("id", "status", "action", "revision", "registration_seq") if key in data}


def _confirm_projection(data):
    return {"results": [{key: row.get(key) for key in ("id", "outcome", "status")} for row in data.get("results", [])]}


def _submission_projection(data):
    return {key: data.get(key) for key in ("id", "status", "line_count", "sha256", "outcome_status") if key in data}


def _flag(value, field):
    if value in ("true", "1"):
        return True
    if value in ("false", "0"):
        return False
    raise SianError(400, "invalid_filters", f"{field}: true o false.", field=field)


def _int_param(value, field):
    if not (value or "").isdigit():
        raise SianError(400, "invalid_filters", f"{field}: un id.", field=field)
    return int(value)


def filtered_lines(params):
    """The lines of the list with the filters of ``params`` (400 ``invalid_filters``)."""
    queryset = SianOperation.objects.select_related(*LINE_RELATED)
    raw = (params.get("status") or "").strip()
    if raw:
        wanted = [item.strip() for item in raw.split(",") if item.strip()]
        wrong = [item for item in wanted if item not in STATUSES]
        if wrong:
            raise SianError(400, "invalid_filters", f"status: valori ammessi {', '.join(STATUSES)}.", field="status")
        queryset = queryset.filter(status__in=wanted)
    code = (params.get("code") or "").strip()
    if code:
        queryset = queryset.filter(code__code=code)
    if params.get("due_before"):
        queryset = queryset.filter(due_date__lte=parse_day(params.get("due_before"), "due_before", not_future=False))
    for name, lookup in (("campaign", "campaign_id"), ("customer_id", "customer_id"), ("ticket_id", "ticket_id"),
                         ("submission_id", "submission_id"), ("tank_id", "tank_id")):
        value = (params.get(name) or "").strip()
        if value:
            queryset = queryset.filter(**{lookup: _int_param(value, name)})
    if params.get("needs_review"):
        queryset = queryset.filter(needs_review=_flag(params.get("needs_review"), "needs_review"))
    if params.get("source_key"):
        queryset = queryset.filter(source_key=params.get("source_key").strip())
    if params.get("heads") and _flag(params.get("heads"), "heads"):
        newer = SianOperation.objects.filter(source_key=OuterRef("source_key"), revision__gt=OuterRef("revision"))
        queryset = queryset.exclude(Exists(newer))
    due_state = (params.get("due_state") or "").strip()
    if due_state:
        # the same rule as the dashboard's counts (review.due_counts)
        queryset = queryset.filter(review.due_filter(due_state, timezone.localdate()))
    ordering = (params.get("ordering") or "").strip()
    fields = [item.strip() for item in ordering.split(",") if item.strip()] if ordering else list(DEFAULT_ORDERING)
    if any(field.lstrip("-") not in ORDERING_FIELDS for field in fields):
        raise SianError(400, "invalid_filters", f"ordering: campi ammessi {', '.join(ORDERING_FIELDS)}.", field="ordering")
    if "id" not in {field.lstrip("-") for field in fields}:
        fields.append("id")
    return queryset.order_by(*fields)


class SianOperationListView(APIView):
    """GET ``?status=a,b&code=&due_before=&due_state=overdue|soon&campaign=&customer_id=&ticket_id=
    &submission_id=&tank_id=&needs_review=&source_key=&heads=&ordering=&page=&page_size=`` (STAFF)."""

    permission_classes = [roles_required(*STAFF)]

    def get(self, request):
        try:
            queryset = filtered_lines(request.query_params)
        except SianError as exc:
            return _error(exc)
        paginator = StandardPagination()
        page = paginator.paginate_queryset(queryset, request, view=self)
        heads = bodies.heads_of(page)
        context = _context()
        return paginator.get_paginated_response([bodies.line_body(line, is_head=line.id in heads, **context) for line in page])


class SianOperationDetailView(APIView):
    """GET (STAFF) with the source, the revisions and the history; PATCH (STAFF) of a draft."""

    permission_classes = [roles_required(*STAFF)]

    def get(self, request, pk):
        body = _line(pk, request)
        if body is None:
            return Response({"detail": "Riga SIAN non trovata.", "code": "not_found"}, status=status.HTTP_404_NOT_FOUND)
        return Response(body)

    def patch(self, request, pk):
        try:
            review.patch(pk, _body(request), actor=request.user)
        except SianError as exc:
            return _error(exc)
        return Response(_line(pk, request))


class SianCheckView(APIView):
    """POST ``{ids}`` (STAFF): the checks of the lines together, stored on the open ones."""

    permission_classes = [roles_required(*STAFF)]

    def post(self, request):
        try:
            rows = review.check(_body(request).get("ids"), actor=request.user)
        except SianError as exc:
            return _error(exc)
        return Response({"results": rows})


class SianConfirmView(APIView):
    """POST ``{ids, acknowledge?, deadline_reason?: {code, text}}`` (policy): the outcome per line."""

    permission_classes = [policy_roles(CONFIRM_ROLES)]

    @idempotent(projection=_confirm_projection)
    def post(self, request):
        body = _body(request)
        try:
            rows, code = review.confirm(body.get("ids"), actor=request.user, acknowledge=body.get("acknowledge"),
                                        deadline_reason=body.get("deadline_reason"))
        except SianError as exc:
            return _error(exc)
        counts = {outcome: sum(1 for row in rows if row["outcome"] == outcome)
                  for outcome in ("confirmed", "awaiting_second", "check_failed", "confirmation_required", "four_eyes_same_user",
                                  "not_confirmable", "not_found")}
        if code == 409:
            return Response({"detail": "La seconda conferma la dà un altro utente.", "code": "four_eyes_same_user",
                             "results": rows, "counts": counts}, status=status.HTTP_409_CONFLICT)
        return Response({"results": rows, "counts": counts})


class _LineActionView(APIView):
    permission_classes = [policy_roles(CONFIRM_ROLES)]
    action = None

    def run(self, request, pk, body):  # pragma: no cover - overridden
        raise NotImplementedError

    @idempotent(projection=_ids_status)
    def post(self, request, pk):
        try:
            line = self.run(request, pk, _body(request))
        except SianError as exc:
            return _error(exc)
        return Response(_line(line.id, request), status=status.HTTP_201_CREATED if self.action == "rettifica" else status.HTTP_200_OK)


class SianUnconfirmView(_LineActionView):
    """POST ``{reason}``: a confirmation withdrawn (409 ``not_confirmed``, ``line_immutable``)."""

    action = "unconfirm"

    def run(self, request, pk, body):
        return review.unconfirm(pk, reason=body.get("reason"), actor=request.user)


class SianDiscardView(_LineActionView):
    """POST ``{reason}``: a draft discarded (409 ``not_draft``, ``line_immutable``)."""

    action = "discard"

    def run(self, request, pk, body):
        return review.discard(pk, reason=body.get("reason"), actor=request.user)


class SianRettificaView(_LineActionView):
    """POST ``{reason, action?: "update"|"cancel"}``: 201 with the new revision (409
    ``rettifica_requires_sent``, ``rettifica_exists``, ``source_missing``, ``already_cancelled``,
    ``source_present``: a cancellation of a fact still there, reversed at its source instead)."""

    action = "rettifica"

    def run(self, request, pk, body):
        return review.rettifica(pk, reason=body.get("reason"), actor=request.user, action=body.get("action") or "update")


class SianManualView(APIView):
    """POST ``{source_key, sian_operation_number, operation_date, reason}`` (policy): 201; without
    ``source_key``, ``{code: T10|O0|T11|O1|Z, operation_date, sian_operation_number, reason,
    tank_id, customer_id, oil_kg, category, category_end, notes?, origin_code?, origin_specific?,
    is_organic?}`` records a line with no fact behind it (409 ``concurrent_change``)."""

    permission_classes = [policy_roles(CONFIRM_ROLES)]

    @idempotent(projection=_ids_status)
    def post(self, request):
        try:
            line = review.record_manual(_body(request), actor=request.user)
        except SianError as exc:
            return _error(exc)
        return Response(_line(line.id, request), status=status.HTTP_201_CREATED)


class SianRebuildView(APIView):
    """POST ``{since?, ticket_id?}`` (ADMINS): 202 ``{created, existing, skipped, operation_ids}``."""

    permission_classes = [roles_required(*ADMINS)]

    def post(self, request):
        body = _body(request)
        try:
            since = parse_day(body.get("since"), "since", required=False, not_future=False)
            ticket_id = body.get("ticket_id")
            if ticket_id is not None and (isinstance(ticket_id, bool) or not isinstance(ticket_id, int) or ticket_id <= 0):
                raise SianError(400, "invalid_value", "ticket_id: un id.", field="ticket_id")
            counts = register.rebuild(actor=request.user, since=since, ticket_id=ticket_id)
            review._reconcile(counts.pop("ticket_ids"), actor=request.user)
        except SianError as exc:
            return _error(exc)
        return Response(counts, status=status.HTTP_202_ACCEPTED)


def _submissions():
    """The submissions without their file (``content``: only the download reads it)."""
    return (SianSubmission.objects.defer("content").select_related("created_by", "uploaded_by", "outcome_imported_by")
            .annotate(**bodies.SUBMISSION_STATUS_COUNTS))


def _submission(pk, *, detail=True):
    submission = _submissions().filter(pk=pk).first()
    return bodies.submission_body(submission, detail=detail) if submission is not None else None


class SianSubmissionListView(APIView):
    """GET (STAFF): the files, newest first, paginated; POST ``{ids}`` (policy): 201, the file of
    the confirmed lines (409 ``not_confirmed``, ``export_check_failed``, ``adapter_unavailable``)."""

    def get_permissions(self):
        if self.request.method in ("GET", "HEAD", "OPTIONS"):
            return [roles_required(*STAFF)()]
        return [policy_roles(CONFIRM_ROLES)()]

    def get(self, request):
        queryset = _submissions().order_by("-created_at", "-id")
        state = (request.query_params.get("status") or "").strip()
        if state:
            if state not in dict(SianSubmission.STATUS_CHOICES):
                return _bad("Stato non valido.", "invalid_filters", field="status")
            queryset = queryset.filter(status=state)
        paginator = StandardPagination()
        page = paginator.paginate_queryset(queryset, request, view=self)
        return paginator.get_paginated_response([bodies.submission_body(item) for item in page])

    @idempotent(projection=_submission_projection)
    def post(self, request):
        try:
            submission = submissions.export(_body(request).get("ids"), actor=request.user)
        except SianError as exc:
            return _error(exc)
        return Response(_submission(submission.id), status=status.HTTP_201_CREATED)


class SianSubmissionDetailView(APIView):
    permission_classes = [roles_required(*STAFF)]

    def get(self, request, pk):
        body = _submission(pk)
        if body is None:
            return Response({"detail": "Invio non trovato.", "code": "not_found"}, status=status.HTTP_404_NOT_FOUND)
        return Response(body)


class SianSubmissionFileView(APIView):
    """GET (policy): the file as it was generated, ``Cache-Control: no-store``, audited."""

    permission_classes = [policy_roles(CONFIRM_ROLES)]

    def get(self, request, pk):
        try:
            filename, data, content_type = submissions.download(pk, actor=request.user)
        except SianError as exc:
            return _error(exc)
        response = HttpResponse(data, content_type=content_type)
        response["Content-Disposition"] = f'attachment; filename="{filename}"'
        response["Cache-Control"] = "no-store"
        response["Pragma"] = "no-cache"
        return response


class SianSubmissionUploadedView(APIView):
    """POST (policy): the file loaded on the portal (409 ``already_uploaded``)."""

    permission_classes = [policy_roles(CONFIRM_ROLES)]

    @idempotent(projection=_submission_projection)
    def post(self, request, pk):
        try:
            submission = submissions.mark_uploaded(pk, actor=request.user)
        except SianError as exc:
            return _error(exc)
        return Response(_submission(submission.id))


class SianSubmissionOutcomeView(APIView):
    """POST (policy): the outcome file (multipart ``file``) or JSON ``{lines: [{operation_id,
    outcome, sian_operation_number?, message?}], file_status?}``; 200 ``{submission, counts,
    revision_ids}``. 400 ``invalid_outcome_file``, ``invalid_outcome``, ``outcome_line_unknown``,
    ``outcome_number_required``; 409 ``not_uploaded``, ``outcome_conflict``."""

    permission_classes = [policy_roles(CONFIRM_ROLES)]

    @idempotent(projection=lambda data: {"counts": data.get("counts"), "revision_ids": data.get("revision_ids")})
    def post(self, request, pk):
        upload = request.FILES.get("file") if hasattr(request, "FILES") else None
        try:
            if upload is not None:
                if upload.size > OUTCOME_FILE_MAX_BYTES:
                    raise SianError(400, "invalid_outcome_file", "Il file degli esiti supera i 2 MB.")
                submission, counts, revisions = submissions.import_outcome(
                    pk, actor=request.user, data=upload.read(), file_status=request.data.get("file_status") or None)
            else:
                body = _body(request)
                submission, counts, revisions = submissions.import_outcome(pk, actor=request.user, lines=body.get("lines"),
                                                                           file_status=body.get("file_status"))
        except SianError as exc:
            return _error(exc)
        return Response({"submission": _submission(submission.id), "counts": counts, "revision_ids": revisions})


class SianCodeListView(APIView):
    """GET (STAFF): every code with its validity (``?code=`` one code)."""

    permission_classes = [roles_required(*STAFF)]

    def get(self, request):
        queryset = SianOperationCode.objects.order_by("code", "-valid_from")
        code = (request.query_params.get("code") or "").strip()
        if code:
            queryset = queryset.filter(code=code)
        return Response({"results": [bodies.code_body(item) for item in queryset]})


class SianCodeDetailView(APIView):
    """PATCH ``{verified?, valid_to?, source?, description?}`` (superuser)."""

    permission_classes = [roles_required(SUPERUSER)]

    def patch(self, request, pk):
        try:
            code = review.patch_code(pk, _body(request), actor=request.user)
        except SianError as exc:
            return _error(exc)
        return Response(bodies.code_body(code))


class SianDeadlinesView(APIView):
    """GET (STAFF): ``{due_soon, overdue, due_warning_days, day}``."""

    permission_classes = [roles_required(*STAFF)]

    def get(self, request):
        day = timezone.localdate()
        context = _context()
        return Response({**review.due_counts(day), "due_warning_days": context["warning_days"], "day": day.isoformat()})


class CustomerSianSubjectView(APIView):
    """PUT ``{sian_subject_code}`` (STAFF): the customer's subject code at the SIAN ("" clears it)."""

    permission_classes = [roles_required(*STAFF)]

    def put(self, request, pk):
        try:
            customer = review.set_subject_code(pk, _body(request).get("sian_subject_code"), actor=request.user)
        except SianError as exc:
            return _error(exc)
        return Response({"customer_id": customer.id, "customer_number": customer.customer_number,
                         "sian_subject_code": customer.sian_subject_code})


class SianPolicyView(APIView):
    """GET (STAFF) and PATCH (ADMINS) of the ``sian`` section: with the checks (default, fixed,
    severity), the adapters, the categories, the origin codes and the SIAN term in force."""

    permission_classes = [roles_required(*ADMINS, read=STAFF)]

    def get(self, request):
        return Response(review.policy_body())

    def patch(self, request):
        try:
            policy = review.update_policy(request.data, actor=request.user)
        except SianError as exc:
            return _error(exc)
        return Response(review.policy_body(policy))


def _classification_projection(data):
    return {key: data.get(key) for key in ("id", "kg", "category_from", "category_to", "reversed") if key in data}


class SianClassificationListView(APIView):
    """GET ``?tank_id=&customer_id=&owner=mill&active=true|false&page=`` (STAFF): the
    classifications, newest first; POST ``{tank_id, customer_id?, classified_on?, category_to,
    category_from?, analysis_ref?, reason}`` (STAFF): 201, the classification with its SIAN line
    (T10/O0, T11/O1). 400 ``invalid_value``, ``invalid_category``, ``category_unchanged``,
    ``invalid_date``, ``before_registry_start``, ``reason_required``; 404; 409 ``no_stock``."""

    permission_classes = [roles_required(*STAFF)]

    def get(self, request):
        try:
            queryset = classifications.queryset(request.query_params)
        except SianError as exc:
            return _error(exc)
        paginator = StandardPagination()
        page = paginator.paginate_queryset(queryset, request, view=self)
        return paginator.get_paginated_response(classifications.bodies(page))

    @idempotent(projection=_classification_projection)
    def post(self, request):
        try:
            item = classifications.record(_body(request), actor=request.user)
        except SianError as exc:
            return _error(exc)
        return Response(classifications.body(item), status=status.HTTP_201_CREATED)


class SianClassificationDetailView(APIView):
    """GET (STAFF): one classification with its SIAN line."""

    permission_classes = [roles_required(*STAFF)]

    def get(self, request, pk):
        item = classifications.queryset({}).filter(pk=pk).first()
        if item is None:
            return Response({"detail": "Classificazione non trovata.", "code": "not_found"}, status=status.HTTP_404_NOT_FOUND)
        return Response(classifications.body(item))


class SianClassificationReverseView(APIView):
    """POST ``{reason}`` (ADMINS): the classification reversed; its draft is cancelled, a line
    already sent gets a cancellation. 409 ``already_reversed``."""

    permission_classes = [roles_required(*ADMINS)]

    @idempotent(projection=_classification_projection)
    def post(self, request, pk):
        try:
            item = classifications.reverse(pk, reason=_body(request).get("reason"), actor=request.user)
        except SianError as exc:
            return _error(exc)
        return Response(classifications.body(item))


def _certification_projection(data):
    return {key: data.get(key) for key in ("id", "kg", "certification", "voided") if key in data}


class SianCertificationListView(APIView):
    """GET ``?tank_id=&active=true|false&page=`` (STAFF): the certifications of the mill's DOP/IGP oil,
    newest first; POST ``{tank_id, kg, certificate_number, certificate_date, certifying_body,
    certified_at?}`` (STAFF): 201, the certification with its C9 line. 400 ``invalid_value``,
    ``invalid_quantity``, ``invalid_date``, ``before_registry_start``; 404; 409 ``certification_not_dop``,
    ``tank_mixed_origin``, ``certification_exceeds_stock``."""

    permission_classes = [roles_required(*STAFF)]

    def get(self, request):
        try:
            queryset = certifications.queryset(request.query_params)
        except SianError as exc:
            return _error(exc)
        paginator = StandardPagination()
        page = paginator.paginate_queryset(queryset, request, view=self)
        return paginator.get_paginated_response(certifications.bodies(page))

    @idempotent(projection=_certification_projection)
    def post(self, request):
        try:
            item = certifications.record(_body(request), actor=request.user)
        except SianError as exc:
            return _error(exc)
        return Response(certifications.body(item), status=status.HTTP_201_CREATED)


class SianCertificationDetailView(APIView):
    """GET (STAFF): one certification with its C9 line."""

    permission_classes = [roles_required(*STAFF)]

    def get(self, request, pk):
        item = certifications.queryset({}).filter(pk=pk).first()
        if item is None:
            return Response({"detail": "Certificazione non trovata.", "code": "not_found"}, status=status.HTTP_404_NOT_FOUND)
        return Response(certifications.body(item))


class SianCertificationVoidView(APIView):
    """POST ``{reason}`` (ADMINS): the certification voided; its draft is cancelled, a line already
    sent gets a cancellation. 409 ``already_voided``, ``certification_in_use``."""

    permission_classes = [roles_required(*ADMINS)]

    @idempotent(projection=_certification_projection)
    def post(self, request, pk):
        try:
            item = certifications.void(pk, reason=_body(request).get("reason"), actor=request.user)
        except SianError as exc:
            return _error(exc)
        return Response(certifications.body(item))


urlpatterns = [
    path("sian/certifications/", SianCertificationListView.as_view(), name="sian-certifications"),
    path("sian/certifications/<int:pk>/", SianCertificationDetailView.as_view(), name="sian-certification-detail"),
    path("sian/certifications/<int:pk>/void/", SianCertificationVoidView.as_view(), name="sian-certification-void"),
    path("sian/classifications/", SianClassificationListView.as_view(), name="sian-classifications"),
    path("sian/classifications/<int:pk>/", SianClassificationDetailView.as_view(), name="sian-classification-detail"),
    path("sian/classifications/<int:pk>/reverse/", SianClassificationReverseView.as_view(), name="sian-classification-reverse"),
    path("sian/operations/", SianOperationListView.as_view(), name="sian-operations"),
    path("sian/operations/check/", SianCheckView.as_view(), name="sian-operations-check"),
    path("sian/operations/confirm/", SianConfirmView.as_view(), name="sian-operations-confirm"),
    path("sian/operations/manual/", SianManualView.as_view(), name="sian-operations-manual"),
    path("sian/operations/rebuild/", SianRebuildView.as_view(), name="sian-operations-rebuild"),
    path("sian/operations/<int:pk>/", SianOperationDetailView.as_view(), name="sian-operation-detail"),
    path("sian/operations/<int:pk>/unconfirm/", SianUnconfirmView.as_view(), name="sian-operation-unconfirm"),
    path("sian/operations/<int:pk>/discard/", SianDiscardView.as_view(), name="sian-operation-discard"),
    path("sian/operations/<int:pk>/rettifica/", SianRettificaView.as_view(), name="sian-operation-rettifica"),
    path("sian/submissions/", SianSubmissionListView.as_view(), name="sian-submissions"),
    path("sian/submissions/<int:pk>/", SianSubmissionDetailView.as_view(), name="sian-submission-detail"),
    path("sian/submissions/<int:pk>/file/", SianSubmissionFileView.as_view(), name="sian-submission-file"),
    path("sian/submissions/<int:pk>/uploaded/", SianSubmissionUploadedView.as_view(), name="sian-submission-uploaded"),
    path("sian/submissions/<int:pk>/outcome/", SianSubmissionOutcomeView.as_view(), name="sian-submission-outcome"),
    path("sian/codes/", SianCodeListView.as_view(), name="sian-codes"),
    path("sian/codes/<int:pk>/", SianCodeDetailView.as_view(), name="sian-code-detail"),
    path("sian/deadlines/", SianDeadlinesView.as_view(), name="sian-deadlines"),
    path("customers/<int:pk>/sian-subject/", CustomerSianSubjectView.as_view(), name="customer-sian-subject"),
    path("admin-policy/sian/", SianPolicyView.as_view(), name="admin-policy-sian"),
]
