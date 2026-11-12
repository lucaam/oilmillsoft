from datetime import timedelta
from decimal import ROUND_HALF_UP, Decimal, InvalidOperation

from django.contrib.auth import get_user_model
from django.db import transaction
from django.db.models import F, Prefetch, ProtectedError, Sum
from django.utils import timezone
from rest_framework import permissions, status, viewsets
from rest_framework.decorators import action
from rest_framework.response import Response

from ..audit_retention import retention_cutoff
from ..models import (
    AppConfiguration,
    AuditEvent,
    Campaign,
    Customer,
    MillingBatch,
    QueueTicket,
    StorageTank,
    TankMovement,
    UserProfile,
    Weighing,
)
from ..permissions import QUEUE_OPERATORS, roles_required
from ..serializers import (
    MillingBatchSerializer,
    QueueTicketSerializer,
    StorageTankSerializer,
    TankMovementSerializer,
)
from ..services.numbering import next_position
from ..services.partita import total_kg

User = get_user_model()
from .common import (
    _compute_milling_due_date,
    _get_request_username,
    _has_any_role,
    _queue_transition_error,
    _record_audit_event,
    _role_forbidden,
)


class QueueTicketViewSet(viewsets.ModelViewSet):
    # weighings: ids only for the serializer's list (it was one query per ticket)
    queryset = QueueTicket.objects.select_related("customer", "batch", "campaign").prefetch_related(
        Prefetch("weighings", queryset=Weighing.objects.only("id", "queue_ticket_id"))
    )
    serializer_class = QueueTicketSerializer
    permission_classes = [roles_required(*QUEUE_OPERATORS)]
    # numbers restart every campaign: filter by ``campaign__label`` together with ``queue_number``
    filterset_fields = ["status", "queue_number", "campaign__label", "customer__customer_number"]

    def perform_create(self, serializer):
        customer = serializer.validated_data.get("customer")
        if customer:
            due_date = _compute_milling_due_date(customer, AppConfiguration.get_current())
            serializer.save(milling_due_date=due_date)
            return
        serializer.save()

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
        done = [QueueTicket.STATUS_COMPLETED, QueueTicket.STATUS_COLLECTED]
        now = timezone.now()
        archive_cutoff = now - timedelta(days=self.ARCHIVE_AFTER_DAYS)
        qs = self.filter_queryset(self.get_queryset())
        if scope == "active":
            return qs.exclude(status__in=done, updated_at__lt=archive_cutoff)

        qs = qs.filter(status__in=done, updated_at__lt=archive_cutoff).order_by("-updated_at")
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
        err = self._require_queue_manager(request)
        if err:
            return err
        return super().create(request, *args, **kwargs)

    def update(self, request, *args, **kwargs):
        err = self._require_queue_manager(request)
        if err:
            return err
        return super().update(request, *args, **kwargs)

    def partial_update(self, request, *args, **kwargs):
        err = self._require_queue_manager(request)
        if err:
            return err
        return super().partial_update(request, *args, **kwargs)

    def destroy(self, request, *args, **kwargs):
        err = self._require_queue_manager(request)
        if err:
            return err
        return super().destroy(request, *args, **kwargs)

    @action(detail=True, methods=["post"], url_path="start-milling")
    def start_milling(self, request, pk=None):
        err = self._require_queue_manager(request)
        if err:
            return err
        self.get_object()  # 404 when missing
        with transaction.atomic():
            capacity = _lock_milling_capacity()
            ticket = QueueTicket.objects.select_for_update().get(pk=pk)
            transition_error = _queue_transition_error(ticket, QueueTicket.STATUS_MILLING)
            if transition_error:
                return Response({"detail": transition_error}, status=status.HTTP_400_BAD_REQUEST)
            current_milling = QueueTicket.objects.filter(status=QueueTicket.STATUS_MILLING).exclude(pk=pk).count()
            if current_milling >= capacity:
                return Response(
                    {"detail": f"Capacità di molitura raggiunta ({capacity})."},
                    status=status.HTTP_400_BAD_REQUEST,
                )

            ticket.status = QueueTicket.STATUS_MILLING
            ticket.save(update_fields=["status", "updated_at"])
            MillingBatch.objects.get_or_create(ticket=ticket, defaults={"started_at": timezone.now()})
        return Response({"status": "milling", "ticket_id": ticket.id})

    def _require_queue_manager(self, request):
        if not _has_any_role(request.user, UserProfile.ROLE_SUPERUSER, UserProfile.ROLE_ADMIN, UserProfile.ROLE_OFFICE, UserProfile.ROLE_TABLET):
            return _role_forbidden("Solo superuser, amministratori e operatori coda possono eseguire questa azione.")
        return None

    @action(detail=False, methods=["post"], url_path="enqueue-customer")
    def enqueue_customer(self, request):
        err = self._require_queue_manager(request)
        if err:
            return err

        customer_id = request.data.get("customer_id")
        olives_kg = request.data.get("olives_kg", 0)

        if not customer_id:
            return Response({"detail": "customer_id obbligatorio"}, status=status.HTTP_400_BAD_REQUEST)

        try:
            customer = Customer.objects.get(pk=customer_id)
        except Customer.DoesNotExist:
            return Response({"detail": "Cliente non trovato"}, status=status.HTTP_404_NOT_FOUND)

        due_date = _compute_milling_due_date(customer, AppConfiguration.get_current())
        # campaign, number and position come from the locked counters (QueueTicket.save)
        ticket = QueueTicket.objects.create(
            customer=customer,
            status=QueueTicket.STATUS_QUEUED,
            olives_kg=olives_kg,
            milling_due_date=due_date,
        )
        _record_audit_event(
            "queue.enqueued",
            {
                "ticket_id": ticket.id,
                "customer_number": customer.customer_number,
                "queue_number": ticket.queue_number,
                "status": ticket.status,
                "performed_by": _get_request_username(request),
                "auto_enqueue": False,
            },
            actor=request.user,
        )
        # Return created ticket info so callers (UI) can consume id/queue_number
        return Response({
            "id": ticket.id,
            "queue_ticket_id": ticket.id,
            "queue_number": ticket.queue_number,
            "status": ticket.status,
        }, status=status.HTTP_201_CREATED)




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
        err = self._require_queue_manager(request)
        if err:
            return err

        event_id = request.data.get("event_id")
        ticket_id = request.data.get("ticket_id")

        if not event_id and ticket_id is None:
            return Response({"detail": "event_id o ticket_id obbligatorio."}, status=status.HTTP_400_BAD_REQUEST)

        event = None
        if event_id:
            try:
                event = AuditEvent.objects.get(pk=event_id)
            except AuditEvent.DoesNotExist:
                return Response({"detail": "Evento non trovato"}, status=status.HTTP_404_NOT_FOUND)
        else:
            try:
                ticket_id = int(ticket_id)
            except (TypeError, ValueError):
                return Response({"detail": "ticket_id non valido."}, status=status.HTTP_400_BAD_REQUEST)
            event = AuditEvent.objects.filter(
                event_type__startswith="queue.",
                payload__ticket_id=ticket_id,
            ).order_by("-created_at").first()
            if event is None:
                return Response({"detail": "Nessun evento coda annullabile trovato per questo ticket."}, status=status.HTTP_404_NOT_FOUND)

        if not event.event_type.startswith("queue."):
            return Response({"detail": "Solo eventi coda possono essere annullati."}, status=status.HTTP_400_BAD_REQUEST)

        if event.event_type == "queue.enqueued":
            ticket_id = event.payload.get("ticket_id")
            if ticket_id is None:
                return Response({"detail": "Evento mancante ticket_id."}, status=status.HTTP_400_BAD_REQUEST)
            ticket = QueueTicket.objects.filter(pk=ticket_id).first()
            if ticket is None:
                return Response({"detail": "Ticket non trovato o già rimosso."}, status=status.HTTP_404_NOT_FOUND)
            if ticket.status != QueueTicket.STATUS_QUEUED:
                return Response({"detail": "Solo ticket in coda possono essere annullati."}, status=status.HTTP_400_BAD_REQUEST)
            ticket.delete()
            _record_audit_event(
                "queue.undo.enqueued",
                {
                    "ticket_id": ticket_id,
                    "performed_by": _get_request_username(request),
                },
                actor=request.user,
            )
            return Response({"detail": "Inserimento in coda annullato."})

        if event.event_type == "queue.status_changed":
            payload = event.payload or {}
            ticket_id = payload.get("ticket_id")
            previous_status = payload.get("previous_status")
            previous_queue_number = payload.get("previous_queue_number")
            previous_position = payload.get("previous_position")
            if ticket_id is None or previous_status is None:
                return Response({"detail": "Evento non valido per undo."}, status=status.HTTP_400_BAD_REQUEST)
            with transaction.atomic():
                ticket = QueueTicket.objects.select_for_update().filter(pk=ticket_id).first()
                if ticket is None:
                    return Response({"detail": "Ticket non trovato."}, status=status.HTTP_404_NOT_FOUND)
                current_status = ticket.status
                ticket.status = previous_status
                # Events recorded before per-campaign numbering changed the number on requeue:
                # restore it only while it is still free in the ticket's campaign.
                if previous_queue_number is not None and not (
                    QueueTicket.objects.filter(campaign_id=ticket.campaign_id, queue_number=previous_queue_number)
                    .exclude(pk=ticket.pk)
                    .exists()
                ):
                    ticket.queue_number = previous_queue_number
                if previous_position is not None:
                    ticket.position = previous_position  # back to its place in the queue
                ticket.save(update_fields=["status", "queue_number", "position", "updated_at"])
                if previous_status == QueueTicket.STATUS_QUEUED and current_status == QueueTicket.STATUS_MILLING:
                    if hasattr(ticket, "batch"):
                        ticket.batch.delete()
                _record_audit_event(
                    "queue.undo.status_changed",
                    {
                        "ticket_id": ticket.id,
                        "performed_by": _get_request_username(request),
                        "restored_status": previous_status,
                        "restored_queue_number": ticket.queue_number,
                    },
                    actor=request.user,
                    target=ticket,
                )
            return Response({"detail": "Stato ticket ripristinato."})

        if event.event_type == "queue.removed":
            payload = event.payload or {}
            ticket_id = payload.get("ticket_id")
            if ticket_id is None:
                return Response({"detail": "Evento non valido per undo."}, status=status.HTTP_400_BAD_REQUEST)
            if QueueTicket.objects.filter(pk=ticket_id).exists():
                return Response({"detail": "Il ticket esiste già."}, status=status.HTTP_400_BAD_REQUEST)
            customer = Customer.objects.filter(customer_number=payload.get("customer_number")).first()
            if customer is None:
                return Response({"detail": "Cliente originale non trovato."}, status=status.HTTP_400_BAD_REQUEST)
            # Back to its campaign and place in the queue; the number is restored only if it
            # is still free there (otherwise a new one is allocated).
            campaign = (
                Campaign.objects.filter(label=payload.get("campaign")).first()
                # removal events recorded before per-campaign numbering: campaign of the event date
                or Campaign.for_date(timezone.localtime(event.created_at).date())
            )
            queue_number = payload.get("queue_number")
            if not queue_number or QueueTicket.objects.filter(campaign=campaign, queue_number=queue_number).exists():
                queue_number = None
            removed_weighing_ids = payload.get("weighing_ids") or []
            with transaction.atomic():
                # lock the deliveries first (same order as services.partita), then recreate
                free = list(
                    Weighing.objects.select_for_update(of=("self",))
                    .filter(pk__in=removed_weighing_ids, queue_ticket__isnull=True, customer=customer)
                    .order_by("id")
                )
                if removed_weighing_ids and not free:
                    return Response(
                        {"detail": "Le pesate di questa partita sono già in un'altra partita: non c'è niente da ripristinare."},
                        status=status.HTTP_409_CONFLICT,
                    )
                restored_status = payload.get("status", QueueTicket.STATUS_QUEUED)
                ticket = QueueTicket.objects.create(
                    id=ticket_id,
                    customer=customer,
                    campaign=campaign,
                    queue_number=queue_number,
                    position=payload.get("position"),
                    status=restored_status,
                    olives_kg=Decimal(str(payload.get("olives_kg", 0))),
                    milling_due_date=payload.get("milling_due_date"),
                )
                for weighing in free:  # save(): signals and broadcasts like any other change
                    weighing.queue_ticket = ticket
                    weighing.save(update_fields=["queue_ticket"])
                if free and restored_status == QueueTicket.STATUS_QUEUED:
                    ticket.olives_kg = total_kg(ticket)  # some deliveries may not have come back
                    ticket.save(update_fields=["olives_kg", "updated_at"])
                _record_audit_event(
                    "queue.undo.removed",
                    {
                        "ticket_id": ticket.id,
                        "weighing_ids": [weighing.id for weighing in free],
                        "performed_by": _get_request_username(request),
                    },
                    actor=request.user,
                    target=ticket,
                )
            return Response({"detail": "Ticket rimosso ripristinato."})

        return Response({"detail": "Questo tipo di evento non è annullabile."}, status=status.HTTP_400_BAD_REQUEST)

    @action(detail=False, methods=["get"], url_path="suggestions")
    def suggestions(self, request):
        """Return a FIFO-ordered list of customers with validated weighings
        that are not yet in the queue. Aggregates total kg and earliest validated time.
        """
        err = self._require_queue_manager(request)
        if err:
            return err

        from django.db.models import Count, Min

        qs = Weighing.objects.filter(is_validated=True, queue_ticket__isnull=True, customer__isnull=False)
        agg = (
            qs.values("customer")
            .annotate(
                total_kg=Sum("net_kg"),
                first_validated=Min("validated_at"),
                first_weighing_id=Min("id"),
                weighings_count=Count("id"),
            )
            .order_by("first_validated")[:20]
        )

        config = AppConfiguration.get_current()
        customer_ids = [item["customer"] for item in agg]
        customers = {c.id: c for c in Customer.objects.filter(id__in=customer_ids)}

        results = []
        for item in agg:
            cid = item["customer"]
            cust = customers.get(cid)
            if not cust:
                continue
            first_validated = item.get("first_validated")
            due_date = None
            is_overdue = False
            if first_validated is not None:
                due_date = first_validated + timedelta(days=config.milling_due_days)
                is_overdue = due_date <= timezone.now()
            results.append(
                {
                    "customer_id": cid,
                    "customer_number": cust.customer_number,
                    "full_name": cust.full_name,
                    "total_kg": float(item.get("total_kg") or 0),
                    "first_validated": first_validated,
                    "weighing_id": item.get("first_weighing_id"),
                    "weighings_count": item.get("weighings_count", 0),
                    "due_date": due_date,
                    "is_overdue": is_overdue,
                }
            )

        return Response(results)

    @action(detail=True, methods=["post"], url_path="set-status")
    def set_status(self, request, pk=None):
        err = self._require_queue_manager(request)
        if err:
            return err

        self.get_object()  # 404 when missing
        next_status = (request.data.get("status") or "").strip()

        allowed = {value for value, _label in QueueTicket.STATUS_CHOICES}
        if next_status not in allowed:
            return Response({"detail": "Stato non valido"}, status=status.HTTP_400_BAD_REQUEST)

        try:
            oil_liters = _optional_non_negative_decimal(request.data.get("oil_liters"), "oil_liters", "0.01", "99999999.99")
            oil_yield = _optional_non_negative_decimal(
                request.data.get("oil_yield_l_per_kg"), "oil_yield_l_per_kg", "0.001", "999.999"
            )
        except ValueError as exc:
            return Response({"detail": str(exc)}, status=status.HTTP_400_BAD_REQUEST)

        with transaction.atomic():
            # Same lock as advance/start: capacity checks and number allocation stay consistent.
            capacity = _lock_milling_capacity()
            ticket = QueueTicket.objects.select_for_update().select_related("customer").get(pk=pk)
            transition_error = _queue_transition_error(ticket, next_status)
            if transition_error:
                return Response({"detail": transition_error}, status=status.HTTP_400_BAD_REQUEST)

            current_status = ticket.status
            previous_status = ticket.status
            previous_queue_number = ticket.queue_number
            previous_position = ticket.position
            if next_status == QueueTicket.STATUS_QUEUED:
                batch = getattr(ticket, "batch", None)
                if batch:
                    batch.delete()

                if current_status != QueueTicket.STATUS_QUEUED:
                    # Back to the end of the queue, keeping its ticket number.
                    ticket.position = next_position()

            if next_status == QueueTicket.STATUS_MILLING:
                current_milling = QueueTicket.objects.filter(status=QueueTicket.STATUS_MILLING).exclude(pk=ticket.pk).count()
                if current_milling >= capacity:
                    return Response(
                        {"detail": f"Capacità di molitura raggiunta ({capacity})."},
                        status=status.HTTP_400_BAD_REQUEST,
                    )

            ticket.status = next_status
            save_fields = ["status", "updated_at"]
            if next_status == QueueTicket.STATUS_QUEUED and current_status != QueueTicket.STATUS_QUEUED:
                save_fields.append("position")
            ticket.save(update_fields=save_fields)

            _record_audit_event(
                "queue.status_changed",
                {
                    "ticket_id": ticket.id,
                    "customer_number": ticket.customer.customer_number,
                    "previous_status": previous_status,
                    "current_status": ticket.status,
                    "previous_queue_number": previous_queue_number,
                    "current_queue_number": ticket.queue_number,
                    "previous_position": previous_position,
                    "performed_by": _get_request_username(request),
                },
                actor=request.user,
                target=ticket,
            )

            if next_status == QueueTicket.STATUS_MILLING:
                MillingBatch.objects.get_or_create(ticket=ticket, defaults={"started_at": timezone.now()})
            if next_status == QueueTicket.STATUS_COMPLETED:
                batch = getattr(ticket, "batch", None)
                if batch and not batch.completed_at:
                    batch.completed_at = timezone.now()
                    if oil_liters is not None or oil_yield is not None:
                        batch.apply_yield_data(oil_liters=oil_liters, oil_yield_l_per_kg=oil_yield)
                    batch.save(update_fields=["completed_at", "oil_liters", "oil_yield_l_per_kg"])

        return Response({"status": ticket.status, "ticket_id": ticket.id})

    @action(detail=True, methods=["post"], url_path="remove")
    def remove(self, request, pk=None):
        err = self._require_queue_manager(request)
        if err:
            return err

        ticket = self.get_object()
        payload = {
            "ticket_id": ticket.id,
            "customer_number": ticket.customer.customer_number,
            "queue_number": ticket.queue_number,
            "campaign": ticket.campaign.label,
            "position": ticket.position,
            "weighing_ids": list(ticket.weighings.values_list("id", flat=True)),
            "status": ticket.status,
            "olives_kg": float(ticket.olives_kg or 0),
            "milling_due_date": ticket.milling_due_date.isoformat() if ticket.milling_due_date else None,
            "performed_by": _get_request_username(request),
        }
        batch = getattr(ticket, "batch", None)
        if batch:
            payload["batch"] = {
                "started_at": batch.started_at.isoformat() if batch.started_at else None,
                "completed_at": batch.completed_at.isoformat() if batch.completed_at else None,
                "oil_liters": float(batch.oil_liters or 0),
                "oil_yield_l_per_kg": float(batch.oil_yield_l_per_kg) if batch.oil_yield_l_per_kg is not None else None,
            }
            batch.delete()
        _record_audit_event("queue.removed", payload, actor=request.user)
        ticket.delete()
        return Response(status=status.HTTP_204_NO_CONTENT)

    @action(detail=False, methods=["post"], url_path="advance-queue")
    def advance_queue(self, request):
        """Complete the longest-running milling ticket (recording the oil produced, when given)
        and start as many queued tickets as the free milling capacity allows."""
        err = self._require_queue_manager(request)
        if err:
            return err

        try:
            # Column limits: MillingBatch.oil_liters (10, 2) and oil_yield_l_per_kg (6, 3).
            oil_liters = _optional_non_negative_decimal(request.data.get("oil_liters"), "oil_liters", "0.01", "99999999.99")
            oil_yield = _optional_non_negative_decimal(
                request.data.get("oil_yield_l_per_kg"), "oil_yield_l_per_kg", "0.001", "999.999"
            )
        except ValueError as exc:
            return Response({"detail": str(exc)}, status=status.HTTP_400_BAD_REQUEST)

        with transaction.atomic():
            capacity = _lock_milling_capacity()
            now = timezone.now()

            milling = list(
                QueueTicket.objects.select_for_update(of=("self",))
                .filter(status=QueueTicket.STATUS_MILLING)
                .select_related("customer", "batch")
                .order_by(F("batch__started_at").asc(nulls_last=True), "position")
            )
            completed_ticket = milling[0] if milling else None
            if completed_ticket:
                completed_ticket.status = QueueTicket.STATUS_COMPLETED
                completed_ticket.save(update_fields=["status", "updated_at"])
                batch = getattr(completed_ticket, "batch", None)
                if batch is None:
                    # Start time unknown (e.g. batch removed by a requeue): do not invent one,
                    # a fake zero-length batch would skew the milling statistics.
                    batch = MillingBatch(ticket=completed_ticket, started_at=None)
                batch.completed_at = now
                if oil_liters is not None or oil_yield is not None:
                    batch.apply_yield_data(oil_liters=oil_liters, oil_yield_l_per_kg=oil_yield)
                batch.save()

            still_milling = milling[1:] if completed_ticket else milling
            free_slots = max(capacity - len(still_milling), 0)
            started = []
            if free_slots:
                next_tickets = list(
                    QueueTicket.objects.select_for_update(of=("self",))
                    .filter(status=QueueTicket.STATUS_QUEUED)
                    .select_related("customer")
                    .order_by("position")[:free_slots]
                )
                for ticket in next_tickets:
                    ticket.status = QueueTicket.STATUS_MILLING
                    ticket.save(update_fields=["status", "updated_at"])
                    batch, created = MillingBatch.objects.get_or_create(ticket=ticket, defaults={"started_at": now})
                    if not created and batch.started_at is None:
                        batch.started_at = now
                        batch.save(update_fields=["started_at"])
                    started.append(ticket)

            result = {
                "completed_id": completed_ticket.id if completed_ticket else None,
                "completed_queue_number": completed_ticket.queue_number if completed_ticket else None,
                "completed_customer": completed_ticket.customer.full_name if completed_ticket else None,
                "started_ids": [ticket.id for ticket in started],
                "started_queue_numbers": [ticket.queue_number for ticket in started],
                "started_customers": [ticket.customer.full_name for ticket in started],
                "milling_capacity": capacity,
                "active_milling": len(still_milling) + len(started),
            }
            if not completed_ticket and not started:
                return Response({**result, "detail": "Nessun ticket in coda da avanzare."}, status=status.HTTP_200_OK)

            _record_audit_event(
                "queue.advance",
                {
                    "completed_id": result["completed_id"],
                    "started_ids": result["started_ids"],
                    "started_queue_numbers": result["started_queue_numbers"],
                    "oil_liters": str(oil_liters) if oil_liters is not None else None,
                    "performed_by": _get_request_username(request),
                },
                actor=request.user,
            )
        return Response(result, status=status.HTTP_200_OK)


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
    number = number.quantize(Decimal(quantum), rounding=ROUND_HALF_UP)
    if number > Decimal(max_value):
        raise ValueError(f"{field_name} supera il valore massimo consentito ({max_value}).")
    return number


def _lock_milling_capacity():
    """Take the milling-capacity lock (AppConfiguration row) for the current transaction.

    Every path that moves tickets into milling must hold it, otherwise two concurrent
    operations can both see a free slot and exceed the configured capacity."""
    config = AppConfiguration.get_current()
    config = AppConfiguration.objects.select_for_update().get(pk=config.pk)
    return max(1, config.milling_capacity or 1)


class RoleProtectedModelViewSet(viewsets.ModelViewSet):
    read_roles = ()
    write_roles = ()

    def _require_roles(self, request, roles, action_name):
        if not _has_any_role(request.user, *roles):
            return _role_forbidden(f"Permessi insufficienti per {action_name}.")
        return None

    def list(self, request, *args, **kwargs):
        err = self._require_roles(request, self.read_roles, "visualizzare questi dati")
        return err or super().list(request, *args, **kwargs)

    def retrieve(self, request, *args, **kwargs):
        err = self._require_roles(request, self.read_roles, "visualizzare questi dati")
        return err or super().retrieve(request, *args, **kwargs)

    def create(self, request, *args, **kwargs):
        err = self._require_roles(request, self.write_roles, "creare questi dati")
        return err or super().create(request, *args, **kwargs)

    def update(self, request, *args, **kwargs):
        err = self._require_roles(request, self.write_roles, "modificare questi dati")
        return err or super().update(request, *args, **kwargs)

    def partial_update(self, request, *args, **kwargs):
        err = self._require_roles(request, self.write_roles, "modificare questi dati")
        return err or super().partial_update(request, *args, **kwargs)

    def destroy(self, request, *args, **kwargs):
        err = self._require_roles(request, self.write_roles, "eliminare questi dati")
        return err or super().destroy(request, *args, **kwargs)


class MillingBatchViewSet(RoleProtectedModelViewSet):
    queryset = MillingBatch.objects.select_related("ticket", "ticket__customer").all()
    serializer_class = MillingBatchSerializer
    permission_classes = [permissions.IsAuthenticated]
    read_roles = (UserProfile.ROLE_SUPERUSER, UserProfile.ROLE_ADMIN, UserProfile.ROLE_OFFICE, UserProfile.ROLE_TABLET)
    write_roles = (UserProfile.ROLE_SUPERUSER, UserProfile.ROLE_ADMIN, UserProfile.ROLE_OFFICE, UserProfile.ROLE_TABLET)


class StorageTankViewSet(RoleProtectedModelViewSet):
    queryset = StorageTank.objects.prefetch_related("movements").all()
    serializer_class = StorageTankSerializer
    permission_classes = [permissions.IsAuthenticated]
    read_roles = (UserProfile.ROLE_SUPERUSER, UserProfile.ROLE_ADMIN, UserProfile.ROLE_OFFICE)
    write_roles = read_roles

    def destroy(self, request, *args, **kwargs):
        try:
            return super().destroy(request, *args, **kwargs)
        except ProtectedError:
            # the movements are the oil's traceability: a used tank is retired, not deleted
            return Response(
                {"detail": "La botte ha movimenti registrati (tracciabilità dell'olio): non si può eliminare."},
                status=status.HTTP_409_CONFLICT,
            )


class TankMovementViewSet(RoleProtectedModelViewSet):
    queryset = TankMovement.objects.select_related("storage_tank", "milling_batch", "milling_batch__ticket", "milling_batch__ticket__customer").all()
    serializer_class = TankMovementSerializer
    permission_classes = [permissions.IsAuthenticated]
    read_roles = (UserProfile.ROLE_SUPERUSER, UserProfile.ROLE_ADMIN, UserProfile.ROLE_OFFICE)
    write_roles = read_roles
    filterset_fields = ["storage_tank", "movement_type"]


