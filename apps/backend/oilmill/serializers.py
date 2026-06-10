from rest_framework import serializers

from .models import Customer, MillingBatch, QueueTicket, Weighing


class CustomerSerializer(serializers.ModelSerializer):
    def to_internal_value(self, data):
        mutable = dict(data)
        for key in [
            "customer_number",
            "full_name",
            "tax_code",
            "vat_number",
            "phone",
            "mobile",
            "residence",
            "city",
            "province",
            "comune_code",
            "country_code",
            "conferitore",
            "badge",
            "address",
        ]:
            value = mutable.get(key)
            if isinstance(value, str):
                mutable[key] = value.strip()

        for key in ["tax_code", "province", "country_code", "conferitore"]:
            value = mutable.get(key)
            if isinstance(value, str):
                mutable[key] = value.upper()

        value = mutable.get("vat_number")
        if isinstance(value, str):
            mutable["vat_number"] = value.replace(" ", "")

        return super().to_internal_value(mutable)

    def validate_tax_code(self, value):
        if not value:
            return value
        if len(value) != 16:
            raise serializers.ValidationError("Codice fiscale non valido: servono 16 caratteri.")
        return value

    def validate_vat_number(self, value):
        if not value:
            return value
        if len(value) != 11 or not value.isdigit():
            raise serializers.ValidationError("Partita IVA non valida: servono 11 cifre.")
        return value

    def validate_comune_code(self, value):
        if not value:
            return value
        if len(value) != 3:
            raise serializers.ValidationError("Codice comune deve essere di 3 caratteri.")
        return value

    def validate_conferitore(self, value):
        if not value:
            return value
        if value not in {"S", "N", "Y"}:
            raise serializers.ValidationError("Conferitore deve essere S, N o Y.")
        return value

    class Meta:
        model = Customer
        fields = [
            "id",
            "customer_number",
            "legacy_id",
            "legacy_code",
            "full_name",
            "tax_code",
            "vat_number",
            "phone",
            "mobile",
            "residence",
            "city",
            "province",
            "comune_code",
            "country_code",
            "birth_date",
            "customer_type",
            "customer_flag",
            "is_member",
            "conferitore",
            "badge",
            "address",
            "extra",
            "created_at",
        ]


class QueueTicketSerializer(serializers.ModelSerializer):
    customer = CustomerSerializer(read_only=True)
    weighing = serializers.PrimaryKeyRelatedField(read_only=True)
    customer_id = serializers.PrimaryKeyRelatedField(
        source="customer", queryset=Customer.objects.all(), write_only=True
    )
    weighing_id = serializers.PrimaryKeyRelatedField(
        source="weighing",
        queryset=Weighing.objects.all(),
        write_only=True,
        required=False,
        allow_null=True,
    )

    class Meta:
        model = QueueTicket
        fields = [
            "id",
            "customer",
            "weighing",
            "customer_id",
            "weighing_id",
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


class WeighingSerializer(serializers.ModelSerializer):
    customer = CustomerSerializer(read_only=True)
    customer_id = serializers.PrimaryKeyRelatedField(
        source="customer", queryset=Customer.objects.all(), write_only=True, required=False, allow_null=True
    )

    class Meta:
        model = Weighing
        fields = [
            "id",
            "customer",
            "customer_id",
            "source",
            "source_ref",
            "occurred_at",
            "net_kg",
            "tare_kg",
            "movement_type",
            "raw",
            "created_at",
        ]


class WeighingIngestItemSerializer(serializers.Serializer):
    source = serializers.CharField(max_length=40)
    source_ref = serializers.CharField(max_length=120, required=False, allow_blank=True)
    occurred_at = serializers.DateTimeField()
    customer_code = serializers.CharField(max_length=32, required=False, allow_blank=True, allow_null=True)
    net_kg = serializers.FloatField()
    tare_kg = serializers.FloatField(required=False, allow_null=True)
    movement_type = serializers.IntegerField(required=False, default=1)
    raw = serializers.JSONField(required=False, default=dict)


class WeighingIngestSerializer(serializers.Serializer):
    records = WeighingIngestItemSerializer(many=True)
