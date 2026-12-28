"""The checks of the SIAN lines before the confirmation and the export (docs/specs/amministrazione-
parere-ondata-f.md §2, "Controlli prima della conferma", which prevails; amministrazione-sian-
pacchetti.md §9.3).

Each check is ``block`` (the line is not confirmed) or ``warn`` (confirmed once acknowledged).
The **fixed** ones are integrity checks and cannot be configured; the others follow
``AdminPolicy.sian_check_policies`` (``{code: "block" | "warn"}``). A result is ``{"code",
"severity", "passed", "message"?, ...details}`` with ids, kg, codes and dates only; only the checks
that apply to the line are listed.

| Code | Default | What |
|---|---|---|
| ``code_valid`` | block, fixed | the code exists and is valid on the date; a ``needs_code`` draft has its code; not a code forbidden for the DOP/IGP oil (T16, M2, TL1, TL2, SS...: guida v6 §11.2 pp. 104-105) |
| ``campaign_from_date`` | block, fixed | the campaign is the one of ``operation_date`` |
| ``operation_in_future`` | block, fixed | ``operation_date`` not after today (domain fix M-4: the weekly S0 dated the Sunday of a week not ended) |
| ``unit_consistency`` | block, fixed | bulk codes in kg without litres; T9 in litres; TL in both; T0A without a tank; the pomace in ``pomace_kg`` with a G/TG code; a code ``kg_or_l`` (S1-S5, S7, S8, S10, C0-C3, C5: domain fix B-1) in kg with its tank or in litres with its lot |
| ``quantity_positive`` | block, fixed | kg or litres > 0, but for a ``cancel`` |
| ``lot_ddt_linked`` | block, fixed | TL/T9 with their lot; T9 with an issued DDT |
| ``source_unchanged`` | block, fixed, at the export | the snapshot of the confirmation is what the source gives now |
| ``original_registered`` | block, fixed, at the export | an update or a cancellation leaves once the line it corrects is accepted with its SIAN number |
| ``needs_review`` | warn, fixed | the line changed after a confirmation: acknowledged as reviewed |
| ``stock_non_negative`` | block | the register's stock of (tank, owner, category) never below zero (``ledger``); the pomace's per owner, day by day (wave G, ``_pomace_stock_checks``) |
| ``category_consistent`` | block | a category on every line; an unload of the category in stock; a change of category with T10/T11 (terzi), O0/O1 (frantoio), or a transfer (T12, M1/M2 may change it: guida v6 pp. 69, 79); a classification from "in attesa" |
| ``origin_required`` | block | the origin for EVO, virgin, pending (never for the lampante); DOP/IGP with 12, 13 or 14; the "origine specifica" for 2, 4, 6, 8, 10-14 (p. 55); also at the end of a transfer or a change |
| ``tl_t9_balance`` | block | Σ T9 litres of a lot ≤ the litres of its TL |
| ``subject_code`` | block | a third-party line with the customer's effective CUAA; a G3/G4 with the company's SIAN subject code (and CUAA, but for a foreign G4) |
| ``tank_code`` | block | the tank (and the destination) with its SIAN code where the code needs one |
| ``pending_correction`` | block | no oil correction waiting on the partita |
| ``document_required`` | block for T9 and C9 (its certificate: domain fix A-2); warn for T6, C4, T0A, T0B | a document with its number, or "see the notes" with the notes; the molenda's T6 with the reference of the purchase invoice instead of its placeholder (guida v6 p. 82) |
| ``dop_fields_required`` | warn | a DOP/IGP line with its specific fields (harvest and milling day and time, vintage; for the packaged oil capacity and collar series; the certificate once certified: §11.2 pp. 105-106) |
| ``older_drafts_pending`` | warn | older drafts not sent for the same tank and owner (chronological order) |
| ``chronological_order`` | warn | no line sent more recent for the same tank and owner |
| ``deadline`` | warn | ``due_date`` not past; acknowledged with a reason (``sian_malfunction``: AGEA's attestation) |
| ``density_range`` | warn | oil measured in litres (or a lot): density between 0.9000 and 0.9300 |
| ``code_unverified`` | warn | a code not verified on the specification in force |
| ``fascicolo`` | warn | the producer of a T0A/T0B without a fascicolo for the campaign (the message says why it is not a block) |
| ``establishment_code`` | warn; block with an official adapter | the establishment code of the mill |
| ``olive_stock_non_negative`` (WH-P) | block | the mill's olives in the register (per organic and certification, day by day) never below zero: B3, B0, A9-A13, A15 after their A1/A2/A3/AP |

Wave H, WH-P (docs/specs/parere-ondata-h.md §1.4): the olive codes (A*, AP, B0) register ``olives_kg``
only, B3 the olives and the oil (``unit_consistency``), no category for the olives; ``code_valid`` refuses
the own account's codes of guida v6 p. 105 on DOP/IGP olives or oil (``problem: dop_code_not_allowed``);
``subject_code`` asks the SIAN subject code of the counterparty of A1-A3, C0-C2, S1-S3, S5 (and the
CUAA of the Italian A1, C0, S1); ``document_required`` warns for A1-A3, C0-C2 and S1-S5, the weighing
receipt counting as a document (Q-H-ICQRF-2).

Never a check on payments, fiscal documents or the fiscal reconciliation (principle 3).
"""

from collections import defaultdict
from decimal import Decimal

from django.db.models import Q
from django.utils import timezone

from ... import oil_categories
from ...models import Campaign, MillingBatch, OilCorrection, SianOperation
from ..common import text
from . import (
    AWAITING_SECOND,
    CANCEL,
    CANCELLED,
    CATEGORY_CHANGE_CODES,
    CONFIRMED,
    COUNTERPARTY_CODES,
    DOP_FORBIDDEN_CODES,
    DRAFT,
    END_CODES,
    ITALIAN_COUNTERPARTY_CODES,
    OLIVE_CODES,
    OLIVE_LOAD_CODES,
    OLIVE_ONLY_CODES,
    OPEN_STATUSES,
    ORIGIN_CERTIFIED_CODES,
    ORIGIN_CODES,
    ORIGIN_SPECIFIC_CODES,
    POMACE_CODES,
    POMACE_COUNTERPARTY_CODES,
    POMACE_DOCUMENT_CODES,
    POMACE_KEY_PREFIXES,
    POMACE_LOAD_CODES,
    REGISTERED_STATUSES,
    REJECTED,
    SENT_STATUSES,
    TRANSFER_CODES,
    UPDATE,
    ZERO,
    is_pomace,
    ledger,
    quantize,
)

BLOCK, WARN = "block", "warn"
UNIT_KG_OR_LITERS = "kg_or_l"  # SianOperationCode.UNIT_KG_OR_LITERS
BY_CODE = "by_code"
CHECKS = {
    "code_valid": (BLOCK, True),
    "campaign_from_date": (BLOCK, True),
    # domain fix of wave H (M-4): an operation dated after today (an S0 of a week not ended yet)
    "operation_in_future": (BLOCK, True),
    "unit_consistency": (BLOCK, True),
    "quantity_positive": (BLOCK, True),
    "lot_ddt_linked": (BLOCK, True),
    "source_unchanged": (BLOCK, True),
    "original_registered": (BLOCK, True),
    "needs_review": (WARN, True),
    "stock_non_negative": (BLOCK, False),
    # WH-P (docs/specs/parere-ondata-h.md §1.2 point 4): the mill's olives in the register
    "olive_stock_non_negative": (BLOCK, False),
    "category_consistent": (BLOCK, False),
    "origin_required": (BLOCK, False),
    "tl_t9_balance": (BLOCK, False),
    "subject_code": (BLOCK, False),
    "tank_code": (BLOCK, False),
    "pending_correction": (BLOCK, False),
    "document_required": (BY_CODE, False),
    "dop_fields_required": (WARN, False),
    "older_drafts_pending": (WARN, False),
    "chronological_order": (WARN, False),
    "deadline": (WARN, False),
    "density_range": (WARN, False),
    "code_unverified": (WARN, False),
    "fascicolo": (WARN, False),
    "establishment_code": (WARN, False),
}
CONFIGURABLE = tuple(code for code, (_default, fixed) in CHECKS.items() if not fixed)
FIXED = tuple(code for code, (_default, fixed) in CHECKS.items() if fixed)
# the domain fix of wave H (A-2): the C9 names the certificate of the control body (guida v6 p. 70, p. 108)
DOCUMENT_BLOCK_CODES = frozenset({"T9", "C9"})
# wave G (WG-S): the pomace exits with a transport document (G3, G4, G5 and their TG) warn too
DOCUMENT_WARN_CODES = frozenset({"T6", "C4", "T0A", "T0B"}) | POMACE_DOCUMENT_CODES | frozenset({
    # WH-P: the olives bought, the bulk oil bought and sold
    "A1", "A2", "A3", "C0", "C1", "C2", "S1", "S2", "S3", "S4", "S5",
})
DENSITY_MIN, DENSITY_MAX = Decimal("0.9000"), Decimal("0.9300")
# WH-P: the mill's weighing receipt is the document of an A1 until the invoice comes (Q-H-ICQRF-2)
REAL_DOCUMENTS = frozenset({"ddt", "customer_ddt", "invoice", "commercial", "receipt", "certificate"})
# the codes that read the density of their milling (T0A/T0B; WH-P the own milling's B3 and B2)
MILLING_DENSITY_CODES = frozenset({"T0A", "T0B", "B3", "B1", "B2"})
DEADLINE_REASON_CODES = ("sian_malfunction", "other")
# the fields of the DOP/IGP oil the register expects by code (guida v6 §11.2 pp. 105-106: which
# are mandatory depends on the disciplinare and the piano di controllo, hence a warning by default)
DOP_PRODUCTION_FIELDS = ("harvest_date", "harvest_time", "milling_date", "milling_time", "vintage")
DOP_PACKAGED_FIELDS = ("vintage", "package_capacity_liters", "collar_series_from", "collar_series_to")
DOP_MESSAGE = "Partita DOP/IGP: completare i campi."
FASCICOLO_MESSAGE = (
    "Il produttore non ha il fascicolo aziendale per la campagna. La registrazione resta dovuta: non "
    "registrare sarebbe un'omessa registrazione. La L. 9/2013 art. 16 c. 3 sanziona però il frantoio che annota "
    "olive od olio di un produttore senza fascicolo: verifica il fascicolo prima di inviare."
)


def default_severity(code, line=None) -> str:
    default, _fixed = CHECKS[code]
    if default == BY_CODE:
        return BLOCK if line is not None and ledger.code_of(line) in DOCUMENT_BLOCK_CODES else WARN
    return default


def severity(code, policy, line=None, *, official=False) -> str:
    """The severity of ``code``: the fixed default, else the policy's exception, else the default;
    ``establishment_code`` is a block with an official adapter."""
    if code == "establishment_code" and official:
        return BLOCK
    default, fixed = CHECKS[code]
    if fixed:
        return default
    configured = (policy.sian_check_policies or {}).get(code)
    if configured in (BLOCK, WARN):
        return configured
    return default_severity(code, line)


def catalogue(policy, *, official=False) -> list:
    """Every check with its default, whether it is fixed and its severity now (the policy panel)."""
    rows = []
    for code, (default, fixed) in CHECKS.items():
        configured = (policy.sian_check_policies or {}).get(code)
        rows.append({"code": code, "default": default, "fixed": fixed,
                     "severity": configured if not fixed and configured in (BLOCK, WARN) else default,
                     **({"official_block": True} if code == "establishment_code" and official else {})})
    return rows


class Results:
    """The results of the lines being checked, per line id."""

    def __init__(self, policy, *, official=False):
        self.policy = policy
        self.official = official
        self.by_line = defaultdict(list)

    def add(self, line, check, passed, message="", **details):
        result = {"code": check, "severity": severity(check, self.policy, line, official=self.official), "passed": bool(passed)}
        if not passed and message:
            result["message"] = message
        result.update({key: value for key, value in details.items() if value is not None and key not in ("code", "severity", "passed")})
        self.by_line[line.id].append(result)

    def of(self, line) -> list:
        return list(self.by_line.get(line.id, []))


def failed(results, level=None) -> list:
    """The failed results (of ``level``, ``block`` or ``warn``, when given)."""
    return [result for result in results if not result["passed"] and (level is None or result["severity"] == level)]


def summary(results) -> dict:
    """``{state, blocks, warnings}``: ``block``, ``warn``, ``ok`` or ``unchecked`` (no results)."""
    if not results:
        return {"state": "unchecked", "blocks": 0, "warnings": 0}
    blocks, warnings = len(failed(results, BLOCK)), len(failed(results, WARN))
    return {"state": BLOCK if blocks else (WARN if warnings else "ok"), "blocks": blocks, "warnings": warnings}


# --- the checks --------------------------------------------------------------------------------


def _code_checks(results, line, suggestions):
    code = line.code if line.code_id else None
    if code is None:
        results.add(line, "code_valid", False, "Scegli il codice dell'operazione.", needs_code=True,
                    suggested_code=suggestions.get(line.id) or None)
        return
    day = line.operation_date
    valid = code.valid_from <= day and (code.valid_to is None or day <= code.valid_to)
    message = f"Il codice {code.code} non è valido il {day.isoformat()}."
    # guida v6 §11.2 pp. 104-105: codes not usable for the DOP/IGP oil (a transfer that mixes it
    # with other oil is a change of origin first, then T12/M1)
    dop_forbidden = bool(line.certification) and code.code in DOP_FORBIDDEN_CODES and line.action != CANCEL
    if valid and dop_forbidden:
        valid = False
        message = f"Il codice {code.code} non è utilizzabile per l'olio DOP/IGP (guida SIAN v6 §11.2)."
    # WH-P (§1.4): the stable code of the refusal of a code the DOP/IGP circuit forbids
    results.add(line, "code_valid", valid, message, operation_code=code.code,
                valid_from=code.valid_from.isoformat(), valid_to=code.valid_to.isoformat() if code.valid_to else None,
                dop_forbidden=True if dop_forbidden else None, problem="dop_code_not_allowed" if dop_forbidden else None)
    results.add(line, "code_unverified", code.verified, f"Il codice {code.code} non è ancora verificato sulla specifica vigente.",
                operation_code=code.code)


def _unit_checks(results, line):
    code = line.code if line.code_id else None
    if code is None:
        return
    if is_pomace(line):
        # wave G (WG-S): the pomace in kg in pomace_kg, never oil (G0-4)
        has_kg = line.pomace_kg is not None
        ok = has_kg and line.oil_kg is None and line.oil_liters is None and code.unit == "kg" and code.code in POMACE_CODES
        results.add(line, "unit_consistency", ok, "La sansa si registra in kg (pomace_kg) con un codice G o TG.",
                    unit=code.unit, has_kg=has_kg, has_liters=False)
        results.add(line, "quantity_positive", line.action == CANCEL or (line.pomace_kg or ZERO) > 0,
                    "Le quantità devono essere maggiori di zero.")
        return
    if code.code in OLIVE_CODES:
        # WH-P: the olives in olives_kg, never oil; B3 the olives and the oil it gives (guida v6 §8.6.4)
        has_olives, has_kg, has_liters = line.olives_kg is not None, line.oil_kg is not None, line.oil_liters is not None
        ok = has_olives and not has_liters and (has_kg if code.code == "B3" else not has_kg)
        results.add(line, "unit_consistency", ok, "Le olive si registrano in kg (olives_kg); B3 anche con l'olio in kg.",
                    unit=code.unit, has_kg=has_kg, has_liters=has_liters)
        positive = (line.olives_kg or ZERO) > 0 and (code.code != "B3" or (line.oil_kg or ZERO) > 0)
        results.add(line, "quantity_positive", line.action == CANCEL or positive, "Le quantità devono essere maggiori di zero.")
        return
    has_kg, has_liters = line.oil_kg is not None, line.oil_liters is not None
    unit = code.unit
    if unit == "kg":
        ok = has_kg and not has_liters
    elif unit == "l":
        ok = has_liters and not has_kg
    elif unit == UNIT_KG_OR_LITERS:
        # domain fix of wave H (B-1; guida v6 p. 61, §8.17): the bulk oil in kg or the packaged oil in litres
        ok = has_kg != has_liters
    else:
        ok = has_kg and has_liters
    if code.code == "T0A" and line.tank_id is not None:
        ok = False
    results.add(line, "unit_consistency", ok, "Unità non coerenti con il codice (sfuso in kg, confezionato in litri).",
                unit=unit, has_kg=has_kg, has_liters=has_liters)
    if line.action == CANCEL:
        results.add(line, "quantity_positive", True)
        return
    kg_ok = (line.oil_kg or ZERO) > 0
    liters_ok = (line.oil_liters or ZERO) > 0
    positive = {"kg": kg_ok, "l": liters_ok, UNIT_KG_OR_LITERS: kg_ok if has_kg else liters_ok}.get(unit, kg_ok and liters_ok)
    if code.code in ("T0A", "T0B"):
        positive = positive and (line.olives_kg or ZERO) > 0
    results.add(line, "quantity_positive", positive, "Le quantità devono essere maggiori di zero.")


def packaged_form(line) -> bool:
    """Whether ``line`` of a code in kg or litres (``kg_or_l``, B-1) registers packaged oil: in litres
    with its lot, no tank (the bulk form is in kg with its tank)."""
    code = line.code if line.code_id else None
    return code is not None and code.unit == UNIT_KG_OR_LITERS and line.oil_liters is not None and line.oil_kg is None


def _lot_checks(results, line):
    code = line.code if line.code_id else None
    if code is None:
        return
    if code.requires_lot or code.code == "T9" or packaged_form(line):
        run = line.bottling_run if line.bottling_run_id else None
        ok = run is not None and (line.action == CANCEL or run.reversed_at is None)
        details = {"bottling_run_id": line.bottling_run_id}
        if code.code == "T9":
            note = line.delivery_note if line.delivery_note_id else None
            ok = ok and note is not None and (line.action == CANCEL or note.status == "issued")
            details["delivery_note_id"] = line.delivery_note_id
        results.add(line, "lot_ddt_linked", ok, "Lotto o DDT mancante, stornato o annullato.", **details)


def _category_checks(results, line, simulation_violations):
    code = ledger.code_of(line)
    problems = []
    if not line.category:
        problems.append("missing")
    elif not oil_categories.is_known(line.category):
        problems.append("unknown")
    if line.category_end and not oil_categories.is_known(line.category_end):
        problems.append("unknown")
    changes = bool(line.category_end) and line.category_end != line.category
    if code in END_CODES and changes and code not in CATEGORY_CHANGE_CODES:
        problems.append("change_requires_code")  # N changes the origin only
    if code in ("T10", "O0"):
        # a classification attributes a category to the oil "in attesa di classificazione" (p. 69)
        if line.category != oil_categories.PENDING or line.category_end in ("", oil_categories.PENDING):
            problems.append("classification_from_pending")
    elif code in ("T11", "O1") and line.category_end == oil_categories.PENDING:
        problems.append("classification_from_pending")
    expected = sorted({item for violation in simulation_violations if violation["kind"] == "category"
                       for item in violation["categories"]})
    if expected:
        problems.append("not_in_stock")
    message = {
        "missing": "Indica la categoria dell'olio.",
        "unknown": "Categoria non riconosciuta.",
        "change_requires_code": "Un cambio di categoria richiede T10/T11 (terzi), O0/O1 (frantoio).",
        "classification_from_pending": "La classificazione (T10, O0) attribuisce una categoria all'olio in attesa di classificazione; "
                                       "un cambio di categoria (T11, O1) non torna «in attesa».",
        "not_in_stock": "Lo scarico non ha la categoria della giacenza che scarica.",
    }
    problems = list(dict.fromkeys(problems))
    results.add(line, "category_consistent", not problems, message[problems[0]] if problems else "",
                category=line.category or None, category_end=line.category_end or None, problems=problems or None,
                expected=expected or None)


def _origin_problem(category, origin_code, origin_specific, certification):
    """What is wrong with an origin (guida v6 §7.6 p. 55, §11.2 p. 104), "" when nothing: an
    origin for the extra vergine, the vergine and the oil "in attesa" (never for the lampante);
    DOP/IGP oil with 12, 13 or 14 and the denomination; 2, 4, 6, 8, 10, 11, 12, 13, 14 with the
    "origine specifica"."""
    if category not in oil_categories.WITH_ORIGIN:
        return ""
    if origin_code not in ORIGIN_CODES:
        return "missing"
    if certification and origin_code not in ORIGIN_CERTIFIED_CODES:
        return "certified_code"
    if not certification and origin_code in ORIGIN_CERTIFIED_CODES:
        return "not_certified"
    if origin_code in ORIGIN_SPECIFIC_CODES and not (origin_specific or "").strip():
        return "specific_missing"
    return ""


ORIGIN_MESSAGES = {
    "missing": "Indica l'origine (macro-area SIAN).",
    "certified_code": "Per un olio DOP/IGP l'origine è 12, 13 (atto a divenire) o 14, con la denominazione.",
    "not_certified": "Le origini 12, 13 e 14 sono solo per l'olio DOP/IGP.",
    "specific_missing": "Questa macro-area richiede l'origine specifica (per un DOP/IGP la denominazione).",
}


def _origin_check(results, line):
    start = _origin_problem(line.category, line.origin_code, line.origin_specific, line.certification)
    end = ""
    if ledger.code_of(line) in END_CODES and line.action != CANCEL:
        end_category = line.category_end or line.category
        # at the end the oil keeps its certification only when the origin is still a DOP/IGP one
        end_certified = line.certification if line.origin_code_end in ORIGIN_CERTIFIED_CODES else ""
        end = _origin_problem(end_category, line.origin_code_end, line.origin_specific_end, end_certified)
    if line.category not in oil_categories.WITH_ORIGIN and not end:
        return
    problem = start or end
    results.add(line, "origin_required", not problem, ORIGIN_MESSAGES.get(problem, ""), origin_code=line.origin_code or None,
                origin_code_end=line.origin_code_end or None, problem=problem or None, at_end=True if end and not start else None)


def _dop_check(results, line):
    """``dop_fields_required``: the DOP/IGP fields of a certified line (A3), warn by default."""
    if not line.certification or line.action == CANCEL:
        return
    code = ledger.code_of(line)
    if code in ("T0A", "T0B", "B3"):
        wanted = DOP_PRODUCTION_FIELDS
    elif code in ("TL", "T9", "L"):
        wanted = DOP_PACKAGED_FIELDS
    else:
        wanted = ("vintage",)
    if line.origin_code in ("12", "14"):  # certified (C9/T24): the certificate too
        wanted = (*wanted, "certificate_date", "certificate_number")
    missing = [field for field in wanted if getattr(line, field) in (None, "")]
    results.add(line, "dop_fields_required", not missing, DOP_MESSAGE, missing=missing or None)


def _subject_check(results, line):
    from ..compliance import effective_cuaa

    if ledger.code_of(line) in POMACE_COUNTERPARTY_CODES and line.action != CANCEL:
        # wave G (WG-S, S-02): a G3/G4 names the company with its CUAA (a G4's may be foreign) and
        # its SIAN subject code (ANAGFCTO)
        customer = line.customer if line.customer_id else None
        has_cuaa = bool(customer is not None and effective_cuaa(customer))
        has_code = bool(customer is not None and customer.sian_subject_code)
        ok = customer is not None and has_code and (has_cuaa or ledger.code_of(line) == "G4")
        results.add(line, "subject_code", ok, "La ditta che riceve la sansa non ha il codice soggetto SIAN (o il CUAA).",
                    customer_id=line.customer_id, has_cuaa=has_cuaa, has_subject_code=has_code)
        return
    code = ledger.code_of(line)
    if code in COUNTERPARTY_CODES and line.action != CANCEL:
        # WH-P: the supplier of the olives or of the oil, the buyer or the depositary of the oil sold, with
        # its SIAN subject code (ANAGFCTO) and, for an Italian one (A1, C0, S1), its CUAA
        customer = line.customer if line.customer_id else None
        has_cuaa = bool(customer is not None and effective_cuaa(customer))
        has_code = bool(customer is not None and customer.sian_subject_code)
        ok = customer is not None and has_code and (has_cuaa or code not in ITALIAN_COUNTERPARTY_CODES)
        results.add(line, "subject_code", ok, "La controparte non ha il codice soggetto SIAN (o il CUAA).",
                    customer_id=line.customer_id, has_cuaa=has_cuaa, has_subject_code=has_code)
        return
    if not line.is_third_party:
        return

    customer = line.customer if line.customer_id else None
    has_cuaa = bool(customer is not None and effective_cuaa(customer))
    results.add(line, "subject_code", has_cuaa, "Il soggetto conto terzi non ha un CUAA (codice fiscale o partita IVA).",
                customer_id=line.customer_id, has_cuaa=has_cuaa,
                has_subject_code=bool(customer is not None and customer.sian_subject_code))


def _tank_check(results, line):
    code = line.code if line.code_id else None
    if code is None or not code.requires_tank or packaged_form(line):
        return  # B-1: the packaged form of a code in kg or litres has its lot, not a tank
    missing = []
    if line.tank_id is None:
        missing.append("tank")
    elif not line.tank.sian_code:
        missing.append("tank_sian_code")
    if code.code in TRANSFER_CODES:
        if line.tank_to_id is None:
            missing.append("tank_to")
        elif not line.tank_to.sian_code:
            missing.append("tank_to_sian_code")
    results.add(line, "tank_code", not missing, "Botte mancante o senza codice SIAN.", tank_id=line.tank_id,
                tank_to_id=line.tank_to_id, missing=missing or None)


def _document_check(results, line):
    code = ledger.code_of(line)
    if code not in DOCUMENT_BLOCK_CODES | DOCUMENT_WARN_CODES:
        return
    if line.action == CANCEL:
        results.add(line, "document_required", True)
        return
    from .sources import INVOICE_PLACEHOLDER

    kind = line.document_type
    ok = (kind == "see_notes" and bool(line.notes.strip())) or (kind in REAL_DOCUMENTS and bool(line.document_number.strip()))
    message = ("Con «vedasi note» le note sono obbligatorie." if kind == "see_notes"
               else "Indica il documento giustificativo con il numero.")
    placeholder = INVOICE_PLACEHOLDER in (line.notes or "")
    if ok and placeholder:
        # M7: the molenda's T6 names the purchase invoice in its notes (guida v6 p. 82)
        ok = False
        message = "Indica nelle note il riferimento alla fattura d'acquisto dell'olio ceduto."
    results.add(line, "document_required", ok, message, document_type=kind or None,
                invoice_reference_missing=True if placeholder else None)


def _density_check(results, line):
    code = ledger.code_of(line)
    density = None
    if code in MILLING_DENSITY_CODES and line.milling_batch_id:
        batch = line.milling_batch
        if batch is not None and batch.oil_measured_unit == MillingBatch.UNIT_LITERS:
            density = batch.oil_density_kg_per_l
    elif code in ("TL", "TL1") and line.bottling_run_id:
        density = line.bottling_run.density_implied
    if density is None:
        return
    ok = DENSITY_MIN <= Decimal(density) <= DENSITY_MAX
    results.add(line, "density_range", ok, "Densità fuori dall'intervallo 0,9000-0,9300.", density=str(density))


def _deadline_check(results, line, today):
    if line.status not in OPEN_STATUSES:
        return
    late = (today - line.due_date).days
    results.add(line, "deadline", late <= 0, "Registrazione tardiva: il termine è scaduto.", due_date=line.due_date.isoformat(),
                days_late=late if late > 0 else None, reason_codes=list(DEADLINE_REASON_CODES) if late > 0 else None)


def _stock_checks(results, lines, policy, request_ids, *, export=False):
    """``stock_non_negative`` and the stock part of ``category_consistent`` on the register view:
    the lines sent, the confirmed ones (not at the export) and those of the request."""
    tanks = {tank for line in lines for tank in (line.tank_id, line.tank_to_id) if tank is not None}
    statuses = SENT_STATUSES if export else SENT_STATUSES + (CONFIRMED, AWAITING_SECOND)
    by_id = {line.id: line for line in lines}
    rows = [by_id.get(row.id, row) for row in ledger.candidate_rows(tanks, statuses=statuses, include_ids=request_ids)]
    known = {row.id for row in rows}
    rows.extend(line for line in lines if line.id not in known and line.id in request_ids)
    simulation = ledger.Simulation(ledger.base_stock(tanks, policy)).run(ledger.effective(rows))
    # a cancellation moves nothing itself: it takes the original's oil away from its stock
    for line in lines:
        if line.id in request_ids and line.action == CANCEL:
            for tank in (line.tank_id, line.tank_to_id):
                if tank is not None:
                    simulation.touched[(tank, ledger.line_owner(line))].add(line.id)
    by_line = defaultdict(list)
    for violation in simulation.violations:
        if violation["line_id"] in request_ids:
            by_line[violation["line_id"]].append(violation)
            continue
        for line_id in simulation.touched[(violation["tank_id"], violation["owner_id"])] & set(request_ids):
            by_line[line_id].append(violation)
    for line in lines:
        if is_pomace(line):  # wave G: the pomace has its own stock (_pomace_stock_checks)
            continue
        if ledger.code_of(line) in OLIVE_ONLY_CODES:  # WH-P: the olives have theirs (_olive_stock_checks)
            continue
        if not ledger.effects(line) and line.action != CANCEL:
            continue
        negative = [violation for violation in by_line.get(line.id, []) if violation["kind"] == "negative"]
        first = negative[0] if negative else None
        results.add(line, "stock_non_negative", not negative,
                    "La giacenza del registro diventerebbe negativa: conferma prima (o insieme) i carichi." if negative else "",
                    tank_id=first["tank_id"] if first else None,
                    customer_id=first["owner_id"] if first else None,
                    category=first["category"] if first else None,
                    available_kg=text(first["available_kg"]) if first else None,
                    required_kg=text(first["required_kg"]) if first else None)
    return by_line


def _pomace_owner(line):
    """The owner of the pomace of a line: the third party (TG*), None the mill (a G3/G4's customer
    is the company that receives it)."""
    return line.customer_id if line.is_third_party else None


def _pomace_stock_checks(results, lines, policy, request_ids, *, export=False):
    """``stock_non_negative`` of the pomace (wave G, WG-S; S-06): the book stock of each owner day
    by day, from the base (the production and the opening balances, which the SIAN computes from
    the percentage: no line of their own, services.pomace.register_base) and the effective lines
    sent, confirmed (not at the export) and of the request; within a day the loads (G7) before the
    unloads. An unload, or the cancellation of a load, of the request fails when the stock is below
    zero at the end of its day or of any later one."""
    from ..pomace import register_base

    wanted = [line for line in lines if is_pomace(line) and line.id in request_ids]
    if not wanted:
        return
    statuses = SENT_STATUSES if export else SENT_STATUSES + (CONFIRMED, AWAITING_SECOND)
    by_id = {line.id: line for line in lines}
    prefixes = Q(source_key__startswith=POMACE_KEY_PREFIXES[0]) | Q(source_key__startswith=POMACE_KEY_PREFIXES[1])
    rows = [by_id.get(row.id, row) for row in SianOperation.objects.filter(prefixes).filter(
        Q(status__in=statuses) | Q(pk__in=list(request_ids))).select_related("code")]
    known = {row.id for row in rows}
    rows.extend(line for line in wanted if line.id not in known)
    owners = {_pomace_owner(line) for line in wanted}
    base = register_base(owners, policy.sian_registry_start_date)
    moves = defaultdict(lambda: defaultdict(lambda: [ZERO, ZERO]))  # owner -> day -> [in, out]
    for owner, days in base.items():
        for day, amount in days.items():
            moves[owner][day][0 if amount >= 0 else 1] += abs(amount)
    for row in ledger.effective(rows):
        code = ledger.code_of(row)
        owner = _pomace_owner(row)
        if not code or owner not in owners:
            continue
        amount = quantize(row.pomace_kg or ZERO)
        moves[owner][row.operation_date][0 if code in POMACE_LOAD_CODES else 1] += amount
    for line in wanted:
        code = ledger.code_of(line)
        owner = _pomace_owner(line)
        loads = code in POMACE_LOAD_CODES
        # only what takes pomace away may fail: an unload, or the cancellation of a load
        if not code or loads != (line.action == CANCEL):
            continue
        running = ZERO
        failure = None
        for day in sorted(moves[owner]):
            ins, outs = moves[owner][day]
            available = running + ins
            running = available - outs
            if day >= line.operation_date and running < 0 and failure is None:
                failure = (day, available, outs)
        results.add(line, "stock_non_negative", failure is None,
                    "La giacenza di sansa del registro diventerebbe negativa: conferma prima (o insieme) i superi (G7)."
                    if failure else "", customer_id=owner, day=failure[0].isoformat() if failure else None,
                    available_kg=text(failure[1]) if failure else None, required_kg=text(failure[2]) if failure else None)


def olive_group(line) -> tuple:
    """The stock of the mill's olives a line moves: organic and certification (the register view of
    the olives, §1.2 point 4; the origin stays out: a B3 of a pooled partita blends the origins of
    its A1s)."""
    return (bool(line.is_organic), line.certification or "")


def _olive_stock_checks(results, lines, policy, request_ids, *, export=False):
    """``olive_stock_non_negative`` (WH-P, docs/specs/parere-ondata-h.md §1.4): the mill's olives in
    the register, per ``olive_group``, day by day from the effective lines sent, confirmed (not at the
    export) and of the request, the loads (A1/A2/A3, AP...) before the unloads (B3, B0, A9-A13, A15)
    within a day. An unload, or the cancellation of a load, of the request fails when the olives are
    below zero at the end of its day or of any later one: a B3 confirmed without its A1 is refused,
    with it it passes (P-04)."""
    wanted = [line for line in lines if ledger.code_of(line) in OLIVE_CODES and line.id in request_ids]
    if not wanted:
        return
    statuses = SENT_STATUSES if export else SENT_STATUSES + (CONFIRMED, AWAITING_SECOND)
    by_id = {line.id: line for line in lines}
    rows = [by_id.get(row.id, row) for row in SianOperation.objects.filter(code__code__in=sorted(OLIVE_CODES)).filter(
        Q(status__in=statuses) | Q(pk__in=list(request_ids))).select_related("code")]
    known = {row.id for row in rows}
    rows.extend(line for line in wanted if line.id not in known)
    groups = {olive_group(line) for line in wanted}
    moves = defaultdict(lambda: defaultdict(lambda: [ZERO, ZERO]))  # group -> day -> [in, out]
    for row in ledger.effective(rows):
        group = olive_group(row)
        if group not in groups:
            continue
        amount = quantize(row.olives_kg or ZERO)
        moves[group][row.operation_date][0 if ledger.code_of(row) in OLIVE_LOAD_CODES else 1] += amount
    for line in wanted:
        group = olive_group(line)
        loads = ledger.code_of(line) in OLIVE_LOAD_CODES
        if loads != (line.action == CANCEL):  # only what takes olives away may fail
            continue
        running = ZERO
        failure = None
        for day in sorted(moves[group]):
            ins, outs = moves[group][day]
            available = running + ins
            running = available - outs
            if day >= line.operation_date and running < 0 and failure is None:
                failure = (day, available, outs)
        results.add(line, "olive_stock_non_negative", failure is None,
                    "La giacenza di olive del registro diventerebbe negativa: conferma prima (o insieme) i carichi di olive "
                    "(A1, A2, A3, AP)." if failure else "", day=failure[0].isoformat() if failure else None,
                    available_kg=text(failure[1]) if failure else None, required_kg=text(failure[2]) if failure else None)


def _tl_t9_check(results, lines):
    run_ids = {line.bottling_run_id for line in lines if line.bottling_run_id and ledger.code_of(line) in ("TL", "TL1", "T9")}
    if not run_ids:
        return
    rows = (SianOperation.objects.filter(bottling_run_id__in=run_ids, code__code="T9")
            .exclude(status__in=[CANCELLED, REJECTED]).select_related("code"))
    sums = defaultdict(lambda: ZERO)
    for row in ledger.effective(rows):
        sums[row.bottling_run_id] += row.oil_liters or ZERO
    for line in lines:
        if line.bottling_run_id not in run_ids or ledger.code_of(line) not in ("TL", "TL1", "T9"):
            continue
        run = line.bottling_run
        tl_liters = quantize(run.liters_obtained)
        t9 = quantize(sums[line.bottling_run_id])
        results.add(line, "tl_t9_balance", t9 <= tl_liters, "I litri restituiti (T9) superano i litri confezionati del lotto (TL).",
                    bottling_run_id=line.bottling_run_id, tl_liters=text(tl_liters), t9_liters=text(t9))


def _order_checks(results, lines, request_ids):
    tank_lines = [line for line in lines if line.tank_id is not None]
    if not tank_lines:
        return
    tanks = {line.tank_id for line in tank_lines}
    others = list(
        SianOperation.objects.filter(tank_id__in=tanks).exclude(pk__in=list(request_ids))
        .filter(status__in=(DRAFT, AWAITING_SECOND) + SENT_STATUSES)
        .values_list("id", "source_key", "tank_id", "customer_id", "operation_date", "status")
    )
    for line in tank_lines:
        older = [row[0] for row in others if row[2] == line.tank_id and row[3] == line.customer_id and row[1] != line.source_key
                 and row[5] in (DRAFT, AWAITING_SECOND) and row[4] < line.operation_date]
        results.add(line, "older_drafts_pending", not older, "Ci sono bozze più vecchie non inviate per la stessa botte e lo stesso proprietario.",
                    count=len(older) or None, operation_ids=sorted(older)[:10] or None)
        newer = [row[0] for row in others if row[2] == line.tank_id and row[3] == line.customer_id and row[1] != line.source_key
                 and row[5] in SENT_STATUSES and row[4] > line.operation_date]
        results.add(line, "chronological_order", not newer, "Ci sono righe già inviate più recenti per la stessa botte e lo stesso proprietario.",
                    count=len(newer) or None)


def _correction_check(results, lines):
    ticket_ids = {line.ticket_id for line in lines if line.ticket_id}
    if not ticket_ids:
        return
    pending = set(OilCorrection.objects.filter(status=OilCorrection.STATUS_PENDING, batch__ticket_id__in=ticket_ids)
                  .values_list("batch__ticket_id", flat=True))
    for line in lines:
        if line.ticket_id:
            results.add(line, "pending_correction", line.ticket_id not in pending,
                        "Una correzione dell'olio della partita è in attesa di approvazione.", ticket_id=line.ticket_id)


def _fascicolo_check(results, lines):
    from .. import thresholds
    from ..compliance import FASCICOLO_REQUIRED, evaluate_many

    wanted = [line for line in lines if ledger.code_of(line) in ("T0A", "T0B") and line.is_third_party and line.customer_id]
    by_campaign = defaultdict(set)
    for line in wanted:
        by_campaign[line.campaign_id].add(line.customer_id)
    positions, missing = {}, set()
    for campaign_id, customer_ids in by_campaign.items():
        campaign = Campaign.objects.get(pk=campaign_id)
        try:
            for customer_id, position in evaluate_many(customer_ids, campaign=campaign).items():
                positions[(campaign_id, customer_id)] = position
        except thresholds.ThresholdMissing:
            missing.add(campaign_id)
    for line in wanted:
        if line.campaign_id in missing:
            results.add(line, "fascicolo", False, "La soglia di legge del fascicolo manca: il fascicolo non si può valutare.",
                        threshold_missing=True)
            continue
        position = positions.get((line.campaign_id, line.customer_id))
        required = position is not None and any(code.get("code") == FASCICOLO_REQUIRED for code in position.codes)
        results.add(line, "fascicolo", not required, FASCICOLO_MESSAGE, customer_id=line.customer_id)


def run(lines, *, policy, request_ids=None, today=None, official=False, suggestions=None):
    """The checks of ``lines`` (``select_related`` code, customer, tank, tank_to, bottling_run,
    delivery_note, milling_batch, campaign): ``{line_id: [results]}``. ``request_ids``: the lines
    confirmed together (default: all of ``lines``), counted in the register view."""
    lines = list(lines)
    today = today or timezone.localdate()
    request_ids = set(request_ids if request_ids is not None else (line.id for line in lines))
    suggestions = suggestions or {}
    results = Results(policy, official=official)
    stock_violations = _stock_checks(results, lines, policy, request_ids)
    _pomace_stock_checks(results, lines, policy, request_ids)
    _olive_stock_checks(results, lines, policy, request_ids)
    for line in lines:
        _code_checks(results, line, suggestions)
        label, _start, _end = Campaign.bounds_for(line.operation_date)
        results.add(line, "campaign_from_date", line.campaign.label == label, "La campagna non corrisponde alla data dell'operazione.",
                    campaign=line.campaign.label, expected=label if line.campaign.label != label else None)
        if line.action != CANCEL:
            # M-4: a registration describes what happened: never a day after today (the weekly S0 is
            # dated the Sunday of its week and is registered from that day on, guida v6 p. 72)
            results.add(line, "operation_in_future", line.operation_date <= today,
                        "La data dell'operazione è successiva a oggi: registra l'operazione da quel giorno.",
                        operation_date=line.operation_date.isoformat(), today=today.isoformat())
        _unit_checks(results, line)
        _lot_checks(results, line)
        # WH-P: the olives have no category (B3's oil has)
        if ((ledger.code_of(line) not in ("", "Z") or line.needs_code) and not is_pomace(line)
                and ledger.code_of(line) not in OLIVE_ONLY_CODES):
            _category_checks(results, line, stock_violations.get(line.id, []))
        _origin_check(results, line)
        _dop_check(results, line)
        _subject_check(results, line)
        _tank_check(results, line)
        _document_check(results, line)
        _density_check(results, line)
        _deadline_check(results, line, today)
        results.add(line, "needs_review", not line.needs_review, "La riga è cambiata dopo una conferma: rivedila prima di confermarla.")
        results.add(line, "establishment_code", bool(policy.sian_establishment_code),
                    "Manca il codice dello stabilimento nelle regole SIAN.")
    _tl_t9_check(results, lines)
    _order_checks(results, lines, request_ids)
    _correction_check(results, lines)
    _fascicolo_check(results, lines)
    return {line.id: results.of(line) for line in lines}


def _originals(lines) -> dict:
    """``{line_id: the last line sent before it}`` of the revisions that update or cancel a line
    (the line the SIAN must already hold with its number)."""
    keys = {line.source_key for line in lines if line.revision > 0 and line.action in (UPDATE, CANCEL)}
    if not keys:
        return {}
    rows = list(SianOperation.objects.filter(source_key__in=keys, status__in=SENT_STATUSES).order_by("revision"))
    found = {}
    for line in lines:
        earlier = [row for row in rows if row.source_key == line.source_key and row.revision < line.revision]
        found[line.id] = earlier[-1] if earlier else None
    return found


def export_checks(lines, *, policy, official=False):
    """The checks at the export (block only): ``source_unchanged`` (the snapshot of the confirmation
    against the source now), ``original_registered`` (MEDIO 5: an update or a cancellation leaves
    only once the line it corrects is registered with its SIAN number), ``stock_non_negative`` on
    the lines sent plus those of the file, and ``establishment_code`` with an official adapter.
    ``{line_id: [failed results]}``."""
    from . import sources
    from .register import content, fresh_copy, same_content

    lines = list(lines)
    results = Results(policy, official=official)
    request_ids = {line.id for line in lines}
    originals = _originals(lines)
    for line in lines:
        if sources.is_manual_key(line.source_key):
            unchanged = True  # no fact behind it: what the office recorded is the source
        else:
            fresh = fresh_copy(line, policy=policy)
            if line.action == CANCEL:
                unchanged = fresh is None
            else:
                unchanged = fresh is not None and same_content(content(fresh), line.content_snapshot)
        results.add(line, "source_unchanged", unchanged,
                    "La sorgente è cambiata dopo la conferma: verifica e conferma di nuovo la riga.")
        if line.id in originals:
            original = originals[line.id]
            registered = original is not None and original.status in REGISTERED_STATUSES and bool(original.sian_operation_number)
            results.add(line, "original_registered", registered,
                        "La riga da rettificare non ha ancora l'esito con il numero SIAN: importa prima il suo esito.",
                        original_id=original.id if original is not None else None,
                        original_status=original.status if original is not None else None)
        if official:
            results.add(line, "establishment_code", bool(policy.sian_establishment_code),
                        "Manca il codice dello stabilimento nelle regole SIAN.")
    # a line confirmed before an oil correction would leave with the oil the correction replaces
    _correction_check(results, lines)
    if severity("stock_non_negative", policy) == BLOCK:
        _stock_checks(results, lines, policy, request_ids, export=True)
        _pomace_stock_checks(results, lines, policy, request_ids, export=True)
    if severity("olive_stock_non_negative", policy) == BLOCK:
        _olive_stock_checks(results, lines, policy, request_ids, export=True)
    return {line.id: failed(results.of(line), BLOCK) for line in lines}
