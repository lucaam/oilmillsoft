import re
import time
import unicodedata

import requests
from django.conf import settings
from django.core.cache import cache
from rest_framework import permissions, status
from rest_framework.decorators import api_view, permission_classes
from rest_framework.response import Response
from rest_framework.views import APIView

from ..address_lookup import _city_fallback, _clean
from ..istat_data import COUNTRY_CODES, ISTAT_COMMUNES, ITALIAN_PROVINCES, get_province_info
from ..permissions import STAFF, roles_required

NOMINATIM_URL = "https://nominatim.openstreetmap.org/search"
# Nominatim's usage policy (operations.osmfoundation.org/policies/nominatim): at most one request per
# second from the installation, and a User-Agent naming the application. Never the mill's name: the
# request leaves the premises.
NOMINATIM_USER_AGENT = "OilMillSoft/1.0 (gestionale on-premise per frantoi oleari)"
NOMINATIM_SLOT = "nominatim:slot"
NOMINATIM_WAIT_SECONDS = 1.5


def _nominatim_slot() -> bool | None:
    """The installation's one request of this second: False when none frees in time, None with Redis down."""
    deadline = time.monotonic() + NOMINATIM_WAIT_SECONDS
    while True:
        taken = cache.add(NOMINATIM_SLOT, 1, timeout=1)
        if taken is None:
            return None
        if taken:
            return True
        if time.monotonic() >= deadline:
            return False
        time.sleep(0.1)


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
# who writes the customers' addresses: a viewer's or a device's searches would go to a third party and take its slot
@permission_classes([roles_required(*STAFF)])
def address_suggestions(request):
    """Address autocomplete from Nominatim, resolved against the ISTAT communes.

    What the office types goes to a third party: with OILMILL_ADDRESS_LOOKUP_ENABLED off nothing
    leaves the server (privacy)."""
    if not settings.ADDRESS_LOOKUP_ENABLED:
        return Response(
            {"detail": "Suggerimento degli indirizzi disattivato in questa installazione.", "code": "address_lookup_disabled"},
            status=status.HTTP_404_NOT_FOUND,
        )
    query = (request.query_params.get("q") or "").strip()
    if len(query) < 5:
        return Response([])
    slot = _nominatim_slot()
    if slot is None:
        # nobody counts the one request per second of Nominatim's policy: none is sent
        return Response({"detail": "Il servizio degli indirizzi non è disponibile: scrivi l'indirizzo a mano.",
                         "code": "address_lookup_unavailable"}, status=status.HTTP_503_SERVICE_UNAVAILABLE)
    if not slot:
        return Response({"detail": "Troppe ricerche di indirizzi: riprova tra un secondo.", "code": "address_lookup_busy"},
                        status=status.HTTP_429_TOO_MANY_REQUESTS, headers={"Retry-After": "1"})

    try:
        response = requests.get(
            NOMINATIM_URL,
            params={"q": query, "format": "jsonv2", "addressdetails": 1, "countrycodes": "it", "limit": 8},
            headers={"User-Agent": NOMINATIM_USER_AGENT},
            timeout=3,
        )
        response.raise_for_status()
        items = response.json()
    except (requests.RequestException, ValueError):
        return Response({"detail": "Il servizio degli indirizzi non risponde: scrivi l'indirizzo a mano.",
                         "code": "address_lookup_failed"}, status=status.HTTP_502_BAD_GATEWAY)
    if not isinstance(items, list):
        items = []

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

        results.sort(key=lambda x: x["code"])
        return Response(results)


class ISTATCountryListView(APIView):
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

        results.sort(key=lambda x: x["name"])
        return Response(results)


class ISTATCommuneListView(APIView):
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
    permission_classes = [permissions.AllowAny]

    def get(self, request, code):
        province = get_province_info(code)
        if not province:
            return Response({"detail": "Provincia non trovata.", "code": "not_found"}, status=status.HTTP_404_NOT_FOUND)
        return Response({
            "code": code.upper(),
            "name": province["name"],
            "region": province["region"],
        })
