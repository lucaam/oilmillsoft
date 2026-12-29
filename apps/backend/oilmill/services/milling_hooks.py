"""The hooks of a milling's completion and reopening towards quality and pomace.

services.queue calls them in the move's transaction after the stock and before the SIAN hooks, so that the
T0A/T0B draft reads the "a freddo" computed here. They never raise for incomplete data and never publish."""

from . import pomace, quality


def on_milling_completed(batch, *, actor):
    quality.on_milling_completed(batch, actor=actor)
    pomace.on_milling_completed(batch, actor=actor)


def on_milling_reopened(batch, *, actor):
    quality.on_milling_reopened(batch, actor=actor)
    pomace.on_milling_reopened(batch, actor=actor)
