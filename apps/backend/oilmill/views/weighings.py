
import django_filters
from django.contrib.auth import get_user_model
from django.db import transaction
from django.db.models import Prefetch
from django.utils import timezone
from rest_framework import permissions, status, viewsets
from rest_framework.authentication import SessionAuthentication
from rest_framework.decorators import action
from rest_framework.response import Response
from rest_framework.views import APIView

from ..audit_retention import retention_cutoff
from ..device_auth import DeviceTokenAuthentication, device_scope, device_sources
from ..idempotency import idempotent, weighing_projection
from ..models import (
    AppConfiguration,
    AuditEvent,
    Customer,
    DeviceToken,
    PublicLink,
    UserProfile,
    Weighing,
    WeighingParcel,
)
from ..permissions import FORKLIFT, INTAKE, STAFF, has_role, roles_required
from ..preconditions import expected_version, with_etag
from ..public_payloads import public_absolute_url
from ..serializers import (
    JOINABLE_PARTITE,
    StaffSummariesViewMixin,
    WeighingIngestSerializer,
    WeighingManualCreateSerializer,
    WeighingSerializer,
)
from ..services import customers as customers_service
from ..services import queue as queue_service
from ..services import weighings as lifecycle
from ..services.ingest import ingest as ingest_records
from ..services.partita import PartitaError

User = get_user_model()
from .common import (
    _has_any_role,
    _record_audit_event,
    _role_forbidden,
    error_response,
)
from .queue import target_from


class WeighingFilter(django_filters.FilterSet):
    """The list's filters, plus the period of the weighings: ``occurred_after`` (included)
    and ``occurred_before`` (excluded), ISO 8601 date-times (without offset: Europe/Rome)."""

    occurred_after = django_filters.IsoDateTimeFilter(field_name="occurred_at", lookup_expr="gte")
    occurred_before = django_filters.IsoDateTimeFilter(field_name="occurred_at", lookup_expr="lt")

    class Meta:
        model = Weighing
        fields = ["source", "customer__customer_number", "movement_type", "is_validated"]


class WeighingViewSet(StaffSummariesViewMixin, viewsets.ModelViewSet):
    # provenance, receipt and public link (read-only Phase 2 fields) without a query per row
    queryset = (
        Weighing.objects.select_related("customer", "validated_by", "queue_ticket", "cultivar", "receipt", "public_link")
        .prefetch_related(Prefetch("parcels", queryset=WeighingParcel.objects.only("id", "weighing_id")))
        .all()
    )
    serializer_class = WeighingSerializer
    permission_classes = [roles_required(*INTAKE)]
    filterset_class = WeighingFilter
    # ?search= (the page shows the latest 50: older weighings are found on the server)
    search_fields = ["customer__customer_number", "customer__full_name", "source", "source_ref"]

    def summaries_context(self, objects):
        return {**super().summaries_context(objects), JOINABLE_PARTITE: queue_service.joinable_partite(objects)}

    def _output(self, weighing):
        """The body of an action on one weighing, with the STAFF-only summaries of its
        customer (wave E: StaffSummariesViewMixin, like the list)."""
        return WeighingSerializer(weighing, context=self.summaries_context([weighing])).data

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
        weighing = self.get_object()
        return with_etag(Response(self.get_serializer(weighing).data), weighing)

    def create(self, request, *args, **kwargs):
        err = self._require_weighings_access(request) or self._forbid_forklift_pricing(request, creating=True)
        if err:
            return err
        # API creates are manual weighings (device sources go through /ingest/ only).
        if not request.data.get("customer_id"):
            return Response(
                {"detail": "Non e possibile creare manualmente una pesata senza cliente."},
                status=status.HTTP_400_BAD_REQUEST,
            )
        return super().create(request, *args, **kwargs)

    def perform_create(self, serializer):
        serializer.save(source="manual", source_ref="", **_price_of(serializer.validated_data))

    def _forbid_forklift_pricing(self, request, creating=False):
        """Forklift drivers record weights; prices belong to the office. On create an empty
        price is fine (the default price applies); on update any price field is a change."""
        if not has_role(request.user, FORKLIFT) or "applied_price_per_kg" not in request.data:
            return None
        if creating and request.data.get("applied_price_per_kg") in (None, ""):
            return None
        return _role_forbidden("Il mulettista non può impostare i prezzi.")

    def _lifecycle(self, operation, *args, **kwargs):
        try:
            return operation(*args, **kwargs), None
        except lifecycle.LifecycleError as exc:
            return None, Response(exc.as_dict(), status=exc.status)

    @idempotent(projection=weighing_projection)
    def update(self, request, *args, **kwargs):
        """PATCH/PUT (the price, online only): optional ``Idempotency-Key`` and ``If-Match``."""
        err = self._require_weighings_access(request) or self._forbid_forklift_pricing(request)
        if err:
            return err
        partial = kwargs.pop("partial", False)
        version = expected_version(request)
        serializer = self.get_serializer(self.get_object(), data=request.data, partial=partial)
        serializer.is_valid(raise_exception=True)
        # under a row lock, saving only the changed fields (see services.weighings)
        weighing, error = self._lifecycle(lifecycle.edit, serializer.instance.pk, dict(serializer.validated_data), actor=request.user,
                                          expected_version=version)
        return error or with_etag(Response(self.get_serializer(weighing).data), weighing)

    def partial_update(self, request, *args, **kwargs):
        kwargs["partial"] = True
        return self.update(request, *args, **kwargs)

    @action(detail=True, methods=["post"], url_path="assign-customer")
    @idempotent(projection=weighing_projection)
    def assign_customer(self, request, pk=None):
        """``customer_id`` or ``create_customer`` (quick creation). Accepts ``Idempotency-Key``
        and ``If-Match``; 409 ``weighing_validated`` / ``weighing_in_partita``."""
        err = self._require_weighings_access(request)
        if err:
            return err

        weighing = self.get_object()
        version = expected_version(request)
        customer_id = request.data.get("customer_id")
        create_customer_payload = request.data.get("create_customer")
        with transaction.atomic():  # a refused assignment must not leave a new customer behind
            if customer_id is not None:
                try:
                    customer = Customer.objects.get(pk=int(customer_id))
                except (Customer.DoesNotExist, TypeError, ValueError):
                    return Response({"detail": "Cliente non trovato.", "code": "not_found"}, status=status.HTTP_404_NOT_FOUND)
            elif isinstance(create_customer_payload, dict):
                if not has_role(request.user, *STAFF):
                    # Intake roles (forklift) may only register a name: membership (member
                    # price), fiscal data and contacts belong to the office.
                    create_customer_payload = {
                        "first_name": create_customer_payload.get("first_name", ""),
                        "last_name": create_customer_payload.get("last_name", ""),
                        "quick_create": True,
                    }
                customer = customers_service.create(create_customer_payload, actor=request.user, context={"request": request})
            else:
                return Response(
                    {"detail": "Fornire customer_id oppure create_customer.", "code": "customer_required"},
                    status=status.HTTP_400_BAD_REQUEST,
                )
            result, error = self._lifecycle(lifecycle.assign_customer, weighing.pk, customer, actor=request.user,
                                            expected_version=version)
            if error:
                transaction.set_rollback(True)
                return error
        weighing, warnings = result
        body = self._output(weighing)
        if self.reader_is_staff():  # the warnings name prices: the office's only
            body["warnings"] = warnings
        return with_etag(Response(body), weighing)

    def destroy(self, request, *args, **kwargs):
        err = self._require_weighings_access(request)
        if err:
            return err
        _, error = self._lifecycle(lifecycle.delete, self.get_object().pk, actor=request.user)
        return error or Response(status=status.HTTP_204_NO_CONTENT)

    @action(detail=False, methods=["post"], url_path="manual")
    @idempotent(projection=weighing_projection)
    def manual_create(self, request):
        """A weighing typed by hand; ``occurred_at`` is the client's time of the weighing.
        Accepts ``Idempotency-Key``."""
        err = self._require_weighings_access(request) or self._forbid_forklift_pricing(request, creating=True)
        if err:
            return err
        serializer = WeighingManualCreateSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        weighing = serializer.save(**_price_of(serializer.validated_data))
        return with_etag(Response(self._output(weighing), status=status.HTTP_201_CREATED), weighing)

    @action(detail=True, methods=["post"], url_path="validate")
    @idempotent(projection=weighing_projection)
    def validate_weighing(self, request, pk=None):
        """Accepts ``Idempotency-Key`` and ``If-Match``; ``already_applied: true`` (before the
        version check) when the weighing was validated already."""
        err = self._require_weighings_access(request)
        if err:
            return err
        version = expected_version(request)
        auto_enqueue = AppConfiguration.get_current().auto_enqueue_validated_weighings
        result, error = self._lifecycle(lifecycle.validate, self.get_object().pk, actor=request.user, auto_enqueue=auto_enqueue,
                                        expected_version=version)
        if error:
            return error
        weighing = result[0]
        return with_etag(Response({**self._output(weighing), "already_applied": result.already_applied}), weighing)

    @action(detail=True, methods=["post"], url_path="invalidate")
    def invalidate_weighing(self, request, pk=None):
        err = self._require_weighings_access(request)
        if err:
            return err
        weighing, error = self._lifecycle(lifecycle.invalidate, self.get_object().pk, actor=request.user)
        return error or with_etag(Response(self._output(weighing)), weighing)

    @action(detail=True, methods=["post"], url_path="reissue-public-link", permission_classes=[roles_required(*STAFF)])
    def reissue_public_link(self, request, pk=None):
        """New QR link for the weighing (the old one stops working, the unlock lockout is
        cleared): for a customer whose unlock was blocked by someone else's guesses."""
        weighing = self.get_object()
        link = PublicLink.for_weighing(weighing)
        link.reissue()
        _record_audit_event("public_link.reissued", {"weighing_id": weighing.id}, actor=request.user, target=link)
        return Response({"public_weighing_url": public_absolute_url(request, f"/public/weighing?t={link.token}")})

    @action(detail=True, methods=["post"], url_path="enqueue")
    def enqueue(self, request, pk=None):
        """The weighing into a partita: ``target`` / ``target_ticket_id`` as the queue's enqueue, else the
        automatic rule (``partita_join_mode``)."""
        weighing = self.get_object()
        if weighing.customer is None:
            return error_response("La pesata non ha un cliente: assegnalo prima di accodarla.", "customer_required")
        try:
            target = target_from(request.data)
        except ValueError as exc:
            return error_response(str(exc), exc.code)
        try:
            # under the capacity and the weighing's lock: two concurrent clicks used to race into a 500
            ticket, event = queue_service.enqueue_request(weighing.customer, weighing_ids=[weighing.id], target=target,
                                                          actor=request.user)
        except queue_service.QueueError as exc:
            if exc.code == "already_enqueued":  # e.g. the other click
                return Response({"detail": "La pesata è già in coda.", "queue_ticket_id": exc.extra["queue_ticket_id"]})
            return Response(exc.as_dict(), status=exc.status)
        except PartitaError as exc:
            return error_response(str(exc), exc.code, exc.status)
        attached = event is not None and event.event_type == "queue.weighings_attached"
        return Response(
            {"queue_ticket_id": ticket.id, "queue_number": ticket.queue_number, "event_id": event.id if event else None,
             "attached": attached},
            status=status.HTTP_200_OK if attached else status.HTTP_201_CREATED,
        )

def _price_of(data):
    """The price of a new manual weighing, in the INSERT (a new weighing is version 1): typed, or the list's."""
    if data.get("applied_price_per_kg") is not None:
        return {"price_source": Weighing.PRICE_MANUAL}
    day = timezone.localtime(data["occurred_at"]).date()
    return {"applied_price_per_kg": lifecycle.default_price(data.get("customer"), day), "price_source": Weighing.PRICE_AUTO}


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
            {"id": event.id, "event_type": event.event_type, "payload": event.payload, "created_at": event.created_at,
             "actor_username": event.actor_username, "undoable": event.undoable and event.undone_at is None}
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

        records = serializer.validated_data["records"]
        if token is not None and any(not item.get("source_ref") for item in records):
            # devices retry after timeouts: without a reference every retry would be a new weighing
            return Response({"detail": "Ogni record di un dispositivo deve avere source_ref."}, status=status.HTTP_400_BAD_REQUEST)

        results = ingest_records(records, actor=request.user)
        created = sum(1 for item in results if item["status"] == "created")
        duplicates = sum(1 for item in results if item["status"] == "duplicate")
        conflicts = sum(1 for item in results if item["status"] == "conflict")
        invalid = sum(1 for item in results if item["status"] == "invalid")
        return Response(
            {
                "contract": 2,
                "created": created,
                "duplicates": duplicates,
                "conflicts": conflicts,
                "invalid": invalid,
                "ignored": duplicates + conflicts + invalid,  # contract v1 field
                "results": results,
            },
            status=status.HTTP_201_CREATED if created else status.HTTP_200_OK,
        )


