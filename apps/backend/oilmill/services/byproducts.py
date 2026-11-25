"""By-products: the olive pit (nocciolino) in bags, its stock and its sales (ADM-6, wave F;
docs/specs/amministrazione-sian-pacchetti.md §10.3).

PLACEHOLDER written by F0 with the final signature of §1.5 and a neutral behaviour. The schema
is in place (``ByProduct``, ``ByProductMovement``, ``ByProductSale``, ``ByProductSaleLine``,
``PriceListItem.by_product`` and the kind ``by_product``, ``ReconciliationItem.sale``; migration
0083), the rules are ADM-6's.

- ``detect_items() -> list[Finding]``: the reconciliation provider of the sales
  (services.reconciliation calls it from ``refresh(sale=...)`` and from the nightly scan, and
  syncs the items of subject ``("sale", id)``). ADM-6 returns ``SALE_WITHOUT_DOCUMENT`` for every
  sale not voided without a valid document. ``Finding`` (§1.5): ``{"code", "subject": ("sale",
  id), "customer_id", "campaign_id", "details": {...}}``, with ids, amounts and kg only.

Seams: ``thresholds.value("CASH_LIMIT", on=sold_on)``, ``pricing.applicable_price_list``,
``reconciliation.refresh(sale=sale, actor=...)`` after the writes (import services.reconciliation
inside the functions: it imports this module), ``staff_alerts.publish("byproducts.updated", ...)``.
The by-products never enter the SIAN register.
"""


def detect_items() -> list:
    """Placeholder: no finding."""
    return []
