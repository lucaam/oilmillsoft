"""The register lines written before 0162, sent ones included, get the moment of their fact (what the sync writes since,
``services.sian.sources``'s ``moment`` of each kind, frozen here), so that the order within a day holds for them too. Only
``fact_at`` is written: it is not what the SIAN receives, so no revision and no event. A line by hand without a fact takes
its recording, within its day. Backwards nothing changes: the moments are the facts'."""

import re
from datetime import datetime, time
from zoneinfo import ZoneInfo

from django.db import migrations
from django.db.models import F

ROME = ZoneInfo("Europe/Rome")
KEY = re.compile(
    r"^(?:batch:(?P<batch>\d+):\w+|movement:(?P<movement>\d+)|mix:(?P<mix>\d+)|run:(?P<run>\d+)(?P<labelling>:TL2)?"
    r"|ddt:(?P<ddt>\d+):run:\d+|settlement:(?P<settlement>\d+):c4|declass:(?P<declass>\d+):.+"
    r"|classification:(?P<classification>\d+)(?::run:\d+)?|manual:[0-9a-f]{32}|pomace:(?P<pomace>\d+)"
    r"|pomace_inventory:(?P<pomace_inventory>\d+)|intake:(?P<intake>\d+)|intake_day:\d+:\d{8}|sale:(?P<sale>\d+)"
    r"|retail:\d+:.+|fg_movement:(?P<fg_movement>\d+)|dop_cert:(?P<dop_cert>\d+))$"
)


def _end_of(day):
    return datetime.combine(day, time.max, tzinfo=ROME)


def _within(day, moment):
    """``moment`` within the local day ``day``: its start at the earliest, its end at the latest."""
    return max(datetime.combine(day, time.min, tzinfo=ROME), min(moment, _end_of(day)))


def forward(apps, schema_editor):
    model = apps.get_model
    lines = list(model("oilmill", "SianOperation").objects.filter(fact_at__isnull=True)
                 .only("id", "source_key", "operation_date", "created_at"))
    groups = {line.id: (KEY.fullmatch(line.source_key or "") or None) for line in lines}

    def ids(name):
        return {int(match.group(name)) for match in groups.values() if match is not None and match.group(name)}

    def moments(name, app_model, field):
        return dict(model("oilmill", app_model).objects.filter(pk__in=ids(name)).values_list("id", field)) if ids(name) else {}

    found = {
        "batch": moments("batch", "MillingBatch", "completed_at"),
        "movement": moments("movement", "TankMovement", "moved_at"),
        "mix": moments("mix", "TankMovement", "moved_at"),
        "declass": moments("declass", "TankMovement", "moved_at"),
        "settlement": moments("settlement", "OilSettlement", "delivered_at"),
        "pomace": moments("pomace", "PomaceMovement", "occurred_at"),
        "intake": moments("intake", "OliveIntake", "received_at"),
        "sale": moments("sale", "BulkOilSaleLine", "sale__delivered_at"),
        "fg_movement": moments("fg_movement", "FinishedGoodsMovement", "occurred_at"),
        "dop_cert": moments("dop_cert", "DopCertification", "certified_at"),
    }
    runs = {pk: (performed, labelled) for pk, performed, labelled in model("oilmill", "BottlingRun").objects.filter(
        pk__in=ids("run")).values_list("id", "performed_at", "labelled_at")}
    # a DDT at its creation, within the day it is issued on
    notes = {pk: _within(day, created) for pk, day, created in model("oilmill", "DeliveryNote").objects.filter(pk__in=ids("ddt")).values_list(
                 "id", "issued_on", "created_at")}
    classified = {pk: at or min(_end_of(day), created) for pk, at, day, created in model("oilmill", "OilClassification").objects
                  .filter(pk__in=ids("classification")).values_list("id", "classified_at", "classified_on", "created_at")}
    counted = {}
    for inventory_id, occurred in (model("oilmill", "PomaceMovement").objects.filter(
            inventory_id__in=ids("pomace_inventory"), kind__in=["loss", "surplus"]).order_by("inventory_id", "id")
            .values_list("inventory_id", "occurred_at")):
        counted.setdefault(inventory_id, occurred)
    daily = {}
    # a supplier's day at its first live intake (its first at all when every one is voided)
    for key, received in (model("oilmill", "OliveIntake").objects.filter(sian_key__startswith="intake_day:")
                          .order_by(F("voided_at").asc(nulls_first=True), "received_at").values_list("sian_key", "received_at")):
        daily.setdefault(key, received)

    changed = []
    for line in lines:
        match = groups[line.id]
        key = line.source_key or ""
        if match is None:
            continue
        if key.startswith("manual:"):
            moment = line.created_at if line.created_at and line.created_at.astimezone(ROME).date() == line.operation_date else (
                _end_of(line.operation_date))
        elif key.startswith("intake_day:"):
            moment = daily.get(key)
        elif key.startswith("retail:"):
            moment = datetime.combine(line.operation_date, time(23, 59), tzinfo=ROME)
        elif match.group("run"):
            performed, labelled = runs.get(int(match.group("run")), (None, None))
            moment = labelled if match.group("labelling") else performed
        elif match.group("ddt"):
            moment = notes.get(int(match.group("ddt")))
        elif match.group("classification"):
            moment = classified.get(int(match.group("classification")))
        elif match.group("pomace_inventory"):
            moment = counted.get(int(match.group("pomace_inventory")))
        else:
            name = next(name for name in found if match.group(name))
            moment = found[name].get(int(match.group(name)))
        if moment is not None:
            line.fact_at = moment
            changed.append(line)
    model("oilmill", "SianOperation").objects.bulk_update(changed, ["fact_at"], batch_size=500)


class Migration(migrations.Migration):

    dependencies = [
        ("oilmill", "0163_oil_classification_classified_at_data"),
    ]

    operations = [
        migrations.RunPython(forward, migrations.RunPython.noop),
    ]
