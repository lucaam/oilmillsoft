from django.http import JsonResponse
from django.utils import timezone
from django.db.models import Max, Sum
from django.contrib.auth import authenticate, get_user_model, login, logout
from django.views.decorators.csrf import ensure_csrf_cookie
from rest_framework import permissions, status, viewsets
from rest_framework.decorators import action, api_view, permission_classes
from rest_framework.response import Response
from rest_framework.views import APIView
from datetime import datetime, timedelta
from decimal import Decimal

from .models import Customer, MillingBatch, QueueTicket, StorageTank, TankMovement, Weighing, UserProfile
from .serializers import (
    CustomerSerializer,
    MillingBatchSerializer,
    QueueTicketSerializer,
    StorageTankSerializer,
    TankMovementSerializer,
    WeighingIngestSerializer,
    WeighingSerializer,
    UserProfileSerializer,
)
from .istat_data import ITALIAN_PROVINCES, COUNTRY_CODES, get_province_info, get_country_name


User = get_user_model()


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
    queryset = Weighing.objects.select_related("customer").all()
    serializer_class = WeighingSerializer
    permission_classes = [permissions.AllowAny]
    filterset_fields = ["source", "customer__customer_number", "movement_type"]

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
    start_day = timezone.now() - timedelta(days=6)

    queue_counts = {
        status_code: QueueTicket.objects.filter(status=status_code).count()
        for status_code, _label in QueueTicket.STATUS_CHOICES
    }

    weighings_window = Weighing.objects.filter(occurred_at__date__gte=start_day.date()).order_by("occurred_at")
    daily_weights = []
    for offset in range(7):
        day = today - timedelta(days=6 - offset)
        total_kg = weighings_window.filter(occurred_at__date=day).aggregate(total=Sum("net_kg"))["total"] or Decimal("0")
        daily_weights.append({
            "date": day.isoformat(),
            "label": day.strftime("%d/%m"),
            "kg": float(total_kg),
        })

    tanks = StorageTank.objects.prefetch_related("movements").all()
    oil_by_tank = [
        {
            "tank": tank.name,
            "code": tank.code,
            "liters": round(float(tank.current_liters or 0), 2),
            "capacity_liters": float(tank.capacity_liters),
            "fill_percentage": round(float(tank.fill_percentage or 0), 1),
            "status": tank.status,
        }
        for tank in tanks
    ]

    oil_in_tanks_total = sum(item["liters"] for item in oil_by_tank)

    return Response({
        "totals": {
            "customers": Customer.objects.count(),
            "weighings": Weighing.objects.count(),
            "queued_tickets": QueueTicket.objects.filter(status=QueueTicket.STATUS_QUEUED).count(),
            "olive_kg_today": float(Weighing.objects.filter(occurred_at__date=today).aggregate(total=Sum("net_kg"))["total"] or 0),
            "oil_liters_total": float(MillingBatch.objects.aggregate(total=Sum("oil_liters"))["total"] or 0),
            "storage_tanks": StorageTank.objects.count(),
            "active_tanks": sum(1 for tank in oil_by_tank if tank["liters"] > 0),
            "oil_in_tanks_total": round(oil_in_tanks_total, 2),
        },
        "charts": {
            "daily_weights": daily_weights,
            "queue_by_status": [
                {"status": status_code, "label": label, "count": queue_counts[status_code]}
                for status_code, label in QueueTicket.STATUS_CHOICES
            ],
            "oil_by_tank": oil_by_tank,
        },
    })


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
