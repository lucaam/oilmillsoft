"""Storage tanks and their movements: /storage-tanks/ and /tank-movements/ (router, config/urls.py),
F6+ADM-2 (docs/specs/amministrazione-sian-pacchetti.md §4.4).

- Tanks: the STAFF read and write them (``retired_at`` only the ADMINS), with the stock per
  owner (``owners``), the litres and kilos, the free litres, the provenance of the oil in them
  (``origins``) and the warnings; every write through services.tanks (atomic, audited). The
  tablet reads a reduced form (``id, code, name, sian_code, free_liters, origins``, retired
  tanks left out) to choose the tank of a T0B milling.
- Movements: STAFF, read only. They are immutable: POST, PUT, PATCH and DELETE answer 405
  ``movement_immutable``; a mistake is reversed (``POST /tank-movements/{id}/reverse/``, policy
  ``stock_adjustment_roles``) through services.stock, the only writer.

Decimals are strings with 2 decimals (kg, litres; the fill percent with 1). The lists cost
the same queries for 1 or 25 rows: the stock of a page of tanks is one grouped query.
"""

from datetime import timedelta
from decimal import ROUND_HALF_UP, Decimal

from django.db.models import ProtectedError
from django.utils.dateparse import parse_date
from rest_framework import serializers, status, viewsets
from rest_framework.decorators import action
from rest_framework.exceptions import APIException
from rest_framework.response import Response

from ..idempotency import idempotent
from ..models import StorageTank, TankMovement
from ..permissions import ADMINS, STAFF, TABLET, fields_require, has_role, policy_roles, roles_required
from ..services import stock
from ..services import tanks as tank_service

urlpatterns = []

TANK_SUMMARIES = "tank_summaries"
TANK_ORIGINS = "tank_origins"
TANK_MIXES = "tank_mixes"
PERCENT = Decimal("0.1")


def _text(value):
    return stock.text(value)


def _datetime(value):
    return serializers.DateTimeField().to_representation(value) if value else None


def tank_ref(tank):
    return {"id": tank.id, "code": tank.code, "name": tank.name, "sian_code": tank.sian_code}


def movement_data(movement):
    """A movement as the API gives it (ids, codes, decimal strings; the owner by its
    customer number only). ``reversed_by``, ``owner``, ``storage_tank``, ``created_by`` and
    ``ticket`` select_related by the caller."""
    owner = movement.owner if movement.owner_id else None
    try:
        reversed_by = movement.reversed_by.id
    except TankMovement.DoesNotExist:
        reversed_by = None
    action_code = stock.source_action(movement)
    reversible = (
        movement.kind != TankMovement.KIND_REVERSAL and reversed_by is None and action_code is None
        and bool(movement.kg) and movement.kg > 0
    )
    data = {
        "id": movement.id,
        "storage_tank": tank_ref(movement.storage_tank),
        "kind": movement.kind,
        "direction": movement.direction,
        "movement_type": movement.movement_type,
        "kg": _text(movement.kg),
        "liters": _text(movement.liters),
        "signed_kg": _text((movement.kg or 0) * movement.direction),
        "signed_liters": _text(movement.signed_liters),
        "density_kg_per_l": str(movement.density_kg_per_l) if movement.density_kg_per_l is not None else None,
        "owner": {"customer_id": owner.id, "customer_number": owner.customer_number} if owner else None,
        "ticket_id": movement.ticket_id,
        "ticket_queue_number": movement.ticket.queue_number if movement.ticket_id else None,
        "settlement_id": movement.settlement_id,
        "correction_id": movement.correction_id,
        "reverses_id": movement.reverses_id,
        "reversed_by_id": reversed_by,
        "pair_id": movement.pair_id,
        # B5: the tank's qualification after a load that mixed oil of different provenance
        "qualification_after": [
            {"is_organic": bool(key[0]), "certification": key[1], "certification_name": key[2]}
            for key in movement.qualification_after
        ] if movement.qualification_after else None,
        "milling_batch": movement.milling_batch_id,
        "reason": movement.reason,
        "document_ref": movement.document_ref,
        "notes": movement.notes,
        "moved_at": _datetime(movement.moved_at),
        "created_at": _datetime(movement.created_at),
        "created_by": movement.created_by.username if movement.created_by_id else None,
        "reversible": reversible,
        "source_action": action_code,
    }
    if hasattr(movement, "running_kg"):
        data["running_kg"] = _text(movement.running_kg)
    return data


MOVEMENT_RELATED = ("storage_tank", "owner", "ticket", "created_by", "reversed_by")
FREE_TEXTS = frozenset({"notes", "reason", "document_ref", "override_reason", "late_reason"})


def without_free_texts(data):
    """What ``@idempotent`` stores of a stock or delivery answer: everything but the free texts
    (notes, reasons, document references), which may name a person (§1.2, idempotency)."""
    if isinstance(data, dict):
        return {key: without_free_texts(value) for key, value in data.items() if key not in FREE_TEXTS}
    if isinstance(data, list):
        return [without_free_texts(item) for item in data]
    return data


def movements_of(movements):
    return [movement_data(movement) for movement in movements]


def _owners(summary):
    return [
        {"customer_id": owner["customer_id"], "customer_number": owner["customer_number"],
         "kg": _text(owner["kg"]), "liters": _text(owner["liters"])}
        for owner in summary["owners"]
    ]


class _TankSummaryMixin:
    def _summary(self, obj):
        summaries = self.context.get(TANK_SUMMARIES)
        if summaries is None or obj.id not in summaries:
            summaries = stock.tank_summaries([obj.id])
        return summaries[obj.id]

    def _free(self, obj):
        return max(stock.quantize(obj.capacity_liters) - self._summary(obj)["current_liters"], stock.ZERO)

    def get_free_liters(self, obj):
        return _text(self._free(obj))

    def _provenance(self, obj):
        origins, mixes = self.context.get(TANK_ORIGINS), self.context.get(TANK_MIXES)
        if origins is None or mixes is None or obj.id not in origins:
            origins, mixes = stock.tank_provenance([obj.id])
        return origins[obj.id], mixes[obj.id]

    def get_origins(self, obj):
        return self._provenance(obj)[0]

    def get_mixed_origin(self, obj):
        """B5: the load whose mix of provenance left the tank its qualification (``origins``), or
        None."""
        return self._provenance(obj)[1]


class StorageTankSerializer(_TankSummaryMixin, serializers.ModelSerializer):
    current_liters = serializers.SerializerMethodField()
    current_kg = serializers.SerializerMethodField()
    free_liters = serializers.SerializerMethodField()
    fill_percent = serializers.SerializerMethodField()
    fill_percentage = serializers.SerializerMethodField()  # the name before wave E
    owners = serializers.SerializerMethodField()
    origins = serializers.SerializerMethodField()
    mixed_origin = serializers.SerializerMethodField()
    warnings = serializers.SerializerMethodField()

    class Meta:
        model = StorageTank
        fields = [
            "id", "code", "name", "capacity_liters", "capacity_kg", "current_liters", "current_kg", "free_liters", "fill_percent",
            "fill_percentage", "material", "location", "status", "notes", "sian_code", "retired_at", "owners", "origins",
            "mixed_origin", "warnings", "reserved_for", "created_at",
        ]
        # ADM-4: the capacity in kg the SIAN container registry (ANAGSILO) asks for; null: not set
        extra_kwargs = {"capacity_kg": {"min_value": Decimal("0.01"), "required": False, "allow_null": True}}

    def get_current_liters(self, obj):
        return _text(self._summary(obj)["current_liters"])

    def get_current_kg(self, obj):
        return _text(self._summary(obj)["current_kg"])

    def get_fill_percent(self, obj):
        if not obj.capacity_liters:
            return "0.0"
        percent = self._summary(obj)["current_liters"] / obj.capacity_liters * 100
        return str(percent.quantize(PERCENT, rounding=ROUND_HALF_UP))

    def get_fill_percentage(self, obj):
        return self.get_fill_percent(obj)

    def get_owners(self, obj):
        return _owners(self._summary(obj))

    def get_warnings(self, obj):
        return list(self._summary(obj)["warnings"])


class TabletTankSerializer(_TankSummaryMixin, serializers.ModelSerializer):
    """The tablet's form: what it needs to choose a T0B tank, never the owners."""

    free_liters = serializers.SerializerMethodField()
    origins = serializers.SerializerMethodField()
    mixed_origin = serializers.SerializerMethodField()

    class Meta:
        model = StorageTank
        fields = ["id", "code", "name", "sian_code", "free_liters", "origins", "mixed_origin"]
        read_only_fields = fields


def _is_staff(user):
    return has_role(user, *STAFF)


class StorageTankViewSet(viewsets.ModelViewSet):
    """Tanks: the STAFF read and write; the tablet reads the reduced form. ``retired_at`` is
    written by the ADMINS only (403). Writes go through services.tanks (atomic, audited)."""

    queryset = StorageTank.objects.all()
    serializer_class = StorageTankSerializer
    permission_classes = [
        roles_required(*STAFF, read=(TABLET,)),
        fields_require(ADMINS, "retired_at", message="Solo un amministratore ritira una botte."),
    ]

    def get_queryset(self):
        queryset = super().get_queryset()
        if not _is_staff(self.request.user):
            queryset = queryset.filter(retired_at__isnull=True)
        return queryset

    def get_serializer_class(self):
        return StorageTankSerializer if _is_staff(self.request.user) else TabletTankSerializer

    def get_serializer(self, *args, **kwargs):
        """The stock (one grouped query) and the origins of the tanks being serialized, for the
        whole page at once."""
        instance = args[0] if args else kwargs.get("instance")
        if instance is not None:
            many = kwargs.get("many", False)
            tanks = list(instance) if many else [instance]
            if many:
                if args:
                    args = (tanks, *args[1:])
                else:
                    kwargs["instance"] = tanks
            ids = [tank.id for tank in tanks]
            summaries = stock.tank_summaries(ids)
            context = kwargs.pop("context", None) or self.get_serializer_context()
            context[TANK_SUMMARIES] = summaries
            context[TANK_ORIGINS], context[TANK_MIXES] = stock.tank_provenance(ids)
            kwargs["context"] = context
        return super().get_serializer(*args, **kwargs)

    def perform_create(self, serializer):
        serializer.instance = tank_service.create_tank(serializer.validated_data, actor=self.request.user)

    def perform_update(self, serializer):
        serializer.instance = tank_service.update_tank(serializer.instance.pk, serializer.validated_data, actor=self.request.user)

    def destroy(self, request, *args, **kwargs):
        tank = self.get_object()
        try:
            tank_service.delete_tank(tank.pk, actor=request.user)
        except ProtectedError:
            # the movements and the T0B millings are the oil's traceability: retire it instead
            return Response(
                {"detail": "La botte ha movimenti registrati (tracciabilità dell'olio): non si può eliminare, si ritira.",
                 "code": "tank_in_use"},
                status=status.HTTP_409_CONFLICT,
            )
        return Response(status=status.HTTP_204_NO_CONTENT)


class TankMovementSerializer(serializers.Serializer):
    def to_representation(self, instance):
        return movement_data(instance)


def _immutable():
    return Response(
        {"detail": "I movimenti di botte non si modificano né si eliminano: si stornano con un motivo.", "code": "movement_immutable"},
        status=status.HTTP_405_METHOD_NOT_ALLOWED,
    )


class InvalidDate(APIException):
    """400 ``{detail, code: "invalid_date", field}`` for a date filter that is no date (also an
    impossible one, "2026-02-30": parse_date raises ValueError)."""

    status_code = status.HTTP_400_BAD_REQUEST
    default_code = "invalid_date"

    def __init__(self, field):
        super().__init__({"detail": f"{field}: una data AAAA-MM-GG.", "code": "invalid_date", "field": field})


def _day_param(params, field):
    value = params.get(field) or ""
    if not value:
        return None
    try:
        day = parse_date(value)
    except ValueError:
        day = None
    if day is None:
        raise InvalidDate(field)
    return day


def _local_day_start(params, field):
    day = _day_param(params, field)
    return stock.start_of(day) if day is not None else None


class TankMovementViewSet(viewsets.ModelViewSet):
    """Tank movements, newest first: STAFF, read only. Filters ``tank`` (or ``storage_tank``),
    ``owner`` (a customer id or ``mill``), ``kind``, ``movement_type``, ``ticket``, ``date_from``
    and ``date_to`` (local dates, both included)."""

    queryset = TankMovement.objects.select_related(*MOVEMENT_RELATED).order_by("-moved_at", "-id")
    serializer_class = TankMovementSerializer
    permission_classes = [roles_required(*STAFF)]
    filterset_fields = None

    def get_queryset(self):
        queryset = super().get_queryset()
        params = self.request.query_params
        for name in ("tank", "storage_tank"):
            if params.get(name, "").isdigit():
                queryset = queryset.filter(storage_tank_id=int(params[name]))
        owner = params.get("owner", "")
        if owner == "mill" or owner.isdigit():
            queryset = queryset.filter(stock.owner_filter_q(owner))
        if params.get("ticket", "").isdigit():
            queryset = queryset.filter(ticket_id=int(params["ticket"]))
        kinds = [kind for kind in params.getlist("kind") for kind in kind.split(",") if kind]
        if kinds:
            queryset = queryset.filter(kind__in=kinds)
        types = [value for value in params.getlist("movement_type") for value in value.split(",") if value]
        if types:
            queryset = queryset.filter(movement_type__in=types)
        start = _local_day_start(params, "date_from")
        if start is not None:
            queryset = queryset.filter(moved_at__gte=start)
        end = _day_param(params, "date_to")
        if end is not None:
            queryset = queryset.filter(moved_at__lt=stock.start_of(end + timedelta(days=1)))
        return queryset

    def create(self, request, *args, **kwargs):
        return _immutable()

    def update(self, request, *args, **kwargs):
        return _immutable()

    def partial_update(self, request, *args, **kwargs):
        return _immutable()

    def destroy(self, request, *args, **kwargs):
        return _immutable()

    @action(detail=True, methods=["post"], url_path="reverse", permission_classes=[policy_roles("stock_adjustment_roles")])
    @idempotent(projection=without_free_texts)
    def reverse(self, request, pk=None):
        """``{reason}`` (10 to 200 characters) → 201 ``{reversal, movements, warnings}``."""
        movement = self.get_object()
        try:
            reversal, warnings = stock.reverse(movement, reason=request.data.get("reason"), actor=request.user)
        except stock.StockError as exc:
            return Response(exc.as_dict(), status=exc.status)
        created = [reversal, *getattr(reversal, "companions", [])]
        rows = {row.id: row for row in TankMovement.objects.select_related(*MOVEMENT_RELATED).filter(pk__in=[item.id for item in created])}
        return Response(
            {"reversal": movement_data(rows[reversal.id]), "movements": [movement_data(rows[item.id]) for item in created],
             "warnings": warnings},
            status=status.HTTP_201_CREATED,
        )
