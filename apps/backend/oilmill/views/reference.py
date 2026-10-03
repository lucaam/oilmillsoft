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
import unicodedata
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
from ..address_lookup import _clean, _city_fallback, _extract_street
from ..customer_quality import customer_quality_issues
from ..tasks import sync_oidc_groups

User = get_user_model()


def _fold_accents(value):
    # accent-insensitive comparison (e.g. "ALI" also matches "Alì")
    normalized = unicodedata.normalize("NFKD", value)
    return "".join(ch for ch in normalized if not unicodedata.combining(ch)).upper()


STREET_TYPE_PREFIXES = {
    "VIA": "Via", "VIALE": "Viale", "PIAZZA": "Piazza", "CORSO": "Corso",
    "LARGO": "Largo", "VICOLO": "Vicolo", "LUNGOMARE": "Lungomare",
    "LOCALITA": "Localita", "CONTRADA": "Contrada", "FRAZIONE": "Frazione",
    "STRADA": "Strada", "BORGO": "Borgo", "RIONE": "Rione",
}


def _split_street_type(street_name):
    words = (street_name or "").split(" ", 1)
    if not words or not words[0]:
        return "", street_name or ""
    matched = STREET_TYPE_PREFIXES.get(_fold_accents(words[0]))
    if matched:
        return matched, words[1] if len(words) > 1 else ""
    return "", street_name or ""


@api_view(["GET"])
@permission_classes([permissions.IsAuthenticated])
def address_suggestions(request):
    """Nominatim-backed address autocomplete, pre-resolved server-side against ISTAT communes."""
    query = (request.query_params.get("q") or "").strip()
    if len(query) < 5:
        return Response([])

    try:
        response = requests.get(
            "https://nominatim.openstreetmap.org/search",
            params={
                "q": query,
                "format": "jsonv2",
                "addressdetails": 1,
                "countrycodes": "it",
                "limit": 8,
            },
            headers={"User-Agent": "oilmillsoft/1.0"},
            timeout=3,
        )
        response.raise_for_status()
        items = response.json() or []
    except Exception:
        return Response([])

    suggestions = []
    seen = set()
    typed_number = re.search(r"\b(\d{1,4}[A-Za-z]?)\b", query)
    for item in items:
        display = _clean(item.get("display_name"))
        addr = item.get("address") if isinstance(item.get("address"), dict) else {}
        city = _clean(addr.get("city") or addr.get("town") or addr.get("village") or addr.get("municipality"))
        road = _clean(addr.get("road") or addr.get("pedestrian") or addr.get("footway") or addr.get("square"))
        house_number = _clean(addr.get("house_number"))
        if not road:
            # POI senza "road": cerca nel display_name il primo segmento con un tipo di via noto
            parts = [_clean(p) for p in display.split(",")]
            for index, part in enumerate(parts):
                if _split_street_type(part)[0]:
                    road = part
                    if not house_number:
                        candidates = [p for p in (parts[index - 1] if index else "",) if re.fullmatch(r"\d+[A-Za-z/-]*", p)]
                        house_number = candidates[0] if candidates else ""
                    break
        if road:
            if not house_number and typed_number:
                house_number = typed_number.group(1)
            parsed = {"street_name": road, "street_number": house_number}
        else:
            # risultato senza via (es. solo un comune): non inventare nome via/civico
            parsed = {}
        street_type, street_name = _split_street_type(parsed.get("street_name", ""))

        postal_code = _clean(addr.get("postcode")).split(";")[0].strip()
        key = (road.lower(), parsed.get("street_number", "").lower(), city.lower(), postal_code, display if not road else "")
        if key in seen:
            continue
        seen.add(key)
        if road:
            label = " ".join(filter(None, [road, parsed.get("street_number", "")]))
            display = ", ".join(filter(None, [label, postal_code, city]))

        province = ""
        comune_code = ""
        if city:
            fallback = _city_fallback({"city": city})
            province = fallback.get("province", "")
            comune_code = fallback.get("comune_code", "")

        suggestions.append({
            "display": display,
            "street_type": street_type,
            "street_name": street_name,
            "street_number": parsed.get("street_number", ""),
            "city": city,
            "postal_code": postal_code,
            "province": province,
            "comune_code": comune_code,
        })

    return Response(suggestions)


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
        search_folded = _fold_accents(request.query_params.get("search", ""))
        province = request.query_params.get("province", "").upper()
        results = []

        for code, info in ISTAT_COMMUNES.items():
            name = info.get("name", "")
            prov = info.get("province", "")
            if province and prov != province:
                continue
            name_folded = _fold_accents(name)
            if search and not (code.startswith(search) or name_folded.startswith(search_folded) or search_folded in name_folded):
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
