"""Allow-listed payloads for the anonymous public endpoints (TV queue, QR landing page).

Public screens are visible to anybody in the mill yard and ticket/weighing ids are
sequential, so nothing built here may contain a customer's full name, tax code, VAT
number, phone or address. Add fields only by extending the allow-lists below.
"""

PUBLIC_PREDICTION_FIELDS = (
    "ticket_id",
    "queue_number",
    "estimated_wait_minutes",
    "estimated_start_at",
    "estimated_end_at",
)
PUBLIC_KPI_FIELDS = ("avg_milling_minutes",)
PUBLIC_SNAPSHOT_FIELDS = ("queued", "milling", "free_milling_slots", "predicted_next_start_in_minutes")


def mask_customer_name(customer) -> str:
    """'Mario Rossi' -> 'M*** R***'. Robust to extra/trailing spaces and missing names."""
    if customer is None:
        return "Cliente"
    raw = customer.full_name or f"{customer.first_name or ''} {customer.last_name or ''}"
    parts = raw.split()
    if len(parts) >= 2:
        return f"{parts[0][0]}*** {parts[-1][0]}***"
    if parts:
        return f"{parts[0][0]}***"
    number = str(customer.customer_number or "").strip()
    return f"{number[0]}***" if number else "Cliente"


def public_prediction(prediction):
    if not prediction:
        return None
    return {key: prediction.get(key) for key in PUBLIC_PREDICTION_FIELDS}


def public_insights(insights) -> dict:
    insights = insights or {}
    kpis = insights.get("kpis") or {}
    snapshot = insights.get("queue_snapshot") or {}
    return {
        "kpis": {key: kpis.get(key) for key in PUBLIC_KPI_FIELDS},
        "queue_snapshot": {key: snapshot.get(key) for key in PUBLIC_SNAPSHOT_FIELDS},
        "predictions": [public_prediction(item) for item in insights.get("predictions", [])],
    }
