"""
ISTAT reference data for Italian provinces, communes, and states.
This data is used for lookup and validation of customer location information.

Source: ISTAT (Istituto Nazionale di Statistica)
Last updated: 2025
"""

import json
import os

ITALIAN_PROVINCES = {
    "AG": {"name": "Agrigento", "region": "Sicilia"},
    "AL": {"name": "Alessandria", "region": "Piemonte"},
    "AN": {"name": "Ancona", "region": "Marche"},
    "AO": {"name": "Aosta", "region": "Valle d'Aosta"},
    "AP": {"name": "Ascoli Piceno", "region": "Marche"},
    "AQ": {"name": "L'Aquila", "region": "Abruzzo"},
    "AR": {"name": "Arezzo", "region": "Toscana"},
    "AT": {"name": "Asti", "region": "Piemonte"},
    "AV": {"name": "Avellino", "region": "Campania"},
    "BA": {"name": "Bari", "region": "Puglia"},
    "BG": {"name": "Bergamo", "region": "Lombardia"},
    "BI": {"name": "Biella", "region": "Piemonte"},
    "BL": {"name": "Belluno", "region": "Veneto"},
    "BN": {"name": "Benevento", "region": "Campania"},
    "BO": {"name": "Bologna", "region": "Emilia-Romagna"},
    "BR": {"name": "Brindisi", "region": "Puglia"},
    "BS": {"name": "Brescia", "region": "Lombardia"},
    "BT": {"name": "Barletta-Andria-Trani", "region": "Puglia"},
    "BZ": {"name": "Bolzano", "region": "Trentino-Alto Adige"},
    "CA": {"name": "Cagliari", "region": "Sardegna"},
    "CB": {"name": "Campobasso", "region": "Molise"},
    "CE": {"name": "Caserta", "region": "Campania"},
    "CH": {"name": "Chieti", "region": "Abruzzo"},
    "CI": {"name": "Livorno", "region": "Toscana"},
    "CL": {"name": "Caltanissetta", "region": "Sicilia"},
    "CN": {"name": "Cuneo", "region": "Piemonte"},
    "CO": {"name": "Como", "region": "Lombardia"},
    "CR": {"name": "Cremona", "region": "Lombardia"},
    "CS": {"name": "Cosenza", "region": "Calabria"},
    "CT": {"name": "Catania", "region": "Sicilia"},
    "CZ": {"name": "Catanzaro", "region": "Calabria"},
    "EN": {"name": "Enna", "region": "Sicilia"},
    "FC": {"name": "Forlì-Cesena", "region": "Emilia-Romagna"},
    "FE": {"name": "Ferrara", "region": "Emilia-Romagna"},
    "FI": {"name": "Firenze", "region": "Toscana"},
    "FG": {"name": "Foggia", "region": "Puglia"},
    "FR": {"name": "Frosinone", "region": "Lazio"},
    "GE": {"name": "Genova", "region": "Liguria"},
    "GR": {"name": "Grosseto", "region": "Toscana"},
    "IM": {"name": "Imperia", "region": "Liguria"},
    "IS": {"name": "Isernia", "region": "Molise"},
    "KR": {"name": "Crotone", "region": "Calabria"},
    "LC": {"name": "Lecco", "region": "Lombardia"},
    "LE": {"name": "Lecce", "region": "Puglia"},
    "LI": {"name": "Livorno", "region": "Toscana"},
    "LO": {"name": "Lodi", "region": "Lombardia"},
    "LT": {"name": "Latina", "region": "Lazio"},
    "LU": {"name": "Lucca", "region": "Toscana"},
    "MC": {"name": "Macerata", "region": "Marche"},
    "ME": {"name": "Messina", "region": "Sicilia"},
    "MI": {"name": "Milano", "region": "Lombardia"},
    "MN": {"name": "Mantova", "region": "Lombardia"},
    "MO": {"name": "Modena", "region": "Emilia-Romagna"},
    "MS": {"name": "Massa-Carrara", "region": "Toscana"},
    "MT": {"name": "Matera", "region": "Basilicata"},
    "NA": {"name": "Napoli", "region": "Campania"},
    "NO": {"name": "Novara", "region": "Piemonte"},
    "NU": {"name": "Nuoro", "region": "Sardegna"},
    "OG": {"name": "Oristano", "region": "Sardegna"},
    "OR": {"name": "Oristano", "region": "Sardegna"},
    "OT": {"name": "Olbia-Tempio", "region": "Sardegna"},
    "PA": {"name": "Palermo", "region": "Sicilia"},
    "PC": {"name": "Piacenza", "region": "Emilia-Romagna"},
    "PD": {"name": "Padova", "region": "Veneto"},
    "PE": {"name": "Pescara", "region": "Abruzzo"},
    "PG": {"name": "Perugia", "region": "Umbria"},
    "PI": {"name": "Pisa", "region": "Toscana"},
    "PN": {"name": "Pordenone", "region": "Friuli-Venezia Giulia"},
    "PO": {"name": "Prato", "region": "Toscana"},
    "PR": {"name": "Parma", "region": "Emilia-Romagna"},
    "PS": {"name": "Pesaro-Urbino", "region": "Marche"},
    "PT": {"name": "Pistoia", "region": "Toscana"},
    "PU": {"name": "Pesaro-Urbino", "region": "Marche"},
    "PV": {"name": "Pavia", "region": "Lombardia"},
    "RA": {"name": "Ravenna", "region": "Emilia-Romagna"},
    "RC": {"name": "Reggio Calabria", "region": "Calabria"},
    "RE": {"name": "Reggio Emilia", "region": "Emilia-Romagna"},
    "RG": {"name": "Ragusa", "region": "Sicilia"},
    "RI": {"name": "Rieti", "region": "Lazio"},
    "RM": {"name": "Roma", "region": "Lazio"},
    "RO": {"name": "Rovigo", "region": "Veneto"},
    "RZ": {"name": "Reggio Calabria", "region": "Calabria"},
    "SA": {"name": "Salerno", "region": "Campania"},
    "SI": {"name": "Siena", "region": "Toscana"},
    "SO": {"name": "Sondrio", "region": "Lombardia"},
    "SP": {"name": "La Spezia", "region": "Liguria"},
    "SR": {"name": "Siracusa", "region": "Sicilia"},
    "SS": {"name": "Sassari", "region": "Sardegna"},
    "SV": {"name": "Savona", "region": "Liguria"},
    "TA": {"name": "Taranto", "region": "Puglia"},
    "TE": {"name": "Teramo", "region": "Abruzzo"},
    "TL": {"name": "Livorno", "region": "Toscana"},
    "TN": {"name": "Trento", "region": "Trentino-Alto Adige"},
    "TO": {"name": "Torino", "region": "Piemonte"},
    "TP": {"name": "Trapani", "region": "Sicilia"},
    "TR": {"name": "Terni", "region": "Umbria"},
    "TS": {"name": "Trieste", "region": "Friuli-Venezia Giulia"},
    "TV": {"name": "Treviso", "region": "Veneto"},
    "UD": {"name": "Udine", "region": "Friuli-Venezia Giulia"},
    "UG": {"name": "Udine", "region": "Friuli-Venezia Giulia"},
    "VA": {"name": "Varese", "region": "Lombardia"},
    "VB": {"name": "Verbano-Cusio-Ossola", "region": "Piemonte"},
    "VC": {"name": "Vercelli", "region": "Piemonte"},
    "VE": {"name": "Venezia", "region": "Veneto"},
    "VI": {"name": "Vicenza", "region": "Veneto"},
    "VR": {"name": "Verona", "region": "Veneto"},
    "VS": {"name": "Sud Sardegna", "region": "Sardegna"},
    "VT": {"name": "Viterbo", "region": "Lazio"},
    "VV": {"name": "Vibo Valentia", "region": "Calabria"},
}

COUNTRY_CODES = {
    "IT": "Italia",
    "AT": "Austria",
    "BE": "Belgio",
    "BG": "Bulgaria",
    "HR": "Croazia",
    "CY": "Cipro",
    "CZ": "Repubblica Ceca",
    "DK": "Danimarca",
    "EE": "Estonia",
    "FI": "Finlandia",
    "FR": "Francia",
    "DE": "Germania",
    "GR": "Grecia",
    "HU": "Ungheria",
    "IE": "Irlanda",
    "LV": "Lettonia",
    "LT": "Lituania",
    "LU": "Lussemburgo",
    "MT": "Malta",
    "NL": "Paesi Bassi",
    "PL": "Polonia",
    "PT": "Portogallo",
    "RO": "Romania",
    "SK": "Slovacchia",
    "SI": "Slovenia",
    "ES": "Spagna",
    "SE": "Svezia",
    "CH": "Svizzera",
}

# Full ISTAT commune dataset (~7900 municipalities), bundled as JSON and loaded once at import time.
def _load_communes() -> dict:
    path = os.path.join(os.path.dirname(__file__), "data", "comuni_italiani.json")
    with open(path, encoding="utf-8") as f:
        entries = json.load(f)
    return {
        entry["code"]: {"name": entry["name"], "province": entry["province"]}
        for entry in entries
    }


ISTAT_COMMUNES = _load_communes()


def get_province_info(code: str) -> dict:
    """Get province information by code."""
    return ITALIAN_PROVINCES.get(code.upper())


def get_country_name(code: str) -> str:
    """Get country name by ISO 3166-1 alpha-2 code."""
    return COUNTRY_CODES.get(code.upper())


def is_italian_person(tax_code: str) -> bool:
    """
    Determine if tax code looks like an Italian CF (persona fisica).
    CF format: 16 alphanumeric characters
    """
    return len(tax_code) == 16 and tax_code.isalnum()


def is_italian_company(vat_number: str) -> bool:
    """
    Determine if tax number looks like an Italian P.IVA (azienda).
    P.IVA format: 11 digits
    """
    return len(vat_number) == 11 and vat_number.isdigit()
