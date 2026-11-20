"""Review of wave E, D1 and C2 (data): the four ``payment_reminder`` templates seeded by 0067
say that the amounts include VAT, and their payment methods come from ``{payment_methods}``
(services.notices), which leaves out cash when the customer's open total is at or above
``CASH_LIMIT`` (D.Lgs. 231/2007 art. 49): a reminder never proposes a payment the law forbids.

Only a template still holding the text of 0067 is changed: one an administrator edited is left
alone (services.notices skips a reminder whose text proposes cash above the limit). Reverse: a
template holding the new text gets the text of 0067 back.
"""

from django.db import migrations

EVENT = "payment_reminder"

# (channel, language, the text of 0067, the new text)
TEXTS = (
    (
        "email",
        "it",
        "Gentile cliente,\n"
        "le inviamo il riepilogo della partita n. {queue_number}: importo {amount_due} €, con scadenza il {due_date}.\n"
        "In totale risultano da saldare {open_total} € (partite aperte: {partita_count}).\n"
        "Può saldare presso {mill_name} in contanti, con carta (POS) o con bonifico.\n"
        "Se ha già provveduto, non tenga conto di questo messaggio.\n",
        "Gentile cliente,\n"
        "le inviamo il riepilogo della partita n. {queue_number}: importo {amount_due} € IVA inclusa, "
        "con scadenza il {due_date}.\n"
        "In totale risultano da saldare {open_total} € IVA inclusa (partite aperte: {partita_count}).\n"
        "Può saldare presso {mill_name} {payment_methods}.\n"
        "Se ha già provveduto, non tenga conto di questo messaggio.\n",
    ),
    (
        "sms",
        "it",
        "{mill_name}: riepilogo partita n. {queue_number}, importo {amount_due} €, scadenza {due_date}. "
        "Totale da saldare {open_total} € (partite aperte: {partita_count}), in contanti, con POS o bonifico.",
        "{mill_name}: riepilogo partita n. {queue_number}, importo {amount_due} € IVA inclusa, scadenza {due_date}. "
        "Totale da saldare {open_total} € IVA inclusa (partite aperte: {partita_count}), {payment_methods}.",
    ),
    (
        "email",
        "en",
        "Dear customer,\n"
        "here is the summary of batch no. {queue_number}: amount {amount_due} EUR, due on {due_date}.\n"
        "The total still to be paid is {open_total} EUR (open batches: {partita_count}).\n"
        "You can pay at {mill_name} in cash, by card or by bank transfer.\n"
        "If you have already paid, please disregard this message.\n",
        "Dear customer,\n"
        "here is the summary of batch no. {queue_number}: amount {amount_due} EUR including VAT, due on {due_date}.\n"
        "The total still to be paid is {open_total} EUR including VAT (open batches: {partita_count}).\n"
        "You can pay at {mill_name} {payment_methods}.\n"
        "If you have already paid, please disregard this message.\n",
    ),
    (
        "sms",
        "en",
        "{mill_name}: summary of batch no. {queue_number}, amount {amount_due} EUR, due {due_date}. "
        "Total to be paid {open_total} EUR (open batches: {partita_count}), in cash, by card or bank transfer.",
        "{mill_name}: summary of batch no. {queue_number}, amount {amount_due} EUR incl. VAT, due {due_date}. "
        "Total to be paid {open_total} EUR incl. VAT (open batches: {partita_count}), {payment_methods}.",
    ),
)


def _swap(apps, *, forward):
    NotificationTemplate = apps.get_model("oilmill", "NotificationTemplate")
    for channel, language, old, new in TEXTS:
        source, target = (old, new) if forward else (new, old)
        NotificationTemplate.objects.filter(event=EVENT, channel=channel, language=language, body=source).update(body=target)


def update_texts(apps, schema_editor):
    _swap(apps, forward=True)


def restore_texts(apps, schema_editor):
    _swap(apps, forward=False)


class Migration(migrations.Migration):
    dependencies = [("oilmill", "0077_fiscal_review_seed_vat_rate")]

    operations = [migrations.RunPython(update_texts, restore_texts)]
