import os
import re
from typing import Any

import requests

from .istat_data import ISTAT_COMMUNES, ITALIAN_PROVINCES


def _clean(value: Any) -> str:
    if value is None:
        return ""
    return re.sub(r"\s+", " ", str(value)).strip()


def _build_query(data: dict) -> str:
    street_type = _clean(data.get("street_type"))
    street_name = _clean(data.get("street_name"))
    street_number = _clean(data.get("street_number"))
    city = _clean(data.get("city"))
    province = _clean(data.get("province")).upper()
    country = _clean(data.get("country_code") or "IT").upper()

    street = " ".join([v for v in [street_type, street_name, street_number] if v])
    parts = [street, city, province, country]
    return ", ".join([v for v in parts if v])


def _extract_street(display_name: str) -> dict:
    text = _clean(display_name)
    if not text:
        return {}
    first_part = text.split(",", 1)[0].strip()
    match = re.match(r"^(?P<street>.+?)\s+(?P<number>\d+[A-Za-z/-]*)$", first_part)
    if not match:
        return {"street_name": first_part}
    return {
        "street_name": _clean(match.group("street")),
        "street_number": _clean(match.group("number")),
    }


def _city_fallback(data: dict) -> dict:
    city = _clean(data.get("city"))
    if not city or _clean(data.get("country_code") or "IT").upper() != "IT":
        return {}

    city_upper = city.upper()
    for code, info in ISTAT_COMMUNES.items():
        if _clean(info.get("name", "")).upper() == city_upper:
            province = _clean(info.get("province", "")).upper()
            result = {
                "status": "fallback",
                "provider": "istat",
                "city": info.get("name", city),
                "province": province,
                "warning": "Indirizzo non geocodificato: applicato fallback ISTAT su comune/provincia.",
                "suggestions": [],
                "comune_code": code,
            }
            return result
    return {}


def enrich_customer_address(data: dict) -> dict:
    """Best-effort address normalization with free-provider-first fallback.

    Never raises: failures return a warning and preserve caller-provided values.
    """
    query = _build_query(data)
    if not query:
        return {
            "status": "skipped",
            "provider": "none",
            "warning": "Nessun indirizzo da validare.",
            "suggestions": [],
        }

    provider = os.getenv("OILMILL_ADDRESS_PROVIDER", "auto").strip().lower() or "auto"
    use_nominatim = provider in {"auto", "nominatim", "osm", "openstreetmap"}

    if use_nominatim:
        try:
            response = requests.get(
                "https://nominatim.openstreetmap.org/search",
                params={
                    "q": query,
                    "format": "jsonv2",
                    "limit": 3,
                    "addressdetails": 1,
                },
                headers={"User-Agent": "oilmillsoft/1.0"},
                timeout=3,
            )
            response.raise_for_status()
            items = response.json() or []
            if items:
                first = items[0]
                suggestions = [
                    _clean(item.get("display_name"))
                    for item in items
                    if _clean(item.get("display_name"))
                ]
                address = _clean(first.get("display_name"))
                addr = first.get("address", {}) if isinstance(first.get("address"), dict) else {}
                city = _clean(
                    addr.get("city")
                    or addr.get("town")
                    or addr.get("village")
                    or data.get("city")
                )
                province = _clean(data.get("province")).upper()
                state = _clean(addr.get("state"))
                if not province and state:
                    for code, info in ITALIAN_PROVINCES.items():
                        if _clean(info.get("name", "")).upper() == state.upper():
                            province = code
                            break

                parsed_street = _extract_street(address)
                return {
                    "status": "validated",
                    "provider": "nominatim",
                    "address": address,
                    "city": city,
                    "province": province,
                    "street_name": parsed_street.get("street_name", _clean(data.get("street_name"))),
                    "street_number": parsed_street.get("street_number", _clean(data.get("street_number"))),
                    "street_type": _clean(data.get("street_type")),
                    "warning": "",
                    "suggestions": suggestions,
                }
        except Exception:
            pass

    fallback = _city_fallback(data)
    if fallback:
        return fallback

    return {
        "status": "unresolved",
        "provider": provider,
        "warning": "Indirizzo non trovato. Salvataggio consentito con warning.",
        "suggestions": [],
    }
