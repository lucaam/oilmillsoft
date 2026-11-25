"""The categories of the oil: one vocabulary for bottling (ADM-3), the SIAN registry (ADM-4) and
whatever else names them (domain review of wave F, M1; docs/specs/amministrazione-parere-ondata-f.md).

A mill produces only virgin oils, by mechanical means (guida SIAN v6 p. 68): extra virgin, virgin,
lampante, or still awaiting the classification (p. 77, the default of a milling). The olive oil
(a blend of refined and virgin oils) and the olive-pomace oil come from a refinery (M3/T26, M4/T27,
TR2: pp. 69, 78, 81): they never come out of a conto-terzi milling, so they are not here; a future
own-account trade would add them.

The labels are the guide's wording (pp. 55, 79). The SIAN numeric codes of the categories (p. 97)
are the official adapter's business, not this module's.

    normalize("extra_virgin")  -> "evo"      (old names of the packages, kept readable)
    label("evo")               -> "Olio extra vergine di oliva"
    is_known("olive_oil")      -> False
"""

EVO = "evo"
VIRGIN = "virgin"
LAMPANTE = "lampante"
PENDING = "pending"  # "in attesa di classificazione" (guida v6 p. 77)

LABELS = {
    EVO: "Olio extra vergine di oliva",
    VIRGIN: "Olio di oliva vergine",
    LAMPANTE: "Olio di oliva lampante",
    PENDING: "Olio in attesa di classificazione",
}
CODES = tuple(LABELS)

# the default category of a milling (T0A/T0B): the analysis comes later (guida v6 p. 77)
DEFAULT = PENDING
# the categories that may be packaged and sold at retail (Reg. UE 1308/2013 all. VII parte VIII,
# to be verified): never the lampante; "pending" only with a confirmation (ICQRF question)
PACKAGEABLE = frozenset({EVO, VIRGIN})
# the categories that carry an origin in the register (guida v6 §7.6 p. 55): not the lampante
WITH_ORIGIN = frozenset({EVO, VIRGIN, PENDING})

# names used before this module (ADM-3's BottlingRun.category, ADM-4's aliases): read, never written
ALIASES = {
    "extra_virgin": EVO, "extravergine": EVO, "extra-virgin": EVO, "ev": EVO,
    "vergine": VIRGIN, "lampante_oil": LAMPANTE,
    "unclassified": PENDING, "in_attesa": PENDING, "awaiting_classification": PENDING, "pending_classification": PENDING,
}


def normalize(value) -> str:
    """The code of a category from a code or an old name ("" stays ""; an unknown name stays as it
    is, so that a check can refuse it)."""
    if value is None:
        return ""
    text = str(value).strip().lower()
    return ALIASES.get(text, text)


def is_known(value) -> bool:
    return normalize(value) in LABELS


def label(value) -> str:
    """The guide's wording of a category ("" for an unknown one)."""
    return LABELS.get(normalize(value), "")
