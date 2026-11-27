"""The area of a counterparty for the SIAN codes that depend on it (wave H, H0-14; docs/specs/
parere-ondata-h.md §0, §1.2 points 4, 6, 9): A1/A2/A3 for the olives bought, C0/C1/C2 for the bulk oil
bought, S1/S2/S3 for the bulk oil sold, G3/G4 for the pomace; Italy, another Member State of the
European Union, or a country outside it.

- ``EU_MEMBER_STATES``: the 27 Member States of the European Union, by their ISO 3166-1 alpha-2 code
  (Greece is ``GR`` in ISO 3166 and ``EL`` in the EU's own lists: both read as the EU). **Da
  riscontrare** at the implementation of every package that uses it: the list is the one of the
  European Union's site, "Paesi dell'UE" (https://european-union.europa.eu/principles-countries-history/eu-countries_it),
  as known on 26/11/2026; a change of the membership is a change of this constant. San Marino
  (``SM``) and the Vatican City (``VA``) are outside the EU (guida v6: "extracomunitaria"), whatever
  their customs agreements;
- ``area_of(country_code) -> "it" | "eu" | "extra_eu"``: an empty code reads as ``IT``, the default
  of ``Customer.country_code``;
- ``counterparty_area(customer)``: the area of ``customer.country_code``; None without a customer
  (the mill's own harvest, AP, has no counterparty).
"""

AREA_IT = "it"
AREA_EU = "eu"
AREA_EXTRA_EU = "extra_eu"
AREAS = (AREA_IT, AREA_EU, AREA_EXTRA_EU)

ITALY = "IT"
# the 27 Member States (da riscontrare: see the module doc), Italy included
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
    """The Italian name of a country (ISO 3166-1 alpha-2, ``EL`` read as Greece): what the SIAN's "origine
    specifica" names (guida v6 §7.6 pp. 55-56: "Spagna", "Tunisia, Marocco"); the code itself when unknown
    (domain fix of wave H, B-3; the layout of the official record is to be verified)."""
    from ..istat_data import COUNTRY_CODES

    code = normalize(country_code)
    return COUNTRY_CODES.get(code, code)


def normalize(country_code) -> str:
    """The upper-case ISO code of ``country_code`` ("" reads as Italy, the customers' default)."""
    code = str(country_code or "").strip().upper()
    return ALIASES.get(code, code) or ITALY


def area_of(country_code) -> str:
    """``it``, ``eu`` (another Member State) or ``extra_eu`` (any other code, San Marino and the
    Vatican City included)."""
    code = normalize(country_code)
    if code == ITALY:
        return AREA_IT
    return AREA_EU if code in EU_MEMBER_STATES else AREA_EXTRA_EU


def counterparty_area(customer):
    """The area of a counterparty (a ``Customer``) from its ``country_code``; None without one."""
    if customer is None:
        return None
    return area_of(getattr(customer, "country_code", ""))
