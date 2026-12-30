from datetime import timedelta
from decimal import Decimal
from types import SimpleNamespace

from django.db import transaction
from django.db.models import Exists, OuterRef, Prefetch, Sum
from django.utils import timezone
from django.utils.dateparse import parse_datetime
from rest_framework import mixins, status, viewsets
from rest_framework.decorators import action
from rest_framework.response import Response

from .. import idempotency
from ..audit_retention import within_retention
from ..idempotency import idempotent
from ..models import (
    AppConfiguration,
    AuditEvent,
    Customer,
    MillingBatch,
    PartitaCharge,
    QueueTicket,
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
from ..services.audit import record as audit
from ..services.partita import GROUP_FIELDS, PartitaError, group_identity, group_of, partita_ref
from .common import (
    error_response,
    int_param,
)

# the refusals of the services the queue calls in its transaction
SEAM_ERRORS = (compliance.ComplianceError, stock.StockError, credits.CreditError)
DESTINATIONS = ("t0a", "t0b", "own")  # "own": the tank of an own milling (services.purchases)
MAX_OVERRIDE_REASON = 1000  # a sanity bound: the guard applies the rule (10 to 200 characters)


class QueueTicketViewSet(StaffSummariesViewMixin, mixins.ListModelMixin, mixins.RetrieveModelMixin, viewsets.GenericViewSet):
    """The partite: read, a PATCH of the due date or of a manual partita, moved only by the queue service's actions."""

    # the deliveries' ids and provenance and ``has_charge_lines``: a fixed number of queries per page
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
    # ``account``: the own partite of the purchases page
    filterset_fields = ["status", "queue_number", "campaign__label", "customer__customer_number", "account"]

    def list(self, request, *args, **kwargs):
        scope = request.query_params.get("scope")
        if scope in ("active", "archived"):
            return Response(self.get_serializer(self._scoped_queryset(scope), many=True).data)
        return super().list(request, *args, **kwargs)

    # the collected partite older than this are archived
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

    def partial_update(self, request, *args, **kwargs):
        """The due date, and the customer and kilos of a partita typed by hand, before milling."""
        serializer = self.get_serializer(self.get_object(), data=request.data, partial=True)
        serializer.is_valid(raise_exception=True)
        with transaction.atomic():
            # under the row lock, and only the changed fields: a full save from the instance loaded
            # before a concurrent attach or transition would write stale kilos or status back
            ticket = QueueTicket.objects.select_for_update().get(pk=serializer.instance.pk)
            locked = self.get_serializer(ticket, data=request.data, partial=True)
            locked.is_valid(raise_exception=True)  # the invariants, against the locked row
            changes = {field: value for field, value in locked.validated_data.items() if getattr(ticket, field) != value}
            if {"customer", "olives_kg"} & set(changes) and ticket.status not in queue_service.REMOVABLE:
                return error_response("Cliente e kg di una partita si correggono solo prima della molitura.", "not_editable",
                                      status.HTTP_409_CONFLICT, current_status=ticket.status)
            if {"customer", "olives_kg"} & set(changes) and ticket.charges_closed_at is not None:
                # the closed charges priced this customer and these kilos
                return error_response("Gli addebiti della partita sono chiusi: un amministratore deve riaprirli prima.",
                                      "charges_closed", status.HTTP_409_CONFLICT)
            if changes:
                before = {field: str(getattr(ticket, field)) for field in changes}
                for field, value in changes.items():
                    setattr(ticket, field, value)
                ticket.save(update_fields=[*changes, "updated_at"])
                audit("queue.edited", {"ticket_id": ticket.id, **partita_ref(ticket), "fields": sorted(changes)},
                      actor=request.user, target=ticket, before=before,
                      after={field: str(getattr(ticket, field)) for field in changes})
        return Response(self.get_serializer(ticket).data)

    def _queue_call(self, operation, *args, **kwargs):
        """The refusals of the services as ``{detail, code, ...}`` with their status."""
        try:
            return operation(*args, **kwargs), None
        except (queue_service.QueueError, *SEAM_ERRORS) as exc:
            return None, Response(exc.as_dict(), status=exc.status)
        except PartitaError as exc:
            if exc.status != status.HTTP_400_BAD_REQUEST:  # a conflict (charges_closed)
                return None, error_response(str(exc), code=exc.code, http_status=exc.status, queue_ticket_id=exc.queue_ticket_id)
            return None, error_response(str(exc), "invalid_partita")
        except oil_service.OilError as exc:
            return None, _oil_error(exc)

    def _transition_response(self, request, pk, next_status, **kwargs):
        """``{status, ticket_id, event_id, already_applied, undoable}`` and the move's ``warnings``."""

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
        # ``undoable``: never for a completion whose oil the policy locks (it changes only by a correction)
        body = {"status": ticket.status, "ticket_id": ticket.id, "event_id": event.id if event else None,
                "already_applied": getattr(ticket, "already_applied", False), "undoable": bool(event and event.undoable)}
        if warnings:
            body["warnings"] = warnings
        return Response(body)

    @action(detail=False, methods=["post"], url_path="enqueue-customer")
    @idempotent()
    def enqueue_customer(self, request):
        """A partita typed by hand: its kilos, no weighings."""
        customer, error = self._customer_from(request)
        if error:
            return error
        try:
            olives_kg = oil_service.parse_decimal(request.data.get("olives_kg"), "olives_kg") or Decimal("0")
        except oil_service.OilError as exc:
            return _oil_error(exc, "invalid_kg")
        result, error = self._queue_call(queue_service.enqueue_manual, customer, olives_kg, actor=request.user)
        if error:
            return error
        return self._enqueued_response(*result)

    @action(detail=False, methods=["post"], url_path="enqueue-weighings")
    @idempotent()
    def enqueue_weighings(self, request):
        """Free deliveries of the customer (``weighing_ids``, or a suggestion's ``group``) into a partita."""
        customer, error = self._customer_from(request)
        if error:
            return error
        try:
            weighing_ids = _weighing_ids_from(request.data)
            group = None if weighing_ids is not None else _group_from(request.data)
            target = target_from(request.data)
        except _BadRequest as exc:
            return exc.response()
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
            return exc.response()
        if weighing_ids is None:
            return error_response("Indica le pesate da aggiungere alla partita.", "invalid_weighing_ids", field="weighing_ids")
        result, error = self._queue_call(queue_service.attach, int(pk), weighing_ids, actor=request.user)
        if error:
            return error
        return self._enqueued_response(*result)

    def _customer_from(self, request):
        customer_id = request.data.get("customer_id")
        if not customer_id:
            return None, error_response("Indica il cliente.", "customer_required", field="customer_id")
        try:
            customer = Customer.objects.filter(pk=int(customer_id)).first()
        except (TypeError, ValueError):
            return None, error_response("Il cliente indicato non è valido.", "customer_required", field="customer_id")
        if customer is None:
            return None, error_response("Cliente non trovato.", "not_found", status.HTTP_404_NOT_FOUND, field="customer_id")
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

        # Retention purge runs in the scheduled task purge_audit_events, never on a read.
        limit = max(1, min(int_param(request, "limit") or 40, 100))
        qs = AuditEvent.objects.filter(event_type__startswith="queue.")
        events = within_retention(qs).order_by("-created_at")[:limit]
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
        """Undo a queue operation by its audit event (``ticket_id``: its last undoable one, for older clients)."""
        event_id = request.data.get("event_id")
        if not event_id:
            ticket_id = request.data.get("ticket_id")
            if ticket_id is None:
                return error_response("Indica l'operazione da annullare.", "invalid_request", field="event_id")
            try:
                ticket_id = int(ticket_id)
            except (TypeError, ValueError):
                return error_response("La partita indicata non è valida.", "invalid_request", field="ticket_id")
            event = queue_service.latest_undoable_event(ticket_id)
            if event is None:
                return error_response("Nessun evento coda annullabile trovato per questo ticket.", code="not_found", http_status=status.HTTP_404_NOT_FOUND)
            event_id = event.id
        detail, error = self._queue_call(queue_service.undo, event_id, actor=request.user)
        return error or Response({"detail": detail})

    SUGGESTIONS_LIMIT = 20

    @action(detail=False, methods=["get"], url_path="suggestions")
    def suggestions(self, request):
        """The partite to form, oldest first: one per customer and provenance group, with their ``weighing_ids``."""

        from django.contrib.postgres.aggregates import ArrayAgg
        from django.db.models import Count, Min

        # the own deliveries (conto proprio) never join a customer's partita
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
        # the partite each group may join, for the whole page in a constant number of queries
        joinable = queue_service.joinable_partite(list(Weighing.objects.filter(
            pk__in=[pk for _key, item in ordered for pk in item.get("weighing_ids") or []])))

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
                    "joinable_partite": queue_service.group_joinable([joinable.get(pk) for pk in item.get("weighing_ids") or []]),
                }
            )

        return Response(results)

    @action(detail=True, methods=["post"], url_path="set-status")
    @idempotent()
    def set_status(self, request, pk=None):
        """Move a partita; offline replays send ``expect_status`` and ``occurred_at``."""
        self.get_object()  # 404 when missing
        statuses = {value for value, _label in QueueTicket.STATUS_CHOICES}
        next_status = (request.data.get("status") or "").strip()
        if next_status not in statuses:
            return error_response("Stato non valido.", "invalid_status", field="status")
        expect_status = request.data.get("expect_status")
        if expect_status in (None, ""):
            expect_status = None
        elif expect_status not in statuses:
            return error_response("Lo stato atteso non è uno stato della coda.", "invalid_expect_status", field="expect_status")
        try:
            occurred_at = _occurred_at(request.data.get("occurred_at"))
            oil = _oil_inputs(request)
            seams = {"override_reason": _override_reason(request.data), **_destination_from(request.data),
                     "line_id": _line_id_from(request.data)}
        except _BadRequest as exc:
            return exc.response()
        except oil_service.OilError as exc:
            return _oil_error(exc)
        return self._transition_response(request, pk, next_status, expect_status=expect_status, occurred_at=occurred_at,
                                         allow_already_applied=True, **oil, **seams)

    @action(detail=False, methods=["get"], url_path="transitions", permission_classes=[roles_required(*QUEUE_OPERATORS)])
    def transitions(self, request):
        """The queue's moves, from which the offline client computes its buttons."""
        return Response(queue_service.transitions_map())

    @action(detail=True, methods=["post"], url_path="remove")
    def remove(self, request, pk=None):
        self.get_object()  # 404 when missing
        event, error = self._queue_call(queue_service.remove, pk, actor=request.user)
        if error:
            return error
        # the audit event in the body, like enqueue and set-status: the page registers its undo
        # with it (a 204 with a custom header was unreadable through the shared API client)
        return Response({"event_id": event.id if event else None})

    @action(detail=False, methods=["post"], url_path="advance-queue")
    def advance_queue(self, request):
        """Complete the longest milling and start the queued partite the capacity allows."""
        try:
            oil = _oil_inputs(request)
            destination = _destination_from(request.data)
            line_id = _line_id_from(request.data)
        except _BadRequest as exc:
            return exc.response()
        except oil_service.OilError as exc:
            return _oil_error(exc)
        # absent key: no check (older clients); null: nothing should complete; an id: that one
        expected = request.data.get("expected_completed_id", queue_service.ADVANCE_UNCHECKED)
        if expected not in (None, queue_service.ADVANCE_UNCHECKED):
            try:
                if isinstance(expected, bool):
                    raise TypeError
                expected = int(expected)
            except (TypeError, ValueError):
                return error_response("La partita da completare non è valida: indica il suo id o null.",
                                      "invalid_expected_completed_id", field="expected_completed_id")
        result, error = self._queue_call(queue_service.advance, actor=request.user, **oil, **destination,
                                         expected_completed_id=expected, line_id=line_id)
        if error:
            return error
        result, event = result
        return Response({**result, "event_id": event.id if event else None}, status=status.HTTP_200_OK)


def _oil_inputs(request):
    """The oil of a request: ``oil_kg`` or ``oil_liters`` (not both), or the legacy ``oil_yield_l_per_kg``."""
    return oil_service.parse_inputs(request.data)


def _oil_error(exc, code="invalid_oil"):
    return error_response(str(exc), code, **({"field": exc.field} if exc.field else {}))


class _BadRequest(ValueError):
    def __init__(self, message, code, field=None):
        super().__init__(message)
        self.code = code
        self.field = field

    def response(self):
        return error_response(str(self), self.code, **({"field": self.field} if self.field else {}))


MAX_WEIGHING_IDS = 500


def _weighing_ids_from(data):
    """``weighing_ids`` of a request: None when absent, else 1 to MAX_WEIGHING_IDS distinct positive ids."""
    if "weighing_ids" not in data:
        return None
    value = data.get("weighing_ids")
    if (
        not isinstance(value, list) or not value or len(value) > MAX_WEIGHING_IDS
        or any(isinstance(item, bool) or not isinstance(item, int) or item <= 0 for item in value)
    ):
        raise _BadRequest(f"Indica da 1 a {MAX_WEIGHING_IDS} pesate, con i loro id.", "invalid_weighing_ids", "weighing_ids")
    return sorted(set(value))


def target_from(data):
    """Where an enqueue goes: ``"new"``, the partita ``target_ticket_id`` or None (the automatic rule)."""
    target, ticket_id = data.get("target"), data.get("target_ticket_id")
    if target is not None and ticket_id is not None:
        raise _BadRequest("Indica una partita nuova oppure quella a cui aggiungere le pesate, non entrambe.", "invalid_target", "target")
    if target is not None:
        if target != "new":
            raise _BadRequest("La destinazione dell'accodamento è \"new\" o l'id di una partita.", "invalid_target", "target")
        return "new"
    if ticket_id is None:
        return None
    if isinstance(ticket_id, bool) or not isinstance(ticket_id, int) or ticket_id <= 0:
        raise _BadRequest("La partita indicata non è valida.", "invalid_target", "target_ticket_id")
    return ticket_id


def _occurred_at(value):
    """``occurred_at`` of a move: an aware datetime from OFFLINE_MAX_AGE_HOURS ago to 2 minutes ahead."""
    if value in (None, ""):
        return None
    try:
        moment = parse_datetime(value.strip()) if isinstance(value, str) else None
    except ValueError:  # well formed but impossible (month 13)
        moment = None
    if moment is None or moment.tzinfo is None:
        raise _BadRequest("Il momento del fatto è una data e ora ISO 8601 con il fuso orario (es. 2026-11-12T10:03:12+01:00).",
                          "occurred_at_invalid", "occurred_at")
    now = timezone.now()
    max_age = queue_service.occurred_at_max_age()
    if not now - max_age <= moment <= now + queue_service.OCCURRED_AT_MAX_AHEAD:
        hours = int(max_age.total_seconds() // 3600)
        raise _BadRequest(f"Il momento del fatto è fuori dall'intervallo accettato (ultime {hours} ore, al massimo 2 minuti avanti).",
                          "occurred_at_out_of_range", "occurred_at")
    return moment


def _override_reason(data):
    """Why a milling the compliance guard would stop starts: a text, or ``{reason_code, reason_date, reason}``."""
    value = data.get("override_reason")
    code = data.get("override_reason_code")
    day = data.get("override_reason_date")
    if value is not None and (not isinstance(value, str) or len(value) > MAX_OVERRIDE_REASON):
        raise _BadRequest(f"Il motivo ha al massimo {MAX_OVERRIDE_REASON} caratteri.", "invalid_override_reason", "override_reason")
    for name, extra in (("override_reason_code", code), ("override_reason_date", day)):
        if extra is not None and (not isinstance(extra, str) or len(extra) > 32):
            raise _BadRequest("Il codice del motivo è un testo breve, la sua data è nel formato AAAA-MM-GG.", "invalid_override_reason", name)
    if (code or "").strip() or (day or "").strip():
        return {"reason_code": code, "reason_date": day, "reason": value or ""}
    if value is None:
        return None
    return value if value.strip() else None


def _destination_from(data):
    """``destination`` (t0a, t0b, own) and ``tank_id`` of a completion; whether they fit is the stock's call."""
    destination = data.get("destination")
    if destination in (None, ""):
        destination = None
    elif not isinstance(destination, str) or destination.strip().lower() not in DESTINATIONS:
        raise _BadRequest("La destinazione dell'olio è 't0a' (restituzione immediata), 't0b' (in deposito) o 'own' (conto proprio).",
                          "invalid_destination", "destination")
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
            raise _BadRequest("La botte indicata non è valida.", "invalid_tank_id", "tank_id")
    return {"destination": destination, "tank_id": tank_id}


def _line_id_from(data):
    """``line_id`` of a start or a completion: None when absent, an id otherwise (_BadRequest ``invalid_processing_line``)."""
    value = data.get("line_id")
    if value in (None, ""):
        return None
    if isinstance(value, bool) or not isinstance(value, int) or value <= 0:
        raise _BadRequest("La linea indicata non esiste o non è attiva.", "invalid_processing_line", "line_id")
    return value


def _group_from(data):
    """The provenance group of an enqueue (a suggestion's ``group`` at the top level): the keys present, or None."""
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
            raise ValueError("Biologico è vero o falso.")
    if "certification" in data:
        value = data.get("certification") or ""
        if not isinstance(value, str) or value.strip().lower() not in ("", Weighing.CERTIFICATION_DOP, Weighing.CERTIFICATION_IGP):
            raise ValueError("La certificazione è vuota, 'dop' o 'igp'.")
        group["certification"] = value.strip().lower()
    if "certification_name" in data:
        value = data.get("certification_name") or ""
        if not isinstance(value, str) or len(value.strip()) > 120:
            raise ValueError("La denominazione ha al massimo 120 caratteri.")
        group["certification_name"] = value.strip()
    return group or None


class MillingBatchViewSet(viewsets.ModelViewSet):
    """The millings: read, and the oil through the queue service (created and closed by the moves, never deleted)."""

    queryset = MillingBatch.objects.select_related("ticket", "ticket__customer", "storage_tank", "line").all()
    serializer_class = MillingBatchSerializer
    permission_classes = [roles_required(*QUEUE_OPERATORS)]
    http_method_names = ["get", "patch", "head", "options"]

    def retrieve(self, request, *args, **kwargs):
        batch = self.get_object()
        return with_etag(Response(self.get_serializer(batch).data), batch)

    @idempotent(projection=idempotency.BATCH_PROJECTION)
    def partial_update(self, request, *args, **kwargs):
        """The oil of a milling, with ``Idempotency-Key`` and ``If-Match``."""
        batch = self.get_object()
        version = expected_version(request)
        try:
            oil = _oil_inputs(request)
        except oil_service.OilError as exc:
            return _oil_error(exc)
        notes = request.data.get("notes")
        if notes is not None and not isinstance(notes, str):
            return error_response("Le note sono un testo.", "invalid_notes", field="notes")
        try:
            # the tank of a T0B milling follows the oil (services.stock: 409 stock_negative...)
            batch = queue_service.record_oil(batch.id, actor=request.user, notes=notes, expected_version=version, **oil)
        except oil_service.OilError as exc:
            return _oil_error(exc)
        return with_etag(Response({**self.get_serializer(batch).data, "warnings": batch.warnings}), batch)


