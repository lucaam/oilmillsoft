"""F8, notices (data): the "olio pronto" templates, Italian and English, email and SMS.

Placeholders are those of services.notices ({mill_name}, {customer_number}, {first_name},
{queue_number}, {campaign}, {oil_kg}, {oil_liters}, {yield_percent}, {completed_at},
{portal_url}); the administrators edit the texts. A template that already exists is left
alone. Reverse: the four templates of the event are deleted.
"""

from django.db import migrations

EVENT = "oil_ready"
TEMPLATES = (
    (
        "email",
        "it",
        "Olio pronto per il ritiro - {mill_name}",
        "Buongiorno {first_name},\n"
        "la molitura della partita n. {queue_number} (campagna {campaign}) è stata completata il {completed_at}.\n"
        "Olio prodotto: {oil_kg} kg ({oil_liters} L), resa {yield_percent} %.\n"
        "Può ritirarlo presso {mill_name}. Lo stato della partita è qui: {portal_url}\n",
    ),
    (
        "sms",
        "it",
        "",
        "{mill_name}: olio pronto, partita n. {queue_number}: {oil_kg} kg ({oil_liters} L), resa {yield_percent} %. "
        "Dettagli: {portal_url}",
    ),
    (
        "email",
        "en",
        "Your oil is ready - {mill_name}",
        "Hello {first_name},\n"
        "the milling of lot no. {queue_number} (campaign {campaign}) was completed on {completed_at}.\n"
        "Oil produced: {oil_kg} kg ({oil_liters} L), yield {yield_percent} %.\n"
        "You can collect it at {mill_name}. The status of the lot is here: {portal_url}\n",
    ),
    (
        "sms",
        "en",
        "",
        "{mill_name}: your oil is ready, lot no. {queue_number}: {oil_kg} kg ({oil_liters} L), yield {yield_percent} %. "
        "Details: {portal_url}",
    ),
)


def seed_templates(apps, schema_editor):
    NotificationTemplate = apps.get_model("oilmill", "NotificationTemplate")
    for channel, language, subject, body in TEMPLATES:
        NotificationTemplate.objects.get_or_create(
            event=EVENT, channel=channel, language=language, defaults={"subject": subject, "body": body}
        )


def remove_templates(apps, schema_editor):
    NotificationTemplate = apps.get_model("oilmill", "NotificationTemplate")
    for channel, language, _subject, _body in TEMPLATES:
        NotificationTemplate.objects.filter(event=EVENT, channel=channel, language=language).delete()


class Migration(migrations.Migration):
    dependencies = [("oilmill", "0055_notifications_consent")]

    operations = [migrations.RunPython(seed_templates, remove_templates)]
