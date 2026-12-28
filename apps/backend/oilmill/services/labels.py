"""WH-E, the finished product and its labels (wave H; docs/specs/parere-ondata-h.md §4, with the
orchestrator's defaults at its top: **no legal wording is seeded**).

**Articles** (``ProductArticle``, H0-10 extended): code, name, category (``evo`` or ``virgin``; the
lampante never: 409 ``category_not_packageable``), format, brand, EAN (GTIN-8/12/13/14 with its check
digit), the storage text, the food business operator (``fbo_mode``), the optional statements
(``claim_cold``, ``claim_vintage``, ``claim_acidity``, ``organoleptic_terms``, ``claim_organic`` with
``organic_control_code``, ``claim_dop``), the nutrition declaration per 100 ml with its basis, or an
exemption with its reason (never a default), the default template. Never deleted: deactivated.

**Texts** (``CategoryLabelText`` per category, ``OriginLabelText`` per SIAN origin macro-area): entered
by the owner with the consultant, ``verified`` False until an administrator confirms them (warning
``label_text_unverified``); a change of the text takes the verification away. One active per code
(400 ``label_text_exists``).

**Templates** (``LabelTemplate``): size of a label, page (A4 sheet or roll), per field its panel and
its body (``FIELDS``). The denomination and the quantity are on the front (400 ``invalid_template``).
A change of a template already printed makes a new version.

**Composition** (``compose``) of a lot, a format, an article and a template, in this order of refusals:
- the lot: ``lot_reversed``; the article: ``article_inactive``, ``article_format_mismatch`` (the
  article's format is not a line of the lot), ``category_not_packageable`` (a lampante lot),
  ``article_category_mismatch`` (the lot's category is another);
- the data: 409 ``label_data_missing {fields}`` (``best_before`` the TMC, ``category`` of a lot
  "in attesa", ``category_text``, ``origin_text``, ``fbo``: the mill's legal data or the customer,
  ``storage`` the storage conditions (domain fix of wave H, A-3: Reg. UE 2022/2104 art. 5 par. 1, art. 7),
  ``organic_control_code`` and ``organic_logo`` with the organic statement (A-4: Reg. UE 2018/848 art. 32
  par. 1, the EU logo's image uploaded with ``attach_organic_logo``), ``organic_place`` (an origin
  without the regulation's place of farming), the maxima at the TMC of a lot declaring the acidity
  (A-5)); 400 ``tmc_before_bottling``;
- the statements the lot does not support (false statements: they block, §4.2 point 4):
  ``cold_claim_not_supported``, ``vintage_claim_not_supported``, ``acidity_claim_incomplete`` (acidity
  without peroxides, waxes, K232 and K270 of an analysis of the lot or of its tank, which stays the
  evidence of the maxima at the TMC the label prints as one block: the lot's ``tmc_max_*``, entered with
  ``update_lot_data``, 409 ``tmc_max_below_analysis``; Reg. UE 2022/2104 art. 10 lett. d),
  ``organoleptic_claim_not_supported`` (no analysis with a panel), ``organic_claim_not_supported``,
  ``dop_claim_not_certified`` (a DOP/IGP lot without the certification of its tank's oil after the last
  load and before the bottling: services.sian.certifications, A-2);
- the legibility (§4.2 point 5): the least body of the origin is computed from the font's x-height
  (OS/2 ``sxHeight``, else the height of the glyph "x": never a constant) and the threshold
  ``LABEL_ORIGIN_MIN_X_HEIGHT_MM``: body_pt ≥ min_mm / (x-height_em × 0.3528). 409
  ``origin_not_front``, ``origin_text_too_small`` (unless as big as the denomination on the front).
Warnings, never a refusal: ``label_text_unverified``, ``text_below_1169_minimum`` (the other mandatory
fields under the same minimum: art. 13 of Reg. 1169/2011 not reread), ``quantity_digits_below_minimum``
(the figures of the nominal quantity under the policy's ``label_quantity_min_digit_mm``: M-7, the minima of
L. 690/1978 not verified), ``fbo_plant_address_missing`` (B-9), ``organoleptic_terms_unverified``,
``nutrition_missing``, ``nutrition_exempt_declared``, ``environmental_label_missing``, ``tmc_long``,
``catering_closure_missing``, ``fbo_is_customer``, ``label_overflow`` (a panel taller than the label).

A customer's lot follows the policy ``third_party_label_mode``: ``lot_only`` (default) gives a sticker
with the lot, the campaign and the TMC only (no article); ``full`` the whole label with ``fbo_mode``.

**Prints** (``LabelPrint``): ``create_print`` composes and freezes the content in the snapshot;
``print_pdf`` renders the snapshot (and only it) as a PDF (A4 sheet of labels side by side, or a roll
of one label per page; front then back), deterministic, so a reprint is identical whatever changed
since. Audit ``labels.printed`` and ``labels.pdf_generated`` (ids, lot, codes, counts: never a name).

Errors are ``LabelError`` ``{detail, code, ...}``.
"""

import logging
import re
import struct
from datetime import date, datetime
from decimal import ROUND_CEILING, ROUND_HALF_UP, Decimal, InvalidOperation
from functools import lru_cache
from io import BytesIO

from django.db import IntegrityError, transaction
from django.db.models import Q
from django.utils import timezone

from .. import oil_categories as oc
from ..errors import DomainError
from ..models import (
    AdminPolicy,
    AppConfiguration,
    BottlingRun,
    CategoryLabelText,
    LabelPrint,
    LabelTemplate,
    OilAnalysis,
    OriginLabelText,
    PackagingFormat,
    ProductArticle,
    SianOperation,
)
from . import bottling, finished_goods, pdf, staff_alerts, thresholds
from .audit import record as audit
from .common import CENT, as_id, text, user_or_none

logger = logging.getLogger(__name__)

EVENT = "labels.updated"
TENTH = Decimal("0.1")
PT_MM = Decimal("0.3528")  # one typographic point in millimetres (the opinion's factor, §4.2 point 5)
MAX_LABELS = 5000
TEXT_MAX = 1000
FRONT, BACK = "front", "back"
PANELS = (FRONT, BACK)
SIZE_MIN, SIZE_MAX = Decimal("3.0"), Decimal("72.0")

# the fields of a label, in their order on the panel, with the default panel and body (points)
FIELDS = {
    "name": (FRONT, "10.0"),  # the article's name and brand
    "denomination": (FRONT, "8.0"),  # the category text: the sales denomination
    "origin": (FRONT, "8.0"),
    "quantity": (FRONT, "9.0"),
    "claims": (FRONT, "7.0"),  # "a freddo", the campaign as a claim, organic, DOP/IGP
    # domain fix of wave H (A-4): the EU organic logo with, in its visual field, the control body's code
    # and the place of farming (Reg. UE 2018/848 art. 32 par. 1 lett. a-b, par. 2)
    "organic": (FRONT, "7.0"),
    "best_before": (BACK, "7.0"),  # the harvest campaign (when 100 %) and the TMC
    "lot": (BACK, "7.0"),
    "fbo": (BACK, "6.5"),
    "storage": (BACK, "6.5"),
    "acidity": (BACK, "6.5"),  # the maximum acidity, peroxides, waxes, K232 and K270 at the TMC, together
    "organoleptic": (BACK, "6.5"),
    "nutrition": (BACK, "6.5"),
    "environmental": (BACK, "6.0"),
    "ean": (BACK, "7.0"),
}
FRONT_FIXED = ("name", "denomination", "quantity")  # the front's, by the template's rules
# the mandatory statements whose body below the minimum warns (Reg. UE 1169/2011 art. 13, not reread);
# the storage conditions too (domain fix A-3: Reg. UE 2022/2104 art. 5 par. 1, art. 7)
MANDATORY = ("denomination", "quantity", "best_before", "lot", "fbo", "storage", "nutrition")
# the place of farming of the organic raw materials by the lot's SIAN origin (Reg. UE 2018/848 art. 32 par. 2;
# domain fix A-4): Italy (the regulation lets the country replace "UE"), the EU, outside it, both
ORGANIC_PLACES = {
    "1": "Agricoltura Italia", "12": "Agricoltura Italia", "13": "Agricoltura Italia",
    "2": "Agricoltura UE", "3": "Agricoltura UE", "5": "Agricoltura UE", "6": "Agricoltura UE",
    "4": "Agricoltura non UE", "7": "Agricoltura non UE", "8": "Agricoltura non UE",
    "9": "Agricoltura UE/non UE", "10": "Agricoltura UE/non UE",
}
# the EU organic logo on the label: 9 mm tall, its width from the image (Reg. UE 2018/848 annex V: the
# least height, not reread here; a small package may need less, to be verified)
ORGANIC_LOGO_HEIGHT_MM = Decimal("9.0")
LOGO_EXTENSIONS = (".png", ".jpg", ".jpeg")
# the maximum values at the TMC a label with the acidity declares (Reg. UE 2022/2104 art. 10 lett. d;
# domain fix A-5): the lot's field, the analysis's field, the label's wording, the decimals
TMC_MAXIMA = (
    ("tmc_max_acidity", "free_acidity", "acidità", "%", 2),
    ("tmc_max_peroxides", "peroxide_value", "numero di perossidi", "meq O2/kg", 1),
    ("tmc_max_waxes", "waxes", "cere", "mg/kg", 0),
    ("tmc_max_k232", "k232", "K232", "", 2),
    ("tmc_max_k270", "k_ext", "K270", "", 2),
)
TMC_MAXIMA_BOUNDS = {"tmc_max_acidity": Decimal("100"), "tmc_max_peroxides": Decimal("1000"),
                     "tmc_max_waxes": Decimal("100000"), "tmc_max_k232": Decimal("100"), "tmc_max_k270": Decimal("100")}
LOT_ONLY_FIELDS = ("lot", "best_before")
BOLD_FIELDS = ("name",)
NUTRITION_FIELDS = (
    ("energy_kj", "Energia", "kJ"), ("energy_kcal", "", "kcal"), ("fat", "Grassi", "g"), ("saturates", "di cui acidi grassi saturi", "g"),
    ("carbohydrate", "Carboidrati", "g"), ("sugars", "di cui zuccheri", "g"), ("protein", "Proteine", "g"), ("salt", "Sale", "g"),
)
NUTRITION_BASES = ("analysis", "calculation", "generally_accepted")
EAN_LENGTHS = (8, 12, 13, 14)
ARTICLE_FIELDS = (
    "code", "name", "category", "format_id", "is_active", "brand", "ean", "storage_text", "fbo_mode", "claim_cold",
    "claim_vintage", "claim_acidity", "organoleptic_terms", "claim_organic", "organic_control_code", "claim_dop",
    "nutrition_basis", "nutrition", "nutrition_exempt_reason", "template_id",
)
ARTICLE_BOOLEANS = ("is_active", "claim_cold", "claim_vintage", "claim_acidity", "claim_organic", "claim_dop")
ARTICLE_TEXTS = {"name": 120, "brand": 120, "storage_text": 300, "organoleptic_terms": 300, "organic_control_code": 40,
                 "nutrition_exempt_reason": 300}
CERTIFIED_STATUSES = (SianOperation.STATUS_CONFIRMED, *SianOperation.SENT_STATUSES)


class LabelError(DomainError):
    """A label operation refused: HTTP ``status``, a stable ``code``, ``extra`` (ids, codes, fields)."""

    default_detail = "Operazione sulle etichette non consentita."


def _as_id(value):
    return as_id(value)


def _bool(data, field):
    value = data[field]
    if not isinstance(value, bool):
        raise LabelError(400, "invalid_article", f"{field}: vero o falso.", field=field)
    return value


def _text(value, field, limit, *, code, required=False):
    value = value.strip() if isinstance(value, str) else None
    if value is None or len(value) > limit or (required and not value):
        raise LabelError(400, code, f"{field}: {'obbligatorio, ' if required else ''}al massimo {limit} caratteri.", field=field)
    return value


def _decimal(value, field, *, places, code, low=None, high=None):
    if isinstance(value, bool) or value in (None, ""):
        raise LabelError(400, code, f"{field}: un numero.", field=field)
    try:
        number = Decimal(str(value).strip().replace(",", "."))
    except (InvalidOperation, ValueError):
        raise LabelError(400, code, f"{field}: un numero.", field=field) from None
    if not number.is_finite() or number != number.quantize(places):
        raise LabelError(400, code, f"{field}: al massimo {abs(places.as_tuple().exponent)} decimali.", field=field)
    if (low is not None and number < low) or (high is not None and number > high):
        raise LabelError(400, code, f"{field}: fuori intervallo.", field=field)
    return number.quantize(places)


def ean_valid(value) -> bool:
    """A GTIN-8/12/13/14 with its check digit (GS1)."""
    if not value.isdigit() or len(value) not in EAN_LENGTHS:
        return False
    digits = [int(char) for char in value]
    body, check = digits[:-1], digits[-1]
    total = sum(digit * (3 if index % 2 == 0 else 1) for index, digit in enumerate(reversed(body)))
    return (10 - total % 10) % 10 == check


# --- the font metric -------------------------------------------------------------------------------


@lru_cache(maxsize=8)
def font_x_height_em(path) -> Decimal:
    """The x-height of the TrueType font at ``path`` in em: the OS/2 ``sxHeight`` (version ≥ 2) over the
    head's ``unitsPerEm``, else the top of the glyph "x" (its ``glyf`` yMax through ``cmap`` and
    ``loca``): read from the font, never a constant (§4.2 point 5)."""
    with open(path, "rb") as handle:
        data = handle.read()
    tables = {}
    for index in range(struct.unpack(">H", data[4:6])[0]):
        tag, _checksum, offset, length = struct.unpack(">4sIII", data[12 + 16 * index:28 + 16 * index])
        tables[tag.decode("latin-1")] = (offset, length)
    head = tables["head"][0]
    units_per_em = struct.unpack(">H", data[head + 18:head + 20])[0]
    os2 = tables.get("OS/2")
    if os2 is not None:
        offset, length = os2
        version = struct.unpack(">H", data[offset:offset + 2])[0]
        if version >= 2 and length >= 88:
            x_height = struct.unpack(">h", data[offset + 86:offset + 88])[0]
            if x_height > 0:
                return (Decimal(x_height) / Decimal(units_per_em)).quantize(Decimal("0.0001"))
    glyph = _glyph_of(data, tables, ord("x"))
    long_loca = struct.unpack(">h", data[head + 50:head + 52])[0] == 1
    loca = tables["loca"][0]
    if long_loca:
        start = struct.unpack(">I", data[loca + 4 * glyph:loca + 4 * glyph + 4])[0]
    else:
        start = struct.unpack(">H", data[loca + 2 * glyph:loca + 2 * glyph + 2])[0] * 2
    top = tables["glyf"][0] + start
    y_max = struct.unpack(">h", data[top + 8:top + 10])[0]
    return (Decimal(y_max) / Decimal(units_per_em)).quantize(Decimal("0.0001"))


def _glyph_of(data, tables, char) -> int:
    """The glyph index of ``char`` through the cmap's format 4 subtable (Windows Unicode BMP)."""
    cmap = tables["cmap"][0]
    count = struct.unpack(">H", data[cmap + 2:cmap + 4])[0]
    for index in range(count):
        platform, encoding, offset = struct.unpack(">HHI", data[cmap + 4 + 8 * index:cmap + 12 + 8 * index])
        sub = cmap + offset
        if struct.unpack(">H", data[sub:sub + 2])[0] != 4 or (platform, encoding) not in ((3, 1), (0, 3), (0, 4)):
            continue
        segments = struct.unpack(">H", data[sub + 6:sub + 8])[0] // 2
        ends = sub + 14
        starts = ends + 2 * segments + 2
        deltas = starts + 2 * segments
        ranges = deltas + 2 * segments
        for segment in range(segments):
            end = struct.unpack(">H", data[ends + 2 * segment:ends + 2 * segment + 2])[0]
            if char > end:
                continue
            begin = struct.unpack(">H", data[starts + 2 * segment:starts + 2 * segment + 2])[0]
            if char < begin:
                break
            delta = struct.unpack(">h", data[deltas + 2 * segment:deltas + 2 * segment + 2])[0]
            range_offset = struct.unpack(">H", data[ranges + 2 * segment:ranges + 2 * segment + 2])[0]
            if range_offset == 0:
                return (char + delta) % 65536
            where = ranges + 2 * segment + range_offset + 2 * (char - begin)
            glyph = struct.unpack(">H", data[where:where + 2])[0]
            return (glyph + delta) % 65536 if glyph else 0
    raise ValueError("The font has no glyph for x")


@lru_cache(maxsize=8)
def font_digit_height_em(path) -> Decimal:
    """The height of the figures of the TrueType font at ``path`` in em: the top of the glyph "0" (its
    ``glyf`` yMax), read from the font (domain fix M-7: the figures of the nominal quantity)."""
    with open(path, "rb") as handle:
        data = handle.read()
    tables = {}
    for index in range(struct.unpack(">H", data[4:6])[0]):
        tag, _checksum, offset, length = struct.unpack(">4sIII", data[12 + 16 * index:28 + 16 * index])
        tables[tag.decode("latin-1")] = (offset, length)
    head = tables["head"][0]
    units_per_em = struct.unpack(">H", data[head + 18:head + 20])[0]
    glyph = _glyph_of(data, tables, ord("0"))
    long_loca = struct.unpack(">h", data[head + 50:head + 52])[0] == 1
    loca = tables["loca"][0]
    if long_loca:
        start = struct.unpack(">I", data[loca + 4 * glyph:loca + 4 * glyph + 4])[0]
    else:
        start = struct.unpack(">H", data[loca + 2 * glyph:loca + 2 * glyph + 2])[0] * 2
    top = tables["glyf"][0] + start
    y_max = struct.unpack(">h", data[top + 8:top + 10])[0]
    return (Decimal(y_max) / Decimal(units_per_em)).quantize(Decimal("0.0001"))


def digit_height_mm(size_pt) -> Decimal:
    """The height (mm, 2 decimals) of the figures at ``size_pt`` points in the print font."""
    em = font_digit_height_em(str(pdf.FONT_DIR / "DejaVuSans.ttf"))
    return (Decimal(size_pt) * PT_MM * em).quantize(CENT, rounding=ROUND_HALF_UP)


def quantity_warnings(size_pt, policy) -> list:
    """``quantity_digits_below_minimum`` when the figures of the nominal quantity at ``size_pt`` are lower
    than the policy's ``label_quantity_min_digit_mm`` (L. 690/1978 art. 6 c. 2 and Dir. 76/211/CEE annex
    I 3.1 set the minima by the nominal quantity: not verified, so the owner configures it; a warning
    only, none without the threshold)."""
    threshold = policy.label_quantity_min_digit_mm
    if threshold is None:
        return []
    height = digit_height_mm(size_pt)
    if height >= threshold:
        return []
    return [{"code": "quantity_digits_below_minimum", "severity": "warning", "size_pt": str(size_pt),
             "digit_height_mm": str(height), "min_digit_mm": str(threshold)}]


def min_body_pt(x_height_em, threshold_mm) -> Decimal:
    """The least body (points, rounded up to the hundredth) whose x-height reaches ``threshold_mm``:
    with x-height 0.52 em and 1.20 mm, 6.55 pt."""
    return (Decimal(threshold_mm) / (Decimal(x_height_em) * PT_MM)).quantize(CENT, rounding=ROUND_CEILING)


def legibility(on=None) -> dict:
    """``{font, x_height_em, threshold_mm, min_body_pt}`` of the print font (regular), the threshold in
    force on ``on``; 409 ``threshold_missing`` without it."""
    try:
        threshold = thresholds.value(thresholds.LABEL_ORIGIN_MIN_X_HEIGHT_MM, on=on)
    except thresholds.ThresholdMissing:
        raise LabelError(409, "threshold_missing", "Manca la soglia LABEL_ORIGIN_MIN_X_HEIGHT_MM in vigore.",
                         threshold="LABEL_ORIGIN_MIN_X_HEIGHT_MM") from None
    x_height = font_x_height_em(str(pdf.FONT_DIR / "DejaVuSans.ttf"))
    return {"font": pdf.FONT, "x_height_em": str(x_height), "threshold_mm": text(threshold),
            "min_body_pt": str(min_body_pt(x_height, threshold))}


# --- articles -------------------------------------------------------------------------------------


def _nutrition(value):
    if not isinstance(value, dict):
        raise LabelError(400, "invalid_article", "nutrition: i valori per 100 ml.", field="nutrition")
    allowed = {key for key, _label, _unit in NUTRITION_FIELDS}
    unknown = sorted(set(value) - allowed)
    if unknown:
        raise LabelError(400, "invalid_article", f"nutrition: voci non ammesse: {', '.join(unknown)}.", field="nutrition")
    parsed = {}
    for key, raw in value.items():
        if raw in (None, ""):
            continue
        number = _decimal(raw, f"nutrition.{key}", places=TENTH if key.startswith("energy") else CENT, code="invalid_article",
                          low=Decimal("0"), high=Decimal("10000"))
        parsed[key] = str(number)
    return parsed


def _article_values(data, *, creating):
    if not isinstance(data, dict):
        raise LabelError(400, "invalid_article", "Corpo non valido.")
    unknown = sorted(set(data) - set(ARTICLE_FIELDS))
    if unknown:
        raise LabelError(400, "invalid_article", f"Campi non ammessi: {', '.join(unknown)}.", fields=unknown)
    if creating:
        for field in ("code", "name", "category", "format_id"):
            if data.get(field) in (None, ""):
                raise LabelError(400, "invalid_article", f"{field}: obbligatorio.", field=field)
    values = {}
    if "code" in data:
        code = data["code"].strip().upper() if isinstance(data["code"], str) else ""
        if not code or len(code) > 32 or not re.match(r"^[A-Z0-9_\-.]+$", code):
            raise LabelError(400, "invalid_article", "Codice: da 1 a 32 lettere maiuscole, cifre, '-', '_' o '.'.", field="code")
        values["code"] = code
    if "category" in data:
        category = oc.normalize(data["category"])
        if category == oc.LAMPANTE:
            raise LabelError(409, "category_not_packageable", "L'olio lampante non si confeziona per la vendita al dettaglio.",
                             field="category", category=category)
        if category not in bottling.PACKAGEABLE:
            raise LabelError(400, "invalid_article", "Categoria: evo o virgin.", field="category")
        values["category"] = category
    if "format_id" in data:
        fmt = PackagingFormat.objects.filter(pk=_as_id(data["format_id"])).first()
        if fmt is None:
            raise LabelError(400, "invalid_article", "Formato non trovato.", field="format_id")
        values["format"] = fmt
    if "template_id" in data:
        template = None
        if data["template_id"] not in (None, ""):
            template = LabelTemplate.objects.filter(pk=_as_id(data["template_id"])).first()
            if template is None:
                raise LabelError(400, "invalid_article", "Modello non trovato.", field="template_id")
        values["template"] = template
    for field in ARTICLE_BOOLEANS:
        if field in data:
            values[field] = _bool(data, field)
    for field, limit in ARTICLE_TEXTS.items():
        if field in data:
            values[field] = _text(data[field], field, limit, code="invalid_article", required=field == "name")
    if "ean" in data:
        ean = data["ean"].strip() if isinstance(data["ean"], str) else None
        if ean is None or (ean and not ean_valid(ean)):
            raise LabelError(400, "invalid_article", "EAN: 8, 12, 13 o 14 cifre con la cifra di controllo.", field="ean")
        values["ean"] = ean
    if "fbo_mode" in data:
        if data["fbo_mode"] not in {code for code, _label in ProductArticle.FBO_CHOICES}:
            raise LabelError(400, "invalid_article", "Responsabile: mill, customer o packed_for.", field="fbo_mode")
        values["fbo_mode"] = data["fbo_mode"]
    if "nutrition_basis" in data:
        if data["nutrition_basis"] not in {code for code, _label in ProductArticle.NUTRITION_CHOICES}:
            raise LabelError(400, "invalid_article", "Base della dichiarazione: analysis, calculation, generally_accepted o exempt.",
                             field="nutrition_basis")
        values["nutrition_basis"] = data["nutrition_basis"]
    if "nutrition" in data:
        values["nutrition"] = _nutrition(data["nutrition"])
    return values


def article_snapshot(article) -> dict:
    """The article as the audit keeps it (no free texts but its codes and flags)."""
    return {
        "article_id": article.id, "code": article.code, "category": article.category, "format_id": article.format_id,
        "is_active": article.is_active, "fbo_mode": article.fbo_mode, "has_ean": bool(article.ean),
        "claims": sorted(field for field in ("claim_cold", "claim_vintage", "claim_acidity", "claim_organic", "claim_dop")
                         if getattr(article, field)) + (["organoleptic"] if article.organoleptic_terms else []),
        "nutrition_basis": article.nutrition_basis, "template_id": article.template_id,
        "organic_logo_id": article.organic_logo_id,
    }


def _check_article(article):
    if article.nutrition_basis == ProductArticle.NUTRITION_EXEMPT and not article.nutrition_exempt_reason:
        raise LabelError(400, "invalid_article", "Un'esenzione dalla dichiarazione nutrizionale ne indica il motivo.",
                         field="nutrition_exempt_reason")


def save_article(data, *, actor, pk=None):
    """Create (``pk`` None) or PATCH an article (``labels.write``): 400 ``invalid_article``,
    ``code_taken``; 409 ``category_not_packageable``. Audit ``product_article.created``/``updated``."""
    values = _article_values(data, creating=pk is None)
    with transaction.atomic():
        if pk is None:
            article = ProductArticle(**values)
            before = None
        else:
            article = ProductArticle.objects.select_for_update().filter(pk=pk).first()
            if article is None:
                raise LabelError(404, "not_found", "Articolo non trovato.")
            before = article_snapshot(article)
            for field, value in values.items():
                setattr(article, field, value)
            article.updated_at = timezone.now()
        _check_article(article)
        if ProductArticle.objects.filter(code=article.code).exclude(pk=article.pk).exists():
            raise LabelError(400, "code_taken", f"Esiste già un articolo {article.code}.", field="code")
        try:
            with transaction.atomic():
                article.save()
        except IntegrityError:
            raise LabelError(400, "code_taken", f"Esiste già un articolo {article.code}.", field="code") from None
        after = article_snapshot(article)
        if before is None:
            audit("product_article.created", after, actor=actor, target=article, after=after)
        elif before != after or values:
            audit("product_article.updated", {**after, "fields": sorted(values)}, actor=actor, target=article, before=before,
                  after=after)
        staff_alerts.publish(EVENT, actor=actor, article_id=article.id)
    return article


def article_warnings(article) -> list:
    """What the article's label will warn about whatever the lot (the articles tab)."""
    warnings = []
    if not article.nutrition_basis:
        warnings.append({"code": "nutrition_missing", "severity": "warning"})
    elif article.nutrition_basis == ProductArticle.NUTRITION_EXEMPT:
        warnings.append({"code": "nutrition_exempt_declared", "severity": "info"})
    if article.organoleptic_terms:
        warnings.append({"code": "organoleptic_terms_unverified", "severity": "warning"})
    if not article.format.environmental_label:
        warnings.append({"code": "environmental_label_missing", "severity": "warning", "format_id": article.format_id})
    if article.format.for_catering and not article.format.anti_refill_closure:
        warnings.append({"code": "catering_closure_missing", "severity": "warning", "format_id": article.format_id})
    if article.fbo_mode != ProductArticle.FBO_MILL:
        warnings.append({"code": "fbo_is_customer", "severity": "warning", "fbo_mode": article.fbo_mode})
    # the domain fix of wave H: what a print would refuse, told before (A-3, A-4)
    if not (article.storage_text or "").strip():
        warnings.append({"code": "storage_missing", "severity": "warning"})
    if article.claim_organic and article.organic_logo_id is None:
        warnings.append({"code": "organic_logo_missing", "severity": "warning"})
    return warnings


def attach_organic_logo(article_id, upload, *, actor):
    """The EU organic logo of an article (``labels.write``; domain fix A-4, Reg. UE 2018/848 art. 32 par. 1
    lett. b): a PNG or JPEG image stored in the protected archive (``label_asset``), printed by the labels
    of the article with ``claim_organic``. 400 ``file_required``, ``invalid_logo`` and the archive's
    refusals; 404. Audit ``product_article.logo_attached`` (ids and hash, never the file name)."""
    from reportlab.lib.utils import ImageReader

    from . import archive

    if upload is None:
        raise LabelError(400, "file_required", "Allega l'immagine del logo biologico (PNG o JPEG).", field="file")
    name = (getattr(upload, "name", "") or "").lower()
    if not name.endswith(LOGO_EXTENSIONS):
        raise LabelError(400, "invalid_logo", "Il logo è un'immagine PNG o JPEG.", field="file", allowed=list(LOGO_EXTENSIONS))
    with transaction.atomic():
        article = ProductArticle.objects.select_for_update().filter(pk=article_id).first()
        if article is None:
            raise LabelError(404, "not_found", "Articolo non trovato.")
        try:
            stored = archive.store(upload, kind="label_asset", filename=getattr(upload, "name", "") or "logo.png", actor=actor)
        except archive.ArchiveError as exc:
            raise LabelError(exc.status, exc.code, str(exc), **exc.extra) from None
        try:
            ImageReader(BytesIO(bytes(stored.content))).getSize()
        except Exception:  # not an image reportlab can draw: refused, the archive row rolls back
            raise LabelError(400, "invalid_logo", "L'immagine del logo non si legge.", field="file") from None
        before = article_snapshot(article)
        article.organic_logo = stored
        article.updated_at = timezone.now()
        article.save(update_fields=["organic_logo", "updated_at"])
        audit("product_article.logo_attached", {"article_id": article.id, "file_id": stored.id, "sha256": stored.sha256},
              actor=actor, target=article, before=before, after=article_snapshot(article))
        staff_alerts.publish(EVENT, actor=actor, article_id=article.id)
    return article


def lot_data(run) -> dict:
    """The label data of a lot the user enters: its TMC and the maximum values at the TMC, as text."""
    return {"best_before": run.best_before.isoformat() if run.best_before else None,
            **{field: (None if getattr(run, field) is None else text(getattr(run, field), Decimal(1).scaleb(-places)))
               for field, _analysis_field, _label, _unit, places in TMC_MAXIMA}}


def update_lot_data(run_id, data, *, actor):
    """The maximum values at the TMC of a lot (``labels.write``; Reg. UE 2022/2104 art. 10 lett. d): ``{tmc_max_*:
    value | null}``, each with the decimals of its parameter, never below the analysis of the lot or of its
    tank (409 ``tmc_max_below_analysis``), which stays the evidence. 400 ``invalid_lot_data``; 404; 409
    ``lot_reversed``. Under the lot's lock; audit ``labels.lot_data_updated`` (ids and values)."""
    if not isinstance(data, dict) or not data:
        raise LabelError(400, "invalid_lot_data", "Corpo non valido.")
    allowed = {field for field, *_rest in TMC_MAXIMA} | {"best_before"}
    unknown = sorted(set(data) - allowed)
    if unknown:
        raise LabelError(400, "invalid_lot_data", f"Campi non ammessi: {', '.join(unknown)}.", fields=unknown)
    values = {}
    for field, _analysis_field, _label, _unit, places in TMC_MAXIMA:
        if field not in data:
            continue
        if data[field] in (None, ""):
            values[field] = None
            continue
        values[field] = _decimal(data[field], field, places=Decimal(1).scaleb(-places), code="invalid_lot_data",
                                 low=Decimal("0"), high=TMC_MAXIMA_BOUNDS[field])
    with transaction.atomic():
        run = BottlingRun.objects.select_for_update(of=("self",)).filter(pk=run_id).first()
        if run is None:
            raise LabelError(404, "not_found", "Lotto non trovato.")
        if run.reversed_at is not None:
            raise LabelError(409, "lot_reversed", f"Il lotto {run.lot_code} è stato stornato.", run_id=run.id, lot_code=run.lot_code)
        if "best_before" in data:
            values["best_before"] = _lot_best_before(run, data["best_before"])
        check_maxima_against(run, lot_analysis(run), values)
        before = lot_data(run)
        for field, value in values.items():
            setattr(run, field, value)
        run.save(update_fields=sorted(values))
        after = lot_data(run)
        if before != after:
            audit("labels.lot_data_updated", {"run_id": run.id, "lot_code": run.lot_code, "fields": sorted(values), **after},
                  actor=actor, target=run, before=before, after=after)
            staff_alerts.publish(EVENT, actor=actor, run_id=run.id)
    return run


def _lot_best_before(run, value):
    """The TMC given to a lot: only before its first label, which prints it."""
    if run.label_prints.exists():
        raise LabelError(409, "lot_has_prints", f"Il lotto {run.lot_code} ha etichette stampate: il termine minimo non cambia.",
                         run_id=run.id, lot_code=run.lot_code)
    try:
        day = bottling._best_before(value, run.performed_on)
    except bottling.BottlingError as exc:
        raise LabelError(exc.status, exc.code, str(exc), **exc.extra) from None
    if day is None:
        raise LabelError(400, "invalid_best_before", "Indica il termine minimo di conservazione.", field="best_before")
    return day


# --- the texts ------------------------------------------------------------------------------------

TEXT_MODELS = {"category": (CategoryLabelText, "category"), "origin": (OriginLabelText, "origin_code")}


def _text_key(kind, value):
    if kind == "category":
        category = oc.normalize(value)
        if category not in bottling.PACKAGEABLE:
            raise LabelError(400, "invalid_label_text", "Categoria: evo o virgin.", field="category")
        return category
    value = str(value).strip() if value not in (None, "") else ""
    if value not in bottling.ORIGIN_CODES:
        raise LabelError(400, "invalid_label_text", "Origine: la macro-area SIAN da 1 a 14.", field="origin_code")
    return value


def text_snapshot(kind, row) -> dict:
    _model, key = TEXT_MODELS[kind]
    return {"kind": kind, "text_id": row.id, key: getattr(row, key), "verified": row.verified, "is_active": row.is_active,
            "length": len(row.text)}


def save_text(kind, data, *, actor, pk=None):
    """Create (``pk`` None) or PATCH a category or origin text (``labels.write``; ``verified`` the
    ADMINS', the view's): ``{category|origin_code, text, source?, is_active?, verified?}``. A change of
    the text takes the verification away. 400 ``invalid_label_text``, ``label_text_exists``. Audit
    ``label_text.created``, ``label_text.updated``, ``label_text.verified``."""
    model, key = TEXT_MODELS[kind]
    if not isinstance(data, dict) or not data:
        raise LabelError(400, "invalid_label_text", "Corpo non valido.")
    allowed = {key, "text", "source", "is_active", "verified"}
    unknown = sorted(set(data) - allowed)
    if unknown:
        raise LabelError(400, "invalid_label_text", f"Campi non ammessi: {', '.join(unknown)}.", fields=unknown)
    values = {}
    if key in data:
        values[key] = _text_key(kind, data[key])
    if "text" in data:
        values["text"] = _text(data["text"], "text", TEXT_MAX, code="invalid_label_text", required=True)
    if "source" in data:
        values["source"] = _text(data["source"], "source", 200, code="invalid_label_text")
    for field in ("is_active", "verified"):
        if field in data:
            if not isinstance(data[field], bool):
                raise LabelError(400, "invalid_label_text", f"{field}: vero o falso.", field=field)
            values[field] = data[field]
    if pk is None and (key not in values or "text" not in values):
        raise LabelError(400, "invalid_label_text", f"{key} e text: obbligatori.", field=key if key not in values else "text")
    with transaction.atomic():
        if pk is None:
            row = model(created_by=user_or_none(actor))
            before = None
        else:
            row = model.objects.select_for_update().filter(pk=pk).first()
            if row is None:
                raise LabelError(404, "not_found", "Testo non trovato.")
            before = text_snapshot(kind, row)
        verify = values.pop("verified", None)
        changed_text = "text" in values and values["text"] != row.text
        for field, value in values.items():
            setattr(row, field, value)
        if changed_text and pk is not None:
            row.verified, row.verified_at, row.verified_by = False, None, None
        if verify is True and not row.verified:
            row.verified, row.verified_at, row.verified_by = True, timezone.now(), user_or_none(actor)
        elif verify is False:
            row.verified, row.verified_at, row.verified_by = False, None, None
        if row.is_active and model.objects.filter(is_active=True, **{key: getattr(row, key)}).exclude(pk=row.pk).exists():
            raise LabelError(400, "label_text_exists", "Esiste già un testo attivo per questo codice: modificalo o disattivalo.",
                             field=key, **{key: getattr(row, key)})
        if pk is not None:
            row.updated_at = timezone.now()
        try:
            with transaction.atomic():
                row.save()
        except IntegrityError:
            raise LabelError(400, "label_text_exists", "Esiste già un testo attivo per questo codice.", field=key) from None
        after = text_snapshot(kind, row)
        if before is None:
            audit("label_text.created", after, actor=actor, target=row, after=after)
        else:
            if before["verified"] != after["verified"] and after["verified"]:
                audit("label_text.verified", after, actor=actor, target=row, before=before, after=after)
            if {field for field in values if field != "verified"} or (before["verified"] and not after["verified"]):
                audit("label_text.updated", {**after, "fields": sorted(set(values) | ({"verified"} if verify is not None else set())),
                                             "text_changed": changed_text}, actor=actor, target=row, before=before, after=after)
        staff_alerts.publish(EVENT, actor=actor, text_id=row.id)
    return row


def active_text(kind, value):
    model, key = TEXT_MODELS[kind]
    return model.objects.filter(is_active=True, **{key: value}).first() if value else None


# --- the templates --------------------------------------------------------------------------------

TEMPLATE_FIELDS = ("code", "name", "page", "width_mm", "height_mm", "margin_mm", "fields", "is_active")
A4_MM = (Decimal("210"), Decimal("297"))


def template_fields(template) -> dict:
    """``{field: {"panel", "size_pt"}}`` of a template: its own, the defaults for the others."""
    stored = template.fields or {}
    return {field: {"panel": (stored.get(field) or {}).get("panel", panel),
                    "size_pt": (stored.get(field) or {}).get("size_pt", size)}
            for field, (panel, size) in FIELDS.items()}


def grid(template) -> tuple:
    """``(columns, rows)`` of labels on an A4 sheet (a roll: one per page)."""
    if template.page == LabelTemplate.PAGE_ROLL:
        return 1, 1
    usable_w, usable_h = (side - 2 * template.margin_mm for side in A4_MM)
    return int(usable_w // template.width_mm), int(usable_h // template.height_mm)


def _fields_value(value):
    if not isinstance(value, dict):
        raise LabelError(400, "invalid_template", "fields: per campo {panel, size_pt}.", field="fields")
    unknown = sorted(set(value) - set(FIELDS))
    if unknown:
        raise LabelError(400, "invalid_template", f"Campi dell'etichetta non ammessi: {', '.join(unknown)}.", field="fields")
    parsed = {}
    for field, config in value.items():
        if not isinstance(config, dict):
            raise LabelError(400, "invalid_template", f"{field}: {{panel, size_pt}}.", field="fields")
        panel = config.get("panel", FIELDS[field][0])
        if panel not in PANELS:
            raise LabelError(400, "invalid_template", f"{field}: pannello front o back.", field="fields")
        if field in FRONT_FIXED and panel != FRONT:
            raise LabelError(400, "invalid_template", "Nome, denominazione e quantità stanno sul fronte.", field="fields", item=field)
        size = _decimal(config.get("size_pt", FIELDS[field][1]), f"{field}.size_pt", places=TENTH, code="invalid_template",
                        low=SIZE_MIN, high=SIZE_MAX)
        parsed[field] = {"panel": panel, "size_pt": str(size)}
    return parsed


def _template_values(data, *, creating):
    if not isinstance(data, dict):
        raise LabelError(400, "invalid_template", "Corpo non valido.")
    unknown = sorted(set(data) - set(TEMPLATE_FIELDS))
    if unknown:
        raise LabelError(400, "invalid_template", f"Campi non ammessi: {', '.join(unknown)}.", fields=unknown)
    if creating:
        for field in ("code", "name", "width_mm", "height_mm"):
            if data.get(field) in (None, ""):
                raise LabelError(400, "invalid_template", f"{field}: obbligatorio.", field=field)
    values = {}
    if "code" in data:
        code = data["code"].strip().upper() if isinstance(data["code"], str) else ""
        if not code or len(code) > 32 or not re.match(r"^[A-Z0-9_\-.]+$", code):
            raise LabelError(400, "invalid_template", "Codice: da 1 a 32 lettere maiuscole, cifre, '-', '_' o '.'.", field="code")
        values["code"] = code
    if "name" in data:
        values["name"] = _text(data["name"], "name", 120, code="invalid_template", required=True)
    if "page" in data:
        if data["page"] not in (LabelTemplate.PAGE_A4, LabelTemplate.PAGE_ROLL):
            raise LabelError(400, "invalid_template", "Pagina: a4 o roll.", field="page")
        values["page"] = data["page"]
    for field, low, high in (("width_mm", Decimal("10"), Decimal("200")), ("height_mm", Decimal("10"), Decimal("287")),
                             ("margin_mm", Decimal("0"), Decimal("30"))):
        if field in data:
            values[field] = _decimal(data[field], field, places=TENTH, code="invalid_template", low=low, high=high)
    if "fields" in data:
        values["fields"] = _fields_value(data["fields"])
    if "is_active" in data:
        if not isinstance(data["is_active"], bool):
            raise LabelError(400, "invalid_template", "is_active: vero o falso.", field="is_active")
        values["is_active"] = data["is_active"]
    return values


def template_snapshot(template) -> dict:
    return {"template_id": template.id, "code": template.code, "version": template.version, "page": template.page,
            "width_mm": text(template.width_mm, TENTH), "height_mm": text(template.height_mm, TENTH),
            "margin_mm": text(template.margin_mm, TENTH), "is_active": template.is_active,
            "supersedes_id": template.supersedes_id}


def _check_grid(template):
    columns, rows = grid(template)
    if columns < 1 or rows < 1:
        raise LabelError(400, "invalid_template", "L'etichetta non entra nel foglio A4 con questi margini.", field="width_mm")


def save_template(data, *, actor, pk=None):
    """Create (``pk`` None) or change a template (``labels.write``). A template already printed is
    never changed: the change makes a new version (``version`` + 1, ``supersedes``), the old one
    inactive; a template not printed yet changes in place. 400 ``invalid_template``, ``code_taken``.
    Audit ``label_template.created``/``label_template.updated`` (with ``new_version``)."""
    values = _template_values(data, creating=pk is None)
    with transaction.atomic():
        if pk is None:
            if LabelTemplate.objects.filter(code=values["code"]).exists():
                raise LabelError(400, "code_taken", f"Esiste già un modello {values['code']}.", field="code")
            template = LabelTemplate(created_by=user_or_none(actor), **values)
            _check_grid(template)
            template.save()
            after = template_snapshot(template)
            audit("label_template.created", after, actor=actor, target=template, after=after)
            staff_alerts.publish(EVENT, actor=actor, template_id=template.id)
            return template
        template = LabelTemplate.objects.select_for_update().filter(pk=pk).first()
        if template is None:
            raise LabelError(404, "not_found", "Modello non trovato.")
        if "code" in values and values["code"] != template.code:
            raise LabelError(400, "invalid_template", "Il codice di un modello non cambia: creane uno nuovo.", field="code")
        before = template_snapshot(template)
        changed = {field: value for field, value in values.items() if getattr(template, field) != value}
        if not changed:
            return template
        layout = set(changed) - {"name", "is_active"}
        if layout and template.prints.exists():
            if not template.is_active:
                raise LabelError(409, "template_superseded", "Questa versione non è più attiva: modifica l'ultima.",
                                 template_id=template.id)
            successor = LabelTemplate(code=template.code, name=template.name, version=template.version + 1, supersedes=template,
                                      page=template.page, width_mm=template.width_mm, height_mm=template.height_mm,
                                      margin_mm=template.margin_mm, fields=dict(template.fields or {}), created_by=user_or_none(actor))
            for field, value in changed.items():
                setattr(successor, field, value)
            _check_grid(successor)
            template.is_active = False
            template.save(update_fields=["is_active"])
            successor.save()
            ProductArticle.objects.filter(template=template).update(template=successor)
            after = template_snapshot(successor)
            audit("label_template.updated", {**after, "fields": sorted(changed), "new_version": True}, actor=actor,
                  target=successor, before=before, after=after)
            staff_alerts.publish(EVENT, actor=actor, template_id=successor.id)
            return successor
        for field, value in changed.items():
            setattr(template, field, value)
        _check_grid(template)
        if template.is_active and LabelTemplate.objects.filter(code=template.code, is_active=True).exclude(pk=template.pk).exists():
            raise LabelError(400, "invalid_template", "Un'altra versione di questo modello è attiva.", field="is_active")
        template.save()
        after = template_snapshot(template)
        audit("label_template.updated", {**after, "fields": sorted(changed), "new_version": False}, actor=actor, target=template,
              before=before, after=after)
        staff_alerts.publish(EVENT, actor=actor, template_id=template.id)
    return template


# --- composing a label ----------------------------------------------------------------------------


def _date_it(day) -> str:
    return day.strftime("%d/%m/%Y")


def best_before_lines(run, *, style="day") -> list:
    """The harvest campaign (only when the lot is 100 % of one: ``harvest_campaign``, L. 9/2013 art. 7
    c. 3) before "da consumarsi preferibilmente entro il gg/mm/aaaa", or "entro fine mm/aaaa"."""
    lines = [f"Campagna di raccolta {run.harvest_campaign}"] if run.harvest_campaign else []
    if run.best_before:
        if style == "month":
            lines.append(f"Da consumarsi preferibilmente entro fine {run.best_before:%m/%Y}")
        else:
            lines.append(f"Da consumarsi preferibilmente entro il {_date_it(run.best_before)}")
    return lines


def lot_analysis(run, *, with_panel=False):
    """The latest analysis not voided of a sample of the lot, else of its tank taken before its unload
    (not voided); ``with_panel``: only one with a tasting panel."""
    analyses = OilAnalysis.objects.filter(voided_at__isnull=True, sample__voided_at__isnull=True).select_related("panel", "sample")
    if with_panel:
        analyses = analyses.filter(panel__isnull=False, median_fruity__isnull=False)
    own = analyses.filter(sample__bottling_run_id=run.id).order_by("-report_date", "-id").first()
    if own is not None:
        return own
    return (analyses.filter(sample__tank_id=run.tank_id, sample__sampled_at__lte=run.performed_at)
            .filter(Q(sample__owner_id=run.owner_id) if run.owner_id else Q(sample__owner__isnull=True))
            .order_by("-sample__sampled_at", "-report_date", "-id").first())


def dop_certified(run) -> bool:
    """A DOP/IGP lot whose oil was certified, not only "atto a divenire" (guida v6 §11.2 p. 104): the
    certification of its tank's oil (the C9, services.sian.certifications) recorded after the tank's last
    load and before the bottling, of the lot's denomination (domain fix of wave H, A-2: not any C9 of the
    tank)."""
    if not run.certification:
        return False
    from .sian.certifications import run_certification

    return run_certification(run) is not None


def _format_number(value, places=2) -> str:
    return f"{Decimal(value):.{places}f}".replace(".", ",")


def _fbo_lines(article, run, config):
    """``(lines, warnings, missing)`` of the food business operator."""
    mill_name = (config.legal_name or "").strip()
    plant = (config.plant_address or "").strip()
    mill_place = plant or (config.registered_office or "").strip()
    customer = run.owner
    mode = article.fbo_mode if article is not None else ProductArticle.FBO_MILL
    if mode == ProductArticle.FBO_MILL:
        if not mill_name or not mill_place:
            return [], [], ["fbo"]
        # domain fix B-9: without the plant's address the label names the registered office; the seat of
        # the plant of packaging is asked by the national rules (D.Lgs. 145/2017, to be verified): a warning
        warnings = [] if plant else [{"code": "fbo_plant_address_missing", "severity": "warning"}]
        return [f"Confezionato da {mill_name}, {mill_place}"], warnings, []
    if customer is None:
        return [], [], ["fbo"]  # a lot of the mill has no customer to name
    from .delivery_notes import recipient

    who = recipient(customer)
    place = ", ".join(part for part in (who["address"], who["city"]) if part)
    if not who["name"] or not place:
        return [], [], ["fbo"]
    warnings = [{"code": "fbo_is_customer", "severity": "warning", "fbo_mode": mode}]
    if mode == ProductArticle.FBO_CUSTOMER:
        return [f"{who['name']}, {place}"], warnings, []
    if not mill_name:
        return [], [], ["fbo"]
    return [f"Confezionato da {mill_name} per {who['name']}, {place}"], warnings, []


def _require(condition, code, detail, **extra):
    if not condition:
        raise LabelError(409, code, detail, **extra)


def _claims(article, run):
    """``(claim lines, acidity lines, organoleptic lines, warnings)``; refuses the statements the lot
    does not support."""
    claims, acidity, organoleptic, warnings = [], [], [], []
    if article.claim_cold:
        _require(run.cold_extraction or run.first_cold_pressing, "cold_claim_not_supported",
                 f"Il lotto {run.lot_code} non ha la qualifica «a freddo».", run_id=run.id)
        claims.append("Prima spremitura a freddo" if run.first_cold_pressing else "Estratto a freddo")
    if article.claim_vintage:
        _require(bool(run.harvest_campaign), "vintage_claim_not_supported",
                 f"Il lotto {run.lot_code} non viene al 100 % da una campagna di raccolta.", run_id=run.id)
        claims.append(f"Raccolta {run.harvest_campaign}")
    if article.claim_organic:
        _require(run.is_organic, "organic_claim_not_supported", f"Il lotto {run.lot_code} non è biologico.", run_id=run.id)
        claims.append("Biologico")
    if article.claim_dop:
        _require(dop_certified(run), "dop_claim_not_certified",
                 f"Il lotto {run.lot_code} non ha la certificazione DOP/IGP registrata (C9): è solo atto a divenire.",
                 run_id=run.id, certification=run.certification)
        claims.append(f"{run.certification.upper()} {run.certification_name}".strip())
    if article.claim_acidity:
        acidity = acidity_lines(run)
    if article.organoleptic_terms:
        analysis = lot_analysis(run, with_panel=True)
        _require(analysis is not None, "organoleptic_claim_not_supported",
                 "I termini organolettici richiedono un'analisi del lotto o della botte con il panel.", run_id=run.id)
        organoleptic.append(article.organoleptic_terms)
        warnings.append({"code": "organoleptic_terms_unverified", "severity": "warning", "analysis_id": analysis.id})
    return claims, acidity, organoleptic, warnings


def acidity_lines(run) -> list:
    """The block of the acidity (Reg. UE 2022/2104 art. 10 lett. d; domain fix A-5): the maximum values
    foreseen at the TMC of acidity, peroxides, waxes and UV (K232, K270), the lot's (``tmc_max_*``,
    entered by the user), never below the analysis of the lot or of its tank, which stays the evidence
    and must have every parameter. 409 ``acidity_claim_incomplete``, ``label_data_missing {fields}``
    (the maxima), ``tmc_max_below_analysis {field, value, analysis_value}``."""
    analysis = lot_analysis(run)
    values = analysis and (analysis.free_acidity, analysis.peroxide_value, analysis.waxes, analysis.k232, analysis.k_ext)
    missing = [name for name, value in zip(("free_acidity", "peroxide_value", "waxes", "k232", "k_ext"), values or (None,) * 5,
                                           strict=True) if value is None]
    _require(not missing, "acidity_claim_incomplete",
             "L'acidità va dichiarata con perossidi, cere, K232 e K270 di un'analisi del lotto o della sua botte.",
             run_id=run.id, missing=missing, analysis_id=analysis.id if analysis else None)
    absent = [field for field, *_rest in TMC_MAXIMA if getattr(run, field) is None]
    _require(not absent, "label_data_missing",
             "Indica i valori massimi previsti alla data del termine minimo di conservazione del lotto.", fields=absent,
             run_id=run.id)
    check_maxima_against(run, analysis)
    wavelength = analysis.k_ext_wavelength or "270"
    parts = []
    for field, _analysis_field, label, unit, places in TMC_MAXIMA:
        name = f"K{wavelength}" if field == "tmc_max_k270" else label
        parts.append(f"{name} {_format_number(getattr(run, field), places)}{(' ' + unit) if unit else ''}")
    return ["Valori massimi previsti alla data del termine minimo di conservazione: " + "; ".join(parts)]


def check_maxima_against(run, analysis, values=None):
    """409 ``tmc_max_below_analysis`` when a maximum at the TMC of ``run`` (or of ``values``, a PATCH) is
    below the value of ``analysis`` (none: nothing to compare)."""
    if analysis is None:
        return
    for field, analysis_field, label, _unit, _places in TMC_MAXIMA:
        value = (values or {}).get(field, getattr(run, field)) if values is not None else getattr(run, field)
        measured = getattr(analysis, analysis_field)
        if value is not None and measured is not None and Decimal(value) < Decimal(measured):
            raise LabelError(409, "tmc_max_below_analysis",
                             f"Il valore massimo alla TMC di {label} ({value}) è sotto quello dell'analisi ({measured}).",
                             field=field, value=str(value), analysis_value=str(measured), analysis_id=analysis.id, run_id=run.id)


def _organic_block(article, run):
    """``(lines, image)`` of the organic block: the control body's code and the place of farming (from the
    lot's origin), with the EU logo's file (A-4). 409 ``label_data_missing {fields}`` for what lacks."""
    missing = []
    if not article.organic_control_code:
        missing.append("organic_control_code")
    if article.organic_logo_id is None:
        missing.append("organic_logo")
    place = ORGANIC_PLACES.get(run.origin_code or "")
    if place is None:
        missing.append("organic_place")
    if missing:
        raise LabelError(409, "label_data_missing", "Mancano i dati del logo biologico dell'etichetta.", fields=missing,
                         run_id=run.id, article_id=article.id, origin_code=run.origin_code or None)
    logo = article.organic_logo
    return [article.organic_control_code, place], {"file_id": logo.id, "sha256": logo.sha256,
                                                   "height_mm": str(ORGANIC_LOGO_HEIGHT_MM)}


def _nutrition_lines(article):
    if article.nutrition_basis in NUTRITION_BASES:
        values = article.nutrition or {}
        parts = []
        for key, label, unit in NUTRITION_FIELDS:
            if key in values:
                amount = f"{_format_number(values[key], 1 if key.startswith('energy') else 2)} {unit}"
                parts.append(f"{label} {amount}".strip() if label else amount)
        if parts:
            return ["Dichiarazione nutrizionale per 100 ml: " + "; ".join(parts)], []
        return [], [{"code": "nutrition_missing", "severity": "warning"}]
    if article.nutrition_basis == ProductArticle.NUTRITION_EXEMPT:
        return [], [{"code": "nutrition_exempt_declared", "severity": "info"}]
    return [], [{"code": "nutrition_missing", "severity": "warning"}]


def _environmental_lines(fmt):
    rows = fmt.environmental_label or []
    lines = []
    for row in rows:
        if isinstance(row, dict):
            parts = [str(row.get(key) or "").strip() for key in ("component", "material_code", "disposal")]
            if any(parts):
                lines.append(" - ".join(part for part in parts if part))
    if not lines:
        return [], [{"code": "environmental_label_missing", "severity": "warning", "format_id": fmt.id}]
    return lines, []  # the user's rows only: no wording of the guidelines is added (none is seeded)


def label_mode(run, policy=None) -> str:
    """``full`` for a lot of the mill; for a customer's lot the policy ``third_party_label_mode``."""
    if run.owner_id is None:
        return LabelPrint.MODE_FULL
    policy = policy or AdminPolicy.get_current()
    return LabelPrint.MODE_LOT_ONLY if policy.third_party_label_mode == AdminPolicy.LABEL_LOT_ONLY else LabelPrint.MODE_FULL


def _panel_heights(panels, template):
    """``{panel: height in points}`` of the composed panels with the cell's width (the overflow warning)."""
    from reportlab.lib.units import mm
    from reportlab.lib.utils import simpleSplit

    pdf.register_fonts()
    width = float(template.width_mm) * mm - 2 * PADDING_MM * mm
    heights = {}
    for panel, blocks in panels.items():
        total = 0.0
        for block in blocks:
            size = float(block["size_pt"])
            font = pdf.FONT_BOLD if block["bold"] else pdf.FONT
            if block.get("image"):
                total += float(block["image"]["height_mm"]) * mm + size * BLOCK_GAP
            for line in block["lines"]:
                total += len(simpleSplit(line, font, size, width) or [""]) * size * LEADING
            total += size * BLOCK_GAP
        heights[panel] = total
    return heights


def _image_bytes(file_id, sha256):
    """The bytes of a label's image (an archived ``label_asset``), checked against the hash the snapshot
    froze; None when it is gone or changed (the label prints without it)."""
    from ..models import ProtectedFile

    row = ProtectedFile.objects.filter(pk=file_id, sha256=sha256).values_list("content", flat=True).first()
    return bytes(row) if row is not None else None


def _draw_image(canvas, image, x, y, max_width, cache):
    """Draws ``image`` (``{file_id, sha256, height_mm}``) with its top at ``y``: returns its height in points.
    ``cache``: the bytes already read for this PDF."""
    from reportlab.lib.units import mm
    from reportlab.lib.utils import ImageReader

    height = float(image["height_mm"]) * mm
    key = (image["file_id"], image["sha256"])
    if key not in cache:
        cache[key] = _image_bytes(*key)
    data = cache[key]
    if data is None:
        return height
    reader = ImageReader(BytesIO(data))
    image_w, image_h = reader.getSize()
    width = min(max_width, height * image_w / image_h) if image_h else max_width
    canvas.drawImage(reader, x, y - height, width=width, height=height, preserveAspectRatio=True, anchor="nw", mask="auto")
    return height


PADDING_MM = 1.5
LEADING = 1.18
BLOCK_GAP = 0.35


def compose(run, fmt, article, template, *, policy=None, best_before_style="day", today=None) -> tuple:
    """``(content, warnings)`` of the label of ``run`` in ``fmt`` with ``article`` (None for a lot-only
    sticker) on ``template``: the snapshot a print freezes. See the module for the refusals."""
    policy = policy or AdminPolicy.get_current()
    mode = label_mode(run, policy)
    if run.reversed_at is not None:
        raise LabelError(409, "lot_reversed", f"Il lotto {run.lot_code} è stato stornato.", run_id=run.id, lot_code=run.lot_code)
    if fmt.id not in {line.format_id for line in run.lines.all()}:
        raise LabelError(409, "article_format_mismatch", f"Il lotto {run.lot_code} non ha confezioni del formato {fmt.code}.",
                         run_id=run.id, format_id=fmt.id)
    legible = legibility(on=today or timezone.localdate())
    minimum = Decimal(legible["min_body_pt"])
    fields = template_fields(template)
    warnings = []
    if run.best_before and run.best_before < run.performed_on:
        raise LabelError(400, "tmc_before_bottling", "Il termine minimo di conservazione precede il confezionamento.",
                         field="best_before", run_id=run.id)
    if fmt.for_catering and not fmt.anti_refill_closure:
        warnings.append({"code": "catering_closure_missing", "severity": "warning", "format_id": fmt.id})
    warnings += bottling.tmc_warnings(run.best_before, run.performed_on, policy)
    blocks = {}

    if mode == LabelPrint.MODE_LOT_ONLY:
        if not run.best_before:
            raise LabelError(409, "label_data_missing", "Manca il termine minimo di conservazione del lotto.", fields=["best_before"],
                             run_id=run.id)
        blocks = {"lot": [run.lot_code], "best_before": best_before_lines(run, style=best_before_style)}
        panels = {FRONT: [_block(field, blocks[field], fields[field]) for field in LOT_ONLY_FIELDS], BACK: []}
        below = [field for field in LOT_ONLY_FIELDS if Decimal(fields[field]["size_pt"]) < minimum]
        if below:
            warnings.append({"code": "text_below_1169_minimum", "severity": "warning", "fields": below, "min_body_pt": str(minimum)})
        article_ref = None
    else:
        if article is None:
            raise LabelError(400, "article_required", "Scegli l'articolo dell'etichetta.", field="article_id")
        if not article.is_active:
            raise LabelError(409, "article_inactive", f"L'articolo {article.code} non è attivo.", article_id=article.id)
        if article.format_id != fmt.id:
            raise LabelError(409, "article_format_mismatch", f"L'articolo {article.code} è del formato {article.format.code}, non {fmt.code}.",
                             article_id=article.id, format_id=fmt.id)
        category = oc.normalize(run.category)
        if category == oc.LAMPANTE:
            raise LabelError(409, "category_not_packageable", "L'olio lampante non si confeziona per la vendita al dettaglio.",
                             run_id=run.id, category=category)
        missing = []
        if not run.best_before:
            missing.append("best_before")
        if category not in bottling.PACKAGEABLE:
            missing.append("category")
        elif category != article.category:
            raise LabelError(409, "article_category_mismatch", f"Il lotto {run.lot_code} è {oc.label(category)}, l'articolo {article.code} no.",
                             run_id=run.id, article_id=article.id, category=category, article_category=article.category)
        category_text = active_text("category", article.category)
        origin_text = active_text("origin", run.origin_code)
        if category_text is None:
            missing.append("category_text")
        if origin_text is None:
            missing.append("origin_text")
        fbo_lines, fbo_warnings, fbo_missing = _fbo_lines(article, run, AppConfiguration.get_current())
        missing += fbo_missing
        if not (article.storage_text or "").strip():
            missing.append("storage")  # A-3: Reg. UE 2022/2104 art. 5 par. 1, art. 7
        if article.claim_organic and not article.organic_control_code:
            missing.append("organic_control_code")
        if article.claim_organic and article.organic_logo_id is None:
            missing.append("organic_logo")  # A-4: Reg. UE 2018/848 art. 32 par. 1 lett. b
        if missing:
            raise LabelError(409, "label_data_missing", "Mancano dati obbligatori dell'etichetta.", fields=missing, run_id=run.id,
                             article_id=article.id)
        claims, acidity, organoleptic, claim_warnings = _claims(article, run)
        organic, organic_image = _organic_block(article, run) if article.claim_organic else ([], None)
        nutrition, nutrition_warnings = _nutrition_lines(article)
        environmental, environmental_warnings = _environmental_lines(fmt)
        unverified = [name for name, row in (("category_text", category_text), ("origin_text", origin_text)) if not row.verified]
        if unverified:
            warnings.append({"code": "label_text_unverified", "severity": "warning", "texts": unverified,
                             "text_ids": [row.id for row in (category_text, origin_text) if not row.verified]})
        warnings += fbo_warnings + claim_warnings + nutrition_warnings + environmental_warnings
        blocks = {
            "name": [part for part in (article.brand, article.name) if part],
            "denomination": [category_text.text],
            "origin": [origin_text.text],
            "quantity": [f"{bottling.capacity_text(fmt.capacity_liters)} L"],
            "claims": claims,
            "organic": organic,
            "best_before": best_before_lines(run, style=best_before_style),
            "lot": [run.lot_code],
            "fbo": fbo_lines,
            "storage": [article.storage_text] if article.storage_text else [],
            "acidity": acidity,
            "organoleptic": organoleptic,
            "nutrition": nutrition,
            "environmental": environmental,
            "ean": [f"EAN {article.ean}"] if article.ean else [],
        }
        # the legibility of the origin (L. 9/2013 art. 1 cc. 1-3)
        origin = fields["origin"]
        if origin["panel"] != FRONT:
            raise LabelError(409, "origin_not_front", "L'origine va nel campo visivo anteriore (fronte).", template_id=template.id)
        origin_size, denomination_size = Decimal(origin["size_pt"]), Decimal(fields["denomination"]["size_pt"])
        if origin_size < minimum and not (fields["denomination"]["panel"] == FRONT and origin_size >= denomination_size):
            raise LabelError(409, "origin_text_too_small",
                             f"L'origine a {origin_size} pt è sotto il minimo di {minimum} pt (x-height {legible['x_height_em']} em, "
                             f"{legible['threshold_mm']} mm).", size_pt=str(origin_size), min_body_pt=str(minimum),
                             x_height_em=legible["x_height_em"], threshold_mm=legible["threshold_mm"])
        below = [field for field in MANDATORY if blocks[field] and Decimal(fields[field]["size_pt"]) < minimum]
        if below:
            warnings.append({"code": "text_below_1169_minimum", "severity": "warning", "fields": below, "min_body_pt": str(minimum)})
        warnings += quantity_warnings(Decimal(fields["quantity"]["size_pt"]), policy)  # M-7
        images = {"organic": organic_image} if organic_image else {}
        panels = {panel: [_block(field, blocks[field], fields[field], image=images.get(field)) for field in FIELDS
                          if blocks[field] and fields[field]["panel"] == panel] for panel in PANELS}
        article_ref = {"id": article.id, "code": article.code, "name": article.name}

    for panel, height in _panel_heights(panels, template).items():
        if height > float(template.height_mm) * 72 / 25.4 - 2 * PADDING_MM * 72 / 25.4:
            warnings.append({"code": "label_overflow", "severity": "warning", "panel": panel})
    content = {
        "version": 1,
        "mode": mode,
        "run_id": run.id,
        "lot_code": run.lot_code,
        "mill_lot": run.owner_id is None,
        "format": {"id": fmt.id, "code": fmt.code, "name": fmt.name, "capacity_liters": text(fmt.capacity_liters, Decimal("0.001"))},
        "article": article_ref,
        "template": {**template_snapshot(template), "fields": fields},
        "legibility": legible,
        "best_before": run.best_before.isoformat() if run.best_before else None,
        "harvest_campaign": run.harvest_campaign,
        "panels": panels,
    }
    return content, warnings


def _block(field, lines, config, *, image=None) -> dict:
    block = {"field": field, "lines": [str(line) for line in lines], "size_pt": config["size_pt"], "bold": field in BOLD_FIELDS}
    if image is not None:
        block["image"] = image  # the logo drawn above the lines (the organic block, A-4)
    return block


# --- prints ---------------------------------------------------------------------------------------


def _print_inputs(data):
    if not isinstance(data, dict):
        raise LabelError(400, "invalid_print", "Corpo non valido.")
    run_id = _as_id(data.get("run_id"))
    run = (BottlingRun.objects.select_related("owner", "tank").prefetch_related("lines__format").filter(pk=run_id).first()
           if run_id else None)
    if run is None:
        raise LabelError(400, "invalid_print", "Lotto non trovato.", field="run_id")
    article = None
    if data.get("article_id") not in (None, ""):
        article = ProductArticle.objects.select_related("format", "template").filter(pk=_as_id(data["article_id"])).first()
        if article is None:
            raise LabelError(400, "invalid_print", "Articolo non trovato.", field="article_id")
    template_id = _as_id(data.get("template_id")) or (article.template_id if article else None)
    template = LabelTemplate.objects.filter(pk=template_id).first() if template_id else None
    if template is None:
        raise LabelError(400, "invalid_print", "Scegli il modello dell'etichetta.", field="template_id")
    if not template.is_active:
        raise LabelError(409, "template_superseded", "Questa versione del modello non è più attiva.", template_id=template.id)
    format_id = _as_id(data.get("format_id"))
    if article is not None and label_mode(run) == LabelPrint.MODE_FULL:
        fmt = article.format
    elif format_id is not None:
        fmt = PackagingFormat.objects.filter(pk=format_id).first()
        if fmt is None:
            raise LabelError(400, "invalid_print", "Formato non trovato.", field="format_id")
    else:
        first = next(iter(run.lines.all()), None)
        fmt = first.format if first is not None else None
        if fmt is None:
            raise LabelError(400, "invalid_print", "Formato non trovato.", field="format_id")
    style = data.get("best_before_style") or "day"
    if style not in ("day", "month"):
        raise LabelError(400, "invalid_print", "best_before_style: day o month.", field="best_before_style")
    return run, fmt, article, template, style


def _counts(data, run, fmt):
    line = next((line for line in run.lines.all() if line.format_id == fmt.id), None)
    units = data.get("units")
    if units in (None, ""):
        units = line.units if line is not None else None
    spare = data.get("spare") or 0
    for field, value, low in (("units", units, 1), ("spare", spare, 0)):
        if isinstance(value, bool) or not isinstance(value, int) or value < low:
            raise LabelError(400, "invalid_print", f"{field}: un intero{' maggiore di zero' if low else ''}.", field=field)
    if units + spare > MAX_LABELS:
        raise LabelError(400, "invalid_print", f"Al massimo {MAX_LABELS} etichette per stampa.", field="units")
    return units, spare


def preview(data) -> tuple:
    """``(content, warnings, counts)`` of a print not made: the same refusals and warnings."""
    run, fmt, article, template, style = _print_inputs(data)
    units, spare = _counts(data, run, fmt)
    content, warnings = compose(run, fmt, article if label_mode(run) == LabelPrint.MODE_FULL else None, template,
                                best_before_style=style)
    return content, warnings, {"units": units, "spare": spare, "labels": units + spare, "grid": grid(template)}


def print_audit(label_print) -> dict:
    snapshot = label_print.snapshot or {}
    return {"print_id": label_print.id, "run_id": label_print.run_id, "lot_code": snapshot.get("lot_code"),
            "mode": label_print.mode, "format_id": label_print.format_id, "article_id": label_print.article_id,
            "template_id": label_print.template_id, "template_version": (snapshot.get("template") or {}).get("version"),
            "units": label_print.units, "spare": label_print.spare,
            "warnings": sorted({warning["code"] for warning in label_print.warnings or []})}


def create_print(data, *, actor):
    """A print of labels (``labels.print``): composed now and frozen in its snapshot. ``(print,
    warnings)``. Audit ``labels.printed`` (no name: the snapshot may hold the customer's, the audit
    never)."""
    run, fmt, article, template, style = _print_inputs(data)
    units, spare = _counts(data, run, fmt)
    with transaction.atomic():
        # the lot under its lock (services.finished_goods), its reversal read again: a reversal in
        # progress is waited for, then refused (409 lot_reversed); the print cites the lot at its COMMIT
        locked = finished_goods.lock_runs(run.id).get(run.id)
        if locked is not None:
            run.reversed_at = locked.reversed_at
        content, warnings = compose(run, fmt, article if label_mode(run) == LabelPrint.MODE_FULL else None, template,
                                    best_before_style=style)
        content["counts"] = {"units": units, "spare": spare, "labels": units + spare}
        label_print = LabelPrint.objects.create(
            run=run, format=fmt, article=article if content["mode"] == LabelPrint.MODE_FULL else None, template=template,
            mode=content["mode"], units=units, spare=spare, snapshot=content, warnings=warnings, printed_by=user_or_none(actor),
        )
        audit("labels.printed", print_audit(label_print), actor=actor, target=label_print)
        staff_alerts.publish(EVENT, actor=actor, print_id=label_print.id, run_id=run.id)
    return label_print, warnings


def print_pdf(print_id, *, actor) -> tuple:
    """``(print, pdf bytes)``: the PDF of a print from its snapshot only (identical at every reprint);
    ``print_count`` + 1 and the audit ``labels.pdf_generated``."""
    with transaction.atomic():
        label_print = LabelPrint.objects.select_for_update().filter(pk=print_id).first()
        if label_print is None:
            raise LabelError(404, "not_found", "Stampa non trovata.")
        document = render_pdf(label_print.snapshot)
        label_print.print_count += 1
        label_print.last_printed_at = timezone.now()
        label_print.save(update_fields=["print_count", "last_printed_at"])
        audit("labels.pdf_generated", {**print_audit(label_print), "print_count": label_print.print_count},
              actor=actor, target=label_print)
    return label_print, document


def render_pdf(snapshot) -> bytes:
    """The labels of ``snapshot``: per label its front, then its back when it has one; an A4 sheet of
    ``grid`` cells side by side, or a roll of one cell per page. Deterministic (``invariant``)."""
    from reportlab.lib.units import mm
    from reportlab.lib.utils import simpleSplit
    from reportlab.pdfgen.canvas import Canvas

    pdf.register_fonts()
    template = snapshot["template"]
    width, height = float(template["width_mm"]) * mm, float(template["height_mm"]) * mm
    margin = float(template["margin_mm"]) * mm
    roll = template["page"] == LabelTemplate.PAGE_ROLL
    page = (width, height) if roll else pdf.page_size("a4")
    panels = [snapshot["panels"][FRONT]] + ([snapshot["panels"][BACK]] if snapshot["panels"].get(BACK) else [])
    labels = int((snapshot.get("counts") or {}).get("labels") or 1)
    buffer = BytesIO()
    canvas = Canvas(buffer, pagesize=page, pageCompression=pdf.PAGE_COMPRESSION, invariant=1)
    canvas.setTitle(f"Etichette {snapshot['lot_code']}")
    columns = 1 if roll else max(int((page[0] - 2 * margin) // width), 1)
    rows = 1 if roll else max(int((page[1] - 2 * margin) // height), 1)
    per_page = columns * rows
    cells = [blocks for _label in range(labels) for blocks in panels]
    pad = PADDING_MM * mm
    images = {}
    for index, blocks in enumerate(cells):
        slot = index % per_page
        if index and slot == 0:
            canvas.showPage()
        column, row = slot % columns, slot // columns
        x = (0 if roll else margin) + column * width
        top = (height if roll else page[1] - margin) - row * height
        if not roll:
            canvas.setLineWidth(0.2)
            canvas.rect(x, top - height, width, height)
        y = top - pad
        for block in blocks:
            size = float(block["size_pt"])
            font = pdf.FONT_BOLD if block["bold"] else pdf.FONT
            canvas.setFont(font, size)
            if block.get("image"):
                # the EU organic logo, in the same visual field as the code and the place of farming (A-4)
                y -= _draw_image(canvas, block["image"], x + pad, y, width - 2 * pad, images) + size * BLOCK_GAP
            for line in block["lines"]:
                for piece in simpleSplit(line, font, size, width - 2 * pad) or [""]:
                    y -= size * LEADING  # the baseline of the next line
                    if y < top - height + pad:
                        break  # beyond the label: the composition warned ``label_overflow``
                    canvas.drawString(x + pad, y, piece)
            y -= size * BLOCK_GAP
    canvas.showPage()
    canvas.save()
    return buffer.getvalue()


def tmc_proposal(performed_on=None) -> date:
    """The proposed TMC of a lot bottled on ``performed_on`` (today by default)."""
    return bottling.tmc_proposal(performed_on or timezone.localdate())


def parse_day(value, field):
    if value in (None, ""):
        return None
    if isinstance(value, date) and not isinstance(value, datetime):
        return value
    try:
        return date.fromisoformat(str(value).strip())
    except ValueError:
        raise LabelError(400, "invalid_date", f"{field}: una data AAAA-MM-GG.", field=field) from None
