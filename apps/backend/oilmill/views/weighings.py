from decimal import Decimal

from django.contrib.auth import get_user_model
from django.db import transaction
from django.utils import timezone
from rest_framework import permissions, status, viewsets
from rest_framework.authentication import SessionAuthentication
from rest_framework.decorators import action
from rest_framework.response import Response
from rest_framework.views import APIView

from ..audit_retention import retention_cutoff
from ..device_auth import DeviceTokenAuthentication, device_scope, device_sources
from ..models import (
    AppConfiguration,
    AuditEvent,
    Customer,
    DeviceToken,
    QueueTicket,
    UserProfile,
    Weighing,
    WeighingConfiguration,
)
from ..permissions import ADMINS, FORKLIFT, INTAKE, STAFF, has_role, roles_required
from ..serializers import (
    CustomerSerializer,
    WeighingIngestSerializer,
    WeighingManualCreateSerializer,
    WeighingSerializer,
)
from ..services.numbering import next_customer_number
from ..services.partita import PartitaError, create_partita

User = get_user_model()
from .common import (
    _get_request_username,
    _has_any_role,
    _record_audit_event,
    _role_forbidden,
)


class WeighingViewSet(viewsets.ModelViewSet):
    queryset = Weighing.objects.select_related("customer", "validated_by").all()
    serializer_class = WeighingSerializer
    permission_classes = [roles_required(*INTAKE)]
    filterset_fields = ["source", "customer__customer_number", "movement_type", "is_validated"]

    def _require_weighings_access(self, request):
        if not _has_any_role(request.user, UserProfile.ROLE_SUPERUSER, UserProfile.ROLE_ADMIN, UserProfile.ROLE_OFFICE, UserProfile.ROLE_FORKLIFT):
            return _role_forbidden("Permessi insufficienti per accedere alle pesate.")
        return None

    def list(self, request, *args, **kwargs):
        err = self._require_weighings_access(request)
        if err:
            return err
        return super().list(request, *args, **kwargs)

    def retrieve(self, request, *args, **kwargs):
        err = self._require_weighings_access(request)
        if err:
            return err
        return super().retrieve(request, *args, **kwargs)

    def create(self, request, *args, **kwargs):
        err = self._require_weighings_access(request) or self._forbid_forklift_pricing(request, creating=True)
        if err:
            return err

        source = (request.data.get("source") or "").strip().lower()
        is_manual_source = source in {"", "manual"}
        if is_manual_source and not request.data.get("customer_id"):
            return Response(
                {"detail": "Non e possibile creare manualmente una pesata senza cliente."},
                status=status.HTTP_400_BAD_REQUEST,
            )
        return super().create(request, *args, **kwargs)

    def _forbid_forklift_pricing(self, request, creating=False):
        """Forklift drivers record weights; prices belong to the office. On create an empty
        price is fine (the default price applies); on update any price field is a change."""
        if not has_role(request.user, FORKLIFT) or "applied_price_per_kg" not in request.data:
            return None
        if creating and request.data.get("applied_price_per_kg") in (None, ""):
            return None
        return _role_forbidden("Il mulettista non può impostare i prezzi.")

    def _forbid_forklift_editing_validated(self, request):
        # A validated weighing is billed: the forklift may only correct pending ones.
        if has_role(request.user, FORKLIFT) and self.get_object().is_validated:
            return _role_forbidden("Il mulettista non può modificare una pesata validata.")
        return None

    def update(self, request, *args, **kwargs):
        err = (
            self._require_weighings_access(request)
            or self._forbid_forklift_pricing(request)
            or self._forbid_forklift_editing_validated(request)
        )
        if err:
            return err
        return super().update(request, *args, **kwargs)

    def partial_update(self, request, *args, **kwargs):
        err = (
            self._require_weighings_access(request)
            or self._forbid_forklift_pricing(request)
            or self._forbid_forklift_editing_validated(request)
        )
        if err:
            return err
        return super().partial_update(request, *args, **kwargs)

    @action(detail=True, methods=["post"], url_path="assign-customer")
    def assign_customer(self, request, pk=None):
        err = self._require_weighings_access(request)
        if err:
            return err

        weighing = self.get_object()
        if weighing.is_validated:
            return Response(
                {"detail": "Non puoi modificare il cliente di una pesata validata."},
                status=status.HTTP_400_BAD_REQUEST,
            )
        if weighing.queue_ticket_id is not None:
            # a partita holds the deliveries of one customer only
            return Response(
                {"detail": "La pesata è in coda in una partita: toglila dalla coda prima di cambiare cliente."},
                status=status.HTTP_400_BAD_REQUEST,
            )

        customer = None
        customer_id = request.data.get("customer_id")
        create_customer_payload = request.data.get("create_customer")

        if customer_id is not None:
            try:
                customer = Customer.objects.get(pk=customer_id)
            except Customer.DoesNotExist:
                return Response({"detail": "Cliente non trovato."}, status=status.HTTP_404_NOT_FOUND)
        elif isinstance(create_customer_payload, dict):
            if not has_role(request.user, *STAFF):
                # Intake roles (forklift) may only register a name: membership (member
                # price), fiscal data and contacts belong to the office.
                create_customer_payload = {
                    "first_name": create_customer_payload.get("first_name", ""),
                    "last_name": create_customer_payload.get("last_name", ""),
                    "quick_create": True,
                }
            customer_serializer = CustomerSerializer(data=create_customer_payload, context={"request": request})
            customer_serializer.is_valid(raise_exception=True)
            customer_number = (customer_serializer.validated_data.get("customer_number") or "").strip()
            if customer_number:
                customer = customer_serializer.save()
            else:
                with transaction.atomic():  # a failed INSERT gives the allocated number back
                    customer = customer_serializer.save(customer_number=next_customer_number())
        else:
            return Response(
                {"detail": "Fornire customer_id oppure create_customer."},
                status=status.HTTP_400_BAD_REQUEST,
            )

        weighing.customer = customer
        weighing.save(update_fields=["customer"])
        _record_audit_event(
            "weighing.customer_assigned",
            {
                "weighing_id": weighing.id,
                "customer_number": customer.customer_number,
                "performed_by": _get_request_username(request),
            },
            actor=request.user,
        )
        return Response(WeighingSerializer(weighing).data)

    def destroy(self, request, *args, **kwargs):
        err = self._require_weighings_access(request)
        if err:
            return err
        weighing = self.get_object()
        if has_role(request.user, FORKLIFT):
            return _role_forbidden("Il mulettista non può eliminare pesate.")
        if weighing.is_validated and not has_role(request.user, *ADMINS):
            return _role_forbidden("Solo gli amministratori possono eliminare una pesata validata.")
        return super().destroy(request, *args, **kwargs)

    @action(detail=False, methods=["post"], url_path="manual")
    def manual_create(self, request):
        err = self._require_weighings_access(request) or self._forbid_forklift_pricing(request, creating=True)
        if err:
            return err
        serializer = WeighingManualCreateSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        weighing = serializer.save()
        # ensure applied price is set on manual creates if not provided
        try:
            if getattr(weighing, 'applied_price_per_kg', None) is None:
                config = AppConfiguration.get_current()
                default_price = float(getattr(config, 'member_price_per_kg', 0) or 0) if (weighing.customer and getattr(weighing.customer, 'is_member', False)) else float(getattr(config, 'non_member_price_per_kg', 0) or 0)
                weighing.applied_price_per_kg = default_price
                weighing.save(update_fields=['applied_price_per_kg'])
        except Exception:
            pass
        return Response(WeighingSerializer(weighing).data, status=status.HTTP_201_CREATED)

    @action(detail=True, methods=["post"], url_path="validate")
    def validate_weighing(self, request, pk=None):
        err = self._require_weighings_access(request)
        if err:
            return err
        weighing = self.get_object()
        if weighing.customer is None:
            return Response(
                {"detail": "Impossibile validare: la pesata non ha un cliente associato."},
                status=status.HTTP_400_BAD_REQUEST,
            )
        weighing.is_validated = True
        weighing.validated_at = timezone.now()
        weighing.validated_by = request.user if request.user.is_authenticated else None
        # if weighing doesn't have an applied price, set default from app config
        try:
            config = AppConfiguration.get_current()
            default_price = float(getattr(config, 'member_price_per_kg', 0) or 0) if (weighing.customer and getattr(weighing.customer, 'is_member', False)) else float(getattr(config, 'non_member_price_per_kg', 0) or 0)
            if getattr(weighing, 'applied_price_per_kg', None) is None:
                weighing.applied_price_per_kg = default_price
        except Exception:
            pass
        weighing.save(update_fields=["is_validated", "validated_at", "validated_by", "applied_price_per_kg"])
        _record_audit_event(
            "weighing.validated",
            {
                "weighing_id": weighing.id,
                "customer_number": weighing.customer.customer_number,
                "net_kg": float(weighing.net_kg),
                "performed_by": _get_request_username(request),
            },
            actor=request.user,
        )

        if AppConfiguration.get_current().auto_enqueue_validated_weighings:
            if weighing.queue_ticket_id is None:
                ticket = create_partita(weighing.customer, [weighing], status=QueueTicket.STATUS_QUEUED)
                _record_audit_event(
                    "queue.enqueued",
                    {
                        "ticket_id": ticket.id,
                        "customer_number": ticket.customer.customer_number,
                        "queue_number": ticket.queue_number,
                        "performed_by": _get_request_username(request),
                        "auto_enqueue": True,
                    },
                    actor=request.user,
                )

        return Response(WeighingSerializer(weighing).data)

    @action(detail=True, methods=["post"], url_path="invalidate")
    def invalidate_weighing(self, request, pk=None):
        err = self._require_weighings_access(request)
        if err:
            return err
        weighing = self.get_object()
        weighing.is_validated = False
        weighing.validated_at = None
        weighing.validated_by = None
        weighing.save(update_fields=["is_validated", "validated_at", "validated_by"])
        return Response(WeighingSerializer(weighing).data)

    @action(detail=True, methods=["post"], url_path="enqueue")
    def enqueue(self, request, pk=None):
        err = self._require_weighings_access(request)
        if err:
            return err
        weighing = self.get_object()
        if weighing.queue_ticket_id is not None:
            return Response(
                {"detail": "Weighing already enqueued", "queue_ticket_id": weighing.queue_ticket_id},
                status=status.HTTP_200_OK,
            )
        if weighing.customer is None:
            return Response({"detail": "Cannot enqueue weighing without customer"}, status=status.HTTP_400_BAD_REQUEST)
        if not weighing.is_validated and weighing.source != "manual":
            return Response(
                {"detail": "Solo pesate validate o inserite manualmente possono essere inserite in coda."},
                status=status.HTTP_400_BAD_REQUEST,
            )
        with transaction.atomic():
            try:
                # locks the weighing: two concurrent clicks used to race into an IntegrityError (500)
                ticket = create_partita(weighing.customer, [weighing], status=QueueTicket.STATUS_QUEUED)
            except PartitaError as exc:
                weighing.refresh_from_db()
                if weighing.queue_ticket_id is not None:  # the other click won
                    return Response(
                        {"detail": "Weighing already enqueued", "queue_ticket_id": weighing.queue_ticket_id},
                        status=status.HTTP_200_OK,
                    )
                return Response({"detail": str(exc)}, status=status.HTTP_409_CONFLICT)
            _record_audit_event(
                "queue.enqueued",
                {
                    "ticket_id": ticket.id,
                    "customer_number": ticket.customer.customer_number,
                    "queue_number": ticket.queue_number,
                    "weighing_ids": [weighing.id],
                    "performed_by": _get_request_username(request),
                    "auto_enqueue": False,
                },
                actor=request.user,
                target=ticket,
            )
        return Response({"queue_ticket_id": ticket.id, "queue_number": ticket.queue_number}, status=status.HTTP_201_CREATED)


class AuditEventsView(APIView):
    permission_classes = [roles_required(*STAFF)]

    def get(self, request):
        if not _has_any_role(request.user, UserProfile.ROLE_SUPERUSER, UserProfile.ROLE_ADMIN, UserProfile.ROLE_OFFICE):
            return _role_forbidden("Permessi insufficienti per accedere agli eventi di audit.")
        try:
            limit = max(1, min(int(request.query_params.get("limit", 100)), 200))
        except (TypeError, ValueError):
            return Response({"detail": "Parametro limit non valido."}, status=status.HTTP_400_BAD_REQUEST)
        event_type = request.query_params.get("event_type")
        qs = AuditEvent.objects.all()
        if event_type:
            qs = qs.filter(event_type=event_type)
        cutoff = retention_cutoff()
        if cutoff is not None:
            qs = qs.filter(created_at__gte=cutoff)
        events = qs.order_by("-created_at")[:limit]
        return Response([
            {"id": event.id, "event_type": event.event_type, "payload": event.payload, "created_at": event.created_at}
            for event in events
        ])


class WeighingIngestView(APIView):
    """Batch ingest from field devices (scale reader, forklift daemon).

    Devices authenticate with ``Authorization: Device <key>`` and may only write their
    own ``source`` values; staff sessions (scripts, simulators) are accepted for the
    intake roles. It used to be AllowAny: anyone on the LAN could create billable weighings.
    """

    authentication_classes = [DeviceTokenAuthentication, SessionAuthentication]
    permission_classes = [permissions.IsAuthenticated, device_scope(DeviceToken.SCOPE_INGEST)]

    def post(self, request):
        token = request.auth if isinstance(request.auth, DeviceToken) else None
        if token is None and not has_role(request.user, *INTAKE):
            return _role_forbidden("Permessi insufficienti per acquisire pesate.")

        serializer = WeighingIngestSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)

        sources = {item["source"] for item in serializer.validated_data["records"]}
        if token is not None:
            foreign = sorted(sources - set(token.allowed_sources or []))
            if foreign:
                return _role_forbidden(f"Il dispositivo '{token.name}' non può inviare pesate con source {foreign}.")
        else:
            # Device sources are reserved to the devices: a session could otherwise write
            # "scale_device" records and take their (source, source_ref) dedupe keys.
            reserved = sorted(sources & device_sources())
            if reserved:
                return _role_forbidden(f"Le sorgenti {reserved} sono riservate ai dispositivi.")

        created_count = 0
        ignored_count = 0

        for item in serializer.validated_data["records"]:
            customer = None
            customer_code = item.get("customer_code")
            if customer_code:
                # Unknown codes are kept on the weighing for the office to assign; never
                # create placeholder customers from device data.
                customer = Customer.objects.filter(customer_number=customer_code).first()

            source_ref = item.get("source_ref", "")
            gross_kg = Decimal(str(item["net_kg"]))
            provided_tare = item.get("tare_kg")
            weighting_config = WeighingConfiguration.get_current()

            if provided_tare is not None:
                tare_kg = Decimal(str(provided_tare))
            else:
                tare_kg = weighting_config.calculate_tare(gross_kg)

            if tare_kg < 0:
                tare_kg = Decimal("0")

            net_kg = gross_kg - tare_kg
            if net_kg < 0:
                net_kg = Decimal("0")

            raw = dict(item.get("raw") or {})
            if customer_code and customer is None:
                raw["unmatched_customer_code"] = customer_code
            defaults = {
                "customer": customer,
                "occurred_at": item["occurred_at"],
                "net_kg": net_kg,
                "tare_kg": tare_kg,
                "movement_type": item.get("movement_type", 1),
                "raw": raw,
            }

            # ensure applied price is set on ingest if not provided by source
            try:
                config = AppConfiguration.get_current()
                member_price = Decimal(str(getattr(config, "member_price_per_kg", 0) or 0))
                non_member_price = Decimal(str(getattr(config, "non_member_price_per_kg", 0) or 0))
                default_price = member_price if (customer and getattr(customer, "is_member", False)) else non_member_price
                defaults["applied_price_per_kg"] = default_price
            except Exception:
                pass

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


