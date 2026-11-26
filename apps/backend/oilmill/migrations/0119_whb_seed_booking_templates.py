"""Wave H, WH-B (data; docs/specs/parere-ondata-h.md §3.2 points 3 and 8): the templates of the
booking's service messages, Italian and English, email and SMS: the contact's verification code
(``booking_verification``), the confirmation (``booking_confirmed``), the reminder of the day before
(``booking_reminder``) and the cancellation (``booking_cancelled``). Service messages only, never
marketing (their legal basis stays a question for the privacy consultant, §3.6).

Placeholders are those of services.notices for these events ({mill_name}, {booking_code},
{slot_date}, {slot_time}, {line_name}, {estimated_kg}, and {verification_code}, {verification_minutes}
for the code); no name, no link: the management link exists only in the answer to the request (its
token is kept hashed). The administrators edit the texts. A template that already exists is left
alone. Reverse: the sixteen templates of the four events are deleted.
"""

from django.db import migrations

TEMPLATES = (
    # (event, channel, language, subject, body)
    (
        "booking_verification", "sms", "it", "",
        "{mill_name}: il codice per confermare la prenotazione {booking_code} è {verification_code}. "
        "Vale {verification_minutes} minuti.",
    ),
    (
        "booking_verification", "email", "it", "Codice di conferma della prenotazione - {mill_name}",
        "Buongiorno,\nil codice per confermare la prenotazione {booking_code} del {slot_date} alle {slot_time} è "
        "{verification_code}.\nVale {verification_minutes} minuti. Se non ha chiesto lei la prenotazione, ignori questo messaggio.\n",
    ),
    (
        "booking_verification", "sms", "en", "",
        "{mill_name}: the code to confirm booking {booking_code} is {verification_code}. "
        "It is valid for {verification_minutes} minutes.",
    ),
    (
        "booking_verification", "email", "en", "Booking confirmation code - {mill_name}",
        "Hello,\nthe code to confirm booking {booking_code} on {slot_date} at {slot_time} is {verification_code}.\n"
        "It is valid for {verification_minutes} minutes. If you did not ask for this booking, ignore this message.\n",
    ),
    (
        "booking_confirmed", "sms", "it", "",
        "{mill_name}: prenotazione {booking_code} confermata per il {slot_date} alle {slot_time} ({line_name}), "
        "circa {estimated_kg} kg di olive.",
    ),
    (
        "booking_confirmed", "email", "it", "Prenotazione confermata - {mill_name}",
        "Buongiorno,\nla prenotazione {booking_code} è confermata per il {slot_date} alle {slot_time} sulla linea "
        "{line_name}, per circa {estimated_kg} kg di olive.\nAll'arrivo indichi il codice {booking_code} all'accettazione.\n",
    ),
    (
        "booking_confirmed", "sms", "en", "",
        "{mill_name}: booking {booking_code} confirmed for {slot_date} at {slot_time} ({line_name}), "
        "about {estimated_kg} kg of olives.",
    ),
    (
        "booking_confirmed", "email", "en", "Booking confirmed - {mill_name}",
        "Hello,\nbooking {booking_code} is confirmed for {slot_date} at {slot_time} on line {line_name}, for about "
        "{estimated_kg} kg of olives.\nOn arrival, give the code {booking_code} at the reception.\n",
    ),
    (
        "booking_reminder", "sms", "it", "",
        "{mill_name}: promemoria, domani {slot_date} alle {slot_time} la molitura prenotata {booking_code}.",
    ),
    (
        "booking_reminder", "email", "it", "Promemoria della prenotazione - {mill_name}",
        "Buongiorno,\nle ricordiamo la molitura prenotata {booking_code} di domani {slot_date} alle {slot_time} sulla "
        "linea {line_name}.\n",
    ),
    (
        "booking_reminder", "sms", "en", "",
        "{mill_name}: reminder, tomorrow {slot_date} at {slot_time} your booked milling {booking_code}.",
    ),
    (
        "booking_reminder", "email", "en", "Booking reminder - {mill_name}",
        "Hello,\na reminder of your booked milling {booking_code} tomorrow, {slot_date} at {slot_time}, on line "
        "{line_name}.\n",
    ),
    (
        "booking_cancelled", "sms", "it", "",
        "{mill_name}: la prenotazione {booking_code} del {slot_date} alle {slot_time} è annullata.",
    ),
    (
        "booking_cancelled", "email", "it", "Prenotazione annullata - {mill_name}",
        "Buongiorno,\nla prenotazione {booking_code} del {slot_date} alle {slot_time} è annullata.\n"
        "Per una nuova data può prenotare di nuovo o contattare il frantoio.\n",
    ),
    (
        "booking_cancelled", "sms", "en", "",
        "{mill_name}: booking {booking_code} on {slot_date} at {slot_time} is cancelled.",
    ),
    (
        "booking_cancelled", "email", "en", "Booking cancelled - {mill_name}",
        "Hello,\nbooking {booking_code} on {slot_date} at {slot_time} is cancelled.\n"
        "You can book another date or contact the mill.\n",
    ),
)


def seed_templates(apps, schema_editor):
    NotificationTemplate = apps.get_model("oilmill", "NotificationTemplate")
    for event, channel, language, subject, body in TEMPLATES:
        NotificationTemplate.objects.get_or_create(
            event=event, channel=channel, language=language, defaults={"subject": subject, "body": body}
        )


def remove_templates(apps, schema_editor):
    NotificationTemplate = apps.get_model("oilmill", "NotificationTemplate")
    for event, channel, language, _subject, _body in TEMPLATES:
        NotificationTemplate.objects.filter(event=event, channel=channel, language=language).delete()


class Migration(migrations.Migration):
    dependencies = [("oilmill", "0118_whb_booking_schema")]

    operations = [migrations.RunPython(seed_templates, remove_templates)]
