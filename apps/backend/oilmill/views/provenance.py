"""F2, provenance of a delivery (WP-PROV): cultivars, GET/PUT /weighings/{id}/provenance/, the customer's parcels.

Included by config/urls.py under /api/v1/ before the router: paths here are relative to it
(e.g. ``path("cultivars/", ...)``). Permissions are declarative (oilmill.permissions); the
rules on who edits a provenance (validation, milling) are in services.provenance.
Parcels are traceability data: only here, for authenticated intake roles.
"""

from django.db.models import Prefetch
from django.shortcuts import get_object_or_404
from django.urls import path
from rest_framework import status
from rest_framework.response import Response
from rest_framework.views import APIView

from ..idempotency import idempotent
from ..istat_data import ISTAT_COMMUNES
from ..models import Cultivar, Weighing, WeighingParcel
from ..permissions import ADMINS, CUSTOMER_READERS, INTAKE, roles_required
from ..preconditions import expected_version, with_etag
from ..services import provenance as service

PROVENANCE_PROJECTION = ("weighing_id", "version", "changed")


def _error(exc):
    return Response(exc.as_dict(), status=exc.status)


def _cultivar(cultivar):
    return {"id": cultivar.id, "name": cultivar.name, "is_active": cultivar.is_active,
            "created_at": cultivar.created_at.isoformat() if cultivar.created_at else None}


def _flag(value):
    if isinstance(value, bool):
        return value
    if isinstance(value, str) and value.strip().lower() in ("1", "true", "yes"):
        return True
    if isinstance(value, str) and value.strip().lower() in ("0", "false", "no"):
        return False
    return None


def _cultivar_input(data, *, creating):
    """``(name, is_active)`` of a body, or raise ProvenanceError 400."""
    errors = {}
    name = data.get("name")
    if name is not None or creating:
        name = name.strip() if isinstance(name, str) else ""
        if not name:
            errors["name"] = "Obbligatorio."
        elif len(name) > 80:
            errors["name"] = "Al massimo 80 caratteri."
    is_active = None
    if "is_active" in data:
        is_active = _flag(data.get("is_active"))
        if is_active is None:
            errors["is_active"] = "Serve vero o falso."
    if errors:
        raise service.ProvenanceError("Cultivar non valida.", code="invalid_cultivar", errors=errors)
    return name, is_active


class CultivarListView(APIView):
    """GET (``?active=1``: only the active ones) for every role that reads customers; POST for
    administrators."""

    permission_classes = [roles_required(*ADMINS, read=CUSTOMER_READERS)]

    def get(self, request):
        cultivars = Cultivar.objects.all()
        if _flag(request.query_params.get("active", "")) is True:
            cultivars = cultivars.filter(is_active=True)
        return Response([_cultivar(c) for c in cultivars])

    def post(self, request):
        try:
            name, is_active = _cultivar_input(request.data, creating=True)
            cultivar = service.save_cultivar(None, name=name, is_active=is_active, actor=request.user)
        except service.ProvenanceError as exc:
            return _error(exc)
        return Response(_cultivar(cultivar), status=status.HTTP_201_CREATED)


class CultivarDetailView(APIView):
    """PATCH (name, is_active) and DELETE (409 ``cultivar_in_use``) for administrators."""

    permission_classes = [roles_required(*ADMINS, read=CUSTOMER_READERS)]

    def get(self, request, pk):
        return Response(_cultivar(get_object_or_404(Cultivar, pk=pk)))

    def patch(self, request, pk):
        cultivar = get_object_or_404(Cultivar, pk=pk)
        try:
            name, is_active = _cultivar_input(request.data, creating=False)
            cultivar = service.save_cultivar(cultivar, name=name, is_active=is_active, actor=request.user)
        except service.ProvenanceError as exc:
            return _error(exc)
        return Response(_cultivar(cultivar))

    def delete(self, request, pk):
        cultivar = get_object_or_404(Cultivar, pk=pk)
        try:
            service.delete_cultivar(cultivar, actor=request.user)
        except service.ProvenanceError as exc:
            return _error(exc)
        return Response(status=status.HTTP_204_NO_CONTENT)


def provenance_body(weighing, user):
    """The provenance of a delivery with its parcels (authenticated intake only)."""
    return {
        "weighing_id": weighing.id,
        "version": weighing.version,
        "customer_id": weighing.customer_id,
        "is_validated": weighing.is_validated,
        "queue_ticket_id": weighing.queue_ticket_id,
        "queue_ticket_status": weighing.queue_ticket.status if weighing.queue_ticket_id else None,
        "can_edit": service.can_edit(weighing, user),
        "cultivar_id": weighing.cultivar_id,
        "cultivar": weighing.cultivar.name if weighing.cultivar_id else None,
        "harvest_date": weighing.harvest_date.isoformat() if weighing.harvest_date else None,
        "harvest_method": weighing.harvest_method,
        "is_organic": weighing.is_organic,
        "certification": weighing.certification,
        "certification_name": weighing.certification_name,
        "parcels": [
            {"comune_code": p.comune_code, "comune_name": (ISTAT_COMMUNES.get(p.comune_code) or {}).get("name", ""),
             "sezione": p.sezione, "foglio": p.foglio, "particella": p.particella}
            for p in weighing.parcels.all()
        ],
    }


def _weighing(pk):
    queryset = Weighing.objects.select_related("cultivar", "queue_ticket").prefetch_related(
        Prefetch("parcels", queryset=WeighingParcel.objects.order_by("id"))
    )
    return get_object_or_404(queryset, pk=pk)


class WeighingProvenanceView(APIView):
    """GET and PUT ``{cultivar_id, harvest_date, harvest_method, is_organic, certification,
    certification_name, parcels: [{comune_code, sezione, foglio, particella}]}``. PUT replaces
    the whole provenance; optional ``If-Match`` (412) and ``Idempotency-Key``. Refusals: 400
    ``invalid_provenance`` with ``errors``, 403 ``weighing_validated``, 409 ``partita_milling``
    and ``partita_mixed`` (services.provenance)."""

    permission_classes = [roles_required(*INTAKE)]

    def get(self, request, pk):
        weighing = _weighing(pk)
        return with_etag(Response(provenance_body(weighing, request.user)), weighing)

    @idempotent(projection=PROVENANCE_PROJECTION)
    def put(self, request, pk):
        _weighing(pk)  # 404 before anything else
        try:
            _weighing_row, changed = service.update(pk, request.data, actor=request.user, expected_version=expected_version(request))
        except service.ProvenanceError as exc:
            return _error(exc)
        weighing = _weighing(pk)
        return with_etag(Response({**provenance_body(weighing, request.user), "changed": changed}), weighing)


class CustomerParcelsView(APIView):
    """``?customer_id=``: the latest 50 distinct parcels of the customer's deliveries."""

    permission_classes = [roles_required(*INTAKE)]

    def get(self, request):
        try:
            customer_id = int(request.query_params.get("customer_id", ""))
        except ValueError:
            return Response({"detail": "customer_id obbligatorio", "code": "customer_required"}, status=status.HTTP_400_BAD_REQUEST)
        return Response(service.customer_parcels(customer_id))


urlpatterns = [
    path("cultivars/", CultivarListView.as_view(), name="cultivar-list"),
    path("cultivars/<int:pk>/", CultivarDetailView.as_view(), name="cultivar-detail"),
    path("weighings/<int:pk>/provenance/", WeighingProvenanceView.as_view(), name="weighing-provenance"),
    path("provenance/customer-parcels/", CustomerParcelsView.as_view(), name="provenance-customer-parcels"),
]
