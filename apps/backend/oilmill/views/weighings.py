
import json

import django_filters
from django.db import transaction
from django.db.models import Prefetch
from django.utils import timezone
from rest_framework import mixins, permissions, status, viewsets
from rest_framework.authentication import SessionAuthentication
from rest_framework.decorators import action
from rest_framework.exceptions import PermissionDenied
from rest_framework.response import Response
from rest_framework.views import APIView

from ..audit_retention import within_retention
from ..device_auth import DeviceTokenAuthentication, device_scope, device_sources
from ..idempotency import idempotent, weighing_projection
from ..models import (
    AppConfiguration,
    Customer,
    DeviceToken,
    PublicLink,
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
from ..services import audit as audit_service
from ..services import customers as customers_service
from ..services import queue as queue_service
from ..services import weighings as lifecycle
from ..services.ingest import ingest as ingest_records
from ..services.partita import PartitaError
from .common import (
    _record_audit_event,
    error_response,
    int_param,
)
from .queue import target_from


class WeighingFilter(django_filters.FilterSet):
    """``occurred_after`` (included) and ``occurred_before`` (excluded): ISO 8601, Europe/Rome without an offset."""

    occurred_after = django_filters.IsoDateTimeFilter(field_name="occurred_at", lookup_expr="gte")
    occurred_before = django_filters.IsoDateTimeFilter(field_name="occurred_at", lookup_expr="lt")

    class Meta:
        model = Weighing
        fields = ["source", "customer__customer_number", "movement_type", "is_validated"]


class WeighingViewSet(StaffSummariesViewMixin, mixins.ListModelMixin, mixins.RetrieveModelMixin, mixins.DestroyModelMixin,
                      viewsets.GenericViewSet):
    """Created by hand through ``manual/`` and by the devices through ``ingest/``."""
    # provenance, receipt and public link without a query per row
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
        """The body of an action on one weighing, with the office-only summaries of its customer."""
        return WeighingSerializer(weighing, context=self.summaries_context([weighing])).data

    def retrieve(self, request, *args, **kwargs):
        weighing = self.get_object()
        return with_etag(Response(self.get_serializer(weighing).data), weighing)

    def _forbid_forklift_pricing(self, request, creating=False):
        """The forklift records weights, the prices are the office's (an empty price on create is the list's)."""
        if not has_role(request.user, FORKLIFT) or "applied_price_per_kg" not in request.data:
            return None
        if creating and request.data.get("applied_price_per_kg") in (None, ""):
            return None
        return error_response("Il mulettista non imposta i prezzi.", "permission_denied", status.HTTP_403_FORBIDDEN,
                              field="applied_price_per_kg")

    def _lifecycle(self, operation, *args, **kwargs):
        try:
            return operation(*args, **kwargs), None
        except lifecycle.LifecycleError as exc:
            return None, Response(exc.as_dict(), status=exc.status)

    @idempotent(projection=weighing_projection)
    def partial_update(self, request, *args, **kwargs):
        """PATCH (online only): optional ``Idempotency-Key`` and ``If-Match``."""
        err = self._forbid_forklift_pricing(request)
        if err:
            return err
        version = expected_version(request)
        serializer = self.get_serializer(self.get_object(), data=request.data, partial=True)
        serializer.is_valid(raise_exception=True)
        # under a row lock, saving only the changed fields (see services.weighings)
        weighing, error = self._lifecycle(lifecycle.edit, serializer.instance.pk, dict(serializer.validated_data), actor=request.user,
                                          expected_version=version, reason=request.data.get("reason"))
        if error:
            return error
        return with_etag(Response({**self.get_serializer(weighing).data, "public_link_reissued": weighing.public_link_reissued}),
                         weighing)

    @action(detail=True, methods=["post"], url_path="assign-customer")
    @idempotent(projection=weighing_projection)
    def assign_customer(self, request, pk=None):
        """``customer_id`` or ``create_customer`` (a quick creation, a name only for the forklift)."""

        weighing = self.get_object()
        version = expected_version(request)
        customer_id = request.data.get("customer_id")
        create_customer_payload = request.data.get("create_customer")
        with transaction.atomic():  # a refused assignment must not leave a new customer behind
            if customer_id is not None:
                try:
                    customer = Customer.objects.get(pk=int(customer_id))
                except (Customer.DoesNotExist, TypeError, ValueError):
                    return error_response("Cliente non trovato.", "not_found", status.HTTP_404_NOT_FOUND, field="customer_id")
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
        body = {**self._output(weighing), "public_link_reissued": weighing.public_link_reissued}
        if self.reader_is_staff():  # the warnings name prices: the office's only
            body["warnings"] = warnings
        return with_etag(Response(body), weighing)

    def destroy(self, request, *args, **kwargs):
        _, error = self._lifecycle(lifecycle.delete, self.get_object().pk, actor=request.user)
        return error or Response(status=status.HTTP_204_NO_CONTENT)

    @action(detail=False, methods=["post"], url_path="manual")
    @idempotent(projection=weighing_projection)
    def manual_create(self, request):
        """A weighing typed by hand; ``occurred_at`` is the client's time of the weighing."""
        err = self._forbid_forklift_pricing(request, creating=True)
        if err:
            return err
        serializer = WeighingManualCreateSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        weighing = serializer.save(**_price_of(serializer.validated_data))
        return with_etag(Response(self._output(weighing), status=status.HTTP_201_CREATED), weighing)

    @action(detail=True, methods=["post"], url_path="validate")
    @idempotent(projection=weighing_projection)
    def validate_weighing(self, request, pk=None):
        """``already_applied: true`` (before the version check) when the weighing was validated already."""
        version = expected_version(request)
        auto_enqueue = AppConfiguration.get_current().auto_enqueue_validated_weighings
        result, error = self._lifecycle(lifecycle.validate, self.get_object().pk, actor=request.user, auto_enqueue=auto_enqueue,
                                        expected_version=version)
        if error:
            return error
        weighing, ticket = result
        body = {**self._output(weighing), "already_applied": result.already_applied}
        if self.reader_is_staff():  # the warnings name prices: the office's only
            body["warnings"] = result.warnings
        if ticket is not None and result.event is not None:
            body["queue"] = {"queue_ticket_id": ticket.id, "queue_number": ticket.queue_number,
                             "attached": result.event.event_type == "queue.weighings_attached", "event_id": result.event.id}
        return with_etag(Response(body), weighing)

    @action(detail=True, methods=["post"], url_path="invalidate")
    def invalidate_weighing(self, request, pk=None):
        weighing, error = self._lifecycle(lifecycle.invalidate, self.get_object().pk, actor=request.user)
        return error or with_etag(Response(self._output(weighing)), weighing)

    @action(detail=True, methods=["post"], url_path="reissue-public-link", permission_classes=[roles_required(*STAFF)])
    def reissue_public_link(self, request, pk=None):
        """A new QR link for the weighing: the old one stops working and the unlock lockout is cleared."""
        weighing = self.get_object()
        link = PublicLink.for_weighing(weighing)
        link.reissue()
        _record_audit_event("public_link.reissued", {"weighing_id": weighing.id}, actor=request.user, target=link)
        return Response({"public_weighing_url": public_absolute_url(request, f"/public/weighing?t={link.token}")})

    @action(detail=True, methods=["post"], url_path="enqueue")
    def enqueue(self, request, pk=None):
        """The weighing into a partita: ``target``/``target_ticket_id``, else the rule of ``partita_join_mode``."""
        weighing = self.get_object()
        if weighing.customer is None:
            return error_response("La pesata non ha un cliente: assegnalo prima di accodarla.", "customer_required")
        try:
            target = target_from(request.data)
        except ValueError as exc:
            return exc.response()
        try:
            # under the capacity and the weighing's lock: two concurrent clicks used to race into a 500
            ticket, event = queue_service.enqueue_request(weighing.customer, weighing_ids=[weighing.id], target=target,
                                                          actor=request.user)
        except queue_service.QueueError as exc:
            if exc.code == "already_enqueued":  # e.g. the other click
                return Response({"detail": "La pesata è già in coda.", "code": "already_enqueued",
                                 "queue_ticket_id": exc.extra["queue_ticket_id"]})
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
    """The latest audit events the user reads (``services.audit.visible_events``), ``?event_type=``."""

    permission_classes = [roles_required(*STAFF)]

    def get(self, request):
        limit = max(1, min(int_param(request, "limit") or 100, 200))
        event_type = request.query_params.get("event_type")
        qs = audit_service.visible_events(request.user)
        if event_type:
            qs = qs.filter(event_type=event_type)
        events = within_retention(qs).order_by("-created_at")[:limit]
        return Response([
            {"id": event.id, "event_type": event.event_type, "payload": event.payload, "created_at": event.created_at,
             "actor_username": event.actor_username, "undoable": event.undoable and event.undone_at is None}
            for event in events
        ])


class AuditEventTypesView(APIView):
    """The event types the user reads, for the filter of the page (the same rule as the list)."""

    permission_classes = [roles_required(*STAFF)]

    def get(self, request):
        types = within_retention(audit_service.visible_events(request.user)).order_by().values_list("event_type", flat=True)
        return Response(sorted(set(types.distinct())))


# one request is one bounded transaction of work; the scale sends 50 records at a time, the forklift daemon 100
INGEST_MAX_RECORDS = 500
INGEST_MAX_RAW_BYTES = 16 * 1024


def _ingest_too_large(data):
    """The refusal of a batch above the limits, before its records are validated; None within them."""
    records = data.get("records") if isinstance(data, dict) else None
    if not isinstance(records, list):
        return None
    if len(records) > INGEST_MAX_RECORDS:
        return error_response(f"Al massimo {INGEST_MAX_RECORDS} pesate per richiesta.", "too_many_records",
                              field="records", max=INGEST_MAX_RECORDS)
    for index, record in enumerate(records):
        raw = record.get("raw") if isinstance(record, dict) else None
        if raw is not None and len(json.dumps(raw, separators=(",", ":"), default=str).encode()) > INGEST_MAX_RAW_BYTES:
            return error_response("I dati grezzi di una pesata superano 16 KB.", "raw_too_large", field="raw",
                                  index=index, max_bytes=INGEST_MAX_RAW_BYTES)
    return None


class WeighingIngestView(APIView):
    """Batch ingest from the scale reader and the forklift daemon (``Authorization: Device``), or an intake session."""

    authentication_classes = [DeviceTokenAuthentication, SessionAuthentication]
    permission_classes = [permissions.IsAuthenticated, device_scope(DeviceToken.SCOPE_INGEST)]

    def post(self, request):
        token = request.auth if isinstance(request.auth, DeviceToken) else None
        if token is None and not has_role(request.user, *INTAKE):
            raise PermissionDenied("Permessi insufficienti per acquisire pesate.")

        refused = _ingest_too_large(request.data)
        if refused is not None:
            return refused
        serializer = WeighingIngestSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)

        sources = {item["source"] for item in serializer.validated_data["records"]}
        if token is not None:
            foreign = sorted(sources - set(token.allowed_sources or []))
            if foreign:
                return error_response(f"Il dispositivo {token.name} non può inviare pesate di queste sorgenti: {', '.join(foreign)}.",
                                      "source_not_allowed", status.HTTP_403_FORBIDDEN, field="source")
        else:
            # Device sources are reserved to the devices: a session could otherwise write
            # "scale_device" records and take their (source, source_ref) dedupe keys.
            reserved = sorted(sources & device_sources())
            if reserved:
                return error_response(f"Queste sorgenti sono riservate ai dispositivi: {', '.join(reserved)}.", "source_not_allowed",
                                      status.HTTP_403_FORBIDDEN, field="source")

        records = serializer.validated_data["records"]
        if token is not None and any(not item.get("source_ref") for item in records):
            # devices retry after timeouts: without a reference every retry would be a new weighing
            return error_response("Ogni record di un dispositivo ha il suo riferimento.", "source_ref_required", field="source_ref")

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


