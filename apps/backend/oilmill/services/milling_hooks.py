"""The hooks of a milling's completion and reopening towards the wave G packages (G0;
docs/specs/parere-ondata-g.md §1.2, §2.2-§2.3).

services.queue calls them in its transaction, after ``stock.on_milling_completed`` /
``stock.on_milling_reopened`` and **before** the SIAN hooks, so that the T0A/T0B draft reads the
"a freddo" eligibility computed at the completion:

- ``on_milling_completed(batch, *, actor)``: ``quality.on_milling_completed`` (WG-Q: the batch's
  ``cold_status``, ``cold_max_c``, ``cold_reasons``), then ``pomace.on_milling_completed`` (WG-S:
  the theoretical pomace and the vegetation water estimate);
- ``on_milling_reopened(batch, *, actor)``: the same packages undo what the completion did.

Contract, as for services.sian_hooks: never raise for incomplete data (a missing percentage of
pomace or a line without extraction system is a warning, not an error); never publish directly
(``staff_alerts.publish``); the audit with the actor and ids only.
"""

from . import pomace, quality


def on_milling_completed(batch, *, actor):
    quality.on_milling_completed(batch, actor=actor)
    pomace.on_milling_completed(batch, actor=actor)


def on_milling_reopened(batch, *, actor):
    quality.on_milling_reopened(batch, actor=actor)
    pomace.on_milling_reopened(batch, actor=actor)
