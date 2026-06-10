from django.http import JsonResponse
from django.utils import timezone
from django.db.models import Max
from rest_framework import permissions, status, viewsets
from rest_framework.decorators import action
from rest_framework.response import Response
from rest_framework.views import APIView
from rest_framework.decorators import api_view, permission_classes
from django.contrib.auth.models import User
from datetime import datetime
from decimal import Decimal

from .models import Customer, MillingBatch, QueueTicket, Weighing, UserProfile
from .serializers import (
    CustomerSerializer,
    MillingBatchSerializer,
    QueueTicketSerializer,
    WeighingIngestSerializer,
    WeighingSerializer,
, UserProfileSerializer)
from .istat_data import ITALIAN_PROVINCES, COUNTRY_CODES, get_province_info, get_country_name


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
    """Get current user profile with role information"""
    try:
        profile = request.user.userprofile
    except UserProfile.DoesNotExist:
        profile = UserProfile.objects.create(user=request.user, role=UserProfile.ROLE_VIEWER)
    
    serializer = UserProfileSerializer(profile)
    return Response(serializer.data)


@api_view(['POST'])
@permission_classes([permissions.IsAuthenticated])
def debug_reset_and_seed(request):
    """ADMIN ONLY: Reset database and create test data"""
    try:
        profile = request.user.userprofile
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
    
    # Delete all data
    QueueTicket.objects.all().delete()
    MillingBatch.objects.all().delete()
    Weighing.objects.all().delete()
    Customer.objects.all().delete()
    
    # Create test customers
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
    
    # Create test weighings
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
    
    # Create test queue tickets
    for i, weighing in enumerate(weighings):
        ticket = QueueTicket.objects.create(
            customer=weighing.customer,
            weighing=weighing,
            queue_number=i + 1,
            status=QueueTicket.STATUS_QUEUED if i < 2 else QueueTicket.STATUS_MILLING,
            olives_kg=weighing.net_kg,
        )
        
        # Create milling batch for the one in milling status
        if ticket.status == QueueTicket.STATUS_MILLING:
            MillingBatch.objects.create(
                ticket=ticket,
                customer=ticket.customer,
                input_kg=weighing.net_kg,
                yield_percentage=Decimal("25.5"),
                oil_produced_kg=Decimal(str(float(weighing.net_kg) * 0.255)),
            )
    
    return Response({
        "status": "reset_complete",
        "customers_created": len(customers),
        "weighings_created": len(weighings),
        "queue_tickets_created": 3,
        "milling_batches_created": 1,
    })
