"""Bottling on request: formats, requests, bottling runs with their unique lot (ADM-3, wave F;
docs/specs/amministrazione-sian-pacchetti.md §8.3, with the domain opinion
docs/specs/amministrazione-parere-ondata-f.md §1, which prevails).

- **Formats** (``PackagingFormat``): a format is "packaged" (guida v6 §7.5) up to
  ``packaged_max_liters``, or up to ``packaged_max_liters_catering`` with ``for_catering``; a
  request or a TL with a format beyond the limit is a 400 ``format_not_packaged``, and so is a
  catalogue format created (or resized) beyond it. A format in use is never deleted (409
  ``format_in_use``) nor resized: it is deactivated.
- **Request** (``BottlingOrder``): formats × quantities of a customer's deposit, the expected
  litres Σ quantity × capacity. Without stock in the deposit only the warning ``no_stock``: the
  stock is checked at the TL. Its lines change only while it has no TL (409 ``order_has_runs``).
- **TL** (``record_run``): one owner, one tank, one day, one lot (D.Lgs. 231/2017 art. 17).
  Litres = units × capacity (0.01), never kg / density (guida §8.17); the implied density
  bulk_kg / litres (4 decimals) outside the policy's range is the warning
  ``density_out_of_range`` only. The bulk leaves the tank through ``stock.move(kind=
  bottling_unload)`` (409 ``stock_negative``). TL or TL1 by ``labelled`` (default
  ``bottling_default_labelled``). The category is a code of ``oilmill.oil_categories`` (the old
  names read as their codes): required (400 ``category_required``); ``evo`` and ``virgin`` are
  packaged; ``pending`` ("in attesa di classificazione") only once confirmed (409
  ``confirmation_required`` with the warning ``tl_unclassified`` until ``acknowledge`` names it:
  a question for the ICQRF); ``lampante`` never (409 ``category_not_packageable``); any other
  (olive oil, olive-pomace oil: a refinery's) 409 ``category_not_from_milling``. The date follows
  the rule of the late registrations (``stock.registration_moment``: never in the future; past
  the SIAN term a reason, 400 ``late_reason_required``, and the warning ``late_registration``).
  A tank with oil of mixed provenance never gives a BIO or DOP/IGP lot: ``is_organic`` False, no
  certification, the warning ``tank_mixed_origin``. A DOP/IGP lot has the origin "13" (atto a
  divenire DOP/IGP) with its denomination (``certification_name``, the origin specific: guida v6
  §7.6 p. 55, §11.2 p. 104) and is never a TL1 (409 ``tl1_not_allowed_dop``, p. 105).
- **TL2** (``record_labelling``): a TL1 lot labelled later, "etichettato il <data>" (the late rule
  again, never before the TL); after it the sign of the lot is no longer due.
- **Lot**: ``numbering.allocate("lot:<yy>")`` of the run's year, the code from the policy's
  ``lot_format``, which holds the year (``{yy}``/``{yyyy}``) and the progressive (``{n}``,
  ``{nn}``... ``{nnnn}``), starts with "L", has only ``[A-Z0-9-/]`` besides them and renders at
  most 20 characters (400 ``invalid_lot_format``). A lot number is never reused, also after a
  reversal.
- **Reversal of a TL** (``reverse_run``): only while no issued DDT carries its lot (409
  ``lot_has_ddt``); the movement is reversed by its source (``stock.reverse_all``).
- **Balance of a lot**: per format, the units of the TL − the units of its lines in issued DDTs;
  in litres ``liters_obtained`` − Σ litres of those lines (the T9). A request closes when every
  lot not reversed is at zero: by itself at the DDT that zeroes the last one with
  ``bottling_autoclose`` (services.delivery_notes), else with ``close_order`` (409
  ``liters_mismatch``); voiding a DDT reopens it.

Lock order (§1.4): the tanks (7), then the requests, the lots and the DDTs (11), the SIAN lines
of their keys (12: the hooks run after the writes, in the same transaction), the counters last
(13); a TL allocates its lot (13) before the line of the new lot (``run:<id>``), a key no other
transaction can hold yet. Every path that writes a row referencing a tank (a movement, a lot,
a SIAN line, the preferred tank of a request) locks that tank first: the foreign keys are
``DEFERRABLE INITIALLY DEFERRED``, so their check takes the tank's row (``FOR KEY SHARE``) at the
commit, after every other lock, and waits for whoever holds the tank; a path holding the request
there would deadlock with a TL or a reversal, which hold the tank and wait for the request.
``bottling.updated`` goes to the staff group once committed; the audit carries ids, customer
numbers, kg, litres, codes and the reasons only, never a name.
"""

import calendar
import logging
import re
from datetime import date, datetime, timedelta
from decimal import ROUND_HALF_UP, Decimal, InvalidOperation

from django.db import IntegrityError, transaction
from django.db.models import Max, Sum
from django.utils import timezone

from .. import oil_categories as oc
from ..errors import DomainError
from ..models import (
    AdminPolicy,
    BottlingOrder,
    BottlingOrderLine,
    BottlingRun,
    BottlingRunLine,
    Campaign,
    Customer,
    DeliveryNote,
    DeliveryNoteLine,
    PackagingFormat,
    StorageTank,
    TankMovement,
)
from . import numbering, sian_hooks, staff_alerts, stock
from .audit import record as audit
from .common import CENT, MILLI, as_id, quantize, start_of, text

logger = logging.getLogger(__name__)

DENSITY_PLACES = Decimal("0.0001")
ZERO = Decimal("0.00")
MAX_UNITS = 1_000_000
REASON_MIN, REASON_MAX = stock.REASON_MIN, stock.REASON_MAX
NOTES_MAX = 2000
EVENT = "bottling.updated"

# The categories of a TL: the vocabulary of a milling's oil (oilmill.oil_categories, domain
# review of wave F, M1). The retail sale is for the extra virgin and the virgin olive oil (Reg.
# UE 1308/2013 all. VII parte VIII, to be verified); the lampante never; the oil "in attesa di
# classificazione" only with a confirmation (a question for the ICQRF); the olive oil and the
# olive-pomace oil come from a refinery, never from a milling.
CATEGORY_EVO = oc.EVO
CATEGORY_VIRGIN = oc.VIRGIN
CATEGORY_LAMPANTE = oc.LAMPANTE
CATEGORY_PENDING = oc.PENDING
CATEGORIES = oc.LABELS  # {code: the guide's wording}
PACKAGEABLE = oc.PACKAGEABLE
NOT_PACKAGEABLE = frozenset({CATEGORY_LAMPANTE})
UNCLASSIFIED_WARNING = "tl_unclassified"  # the confirmation a TL of oil "in attesa" asks
# The SIAN origin macro-areas, "origine olive/olio per macroarea" (guida v6 §7.6 p. 55). "1" is
# Italy (the policy's default); "13" is the oil of a DOP/IGP lot, "atto a divenire" until its
# certification (§11.2 p. 104); "12" and "14" are an oil already certified (a later C9/T24).
ORIGIN_CODES = tuple(str(code) for code in range(1, 15))
ORIGIN_DOP_IGP = "13"
CERTIFIED_DOP_ORIGIN = "12"  # domain fix of wave H (A-2): a lot bottled from oil certified by its C9
CERTIFIED_ORIGINS = frozenset({"12", "13", "14"})
ORIGIN_LABELS = {
    "1": "Italia",
    "2": "paese dell'Unione Europea",
    "3": "Unione Europea",
    "4": "paese extra Unione Europea",
    "5": "miscela di oli di oliva originari dell'Unione Europea",
    "6": "combinazione stati UE e regione UE",
    "7": "miscela di oli di oliva non originari dell'Unione Europea",
    "8": "combinazione stati non dell'UE o regione extra UE",
    "9": "miscela di oli di oliva originari dell'Unione Europea e non originari dell'Unione",
    "10": "combinazione stati extra UE e UE/combinazione di regioni UE e extra UE",
    "11": "olio (extra) vergine di oliva ottenuto nell'Unione o in uno Stato membro da olive raccolte nell'Unione, "
          "in uno Stato membro o in un paese terzo",
    "12": "dop/igp (Italia)",
    "13": "atto a divenire DOP/IGP (Italia)",
    "14": "dop/igp (Estero)",
}
# the designation of a DOP/IGP lot's oil (guida v6 §11.2 p. 104), its denomination after it
CERTIFICATION_DESIGNATION = "atto a divenire DOP/IGP"
CERTIFIED_DESIGNATION = "DOP/IGP"  # domain fix A-2: a lot bottled from oil certified (origin "12")

# --- the lot format -------------------------------------------------------------------------------

LOT_TOKEN = re.compile(r"\{(yyyy|yy|n{1,8})\}")
LOT_LITERAL = re.compile(r"^[A-Z0-9\-/]*$")
LOT_MAX_LENGTH = 20  # at the policy and at the TL alike (the SIAN length is not verified: opinion §1, decision 3)
LOT_SAMPLE_YEAR = 2026


class BottlingError(DomainError):
    """A bottling operation refused: HTTP ``status``, a stable ``code``, ``extra`` data (ids,
    codes, kg and litres as strings, never a name)."""

    default_detail = "Operazione di confezionamento non consentita."


def _pk(value):
    return getattr(value, "pk", value)


def lot_format_problem(value):
    """Why ``value`` is not a valid lot format (a message), or None. The year and the
    progressive are required (a lot is unique: without the year it would repeat the next year),
    the code starts with "L" and holds only ``[A-Z0-9-/]`` besides the placeholders, at most
    20 characters once rendered (a progressive of at least 4 digits)."""
    if not isinstance(value, str) or not value.strip():
        return "Indica il formato del lotto, per esempio L{yy}-{nnnn}."
    value = value.strip()
    if len(value) > 40:
        return "Al massimo 40 caratteri."
    if not value.startswith("L"):
        return "Il lotto inizia con la lettera L."
    tokens = LOT_TOKEN.findall(value)
    literal = LOT_TOKEN.sub("", value)
    if "{" in literal or "}" in literal:
        return "Segnaposto ammessi: {yy}, {yyyy}, {n}... {nnnn}."
    if not LOT_LITERAL.match(literal):
        return "Oltre ai segnaposto solo lettere maiuscole, cifre, '-' e '/'."
    if not any(token in ("yy", "yyyy") for token in tokens):
        return "Il formato deve contenere l'anno ({yy} o {yyyy})."
    numbers = [token for token in tokens if token.startswith("n")]
    if len(numbers) != 1:
        return "Il formato deve contenere il progressivo una volta ({n} o {nnnn})."
    sample = render_lot_code(value, LOT_SAMPLE_YEAR, 10 ** max(len(numbers[0]), 4) - 1)
    if len(sample) > LOT_MAX_LENGTH:
        return f"Il lotto supera i {LOT_MAX_LENGTH} caratteri ({sample})."
    return None


def check_lot_format(value) -> str:
    problem = lot_format_problem(value)
    if problem:
        raise BottlingError(400, "invalid_lot_format", problem, errors={"lot_format": problem})
    return value.strip()


def render_lot_code(fmt, year, number) -> str:
    def replace(match):
        token = match.group(1)
        if token == "yyyy":
            return f"{year:04d}"
        if token == "yy":
            return f"{year % 100:02d}"
        return str(number).zfill(len(token)) if len(token) > 1 else str(number)

    return LOT_TOKEN.sub(replace, fmt)


def lot_key(year) -> str:
    return f"lot:{year % 100:02d}"


def _lot_floor(year) -> int:
    return BottlingRun.objects.filter(lot_year=year).aggregate(top=Max("lot_number"))["top"] or 0


def peek_lot(policy=None, *, on=None) -> dict:
    """The lot the next TL of ``on`` (default today) would get now, without allocating it:
    ``{year, number, code}`` (``code`` None while the format is invalid)."""
    from ..models import Counter

    policy = policy or AdminPolicy.get_current()
    year = (on or timezone.localdate()).year
    current = Counter.objects.filter(key=lot_key(year)).values_list("value", flat=True).first() or 0
    number = max(current, _lot_floor(year)) + 1
    code = None if lot_format_problem(policy.lot_format) else render_lot_code(policy.lot_format, year, number)
    return {"year": year, "number": number, "code": code}


# --- the policy section ---------------------------------------------------------------------------

SECTION = "bottling"
POLICY_DECIMALS = {
    # field: (decimal places, upper bound exclusive)
    "packaged_max_liters": (CENT, Decimal("1000")),
    "packaged_max_liters_catering": (CENT, Decimal("1000")),
    "bottling_density_min": (DENSITY_PLACES, Decimal("10")),
    "bottling_density_max": (DENSITY_PLACES, Decimal("10")),
}
POLICY_BOOLEANS = ("bottling_autoclose", "bottling_default_labelled")


def _decimal(value, places, field, *, upper=None):
    """A positive decimal of the API (string or number, at most ``places`` decimals), else
    BottlingError 400 ``invalid_decimal``/``invalid_quantity``."""
    if value is None or isinstance(value, bool) or value == "":
        raise BottlingError(400, "invalid_quantity", f"{field}: indica un valore maggiore di zero.", field=field)
    try:
        number = Decimal(str(value).strip().replace(",", "."))
    except (InvalidOperation, TypeError, ValueError):
        raise BottlingError(400, "invalid_quantity", f"{field}: valore non valido.", field=field) from None
    if not number.is_finite():
        raise BottlingError(400, "invalid_quantity", f"{field}: valore non valido.", field=field)
    if number != number.quantize(places):
        raise BottlingError(400, "invalid_decimal", f"{field}: al massimo {abs(places.as_tuple().exponent)} decimali.", field=field)
    if number <= 0 or (upper is not None and number >= upper):
        raise BottlingError(400, "invalid_quantity", f"{field}: valore fuori intervallo.", field=field)
    return number.quantize(places)


def policy_snapshot(policy) -> dict:
    """The section's values as JSON (decimals as strings): the audit's before and after."""
    data = {}
    for field in AdminPolicy.SECTIONS[SECTION]:
        value = getattr(policy, field)
        data[field] = str(value) if isinstance(value, Decimal) else value
    return data


def validate_policy(body, policy):
    """``(values, errors)`` of a PATCH of the section: every field its own message; a field of
    another section is an error. The lot format through ``lot_format_problem``."""
    values, errors = {}, {}
    fields = AdminPolicy.SECTIONS[SECTION]
    for key, value in body.items():
        if key not in fields:
            errors[key] = "Campo non di questa sezione."
        elif key == "lot_format":
            problem = lot_format_problem(value)
            if problem:
                errors[key] = problem
            else:
                values[key] = value.strip()
        elif key in POLICY_BOOLEANS:
            if isinstance(value, bool):
                values[key] = value
            else:
                errors[key] = "Vero o falso."
        else:
            places, upper = POLICY_DECIMALS[key]
            try:
                values[key] = _decimal(value, places, key, upper=upper)
            except BottlingError as exc:
                errors[key] = str(exc)
    merged = {field: values.get(field, getattr(policy, field)) for field in POLICY_DECIMALS}
    if "packaged_max_liters" not in errors and "packaged_max_liters_catering" not in errors:
        if merged["packaged_max_liters_catering"] < merged["packaged_max_liters"]:
            errors["packaged_max_liters_catering"] = "Il limite per la ristorazione non è inferiore a quello ordinario."
    if "bottling_density_min" not in errors and "bottling_density_max" not in errors:
        if merged["bottling_density_max"] <= merged["bottling_density_min"]:
            errors["bottling_density_max"] = "Il massimo supera il minimo."
    return values, errors


def update_policy(body, *, actor):
    """PATCH of the section: the policy row locked, only its own fields; 400 ``invalid_lot_format``
    (the lot format) or ``invalid_policy`` with ``errors``; audit ``policy.changed``."""
    if not isinstance(body, dict) or not body:
        raise BottlingError(400, "invalid_policy", "Indica almeno un campo.", errors={})
    with transaction.atomic():
        AdminPolicy.get_current()
        policy = AdminPolicy.objects.select_for_update().get(pk=1)
        values, errors = validate_policy(body, policy)
        if errors:
            code = "invalid_lot_format" if "lot_format" in errors else "invalid_policy"
            raise BottlingError(400, code, "Regole del confezionamento non valide.", errors=errors)
        before = policy_snapshot(policy)
        for field, value in values.items():
            setattr(policy, field, value)
        policy.updated_by = actor if getattr(actor, "pk", None) else None
        policy.save()
        after = policy_snapshot(policy)
        if before != after:
            audit("policy.changed", {"section": SECTION, "fields": sorted(key for key in after if after[key] != before[key])},
                  actor=actor, target=policy, before=before, after=after)
    return policy


# --- formats --------------------------------------------------------------------------------------

FORMAT_FIELDS = ("code", "name", "kind", "capacity_liters", "for_catering", "is_active", "price_list_item_code", "position",
                 # wave H (WH-E): the label data of the format, changeable also when it is in use
                 "anti_refill_closure", "environmental_label")
ENVIRONMENTAL_KEYS = ("component", "material_code", "disposal")
MIN_CAPACITY = Decimal("0.010")
FORMAT_KINDS = tuple(value for value, _label in PackagingFormat.KIND_CHOICES)


def packaged_limit(fmt, policy=None):
    """The litres a format may hold to be "packaged": the catering limit for a catering format."""
    policy = policy or AdminPolicy.get_current()
    return policy.packaged_max_liters_catering if fmt.for_catering else policy.packaged_max_liters


def is_packaged(fmt, policy=None) -> bool:
    return fmt.capacity_liters <= packaged_limit(fmt, policy)


def check_packaged(fmt, policy=None):
    limit = packaged_limit(fmt, policy)
    if fmt.capacity_liters > limit:
        raise BottlingError(400, "format_not_packaged",
                            f"Il formato {fmt.code} ({text(fmt.capacity_liters, MILLI)} L) supera il limite del confezionato ({text(limit)} L).",
                            format_id=fmt.id, capacity_liters=text(fmt.capacity_liters, MILLI), max_liters=text(limit))


def format_in_use(fmt) -> bool:
    return (BottlingOrderLine.objects.filter(format_id=_pk(fmt)).exists()
            or BottlingRunLine.objects.filter(format_id=_pk(fmt)).exists()
            or DeliveryNoteLine.objects.filter(format_id=_pk(fmt)).exists())


def formats_in_use(format_ids) -> set:
    ids = list(format_ids)
    used = set(BottlingOrderLine.objects.filter(format_id__in=ids).values_list("format_id", flat=True))
    used |= set(BottlingRunLine.objects.filter(format_id__in=ids).values_list("format_id", flat=True))
    used |= set(DeliveryNoteLine.objects.filter(format_id__in=ids).values_list("format_id", flat=True))
    return used


def _format_values(data, *, creating):
    """The fields of a format body (only those given on a PATCH), validated."""
    if not isinstance(data, dict):
        raise BottlingError(400, "invalid_format", "Corpo non valido.")
    unknown = sorted(set(data) - set(FORMAT_FIELDS))
    if unknown:
        raise BottlingError(400, "invalid_format", f"Campi non ammessi: {', '.join(unknown)}.", fields=unknown)
    values = {}
    if creating:
        for field in ("code", "name", "kind", "capacity_liters"):
            if data.get(field) in (None, ""):
                raise BottlingError(400, "invalid_format", f"{field}: obbligatorio.", field=field)
    if "code" in data:
        code = data["code"].strip().upper() if isinstance(data["code"], str) else ""
        if not code or len(code) > 16 or not re.match(r"^[A-Z0-9_\-]+$", code):
            raise BottlingError(400, "invalid_format", "Codice: da 1 a 16 lettere maiuscole, cifre, '-' o '_'.", field="code")
        values["code"] = code
    if "name" in data:
        name = data["name"].strip() if isinstance(data["name"], str) else ""
        if not name or len(name) > 80:
            raise BottlingError(400, "invalid_format", "Nome: da 1 a 80 caratteri.", field="name")
        values["name"] = name
    if "kind" in data:
        if data["kind"] not in FORMAT_KINDS:
            raise BottlingError(400, "invalid_format", f"Tipo: {', '.join(FORMAT_KINDS)}.", field="kind")
        values["kind"] = data["kind"]
    if "capacity_liters" in data:
        capacity = _decimal(data["capacity_liters"], MILLI, "capacity_liters", upper=Decimal("1000"))
        if capacity < MIN_CAPACITY:  # one unit would be 0.00 L: a TL of it would have no litres
            raise BottlingError(400, "invalid_quantity", "capacity_liters: almeno 0,01 L.", field="capacity_liters")
        values["capacity_liters"] = capacity
    for field in ("for_catering", "is_active", "anti_refill_closure"):
        if field in data:
            if not isinstance(data[field], bool):
                raise BottlingError(400, "invalid_format", f"{field}: vero o falso.", field=field)
            values[field] = data[field]
    if "environmental_label" in data:
        values["environmental_label"] = _environmental_label(data["environmental_label"])
    if "price_list_item_code" in data:
        item = data["price_list_item_code"]
        item = item.strip() if isinstance(item, str) else None
        if item is None or len(item) > 32:
            raise BottlingError(400, "invalid_format", "Voce del listino: al massimo 32 caratteri.", field="price_list_item_code")
        values["price_list_item_code"] = item
    if "position" in data:
        position = data["position"]
        if isinstance(position, bool) or not isinstance(position, int) or not 0 <= position <= 32767:
            raise BottlingError(400, "invalid_format", "Posizione: un intero da 0 a 32767.", field="position")
        values["position"] = position
    return values


def _environmental_label(value) -> list:
    """The environmental label of a format (wave H, WH-E; D.Lgs. 152/2006 art. 219 c. 5): a list of
    ``{component, material_code, disposal}`` (texts, at most 20 rows of 120 characters), entered by
    the user (the codes of decision 97/129/CE are never seeded)."""
    if not isinstance(value, list) or len(value) > 20:
        raise BottlingError(400, "invalid_format", "Etichetta ambientale: un elenco di componenti.", field="environmental_label")
    rows = []
    for index, row in enumerate(value):
        if not isinstance(row, dict) or set(row) - set(ENVIRONMENTAL_KEYS):
            raise BottlingError(400, "invalid_format", "Componente: component, material_code, disposal.", field="environmental_label",
                                index=index)
        clean = {}
        for key in ENVIRONMENTAL_KEYS:
            item = row.get(key, "")
            if not isinstance(item, str) or len(item.strip()) > 120:
                raise BottlingError(400, "invalid_format", f"{key}: un testo di al massimo 120 caratteri.", field="environmental_label",
                                    index=index)
            clean[key] = item.strip()
        if not clean["component"] or not clean["material_code"]:
            raise BottlingError(400, "invalid_format", "Ogni componente ha il nome e il codice del materiale.",
                                field="environmental_label", index=index)
        rows.append(clean)
    return rows


def _format_snapshot(fmt) -> dict:
    return {"format_id": fmt.id, "code": fmt.code, "kind": fmt.kind, "capacity_liters": text(fmt.capacity_liters, MILLI),
            "for_catering": fmt.for_catering, "is_active": fmt.is_active, "position": fmt.position,
            "price_list_item_code": fmt.price_list_item_code, "anti_refill_closure": fmt.anti_refill_closure,
            "environmental_components": len(fmt.environmental_label or [])}


def create_format(data, *, actor):
    """A new catalogue format (ADMINS): 400 ``invalid_format``, ``format_not_packaged`` (beyond
    the policy's limit), ``code_taken``. Audit ``packaging_format.created``."""
    values = _format_values(data, creating=True)
    with transaction.atomic():
        fmt = PackagingFormat(**values)
        check_packaged(fmt)
        if PackagingFormat.objects.filter(code=fmt.code).exists():
            raise BottlingError(400, "code_taken", f"Esiste già un formato {fmt.code}.", field="code")
        try:
            with transaction.atomic():
                fmt.save()
        except IntegrityError:
            raise BottlingError(400, "code_taken", f"Esiste già un formato {fmt.code}.", field="code") from None
        snapshot = _format_snapshot(fmt)
        audit("packaging_format.created", snapshot, actor=actor, target=fmt, after=snapshot)
        staff_alerts.publish(EVENT, format_id=fmt.id)
    return fmt


def update_format(format_id, data, *, actor):
    """A PATCH of a format (ADMINS). A format in use keeps its capacity, kind and catering use
    (409 ``format_in_use``): the litres of its lines depend on them; it is deactivated instead.
    Audit ``packaging_format.updated``."""
    values = _format_values(data, creating=False)
    with transaction.atomic():
        fmt = PackagingFormat.objects.select_for_update().filter(pk=format_id).first()
        if fmt is None:
            raise BottlingError(404, "not_found", "Formato non trovato.")
        before = _format_snapshot(fmt)
        changed = {field: value for field, value in values.items() if getattr(fmt, field) != value}
        frozen = sorted(field for field in ("capacity_liters", "kind", "for_catering", "code") if field in changed)
        if frozen and format_in_use(fmt):
            raise BottlingError(409, "format_in_use", "Il formato è già usato: si può solo disattivare o rinominare.",
                                format_id=fmt.id, fields=frozen)
        for field, value in changed.items():
            setattr(fmt, field, value)
        if {"capacity_liters", "for_catering"} & set(changed):
            check_packaged(fmt)
        if "code" in changed and PackagingFormat.objects.filter(code=fmt.code).exclude(pk=fmt.pk).exists():
            raise BottlingError(400, "code_taken", f"Esiste già un formato {fmt.code}.", field="code")
        if changed:
            fmt.save()
            after = _format_snapshot(fmt)
            audit("packaging_format.updated", {**after, "fields": sorted(changed)}, actor=actor, target=fmt, before=before,
                  after=after)
            staff_alerts.publish(EVENT, format_id=fmt.id)
    return fmt


def delete_format(format_id, *, actor):
    """DELETE of a format never used (ADMINS); 409 ``format_in_use`` otherwise. Audit
    ``packaging_format.deleted``."""
    with transaction.atomic():
        fmt = PackagingFormat.objects.select_for_update().filter(pk=format_id).first()
        if fmt is None:
            raise BottlingError(404, "not_found", "Formato non trovato.")
        if format_in_use(fmt):
            raise BottlingError(409, "format_in_use", "Il formato è già usato: disattivalo invece di eliminarlo.", format_id=fmt.id)
        snapshot = _format_snapshot(fmt)
        fmt.delete()
        audit("packaging_format.deleted", snapshot, actor=actor, before=snapshot)
        staff_alerts.publish(EVENT, format_id=snapshot["format_id"])


# --- lines of a request or a TL -------------------------------------------------------------------


def positive_int(value, field, *, index=None):
    if isinstance(value, bool):
        value = None
    if isinstance(value, str) and value.strip().isdigit():
        value = int(value.strip())
    if not isinstance(value, int) or value <= 0 or value > MAX_UNITS:
        extra = {"field": field} if index is None else {"field": field, "index": index}
        raise BottlingError(400, "invalid_quantity", f"{field}: un intero maggiore di zero.", **extra)
    return value


def _format_lines(raw, *, quantity_field, policy):
    """``[(format, quantity)]`` of a request's or a TL's lines: formats active and packaged,
    each once. 400 ``lines_required``, ``invalid_format``, ``format_inactive``,
    ``format_not_packaged``, ``duplicate_format``, ``invalid_quantity``."""
    if not isinstance(raw, list) or not raw:
        raise BottlingError(400, "lines_required", "Indica almeno un formato con la sua quantità.")
    ids = []
    for index, line in enumerate(raw):
        if not isinstance(line, dict):
            raise BottlingError(400, "invalid_format", "Riga non valida.", index=index)
        format_id = as_id(line.get("format_id"))
        if format_id is None:
            raise BottlingError(400, "invalid_format", "Formato non valido.", index=index)
        ids.append(format_id)
    if len(set(ids)) != len(ids):
        raise BottlingError(400, "duplicate_format", "Ogni formato una sola volta.")
    formats = PackagingFormat.objects.in_bulk(ids)
    lines = []
    for index, (format_id, line) in enumerate(zip(ids, raw, strict=True)):
        fmt = formats.get(format_id)
        if fmt is None:
            raise BottlingError(400, "invalid_format", "Formato non trovato.", index=index, format_id=format_id)
        if not fmt.is_active:
            raise BottlingError(400, "format_inactive", f"Il formato {fmt.code} non è più in uso.", index=index, format_id=fmt.id)
        check_packaged(fmt, policy)
        lines.append((fmt, positive_int(line.get(quantity_field), quantity_field, index=index)))
    return lines


def line_liters(fmt, units) -> Decimal:
    """The litres of ``units`` of ``fmt``: units × capacity, 2 decimals (never kg / density)."""
    return quantize(Decimal(units) * fmt.capacity_liters)


def delivery_liters(item, units) -> Decimal:
    """The litres of a DDT line of ``units`` of a lot's format (``item`` of ``lot_balance``): the
    litres of every unit given back so far, this line's included, less those already in issued
    DDTs. For a capacity of 2 decimals it is units × capacity; for 3 (0.375 L) the rounding never
    makes the T9 exceed the TL: when the last unit leaves, Σ T9 = the TL line's litres."""
    return max(line_liters(item["format"], item["delivered_units"] + units) - item["delivered_liters"], ZERO)


# --- requests -------------------------------------------------------------------------------------


def customer_of(customer):
    if isinstance(customer, Customer):
        return customer
    customer = as_id(customer)
    found = Customer.objects.filter(pk=customer).first() if customer else None
    if found is None:
        raise BottlingError(400, "invalid_customer", "Cliente non trovato.")
    return found


def _tank(tank_id, field="tank_id"):
    tank_id = as_id(tank_id)
    tank = StorageTank.objects.filter(pk=tank_id).first() if tank_id else None
    if tank is None:
        raise BottlingError(400, "invalid_tank", "Botte non trovata.", field=field)
    return tank


def _clean_notes(value):
    return value.strip()[:NOTES_MAX] if isinstance(value, str) else ""


def stock_warnings(customer, tank=None) -> list:
    """``no_stock`` (informative) when the customer has no oil in the deposit (in ``tank`` when
    given): the stock is checked again at the TL."""
    available = stock.balance(tank, owner=customer) if tank is not None else stock.balance(owner=customer)
    if available > 0:
        return []
    warning = {"code": "no_stock", "severity": "info", "available_kg": text(max(available, ZERO))}
    if tank is not None:
        warning["tank_id"] = tank.id
    return [warning]


def _order_audit(order, lines) -> dict:
    return {
        "order_id": order.id,
        "customer_number": order.customer.customer_number,
        "lines": [{"format_id": fmt.id, "format_code": fmt.code, "quantity": quantity} for fmt, quantity in lines],
        "expected_liters": text(sum((line_liters(fmt, quantity) for fmt, quantity in lines), ZERO)),
        "preferred_tank_id": order.preferred_tank_id,
    }


def create_order(*, customer, lines, preferred_tank_id=None, notes="", actor):
    """A bottling request of ``customer``'s deposit: ``(order, warnings)``. Lines
    ``[{format_id, quantity}]``. Audit ``bottling.order_created``."""
    customer = customer_of(customer)
    policy = AdminPolicy.get_current()
    parsed = _format_lines(lines, quantity_field="quantity", policy=policy)
    tank = _tank(preferred_tank_id, "preferred_tank_id") if preferred_tank_id else None
    with transaction.atomic():
        order = BottlingOrder.objects.create(
            customer=customer, campaign=Campaign.current(), preferred_tank=tank, notes=_clean_notes(notes),
            requested_by=actor if getattr(actor, "pk", None) else None,
        )
        BottlingOrderLine.objects.bulk_create([BottlingOrderLine(order=order, format=fmt, quantity=quantity) for fmt, quantity in parsed])
        audit("bottling.order_created", _order_audit(order, parsed), actor=actor, target=order)
        staff_alerts.publish(EVENT, order_id=order.id)
    return order, stock_warnings(customer, tank)


def _lock_order(order_id):
    order = BottlingOrder.objects.select_for_update(of=("self",)).select_related("customer").filter(pk=order_id).first()
    if order is None:
        raise BottlingError(404, "not_found", "Richiesta non trovata.")
    return order


def _require_open(order):
    if order.status != BottlingOrder.STATUS_OPEN:
        raise BottlingError(409, "order_closed", "La richiesta non è aperta.", order_id=order.id, current_status=order.status)


def update_order(order_id, data, *, actor):
    """PATCH of an open request: ``lines`` (all of them, only without TL: 409
    ``order_has_runs``), ``preferred_tank_id`` (null: none), ``notes``. ``(order, warnings)``;
    audit ``bottling.order_updated`` with the lines before and after (the undo of the UI)."""
    if not isinstance(data, dict) or not data:
        raise BottlingError(400, "invalid_order", "Indica cosa cambiare.")
    unknown = sorted(set(data) - {"lines", "preferred_tank_id", "notes"})
    if unknown:
        raise BottlingError(400, "invalid_order", f"Campi non modificabili: {', '.join(unknown)}.", fields=unknown)
    policy = AdminPolicy.get_current()
    parsed = _format_lines(data["lines"], quantity_field="quantity", policy=policy) if "lines" in data else None
    tank = None
    if data.get("preferred_tank_id") not in (None, ""):
        tank = _tank(data["preferred_tank_id"], "preferred_tank_id")
    with transaction.atomic():
        # 7. the new preferred tank: the request references it (its key checked at the commit)
        stock.lock_tanks(tank)
        order = _lock_order(order_id)  # 11
        _require_open(order)
        current = [(line.format, line.quantity) for line in order.lines.select_related("format").order_by("id")]
        before = _order_audit(order, current)
        if parsed is not None:
            if order.runs.exists():
                raise BottlingError(409, "order_has_runs", "La richiesta ha già un confezionamento: le righe non cambiano.",
                                    order_id=order.id)
            order.lines.all().delete()
            BottlingOrderLine.objects.bulk_create([BottlingOrderLine(order=order, format=fmt, quantity=quantity) for fmt, quantity in parsed])
        if "preferred_tank_id" in data:
            order.preferred_tank = tank
        if "notes" in data:
            order.notes = _clean_notes(data["notes"])
        order.save()
        after = _order_audit(order, parsed if parsed is not None else current)
        audit("bottling.order_updated", {**after, "fields": sorted(data)}, actor=actor, target=order, before=before, after=after)
        staff_alerts.publish(EVENT, order_id=order.id)
    return order, stock_warnings(order.customer, order.preferred_tank)


def cancel_order(order_id, *, reason, actor):
    """Cancel an open request without live TL (409 ``order_has_runs``), with a reason (10 to 200
    characters). Audit ``bottling.order_cancelled``."""
    reason = stock.clean_reason(reason)
    with transaction.atomic():
        order = _lock_order(order_id)
        _require_open(order)
        if order.runs.filter(reversed_at__isnull=True).exists():
            raise BottlingError(409, "order_has_runs", "La richiesta ha confezionamenti non stornati.", order_id=order.id)
        order.status = BottlingOrder.STATUS_CANCELLED
        order.cancel_reason = reason
        order.closed_at = timezone.now()
        order.closed_by = actor if getattr(actor, "pk", None) else None
        order.save(update_fields=["status", "cancel_reason", "closed_at", "closed_by"])
        audit("bottling.order_cancelled", {"order_id": order.id, "customer_number": order.customer.customer_number,
                                           "reason": reason}, actor=actor, target=order)
        staff_alerts.publish(EVENT, order_id=order.id)
    return order


# --- balances of the lots -------------------------------------------------------------------------


def delivered(run_ids) -> dict:
    """``{run_id: {format_id: (units, liters)}}`` of the lines of issued DDTs, one query."""
    rows = (
        DeliveryNoteLine.objects.filter(run_id__in=list(run_ids), note__status=DeliveryNote.STATUS_ISSUED,
                                        kind=DeliveryNoteLine.KIND_PACKAGED)
        .order_by().values("run_id", "format_id").annotate(units=Sum("units"), liters=Sum("liters"))
    )
    result = {}
    for row in rows:
        result.setdefault(row["run_id"], {})[row["format_id"]] = (row["units"] or 0, quantize(row["liters"] or 0))
    return result


def lot_balance(run, delivered_lines=None, warehouse=None) -> dict:
    """The balance of a lot: ``{lines: [{format, units, liters, delivered_units, available_units}],
    delivered_liters, residual_liters, zero}`` (``run.lines`` prefetched with their format; the
    T9 litres are the litres of its issued DDT lines). Wave H (WH-E): a lot of the mill (no owner)
    has its units in the finished-goods warehouse: ``available_units`` is its stock there per format
    (``warehouse``: ``{format_id: units}``, the returns in quarantine included), the residual litres
    those units' litres."""
    if delivered_lines is None:
        delivered_lines = delivered([run.id]).get(run.id, {})
    mill = run.owner_id is None
    if mill and warehouse is None:
        from . import finished_goods

        warehouse = finished_goods.stock_by_format(run.id, include_quarantine=True)
    lines, delivered_total, residual_mill = [], ZERO, ZERO
    for line in run.lines.all():
        units, line_l = delivered_lines.get(line.format_id, (0, ZERO))
        delivered_total += line_l
        free = max(warehouse.get(line.format_id, 0), 0) if mill else max(line.units - units, 0)
        residual_mill += line_liters(line.format, free) if mill else ZERO
        lines.append({"line": line, "format": line.format, "units": line.units, "liters": line.liters,
                      "delivered_units": units, "delivered_liters": line_l, "available_units": free})
    residual = quantize(residual_mill) if mill else quantize(run.liters_obtained - delivered_total)
    zero = all(item["available_units"] == 0 for item in lines) and residual <= 0
    return {"lines": lines, "delivered_liters": quantize(delivered_total), "residual_liters": residual, "zero": zero}


def balances(runs) -> dict:
    """``{run_id: lot_balance}`` of many runs (their lines prefetched), one query (two with lots of
    the mill: their warehouse)."""
    runs = list(runs)
    done = delivered([run.id for run in runs])
    mill_ids = [run.id for run in runs if run.owner_id is None]
    warehouse = {}
    if mill_ids:
        from . import finished_goods

        for run_id, stock_units in finished_goods.stocks(mill_ids).items():
            merged = dict(stock_units["available"])
            for format_id, units in stock_units["quarantine"].items():
                merged[format_id] = merged.get(format_id, 0) + units
            warehouse[run_id] = merged
    return {run.id: lot_balance(run, done.get(run.id, {}), warehouse.get(run.id, {}) if run.owner_id is None else None)
            for run in runs}


def _live_runs(order):
    return list(order.runs.filter(reversed_at__isnull=True).prefetch_related("lines__format").order_by("id"))


def residual_lots(order) -> list:
    """The live lots of ``order`` with a balance: ``[{run_id, lot_code, residual_liters,
    units_by_format}]`` (the 409 ``liters_mismatch``)."""
    runs = _live_runs(order)
    computed = balances(runs)
    lots = []
    for run in runs:
        balance = computed[run.id]
        if not balance["zero"]:
            lots.append({
                "run_id": run.id,
                "lot_code": run.lot_code,
                "residual_liters": text(balance["residual_liters"]),
                "units_by_format": {item["format"].code: item["available_units"] for item in balance["lines"] if item["available_units"]},
            })
    return lots


def _close(order, *, actor, auto):
    order.status = BottlingOrder.STATUS_CLOSED
    order.closed_at = timezone.now()
    order.closed_by = actor if getattr(actor, "pk", None) else None
    order.save(update_fields=["status", "closed_at", "closed_by"])
    audit("bottling.order_closed", {"order_id": order.id, "customer_number": order.customer.customer_number, "auto": auto,
                                    "lots": [run.lot_code for run in _live_runs(order)]}, actor=actor, target=order)
    staff_alerts.publish(EVENT, order_id=order.id)


def close_order(order_id, *, actor):
    """Close an open request whose live lots are all at zero: 409 ``liters_mismatch {lots}``
    with a balance, ``order_without_runs`` without a live lot (cancel it instead). Audit
    ``bottling.order_closed``."""
    with transaction.atomic():
        order = _lock_order(order_id)
        _require_open(order)
        if not order.runs.filter(reversed_at__isnull=True).exists():
            raise BottlingError(409, "order_without_runs", "La richiesta non ha confezionamenti: annullala.", order_id=order.id)
        lots = residual_lots(order)
        if lots:
            raise BottlingError(409, "liters_mismatch", "Alcuni lotti non sono stati restituiti per intero.", order_id=order.id, lots=lots)
        _close(order, actor=actor, auto=False)
    return order


def autoclose(order_ids, *, actor) -> list:
    """With ``bottling_autoclose``: close the open requests of ``order_ids`` whose live lots are
    all at zero (after a DDT, in its transaction, the requests already locked). The ids closed."""
    if not AdminPolicy.get_current().bottling_autoclose:
        return []
    closed = []
    for order in BottlingOrder.objects.select_related("customer").filter(pk__in=list(order_ids), status=BottlingOrder.STATUS_OPEN).order_by("id"):
        if order.runs.filter(reversed_at__isnull=True).exists() and not residual_lots(order):
            _close(order, actor=actor, auto=True)
            closed.append(order.id)
    return closed


def reopen(order_ids, *, actor, note_id) -> list:
    """Reopen the closed requests of ``order_ids`` (a DDT voided: its lots have a balance again).
    Audit ``bottling.order_reopened``. The ids reopened."""
    reopened = []
    for order in BottlingOrder.objects.select_related("customer").filter(pk__in=list(order_ids), status=BottlingOrder.STATUS_CLOSED).order_by("id"):
        order.status = BottlingOrder.STATUS_OPEN
        order.closed_at = None
        order.closed_by = None
        order.save(update_fields=["status", "closed_at", "closed_by"])
        audit("bottling.order_reopened", {"order_id": order.id, "customer_number": order.customer.customer_number, "note_id": note_id},
              actor=actor, target=order)
        staff_alerts.publish(EVENT, order_id=order.id)
        reopened.append(order.id)
    return reopened


def lock_orders(order_ids) -> dict:
    ids = sorted({order_id for order_id in order_ids if order_id is not None})
    return {order.id: order for order in BottlingOrder.objects.select_for_update().filter(pk__in=ids).order_by("id")}


def lock_for_ddt(run_ids, *, tank_ids=()) -> list:
    """The locks a DDT takes before its lots (§1.4, as the TL and its reversal): the tanks of the
    lots ``run_ids`` and ``tank_ids`` (those of its bulk withdrawals) by id (7), then the requests
    of the lots (11). The SIAN lines the DDT writes (a revision of a TL2 or of a T6 already sent)
    reference those tanks, and their keys are checked at the commit: holding the requests without
    the tanks it would deadlock with a TL or a reversal, which hold a tank and wait for a request.
    The ids of the requests, sorted (a lot never changes request nor tank)."""
    ids = sorted({run_id for run_id in run_ids if run_id is not None})
    rows = list(BottlingRun.objects.filter(pk__in=ids).values_list("order_id", "tank_id"))
    stock.lock_tanks(*(tank_id for _order, tank_id in rows), *tank_ids)
    return sorted(lock_orders(order_id for order_id, _tank in rows))


# --- the TL ---------------------------------------------------------------------------------------


def parse_category(value) -> tuple:
    """``(category, warnings)`` of a TL: the code of ``oilmill.oil_categories`` (an old name reads
    as its code). 400 ``category_required``; 409 ``category_not_packageable`` (lampante, not
    overridable), ``category_not_from_milling`` (olive oil, olive-pomace oil, an unknown name).
    ``pending`` gives the warning ``tl_unclassified``, which the TL asks to confirm
    (``unclassified_confirmation``)."""
    raw = value.strip() if isinstance(value, str) else ""
    if not raw:
        raise BottlingError(400, "category_required", "Indica la categoria dell'olio confezionato.", field="category")
    category = oc.normalize(raw)
    if category in NOT_PACKAGEABLE:
        raise BottlingError(409, "category_not_packageable", "L'olio lampante non si confeziona per la vendita al dettaglio.",
                            category=category, field="category")
    if not oc.is_known(category):
        raise BottlingError(409, "category_not_from_milling",
                            "Categoria non di una molitura: extravergine, vergine o in attesa di classificazione.",
                            category=raw[:32], categories=sorted(PACKAGEABLE | {CATEGORY_PENDING}), field="category")
    if category == CATEGORY_PENDING:
        return category, [{"code": UNCLASSIFIED_WARNING, "severity": "warning", "category": category}]
    return category, []


def unclassified_confirmation(warnings, acknowledge) -> None:
    """409 ``confirmation_required {warnings}`` for a TL of oil "in attesa di classificazione"
    until ``acknowledge`` names ``tl_unclassified`` (domain review of wave F, M5: whether such a
    TL is admitted is a question for the ICQRF)."""
    pending = [warning for warning in warnings if warning["code"] == UNCLASSIFIED_WARNING]
    if pending and UNCLASSIFIED_WARNING not in set(acknowledge or ()):
        raise BottlingError(409, "confirmation_required",
                            "Olio in attesa di classificazione: conferma per confezionarlo (domanda aperta all'ICQRF).",
                            warnings=pending)


HARVEST = re.compile(r"^(\d{4})/(\d{4})$")


def _harvest(value):
    value = value.strip() if isinstance(value, str) else ""
    if not value:
        return ""
    match = HARVEST.match(value)
    if not match or int(match.group(2)) != int(match.group(1)) + 1:
        raise BottlingError(400, "invalid_harvest_campaign", "Campagna di raccolta: AAAA/AAAA, per esempio 2026/2027.",
                            field="harvest_campaign")
    return value


def _origin_given(value) -> str:
    """The origin of the body ("" when absent): a SIAN macro-area "1"-"14", else 400."""
    if value in (None, ""):
        return ""
    value = str(value).strip()
    if value not in ORIGIN_CODES:
        raise BottlingError(400, "invalid_origin_code", "Origine: la macro-area SIAN da 1 a 14.", field="origin_code")
    return value


def lot_origin(given, policy, *, certified) -> str:
    """The origin of a lot (guida v6 §7.6 p. 55, §11.2 p. 104): a DOP/IGP lot is "13" (atto a
    divenire DOP/IGP), never the policy's default; another lot the origin given or the policy's
    default ("1", Italy), never a DOP/IGP one (400 ``invalid_origin_code``)."""
    if certified:
        if given and given != ORIGIN_DOP_IGP:
            raise BottlingError(400, "invalid_origin_code", "Un lotto DOP/IGP ha l'origine 13, atto a divenire DOP/IGP.",
                                field="origin_code", expected=ORIGIN_DOP_IGP)
        return ORIGIN_DOP_IGP
    if given in CERTIFIED_ORIGINS:
        raise BottlingError(400, "invalid_origin_code", "Le origini DOP/IGP (12, 13, 14) sono di un lotto DOP/IGP.",
                            field="origin_code")
    return given or policy.sian_default_origin_code or "1"


def _best_before(value, performed_on):
    if value in (None, ""):
        return None
    if isinstance(value, date) and not isinstance(value, datetime):
        day = value
    else:
        try:
            day = date.fromisoformat(str(value).strip())
        except ValueError:
            raise BottlingError(400, "invalid_best_before", "Termine minimo di conservazione: una data AAAA-MM-GG.",
                                field="best_before") from None
    if day < performed_on:
        # wave H (WH-E, §4.4): a TMC before the bottling day
        raise BottlingError(400, "tmc_before_bottling", "Il termine minimo di conservazione non può precedere il confezionamento.",
                            field="best_before", not_before=performed_on.isoformat())
    if day == performed_on:
        raise BottlingError(400, "invalid_best_before", "Il termine minimo di conservazione segue il confezionamento.",
                            field="best_before")
    return day


def lot_provenance(tank) -> tuple:
    """``(is_organic, certification, certification_name, warnings)`` of a lot from ``tank``: the
    provenance of the oil in the tank (F2, the B5 mixes included); with oil of mixed provenance
    never BIO or DOP/IGP (domain opinion §1, decision 5), and the warning ``tank_mixed_origin``."""
    origins, mixes = stock.tank_provenance([tank.id])
    present = origins.get(tank.id) or []
    if len(present) > 1 or mixes.get(tank.id) is not None:
        return False, "", "", [{"code": "tank_mixed_origin", "severity": "warning", "tank_id": tank.id}]
    if len(present) == 1:
        certification = present[0]["certification"] or ""
        name = (present[0]["certification_name"] or "").strip() if certification else ""
        return bool(present[0]["is_organic"]), certification, name, []
    return False, "", "", []


def density_warnings(density, policy) -> list:
    if policy.bottling_density_min <= density <= policy.bottling_density_max:
        return []
    return [{"code": "density_out_of_range", "severity": "warning", "density": text(density, DENSITY_PLACES),
             "min": text(policy.bottling_density_min, DENSITY_PLACES), "max": text(policy.bottling_density_max, DENSITY_PLACES)}]


def run_snapshot(run, lines=None) -> dict:
    return {
        "run_id": run.id,
        "order_id": run.order_id,
        "lot_code": run.lot_code,
        "lot_year": run.lot_year,
        "lot_number": run.lot_number,
        # wave H (H0-11): a lot of the mill has no owner
        "customer_number": run.owner.customer_number if run.owner_id else None,
        "mill_lot": run.owner_id is None,
        "cold_extraction": run.cold_extraction,
        "first_cold_pressing": run.first_cold_pressing,
        "tank_id": run.tank_id,
        "tank_code": run.tank.code,
        "movement_id": run.tank_movement_id,
        "performed_on": run.performed_on.isoformat(),
        "bulk_kg": text(run.bulk_kg),
        "liters_obtained": text(run.liters_obtained),
        "density_implied": text(run.density_implied, DENSITY_PLACES),
        "category": run.category,
        "labelled": run.labelled,
        "is_organic": run.is_organic,
        "certification": run.certification,
        "certification_name": run.certification_name,
        "origin_code": run.origin_code,
        "labelled_at": timezone.localtime(run.labelled_at).isoformat() if run.labelled_at else None,
        "lines": [{"format_code": line.format.code, "units": line.units, "liters": text(line.liters)}
                  for line in (lines if lines is not None else run.lines.select_related("format"))],
    }


def record_run(order_id, *, tank_id, bulk_kg, lines, performed_at=None, category=None, labelled=None, best_before=None,
               harvest_campaign="", origin_code=None, notes="", reason="", acknowledge=(), actor):
    """A TL of the request ``order_id`` (§8.3, domain opinion §1): ``(run, warnings)`` (``_record_lot``)."""
    return _record_lot(order_id, tank_id=tank_id, bulk_kg=bulk_kg, lines=lines, performed_at=performed_at, category=category,
                       labelled=labelled, best_before=best_before, harvest_campaign=harvest_campaign, origin_code=origin_code,
                       notes=notes, reason=reason, acknowledge=acknowledge, actor=actor)


def record_mill_run(*, tank_id, bulk_kg, lines, performed_at=None, category=None, labelled=None, best_before=None,
                    harvest_campaign="", origin_code=None, notes="", reason="", acknowledge=(), actor):
    """Wave H (WH-E, H0-11; guida v6 §8.11.6): a lot of the mill's own oil, L (labelled) or L1, from the
    mill's stock in the tank (``owner`` null, no request): the rules of the TL (``_record_lot``), the
    stock of the mill (409 ``stock_negative``), then its units into the finished-goods warehouse
    (``finished_goods.record_production``). ``(run, warnings)``."""
    return _record_lot(None, tank_id=tank_id, bulk_kg=bulk_kg, lines=lines, performed_at=performed_at, category=category,
                       labelled=labelled, best_before=best_before, harvest_campaign=harvest_campaign, origin_code=origin_code,
                       notes=notes, reason=reason, acknowledge=acknowledge, actor=actor)


def _record_lot(order_id, *, tank_id, bulk_kg, lines, performed_at=None, category=None, labelled=None, best_before=None,
                harvest_campaign="", origin_code=None, notes="", reason="", acknowledge=(), actor):
    """A TL of the request ``order_id``, or (``order_id`` None) an L/L1 of the mill: ``(run, warnings)``.

    ``performed_at``: None (now), a local day or an aware datetime, through
    ``stock.registration_moment`` (never in the future; past the SIAN term ``reason`` is
    required, 400 ``late_reason_required``, and ``late_registration`` warns). Under lock: the
    tank, the request (409 ``order_closed``), then the stock movement ``bottling_unload`` (409
    ``stock_negative``) and the lot number (the counter, last); everything rolls back together.
    409 ``tank_retired``; 400 ``category_required``, ``invalid_tank``, ``invalid_quantity`` (no
    litres), ``invalid_origin_code``...; 409 ``category_not_packageable``,
    ``category_not_from_milling``, ``confirmation_required`` (``pending`` without
    ``acknowledge: ["tl_unclassified"]``), ``tl1_not_allowed_dop`` (a TL1 of a DOP/IGP lot).
    Warnings: ``density_out_of_range``, ``tank_mixed_origin``, ``tl_unclassified``,
    ``late_registration``, ``tmc_long`` (wave H: a TMC beyond the policy's ``tmc_warning_months``) and
    those of the movement. Wave H (WH-E): the lot keeps the "a freddo" of the tank before its unload
    (``cold_extraction``, ``first_cold_pressing``)."""
    policy = AdminPolicy.get_current()
    kg = stock.parse_quantity(bulk_kg, "bulk_kg")
    parsed = _format_lines(lines, quantity_field="units", policy=policy)
    category, warnings = parse_category(category)
    if labelled is None:
        labelled = policy.bottling_default_labelled
    if not isinstance(labelled, bool):
        raise BottlingError(400, "invalid_labelled", "labelled: vero (TL) o falso (TL1).", field="labelled")
    moment, reason, late = stock.registration_moment(performed_at, reason, operation="bottling")
    performed_on = timezone.localtime(moment).date()
    best_before = _best_before(best_before, performed_on)
    harvest_campaign = _harvest(harvest_campaign)
    origin_given = _origin_given(origin_code)
    tank = _tank(tank_id)
    line_values = [(fmt, units, line_liters(fmt, units)) for fmt, units in parsed]
    for index, (fmt, _units, value) in enumerate(line_values):
        if value <= 0:  # a format of less than 0.005 L (a capacity of before the 0.01 L minimum)
            raise BottlingError(400, "invalid_quantity", f"Le confezioni del formato {fmt.code} non danno litri.", field="lines",
                                index=index, format_id=fmt.id)
    total = sum((value for _fmt, _units, value in line_values), ZERO)
    if total <= 0:
        raise BottlingError(400, "invalid_quantity", "Le confezioni non danno litri.", field="lines")
    density = (kg / total).quantize(DENSITY_PLACES, rounding=ROUND_HALF_UP)
    if density >= 10:  # the column holds 9.9999: kg and litres that cannot both be right
        raise BottlingError(400, "invalid_quantity", "Kg e confezioni non sono compatibili.", field="bulk_kg")
    lot_check = lot_format_problem(policy.lot_format)
    if lot_check:
        raise BottlingError(409, "invalid_lot_format", f"Formato del lotto non valido nelle regole: {lot_check}")
    unclassified_confirmation(warnings, acknowledge)

    with transaction.atomic():
        # 7. the tank
        tank = stock.lock_tanks(tank.id)[tank.id]
        if tank.retired_at is not None:
            raise BottlingError(409, "tank_retired", f"La botte {tank.code} è ritirata.", tank_id=tank.id)
        # 11. the request (none for a lot of the mill)
        if order_id is not None:
            order = _lock_order(order_id)
            _require_open(order)
            customer = order.customer
        else:
            order = customer = None
        is_organic, certification, certification_name, origin_warnings = lot_provenance(tank)
        if certification and not labelled:
            # TL1 and TL2 are not for the DOP/IGP oils (guida v6 §11.2 p. 105)
            raise BottlingError(409, "tl1_not_allowed_dop",
                                "Un olio DOP/IGP non si confeziona senza etichetta (TL1): registra il TL con l'etichettatura.",
                                tank_id=tank.id, certification=certification)
        origin_code = lot_origin(origin_given, policy, certified=bool(certification))
        if certification:
            # the domain fix of wave H (A-2): the oil certified by its C9 after the tank's last load is
            # "12", DOP/IGP (guida v6 §11.2 p. 104, §8.11.5 p. 70); the SIAN lines read it again
            # (services.sian.sources.run_provenance)
            from .sian.certifications import certification_at

            if certification_at(tank.id, moment, certification=certification, name=certification_name) is not None:
                origin_code = CERTIFIED_DOP_ORIGIN
        # 13. the counter: the lot code goes on the movement (its reference in the deposit
        # statement); the movement only writes rows under the tank lock already held, and a
        # refusal (stock_negative) rolls the number back with everything else
        year = performed_on.year
        number = numbering.allocate(lot_key(year), floor=_lot_floor(year))
        code = render_lot_code(policy.lot_format, year, number)
        if len(code) > LOT_MAX_LENGTH:  # a progressive beyond the digits of the format
            raise BottlingError(409, "invalid_lot_format", f"Il lotto {code} supera i {LOT_MAX_LENGTH} caratteri.", lot_code=code)
        movement, move_warnings = stock.move(
            kind=TankMovement.KIND_BOTTLING_UNLOAD, tank=tank, owner=customer, kg=kg, liters=total, density=density,
            actor=actor, reason=reason, document_ref=code, occurred_at=moment,
        )
        # wave H (WH-E): the "a freddo" of the oil bottled, the tank's just before this unload
        cold = _cold_before(tank.id, movement)
        try:
            with transaction.atomic():
                run = BottlingRun.objects.create(
                    order=order, owner=customer, tank=tank, lot_year=year, lot_number=number, lot_code=code,
                    performed_on=performed_on, performed_at=moment, bulk_kg=kg, liters_obtained=total, density_implied=density,
                    category=category, is_organic=is_organic, certification=certification,
                    certification_name=certification_name, labelled=labelled,
                    best_before=best_before, harvest_campaign=harvest_campaign, origin_code=origin_code, tank_movement=movement,
                    performed_by=actor if getattr(actor, "pk", None) else None, notes=_clean_notes(notes), **cold,
                )
        except IntegrityError:
            raise BottlingError(409, "lot_code_taken", f"Il lotto {code} esiste già: controlla il formato del lotto.",
                                lot_code=code) from None
        run_lines = BottlingRunLine.objects.bulk_create(
            [BottlingRunLine(run=run, format=fmt, units=units, liters=value) for fmt, units, value in line_values]
        )
        sian_hooks.on_bottling_run(run, actor=actor)
        snapshot = run_snapshot(run, run_lines)
        audit("bottling.run_recorded", {**snapshot, "late": bool(late), "reason": reason}, actor=actor, target=run, after=snapshot)
        if order is None:
            from . import finished_goods  # it imports services.stock and the hooks, as this module does

            finished_goods.record_production(run, actor=actor)
        staff_alerts.publish(EVENT, order_id=order.id if order is not None else None, run_id=run.id)
    return run, (late + warnings + density_warnings(density, policy) + origin_warnings + move_warnings
                 + tmc_warnings(best_before, performed_on, policy))


def _cold_before(tank_id, movement) -> dict:
    """``{cold_extraction, first_cold_pressing}`` of the oil in the tank just before ``movement``."""
    from . import quality_cold  # services.quality_cold reads the stock

    state = quality_cold.tank_cold_state(tank_id, before=(movement.moved_at, movement.id)) or {}
    return {flag: bool(state.get(flag)) for flag in quality_cold.COLD_FLAGS}


# --- the TMC (wave H, WH-E: docs/specs/parere-ondata-h.md §4.2 point 3) ----------------------------


def add_months(day, months) -> date:
    """``day`` plus ``months`` calendar months, the day clamped to the month's last (31/1 + 1 = 28/2)."""
    index = day.month - 1 + months
    year, month = day.year + index // 12, index % 12 + 1
    return date(year, month, min(day.day, calendar.monthrange(year, month)[1]))


def tmc_proposal(performed_on, policy=None) -> date:
    """The proposed TMC: the bottling day + ``tmc_default_months`` (18, a practice, never a legal limit:
    L. 9/2013 art. 7 sets no maximum)."""
    policy = policy or AdminPolicy.get_current()
    return add_months(performed_on, policy.tmc_default_months)


def tmc_warnings(best_before, performed_on, policy=None) -> list:
    """``tmc_long`` (a warning, never a refusal) for a TMC after the bottling day + ``tmc_warning_months``."""
    if best_before is None or performed_on is None:
        return []
    policy = policy or AdminPolicy.get_current()
    if best_before <= add_months(performed_on, policy.tmc_warning_months):
        return []
    months = (best_before.year - performed_on.year) * 12 + best_before.month - performed_on.month
    return [{"code": "tmc_long", "severity": "warning", "months": months, "warning_months": policy.tmc_warning_months,
             "best_before": best_before.isoformat()}]


def reverse_run(run_id, *, reason, actor):
    """The reversal of a TL (policy ``stock_adjustment_roles``, the view's), with a reason: only
    while no issued DDT carries its lot (409 ``lot_has_ddt``); 409 ``already_reversed``. The
    movement is reversed by its source (``stock.reverse_all``: 409 ``tank_capacity_exceeded``
    when the tank has no room), the lot number is never reused. Audit ``bottling.run_reversed``."""
    reason = stock.clean_reason(reason)
    found = BottlingRun.objects.filter(pk=run_id).values("tank_id", "order_id").first()
    if found is None:
        raise BottlingError(404, "not_found", "Lotto non trovato.")
    with transaction.atomic():
        stock.lock_tanks(found["tank_id"])  # 7
        # 11: the request (a lot of the mill has none, H0-11)
        order = _lock_order(found["order_id"]) if found["order_id"] is not None else None
        run = BottlingRun.objects.select_for_update(of=("self",)).select_related("owner", "tank", "tank_movement").get(pk=run_id)
        if run.reversed_at is not None:
            raise BottlingError(409, "already_reversed", "Il confezionamento è già stato stornato.", run_id=run.id)
        notes = list(DeliveryNote.objects.filter(lines__run=run, status=DeliveryNote.STATUS_ISSUED).distinct()
                     .order_by("id").values_list("id", flat=True))
        if notes:
            raise BottlingError(409, "lot_has_ddt", f"Il lotto {run.lot_code} è in un DDT emesso: annulla prima il DDT.",
                                run_id=run.id, note_ids=notes)
        if order is None:
            # wave H (WH-E): the production of a lot of the mill leaves the warehouse (409
            # ``lot_has_movements`` while another movement of the lot stands)
            from . import finished_goods

            try:
                finished_goods.on_run_reversed(run, reason=reason, actor=actor)
            except finished_goods.FinishedGoodsError as exc:
                raise BottlingError(exc.status, exc.code, str(exc), **exc.extra) from None
        (reversal,) = stock.reverse_all([run.tank_movement], reason=reason, actor=actor)
        run.reversed_at = timezone.now()
        run.reversed_by = actor if getattr(actor, "pk", None) else None
        run.reverse_reason = reason
        run.save(update_fields=["reversed_at", "reversed_by", "reverse_reason"])
        sian_hooks.on_bottling_run_reversed(run, actor=actor)
        snapshot = run_snapshot(run)
        audit("bottling.run_reversed", {**snapshot, "reversal_id": reversal.id, "reason": reason}, actor=actor, target=run,
              before=snapshot)
        staff_alerts.publish(EVENT, order_id=order.id if order is not None else None, run_id=run.id)
    return run


# --- the labelling of a TL1 lot (TL2) -------------------------------------------------------------


def record_labelling(run_id, *, labelled_on=None, reason="", actor):
    """The TL2 of a TL1 lot, "etichettato il <data>" (guida v6 §8.13.9 p. 80; domain review of
    wave F, M4): ``(run, warnings)``. ``labelled_on``: None (now), a local day or an aware
    datetime, through ``stock.registration_moment`` (never in the future; past the SIAN term a
    reason, 400 ``late_reason_required``, and the warning ``late_registration``), never before
    the TL (400 ``invalid_date``). 404; 409 ``lot_reversed``, ``already_labelled`` (a TL, or a TL1
    already labelled), ``lot_delivered`` (every unit already given back: nothing of it is left
    to label at the mill). Under lock, as the TL and its reversal: the lot's tank, the request,
    then the lot. Then ``sian_hooks.on_bottling_labelled`` and the audit ``bottling.run_labelled``;
    after it the sign of the lot is no longer due."""
    found = BottlingRun.objects.filter(pk=run_id).values("tank_id", "order_id").first()
    if found is None:
        raise BottlingError(404, "not_found", "Lotto non trovato.")
    try:
        moment, reason, late = stock.registration_moment(labelled_on, reason, operation="labelling")
    except stock.StockError as exc:
        extra = {**exc.extra, "field": "reason" if exc.code == "late_reason_required" else "labelled_on"}
        raise BottlingError(exc.status, exc.code, str(exc), **extra) from None
    with transaction.atomic():
        # 7. the tank first (a lot never changes tank): the TL2 references it, and the check of that
        # key at the commit would wait for a TL or a reversal holding the tank and waiting for the
        # request this transaction holds (a deadlock)
        stock.lock_tanks(found["tank_id"])
        order = _lock_order(found["order_id"]) if found["order_id"] is not None else None  # 11 (none: a lot of the mill)
        run = (BottlingRun.objects.select_for_update(of=("self",)).select_related("owner", "tank")
               .prefetch_related("lines__format").get(pk=run_id))
        if run.reversed_at is not None:
            raise BottlingError(409, "lot_reversed", f"Il lotto {run.lot_code} è stato stornato.", run_id=run.id, lot_code=run.lot_code)
        if run.labelled or run.labelled_at is not None:
            raise BottlingError(409, "already_labelled", f"Le confezioni del lotto {run.lot_code} sono già etichettate.",
                                run_id=run.id, lot_code=run.lot_code)
        day = timezone.localtime(moment).date()
        if day < run.performed_on:
            raise BottlingError(400, "invalid_date", f"L'etichettatura non può precedere il confezionamento del lotto {run.lot_code}.",
                                field="labelled_on", run_id=run.id, not_before=run.performed_on.isoformat())
        if _nothing_to_label(run):
            raise BottlingError(409, "lot_delivered", f"Le confezioni del lotto {run.lot_code} sono già state restituite.",
                                run_id=run.id, lot_code=run.lot_code)
        run.labelled_at = max(moment, run.performed_at)  # the same day: never before the TL
        run.labelled_by = actor if getattr(actor, "pk", None) else None
        run.save(update_fields=["labelled_at", "labelled_by"])
        sian_hooks.on_bottling_labelled(run, actor=actor)
        labelled = timezone.localtime(run.labelled_at)
        audit("bottling.run_labelled", {
            "run_id": run.id, "order_id": run.order_id, "lot_code": run.lot_code,
            "customer_number": run.owner.customer_number if run.owner_id else None,
            "labelled_on": labelled.date().isoformat(), "late": bool(late), "reason": reason,
        }, actor=actor, target=run, before={"labelled_at": None}, after={"labelled_at": labelled.isoformat()})
        staff_alerts.publish(EVENT, order_id=order.id if order is not None else None, run_id=run.id)
    return run, late


def _nothing_to_label(run) -> bool:
    """Nothing of the lot is left at the mill to label: a customer's lot given back in full (its DDTs),
    a lot of the mill with no unit in the warehouse (wave H, WH-E)."""
    if run.owner_id is not None:
        return lot_balance(run)["zero"]
    from . import finished_goods

    return finished_goods.units_in_stock(run.id, include_quarantine=True) <= 0


# --- the classification of the oil of a lot "in attesa" ------------------------------------------

ANY_OWNER = object()


def reclassify_pending_lots(tank, category, *, actor, classified_at, owner=ANY_OWNER):
    """The live lots of ``tank`` bottled "in attesa di classificazione" after its last load and up to
    the day of ``classified_at`` take ``category`` (the classification of the tank's oil): their ids."""
    category = oc.normalize(category)
    if category == CATEGORY_PENDING or not oc.is_known(category):
        return []
    tank_id = _pk(tank)
    day = classified_at if not isinstance(classified_at, datetime) else timezone.localtime(classified_at).date()
    until = start_of(day + timedelta(days=1))
    with transaction.atomic():
        # 7, then 11: the caller (the classification) holds the tank already
        stock.lock_tanks(tank_id)
        # a lot bottled before a later load holds other oil than the one the analysis sampled
        last_load = (TankMovement.objects.filter(storage_tank_id=tank_id, kind__in=stock.LOAD_KINDS, moved_at__lt=until,
                                                 reversed_by__isnull=True)
                     .order_by("-moved_at", "-id").values_list("moved_at", flat=True).first())
        lots = BottlingRun.objects.filter(tank_id=tank_id, category=CATEGORY_PENDING, reversed_at__isnull=True,
                                          performed_at__lt=until)
        if last_load is not None:
            lots = lots.filter(performed_at__gt=last_load)
        if owner is not ANY_OWNER:
            lots = lots.filter(owner_id=_pk(owner))
        from . import finished_goods

        locked = finished_goods.lock_runs(*lots.values_list("id", flat=True))
        updated = []
        for run in locked.values():
            if run.category != CATEGORY_PENDING or run.reversed_at is not None:
                continue
            run.category = category
            run.save(update_fields=["category"])
            updated.append(run.id)
            audit("bottling.lot_reclassified", {
                "run_id": run.id, "lot_code": run.lot_code, "tank_id": tank_id, "category_from": CATEGORY_PENDING,
                "category_to": category, "classified_on": day.isoformat(),
            }, actor=actor, target=run, before={"category": CATEGORY_PENDING}, after={"category": category})
        if updated:
            staff_alerts.publish(EVENT, actor=actor, run_ids=updated)
    return updated


# --- the sign of an unlabelled lot (TL1) ----------------------------------------------------------

SIGN_NOTE = ("Confezionato non etichettato (TL1): il cartello resta esposto finché le confezioni sono in giacenza "
             "(guida SIAN v6, par. 8.13.9).")


def certification_text(run) -> str:
    """"atto a divenire DOP/IGP Terra di Bari": the designation of a DOP/IGP lot's oil (guida v6
    §11.2 p. 104), "" for a lot without a certification."""
    if not run.certification:
        return ""
    designation = CERTIFIED_DESIGNATION if run.origin_code == CERTIFIED_DOP_ORIGIN else CERTIFICATION_DESIGNATION
    return " ".join(part for part in (designation, (run.certification_name or "").strip()) if part)


def designation(run) -> str:
    """The designation of a lot's oil: the guide's wording of its category, organic, and the
    DOP/IGP "atto a divenire" with its denomination."""
    qualifiers = [part for part in ("biologico" if run.is_organic else "", certification_text(run)) if part]
    return ", ".join([oc.label(run.category) or run.category or "Olio", *qualifiers])


def origin_specific(run) -> str:
    """The "origine specifica" of a lot: the denomination of a DOP/IGP lot (guida v6 p. 55)."""
    return (run.certification_name or "").strip() if run.certification else ""


def origin_label(code, specific="") -> str:
    """The origin as the guide words it (§7.6 p. 55), with the origin specific when it has one:
    "Italia", "atto a divenire DOP/IGP (Italia), Terra di Bari"."""
    if not code:
        return "-"
    return ", ".join(part for part in (ORIGIN_LABELS.get(code, code), (specific or "").strip()) if part)


def capacity_text(value) -> str:
    """A capacity for the print: ``5``, ``0,75``."""
    return text(value, MILLI).rstrip("0").rstrip(".").replace(".", ",")


def sign_pdf(run_id) -> tuple:
    """``(run, pdf bytes)``: the sign (cartello) of an unlabelled lot (TL1, domain opinion §1,
    decision 1; guida v6 p. 81): lot, units in stock per format with their capacity, designation
    with the origin (the guide's macro-area and the origin specific) and organic. 409
    ``sign_not_required`` for a labelled lot (TL) or one labelled since (TL2), ``lot_reversed``.
    Read only."""
    from io import BytesIO

    from reportlab.lib.units import mm

    from ..models import AppConfiguration
    from . import pdf

    run = BottlingRun.objects.select_related("owner", "tank").prefetch_related("lines__format").filter(pk=run_id).first()
    if run is None:
        raise BottlingError(404, "not_found", "Lotto non trovato.")
    if run.reversed_at is not None:
        raise BottlingError(409, "lot_reversed", f"Il lotto {run.lot_code} è stato stornato.", run_id=run.id, lot_code=run.lot_code)
    if run.labelled:
        raise BottlingError(409, "sign_not_required", "Le confezioni del lotto sono etichettate (TL): il cartello non serve.",
                            run_id=run.id)
    if run.labelled_at is not None:
        raise BottlingError(409, "sign_not_required",
                            f"Le confezioni del lotto sono state etichettate il {timezone.localtime(run.labelled_at):%d/%m/%Y} (TL2): "
                            "il cartello non serve più.", run_id=run.id)
    balance = lot_balance(run)
    buffer = BytesIO()
    canvas = pdf.new_canvas(buffer, title=f"Cartello {run.lot_code}")
    width, _height = pdf.page_size("a4")
    margin = pdf.HEADER_MARGIN_MM * mm
    usable = width - 2 * margin
    y = pdf.mill_header(canvas, AppConfiguration.get_current(), title="Cartello del lotto (confezionato non etichettato)")
    pdf.register_fonts()
    canvas.setFont(pdf.FONT_BOLD, 36)
    y -= 16 * mm
    canvas.drawString(margin, y, f"Lotto {run.lot_code}")
    y -= 8 * mm
    rows = [
        ("Designazione", designation(run)),
        ("Origine", origin_label(run.origin_code, origin_specific(run))),
        ("Confezionato il", run.performed_on.strftime("%d/%m/%Y")),
        ("Proprietario", f"Cliente n. {run.owner.customer_number}" if run.owner_id else "Frantoio (conto proprio)"),
    ]
    if run.best_before:
        rows.append(("Termine minimo", f"Da consumarsi preferibilmente entro il {run.best_before:%d/%m/%Y}"))
    if run.harvest_campaign:
        rows.append(("Campagna di raccolta", run.harvest_campaign))
    y = pdf.draw_table(canvas, rows, x=margin, y=y, widths=[45 * mm, usable - 45 * mm], font_size=12) - 6 * mm
    table = [("Formato", "Capacità", "Confezioni in giacenza", "Confezioni prodotte")]
    for item in balance["lines"]:
        table.append((item["format"].name, f"{capacity_text(item['format'].capacity_liters)} L", str(item["available_units"]),
                      str(item["units"])))
    y = pdf.draw_table(canvas, table, x=margin, y=y, widths=[usable - 105 * mm, 25 * mm, 45 * mm, 35 * mm], header=True,
                       font_size=12) - 6 * mm
    pdf.draw_table(canvas, [(SIGN_NOTE,)], x=margin, y=y, widths=[usable], font_size=9)
    canvas.showPage()
    canvas.save()
    return run, buffer.getvalue()
