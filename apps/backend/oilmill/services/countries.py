"""The area of a counterparty (Italy, another EU Member State, outside the EU) for the SIAN codes that
depend on it: A1/A2/A3, C0/C1/C2, S1/S2/S3, G3/G4.

San Marino and the Vatican City are outside the EU (SIAN guida v6: "extracomunitaria")."""

AREA_IT = "it"
AREA_EU = "eu"
AREA_EXTRA_EU = "extra_eu"
AREAS = (AREA_IT, AREA_EU, AREA_EXTRA_EU)

ITALY = "IT"
# The 27 Member States, Italy included, as listed on 26/11/2026 by
# https://european-union.europa.eu/principles-countries-history/eu-countries_it (to be re-checked on changes).
EU_MEMBER_STATES = frozenset({
    "AT",  # Austria
    "BE",  # Belgio
    "BG",  # Bulgaria
    "CY",  # Cipro
    "CZ",  # Cechia
    "DE",  # Germania
    "DK",  # Danimarca
    "EE",  # Estonia
    "ES",  # Spagna
    "FI",  # Finlandia
    "FR",  # Francia
    "GR",  # Grecia
    "HR",  # Croazia
    "HU",  # Ungheria
    "IE",  # Irlanda
    "IT",  # Italia
    "LT",  # Lituania
    "LU",  # Lussemburgo
    "LV",  # Lettonia
    "MT",  # Malta
    "NL",  # Paesi Bassi
    "PL",  # Polonia
    "PT",  # Portogallo
    "RO",  # Romania
    "SE",  # Svezia
    "SI",  # Slovenia
    "SK",  # Slovacchia
})
# the EU's own code of Greece (VAT, Eurostat), read as GR
ALIASES = {"EL": "GR"}


def italian_name(country_code) -> str:
    """The Italian name of a country, as the SIAN's "origine specifica" writes it (guida v6 §7.6); the code when unknown."""
    from ..istat_data import COUNTRY_CODES

    code = normalize(country_code)
    return COUNTRY_CODES.get(code, code)


def normalize(country_code) -> str:
    """The upper-case ISO code of ``country_code`` ("" reads as Italy, the customers' default)."""
    code = str(country_code or "").strip().upper()
    return ALIASES.get(code, code) or ITALY


def area_of(country_code) -> str:
    code = normalize(country_code)
    if code == ITALY:
        return AREA_IT
    return AREA_EU if code in EU_MEMBER_STATES else AREA_EXTRA_EU


def counterparty_area(customer):
    """None without a counterparty (the mill's own harvest)."""
    if customer is None:
        return None
    return area_of(getattr(customer, "country_code", ""))
