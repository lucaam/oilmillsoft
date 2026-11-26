"""Fix round of wave G, HACCP (data, after the schema of 0104):

- H-1: a compliance document voided by ``record_document`` because a newer one superseded it (the
  reason "Sostituito dal documento <id>." it wrote, with that document still there) becomes
  ``superseded``: ``superseded_at`` the moment of the void, ``superseded_by`` that document, the void
  cleared. Reverse: voided again with the same reason (``voided_by`` the creator of the newer one,
  as ``record_document`` did).
- H-2: every non-conformity already there gets its version 1 ``baseline`` with the texts it has now
  (the history before this round was not kept), at its opening. Reverse: the baseline versions are
  deleted (the later versions belong to 0104's table, dropped by its reverse).
"""

import re

from django.db import migrations

SUPERSEDED = re.compile(r"^Sostituito dal documento (\d+)\.$")


def forward(apps, schema_editor):
    Document = apps.get_model("oilmill", "ComplianceDocument")
    for document in Document.objects.filter(voided_at__isnull=False, superseded_at__isnull=True).order_by("id"):
        match = SUPERSEDED.match(document.void_reason or "")
        if match is None:
            continue
        newer_id = int(match.group(1))
        if newer_id == document.id or not Document.objects.filter(pk=newer_id).exists():
            continue
        Document.objects.filter(pk=document.pk).update(
            superseded_at=document.voided_at, superseded_by_id=newer_id, voided_at=None, voided_by=None, void_reason="",
        )
    NonConformity = apps.get_model("oilmill", "NonConformity")
    Version = apps.get_model("oilmill", "NonConformityVersion")
    for nc in NonConformity.objects.filter(versions__isnull=True).order_by("id"):
        Version.objects.create(non_conformity_id=nc.id, version=1, event="baseline", recorded_at=nc.opened_at,
                               changed_fields=[], description=nc.description, immediate_action=nc.immediate_action,
                               cause=nc.cause, corrective_action=nc.corrective_action)


def backward(apps, schema_editor):
    Document = apps.get_model("oilmill", "ComplianceDocument")
    for document in Document.objects.filter(superseded_at__isnull=False).select_related("superseded_by").order_by("id"):
        Document.objects.filter(pk=document.pk).update(
            voided_at=document.superseded_at, voided_by_id=document.superseded_by.created_by_id,
            void_reason=f"Sostituito dal documento {document.superseded_by_id}.", superseded_at=None, superseded_by=None,
        )
    apps.get_model("oilmill", "NonConformityVersion").objects.filter(event="baseline").delete()


class Migration(migrations.Migration):
    dependencies = [("oilmill", "0104_wg_fix_quality_haccp")]

    operations = [migrations.RunPython(forward, backward)]
