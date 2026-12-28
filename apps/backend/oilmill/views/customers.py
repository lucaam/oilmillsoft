from django.db.models.deletion import ProtectedError
from rest_framework import status, viewsets
from rest_framework.decorators import action
from rest_framework.response import Response

from ..idempotency import CUSTOMER_PROJECTION, idempotent
from ..models import Customer
from ..permissions import FORKLIFT, STAFF, TABLET, roles_required
from ..preconditions import expected_version, with_etag
from ..serializers import (
    CustomerSerializer,
)
from ..services import customers as customers_service
from ..services.numbering import peek_customer_number
from .common import (
    _filter_customers_by_quality,
    _parse_bool,
)


class CustomerViewSet(viewsets.ModelViewSet):
    queryset = Customer.objects.all()
    serializer_class = CustomerSerializer
    # Desk staff manage customers; tablet/forklift only look them up.
    permission_classes = [roles_required(*STAFF, read=(TABLET, FORKLIFT))]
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
        "first_name",
        "middle_name",
        "last_name",
        "phone",
        "mobile",
        "tax_code",
        "vat_number",
        "address",
        "street_type",
        "street_name",
        "street_number",
        "residence",
        "city",
        "badge",
    ]
    ordering_fields = [
        "customer_number",
        "full_name",
        "first_name",
        "last_name",
        "city",
        "province",
        "tax_code",
        "vat_number",
        "created_at",
    ]
    ordering = ["customer_number"]

    def get_queryset(self):
        queryset = Customer.objects.all()
        request = getattr(self, "request", None)
        if request is None:
            return queryset

        quick_filter = (request.query_params.get("quick_filter") or "").strip().lower()
        if quick_filter == "missing_fiscal":
            queryset = queryset.filter(tax_code="", vat_number="")
        elif quick_filter == "missing_mobile":
            queryset = queryset.filter(mobile="")
        elif quick_filter == "missing_email":
            queryset = queryset.filter(email="")

        needs_correction_raw = request.query_params.get("needs_correction")
        correction_code = (request.query_params.get("correction_code") or "").strip().lower()
        if needs_correction_raw is not None:
            try:
                needs_correction = _parse_bool(needs_correction_raw)
            except ValueError:
                needs_correction = False
            if needs_correction:
                queryset = _filter_customers_by_quality(queryset, correction_code=correction_code or None)
            elif correction_code:
                queryset = queryset.exclude(id__in=_filter_customers_by_quality(queryset, correction_code=correction_code).values_list("id", flat=True))
        elif correction_code:
            queryset = _filter_customers_by_quality(queryset, correction_code=correction_code)

        return queryset

    def retrieve(self, request, *args, **kwargs):
        customer = self.get_object()
        return with_etag(Response(self.get_serializer(customer).data), customer)

    # Writes go through services.customers (row lock, If-Match, audit). Offline outbox:
    # ``Idempotency-Key`` on create and edit, ``If-Match: "<version>"`` on the edit (412
    # ``version_mismatch`` with ``current_version``); answers carry ``ETag``.

    @idempotent(projection=CUSTOMER_PROJECTION)
    def create(self, request, *args, **kwargs):
        customer = customers_service.create(request.data, actor=request.user, context=self.get_serializer_context())
        return with_etag(Response(self.get_serializer(customer).data, status=status.HTTP_201_CREATED), customer)

    @idempotent(projection=CUSTOMER_PROJECTION)
    def update(self, request, *args, **kwargs):
        partial = kwargs.pop("partial", False)
        version = expected_version(request)
        customer = customers_service.update(
            self.get_object().pk, request.data, actor=request.user, expected_version=version, partial=partial,
            context=self.get_serializer_context(),
        )
        return with_etag(Response(self.get_serializer(customer).data), customer)

    @idempotent(projection=CUSTOMER_PROJECTION)
    def partial_update(self, request, *args, **kwargs):
        kwargs["partial"] = True
        return self.update(request, *args, **kwargs)

    def destroy(self, request, *args, **kwargs):
        instance = self.get_object()
        try:
            customers_service.delete(instance.pk, actor=request.user)
        except ProtectedError as e:
            # Build a user-friendly message without exposing Python exception reprs
            protected = getattr(e, 'protected_objects', None)
            related_names = set()
            try:
                if protected:
                    for obj in protected:
                        model = getattr(obj, '_meta', None)
                        if model is not None:
                            related_names.add(str(model.verbose_name).title())
            except Exception:
                related_names = set()

            if related_names:
                names_str = ', '.join(sorted(related_names))
                msg = f"Impossibile cancellare il cliente perché è referenziato da altri record: {names_str}. Rimuovere o dissociare questi riferimenti e riprovare."
            else:
                msg = "Impossibile cancellare il cliente perché è referenziato da altri record. Rimuovere o dissociare i riferimenti e riprovare."

            return Response({"detail": msg}, status=status.HTTP_400_BAD_REQUEST)
        return Response(status=status.HTTP_204_NO_CONTENT)

    @action(detail=False, methods=["get"], url_path="next-number")
    def next_number(self, request):
        return Response({"next_customer_number": peek_customer_number()})


