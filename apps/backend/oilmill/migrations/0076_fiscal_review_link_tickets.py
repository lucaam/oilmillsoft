"""Review of wave E, C1 (data): every link between a fiscal document and a credit names the
credit's partita (``FiscalDocumentCredit.ticket``), so the certified amount of a partita is the
sum of its links whether or not it has a credit.

Reverse: nothing to undo for the links that have a credit (0075's reverse drops the column). A
link without a credit (a partita paid only with the molenda) cannot survive the reverse of 0075,
which makes ``credit`` NOT NULL again: the reverse refuses while one exists, so that no fiscal
link is lost silently (void its document, or remove the link, first).
"""

from django.db import migrations
from django.db.models import OuterRef, Subquery


def link_tickets(apps, schema_editor):
    FiscalDocumentCredit = apps.get_model("oilmill", "FiscalDocumentCredit")
    PartitaCredit = apps.get_model("oilmill", "PartitaCredit")
    FiscalDocumentCredit.objects.filter(ticket__isnull=True, credit__isnull=False).update(
        ticket_id=Subquery(PartitaCredit.objects.filter(pk=OuterRef("credit_id")).values("ticket_id")[:1])
    )


def refuse_ticket_only_links(apps, schema_editor):
    FiscalDocumentCredit = apps.get_model("oilmill", "FiscalDocumentCredit")
    count = FiscalDocumentCredit.objects.filter(credit__isnull=True).count()
    if count:
        raise RuntimeError(
            f"{count} fiscal document links name a partita without a credit: remove them (or void their "
            "documents) before reversing 0075, which makes FiscalDocumentCredit.credit NOT NULL again."
        )


class Migration(migrations.Migration):
    dependencies = [("oilmill", "0075_fiscal_review_schema")]

    operations = [migrations.RunPython(link_tickets, refuse_ticket_only_links)]
