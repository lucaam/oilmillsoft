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
    _get_request_username,
    _has_any_role,
    _record_audit_event,
    _role_forbidden,
)


@api_view(['POST'])
@permission_classes([permissions.IsAuthenticated])
def debug_reset_and_seed(request):
    # Legacy endpoint kept for compatibility; delegates to rich seed mode.
    return debug_seed_test_data(request)


def _debug_require_superuser(request):
    if not _has_any_role(request.user, UserProfile.ROLE_SUPERUSER):
        return Response({"detail": "Superuser access required"}, status=status.HTTP_403_FORBIDDEN)
    return None


def _debug_wipe_operational_data():
    TankMovement.objects.all().delete()
    StorageTank.objects.all().delete()
    MillingBatch.objects.all().delete()
    QueueTicket.objects.all().delete()
    Weighing.objects.all().delete()
    Customer.objects.all().delete()
    AuditEvent.objects.all().delete()


@api_view(['POST'])
@permission_classes([permissions.IsAuthenticated])
def debug_reset_production_clean(request):
    err = _debug_require_superuser(request)
    if err:
        return err

    _debug_wipe_operational_data()

    app_config = AppConfiguration.get_current()
    app_config.expected_kg_per_hour = Decimal('0.00')
    app_config.expected_kg_per_day = Decimal('0.00')
    app_config.save(update_fields=['expected_kg_per_hour', 'expected_kg_per_day', 'updated_at'])

    return Response({
        "status": "production_reset_complete",
        "message": "Database operativo pulito. Nessun dato di test presente.",
        "customers_created": 0,
        "weighings_created": 0,
        "queue_tickets_created": 0,
        "milling_batches_created": 0,
        "storage_tanks_created": 0,
        "tank_movements_created": 0,
    })


@api_view(['POST'])
@permission_classes([permissions.IsAuthenticated])
def debug_seed_test_data(request):
    err = _debug_require_superuser(request)
    if err:
        return err

    _debug_wipe_operational_data()

    rng = random.Random(42)
    now = timezone.now()
    app_config = AppConfiguration.get_current()
    member_price = Decimal(str(getattr(app_config, 'member_price_per_kg', 0) or 0))
    non_member_price = Decimal(str(getattr(app_config, 'non_member_price_per_kg', 0) or 0))

    first_names = [
        "Mario", "Lucia", "Anna", "Paolo", "Giulia", "Marco", "Sara", "Franco", "Elena", "Stefano",
        "Lorenzo", "Chiara", "Davide", "Marta", "Giorgio", "Silvia", "Andrea", "Valeria", "Pietro", "Irene",
    ]
    last_names = [
        "Rossi", "Bianchi", "Verdi", "Russo", "Gallo", "Costa", "Ferrari", "Greco", "Marino", "Esposito",
        "Conti", "De Luca", "Longo", "Sala", "Pellegrini", "Moretti", "Barbieri", "Vitale", "Messina", "Orlando",
    ]

    customers = []
    customer_count = 180
    for i in range(customer_count):
        first = first_names[i % len(first_names)]
        last = last_names[(i * 3) % len(last_names)]
        is_member = (i % 4) != 0
        customer = Customer.objects.create(
            customer_number=f"C{i + 1:04d}",
            first_name=first,
            last_name=last,
            full_name=f"{first} {last}",
            tax_code="" if i % 5 == 0 else f"TAX{i + 1:012d}"[:16],
            vat_number="" if i % 5 != 0 else f"{(i + 1):011d}",
            street_type="Via",
            street_name=f"Frantoio {1 + (i % 35)}",
            street_number=str((i % 120) + 1),
            street_snc=False,
            address=f"Via Frantoio {(i % 35) + 1}",
            city="",
            province="",
            is_member=is_member,
        )
        customers.append(customer)

    historical_days = 270
    weighings = []
    queue_tickets = []
    milling_batches = []
    today = timezone.localdate()

    queue_number = 1
    for offset in range(historical_days):
        day = today - timedelta(days=(historical_days - 1 - offset))
        day_base = datetime(day.year, day.month, day.day, 6, 0, 0, tzinfo=now.tzinfo)
        daily_records = 6 + ((offset * 7) % 9)

        for slot in range(daily_records):
            customer = customers[(offset * 13 + slot * 7) % customer_count]
            net_kg = Decimal(str(round(rng.uniform(90, 420), 3)))
            tare_kg = Decimal(str(round(rng.uniform(4.8, 7.5), 3)))
            occurred_at = day_base + timedelta(minutes=slot * 48 + (offset % 9))
            default_price = member_price if customer.is_member else non_member_price

            weighing = Weighing.objects.create(
                customer=customer,
                source="scale",
                source_ref=f"hist-{offset:03d}-{slot:02d}",
                occurred_at=occurred_at,
                net_kg=net_kg,
                tare_kg=tare_kg,
                movement_type=1,
                applied_price_per_kg=default_price,
                is_validated=True,
                validated_at=occurred_at + timedelta(minutes=5),
                validated_by=request.user,
            )
            weighings.append(weighing)

            if offset >= (historical_days - 45):
                if offset >= (historical_days - 1):
                    status_code = QueueTicket.STATUS_QUEUED if slot < 6 else QueueTicket.STATUS_MILLING if slot < 8 else QueueTicket.STATUS_COMPLETED
                else:
                    status_code = QueueTicket.STATUS_COLLECTED if slot % 4 == 0 else QueueTicket.STATUS_COMPLETED

                ticket = QueueTicket.objects.create(
                    customer=customer,
                    weighing=weighing,
                    queue_number=queue_number,
                    status=status_code,
                    olives_kg=net_kg,
                    milling_due_date=occurred_at + timedelta(days=int(app_config.milling_due_days or 4)),
                )
                queue_tickets.append(ticket)
                queue_number += 1

                if status_code in {QueueTicket.STATUS_MILLING, QueueTicket.STATUS_COMPLETED, QueueTicket.STATUS_COLLECTED}:
                    liters = (net_kg * Decimal(str(round(rng.uniform(0.12, 0.19), 3)))).quantize(Decimal('0.01'))
                    batch = MillingBatch.objects.create(
                        ticket=ticket,
                        started_at=occurred_at + timedelta(hours=2),
                        completed_at=(occurred_at + timedelta(hours=4)) if status_code != QueueTicket.STATUS_MILLING else None,
                        oil_liters=liters,
                        oil_yield_l_per_kg=(liters / net_kg).quantize(Decimal('0.001')) if net_kg > 0 else None,
                        notes="Seed storico validato",
                    )
                    milling_batches.append(batch)

    tanks = [
        StorageTank.objects.create(
            code="T001",
            name="Botte Nord",
            capacity_liters=Decimal("1200.00"),
            material="Acciaio inox",
            location="Magazzino nord",
            status=StorageTank.STATUS_IN_USE,
        ),
        StorageTank.objects.create(
            code="T002",
            name="Botte Sud",
            capacity_liters=Decimal("900.00"),
            material="Acciaio inox",
            location="Magazzino sud",
            status=StorageTank.STATUS_IN_USE,
        ),
        StorageTank.objects.create(
            code="T003",
            name="Botte Riserva",
            capacity_liters=Decimal("700.00"),
            material="Acciaio inox",
            location="Magazzino est",
            status=StorageTank.STATUS_AVAILABLE,
        ),
    ]

    tank_movements_created = 0
    tank_levels = {tank.id: Decimal("0.00") for tank in tanks}
    for idx, batch in enumerate(milling_batches[:140]):
        tank = tanks[idx % len(tanks)]
        moved_at = batch.completed_at or batch.started_at or now
        # never let a tank exceed its capacity: simulate a collection/unload first if needed
        if tank_levels[tank.id] + batch.oil_liters > tank.capacity_liters:
            TankMovement.objects.create(
                storage_tank=tank,
                movement_type=TankMovement.TYPE_UNLOAD,
                liters=tank_levels[tank.id],
                moved_at=moved_at,
                notes="Scarico da seed storico",
            )
            tank_movements_created += 1
            tank_levels[tank.id] = Decimal("0.00")

        TankMovement.objects.create(
            storage_tank=tank,
            milling_batch=batch,
            movement_type=TankMovement.TYPE_LOAD,
            liters=batch.oil_liters,
            moved_at=moved_at,
            notes="Carico da seed storico",
        )
        tank_levels[tank.id] += batch.oil_liters
        tank_movements_created += 1

    if weighings:
        recent_total_kg = sum(float(w.net_kg) for w in weighings[-60:])
        app_config.expected_kg_per_day = Decimal(str(round(recent_total_kg / 60.0, 2)))
        app_config.expected_kg_per_hour = (app_config.expected_kg_per_day / Decimal('12')).quantize(Decimal('0.01'))
    else:
        app_config.expected_kg_per_day = Decimal('0.00')
        app_config.expected_kg_per_hour = Decimal('0.00')
    app_config.save(update_fields=['expected_kg_per_day', 'expected_kg_per_hour', 'updated_at'])

    return Response({
        "status": "seed_complete",
        "mode": "test_extended",
        "message": "Dataset test esteso creato con storico validato.",
        "customers_created": len(customers),
        "weighings_created": len(weighings),
        "validated_weighings_created": len(weighings),
        "queue_tickets_created": len(queue_tickets),
        "milling_batches_created": len(milling_batches),
        "storage_tanks_created": len(tanks),
        "tank_movements_created": tank_movements_created,
        "historical_days": historical_days,
    })


class UserManagementViewSet(viewsets.ViewSet):
    """
    Superuser/admin viewset for listing, creating, updating role/status, and deleting users.
    Admin cannot manage superuser accounts and cannot grant superuser role.
    """
    permission_classes = [permissions.IsAuthenticated]

    def _require_user_manager(self, request):
        if not _has_any_role(request.user, UserProfile.ROLE_SUPERUSER, UserProfile.ROLE_ADMIN):
            return _role_forbidden("Solo superuser e administrator possono gestire gli utenti.")
        return None

    def _is_superuser_actor(self, request):
        return _has_any_role(request.user, UserProfile.ROLE_SUPERUSER)

    def _can_manage_target(self, request, target_profile):
        if self._is_superuser_actor(request):
            return True
        return target_profile.role != UserProfile.ROLE_SUPERUSER

    def list(self, request):
        err = self._require_user_manager(request)
        if err:
            return err
        profiles = UserProfile.objects.select_related("user").all().order_by("user__username")
        serializer = UserProfileSerializer(profiles, many=True)
        return Response(serializer.data)

    def create(self, request):
        err = self._require_user_manager(request)
        if err:
            return err

        serializer = CreateUserSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        data = serializer.validated_data

        requested_role = data.get("role", UserProfile.ROLE_VIEWER)
        if (not self._is_superuser_actor(request)) and requested_role == UserProfile.ROLE_SUPERUSER:
            return _role_forbidden("Gli administrator non possono creare superuser.")

        if User.objects.filter(username=data["username"]).exists():
            return Response({"detail": "Username già in uso."}, status=status.HTTP_400_BAD_REQUEST)

        new_user = User.objects.create_user(
            username=data["username"],
            password=data["password"],
            first_name=data.get("first_name", ""),
            last_name=data.get("last_name", ""),
            email=data.get("email", ""),
        )
        profile, _ = UserProfile.objects.get_or_create(user=new_user, defaults={"role": UserProfile.ROLE_VIEWER})
        profile.role = requested_role
        new_user.is_superuser = profile.role == UserProfile.ROLE_SUPERUSER
        new_user.is_staff = profile.role in {UserProfile.ROLE_SUPERUSER, UserProfile.ROLE_ADMIN}
        new_user.save(update_fields=["is_superuser", "is_staff"])
        profile.save(update_fields=["role", "updated_at"])
        _record_audit_event("user.created", {"username": new_user.username, "role": profile.role, "performed_by": _get_request_username(request)})
        return Response(UserProfileSerializer(profile).data, status=status.HTTP_201_CREATED)

    @action(detail=True, methods=["patch"], url_path="update-role")
    def update_role(self, request, pk=None):
        err = self._require_user_manager(request)
        if err:
            return err

        try:
            profile = UserProfile.objects.select_related("user").get(pk=pk)
        except UserProfile.DoesNotExist:
            return Response({"detail": "Utente non trovato."}, status=status.HTTP_404_NOT_FOUND)

        if not self._can_manage_target(request, profile):
            return _role_forbidden("Gli administrator non possono modificare account superuser.")

        allowed_roles = {choice[0] for choice in UserProfile.ROLE_CHOICES}
        new_role = request.data.get("role", "").strip()
        if new_role and new_role not in allowed_roles:
            return Response({"detail": f"Ruolo non valido. Valori ammessi: {', '.join(sorted(allowed_roles))}"}, status=status.HTTP_400_BAD_REQUEST)

        if (not self._is_superuser_actor(request)) and new_role == UserProfile.ROLE_SUPERUSER:
            return _role_forbidden("Gli administrator non possono assegnare il ruolo superuser.")

        if new_role:
            previous_role = profile.role
            profile.role = new_role
            profile.user.is_superuser = new_role == UserProfile.ROLE_SUPERUSER
            profile.user.is_staff = new_role in {UserProfile.ROLE_SUPERUSER, UserProfile.ROLE_ADMIN}
            profile.user.save(update_fields=["is_superuser", "is_staff"])
            _record_audit_event("user.role_changed", {"username": profile.user.username, "previous_role": previous_role, "new_role": new_role, "performed_by": _get_request_username(request)})

        is_active = request.data.get("is_active")
        if is_active is not None:
            previous_active = profile.is_active
            profile.is_active = bool(is_active)
            _record_audit_event("user.active_changed", {"username": profile.user.username, "previous_is_active": previous_active, "new_is_active": profile.is_active, "performed_by": _get_request_username(request)})

        profile.save(update_fields=["role", "is_active", "updated_at"])
        return Response(UserProfileSerializer(profile).data)

    @action(detail=True, methods=["delete"], url_path="delete")
    def delete_user(self, request, pk=None):
        err = self._require_user_manager(request)
        if err:
            return err

        try:
            profile = UserProfile.objects.select_related("user").get(pk=pk)
        except UserProfile.DoesNotExist:
            return Response({"detail": "Utente non trovato."}, status=status.HTTP_404_NOT_FOUND)

        if not self._can_manage_target(request, profile):
            return _role_forbidden("Gli administrator non possono eliminare account superuser.")

        if profile.user == request.user:
            return Response({"detail": "Non puoi eliminare te stesso."}, status=status.HTTP_400_BAD_REQUEST)

        _record_audit_event("user.deleted", {"username": profile.user.username, "role": profile.role, "performed_by": _get_request_username(request)})
        profile.user.delete()
        return Response(status=status.HTTP_204_NO_CONTENT)

    @action(detail=True, methods=["post"], url_path="reset-password")
    def reset_password(self, request, pk=None):
        err = self._require_user_manager(request)
        if err:
            return err

        try:
            profile = UserProfile.objects.select_related("user").get(pk=pk)
        except UserProfile.DoesNotExist:
            return Response({"detail": "Utente non trovato."}, status=status.HTTP_404_NOT_FOUND)

        if not self._can_manage_target(request, profile):
            return _role_forbidden("Gli administrator non possono modificare account superuser.")

        new_password = request.data.get("password", "").strip()
        if len(new_password) < 8:
            return Response({"detail": "La nuova password deve avere almeno 8 caratteri."}, status=status.HTTP_400_BAD_REQUEST)

        profile.user.set_password(new_password)
        profile.user.save(update_fields=["password"])
        _record_audit_event("user.password_reset", {"username": profile.user.username, "performed_by": _get_request_username(request)})
        return Response({"detail": "Password aggiornata."})
