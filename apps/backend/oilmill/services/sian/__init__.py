"""The SIAN oil register: every fact becomes a draft that an administrator reviews and confirms (four
eyes by policy) before it leaves in a file; a line sent is corrected by a linked revision or
cancelled. Nothing is sent automatically and no rule reads payments or fiscal documents (guida SIAN
v6 S-AGE-ABAA-C3-11001, DM 23/12/2013). This module holds the vocabulary shared by the package."""

from decimal import ROUND_HALF_UP, Decimal

from ... import oil_categories
from ...errors import DomainError
from ...models import AdminPolicy
from ..common import CENT

ZERO = Decimal("0.00")
REASON_MIN, REASON_MAX = 10, 300

# --- oil categories: one vocabulary, oilmill/oil_categories.py (codes, the guide's labels, the old
# names read as aliases, the categories with an origin); the SIAN numeric codes of the categories
# (guida v6 p. 97) are the official adapter's business ------------------------------------------

# --- origin: the SIAN macro-areas "1".."14" (guida v6 §7.6 p. 55); "12" DOP/IGP (Italia), "13"
# "atto a divenire DOP/IGP (Italia)", "14" DOP/IGP (estero) (§11.2 p. 104) --------------------------
ORIGIN_CODES = tuple(str(number) for number in range(1, 15))
ORIGIN_DOP_IGP = "13"
ORIGIN_CERTIFIED_CODES = frozenset({"12", "13", "14"})
# the macro-areas that need the "origine specifica" too (p. 55)
ORIGIN_SPECIFIC_CODES = frozenset({"2", "4", "6", "8", "10", "11", "12", "13", "14"})

# --- codes and what they do to the stock of (tank, owner, category) ------------------------------
LOAD_CODES = frozenset({
    "T0B", "C4", "SS",
    # the oil of an own milling (B3, B1, B2) and the bulk oil bought (C0, C1, C2)
    "B3", "B1", "B2", "C0", "C1", "C2",
})  # a load of the tank
UNLOAD_CODES = frozenset({
    "T6", "TP1", "SP", "TL", "TL1", "L", "L1",
    # the bulk oil sold (S1, S2, S3), to another site (S4), to a third party's deposit (S5)
    "S1", "S2", "S3", "S4", "S5",
})  # an unload of the tank
# the olives of the mill in the register, in ``olives_kg`` (guida v6 §8.6-§8.10): the loads (AP own harvest, A1/A2/A3 bought by area, A7 from
# another establishment, A8 returned, A14 surplus) and the unloads (B3 and B0 to the milling, A9-A12
# sold or moved, A13 losses, A15 returned to the supplier); B3 also loads its oil (LOAD_CODES).
# ``olive_stock_non_negative`` never lets the olives go below zero
OLIVE_LOAD_CODES = frozenset({"AP", "A1", "A2", "A3", "A7", "A8", "A14"})
OLIVE_UNLOAD_CODES = frozenset({"B3", "B0", "A9", "A10", "A11", "A12", "A13", "A15"})
OLIVE_CODES = OLIVE_LOAD_CODES | OLIVE_UNLOAD_CODES | {"A16"}
# the olive codes with no oil (in ``olives_kg`` only); B3 has both
OLIVE_ONLY_CODES = OLIVE_CODES - {"B3"}
# the codes of the own account that name a counterparty of the SIAN registry (ANAGFCTO): the supplier
# of the olives or of the oil, the buyer or the depositary of the oil sold; the Italian ones with its CUAA
COUNTERPARTY_CODES = frozenset({"A1", "A2", "A3", "C0", "C1", "C2", "S1", "S2", "S3", "S5"})
ITALIAN_COUNTERPARTY_CODES = frozenset({"A1", "C0", "S1"})
TRANSFER_CODES = frozenset({"T12", "T16", "M1", "M2"})  # out of ``tank`` into ``tank_to``
# a change in the same tank (category, origin, qualification): T10/O0 classify, T11/O1 change the
# category (or the qualification), T11/N the origin (guida v6 §8.11.3-4, §8.13.8)
CHANGE_CODES = frozenset({"T10", "T11", "O0", "O1", "N"})
# the codes whose category may change from the start to the end: the changes and the transfers
# (T12 and M1/M2 may change category and qualification, guida v6 pp. 69, 79)
CATEGORY_CHANGE_CODES = frozenset({"T10", "T11", "O0", "O1"}) | TRANSFER_CODES
# the codes that carry the values at the end of the operation (category, qualification, origin)
END_CODES = TRANSFER_CODES | CHANGE_CODES
# the codes a manual entry may record without a fact of the system (a classification or a change
# done on the portal, the generic Z)
MANUAL_CODES = frozenset({"T10", "O0", "T11", "O1", "Z"})
# the codes the guide forbids for the olives and the oil in the DOP/IGP circuit, among those this
# register knows (guida v6 §11.2 pp. 104-105)
DOP_FORBIDDEN_CODES = frozenset({
    "T1", "T2", "T3", "T4", "T16", "TL1", "TL2", "M2", "SS", "L1", "L2",
    # the own account's codes not usable in the DOP/IGP circuit (guida v6 §11.2 p. 105)
    "A2", "A3", "A5", "A6", "A10", "A14", "B0", "B1", "B2", "C2",
})
# the codes whose category the office may change (the loads); the others derive it
CATEGORY_EDITABLE_CODES = frozenset({"T0A", "T0B", "C4", "SS"})
# the codes whose date the office may change, within the bounds of the milling
DATE_EDITABLE_CODES = frozenset({"T0A", "T0B"})
# the pomace, in kg in ``pomace_kg`` (guida v6 §8.12, §8.13.12): G1-G9 of the mill and TG1-TG9 of the third parties; the loads (G1, G2 from
# another company, G7 a surplus) and the unloads (the rest); the exits to another company that name
# it (G3, G4: its SIAN subject code) and those with a transport document (G3, G4, G5)
POMACE_CODES = frozenset(f"{prefix}{number}" for prefix in ("G", "TG") for number in range(1, 10))
POMACE_LOAD_CODES = frozenset({"G1", "G2", "G7", "TG1", "TG2", "TG7"})
POMACE_COUNTERPARTY_CODES = frozenset({"G3", "G4"})
POMACE_DOCUMENT_CODES = frozenset({"G3", "G4", "G5", "TG3", "TG4", "TG5"})
POMACE_KEY_PREFIXES = ("pomace:", "pomace_inventory:")


def is_pomace(line) -> bool:
    """Whether ``line`` registers pomace: a G*/TG* code, or a key of the pomace (a draft whose code
    is still to choose)."""
    code = line.code.code if getattr(line, "code_id", None) else ""
    return code in POMACE_CODES or (line.source_key or "").startswith(POMACE_KEY_PREFIXES)


def names_subject(line) -> bool:
    """Whether the file names the line's customer: a third party's oil, or the counterparty of an
    own-account line or of a pomace exit to another company (ANAGFCTO)."""
    code = line.code.code if getattr(line, "code_id", None) else ""
    return bool(line.is_third_party) or code in COUNTERPARTY_CODES or code in POMACE_COUNTERPARTY_CODES


# --- statuses (SianOperation) --------------------------------------------------------------------
DRAFT = "draft"
AWAITING_SECOND = "awaiting_second"
CONFIRMED = "confirmed"
EXPORTED = "exported"
ACCEPTED = "accepted"
ACCEPTED_WITH_ERRORS = "accepted_with_errors"
REJECTED = "rejected"
CANCELLED = "cancelled"
OPEN_STATUSES = (DRAFT, AWAITING_SECOND, CONFIRMED)  # not sent yet
SENT_STATUSES = (EXPORTED, ACCEPTED, ACCEPTED_WITH_ERRORS)  # at the SIAN (a manual entry is ``accepted``)
REGISTERED_STATUSES = (ACCEPTED, ACCEPTED_WITH_ERRORS)

INSERT, UPDATE, CANCEL = "insert", "update", "cancel"


class SianError(DomainError):
    """A SIAN operation refused: HTTP ``status``, a stable ``code``, ``extra`` data (ids, kg,
    codes and states only). The views answer ``{"detail", "code", **extra}``."""

    default_detail = "Operazione sul registro SIAN non consentita."


def current_policy():
    """The AdminPolicy for a read: the row, or its defaults while it was never saved (a read never
    creates it)."""
    return AdminPolicy.objects.filter(pk=1).first() or AdminPolicy()


def quantize(value):
    return None if value is None else Decimal(value).quantize(CENT, rounding=ROUND_HALF_UP)


def normalize_category(value) -> str:
    """The category in the shared vocabulary (``oil_categories.normalize``: an old name mapped, an
    unknown value kept as it is so that the checks show it)."""
    return oil_categories.normalize(value)


def clean_reason(reason, *, required=True, code="reason_required"):
    """A reason of 10 to 300 characters after the trim (``""`` when optional and empty)."""
    value = reason.strip() if isinstance(reason, str) else ""
    if not value and not required:
        return ""
    if len(value) < REASON_MIN or len(value) > REASON_MAX:
        raise SianError(400, code, f"Indica un motivo da {REASON_MIN} a {REASON_MAX} caratteri.",
                        min_length=REASON_MIN, max_length=REASON_MAX)
    return value
