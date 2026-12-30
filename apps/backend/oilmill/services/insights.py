"""Queue timings and ETAs: averages of the recorded millings (or the configured
expectations), the queued partite's predicted start and end, and the 14-day charts. Read by
the staff dashboard, the tablet insights and (masked by the view) the public queue."""

import heapq
from datetime import timedelta
from decimal import Decimal

from django.utils import timezone

from ..models import AppConfiguration, MillingBatch, QueueTicket
from ..public_payloads import decimal_text
from .analytics import kg_by_day
from .partita import first_weighing

KG = Decimal("0.001")
LITERS = Decimal("0.01")
RATE = Decimal("0.01")  # kg/h, kg/day and L/h, like AppConfiguration.expected_kg_per_hour
MEASURED_MIN = 3  # millings measured before their average replaces the configured minutes
MEASURED_RECENT = 20


def _minutes_between(start_dt, end_dt):
    if not start_dt or not end_dt:
        return None
    minutes = (end_dt - start_dt).total_seconds() / 60
    if minutes < 0:
        return None
    return round(minutes, 1)


def _recent(values):
    """The latest ``MEASURED_RECENT`` measures (``values`` latest first): the window of the average and the estimate."""
    return [value for value in values if value is not None][:MEASURED_RECENT]


def _avg_or_none(values):
    """The average of the latest measures, None without one (the configured minutes are the estimates' only)."""
    recent = _recent(values)
    return round(sum(recent) / len(recent), 1) if recent else None


def _avg_or_default(values, default_value):
    cleaned = [v for v in values if v is not None]
    if not cleaned:
        return float(default_value)
    return round(sum(cleaned) / len(cleaned), 1)


def _estimate(values, configured, default):
    """``(minutes, source)``: the average of the latest measures once there are ``MEASURED_MIN`` of them,
    else the configured minutes."""
    recent = _recent(values)
    if len(recent) >= MEASURED_MIN:
        return round(sum(recent) / len(recent), 1), "measured"
    # a duration of 0 (saved before the one-minute minimum) is no duration: the default
    return float(configured if configured is not None and configured > 0 else default), "configured"


def _rate(quantity, hours):
    """``quantity`` per hour as a decimal string ("0.00" without milling hours)."""
    return decimal_text(quantity / hours if hours > 0 else 0, RATE)


def _prediction(ticket, first_delivery, *, wait, start, end):
    first = first_delivery.get(ticket.id)
    return {
        "ticket_id": ticket.id,
        "queue_number": ticket.queue_number,
        "status": ticket.status,
        # an own partita has no customer
        "customer_number": ticket.customer.customer_number if ticket.customer_id else None,
        "customer_name": ticket.customer.full_name if ticket.customer_id else None,
        "estimated_wait_minutes": round(wait, 1),
        "estimated_start_at": start.isoformat(),
        "estimated_end_at": end.isoformat(),
        "estimated_total_from_weighing_minutes": _minutes_between(first.occurred_at, start) if first else None,
    }


def build_operations_insights(now=None):
    now = now or timezone.now()

    tickets = list(
        QueueTicket.objects.select_related("customer", "batch")
        .prefetch_related("weighings")
        .order_by("position")
    )
    batches = list(
        MillingBatch.objects.select_related("ticket", "ticket__customer")
        .prefetch_related("ticket__weighings")
        .order_by("-started_at")
    )
    # A partita holds N deliveries: timings start from the first one.
    first_delivery = {t.id: first_weighing(t) for t in tickets}
    batch_first_delivery = {b.id: first_weighing(b.ticket) for b in batches if b.ticket}

    # latest first: the estimates average the recent operations
    weighing_to_queue = [_minutes_between(first_delivery[t.id].occurred_at, t.created_at)
                         for t in sorted(tickets, key=lambda t: t.created_at, reverse=True) if first_delivery[t.id]]
    queue_to_milling = [_minutes_between(b.ticket.created_at, b.started_at) for b in batches if b.ticket and b.started_at]
    milling_duration = [_minutes_between(b.started_at, b.completed_at) for b in batches if b.started_at and b.completed_at]
    total_cycle = [
        _minutes_between(batch_first_delivery[b.id].occurred_at, b.completed_at)
        for b in batches
        if batch_first_delivery.get(b.id) and b.completed_at
    ]

    config = AppConfiguration.get_current()
    avg_weighing_to_queue_actual = _avg_or_none(weighing_to_queue)
    avg_queue_to_milling_actual = _avg_or_none(queue_to_milling)
    avg_milling_minutes_actual = _avg_or_none(milling_duration)
    measured_counts = {"weighing_to_queue": len(_recent(weighing_to_queue)), "queue_to_milling": len(_recent(queue_to_milling)),
                       "milling": len(_recent(milling_duration)), "window": MEASURED_RECENT}

    avg_weighing_to_queue, weighing_to_queue_source = _estimate(weighing_to_queue, config.expected_weighing_to_queue_minutes, 15)
    avg_queue_to_milling, queue_to_milling_source = _estimate(queue_to_milling, config.expected_queue_to_milling_minutes, 25)
    avg_milling_minutes, milling_source = _estimate(milling_duration, config.expected_milling_minutes, 50)
    avg_cycle_minutes = _avg_or_default(total_cycle, avg_weighing_to_queue + avg_queue_to_milling + avg_milling_minutes)

    completed_with_duration = [
        b for b in batches if b.started_at and b.completed_at and _minutes_between(b.started_at, b.completed_at)
    ]
    # kg and litres in Decimal, sent as strings quantized like their columns (CLAUDE.md):
    # litres and rates at 2 decimals, kg at 3; minutes and counts stay numbers
    total_liters = sum((Decimal(b.oil_liters or 0) for b in completed_with_duration), Decimal("0"))
    total_kg_processed = sum((Decimal(getattr(b.ticket, "olives_kg", 0) or 0) for b in completed_with_duration), Decimal("0"))
    total_milling_minutes = sum(_minutes_between(b.started_at, b.completed_at) for b in completed_with_duration)
    total_milling_hours = Decimal(str(total_milling_minutes)) / 60 if completed_with_duration else Decimal("0")
    throughput_lph_actual = _rate(total_liters, total_milling_hours)
    throughput_kgph_actual = _rate(total_kg_processed, total_milling_hours)

    period_start = timezone.localtime(now).date() - timedelta(days=13)
    # every validated weighing of the day, as the dashboard and the revenue page (it counted
    # only the deliveries already in a partita)
    weighed_by_day = kg_by_day(period_start, period_start + timedelta(days=13))
    period_rows = []
    for offset in range(14):
        day = period_start + timedelta(days=offset)
        day_batches = [
            batch for batch in completed_with_duration
            if timezone.localtime(batch.completed_at).date() == day
        ]
        period_rows.append({
            "date": day.isoformat(),
            "label": day.strftime("%d/%m"),
            "kg": str(weighed_by_day.get(day, Decimal("0"))),
            "milling_kg": decimal_text(sum((Decimal(item.ticket.olives_kg or 0) for item in day_batches), Decimal("0")), KG),
            "oil_liters": decimal_text(sum((Decimal(item.oil_liters or 0) for item in day_batches), Decimal("0")), LITERS),
            "completed_count": len(day_batches),
        })

    milling_capacity = max(1, getattr(config, "milling_capacity", 1))
    throughput_lph = throughput_lph_actual

    milling_now = sorted(
        [t for t in tickets if t.status == QueueTicket.STATUS_MILLING],
        key=lambda t: t.position,
    )
    active_milling_count = len(milling_now)
    free_slots = max(milling_capacity - active_milling_count, 0)

    # Minutes until each milling line is free: running millings by their expected end, idle
    # lines now. Every queued partita (in queue order) takes the line that frees first and
    # keeps it for an average milling: right for any capacity, with or without running
    # millings (the closed formulas were off by one cycle in some of those cases).
    remaining_times = []
    for t in milling_now:
        batch = getattr(t, "batch", None)
        if batch and batch.started_at:
            elapsed = _minutes_between(batch.started_at, now) or 0
            remaining_times.append(max(round(avg_milling_minutes - elapsed, 1), 0))
        else:
            remaining_times.append(avg_milling_minutes)
    line_free_at = sorted(remaining_times)[:milling_capacity] + [0] * max(milling_capacity - len(remaining_times), 0)
    heapq.heapify(line_free_at)

    queued_tickets = sorted(
        [t for t in tickets if t.status == QueueTicket.STATUS_QUEUED],
        key=lambda t: t.position,
    )

    predictions = []
    for ticket in milling_now:
        # a milling partita ends an average milling after its real start (not before now)
        batch = getattr(ticket, "batch", None)
        started = batch.started_at if batch and batch.started_at else now
        predictions.append(_prediction(ticket, first_delivery, wait=0, start=started,
                                       end=max(started + timedelta(minutes=avg_milling_minutes), now)))
    for ticket in queued_tickets:
        wait_minutes = heapq.heappop(line_free_at)
        heapq.heappush(line_free_at, wait_minutes + avg_milling_minutes)
        eta_start = now + timedelta(minutes=wait_minutes)
        predictions.append(_prediction(ticket, first_delivery, wait=wait_minutes, start=eta_start,
                                       end=eta_start + timedelta(minutes=avg_milling_minutes)))
    queued_predictions = [item for item in predictions if item["status"] == QueueTicket.STATUS_QUEUED]

    return {
        "kpis": {
            "avg_weighing_to_queue_minutes": avg_weighing_to_queue,
            "avg_queue_to_milling_minutes": avg_queue_to_milling,
            "avg_milling_minutes": avg_milling_minutes,
            "avg_total_cycle_minutes": avg_cycle_minutes,
            "throughput_liters_per_hour": throughput_lph,
            "throughput_kg_per_hour_actual": throughput_kgph_actual,
            "avg_weighing_to_queue_minutes_actual": avg_weighing_to_queue_actual,
            "avg_queue_to_milling_minutes_actual": avg_queue_to_milling_actual,
            "avg_milling_minutes_actual": avg_milling_minutes_actual,
            "measured_counts": measured_counts,
            "throughput_liters_per_hour_actual": throughput_lph_actual,
            "expected_kg_per_hour": decimal_text(getattr(config, "expected_kg_per_hour", 0), RATE),
            "expected_kg_per_day": decimal_text(getattr(config, "expected_kg_per_day", 0), RATE),
            "estimates_source": {"weighing_to_queue": weighing_to_queue_source, "queue_to_milling": queue_to_milling_source,
                                 "milling": milling_source},
        },
        "queue_snapshot": {
            "queued": len(queued_tickets),
            "milling": len(milling_now),
            "milling_capacity": milling_capacity,
            "free_milling_slots": free_slots,
            "predicted_next_start_in_minutes": 0 if free_slots > 0 and queued_tickets else round(queued_predictions[0]["estimated_wait_minutes"], 1) if queued_predictions else 0,
        },
        "predictions": predictions,
        "charts": {
            "period_weights": period_rows,
            "period_milling": period_rows,
            "period_oil": period_rows,
        },
    }
