from django.http import HttpResponse, JsonResponse
from django.shortcuts import redirect
from django.utils import timezone
from django.db import models as django_models
from django.db import transaction, IntegrityError
from django.db.models.deletion import ProtectedError
from django.db.utils import ProgrammingError, OperationalError
from django.db.models import Max, Sum
from django.contrib.auth import authenticate, get_user_model, login, logout
from django.core.mail import EmailMessage, get_connection
from django.views.decorators.csrf import ensure_csrf_cookie
from rest_framework import permissions, status, viewsets
from rest_framework.decorators import action, api_view, permission_classes
from rest_framework.parsers import FormParser, JSONParser, MultiPartParser
from rest_framework.response import Response
from rest_framework.views import APIView
from datetime import datetime, timedelta
from decimal import Decimal
import math
import random
import os
from io import BytesIO
import re
import secrets
from urllib.parse import urlencode

import requests
import qrcode
from qrcode.image.svg import SvgPathImage

from ..models import (
    AppConfiguration,
    AuditEvent,
    Customer,
    MillingBatch,
    QueueTicket,
    StorageTank,
    TankMovement,
    ScaleConfiguration,
    Weighing,
    PushSubscription,
    WeighingConfiguration,
    UserProfile,
)
from ..serializers import (
    AppConfigurationSerializer,
    CreateUserSerializer,
    CustomerSerializer,
    MillingBatchSerializer,
    QueueTicketSerializer,
    StorageTankSerializer,
    TankMovementSerializer,
    WeighingIngestSerializer,
    WeighingManualCreateSerializer,
    WeighingSerializer,
    ScaleConfigurationSerializer,
    WeighingConfigurationSerializer,
    UserProfileSerializer,
)
from ..istat_data import COUNTRY_CODES, ISTAT_COMMUNES, ITALIAN_PROVINCES, get_province_info
from ..customer_quality import customer_quality_issues
from ..tasks import sync_oidc_groups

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
    queryset = QueueTicket.objects.select_related("customer", "batch").all()
    serializer_class = QueueTicketSerializer
    permission_classes = [permissions.AllowAny]
    filterset_fields = ["status", "queue_number", "customer__customer_number"]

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
        ticket = self.get_object()
        transition_error = _queue_transition_error(ticket, QueueTicket.STATUS_MILLING)
        if transition_error:
            return Response({"detail": transition_error}, status=status.HTTP_400_BAD_REQUEST)
        config = AppConfiguration.get_current()
        capacity = max(1, getattr(config, "milling_capacity", 1))
        current_milling = QueueTicket.objects.filter(status=QueueTicket.STATUS_MILLING).exclude(pk=pk).count()
        if current_milling >= capacity:
            return Response(
                {"detail": f"Capacità di molitura raggiunta ({capacity})."},
                status=status.HTTP_400_BAD_REQUEST,
            )

        ticket.status = QueueTicket.STATUS_MILLING
        ticket.save(update_fields=["status", "updated_at"])
        if not hasattr(ticket, "batch"):
            MillingBatch.objects.create(ticket=ticket, started_at=timezone.now(), oil_liters=0)
        return Response({"status": "milling", "ticket_id": ticket.id})

    def _require_queue_manager(self, request):
        if not _has_any_role(request.user, UserProfile.ROLE_SUPERUSER, UserProfile.ROLE_ADMIN, UserProfile.ROLE_OFFICE, UserProfile.ROLE_TABLET):
            return _role_forbidden("Solo superuser, amministratori e operatori coda possono eseguire questa azione.")
        return None

    def _cleanup_old_audit_events(self):
        config = AppConfiguration.get_current()
        retention_days = getattr(config, "audit_history_days", 0)
        if retention_days is None or retention_days < 0:
            return
        cutoff = timezone.now() - timedelta(days=retention_days)
        AuditEvent.objects.filter(created_at__lt=cutoff).delete()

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

        max_queue = QueueTicket.objects.aggregate(max_num=Max("queue_number"))["max_num"] or 0
        due_date = _compute_milling_due_date(customer, AppConfiguration.get_current())
        ticket = QueueTicket.objects.create(
            customer=customer,
            queue_number=max_queue + 1,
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

        self._cleanup_old_audit_events()

        limit = min(int(request.query_params.get("limit", 40)), 100)
        config = AppConfiguration.get_current()
        cutoff = timezone.now() - timedelta(days=getattr(config, "audit_history_days", 0))
        qs = AuditEvent.objects.filter(event_type__startswith="queue.")
        if getattr(config, "audit_history_days", None) is not None:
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
            )
            return Response({"detail": "Inserimento in coda annullato."})

        if event.event_type == "queue.status_changed":
            payload = event.payload or {}
            ticket_id = payload.get("ticket_id")
            previous_status = payload.get("previous_status")
            previous_queue_number = payload.get("previous_queue_number")
            if ticket_id is None or previous_status is None:
                return Response({"detail": "Evento non valido per undo."}, status=status.HTTP_400_BAD_REQUEST)
            ticket = QueueTicket.objects.filter(pk=ticket_id).first()
            if ticket is None:
                return Response({"detail": "Ticket non trovato."}, status=status.HTTP_404_NOT_FOUND)
            current_status = ticket.status
            ticket.status = previous_status
            if previous_queue_number is not None:
                ticket.queue_number = previous_queue_number
            ticket.save(update_fields=["status", "queue_number", "updated_at"])
            if previous_status == QueueTicket.STATUS_QUEUED and current_status == QueueTicket.STATUS_MILLING:
                if hasattr(ticket, "batch"):
                    ticket.batch.delete()
            _record_audit_event(
                "queue.undo.status_changed",
                {
                    "ticket_id": ticket.id,
                    "performed_by": _get_request_username(request),
                    "restored_status": previous_status,
                    "restored_queue_number": previous_queue_number,
                },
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
            queue_number = payload.get("queue_number") or (QueueTicket.objects.aggregate(max_num=Max("queue_number"))["max_num"] or 0) + 1
            ticket = QueueTicket.objects.create(
                id=ticket_id,
                customer=customer,
                queue_number=queue_number,
                status=payload.get("status", QueueTicket.STATUS_QUEUED),
                olives_kg=Decimal(str(payload.get("olives_kg", 0))),
                milling_due_date=payload.get("milling_due_date"),
            )
            _record_audit_event(
                "queue.undo.removed",
                {
                    "ticket_id": ticket.id,
                    "performed_by": _get_request_username(request),
                },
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

        from django.db.models import Sum, Min, Count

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

        ticket = self.get_object()
        next_status = (request.data.get("status") or "").strip()

        allowed = {value for value, _label in QueueTicket.STATUS_CHOICES}
        if next_status not in allowed:
            return Response({"detail": "Stato non valido"}, status=status.HTTP_400_BAD_REQUEST)

        transition_error = _queue_transition_error(ticket, next_status)
        if transition_error:
            return Response({"detail": transition_error}, status=status.HTTP_400_BAD_REQUEST)

        current_status = ticket.status
        previous_status = ticket.status
        previous_queue_number = ticket.queue_number
        if next_status == QueueTicket.STATUS_QUEUED:
            batch = getattr(ticket, "batch", None)
            if batch:
                batch.delete()

            if current_status != QueueTicket.STATUS_QUEUED:
                max_queue = QueueTicket.objects.filter(status=QueueTicket.STATUS_QUEUED).aggregate(max_num=Max("queue_number"))["max_num"] or 0
                ticket.queue_number = max_queue + 1

        if next_status == QueueTicket.STATUS_MILLING:
            config = AppConfiguration.get_current()
            capacity = max(1, getattr(config, "milling_capacity", 1))
            current_milling = QueueTicket.objects.filter(status=QueueTicket.STATUS_MILLING).exclude(pk=ticket.pk).count()
            if current_milling >= capacity:
                return Response(
                    {"detail": f"Capacità di molitura raggiunta ({capacity})."},
                    status=status.HTTP_400_BAD_REQUEST,
                )

        ticket.status = next_status
        save_fields = ["status", "updated_at"]
        if next_status == QueueTicket.STATUS_QUEUED and current_status != QueueTicket.STATUS_QUEUED:
            save_fields.append("queue_number")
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
                "performed_by": _get_request_username(request),
            },
        )

        if next_status == QueueTicket.STATUS_MILLING and not hasattr(ticket, "batch"):
            MillingBatch.objects.create(ticket=ticket, started_at=timezone.now(), oil_liters=0)
        if next_status == QueueTicket.STATUS_COMPLETED and hasattr(ticket, "batch"):
            batch = ticket.batch
            if batch and not batch.completed_at:
                batch.completed_at = timezone.now()
                oil_liters = request.data.get("oil_liters")
                oil_yield_l_per_kg = request.data.get("oil_yield_l_per_kg")
                if oil_liters is not None or oil_yield_l_per_kg is not None:
                    batch.apply_yield_data(oil_liters=oil_liters, oil_yield_l_per_kg=oil_yield_l_per_kg)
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
        _record_audit_event("queue.removed", payload)
        ticket.delete()
        return Response(status=status.HTTP_204_NO_CONTENT)

    @action(detail=False, methods=["post"], url_path="advance-queue")
    def advance_queue(self, request):
        """Complete the current milling ticket (if any) and start as many queued tickets as available capacity."""
        err = self._require_queue_manager(request)
        if err:
            return err

        config = AppConfiguration.get_current()
        capacity = max(1, getattr(config, "milling_capacity", 1))

        milling_tickets = list(
            QueueTicket.objects.filter(status=QueueTicket.STATUS_MILLING)
            .order_by("queue_number")
        )
        completed_ticket = None
        if milling_tickets:
            completed_ticket = milling_tickets[0]
            completed_ticket.status = QueueTicket.STATUS_COMPLETED
            completed_ticket.save(update_fields=["status", "updated_at"])
            batch = getattr(completed_ticket, "batch", None)
            if batch and not batch.completed_at:
                batch.completed_at = timezone.now()
                batch.save(update_fields=["completed_at"])

        active_milling = milling_tickets[1:] if completed_ticket else milling_tickets
        available_slots = max(capacity - len(active_milling), 0)
        started = []

        if available_slots > 0:
            next_tickets = list(
                QueueTicket.objects.filter(status=QueueTicket.STATUS_QUEUED)
                .order_by("queue_number")[:available_slots]
            )
            for ticket in next_tickets:
                ticket.status = QueueTicket.STATUS_MILLING
                ticket.save(update_fields=["status", "updated_at"])
                MillingBatch.objects.get_or_create(
                    ticket=ticket,
                    defaults={"started_at": timezone.now(), "oil_liters": 0},
                )
                started.append(ticket)

        if completed_ticket and hasattr(completed_ticket, "batch"):
            batch = completed_ticket.batch
            if batch and not batch.completed_at:
                batch.completed_at = timezone.now()
                oil_liters = request.data.get("oil_liters")
                oil_yield_l_per_kg = request.data.get("oil_yield_l_per_kg")
                if oil_liters is not None or oil_yield_l_per_kg is not None:
                    batch.apply_yield_data(oil_liters=oil_liters, oil_yield_l_per_kg=oil_yield_l_per_kg)
                batch.save(update_fields=["completed_at", "oil_liters", "oil_yield_l_per_kg"])

        if not completed_ticket and not started:
            return Response(
                {
                    "detail": "Nessun ticket in coda da avanzare.",
                    "completed_id": None,
                    "started_ids": [],
                },
                status=status.HTTP_200_OK,
            )

        _record_audit_event(
            "queue.advance",
            {
                "completed_id": completed_ticket.id if completed_ticket else None,
                "started_ids": [ticket.id for ticket in started],
                "started_queue_numbers": [ticket.queue_number for ticket in started],
                "performed_by": _get_request_username(request),
            },
        )

        return Response(
            {
                "completed_id": completed_ticket.id if completed_ticket else None,
                "started_ids": [ticket.id for ticket in started],
                "started_queue_numbers": [ticket.queue_number for ticket in started],
                "started_customers": [ticket.customer.full_name for ticket in started],
                "milling_capacity": capacity,
                "active_milling": len(active_milling) + len(started),
            },
            status=status.HTTP_200_OK,
        )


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
    write_roles = (UserProfile.ROLE_SUPERUSER, UserProfile.ROLE_ADMIN, UserProfile.ROLE_TABLET)


class StorageTankViewSet(RoleProtectedModelViewSet):
    queryset = StorageTank.objects.prefetch_related("movements").all()
    serializer_class = StorageTankSerializer
    permission_classes = [permissions.IsAuthenticated]
    read_roles = (UserProfile.ROLE_SUPERUSER, UserProfile.ROLE_ADMIN, UserProfile.ROLE_OFFICE)
    write_roles = read_roles


class TankMovementViewSet(RoleProtectedModelViewSet):
    queryset = TankMovement.objects.select_related("storage_tank", "milling_batch", "milling_batch__ticket", "milling_batch__ticket__customer").all()
    serializer_class = TankMovementSerializer
    permission_classes = [permissions.IsAuthenticated]
    read_roles = (UserProfile.ROLE_SUPERUSER, UserProfile.ROLE_ADMIN, UserProfile.ROLE_OFFICE)
    write_roles = read_roles
    filterset_fields = ["storage_tank", "movement_type"]


