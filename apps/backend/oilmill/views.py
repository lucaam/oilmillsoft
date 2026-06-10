from django.http import JsonResponse
from django.utils import timezone
from rest_framework import permissions, viewsets

from .models import Customer, MillingBatch, QueueTicket
from .serializers import CustomerSerializer, MillingBatchSerializer, QueueTicketSerializer


def health(request):
    return JsonResponse({"status": "ok", "timestamp": timezone.now().isoformat()})


class CustomerViewSet(viewsets.ModelViewSet):
    queryset = Customer.objects.all()
    serializer_class = CustomerSerializer
    permission_classes = [permissions.AllowAny]
    filterset_fields = ["customer_number", "tax_code", "phone"]
    search_fields = ["customer_number", "full_name", "phone"]


class QueueTicketViewSet(viewsets.ModelViewSet):
    queryset = QueueTicket.objects.select_related("customer").all()
    serializer_class = QueueTicketSerializer
    permission_classes = [permissions.AllowAny]
    filterset_fields = ["status", "queue_number"]


class MillingBatchViewSet(viewsets.ModelViewSet):
    queryset = MillingBatch.objects.select_related("ticket", "ticket__customer").all()
    serializer_class = MillingBatchSerializer
    permission_classes = [permissions.AllowAny]
