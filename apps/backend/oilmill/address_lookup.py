"""Helpers of the address suggestions (views.reference): text cleanup, and the ISTAT commune
(province and code) of a city name."""

import re
from typing import Any

from .istat_data import ISTAT_COMMUNES


def _clean(value: Any) -> str:
    if value is None:
        return ""
    return re.sub(r"\s+", " ", str(value)).strip()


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
