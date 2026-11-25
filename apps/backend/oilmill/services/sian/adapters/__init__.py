"""The registry of the SIAN export adapters (``AdminPolicy.sian_export_adapter`` names one).

``provisional_csv_v0`` is the only one today (unofficial, for the review and the manual entry on
the portal). A test or a future layout registers its own with ``register(adapter)``.
"""

from .base import Adapter, OutcomeFileInvalid, OutcomeLine
from .provisional_csv_v0 import ProvisionalCsvV0

REGISTRY = {}


def register(adapter):
    """Add ``adapter`` (an instance) to the registry under its ``code``; returns it."""
    REGISTRY[adapter.code] = adapter
    return adapter


def unregister(code):
    REGISTRY.pop(code, None)


def get(code):
    """The adapter registered as ``code``, None when there is none."""
    return REGISTRY.get(code)


def available() -> list:
    return [adapter.describe() for _code, adapter in sorted(REGISTRY.items())]


register(ProvisionalCsvV0())

__all__ = ["Adapter", "OutcomeFileInvalid", "OutcomeLine", "available", "get", "register", "unregister"]
