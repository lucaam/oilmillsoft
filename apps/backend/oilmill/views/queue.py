from datetime import timedelta
from decimal import ROUND_HALF_UP, Decimal, InvalidOperation
from types import SimpleNamespace

from django.contrib.auth import get_user_model
from django.db import transaction
from django.db.models import Exists, OuterRef, Prefetch, Sum
from django.utils import timezone
from django.utils.dateparse import parse_datetime
from rest_framework import status, viewsets
from rest_framework.decorators import action
from rest_framework.response import Response

from .. import idempotency
from ..audit_retention import retention_cutoff
from ..idempotency import idempotent
from ..models import (
    AppConfiguration,
    AuditEvent,
    Customer,
    MillingBatch,
    PartitaCharge,
    QueueTicket,
    UserProfile,
    Weighing,
)
from ..permissions import QUEUE_OPERATORS, roles_required
from ..preconditions import expected_version, with_etag
from ..serializers import (
    MillingBatchSerializer,
    QueueTicketSerializer,
    StaffSummariesViewMixin,
)
from ..services import compliance, credits, stock
from ..services import oil as oil_service
from ..services import queue as queue_service
from ..services.partita import GROUP_FIELDS, PartitaError, group_identity, group_of

User = get_user_model()
from .common import (
    _has_any_role,
    _record_audit_event,
    _role_forbidden,
    error_response,
)

# wave E (docs/specs/amministrazione-sian-pacchetti.md §1.5): refusals raised by the seams of the
# queue service, answered as ``{"detail", "code", **extra}`` with their status
SEAM_ERRORS = (compliance.ComplianceError, stock.StockError, credits.CreditError)
DESTINATIONS = ("t0a", "t0b", "own")  # WH-P: "own", the tank of an own milling (services.purchases)
MAX_OVERRIDE_REASON = 1000  # a sanity bound; the guard applies the rule (ADM-1: 10 to 200 characters)


class QueueTicketViewSet(StaffSummariesViewMixin, viewsets.ModelViewSet):
    # weighings: ids and provenance only, for the serializer's list and the partita's
    # provenance (it was one query per ticket); has_charge_lines: whether the partita has F3
    # charge lines, for ``has_charges`` (a subquery, not a query per ticket)
    queryset = (
        QueueTicket.objects.select_related("customer", "batch", "batch__storage_tank", "batch__line", "campaign", "settlement",
                                           "booking__slot")
        .prefetch_related(
            Prefetch(
                "weighings",
                queryset=Weighing.objects.select_related("cultivar").only(
                    "id", "queue_ticket_id", "is_organic", "certification", "certification_name", "cultivar__name"
                ),
            )
        )
        .annotate(has_charge_lines=Exists(PartitaCharge.objects.filter(ticket=OuterRef("pk"))))
    )
    serializer_class = QueueTicketSerializer
    permission_classes = [roles_required(*QUEUE_OPERATORS)]
    # numbers restart every campaign: filter by ``campaign__label`` together with ``queue_number``
    # wave H (H0-1): ``account`` (third_party, own) for the own partite of the purchases page
    filterset_fields = ["status", "queue_number", "campaign__label", "customer__customer_number", "account"]

    def list(self, request, *args, **kwargs):
        err = self._require_queue_manager(request)
        if err:
            return err
        scope = request.query_params.get("scope")
        if scope in ("active", "archived"):
            return Response(self.get_serializer(self._scoped_queryset(scope), many=True).data)
        return super().list(request, *args, **kwargs)

    # Ticket chiusi da piu' di questi giorni sono considerati archiviati.
    ARCHIVE_AFTER_DAYS = 2

    def _scoped_queryset(self, scope):
        # a ready partita stays on the board until it is picked up: only from the board it is delivered
        now = timezone.now()
        archive_cutoff = now - timedelta(days=self.ARCHIVE_AFTER_DAYS)
        qs = self.filter_queryset(self.get_queryset())
        if scope == "active":
            return qs.exclude(status=QueueTicket.STATUS_COLLECTED, updated_at__lt=archive_cutoff)

        qs = qs.filter(status=QueueTicket.STATUS_COLLECTED, updated_at__lt=archive_cutoff).order_by("-updated_at")
        config = AppConfiguration.get_current()
        limit = max(0, int(config.archived_view_limit or 0))
        if config.archived_view_mode == AppConfiguration.ARCHIVE_VIEW_COUNT:
            return qs[:limit]
        return qs.filter(updated_at__gte=now - timedelta(days=limit))

    def retrieve(self, request, *args, **kwargs):
        err = self._require_queue_manager(request)
        if err:
            return err
        return super().retrieve(request, *args, **kwargs)

    def create(self, request, *args, **kwargs):
        # a partita typed by hand, like enqueue-customer (numbering, due date and audit of
        # the queue service: the generic create bypassed them)
        return self.enqueue_customer(request)

    def update(self, request, *args, **kwargs):
        err = self._require_queue_manager(request)
        if err:
            return err
        partial = kwargs.pop("partial", False)
        serializer = self.get_serializer(self.get_object(), data=request.data, partial=partial)
        serializer.is_valid(raise_exception=True)
        with transaction.atomic():
            # under the row lock, and only the changed fields: a full save from the instance
            # loaded before a concurrent attach/transition wrote stale kilos or status back
            ticket = QueueTicket.objects.select_for_update().get(pk=serializer.instance.pk)
            locked = self.get_serializer(ticket, data=request.data, partial=partial)
            locked.is_valid(raise_exception=True)  # the invariants, against the locked row
            changes = {field: value for field, value in locked.validated_data.items() if getattr(ticket, field) != value}
            if {"customer", "olives_kg"} & set(changes) and ticket.status not in queue_service.REMOVABLE:
                return Response(
                    {"detail": "Cliente e kg di una partita si correggono solo prima della molitura."},
                    status=status.HTTP_409_CONFLICT,
                )
            if {"customer", "olives_kg"} & set(changes) and ticket.charges_closed_at is not None:
                # F3: the closed charges priced this customer and these kilos
                return Response(
                    {"detail": "Gli addebiti della partita sono chiusi: un amministratore deve riaprirli prima.",
                     "code": "charges_closed"},
                    status=status.HTTP_409_CONFLICT,
                )
            if changes:
                before = {field: str(getattr(ticket, field)) for field in changes}
                for field, value in changes.items():
                    setattr(ticket, field, value)
                ticket.save(update_fields=[*changes, "updated_at"])
                _record_audit_event(
                    "queue.edited",
                    {"ticket_id": ticket.id, "fields": sorted(changes)},
                    actor=request.user,
                    target=ticket,
                    before=before,
                    after={field: str(getattr(ticket, field)) for field in changes},
                )
        return Response(self.get_serializer(ticket).data)

    def partial_update(self, request, *args, **kwargs):
        err = self._require_queue_manager(request)
        if err:
            return err
        return super().partial_update(request, *args, **kwargs)

    def destroy(self, request, *args, **kwargs):
        # same rules and audit as the "remove" action (a plain delete freed milled deliveries);
        # a REST DELETE keeps answering 204 (the event id is for the page's undo, via remove)
        response = self.remove(request, pk=kwargs.get("pk"))
        return Response(status=status.HTTP_204_NO_CONTENT) if response.status_code == 200 else response

    @action(detail=True, methods=["post"], url_path="start-milling")
    def start_milling(self, request, pk=None):
        err = self._require_queue_manager(request)
        if err:
            return err
        self.get_object()  # 404 when missing
        return self._transition_response(request, pk, QueueTicket.STATUS_MILLING)

    def _queue_call(self, operation, *args, **kwargs):
        """The service's refusals as ``{"detail", "code", ...extra}``. Whether deliveries are
        already enqueued is decided by services.queue.enqueue_request under their row locks
        (409 ``already_enqueued`` only when they are all in that partita): a PartitaError
        reaching here is a plain 400."""
        try:
            return operation(*args, **kwargs), None
        except (queue_service.QueueError, *SEAM_ERRORS) as exc:
            # wave E: the refusals of the compliance guard, the stock and the credits, as theirs
            return None, Response(exc.as_dict(), status=exc.status)
        except PartitaError as exc:
            if exc.status != status.HTTP_400_BAD_REQUEST:  # a conflict (charges_closed)
                return None, Response({"detail": str(exc), "code": exc.code, "queue_ticket_id": exc.queue_ticket_id},
                                      status=exc.status)
            return None, error_response(str(exc), "invalid_partita")
        except oil_service.OilError as exc:
            return None, error_response(str(exc), "invalid_oil")

    def _transition_response(self, request, pk, next_status, **kwargs):
        """``{status, ticket_id, event_id, already_applied}``, plus ``warnings`` when there are
        any (wave E: the compliance guard's on a start, ``credits.pickup_warnings`` on a pickup).
        The pickup warnings are computed in the move's transaction: a refusal rolls it back."""

        def move():
            with transaction.atomic():
                ticket, event = queue_service.transition(pk, next_status, actor=request.user, **kwargs)
                warnings = list(getattr(ticket, "warnings", None) or [])
                if event is not None and ticket.status == QueueTicket.STATUS_COLLECTED:
                    warnings.extend(credits.pickup_warnings(ticket, user=request.user) or [])
                return ticket, event, warnings

        result, error = self._queue_call(move)
        if error:
            return error
        ticket, event, warnings = result
        # ``undoable``: whether the header's undo may be offered (a completion whose oil is locked by
        # the policy, domain review A4, is not: its oil changes only through a correction)
        body = {"status": ticket.status, "ticket_id": ticket.id, "event_id": event.id if event else None,
                "already_applied": getattr(ticket, "already_applied", False), "undoable": bool(event and event.undoable)}
        if warnings:
            body["warnings"] = warnings
        return Response(body)

    def _require_queue_manager(self, request):
        if not _has_any_role(request.user, UserProfile.ROLE_SUPERUSER, UserProfile.ROLE_ADMIN, UserProfile.ROLE_OFFICE, UserProfile.ROLE_TABLET):
            return _role_forbidden("Solo superuser, amministratori e operatori coda possono eseguire questa azione.")
        return None

    @action(detail=False, methods=["post"], url_path="enqueue-customer")
    @idempotent()
    def enqueue_customer(self, request):
        """A partita typed by hand (kilos given, no weighings recorded). Accepts
        ``Idempotency-Key`` (offline outbox)."""
        err = self._require_queue_manager(request)
        if err:
            return err
        customer, error = self._customer_from(request)
        if error:
            return error
        try:
            olives_kg = _optional_non_negative_decimal(request.data.get("olives_kg"), "olives_kg", "0.01", "99999999.99") or Decimal("0")
        except ValueError as exc:
            return error_response(str(exc), "invalid_kg")
        result, error = self._queue_call(queue_service.enqueue_manual, customer, olives_kg, actor=request.user)
        if error:
            return error
        return self._enqueued_response(*result)

    @action(detail=False, methods=["post"], url_path="enqueue-weighings")
    @idempotent()
    def enqueue_weighings(self, request):
        """One partita with every validated delivery of the customer not yet in the queue
        (the suggestions' "accoda": it used to enqueue only the first weighing).

        A partita never mixes provenance groups (F2): the body may carry a suggestion's
        ``group`` keys at the top level (``is_organic``, ``certification``,
        ``certification_name``; other keys are ignored) and only those deliveries are
        enqueued. Without them the deliveries must form a single group, else 400 with the
        ``groups`` to choose from.

        Accepts ``Idempotency-Key`` and ``weighing_ids`` (the offline client always sends
        them: only those deliveries count, the group keys are then ignored). The rules, 409
        ``already_enqueued`` and 400 ``nothing_to_enqueue`` included, are in
        services.queue.enqueue_request."""
        err = self._require_queue_manager(request)
        if err:
            return err
        customer, error = self._customer_from(request)
        if error:
            return error
        try:
            weighing_ids = _weighing_ids_from(request.data)
            group = None if weighing_ids is not None else _group_from(request.data)
            target = target_from(request.data)
        except _BadRequest as exc:
            return error_response(str(exc), exc.code)
        except ValueError as exc:
            return error_response(str(exc), "invalid_group")
        result, error = self._queue_call(queue_service.enqueue_request, customer, actor=request.user,
                                         weighing_ids=weighing_ids, group=group, target=target)
        if error:
            return error
        return self._enqueued_response(*result)

    @action(detail=True, methods=["post"], url_path="attach-weighings")
    @idempotent()
    def attach_weighings(self, request, pk=None):
        """``weighing_ids``: free deliveries of the customer into this partita before milling (undoable)."""
        try:
            weighing_ids = _weighing_ids_from(request.data)
        except _BadRequest as exc:
            return error_response(str(exc), exc.code)
        if weighing_ids is None:
            return error_response("Indica le pesate da aggiungere alla partita.", "invalid_weighing_ids")
        result, error = self._queue_call(queue_service.attach, int(pk), weighing_ids, actor=request.user)
        if error:
            return error
        return self._enqueued_response(*result)

    def _customer_from(self, request):
        customer_id = request.data.get("customer_id")
        if not customer_id:
            return None, error_response("customer_id obbligatorio", "customer_required")
        try:
            customer = Customer.objects.filter(pk=int(customer_id)).first()
        except (TypeError, ValueError):
            return None, error_response("customer_id non valido", "customer_required")
        if customer is None:
            return None, Response({"detail": "Cliente non trovato", "code": "not_found"}, status=status.HTTP_404_NOT_FOUND)
        return customer, None

    @staticmethod
    def _enqueued_response(ticket, event):
        """201 for a new partita, 200 with ``attached`` when the deliveries joined one."""
        attached = event is not None and event.event_type == "queue.weighings_attached"
        return Response(
            {"id": ticket.id, "queue_ticket_id": ticket.id, "queue_number": ticket.queue_number, "status": ticket.status,
             "olives_kg": str(ticket.olives_kg), "weighing_ids": list(ticket.weighings.values_list("id", flat=True)),
             "event_id": event.id if event else None, "attached": attached},
            status=status.HTTP_200_OK if attached else status.HTTP_201_CREATED,
        )

    @action(detail=False, methods=["get"], url_path="history")
    def history(self, request):
        err = self._require_queue_manager(request)
        if err:
            return err

        # Retention purge runs in the scheduled task purge_audit_events, never on a read.
        try:
            limit = max(1, min(int(request.query_params.get("limit", 40)), 100))
        except (TypeError, ValueError):
            return Response({"detail": "Parametro limit non valido."}, status=status.HTTP_400_BAD_REQUEST)
        qs = AuditEvent.objects.filter(event_type__startswith="queue.")
        cutoff = retention_cutoff()
        if cutoff is not None:
            qs = qs.filter(created_at__gte=cutoff)
        events = qs.order_by("-created_at")[:limit]
        return Response([
            {
                "id": event.id,
                "event_type": event.event_type,
                "payload": event.payload,
                "created_at": event.created_at,
            }
            for event in events
        ])

    @action(detail=False, methods=["post"], url_path="undo")
    def undo(self, request):
        """Undo a queue operation by its audit event id (``ticket_id``: its last undoable
        event, for older clients). Applied only while the ticket is still as the event left
        it, otherwise 409."""
        err = self._require_queue_manager(request)
        if err:
            return err
        event_id = request.data.get("event_id")
        if not event_id:
            ticket_id = request.data.get("ticket_id")
            if ticket_id is None:
                return error_response("event_id o ticket_id obbligatorio.", "invalid_request")
            try:
                ticket_id = int(ticket_id)
            except (TypeError, ValueError):
                return error_response("ticket_id non valido.", "invalid_request")
            event = queue_service.latest_undoable_event(ticket_id)
            if event is None:
                return Response({"detail": "Nessun evento coda annullabile trovato per questo ticket.", "code": "not_found"}, status=status.HTTP_404_NOT_FOUND)
            event_id = event.id
        detail, error = self._queue_call(queue_service.undo, event_id, actor=request.user)
        return error or Response({"detail": detail})

    SUGGESTIONS_LIMIT = 20

    @action(detail=False, methods=["get"], url_path="suggestions")
    def suggestions(self, request):
        """FIFO list of the partite to form: validated deliveries not in the queue yet, one
        suggestion per (customer, provenance group) with total kg and earliest validation.
        ``group`` ({is_organic, certification, certification_name}) goes back to
        enqueue-weighings as it is (F2: organic or certified olives are milled apart), and so
        does ``weighing_ids``: every delivery of the suggestion, by id (the offline client
        enqueues exactly those; ``weighing_id``, the first one, stays for older callers)."""
        err = self._require_queue_manager(request)
        if err:
            return err

        from django.contrib.postgres.aggregates import ArrayAgg
        from django.db.models import Count, Min

        # wave H: the own deliveries (conto proprio) are not suggested for a customer's partita
        qs = Weighing.objects.filter(is_validated=True, queue_ticket__isnull=True, customer__isnull=False,
                                     account=Weighing.ACCOUNT_THIRD_PARTY)
        rows = qs.values("customer", *GROUP_FIELDS).annotate(
            total_kg=Sum("net_kg"),
            first_validated=Min("validated_at"),
            first_weighing_id=Min("id"),
            weighings_count=Count("id"),
            weighing_ids=ArrayAgg("id"),
        ).order_by()
        # merged by the service's group key (blanks and a name without certification do not
        # make a group of their own)
        groups = {}
        for row in rows:
            key = (row["customer"], group_identity(SimpleNamespace(**{field: row[field] for field in GROUP_FIELDS})))
            merged = groups.get(key)
            if merged is None:
                groups[key] = dict(row)
                continue
            merged["total_kg"] = (merged["total_kg"] or 0) + (row["total_kg"] or 0)
            merged["weighings_count"] += row["weighings_count"]
            merged["weighing_ids"] = [*merged["weighing_ids"], *row["weighing_ids"]]
            if row["first_weighing_id"] < merged["first_weighing_id"]:  # the name as the first delivery has it
                merged.update({field: row[field] for field in GROUP_FIELDS}, first_weighing_id=row["first_weighing_id"])
            if row["first_validated"] is not None and (merged["first_validated"] is None or row["first_validated"] < merged["first_validated"]):
                merged["first_validated"] = row["first_validated"]
        ordered = sorted(
            groups.items(),
            key=lambda item: (item[1]["first_validated"] is None, item[1]["first_validated"] or timezone.now(), item[1]["first_weighing_id"]),
        )[: self.SUGGESTIONS_LIMIT]

        config = AppConfiguration.get_current()
        customers = {c.id: c for c in Customer.objects.filter(id__in={customer_id for (customer_id, _key), _row in ordered})}

        results = []
        for (cid, _key), item in ordered:
            cust = customers.get(cid)
            if not cust:
                continue
            first_validated = item.get("first_validated")
            # same deadline as the partita it becomes; none when no deadline is configured
            # (0 days used to mark every suggestion overdue)
            due_date = queue_service.due_date_after(first_validated, days=config.milling_due_days)
            results.append(
                {
                    "customer_id": cid,
                    "customer_number": cust.customer_number,
                    "full_name": cust.full_name,
                    "total_kg": str(Decimal(item.get("total_kg") or 0).quantize(Decimal("0.001"))),
                    "first_validated": first_validated,
                    "weighing_id": item.get("first_weighing_id"),  # older callers
                    "weighing_ids": sorted(item.get("weighing_ids") or []),
                    "weighings_count": item.get("weighings_count", 0),
                    "due_date": due_date,
                    "is_overdue": bool(due_date and due_date <= timezone.now()),
                    "group": group_of(SimpleNamespace(**{field: item[field] for field in GROUP_FIELDS})),
                }
            )

        return Response(results)

    @action(detail=True, methods=["post"], url_path="set-status")
    @idempotent()
    def set_status(self, request, pk=None):
        """Move the ticket to ``status`` (with the oil on a completion). Offline replays
        (``Idempotency-Key``) add ``expect_status``, the state the client saw (409
        ``stale_status`` when it changed; 200 ``already_applied: true`` when the ticket is
        already in ``status``), and ``occurred_at``, the time of the fact (ISO 8601 with
        offset, from OFFLINE_MAX_AGE_HOURS ago to 2 minutes ahead). Answers ``{status, ticket_id,
        event_id, already_applied}``.

        Wave E: ``override_reason`` (the reason to start a milling the compliance guard would
        stop), ``destination`` (``t0a``/``t0b``) and ``tank_id`` (the oil of a completion); the
        guard's refusals keep their status and code (409 ``fascicolo_required``), and
        ``warnings`` is in the body when there are any."""
        err = self._require_queue_manager(request)
        if err:
            return err
        self.get_object()  # 404 when missing
        statuses = {value for value, _label in QueueTicket.STATUS_CHOICES}
        next_status = (request.data.get("status") or "").strip()
        if next_status not in statuses:
            return error_response("Stato non valido", "invalid_status")
        expect_status = request.data.get("expect_status")
        if expect_status in (None, ""):
            expect_status = None
        elif expect_status not in statuses:
            return error_response("expect_status non valido: indica uno stato della coda.", "invalid_expect_status")
        try:
            occurred_at = _occurred_at(request.data.get("occurred_at"))
            oil = _oil_inputs(request)
            seams = {"override_reason": _override_reason(request.data), **_destination_from(request.data),
                     "line_id": _line_id_from(request.data)}
        except _BadRequest as exc:
            return error_response(str(exc), exc.code)
        except ValueError as exc:
            return error_response(str(exc), "invalid_oil")
        return self._transition_response(request, pk, next_status, expect_status=expect_status, occurred_at=occurred_at,
                                         allow_already_applied=True, **oil, **seams)

    @action(detail=False, methods=["get"], url_path="transitions", permission_classes=[roles_required(*QUEUE_OPERATORS)])
    def transitions(self, request):
        """``{transitions: {status: [next...]}, removable: [status...]}`` from the queue
        service: the offline client computes its optimistic buttons from it."""
        return Response(queue_service.transitions_map())

    @action(detail=True, methods=["post"], url_path="remove")
    def remove(self, request, pk=None):
        err = self._require_queue_manager(request)
        if err:
            return err
        self.get_object()  # 404 when missing
        event, error = self._queue_call(queue_service.remove, pk, actor=request.user)
        if error:
            return error
        # the audit event in the body, like enqueue and set-status: the page registers its undo
        # with it (a 204 with a custom header was unreadable through the shared API client)
        return Response({"event_id": event.id if event else None})

    @action(detail=False, methods=["post"], url_path="advance-queue")
    def advance_queue(self, request):
        """Complete the longest-running milling ticket (recording the oil produced, when given)
        and start as many queued tickets as the free milling capacity allows.
        ``expected_completed_id``: the id the client expects to complete (409 ``already_advanced``
        otherwise), ``null`` when it expects none (409 ``stale_status`` if one would complete),
        absent for no check.

        Wave E: ``destination`` and ``tank_id`` for the completed milling; ``skipped:
        [{ticket_id, code}]`` (left queued by the compliance guard) and ``warnings`` are in the
        body only when they are not empty."""
        err = self._require_queue_manager(request)
        if err:
            return err
        try:
            oil = _oil_inputs(request)
            destination = _destination_from(request.data)
        except _BadRequest as exc:
            return error_response(str(exc), exc.code)
        except ValueError as exc:
            return error_response(str(exc), "invalid_oil")
        # absent key: no check (older clients); null: nothing should complete; an id: that one
        expected = request.data.get("expected_completed_id", queue_service.ADVANCE_UNCHECKED)
        if expected not in (None, queue_service.ADVANCE_UNCHECKED):
            try:
                if isinstance(expected, bool):
                    raise TypeError
                expected = int(expected)
            except (TypeError, ValueError):
                return error_response("expected_completed_id non valido: indica l'id di una partita o null.", "invalid_expected_completed_id")
        result, error = self._queue_call(queue_service.advance, actor=request.user, **oil, **destination,
                                         expected_completed_id=expected)
        if error:
            return error
        result, event = result
        return Response({**result, "event_id": event.id if event else None}, status=status.HTTP_200_OK)


def _oil_inputs(request):
    """The oil of a request (F1): ``oil_kg`` or ``oil_liters`` (both: ValueError, a 400), or the
    legacy ``oil_yield_l_per_kg``; quantized and bounded like the columns (services.oil)."""
    return oil_service.parse_inputs(request.data)


class _BadRequest(ValueError):
    def __init__(self, message, code):
        super().__init__(message)
        self.code = code


MAX_WEIGHING_IDS = 500


def _weighing_ids_from(data):
    """``weighing_ids`` of an enqueue: None when absent; a list of distinct positive integers
    (at most MAX_WEIGHING_IDS); otherwise _BadRequest ``invalid_weighing_ids``."""
    if "weighing_ids" not in data:
        return None
    value = data.get("weighing_ids")
    if (
        not isinstance(value, list) or not value or len(value) > MAX_WEIGHING_IDS
        or any(isinstance(item, bool) or not isinstance(item, int) or item <= 0 for item in value)
    ):
        raise _BadRequest(f"weighing_ids: elenco di id di pesata (da 1 a {MAX_WEIGHING_IDS}).", "invalid_weighing_ids")
    return sorted(set(value))


def target_from(data):
    """The partita an enqueue goes to: ``target: "new"``, ``target_ticket_id`` (an id) or None (the automatic
    rule); otherwise _BadRequest ``invalid_target``."""
    target, ticket_id = data.get("target"), data.get("target_ticket_id")
    if target is not None and ticket_id is not None:
        raise _BadRequest("Indica una partita nuova oppure quella a cui aggiungere le pesate, non entrambe.", "invalid_target")
    if target is not None:
        if target != "new":
            raise _BadRequest("La destinazione dell'accodamento è \"new\" o l'id di una partita.", "invalid_target")
        return "new"
    if ticket_id is None:
        return None
    if isinstance(ticket_id, bool) or not isinstance(ticket_id, int) or ticket_id <= 0:
        raise _BadRequest("La partita indicata non è valida.", "invalid_target")
    return ticket_id


def _occurred_at(value):
    """``occurred_at`` of a move: None when absent; an aware datetime from
    services.queue.occurred_at_max_age() ago (OFFLINE_MAX_AGE_HOURS) to OCCURRED_AT_MAX_AHEAD
    from now; otherwise _BadRequest (``occurred_at_invalid``, ``occurred_at_out_of_range``)."""
    if value in (None, ""):
        return None
    try:
        moment = parse_datetime(value.strip()) if isinstance(value, str) else None
    except ValueError:  # well formed but impossible (month 13)
        moment = None
    if moment is None or moment.tzinfo is None:
        raise _BadRequest("occurred_at: data e ora ISO 8601 con fuso orario (es. 2026-11-12T10:03:12+01:00).", "occurred_at_invalid")
    now = timezone.now()
    max_age = queue_service.occurred_at_max_age()
    if not now - max_age <= moment <= now + queue_service.OCCURRED_AT_MAX_AHEAD:
        hours = int(max_age.total_seconds() // 3600)
        raise _BadRequest(f"occurred_at fuori dall'intervallo accettato (ultime {hours} ore, al massimo 2 minuti avanti).",
                          "occurred_at_out_of_range")
    return moment


def _override_reason(data):
    """``override_reason`` of a move (wave E): None when absent or blank; a text otherwise
    (_BadRequest ``invalid_override_reason``). With ``override_reason_code`` (and
    ``override_reason_date``) the structured reason of the domain review (A8): ``{reason_code,
    reason_date, reason}``. Its rules (codes, dates, length, when it is needed) are the compliance
    guard's."""
    value = data.get("override_reason")
    code = data.get("override_reason_code")
    day = data.get("override_reason_date")
    if value is not None and (not isinstance(value, str) or len(value) > MAX_OVERRIDE_REASON):
        raise _BadRequest(f"override_reason: testo di al massimo {MAX_OVERRIDE_REASON} caratteri.", "invalid_override_reason")
    for name, extra in (("override_reason_code", code), ("override_reason_date", day)):
        if extra is not None and (not isinstance(extra, str) or len(extra) > 32):
            raise _BadRequest(f"{name}: un codice o una data (AAAA-MM-GG).", "invalid_override_reason")
    if (code or "").strip() or (day or "").strip():
        return {"reason_code": code, "reason_date": day, "reason": value or ""}
    if value is None:
        return None
    return value if value.strip() else None


def _destination_from(data):
    """``{"destination", "tank_id"}`` of a completion (wave E, services.stock): ``destination``
    ``t0a``/``t0b`` or None, ``tank_id`` a positive integer or None; otherwise _BadRequest
    (``invalid_destination``, ``invalid_tank_id``). Whether they fit the partita is decided by
    ``stock.on_milling_completed``."""
    destination = data.get("destination")
    if destination in (None, ""):
        destination = None
    elif not isinstance(destination, str) or destination.strip().lower() not in DESTINATIONS:
        raise _BadRequest("destination: 't0a' (restituzione immediata), 't0b' (in deposito) o 'own' (conto proprio).",
                          "invalid_destination")
    else:
        destination = destination.strip().lower()
    tank_id = data.get("tank_id")
    if tank_id in (None, ""):
        tank_id = None
    else:
        try:
            if isinstance(tank_id, (bool, float)):
                raise TypeError
            tank_id = int(tank_id)
        except (TypeError, ValueError):
            tank_id = 0
        if tank_id <= 0:
            raise _BadRequest("tank_id: l'id di una botte.", "invalid_tank_id")
    return {"destination": destination, "tank_id": tank_id}


def _line_id_from(data):
    """``line_id`` of a start or a completion: None when absent, an id otherwise (_BadRequest ``invalid_line``)."""
    value = data.get("line_id")
    if value in (None, ""):
        return None
    if isinstance(value, bool) or not isinstance(value, int) or value <= 0:
        raise _BadRequest("La linea indicata non esiste o non è attiva.", "invalid_line")
    return value


def _group_from(data):
    """The provenance group of an enqueue request (``suggestion.group`` sent back at the top
    level): only the keys present, validated; None when there is none."""
    group = {}
    if "is_organic" in data:
        value = data.get("is_organic")
        if isinstance(value, bool):
            group["is_organic"] = value
        elif str(value).strip().lower() in ("true", "1", "yes"):
            group["is_organic"] = True
        elif str(value).strip().lower() in ("false", "0", "no", ""):
            group["is_organic"] = False
        else:
            raise ValueError("is_organic deve essere true o false.")
    if "certification" in data:
        value = data.get("certification") or ""
        if not isinstance(value, str) or value.strip().lower() not in ("", Weighing.CERTIFICATION_DOP, Weighing.CERTIFICATION_IGP):
            raise ValueError("certification deve essere vuota, 'dop' o 'igp'.")
        group["certification"] = value.strip().lower()
    if "certification_name" in data:
        value = data.get("certification_name") or ""
        if not isinstance(value, str) or len(value.strip()) > 120:
            raise ValueError("certification_name: testo di al massimo 120 caratteri.")
        group["certification_name"] = value.strip()
    return group or None


def _optional_non_negative_decimal(value, field_name, quantum, max_value):
    """Parse an optional user number: >= 0, below the column limit, quantized like the column."""
    if value in (None, ""):
        return None
    try:
        number = Decimal(str(value))
    except (InvalidOperation, ValueError):
        raise ValueError(f"{field_name} deve essere un numero.") from None
    if not number.is_finite() or number < 0:
        raise ValueError(f"{field_name} deve essere un numero maggiore o uguale a zero.")
    try:
        number = number.quantize(Decimal(quantum), rounding=ROUND_HALF_UP)
    except InvalidOperation:  # more digits than the decimal context (e.g. 1e30): far too big
        raise ValueError(f"{field_name} supera il valore massimo consentito ({max_value}).") from None
    if number > Decimal(max_value):
        raise ValueError(f"{field_name} supera il valore massimo consentito ({max_value}).")
    return number


class MillingBatchViewSet(viewsets.ModelViewSet):
    """Read the millings; PATCH records the oil (``oil_kg`` or ``oil_liters``, or the legacy
    yield, and notes) through the queue service, under lock and audited (F1). Batches are
    created and closed by the queue transitions and never deleted: a DELETE erased the oil
    and the milling history. Queue operators only (it was IsAuthenticated with the roles
    checked in the methods)."""

    queryset = MillingBatch.objects.select_related("ticket", "ticket__customer", "storage_tank", "line").all()
    serializer_class = MillingBatchSerializer
    permission_classes = [roles_required(*QUEUE_OPERATORS)]
    http_method_names = ["get", "patch", "head", "options"]

    def retrieve(self, request, *args, **kwargs):
        batch = self.get_object()
        return with_etag(Response(self.get_serializer(batch).data), batch)

    @idempotent(projection=idempotency.BATCH_PROJECTION)
    def partial_update(self, request, *args, **kwargs):
        """Accepts ``Idempotency-Key`` and ``If-Match: "<version>"`` (412 ``version_mismatch``
        when the oil changed meanwhile; 409 ``not_editable`` outside milling)."""
        batch = self.get_object()
        version = expected_version(request)
        try:
            oil = _oil_inputs(request)
        except ValueError as exc:
            return error_response(str(exc), "invalid_oil")
        notes = request.data.get("notes")
        if notes is not None and not isinstance(notes, str):
            return error_response("notes deve essere un testo.", "invalid_notes")
        try:
            # the tank of a T0B milling follows the oil (services.stock: 409 stock_negative...)
            batch = queue_service.record_oil(batch.id, actor=request.user, notes=notes, expected_version=version, **oil)
        except oil_service.OilError as exc:
            return error_response(str(exc), "invalid_oil")
        return with_etag(Response({**self.get_serializer(batch).data, "warnings": batch.warnings}), batch)

    def update(self, request, *args, **kwargs):
        return self.partial_update(request, *args, **kwargs)


# StorageTankViewSet and TankMovementViewSet: in oilmill.views.tanks (wave E, E0).
