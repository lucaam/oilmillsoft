"""Pomace and vegetation water: the theoretical production of the millings, the exits and their
SIAN drafts, the inventories, the containers of the water and their age (WG-S, wave G;
docs/specs/parere-ondata-g.md §2.2-§2.3).

PLACEHOLDER written by G0 with the final signatures and a neutral behaviour. The schema is in
place (migration 0090): ``PomaceMovement``, ``PomaceInventory``, ``VegetationWaterContainer``,
``VegetationWaterMovement``, ``DeliveryNote.kind`` and the delivery note lines of kind ``pomace``,
``QueueTicket.customer_keeps_pomace``, ``SianOperation.pomace_kg``, the AdminPolicy section
``byproducts`` with ``sian_pomace_percent``, ``pomace_ownership_default``,
``pomace_value_per_tonne``; the codes G1-G9 and TG1-TG9 (G8/TG8 out of force) seeded by 0091;
the rules are WG-S's.

- ``on_milling_completed(batch, *, actor)``: called by services.milling_hooks; the
  ``theoretical_production`` movement, ``olives_kg × sian_pomace_percent / 100`` at 0.01 kg, with
  **no** SIAN line (G1/G2 are not for the production, guida v6 p. 74); the vegetation water
  ``production`` in the default container, estimated ``olives_kg / 1000 × ratio`` (the line's
  ``vegetation_water_m3_per_t``, else ``ESTIMATES``) unless measured. Without the percentage: no
  movement, a warning. Placeholder: nothing.
- ``on_milling_reopened(batch, *, actor)``: their reversals. Placeholder: nothing.

The SIAN drafts are ``pomace:<PomaceMovement id>`` and ``pomace_inventory:<PomaceInventory id>``
(services/sian/sources.py, kg in ``pomace_kg``). Seams: ``ProcessingLine.for_batch``;
``archive.store`` for the FIR and the inventory reports; ``numbering.allocate(f"ddt:{year}")`` for
a DDT of the pomace (the same series as the oil's, to be verified); the stock of a container under
its row lock (``stock_negative``); ``staff_alerts.publish("byproducts.updated", ...)``;
``audit.record("pomace.*", ...)`` with ids, kg and codes only, never the counterparty's name.
"""

from decimal import Decimal

from ..models import ProcessingLine

# §2.3: the estimates by extraction system of the Regione Campania guide (2006), for Italy an
# estimate only: m³ of vegetation water per tonne of olives, kg of wet pomace per kg of olives.
# The percolation has no figure in the guide: no estimate.
ESTIMATES = {
    ProcessingLine.SYSTEM_PRESS: (Decimal("0.650"), Decimal("0.350")),
    ProcessingLine.SYSTEM_CENTRIFUGE_2PH: (Decimal("0.150"), Decimal("0.850")),
    ProcessingLine.SYSTEM_CENTRIFUGE_3PH: (Decimal("1.000"), Decimal("0.550")),
    ProcessingLine.SYSTEM_CENTRIFUGE_2_5PH: (Decimal("0.650"), Decimal("0.550")),
}


def on_milling_completed(batch, *, actor):
    """Placeholder: no pomace and no vegetation water recorded (WG-S)."""
    return None


def on_milling_reopened(batch, *, actor):
    """Placeholder: nothing to reverse (WG-S)."""
    return None
