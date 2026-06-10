from rest_framework import serializers

from .models import Customer, MillingBatch, QueueTicket


class CustomerSerializer(serializers.ModelSerializer):
    class Meta:
        model = Customer
        fields = [
            "id",
            "customer_number",
            "full_name",
            "tax_code",
            "phone",
            "address",
            "created_at",
        ]


class QueueTicketSerializer(serializers.ModelSerializer):
    customer = CustomerSerializer(read_only=True)
    customer_id = serializers.PrimaryKeyRelatedField(
        source="customer", queryset=Customer.objects.all(), write_only=True
    )

    class Meta:
        model = QueueTicket
        fields = [
            "id",
            "customer",
            "customer_id",
            "status",
            "queue_number",
            "olives_kg",
            "created_at",
            "updated_at",
        ]


class MillingBatchSerializer(serializers.ModelSerializer):
    class Meta:
        model = MillingBatch
        fields = [
            "id",
            "ticket",
            "started_at",
            "completed_at",
            "oil_liters",
            "notes",
        ]
