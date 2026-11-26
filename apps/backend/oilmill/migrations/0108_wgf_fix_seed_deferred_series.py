"""Wave G, WG-F fix round (data; domain review F-2): the series ``D`` of the deferred invoices (TD24).

A TD24 is dated in the month of its operations and issued by the 15th of the next one: in the
series ``A`` it would follow, with an earlier date, the TD01 already issued this month, and the
generation refuses a date before the previous one of the series (``date_before_previous``). The
drafts of a TD24 take ``D`` by default (services.einvoicing.drafts.DEFERRED_SERIES); ``A`` still
numbers TD24 for whoever chooses it. Whether the deferred invoices may have their own series is a
question for the commercialista (parere ondata G §3.11, question 5).

A row already present (same code) is left alone. Reverse: ``D`` is deleted unless an e-invoice uses it.
"""

from django.db import migrations

SERIES = {"code": "D", "description": "Fatture differite (TD24)", "self_invoice": False, "document_types": ["TD24"]}


def seed(apps, schema_editor):
    fields = dict(SERIES)
    apps.get_model("oilmill", "EInvoiceSeries").objects.get_or_create(code=fields.pop("code"), defaults=fields)


def unseed(apps, schema_editor):
    EInvoiceSeries = apps.get_model("oilmill", "EInvoiceSeries")
    used = apps.get_model("oilmill", "EInvoice").objects.values_list("series_id", flat=True)
    EInvoiceSeries.objects.filter(code=SERIES["code"]).exclude(pk__in=used).delete()


class Migration(migrations.Migration):
    dependencies = [("oilmill", "0107_wgs_fix_national_wet_pomace_note")]

    operations = [migrations.RunPython(seed, unseed)]
