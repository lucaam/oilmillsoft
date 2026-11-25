"""Bottling on request: formats, requests, bottling runs with their unique lot (ADM-3, wave F;
docs/specs/amministrazione-sian-pacchetti.md §8.3).

PLACEHOLDER written by F0: the schema is in place (``PackagingFormat``, ``BottlingOrder`` and
``BottlingOrderLine``, ``BottlingRun`` and ``BottlingRunLine``; the AdminPolicy section
``bottling``; migrations 0079 and 0080), the rules are ADM-3's. Nothing calls this module yet:
the views of views/bottling.py do. Its own seams, already in place:

- ``stock.move(kind=TankMovement.KIND_BOTTLING_UNLOAD, owner=<customer>, kg=bulk_kg,
  liters=liters_obtained, ...)`` and ``stock.reverse(...)`` for the run's movement (409
  ``stock_negative`` when the owner's stock in the tank is not enough);
- ``numbering.allocate(f"lot:{yy}")`` for the lot number, the last lock taken (§1.4: order,
  tank, then the counter);
- ``sian_hooks.on_bottling_run(run, *, actor)`` and ``on_bottling_run_reversed(run, *, actor)``,
  after the writes, in the same transaction;
- ``staff_alerts.publish("bottling.updated", order_id=...)``; ``audit.record`` with the actor.

Rules to remember: litres = units × the format's capacity (quantize 0.01), never kg / density;
``density_implied`` = bulk_kg / liters_obtained (4 decimals), a warning outside the policy's
range; one owner, one tank, one day per lot; a lot number is never reused.
"""
