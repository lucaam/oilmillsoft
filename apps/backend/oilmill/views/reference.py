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


class ISTATProvinceListView(APIView):
    """
    List all Italian provinces with their region and autocomplete support.
    Supports filtering by code prefix.
    """
    permission_classes = [permissions.AllowAny]

    def get(self, request):
        search = request.query_params.get("search", "").upper()
        results = []

        for code, info in ITALIAN_PROVINCES.items():
            if search and not (code.startswith(search) or info["name"].upper().startswith(search)):
                continue
            results.append({
                "code": code,
                "name": info["name"],
                "region": info["region"],
            })

        # Sort by code
        results.sort(key=lambda x: x["code"])
        return Response(results)


class ISTATCountryListView(APIView):
    """
    List all countries with ISO 3166-1 alpha-2 codes.
    Supports filtering by code prefix or country name.
    """
    permission_classes = [permissions.AllowAny]

    def get(self, request):
        search = request.query_params.get("search", "").upper()
        results = []

        for code, name in COUNTRY_CODES.items():
            if search and not (code.startswith(search) or name.upper().startswith(search)):
                continue
            results.append({
                "code": code,
                "name": name,
            })

        # Sort by name
        results.sort(key=lambda x: x["name"])
        return Response(results)


class ISTATCommuneListView(APIView):
    """
    List ISTAT communes (municipalities).
    Supports filtering by ISTAT code, name, or province code.
    """

    permission_classes = [permissions.AllowAny]

    def get(self, request):
        search = request.query_params.get("search", "").upper()
        province = request.query_params.get("province", "").upper()
        results = []

        for code, info in ISTAT_COMMUNES.items():
            name = info.get("name", "")
            prov = info.get("province", "")
            if province and prov != province:
                continue
            if search and not (code.startswith(search) or name.upper().startswith(search) or search in name.upper()):
                continue
            results.append({
                "code": code,
                "name": name,
                "province": prov,
            })

        results.sort(key=lambda x: (x["name"], x["code"]))
        return Response(results[:50])


class ISTATProvinceDetailView(APIView):
    """
    Get detailed information about a specific Italian province.
    """
    permission_classes = [permissions.AllowAny]

    def get(self, request, code):
        province = get_province_info(code)
        if not province:
            return Response(
                {"detail": "Provincia non trovata"},
                status=status.HTTP_404_NOT_FOUND
            )
        return Response({
            "code": code.upper(),
            "name": province["name"],
            "region": province["region"],
        })
