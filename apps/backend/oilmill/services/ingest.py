"""Batch ingest of weighings from devices and scripts (contract v2).

Idempotent per ``(source, source_ref)`` (unique in the database for non-empty refs): a
record already received is ``duplicate`` when the producer sends the same data again (a
retry after a timeout), ``conflict`` when it sends different data under the same reference;
conflicts never overwrite the stored weighing and are audited for the office.
"""

import logging
from decimal import Decimal

from django.db import DataError, IntegrityError, transaction
from django.utils import timezone

from ..models import AppConfiguration, Customer, Weighing, WeighingConfiguration
from . import pricing
from .audit import record as audit

logger = logging.getLogger(__name__)

GRAM = Decimal("0.001")
CREATED, DUPLICATE, CONFLICT, INVALID = "created", "duplicate", "conflict", "invalid"


def tare_and_net(gross, *, tare=None, net=None, box_count=None, config=None):
    """(tare, net, box_count) for ``gross``: explicit tare, else gross - net, else crates ×
    box tare (crates counted by the producer or computed from the gross weight)."""
    if tare is None and net is not None:
        tare = gross - net
    if tare is None:
        config = config or WeighingConfiguration.get_current()
        box_count = box_count or config.box_count_for(gross)
        tare = config.calculate_tare(gross, box_count=box_count)
    tare = min(max(Decimal(tare), Decimal("0")), gross)  # computed crate tare can exceed a tiny load
    return tare.quantize(GRAM), (gross - tare).quantize(GRAM), box_count


def _matches(existing, values) -> bool:
    return (
        existing.occurred_at == values["occurred_at"]
        and existing.net_kg == values["net_kg"]
        and (existing.gross_kg is None or existing.gross_kg == values["gross_kg"])
        and existing.movement_type == values["movement_type"]
    )


def _outcome(index, existing, values, actor):
    if _matches(existing, values):
        return {"index": index, "source_ref": existing.source_ref, "status": DUPLICATE, "id": existing.id}
    logger.warning("Ingest conflict on %s/%s (weighing %s)", existing.source, existing.source_ref, existing.id)
    audit(
        "weighing.ingest_conflict",
        {"weighing_id": existing.id, "source": existing.source, "source_ref": existing.source_ref,
         "stored_net_kg": str(existing.net_kg), "received_net_kg": str(values["net_kg"])},
        actor=actor,
        target=existing,
    )
    return {
        "index": index,
        "source_ref": existing.source_ref,
        "status": CONFLICT,
        "id": existing.id,
        "detail": "Riferimento già usato con dati diversi: pesata esistente non modificata.",
    }


def ingest(records, *, actor):
    """Store the validated ``records``; one outcome per record, in order."""
    config = WeighingConfiguration.get_current()
    app_config = AppConfiguration.get_current()
    results = []
    for index, item in enumerate(records):
        customer = None
        customer_code = item.get("customer_code")
        if customer_code:
            # Unknown codes stay on the weighing for the office to assign; never create
            # placeholder customers from device data.
            customer = Customer.objects.filter(customer_number=customer_code).first()

        gross = item["gross_kg"]
        tare, net, box_count = tare_and_net(gross, tare=item.get("tare_kg"), net=item.get("net_kg"), box_count=item.get("box_count"), config=config)
        raw = dict(item.get("raw") or {})
        if customer_code and customer is None:
            raw["unmatched_customer_code"] = customer_code
        source_ref = item.get("source_ref") or ""
        values = {
            "source": item["source"],
            "source_ref": source_ref,
            "customer": customer,
            "occurred_at": item["occurred_at"],
            "gross_kg": gross,
            "tare_kg": tare,
            "net_kg": net,
            "box_count": box_count,
            "movement_type": item.get("movement_type", 1),
            "raw": raw,
            # the price of the day it was weighed, from the same seam as the validation (the
            # price list once F3 completes it, decision C-1): the validation keeps a set price
            "applied_price_per_kg": pricing.default_milling_price(
                customer, timezone.localtime(item["occurred_at"]).date(), config=app_config
            ),
        }

        if source_ref:
            existing = Weighing.objects.filter(source=item["source"], source_ref=source_ref).first()
            if existing is not None:
                results.append(_outcome(index, existing, values, actor))
                continue
        try:
            with transaction.atomic():
                weighing = Weighing.objects.create(**values)
        except (IntegrityError, DataError) as exc:
            # the same reference arrived concurrently (two retries in flight) ...
            existing = Weighing.objects.filter(source=item["source"], source_ref=source_ref).first() if source_ref else None
            if existing is not None:
                results.append(_outcome(index, existing, values, actor))
                continue
            # ... or the database refused this record: say so instead of a 500 the producer
            # would resend forever
            logger.warning("Ingest record %s/%s refused by the database: %s", item["source"], source_ref, exc)
            results.append({"index": index, "source_ref": source_ref, "status": INVALID, "detail": "Record rifiutato dal database."})
            continue
        results.append({"index": index, "source_ref": source_ref, "status": CREATED, "id": weighing.id})
    return results
