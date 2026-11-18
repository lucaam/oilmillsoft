"""SIAN side of the reconciliation (ADM-4, wave F; docs/specs/amministrazione-sian-pacchetti.md
§1.5 and §9.3).

PLACEHOLDER written by E0 with the final signatures: no SIAN register exists in wave E, so
nothing is detected and nothing is registered (``AVAILABLE = False``: the reconciliation view
shows the SIAN column as unavailable). ADM-4 completes it. The fiscal checks never read the
SIAN, and these checks never read payments and documents.

- ``detect(tickets) -> list[Finding]``: ``MILLING_WITHOUT_SIAN``, ``SIAN_OIL_MISMATCH``.
- ``oil_registered(ticket_ids) -> dict[int, dict]``: the oil of each partita as registered.

``Finding`` (§1.5): ``{"code", "subject": ("ticket"|"payment"|"document"|"sale", id),
"customer_id", "campaign_id", "details": {...}}``, with ids, amounts and kg only in ``details``.
"""

AVAILABLE = False


def detect(tickets) -> list:
    """Placeholder: no finding."""
    return []


def oil_registered(ticket_ids) -> dict:
    """Placeholder: nothing registered."""
    return {}
