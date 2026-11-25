"""Light HACCP: the registers of the self-control, the non-conformities and the compliance
documents with their expiries (WG-H, wave G; docs/specs/parere-ondata-g.md §4).

PLACEHOLDER written by G0 with the final signatures and a neutral behaviour. The schema is in
place (migration 0094): ``HaccpRegisterType`` (the ten registers of §4.2 seeded by 0095, the
obligations active), ``HaccpEntry``, ``NonConformity`` (numbered per year,
``numbering.allocate(f"nonconformity:{year}")``; closed only with a corrective action, also a
database constraint), ``ComplianceDocument``, the AdminPolicy section ``haccp``
(``haccp_retention_years`` 5, ``haccp_expiry_warning_days`` 30); the rules are WG-H's.

- ``document_alerts(day=None) -> list[dict]``: the compliance documents expired
  (``document_expired``) or expiring within ``haccp_expiry_warning_days`` on ``day`` (default
  today, Europe/Rome), ``[{"code", "document_id", "kind", "valid_to"}]``: ids and dates only, for
  the staff notifications (services.staff_alerts) and the morning digest. Placeholder: none.

The temperatures of the paste are the millings' ``MillingTemperatureReading`` (WG-Q's); the storage
room's are entries of the ``temperature`` register with configurable thresholds, no legal value.
A training certificate names a person: the ADMINS only (``ComplianceDocument.PERSONAL_KINDS``).
Seams: ``archive.store(kind=ProtectedFile.KIND_HACCP_ATTACHMENT | KIND_COMPLIANCE_DOCUMENT)``,
``views.archive.ProtectedFileView``; the forward traceability of a non-conformity from its lots'
delivery note lines; ``audit.record("haccp.*", ...)`` with ids only.
"""


def document_alerts(day=None) -> list:
    """Placeholder: no alert (WG-H)."""
    return []
