"""Storage tanks and their movements: /storage-tanks/ and /tank-movements/ (router, config/urls.py).

Moved here from views/queue.py and serializers.py by E0 (docs/specs/amministrazione-sian-pacchetti.md
§2 E0, point 6) without changing behaviour: office staff only, every write through
services.tanks (atomic, audited). F6+ADM-2 completes this module (§4.4): stock per owner,
immutable movements (405 ``movement_immutable``), the tablet's reduced form, reversals.

``urlpatterns``: the module's own paths under /api/v1/ (config.urls.FEATURE_URL_MODULES,
matched before the router), empty until the owner package adds them.

Litres: the movements API has always spoken signed litres for an ``adjustment``; since
migration 0064 a negative adjustment keeps its sign in ``direction`` (``TankMovement.api_liters``
reads it back), so the bodies are the same as before.
"""

from decimal import Decimal

from django.db.models import ProtectedError
from rest_framework import serializers, status, viewsets
from rest_framework.response import Response

from ..models import MillingBatch, StorageTank, TankMovement
from ..permissions import STAFF, roles_required
from ..public_payloads import decimal_text
from ..services import tanks as tank_service

urlpatterns = []


class StorageTankSerializer(serializers.ModelSerializer):
    current_liters = serializers.SerializerMethodField()
    fill_percentage = serializers.SerializerMethodField()

    class Meta:
        model = StorageTank
        fields = [
            "id",
            "code",
            "name",
            "capacity_liters",
            "current_liters",
            "fill_percentage",
            "material",
            "location",
            "status",
            "notes",
            "created_at",
        ]

    # decimal strings like the columns (L at 2 decimals, percent at 1), never floats
    def get_current_liters(self, obj):
        return decimal_text(obj.current_liters, Decimal("0.01"))

    def get_fill_percentage(self, obj):
        return decimal_text(obj.fill_percentage, Decimal("0.1"))


class TankMovementSerializer(serializers.ModelSerializer):
    storage_tank = StorageTankSerializer(read_only=True)
    storage_tank_id = serializers.PrimaryKeyRelatedField(
        source="storage_tank", queryset=StorageTank.objects.all(), write_only=True
    )
    milling_batch_id = serializers.PrimaryKeyRelatedField(
        source="milling_batch", queryset=MillingBatch.objects.all(), write_only=True, required=False, allow_null=True
    )

    class Meta:
        model = TankMovement
        fields = [
            "id",
            "storage_tank",
            "storage_tank_id",
            "milling_batch",
            "milling_batch_id",
            "movement_type",
            "liters",
            "moved_at",
            "notes",
        ]

    def to_representation(self, instance):
        data = super().to_representation(instance)
        data["liters"] = self.fields["liters"].to_representation(instance.api_liters)
        return data


class StorageTankViewSet(viewsets.ModelViewSet):
    """Tanks: office staff only. Writes go through services.tanks (atomic, audited)."""

    queryset = StorageTank.objects.prefetch_related("movements").all()
    serializer_class = StorageTankSerializer
    permission_classes = [roles_required(*STAFF)]

    def perform_create(self, serializer):
        serializer.instance = tank_service.create_tank(serializer.validated_data, actor=self.request.user)

    def perform_update(self, serializer):
        serializer.instance = tank_service.update_tank(serializer.instance.pk, serializer.validated_data, actor=self.request.user)

    def destroy(self, request, *args, **kwargs):
        tank = self.get_object()
        try:
            tank_service.delete_tank(tank.pk, actor=request.user)
        except ProtectedError:
            # the movements are the oil's traceability: a used tank is retired, not deleted
            return Response(
                {"detail": "La botte ha movimenti registrati (tracciabilità dell'olio): non si può eliminare."},
                status=status.HTTP_409_CONFLICT,
            )
        return Response(status=status.HTTP_204_NO_CONTENT)


class TankMovementViewSet(viewsets.ModelViewSet):
    """Tank movements: office staff only. Writes go through services.tanks (atomic, audited);
    ADM-2 (wave E) will make them immutable."""

    queryset = TankMovement.objects.select_related("storage_tank", "milling_batch", "milling_batch__ticket", "milling_batch__ticket__customer").all()
    serializer_class = TankMovementSerializer
    permission_classes = [roles_required(*STAFF)]
    filterset_fields = ["storage_tank", "movement_type"]

    def perform_create(self, serializer):
        serializer.instance = tank_service.create_movement(serializer.validated_data, actor=self.request.user)

    def perform_update(self, serializer):
        serializer.instance = tank_service.update_movement(serializer.instance.pk, serializer.validated_data, actor=self.request.user)

    def perform_destroy(self, instance):
        tank_service.delete_movement(instance.pk, actor=self.request.user)
