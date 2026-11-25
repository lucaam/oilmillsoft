"""The SIAN oil register (ADM-4, wave F; docs/specs/amministrazione-parere-ondata-f.md §2, which
prevails, and docs/specs/amministrazione-sian-pacchetti.md §9).

Every fact of the system that goes in the register is born as a draft (services.sian_hooks, the
``rebuild``); an administrator selects it, reviews it and confirms it with their name (four eyes
by policy); the confirmed lines leave in a file through an export adapter, the outcome comes back
line by line; a line sent is immutable and is corrected with a linked revision (``update``) or
cancelled (``cancel``, with the original's quantities). Nothing is ever sent automatically
(owner's decision), and no rule here reads payments or fiscal documents.

Modules:
- ``sources``: the facts and what each one registers (``spec_for(source_key)``);
- ``register``: the life of the lines of a source key (create, update, invalidate a
  confirmation, revisions, cancellations), the internal progressive, the ``rebuild``;
- ``checks``: the checks before the confirmation and the export, with the register view of the
  stock per (tank, owner, category);
- ``review``: the office's actions (edit, check, confirm, withdraw, discard, revision, manual
  entry), the codes, the subject code, the policy, the deadlines;
- ``submissions``: the file of the confirmed lines and its outcome;
- ``adapters``: the export formats (``provisional_csv_v0``);
- ``bodies``: the lines and the submissions as the API gives them.

The vocabulary below is shared by all of them.
"""

from decimal import ROUND_HALF_UP, Decimal

CENT = Decimal("0.01")
ZERO = Decimal("0.00")
REASON_MIN, REASON_MAX = 10, 300

# --- oil categories (the SIAN list of categories is not verified: guida v6 p. 97, ICQRF 9) -----
CATEGORY_EVO = "evo"
CATEGORY_VIRGIN = "virgin"
CATEGORY_LAMPANTE = "lampante"
CATEGORY_PENDING = "pending"  # "in attesa di classificazione" (guida v6 p. 77)
CATEGORIES = {
    CATEGORY_EVO: "Olio extravergine di oliva",
    CATEGORY_VIRGIN: "Olio vergine di oliva",
    CATEGORY_LAMPANTE: "Olio lampante",
    CATEGORY_PENDING: "In attesa di classificazione",
}
# the names another package may use for the same category (ADM-3's BottlingRun.category)
CATEGORY_ALIASES = {
    "extravergine": CATEGORY_EVO, "extra_virgin": CATEGORY_EVO, "extra-virgin": CATEGORY_EVO, "ev": CATEGORY_EVO,
    "vergine": CATEGORY_VIRGIN, "lampante_oil": CATEGORY_LAMPANTE, "unclassified": CATEGORY_PENDING,
    "in_attesa": CATEGORY_PENDING, "awaiting_classification": CATEGORY_PENDING, "pending_classification": CATEGORY_PENDING,
}
# the categories that need the origin in the register (guida v6 §7.6 p. 55)
ORIGIN_CATEGORIES = frozenset({CATEGORY_EVO, CATEGORY_VIRGIN, CATEGORY_PENDING})
DEFAULT_CATEGORY = CATEGORY_PENDING

# --- origin: the SIAN macro-areas "1".."14"; "13" is the DOP/IGP "atto a divenire" -------------
ORIGIN_CODES = tuple(str(number) for number in range(1, 15))
ORIGIN_DOP_IGP = "13"

# --- codes and what they do to the stock of (tank, owner, category) ------------------------------
LOAD_CODES = frozenset({"T0B", "C4", "SS"})  # a load of the tank
UNLOAD_CODES = frozenset({"T6", "TP1", "SP", "TL", "TL1", "L", "L1"})  # an unload of the tank
TRANSFER_CODES = frozenset({"T12", "T16", "M1", "M2"})  # out of ``tank`` into ``tank_to``
CHANGE_CODES = frozenset({"T10", "T11", "O1", "N"})  # a change in the same tank (category, origin, qualification)
# the codes whose category the office may change (decision 4: the loads); the others derive it
CATEGORY_EDITABLE_CODES = frozenset({"T0A", "T0B", "C4", "SS"})
# the codes whose date the office may change (decision 3), within the bounds of the milling
DATE_EDITABLE_CODES = frozenset({"T0A", "T0B"})
BATCH_CODES = ("T0A", "T0B")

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


class SianError(Exception):
    """A SIAN operation refused: HTTP ``status``, a stable ``code``, ``extra`` data (ids, kg,
    codes and states only). The views answer ``{"detail", "code", **extra}``."""

    def __init__(self, status, code, detail=None, **extra):
        super().__init__(detail or "Operazione sul registro SIAN non consentita.")
        self.status = status
        self.code = code
        self.extra = extra

    def as_dict(self):
        return {"detail": str(self), "code": self.code, **self.extra}


def quantize(value):
    return None if value is None else Decimal(value).quantize(CENT, rounding=ROUND_HALF_UP)


def text(value):
    """A quantity as the API and the files give it: a string with 2 decimals (None stays None)."""
    return None if value is None else str(quantize(value))


def normalize_category(value) -> str:
    """The category in this vocabulary (an alias of another package mapped, an unknown value kept
    as it is so that the checks show it)."""
    value = (value or "").strip().lower()
    return CATEGORY_ALIASES.get(value, value)


def clean_reason(reason, *, required=True, code="reason_required"):
    """A reason of 10 to 300 characters after the trim (``""`` when optional and empty)."""
    value = reason.strip() if isinstance(reason, str) else ""
    if not value and not required:
        return ""
    if len(value) < REASON_MIN or len(value) > REASON_MAX:
        raise SianError(400, code, f"Indica un motivo da {REASON_MIN} a {REASON_MAX} caratteri.",
                        min_length=REASON_MIN, max_length=REASON_MAX)
    return value
