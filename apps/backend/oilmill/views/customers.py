from django.http import HttpResponse, JsonResponse
from django.shortcuts import redirect
from django.utils import timezone
from django.db import models as django_models
from django.db import transaction, IntegrityError
from django.db.models.deletion import ProtectedError
from django.db.utils import ProgrammingError, OperationalError
from django.db.models import Max, Sum
from django.contrib.auth import authenticate, get_user_model, login, logout
from django.core.mail import EmailMessage, get_connection
from django.views.decorators.csrf import ensure_csrf_cookie
from rest_framework import permissions, status, viewsets
from rest_framework.decorators import action, api_view, permission_classes
from rest_framework.parsers import FormParser, JSONParser, MultiPartParser
from rest_framework.response import Response
from rest_framework.views import APIView
from datetime import datetime, timedelta
from decimal import Decimal
import math
import random
import os
from io import BytesIO
import re
import secrets
from urllib.parse import urlencode

import requests
import qrcode
from qrcode.image.svg import SvgPathImage

from ..models import (
    AppConfiguration,
    AuditEvent,
    Customer,
    MillingBatch,
    QueueTicket,
    StorageTank,
    TankMovement,
    ScaleConfiguration,
    Weighing,
    PushSubscription,
    WeighingConfiguration,
    UserProfile,
)
from ..serializers import (
    AppConfigurationSerializer,
    CreateUserSerializer,
    CustomerSerializer,
    MillingBatchSerializer,
    QueueTicketSerializer,
    StorageTankSerializer,
    TankMovementSerializer,
    WeighingIngestSerializer,
    WeighingManualCreateSerializer,
    WeighingSerializer,
    ScaleConfigurationSerializer,
    WeighingConfigurationSerializer,
    UserProfileSerializer,
)
from ..istat_data import COUNTRY_CODES, ISTAT_COMMUNES, ITALIAN_PROVINCES, get_province_info
from ..customer_quality import customer_quality_issues
from ..tasks import sync_oidc_groups

User = get_user_model()
from .common import (
    _filter_customers_by_quality,
    _has_any_role,
    _parse_bool,
    _role_forbidden,
    next_customer_number_value,
)


class CustomerViewSet(viewsets.ModelViewSet):
    queryset = Customer.objects.all()
    serializer_class = CustomerSerializer
    permission_classes = [permissions.AllowAny]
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

    def _require_customer_read(self, request):
        if not _has_any_role(request.user, UserProfile.ROLE_SUPERUSER, UserProfile.ROLE_ADMIN, UserProfile.ROLE_OFFICE, UserProfile.ROLE_TABLET, UserProfile.ROLE_FORKLIFT):
            return _role_forbidden("Permessi insufficienti per visualizzare i clienti.")
        return None

    def _require_customer_manage(self, request):
        if not _has_any_role(request.user, UserProfile.ROLE_SUPERUSER, UserProfile.ROLE_ADMIN, UserProfile.ROLE_OFFICE):
            return _role_forbidden("Solo superuser, amministratori e ufficio possono modificare i clienti.")
        return None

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

    def list(self, request, *args, **kwargs):
        err = self._require_customer_read(request)
        if err:
            return err
        return super().list(request, *args, **kwargs)

    def retrieve(self, request, *args, **kwargs):
        err = self._require_customer_read(request)
        if err:
            return err
        return super().retrieve(request, *args, **kwargs)

    def create(self, request, *args, **kwargs):
        err = self._require_customer_manage(request)
        if err:
            return err
        return super().create(request, *args, **kwargs)

    def update(self, request, *args, **kwargs):
        err = self._require_customer_manage(request)
        if err:
            return err
        return super().update(request, *args, **kwargs)

    def partial_update(self, request, *args, **kwargs):
        err = self._require_customer_manage(request)
        if err:
            return err
        return super().partial_update(request, *args, **kwargs)

    def perform_create(self, serializer):
        customer_number = (serializer.validated_data.get("customer_number") or "").strip()
        if customer_number:
            serializer.save()
            return
        serializer.save(customer_number=next_customer_number_value())

    def destroy(self, request, *args, **kwargs):
        err = self._require_customer_manage(request)
        if err:
            return err
        instance = self.get_object()
        try:
            self.perform_destroy(instance)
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
        err = self._require_customer_read(request)
        if err:
            return err
        return Response({"next_customer_number": next_customer_number_value()})


