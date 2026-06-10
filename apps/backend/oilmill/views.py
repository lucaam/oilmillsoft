from django.http import JsonResponse
from django.utils import timezone
from django.db import models as django_models
from django.db.models import Max, Sum
from django.contrib.auth import authenticate, get_user_model, login, logout
from django.views.decorators.csrf import ensure_csrf_cookie
from rest_framework import permissions, status, viewsets
from rest_framework.decorators import action, api_view, permission_classes
from rest_framework.response import Response
from rest_framework.views import APIView
from datetime import datetime, timedelta
from decimal import Decimal
import re

from .models import Customer, MillingBatch, QueueTicket, StorageTank, TankMovement, Weighing, UserProfile
from .serializers import (
    CreateUserSerializer,
    CustomerSerializer,
    MillingBatchSerializer,
    QueueTicketSerializer,
    StorageTankSerializer,
    TankMovementSerializer,
    WeighingIngestSerializer,
    WeighingManualCreateSerializer,
    WeighingSerializer,
    UserProfileSerializer,
)
from .istat_data import COUNTRY_CODES, ISTAT_COMMUNES, ITALIAN_PROVINCES, get_country_name, get_province_info


User = get_user_model()


def _extract_int(value):
    if value is None:
        return None
    match = re.search(r"(\d+)", str(value))
    if not match:
        return None
    return int(match.group(1))


def next_customer_number_value():
    max_value = 0
    for value in Customer.objects.values_list("customer_number", flat=True):
        parsed = _extract_int(value)
        if parsed is not None:
            max_value = max(max_value, parsed)

    legacy_max = Customer.objects.aggregate(max_legacy=Max("legacy_id"))["max_legacy"] or 0
    return str(max(max_value, int(legacy_max)) + 1)


def _minutes_between(start_dt, end_dt):
    if not start_dt or not end_dt:
        return None
    minutes = (end_dt - start_dt).total_seconds() / 60
    if minutes < 0:
        return None
    return round(minutes, 1)


def _avg_or_default(values, default_value):
    cleaned = [v for v in values if v is not None]
    if not cleaned:
        return float(default_value)
    return round(sum(cleaned) / len(cleaned), 1)


def build_operations_insights(now=None):
    now = now or timezone.now()

    tickets = list(
        QueueTicket.objects.select_related("customer", "weighing", "batch")
        .all()
        .order_by("queue_number")
    )
    batches = list(
        MillingBatch.objects.select_related("ticket", "ticket__weighing", "ticket__customer")
        .all()
        .order_by("-started_at")
    )

    weighing_to_queue = [_minutes_between(t.weighing.occurred_at, t.created_at) for t in tickets if t.weighing]
    queue_to_milling = [_minutes_between(b.ticket.created_at, b.started_at) for b in batches if b.ticket and b.started_at]
    milling_duration = [_minutes_between(b.started_at, b.completed_at) for b in batches if b.started_at and b.completed_at]
    total_cycle = [
        _minutes_between(b.ticket.weighing.occurred_at, b.completed_at)
        for b in batches
        if b.ticket and b.ticket.weighing and b.completed_at
    ]

    avg_weighing_to_queue = _avg_or_default(weighing_to_queue, 15)
    avg_queue_to_milling = _avg_or_default(queue_to_milling, 25)
    avg_milling_minutes = _avg_or_default(milling_duration, 50)
    avg_cycle_minutes = _avg_or_default(total_cycle, avg_weighing_to_queue + avg_queue_to_milling + avg_milling_minutes)

    completed_with_duration = [
        b for b in batches if b.started_at and b.completed_at and _minutes_between(b.started_at, b.completed_at)
    ]
    total_liters = sum(float(b.oil_liters or 0) for b in completed_with_duration)
    total_milling_hours = sum(_minutes_between(b.started_at, b.completed_at) for b in completed_with_duration) / 60 if completed_with_duration else 0
    throughput_lph = round(total_liters / total_milling_hours, 2) if total_milling_hours > 0 else 0

    milling_now = sorted(
        [t for t in tickets if t.status == QueueTicket.STATUS_MILLING],
        key=lambda t: t.queue_number,
    )
    active_milling = milling_now[0] if milling_now else None

    remaining_current_minutes = 0
    if active_milling:
        batch = getattr(active_milling, "batch", None)
        if batch and batch.started_at:
            elapsed = _minutes_between(batch.started_at, now) or 0
            remaining_current_minutes = max(round(avg_milling_minutes - elapsed, 1), 0)
        else:
            remaining_current_minutes = avg_milling_minutes

    queued_tickets = sorted(
        [t for t in tickets if t.status == QueueTicket.STATUS_QUEUED],
        key=lambda t: t.queue_number,
    )

    predictions = []
    for index, ticket in enumerate(queued_tickets):
        wait_minutes = remaining_current_minutes + (avg_milling_minutes * index)
        eta_start = now + timedelta(minutes=wait_minutes)
        eta_complete = eta_start + timedelta(minutes=avg_milling_minutes)

        from_weighing_to_start = None
        if ticket.weighing:
            from_weighing_to_start = _minutes_between(ticket.weighing.occurred_at, eta_start)

        predictions.append(
            {
                "ticket_id": ticket.id,
                "queue_number": ticket.queue_number,
                "customer_number": ticket.customer.customer_number,
                "customer_name": ticket.customer.full_name,
                "estimated_wait_minutes": round(wait_minutes, 1),
                "estimated_start_at": eta_start.isoformat(),
                "estimated_end_at": eta_complete.isoformat(),
                "estimated_total_from_weighing_minutes": from_weighing_to_start,
            }
        )

    return {
        "kpis": {
            "avg_weighing_to_queue_minutes": avg_weighing_to_queue,
            "avg_queue_to_milling_minutes": avg_queue_to_milling,
            "avg_milling_minutes": avg_milling_minutes,
            "avg_total_cycle_minutes": avg_cycle_minutes,
            "throughput_liters_per_hour": throughput_lph,
        },
        "queue_snapshot": {
            "queued": len(queued_tickets),
            "milling": len(milling_now),
            "predicted_next_start_in_minutes": round(predictions[0]["estimated_wait_minutes"], 1) if predictions else 0,
        },
        "predictions": predictions,
    }


def health(request):
    return JsonResponse({"status": "ok", "timestamp": timezone.now().isoformat()})


def home(request):
    return JsonResponse(
        {
            "name": "Oil Mill Backend",
            "health": "/healthz",
            "api": "/api/v1/",
            "admin": "/admin/",
        }
    )


class CustomerViewSet(viewsets.ModelViewSet):
    queryset = Customer.objects.all()
    serializer_class = CustomerSerializer
    permission_classes = [permissions.AllowAny]
    filterset_fields = [
        "customer_number",
        "legacy_id",
        "legacy_code",
        "tax_code",
        "vat_number",
        "phone",
        "mobile",
        "is_member",
        "conferitore",
        "city",
        "province",
        "country_code",
    ]
    search_fields = [
        "customer_number",
        "full_name",
        "phone",
        "mobile",
        "tax_code",
        "vat_number",
        "address",
        "residence",
        "city",
        "badge",
    ]

    def perform_create(self, serializer):
        customer_number = (serializer.validated_data.get("customer_number") or "").strip()
        if customer_number:
            serializer.save()
            return
        serializer.save(customer_number=next_customer_number_value())

    @action(detail=False, methods=["get"], url_path="next-number")
    def next_number(self, request):
        return Response({"next_customer_number": next_customer_number_value()})


class QueueTicketViewSet(viewsets.ModelViewSet):
    queryset = QueueTicket.objects.select_related("customer").all()
    serializer_class = QueueTicketSerializer
    permission_classes = [permissions.AllowAny]
    filterset_fields = ["status", "queue_number", "customer__customer_number"]

    @action(detail=True, methods=["post"], url_path="start-milling")
    def start_milling(self, request, pk=None):
        ticket = self.get_object()
        ticket.status = QueueTicket.STATUS_MILLING
        ticket.save(update_fields=["status", "updated_at"])
        return Response({"status": "milling", "ticket_id": ticket.id})

    @action(detail=False, methods=["post"], url_path="enqueue-customer")
    def enqueue_customer(self, request):
        customer_id = request.data.get("customer_id")
        olives_kg = request.data.get("olives_kg", 0)

        if not customer_id:
            return Response({"detail": "customer_id obbligatorio"}, status=status.HTTP_400_BAD_REQUEST)

        try:
            customer = Customer.objects.get(pk=customer_id)
        except Customer.DoesNotExist:
            return Response({"detail": "Cliente non trovato"}, status=status.HTTP_404_NOT_FOUND)

        max_queue = QueueTicket.objects.aggregate(max_num=Max("queue_number"))["max_num"] or 0
        ticket = QueueTicket.objects.create(
            customer=customer,
            queue_number=max_queue + 1,
            status=QueueTicket.STATUS_QUEUED,
            olives_kg=olives_kg,
        )
        serializer = self.get_serializer(ticket)
        return Response(serializer.data, status=status.HTTP_201_CREATED)

    @action(detail=True, methods=["post"], url_path="set-status")
    def set_status(self, request, pk=None):
        ticket = self.get_object()
        next_status = (request.data.get("status") or "").strip()

        allowed = {value for value, _label in QueueTicket.STATUS_CHOICES}
        if next_status not in allowed:
            return Response({"detail": "Stato non valido"}, status=status.HTTP_400_BAD_REQUEST)

        ticket.status = next_status
        ticket.save(update_fields=["status", "updated_at"])

        if next_status == QueueTicket.STATUS_MILLING and not hasattr(ticket, "batch"):
            MillingBatch.objects.create(ticket=ticket, started_at=timezone.now(), oil_liters=0)
        if next_status == QueueTicket.STATUS_COMPLETED and hasattr(ticket, "batch"):
            batch = ticket.batch
            if batch and not batch.completed_at:
                batch.completed_at = timezone.now()
                batch.save(update_fields=["completed_at"])

        return Response({"status": ticket.status, "ticket_id": ticket.id})

    @action(detail=True, methods=["post"], url_path="remove")
    def remove(self, request, pk=None):
        ticket = self.get_object()
        batch = getattr(ticket, "batch", None)
        if batch:
            batch.delete()
        ticket.delete()
        return Response(status=status.HTTP_204_NO_CONTENT)

    @action(detail=False, methods=["post"], url_path="advance-queue")
    def advance_queue(self, request):
        """Complete the current milling ticket (if any) and start milling the next queued one."""
        milling_ticket = (
            QueueTicket.objects.filter(status=QueueTicket.STATUS_MILLING)
            .order_by("queue_number")
            .first()
        )
        if milling_ticket:
            milling_ticket.status = QueueTicket.STATUS_COMPLETED
            milling_ticket.save(update_fields=["status", "updated_at"])
            batch = getattr(milling_ticket, "batch", None)
            if batch and not batch.completed_at:
                batch.completed_at = timezone.now()
                batch.save(update_fields=["completed_at"])

        next_ticket = (
            QueueTicket.objects.filter(status=QueueTicket.STATUS_QUEUED)
            .order_by("queue_number")
            .first()
        )
        if not next_ticket:
            return Response(
                {"detail": "Nessun ticket in coda da avanzare.", "completed_id": milling_ticket.id if milling_ticket else None},
                status=status.HTTP_200_OK,
            )

        next_ticket.status = QueueTicket.STATUS_MILLING
        next_ticket.save(update_fields=["status", "updated_at"])
        MillingBatch.objects.get_or_create(
            ticket=next_ticket,
            defaults={"started_at": timezone.now(), "oil_liters": 0},
        )

        return Response(
            {
                "completed_id": milling_ticket.id if milling_ticket else None,
                "started_id": next_ticket.id,
                "started_queue_number": next_ticket.queue_number,
                "customer_name": next_ticket.customer.full_name,
            },
            status=status.HTTP_200_OK,
        )


class MillingBatchViewSet(viewsets.ModelViewSet):
    queryset = MillingBatch.objects.select_related("ticket", "ticket__customer").all()
    serializer_class = MillingBatchSerializer
    permission_classes = [permissions.AllowAny]


class StorageTankViewSet(viewsets.ModelViewSet):
    queryset = StorageTank.objects.prefetch_related("movements").all()
    serializer_class = StorageTankSerializer
    permission_classes = [permissions.AllowAny]


class TankMovementViewSet(viewsets.ModelViewSet):
    queryset = TankMovement.objects.select_related("storage_tank", "milling_batch", "milling_batch__ticket", "milling_batch__ticket__customer").all()
    serializer_class = TankMovementSerializer
    permission_classes = [permissions.AllowAny]
    filterset_fields = ["storage_tank", "movement_type"]


class WeighingViewSet(viewsets.ModelViewSet):
    queryset = Weighing.objects.select_related("customer", "validated_by").all()
    serializer_class = WeighingSerializer
    permission_classes = [permissions.AllowAny]
    filterset_fields = ["source", "customer__customer_number", "movement_type", "is_validated"]

    @action(detail=False, methods=["post"], url_path="manual")
    def manual_create(self, request):
        serializer = WeighingManualCreateSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        weighing = serializer.save()
        return Response(WeighingSerializer(weighing).data, status=status.HTTP_201_CREATED)

    @action(detail=True, methods=["post"], url_path="validate")
    def validate_weighing(self, request, pk=None):
        weighing = self.get_object()
        if weighing.customer is None:
            return Response(
                {"detail": "Impossibile validare: la pesata non ha un cliente associato."},
                status=status.HTTP_400_BAD_REQUEST,
            )
        weighing.is_validated = True
        weighing.validated_at = timezone.now()
        weighing.validated_by = request.user if request.user.is_authenticated else None
        weighing.save(update_fields=["is_validated", "validated_at", "validated_by"])
        return Response(WeighingSerializer(weighing).data)

    @action(detail=True, methods=["post"], url_path="invalidate")
    def invalidate_weighing(self, request, pk=None):
        weighing = self.get_object()
        weighing.is_validated = False
        weighing.validated_at = None
        weighing.validated_by = None
        weighing.save(update_fields=["is_validated", "validated_at", "validated_by"])
        return Response(WeighingSerializer(weighing).data)

    @action(detail=True, methods=["post"], url_path="enqueue")
    def enqueue(self, request, pk=None):
        weighing = self.get_object()
        if hasattr(weighing, "queue_ticket") and weighing.queue_ticket is not None:
            return Response(
                {"detail": "Weighing already enqueued", "queue_ticket_id": weighing.queue_ticket.id},
                status=status.HTTP_200_OK,
            )

        if weighing.customer is None:
            return Response({"detail": "Cannot enqueue weighing without customer"}, status=status.HTTP_400_BAD_REQUEST)

        max_queue = QueueTicket.objects.aggregate(max_num=Max("queue_number"))["max_num"] or 0
        ticket = QueueTicket.objects.create(
            customer=weighing.customer,
            weighing=weighing,
            queue_number=max_queue + 1,
            status=QueueTicket.STATUS_QUEUED,
            olives_kg=weighing.net_kg,
        )
        return Response({"queue_ticket_id": ticket.id, "queue_number": ticket.queue_number}, status=status.HTTP_201_CREATED)


class WeighingIngestView(APIView):
    permission_classes = [permissions.AllowAny]

    def post(self, request):
        serializer = WeighingIngestSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)

        created_count = 0
        ignored_count = 0

        for item in serializer.validated_data["records"]:
            customer = None
            customer_code = item.get("customer_code")
            if customer_code:
                customer, _ = Customer.objects.get_or_create(
                    customer_number=customer_code,
                    defaults={"full_name": f"Cliente {customer_code}"},
                )

            source_ref = item.get("source_ref", "")
            defaults = {
                "customer": customer,
                "occurred_at": item["occurred_at"],
                "net_kg": item["net_kg"],
                "tare_kg": item.get("tare_kg"),
                "movement_type": item.get("movement_type", 1),
                "raw": item.get("raw", {}),
            }

            if source_ref:
                _, created = Weighing.objects.get_or_create(
                    source=item["source"],
                    source_ref=source_ref,
                    defaults=defaults,
                )
                if created:
                    created_count += 1
                else:
                    ignored_count += 1
            else:
                Weighing.objects.create(source=item["source"], source_ref="", **defaults)
                created_count += 1

        return Response(
            {"created": created_count, "ignored": ignored_count},
            status=status.HTTP_201_CREATED,
        )


class ISTATProvinceListView(APIView):
    """
    List all Italian provinces with their region and autocomplete support.
    Supports filtering by code prefix.
    """
    permission_classes = [permissions.AllowAny]

    def get(self, request):
        search = request.query_params.get("search", "").upper()
        results = []

        for code, info in ITALIAN_PROVINCES.items():
            if search and not (code.startswith(search) or info["name"].upper().startswith(search)):
                continue
            results.append({
                "code": code,
                "name": info["name"],
                "region": info["region"],
            })

        # Sort by code
        results.sort(key=lambda x: x["code"])
        return Response(results)


class ISTATCountryListView(APIView):
    """
    List all countries with ISO 3166-1 alpha-2 codes.
    Supports filtering by code prefix or country name.
    """
    permission_classes = [permissions.AllowAny]

    def get(self, request):
        search = request.query_params.get("search", "").upper()
        results = []

        for code, name in COUNTRY_CODES.items():
            if search and not (code.startswith(search) or name.upper().startswith(search)):
                continue
            results.append({
                "code": code,
                "name": name,
            })

        # Sort by name
        results.sort(key=lambda x: x["name"])
        return Response(results)


class ISTATCommuneListView(APIView):
    """
    List ISTAT communes (municipalities).
    Supports filtering by ISTAT code, name, or province code.
    """

    permission_classes = [permissions.AllowAny]

    def get(self, request):
        search = request.query_params.get("search", "").upper()
        province = request.query_params.get("province", "").upper()
        results = []

        for code, info in ISTAT_COMMUNES.items():
            name = info.get("name", "")
            prov = info.get("province", "")
            if province and prov != province:
                continue
            if search and not (code.startswith(search) or name.upper().startswith(search) or search in name.upper()):
                continue
            results.append({
                "code": code,
                "name": name,
                "province": prov,
            })

        results.sort(key=lambda x: (x["name"], x["code"]))
        return Response(results[:50])


class ISTATProvinceDetailView(APIView):
    """
    Get detailed information about a specific Italian province.
    """
    permission_classes = [permissions.AllowAny]

    def get(self, request, code):
        province = get_province_info(code)
        if not province:
            return Response(
                {"detail": "Provincia non trovata"},
                status=status.HTTP_404_NOT_FOUND
            )
        return Response({
            "code": code.upper(),
            "name": province["name"],
            "region": province["region"],
        })


@api_view(['GET'])
@permission_classes([permissions.IsAuthenticated])
def current_user(request):
    try:
        profile = request.user.profile
    except UserProfile.DoesNotExist:
        profile = UserProfile.objects.create(user=request.user, role=UserProfile.ROLE_VIEWER)

    serializer = UserProfileSerializer(profile)
    return Response(serializer.data)


@api_view(["GET"])
@permission_classes([permissions.AllowAny])
@ensure_csrf_cookie
def auth_state(request):
    has_users = User.objects.exists()

    if not request.user.is_authenticated:
        return Response(
            {
                "authenticated": False,
                "has_users": has_users,
            }
        )

    profile, _ = UserProfile.objects.get_or_create(
        user=request.user,
        defaults={"role": UserProfile.ROLE_VIEWER},
    )

    return Response(
        {
            "authenticated": True,
            "has_users": has_users,
            "user": UserProfileSerializer(profile).data,
        }
    )


@api_view(["POST"])
@permission_classes([permissions.AllowAny])
def auth_login(request):
    username = (request.data.get("username") or "").strip()
    password = request.data.get("password") or ""

    if not username or not password:
        return Response(
            {"detail": "Username e password sono obbligatori."},
            status=status.HTTP_400_BAD_REQUEST,
        )

    user = authenticate(request, username=username, password=password)
    if user is None:
        return Response(
            {"detail": "Credenziali non valide."},
            status=status.HTTP_401_UNAUTHORIZED,
        )

    login(request, user)
    profile, _ = UserProfile.objects.get_or_create(
        user=user,
        defaults={"role": UserProfile.ROLE_VIEWER},
    )

    return Response({"user": UserProfileSerializer(profile).data})


@api_view(["POST"])
@permission_classes([permissions.AllowAny])
def bootstrap_first_user(request):
    if User.objects.exists():
        return Response(
            {"detail": "Bootstrap disponibile solo quando non esistono utenti."},
            status=status.HTTP_403_FORBIDDEN,
        )

    username = (request.data.get("username") or "").strip()
    password = request.data.get("password") or ""
    first_name = (request.data.get("first_name") or "").strip()
    last_name = (request.data.get("last_name") or "").strip()

    if not username or not password:
        return Response(
            {"detail": "Username e password sono obbligatori."},
            status=status.HTTP_400_BAD_REQUEST,
        )

    if len(password) < 8:
        return Response(
            {"detail": "La password deve avere almeno 8 caratteri."},
            status=status.HTTP_400_BAD_REQUEST,
        )

    user = User.objects.create_user(
        username=username,
        password=password,
        first_name=first_name,
        last_name=last_name,
        is_staff=True,
        is_superuser=True,
    )
    profile = UserProfile.objects.create(user=user, role=UserProfile.ROLE_ADMIN, is_active=True)
    login(request, user)

    return Response({"user": UserProfileSerializer(profile).data}, status=status.HTTP_201_CREATED)


@api_view(["POST"])
@permission_classes([permissions.AllowAny])
def auth_logout(request):
    logout(request)
    return Response({"status": "ok"})


@api_view(["GET"])
@permission_classes([permissions.AllowAny])
def dashboard_summary(request):
    today = timezone.localdate()
    now   = timezone.now()

    # ─── period parameter ─────────────────────────────────────────
    period = request.query_params.get("period", "week")   # day | week | month
    if period == "day":
        period_days = 1
        bucket_fmt  = "%H:%M"      # hourly label
        bucket_td   = timedelta(hours=1)
        buckets     = [today.strftime("%Y-%m-%d") + f"T{h:02d}:00" for h in range(24)]
    elif period == "month":
        period_days = 30
        bucket_fmt  = "%d/%m"
        bucket_td   = timedelta(days=1)
    else:   # week default
        period_days = 7
        bucket_fmt  = "%d/%m"
        bucket_td   = timedelta(days=1)

    period_start = today - timedelta(days=period_days - 1)

    # ─── daily weights in chosen period ───────────────────────────
    weighings_window = Weighing.objects.filter(occurred_at__date__gte=period_start)
    period_weights   = []

    if period == "day":
        for h in range(24):
            total_kg = (
                weighings_window
                .filter(occurred_at__date=today, occurred_at__hour=h)
                .aggregate(total=Sum("net_kg"))["total"] or Decimal("0")
            )
            period_weights.append({
                "date":  f"{today.isoformat()}T{h:02d}:00",
                "label": f"{h:02d}:00",
                "kg":    float(total_kg),
            })
    else:
        for offset in range(period_days):
            day = today - timedelta(days=period_days - 1 - offset)
            total_kg = (
                weighings_window
                .filter(occurred_at__date=day)
                .aggregate(total=Sum("net_kg"))["total"] or Decimal("0")
            )
            period_weights.append({
                "date":  day.isoformat(),
                "label": day.strftime(bucket_fmt),
                "kg":    float(total_kg),
            })

    # ─── totals for the period ────────────────────────────────────
    period_totals = weighings_window.aggregate(
        total_kg=Sum("net_kg"),
        count=django_models.Count("id"),
        max_kg=django_models.Max("net_kg"),
        min_kg=django_models.Min("net_kg"),
    )

    # ─── queue counts ─────────────────────────────────────────────
    queue_counts = {
        status_code: QueueTicket.objects.filter(status=status_code).count()
        for status_code, _label in QueueTicket.STATUS_CHOICES
    }

    # ─── tanks ────────────────────────────────────────────────────
    tanks = StorageTank.objects.prefetch_related("movements").all()
    oil_by_tank = [
        {
            "tank":             tank.name,
            "code":             tank.code,
            "liters":           round(float(tank.current_liters or 0), 2),
            "capacity_liters":  float(tank.capacity_liters),
            "fill_percentage":  round(float(tank.fill_percentage or 0), 1),
            "status":           tank.status,
        }
        for tank in tanks
    ]

    oil_in_tanks_total = sum(item["liters"] for item in oil_by_tank)
    operations = build_operations_insights()

    return Response({
        "period": period,
        "totals": {
            "customers":         Customer.objects.count(),
            "weighings":         Weighing.objects.count(),
            "queued_tickets":    QueueTicket.objects.filter(status=QueueTicket.STATUS_QUEUED).count(),
            "olive_kg_today":    float(Weighing.objects.filter(occurred_at__date=today).aggregate(total=Sum("net_kg"))["total"] or 0),
            "oil_liters_total":  float(MillingBatch.objects.aggregate(total=Sum("oil_liters"))["total"] or 0),
            "storage_tanks":     StorageTank.objects.count(),
            "active_tanks":      sum(1 for tank in oil_by_tank if tank["liters"] > 0),
            "oil_in_tanks_total": round(oil_in_tanks_total, 2),
        },
        "period_stats": {
            "total_kg":  float(period_totals["total_kg"] or 0),
            "count":     period_totals["count"] or 0,
            "max_kg":    float(period_totals["max_kg"] or 0),
            "min_kg":    float(period_totals["min_kg"] or 0),
        },
        "operations": operations,
        "charts": {
            "period_weights": period_weights,
            # legacy key kept for backwards compat
            "daily_weights":  period_weights,
            "queue_by_status": [
                {"status": status_code, "label": label, "count": queue_counts[status_code]}
                for status_code, label in QueueTicket.STATUS_CHOICES
            ],
            "oil_by_tank": oil_by_tank,
        },
    })


@api_view(["GET"])
@permission_classes([permissions.AllowAny])
def operations_insights(request):
    return Response(build_operations_insights())


@api_view(['POST'])
@permission_classes([permissions.IsAuthenticated])
def debug_reset_and_seed(request):
    try:
        profile = request.user.profile
        if profile.role != UserProfile.ROLE_ADMIN:
            return Response(
                {"detail": "Admin access required"},
                status=status.HTTP_403_FORBIDDEN
            )
    except UserProfile.DoesNotExist:
        return Response(
            {"detail": "User profile not found"},
            status=status.HTTP_403_FORBIDDEN
        )

    TankMovement.objects.all().delete()
    StorageTank.objects.all().delete()
    MillingBatch.objects.all().delete()
    QueueTicket.objects.all().delete()
    Weighing.objects.all().delete()
    Customer.objects.all().delete()

    customers = [
        Customer.objects.create(
            customer_number="C001",
            full_name="Mario Rossi",
            tax_code="RSSMRA80A01H501U",
        ),
        Customer.objects.create(
            customer_number="C002",
            full_name="Azienda Agricola Bianchi",
            vat_number="01234567890",
        ),
        Customer.objects.create(
            customer_number="C003",
            full_name="Lucia Verdi",
            tax_code="VRDLCU85M41H501H",
        ),
    ]

    now = datetime.now()
    weighings = []
    for i, customer in enumerate(customers):
        weighing = Weighing.objects.create(
            customer=customer,
            source="scale",
            source_ref=f"weighing_{i}",
            occurred_at=now.replace(hour=8 + i, minute=i*30, second=0, microsecond=0),
            net_kg=Decimal(str(120 + i*10)),
            tare_kg=Decimal("5.5"),
            movement_type=1,
        )
        weighings.append(weighing)

    seeded_batches = []
    for i, weighing in enumerate(weighings):
        ticket = QueueTicket.objects.create(
            customer=weighing.customer,
            weighing=weighing,
            queue_number=i + 1,
            status=QueueTicket.STATUS_QUEUED if i < 2 else QueueTicket.STATUS_MILLING,
            olives_kg=weighing.net_kg,
        )

        if ticket.status == QueueTicket.STATUS_MILLING:
            seeded_batches.append(MillingBatch.objects.create(
                ticket=ticket,
                started_at=now,
                oil_liters=Decimal("30.60"),
                notes="Seed debug batch",
            ))

    tanks = [
        StorageTank.objects.create(
            code="B001",
            name="Botte Acciaio 1",
            capacity_liters=Decimal("500.00"),
            material="Acciaio inox",
            location="Magazzino nord",
            status=StorageTank.STATUS_IN_USE,
        ),
        StorageTank.objects.create(
            code="B002",
            name="Botte Acciaio 2",
            capacity_liters=Decimal("350.00"),
            material="Acciaio inox",
            location="Magazzino sud",
            status=StorageTank.STATUS_AVAILABLE,
        ),
    ]

    if seeded_batches:
        TankMovement.objects.create(
            storage_tank=tanks[0],
            milling_batch=seeded_batches[0],
            movement_type=TankMovement.TYPE_LOAD,
            liters=Decimal("30.60"),
            moved_at=now,
            notes="Carico iniziale da batch seed",
        )

    TankMovement.objects.create(
        storage_tank=tanks[1],
        movement_type=TankMovement.TYPE_ADJUSTMENT,
        liters=Decimal("120.00"),
        moved_at=now - timedelta(hours=1),
        notes="Giacenza iniziale inventario",
    )

    return Response({
        "status": "reset_complete",
        "customers_created": len(customers),
        "weighings_created": len(weighings),
        "queue_tickets_created": 3,
        "milling_batches_created": 1,
        "storage_tanks_created": len(tanks),
        "tank_movements_created": 2,
    })


class UserManagementViewSet(viewsets.ViewSet):
    """
    Admin-only viewset for listing, creating, updating role/status, and deleting users.
    """
    permission_classes = [permissions.IsAuthenticated]

    def _require_admin(self, request):
        try:
            if request.user.profile.role != UserProfile.ROLE_ADMIN:
                return Response({"detail": "Solo gli amministratori possono gestire gli utenti."}, status=status.HTTP_403_FORBIDDEN)
        except UserProfile.DoesNotExist:
            return Response({"detail": "Profilo utente mancante."}, status=status.HTTP_403_FORBIDDEN)
        return None

    def list(self, request):
        err = self._require_admin(request)
        if err:
            return err
        profiles = UserProfile.objects.select_related("user").all().order_by("user__username")
        serializer = UserProfileSerializer(profiles, many=True)
        return Response(serializer.data)

    def create(self, request):
        err = self._require_admin(request)
        if err:
            return err

        serializer = CreateUserSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        data = serializer.validated_data

        if User.objects.filter(username=data["username"]).exists():
            return Response({"detail": "Username già in uso."}, status=status.HTTP_400_BAD_REQUEST)

        new_user = User.objects.create_user(
            username=data["username"],
            password=data["password"],
            first_name=data.get("first_name", ""),
            last_name=data.get("last_name", ""),
            email=data.get("email", ""),
        )
        profile = UserProfile.objects.create(user=new_user, role=data.get("role", UserProfile.ROLE_VIEWER))
        return Response(UserProfileSerializer(profile).data, status=status.HTTP_201_CREATED)

    @action(detail=True, methods=["patch"], url_path="update-role")
    def update_role(self, request, pk=None):
        err = self._require_admin(request)
        if err:
            return err

        try:
            profile = UserProfile.objects.select_related("user").get(pk=pk)
        except UserProfile.DoesNotExist:
            return Response({"detail": "Utente non trovato."}, status=status.HTTP_404_NOT_FOUND)

        allowed_roles = {choice[0] for choice in UserProfile.ROLE_CHOICES}
        new_role = request.data.get("role", "").strip()
        if new_role and new_role not in allowed_roles:
            return Response({"detail": f"Ruolo non valido. Valori ammessi: {', '.join(sorted(allowed_roles))}"}, status=status.HTTP_400_BAD_REQUEST)

        if new_role:
            profile.role = new_role

        is_active = request.data.get("is_active")
        if is_active is not None:
            profile.is_active = bool(is_active)

        profile.save(update_fields=["role", "is_active", "updated_at"])
        return Response(UserProfileSerializer(profile).data)

    @action(detail=True, methods=["delete"], url_path="delete")
    def delete_user(self, request, pk=None):
        err = self._require_admin(request)
        if err:
            return err

        try:
            profile = UserProfile.objects.select_related("user").get(pk=pk)
        except UserProfile.DoesNotExist:
            return Response({"detail": "Utente non trovato."}, status=status.HTTP_404_NOT_FOUND)

        if profile.user == request.user:
            return Response({"detail": "Non puoi eliminare te stesso."}, status=status.HTTP_400_BAD_REQUEST)

        profile.user.delete()
        return Response(status=status.HTTP_204_NO_CONTENT)

    @action(detail=True, methods=["post"], url_path="reset-password")
    def reset_password(self, request, pk=None):
        err = self._require_admin(request)
        if err:
            return err

        try:
            profile = UserProfile.objects.select_related("user").get(pk=pk)
        except UserProfile.DoesNotExist:
            return Response({"detail": "Utente non trovato."}, status=status.HTTP_404_NOT_FOUND)

        new_password = request.data.get("password", "").strip()
        if len(new_password) < 8:
            return Response({"detail": "La nuova password deve avere almeno 8 caratteri."}, status=status.HTTP_400_BAD_REQUEST)

        profile.user.set_password(new_password)
        profile.user.save(update_fields=["password"])
        return Response({"detail": "Password aggiornata."})

