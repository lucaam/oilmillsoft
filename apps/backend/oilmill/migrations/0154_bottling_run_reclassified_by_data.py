"""The lots a classification took out of "in attesa" before 0150 get it in ``reclassified_by``, so that its reversal
puts them back: only where the lot's audit names its tank, day and categories and one live classification matches
them. Backwards nothing changes: the links are as the code writes them, and the field is 0150's."""

from django.db import migrations

PENDING = "pending"


def forward(apps, schema_editor):
    AuditEvent = apps.get_model("oilmill", "AuditEvent")
    BottlingRun = apps.get_model("oilmill", "BottlingRun")
    OilClassification = apps.get_model("oilmill", "OilClassification")
    runs = BottlingRun.objects.filter(reclassified_by__isnull=True, reversed_at__isnull=True).exclude(category__in=("", PENDING))
    for run in runs.only("id", "category", "owner_id").iterator():
        event = (AuditEvent.objects.filter(event_type="bottling.lot_reclassified", payload__run_id=run.id)
                 .order_by("-id").only("id", "created_at", "payload").first())
        payload = (event.payload or {}) if event is not None else {}
        # the lot's latest reclassification gave it its category (a reversal's goes from it back to pending)
        if payload.get("category_from") != PENDING or payload.get("category_to") != run.category:
            continue
        if not payload.get("tank_id") or not payload.get("classified_on"):
            continue
        matches = OilClassification.objects.filter(
            tank_id=payload["tank_id"], owner_id=run.owner_id, classified_on=payload["classified_on"], category_from=PENDING,
            category_to=run.category, reversed_at__isnull=True, created_at__lte=event.created_at,
        )
        if payload.get("classification_id"):
            matches = matches.filter(pk=payload["classification_id"])
        found = list(matches.values_list("id", flat=True)[:2])
        if len(found) == 1:
            BottlingRun.objects.filter(pk=run.pk).update(reclassified_by_id=found[0])


class Migration(migrations.Migration):

    dependencies = [
        ("oilmill", "0153_audit_queue_advance_oil_regulatory"),
    ]

    operations = [
        migrations.RunPython(forward, migrations.RunPython.noop),
    ]
