"""The categories of the oil, one vocabulary for bottling, the SIAN register and the labels. A mill
produces only virgin oils (guida SIAN v6 p. 68): extra virgin, virgin, lampante, or "in attesa di
classificazione" (p. 77); refined oils never come out of a milling. The labels are the guide's
wording (pp. 55, 79); the old names are read as aliases."""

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

# older names of the categories (BottlingRun.category, the register's aliases): read, never written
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
