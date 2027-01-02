"""F8, "olio pronto" notices with templates and consent (services.notices, views.notices;
docs/specs/fase-2-funzioni-competitor.md §4 F8, acceptance criteria)."""

import base64
import json
import re
import smtplib
import threading
import uuid
from datetime import timedelta
from decimal import Decimal

import pytest
import requests
from django.core import mail
from django.core.files.base import ContentFile
from django.db import close_old_connections, connection
from django.test import Client
from django.utils import timezone

from oilmill.models import (
    AppConfiguration,
    AuditEvent,
    CustomerNotification,
    MillingBatch,
    NotificationTemplate,
    PublicLink,
    QueueTicket,
    UserProfile,
)
from oilmill.services import notices
from oilmill.tests.factories import (
    CustomerFactory,
    CustomerNotificationFactory,
    QueueTicketFactory,
    UserFactory,
    WeighingFactory,
)
from oilmill.tests.label_helpers import bomb_png, png_bytes

pytestmark = pytest.mark.django_db

EMAIL = "anna.cliente@example.org"
MOBILE = "+393331234567"
ROLES = [
    UserProfile.ROLE_SUPERUSER,
    UserProfile.ROLE_ADMIN,
    UserProfile.ROLE_OFFICE,
    UserProfile.ROLE_TABLET,
    UserProfile.ROLE_FORKLIFT,
    UserProfile.ROLE_VIEWER,
    None,  # anonymous
]
ADMIN_ROLES = {UserProfile.ROLE_SUPERUSER, UserProfile.ROLE_ADMIN}
STAFF_ROLES = ADMIN_ROLES | {UserProfile.ROLE_OFFICE}


def _post(client, url, data, **headers):
    return client.post(url, json.dumps(data), content_type="application/json", **headers)


def _login(client, role):
    if role is not None:
        client.force_login(UserFactory(role=role))
    return client


def _enable(email=True, sms=True):
    config = AppConfiguration.get_current()
    config.mill_name = "Frantoio Collaudo"
    config.notification_email_enabled = email
    config.notification_smtp_host = "smtp.example.org"
    config.notification_smtp_port = 25
    config.notification_smtp_use_tls = False
    config.notification_from_email = "frantoio@example.org"
    config.notification_sms_enabled = sms
    config.notification_sms_webhook_url = "http://sms.example/send"
    config.save()
    return config


def _ready(status=QueueTicket.STATUS_COMPLETED, consent=True, language="it", email=EMAIL, mobile=MOBILE):
    """A completed partita of 275 kg of olives with 37.79 kg (41.25 L) of oil."""
    customer = CustomerFactory(
        first_name="Anna", email=email, mobile=mobile, consent_email=consent, consent_sms=consent, preferred_language=language,
    )
    ticket = QueueTicketFactory(customer=customer, status=status, olives_kg=Decimal("275.00"), weighings=[WeighingFactory(customer=customer)])
    MillingBatch.objects.create(
        ticket=ticket, started_at=timezone.now(), completed_at=timezone.now(),
        oil_liters=Decimal("41.25"), oil_kg=Decimal("37.79"),
    )
    return QueueTicket.objects.get(pk=ticket.pk)


class SmsResponse:
    def __init__(self, status_code):
        self.status_code = status_code
        self.ok = status_code < 400
        self.text = f"refused for {MOBILE}"


@pytest.fixture
def sms(monkeypatch):
    """The SMS webhook, mocked: ``sms.status`` is the HTTP status it answers."""

    class Hook:
        status = 200
        calls = []

    def post(url, json=None, **kwargs):
        Hook.calls.append({"url": url, "json": json, "timeout": kwargs.get("timeout")})
        return SmsResponse(Hook.status)

    Hook.calls = []
    monkeypatch.setattr(notices.requests, "post", post)
    monkeypatch.setattr(notices.time, "sleep", lambda seconds: None)
    return Hook


@pytest.fixture
def office(client):
    return _login(client, UserProfile.ROLE_OFFICE)


def _send(client, ticket, channels, capture, **headers):
    with capture(execute=True):
        return _post(client, "/api/v1/notifications/customer/", {"ticket_id": ticket.id, "channels": channels}, **headers)


# --- templates --------------------------------------------------------------------------------


def _template(channel="sms", language="it"):
    return NotificationTemplate.objects.get(event="oil_ready", channel=channel, language=language)


def _inner(html, tag):
    """The inner HTML of each ``<tag>`` of an email's HTML."""
    return re.findall(rf"<{tag}\b[^>]*>(.*?)</{tag}>", html, re.S)


@pytest.mark.parametrize("role", ROLES)
def test_only_the_administrators_read_and_edit_the_templates(client, role):
    _login(client, role)
    template = _template()
    allowed = role in ADMIN_ROLES
    listing = client.get("/api/v1/notification-templates/")
    patched = client.patch(f"/api/v1/notification-templates/{template.id}/", json.dumps({"body": "{mill_name}: olio pronto, {oil_kg} kg."}), content_type="application/json")
    preview = _post(client, f"/api/v1/notification-templates/{template.id}/preview/", {})

    for response in (listing, patched, preview):
        assert response.status_code == 200 if allowed else response.status_code in ((403,) if role is not None else (401, 403))
    stored = NotificationTemplate.objects.get(pk=template.pk)
    assert (stored.body == "{mill_name}: olio pronto, {oil_kg} kg.") is allowed
    if allowed:
        assert {(item["channel"], item["language"]) for item in listing.json()} == {("email", "it"), ("email", "en"), ("sms", "it"), ("sms", "en")}
        event = AuditEvent.objects.get(event_type="notification_template.updated", target_id=str(template.id))
        assert event.actor is not None and event.after["body"] == "{mill_name}: olio pronto, {oil_kg} kg."
        assert event.before["body"] != event.after["body"]


@pytest.mark.parametrize("body, code", [
    ("Olio pronto {unknown}", "unknown_placeholder"),
    ("Ciao {first_name.__class__}", "attribute_access"),
    ("Ciao {first_name[0]}", "attribute_access"),
    ("Olio {oil_kg:.2f} kg", "format_spec"),
    ("Olio {oil_kg!r} kg", "format_spec"),
    ("Olio {} kg", "positional_placeholder"),
    ("Olio {oil_kg kg", "malformed"),
])
def test_a_template_with_a_placeholder_that_is_not_allowed_is_refused(client, body, code):
    _login(client, UserProfile.ROLE_ADMIN)
    template = _template()
    response = client.patch(f"/api/v1/notification-templates/{template.id}/", json.dumps({"body": body}), content_type="application/json")
    assert response.status_code == 400
    assert response.json()["code"] == "invalid_placeholder"
    assert response.json()["detail"]
    assert code in {item["code"] for item in response.json()["errors"]}
    assert NotificationTemplate.objects.get(pk=template.pk).body == template.body
    # the preview of a draft refuses it too
    preview = _post(client, f"/api/v1/notification-templates/{template.id}/preview/", {"body": body})
    assert preview.status_code == 400 and preview.json()["code"] == "invalid_placeholder"


def test_the_oil_ready_link_is_the_one_of_the_last_customer_copy(settings):
    from oilmill.services import receipts

    settings.PUBLIC_BASE_URL = "https://coda.frantoio.example"
    office = UserFactory(role=UserProfile.ROLE_OFFICE)
    ticket = _ready()
    first = ticket.weighings.get()
    second = WeighingFactory(customer=ticket.customer, occurred_at=first.occurred_at + timedelta(hours=1))
    QueueTicket.objects.get(pk=ticket.pk).weighings.add(second)
    receipts.print_receipt(second.pk, actor=office)  # the customer copy of the second delivery
    receipts.print_receipt(first.pk, actor=office, copy="mill")  # the first delivery's mill copy: no PIN
    ticket = QueueTicket.objects.prefetch_related("weighings").get(pk=ticket.pk)
    token = PublicLink.objects.get(weighing=second).token
    assert notices.portal_url(ticket) == f"https://coda.frantoio.example/public/weighing?t={token}"
    receipts.print_receipt(first.pk, actor=office)  # a later customer copy of the first one
    ticket = QueueTicket.objects.prefetch_related("weighings").get(pk=ticket.pk)
    token = PublicLink.objects.get(weighing=first).token
    assert notices.portal_url(ticket) == f"https://coda.frantoio.example/public/weighing?t={token}"


def test_the_preview_warns_of_the_portal_link_without_the_public_address(client, settings):
    settings.PUBLIC_BASE_URL = ""
    _login(client, UserProfile.ROLE_ADMIN)
    template = _template()
    assert "{portal_url}" in template.body
    url = f"/api/v1/notification-templates/{template.id}/preview/"

    preview = _post(client, url, {}).json()

    assert "{portal_url}" not in preview["body"] and "/public/weighing?t=" in preview["body"]
    assert {"code": "public_base_url_missing"} in preview["warnings"]
    assert {"code": "public_base_url_missing"} not in _post(client, url, {"body": "Olio pronto: {oil_kg} kg."}).json()["warnings"]
    settings.PUBLIC_BASE_URL = "https://coda.frantoio.example"
    assert {"code": "public_base_url_missing"} not in _post(client, url, {}).json()["warnings"]


def test_a_new_template_needs_a_known_event_and_a_free_key(client):
    _login(client, UserProfile.ROLE_ADMIN)
    unknown = _post(client, "/api/v1/notification-templates/", {"event": "payment_due", "channel": "sms", "language": "it", "body": "x"})
    assert unknown.status_code == 400 and unknown.json()["code"] == "invalid"
    taken = _post(client, "/api/v1/notification-templates/", {"event": "oil_ready", "channel": "sms", "language": "it", "body": "x"})
    assert (taken.status_code, taken.json()["code"]) == (409, "template_exists")
    assert NotificationTemplate.objects.filter(event="oil_ready", channel="sms", language="it").count() == 1


@pytest.mark.django_db(transaction=True)
def test_two_simultaneous_creations_of_one_template_give_a_201_and_a_409(monkeypatch):
    admins = [UserFactory(role=UserProfile.ROLE_ADMIN) for _ in range(2)]
    NotificationTemplate.objects.filter(event="oil_ready", channel="email", language="en").delete()  # seeded, or flushed
    barrier = threading.Barrier(2)
    original = NotificationTemplate.save

    def save_together(template, *args, **kwargs):
        # both past the check of the key before either inserts: only the unique index decides
        barrier.wait(timeout=10)
        return original(template, *args, **kwargs)

    monkeypatch.setattr(NotificationTemplate, "save", save_together)
    answers, errors = [], []

    def create(admin, body):
        close_old_connections()
        try:
            client = Client()
            client.force_login(admin)
            response = _post(client, "/api/v1/notification-templates/",
                             {"event": "oil_ready", "channel": "email", "language": "en", "subject": "Oil ready", "body": body})
            answers.append((response.status_code, response.json().get("code")))
        except Exception as exc:  # a 500: the test client raises it
            errors.append(exc)
        finally:
            connection.close()

    bodies = ("First", "Second")
    threads = [threading.Thread(target=create, args=(admin, body)) for admin, body in zip(admins, bodies, strict=True)]
    for thread in threads:
        thread.start()
    for thread in threads:
        thread.join(timeout=30)

    assert errors == []
    assert sorted(answers, key=lambda answer: answer[0]) == [(201, None), (409, "template_exists")]
    assert NotificationTemplate.objects.filter(event="oil_ready", channel="email", language="en").count() == 1
    assert AuditEvent.objects.filter(event_type="notification_template.created").count() == 1


def test_the_preview_renders_a_real_partita_in_the_template_language(client, settings):
    settings.PUBLIC_BASE_URL = "https://coda.frantoio.example"  # the link of the template: no warning
    _login(client, UserProfile.ROLE_ADMIN)
    ticket = _ready()
    PublicLink.for_weighing(ticket.weighings.first())
    _enable()
    italian = _post(client, f"/api/v1/notification-templates/{_template('sms', 'it').id}/preview/", {"ticket_id": ticket.id}).json()
    english = _post(client, f"/api/v1/notification-templates/{_template('sms', 'en').id}/preview/", {"ticket_id": ticket.id}).json()
    assert "37,79 kg (41,25 L), resa 13,74 %" in italian["body"]
    assert "37.79 kg (41.25 L), yield 13.74 %" in english["body"]
    assert "Frantoio Collaudo" in italian["body"]
    assert "/public/weighing?t=" in italian["body"]
    assert italian["warnings"] == []
    draft = _post(client, f"/api/v1/notification-templates/{_template().id}/preview/", {"ticket_id": ticket.id, "body": "x" * 474 + " {oil_kg}"}).json()
    assert draft["body"].endswith(" 37,79")
    assert draft["warnings"] == []  # 480 characters once rendered
    draft = _post(client, f"/api/v1/notification-templates/{_template().id}/preview/", {"ticket_id": ticket.id, "body": "x" * 475 + " {oil_kg}"}).json()
    assert draft["warnings"] == [{"code": "sms_too_long", "length": 481}]  # a warning, not an error
    assert _post(client, f"/api/v1/notification-templates/{_template().id}/preview/", {"ticket_id": 999999}).status_code == 404


def test_the_preview_of_an_email_has_its_html_with_the_logo_and_an_sms_none(client, settings, tmp_path):
    settings.PUBLIC_BASE_URL = "https://coda.frantoio.example"
    _login(client, UserProfile.ROLE_ADMIN)
    _enable()
    _logo(settings, tmp_path, png_bytes())

    email = _post(client, f"/api/v1/notification-templates/{_template('email').id}/preview/",
                  {"body": "Olio pronto: {oil_kg} kg <b>.\n{portal_url}"}).json()
    sms = _post(client, f"/api/v1/notification-templates/{_template('sms').id}/preview/", {}).json()

    assert set(email) == set(sms) == {"subject", "body", "warnings", "html"}
    assert email["subject"] == "Olio pronto per il ritiro - Frantoio Collaudo"
    assert email["body"] == "Olio pronto: 37,79 kg <b>.\nhttps://coda.frantoio.example/public/weighing?t=esempio"
    assert email["warnings"] == []
    html = email["html"]
    assert base64.b64decode(re.search(r'<img src="data:image/png;base64,([^"]+)"', html).group(1)) == png_bytes()
    assert _inner(html, "p") == ["Olio pronto: 37,79 kg &lt;b&gt;."]
    # on sample values the button leads nowhere: shown, never a link, and said to be a sample
    assert "t=esempio" not in " ".join(re.findall(r'href="([^"]*)"', html))
    assert re.search(r"<span[^>]*>Vedi la tua partita</span>", html)
    assert "Esempio: nel messaggio vero il pulsante apre la pagina della partita del cliente." in html
    assert sms["html"] is None
    assert sms["body"].startswith("Frantoio Collaudo: olio pronto")


def test_the_preview_on_a_real_partita_links_its_page_and_says_no_sample(client, settings):
    settings.PUBLIC_BASE_URL = "https://coda.frantoio.example"
    _login(client, UserProfile.ROLE_ADMIN)
    _enable()
    ticket = _ready()
    link = PublicLink.for_weighing(ticket.weighings.first())

    html = _post(client, f"/api/v1/notification-templates/{_template('email').id}/preview/",
                 {"ticket_id": ticket.id, "body": "Olio pronto.\n{portal_url}"}).json()["html"]

    portal = f"https://coda.frantoio.example/public/weighing?t={link.token}"
    assert re.findall(r'<a href="([^"]*)"[^>]*>(.*?)</a>', html) == [(portal, "Vedi la tua partita")]
    assert "Esempio" not in html


def test_the_preview_html_of_a_partita_has_its_values_and_no_oversized_logo(client, settings, tmp_path):
    _login(client, UserProfile.ROLE_ADMIN)
    _enable()
    _logo(settings, tmp_path, bomb_png(5000, 10))
    ticket = _ready()

    preview = _post(client, f"/api/v1/notification-templates/{_template('email', 'en').id}/preview/", {"ticket_id": ticket.id}).json()

    assert "Hello Anna," in preview["body"]
    assert '<html lang="en"' in preview["html"] and "Hello Anna,<br>" in preview["html"]
    assert "<img" not in preview["html"]  # refused by the size check: the name instead
    assert _inner(preview["html"], "h1") == ["Frantoio Collaudo"]


def test_a_long_sms_or_a_disabled_channel_is_a_warning_not_an_error(client):
    _login(client, UserProfile.ROLE_ADMIN)
    template = _template()
    response = client.patch(f"/api/v1/notification-templates/{template.id}/", json.dumps({"body": "{oil_kg} " + "x" * 500}), content_type="application/json")
    assert response.status_code == 200
    codes = {item["code"] for item in response.json()["warnings"]}
    assert codes == {"sms_too_long", "channel_disabled"}


def test_rendering_formats_the_values_in_the_customer_language_and_falls_back_on_italian():
    ticket = _ready(language="en")
    assert "37.79" in notices.render(_template("sms", "en"), notices.values_for(ticket, "en"))[1]
    assert "37,79" in notices.render(_template("sms", "it"), notices.values_for(ticket, "it"))[1]

    NotificationTemplate.objects.filter(channel="sms", language="en").update(is_active=False)
    assert notices.find_template("oil_ready", "sms", "en").language == "it"
    NotificationTemplate.objects.filter(channel="sms").delete()
    assert notices.find_template("oil_ready", "sms", "en") is None


def test_decimals_are_formatted_with_the_separators_of_the_language():
    assert notices.format_decimal(Decimal("1234.565"), "it") == "1.234,57"
    assert notices.format_decimal(Decimal("1234.565"), "en") == "1,234.57"
    assert notices.format_decimal(None, "it") == ""


# --- checks before sending --------------------------------------------------------------------


def test_without_consent_the_notice_is_skipped(office, sms, django_capture_on_commit_callbacks):
    _enable()
    ticket = _ready(consent=False)
    response = _send(office, ticket, ["email", "sms"], django_capture_on_commit_callbacks)
    assert response.status_code == 202
    for channel in ("email", "sms"):
        result = response.json()["results"][channel]
        assert (result["ok"], result["status"], result["code"]) == (False, "skipped", "no_consent")
        assert CustomerNotification.objects.get(pk=result["notification_id"]).error_code == "no_consent"
    assert sms.calls == [] and mail.outbox == []


def test_without_an_email_address_the_notice_is_skipped(office, django_capture_on_commit_callbacks):
    _enable()
    ticket = _ready(email="")
    result = _send(office, ticket, ["email"], django_capture_on_commit_callbacks).json()["results"]["email"]
    assert (result["status"], result["code"]) == ("skipped", "no_contact")


def test_with_the_channel_off_the_notice_is_skipped(office, sms, django_capture_on_commit_callbacks):
    _enable(sms=False)
    ticket = _ready()
    result = _send(office, ticket, ["sms"], django_capture_on_commit_callbacks).json()["results"]["sms"]
    assert (result["status"], result["code"], result.get("detail")) == (
        "skipped", "channel_disabled", "Canale non abilitato in Configurazione.")
    assert sms.calls == []


def test_without_an_active_template_the_notice_is_skipped(office, django_capture_on_commit_callbacks):
    _enable()
    NotificationTemplate.objects.filter(channel="email").update(is_active=False)
    result = _send(office, _ready(), ["email"], django_capture_on_commit_callbacks).json()["results"]["email"]
    assert (result["status"], result["code"]) == ("skipped", "no_template")


def test_the_checks_run_in_the_order_of_the_spec():
    _enable(email=False)
    ticket = _ready(consent=False, email="")
    assert notices.check(ticket, "email").reason == "no_consent"  # before the contact and the channel
    ticket.customer.consent_email = True
    assert notices.check(ticket, "email").reason == "no_contact"
    ticket.customer.email = EMAIL
    assert notices.check(ticket, "email").reason == "channel_disabled"


# --- sending ----------------------------------------------------------------------------------


def test_an_email_is_queued_then_sent_with_the_italian_values(office, django_capture_on_commit_callbacks):
    _enable()
    ticket = _ready()
    response = _send(office, ticket, ["email"], django_capture_on_commit_callbacks)
    assert response.status_code == 202
    result = response.json()["results"]["email"]
    assert (result["ok"], result["status"]) == (True, "queued")  # accepted: the answer before the task
    notification = CustomerNotification.objects.get(pk=result["notification_id"])
    assert notification.status == "sent" and notification.sent_at is not None and notification.error_code == ""
    assert len(mail.outbox) == 1
    message = mail.outbox[0]
    assert message.to == [EMAIL]
    assert "37,79" in message.body and "Anna" in message.body
    assert message.subject == "Olio pronto per il ritiro - Frantoio Collaudo"


def test_an_english_customer_gets_the_english_text(office, django_capture_on_commit_callbacks):
    _enable()
    _send(office, _ready(language="en"), ["email"], django_capture_on_commit_callbacks)
    assert "37.79" in mail.outbox[0].body and mail.outbox[0].subject.startswith("Your oil is ready")


def _parts(message):
    return [part.get_content_type() for part in message.message().walk()]


def _part(message, content_type):
    part = next(part for part in message.message().walk() if part.get_content_type() == content_type)
    return part, part.get_payload(decode=True)


def _logo(settings, tmp_path, data):
    settings.MEDIA_ROOT = tmp_path
    config = AppConfiguration.get_current()
    config.mill_logo.save("logo.png", ContentFile(data), save=True)
    return config


def test_an_email_goes_as_its_text_and_as_html_in_the_mill_layout(office, settings, django_capture_on_commit_callbacks):
    settings.PUBLIC_BASE_URL = "https://coda.frantoio.example"
    _enable()
    ticket = _ready(language="en")
    NotificationTemplate.objects.filter(event="oil_ready", channel="email", language="en").update(
        body="Hello {first_name},\noil: {oil_kg} kg.\n\n{portal_url}\n")

    _send(office, ticket, ["email"], django_capture_on_commit_callbacks)

    portal = f"https://coda.frantoio.example/public/weighing?t={PublicLink.objects.get(weighing__queue_ticket=ticket).token}"
    message = mail.outbox[0]
    text = f"Hello Anna,\noil: 37.79 kg.\n\n{portal}\n"
    assert message.body == text
    assert _parts(message) == ["multipart/alternative", "text/plain", "text/html"]  # no logo: no image
    assert _part(message, "text/plain")[1].decode() == text
    html = _part(message, "text/html")[1].decode()
    assert '<html lang="en"' in html
    assert _inner(html, "p") == ["Hello Anna,<br>oil: 37.79 kg."]
    assert re.search(rf'<a href="{re.escape(portal)}"[^>]*>See your batch</a>', html)
    assert _inner(html, "h1") == ["Frantoio Collaudo"]


def test_the_seeded_template_keeps_its_portal_link_and_gets_the_button_after_its_text(office, settings,
                                                                                       django_capture_on_commit_callbacks):
    settings.PUBLIC_BASE_URL = "https://coda.frantoio.example"
    _enable()
    ticket = _ready()
    assert "qui: {portal_url}" in _template("email").body  # in a sentence, not alone on a line

    _send(office, ticket, ["email"], django_capture_on_commit_callbacks)

    portal = f"https://coda.frantoio.example/public/weighing?t={PublicLink.objects.get(weighing__queue_ticket=ticket).token}"
    html = _part(mail.outbox[0], "text/html")[1].decode()
    links = re.findall(r'<a href="([^"]*)"[^>]*>(.*?)</a>', html)
    assert links == [(portal, portal), (portal, "Vedi la tua partita")]
    assert "Con il PIN a 6 cifre della ricevuta vedi anche olio, addebiti e ricevuta." in html
    assert "Esempio" not in html
    assert f"Lo stato della partita è qui: <a href=\"{portal}\"" in html


def test_the_mill_logo_goes_inline_with_the_email(office, settings, tmp_path, django_capture_on_commit_callbacks):
    _enable()
    _logo(settings, tmp_path, png_bytes())

    _send(office, _ready(), ["email"], django_capture_on_commit_callbacks)

    message = mail.outbox[0]
    assert _parts(message) == ["multipart/related", "multipart/alternative", "text/plain", "text/html", "image/png"]
    image, data = _part(message, "image/png")
    assert (image["Content-ID"], image.get_content_disposition(), data) == ("<mill-logo@oilmill>", "inline", png_bytes())
    html = _part(message, "text/html")[1].decode()
    assert re.search(r'<img src="cid:mill-logo@oilmill" alt="Frantoio Collaudo" width="30" height="20"', html)


@pytest.mark.parametrize("logo", ["missing", "too_large"])
def test_a_logo_that_cannot_be_used_leaves_the_name_and_the_email_still_leaves(office, settings, tmp_path, logo,
                                                                               django_capture_on_commit_callbacks):
    _enable()
    config = _logo(settings, tmp_path, png_bytes() if logo == "missing" else bomb_png(5000, 10))
    if logo == "missing":
        (tmp_path / config.mill_logo.name).unlink()

    result = _send(office, _ready(), ["email"], django_capture_on_commit_callbacks).json()["results"]["email"]

    assert CustomerNotification.objects.get(pk=result["notification_id"]).status == "sent"
    message = mail.outbox[0]
    assert _parts(message) == ["multipart/alternative", "text/plain", "text/html"]
    html = _part(message, "text/html")[1].decode()
    assert "<img" not in html and _inner(html, "h1") == ["Frantoio Collaudo"]


def test_the_html_carries_no_customer_data_beyond_the_text(office, django_capture_on_commit_callbacks):
    _enable()
    ticket = _ready()

    _send(office, ticket, ["email"], django_capture_on_commit_callbacks)

    html = _part(mail.outbox[0], "text/html")[1].decode()
    assert "Anna" in html  # the text names the customer by her first name, the HTML too
    for secret in (EMAIL, MOBILE, ticket.customer.last_name, ticket.customer.full_name, "Roma", "70121"):
        assert secret not in html


def test_an_sms_is_sent_when_the_webhook_answers_200(office, sms, django_capture_on_commit_callbacks):
    _enable()
    result = _send(office, _ready(), ["sms"], django_capture_on_commit_callbacks).json()["results"]["sms"]
    assert CustomerNotification.objects.get(pk=result["notification_id"]).status == "sent"
    assert len(sms.calls) == 1
    assert sms.calls[0]["json"]["to"] == MOBILE and "37,79 kg" in sms.calls[0]["json"]["message"]
    assert sms.calls[0]["timeout"] == 10


def test_an_sms_refused_by_the_webhook_fails_with_its_status(office, sms, django_capture_on_commit_callbacks):
    _enable()
    sms.status = 500
    result = _send(office, _ready(), ["sms"], django_capture_on_commit_callbacks).json()["results"]["sms"]
    notification = CustomerNotification.objects.get(pk=result["notification_id"])
    assert (notification.status, notification.error_code) == ("failed", "sms_http_500")
    assert len(sms.calls) == 1  # an HTTP answer is not a network error: no retry


def test_network_errors_are_retried_three_times_then_fail(monkeypatch, office, django_capture_on_commit_callbacks):
    _enable()
    calls = []
    waits = []

    def unreachable(*args, **kwargs):
        calls.append(1)
        raise requests.ConnectionError(f"cannot reach {MOBILE}")

    monkeypatch.setattr(notices.requests, "post", unreachable)
    monkeypatch.setattr(notices.time, "sleep", waits.append)
    result = _send(office, _ready(), ["sms"], django_capture_on_commit_callbacks).json()["results"]["sms"]
    notification = CustomerNotification.objects.get(pk=result["notification_id"])
    assert (notification.status, notification.error_code) == ("failed", "sms_network_error")
    assert len(calls) == 3 and waits == [1, 2]


def test_an_unreachable_smtp_server_fails_with_smtp_error(monkeypatch, office, django_capture_on_commit_callbacks):
    _enable()
    monkeypatch.setattr(notices.time, "sleep", lambda seconds: None)

    class Unreachable:
        def __init__(self, *args, **kwargs):
            pass

        def send_messages(self, messages):
            raise ConnectionRefusedError(f"refused for {EMAIL}")

    monkeypatch.setattr(notices, "get_connection", lambda **kwargs: Unreachable())
    result = _send(office, _ready(), ["email"], django_capture_on_commit_callbacks).json()["results"]["email"]
    notification = CustomerNotification.objects.get(pk=result["notification_id"])
    assert (notification.status, notification.error_code) == ("failed", "smtp_error")


def test_a_refused_login_to_the_smtp_server_is_not_retried(monkeypatch, office, django_capture_on_commit_callbacks):
    _enable()
    calls = []

    class Refusing:
        def send_messages(self, messages):
            calls.append(1)
            raise smtplib.SMTPAuthenticationError(535, b"bad credentials")

    monkeypatch.setattr(notices, "get_connection", lambda **kwargs: Refusing())
    result = _send(office, _ready(), ["email"], django_capture_on_commit_callbacks).json()["results"]["email"]
    assert CustomerNotification.objects.get(pk=result["notification_id"]).error_code == "smtp_error"
    assert calls == [1]


def test_a_broker_that_cannot_be_reached_is_a_failed_notice_not_an_error(monkeypatch, office, django_capture_on_commit_callbacks):
    _enable()

    def down(*args, **kwargs):
        raise ConnectionError("broker down")

    monkeypatch.setattr(notices.send_notification_task, "apply_async", down)
    response = _send(office, _ready(), ["email"], django_capture_on_commit_callbacks)
    assert response.status_code == 202
    notification = CustomerNotification.objects.get(pk=response.json()["results"]["email"]["notification_id"])
    assert (notification.status, notification.error_code) == ("failed", "broker_unavailable")
    assert mail.outbox == []


def test_running_the_task_again_sends_nothing(office, sms, django_capture_on_commit_callbacks):
    _enable()
    result = _send(office, _ready(), ["sms"], django_capture_on_commit_callbacks).json()["results"]["sms"]
    assert len(sms.calls) == 1
    assert notices.send_notification_task(result["notification_id"]) == "sent"
    assert notices.send_notification_task(999999) is None
    assert len(sms.calls) == 1


def test_the_task_checks_the_consent_again(sms):
    _enable()
    ticket = _ready()
    notification = CustomerNotificationFactory(ticket=ticket, channel="sms", status="queued")
    ticket.customer.consent_sms = False
    ticket.customer.save()
    assert notices.send_notification_task(notification.id) == "skipped"
    assert CustomerNotification.objects.get(pk=notification.pk).error_code == "no_consent"
    assert sms.calls == []


def test_a_retry_with_the_same_idempotency_key_sends_once(office, sms, django_capture_on_commit_callbacks):
    _enable()
    ticket = _ready()
    key = str(uuid.uuid4())
    first = _send(office, ticket, ["sms"], django_capture_on_commit_callbacks, HTTP_IDEMPOTENCY_KEY=key)
    second = _send(office, ticket, ["sms"], django_capture_on_commit_callbacks, HTTP_IDEMPOTENCY_KEY=key)
    assert first.status_code == second.status_code == 202
    assert second.headers["Idempotent-Replayed"] == "true"
    assert second.json() == first.json()
    assert CustomerNotification.objects.filter(ticket=ticket).count() == 1
    assert len(sms.calls) == 1
    # the 202 itself is stored (idempotency.STORED), not a 200 rewritten outside the layer
    from oilmill.models import IdempotencyKey

    assert IdempotencyKey.objects.get(key=key).response_status == 202


def test_the_outcome_is_published_with_ids_and_states_only(monkeypatch, office, sms, django_capture_on_commit_callbacks):
    from oilmill import realtime

    published = []
    monkeypatch.setattr(realtime, "slim_event", lambda payload: published.append(payload) or payload)
    _enable()
    _send(office, _ready(), ["sms"], django_capture_on_commit_callbacks)
    events = [item for item in published if item["event"] == "customer_notification.updated"]
    assert [item["status"] for item in events] == ["queued", "sent"]
    assert all(set(item) == {"event", "id", "ticket_id", "status"} for item in events)


@pytest.mark.parametrize("status", [QueueTicket.STATUS_QUEUED, QueueTicket.STATUS_MILLING])
def test_a_partita_not_milled_yet_is_refused(office, status, django_capture_on_commit_callbacks):
    _enable()
    response = _send(office, _ready(status=status), ["email"], django_capture_on_commit_callbacks)
    assert response.status_code == 400
    assert response.json()["code"] == "ticket_not_ready" and response.json()["detail"]
    assert not CustomerNotification.objects.exists()


def test_a_collected_partita_can_still_be_notified(office, django_capture_on_commit_callbacks):
    _enable()
    assert _send(office, _ready(status=QueueTicket.STATUS_COLLECTED), ["email"], django_capture_on_commit_callbacks).status_code == 202


def test_the_text_of_the_request_is_not_accepted_any_more(office):
    ticket = _ready()
    response = _post(office, "/api/v1/notifications/customer/", {"ticket_id": ticket.id, "channels": ["email"], "message": "ciao"})
    assert response.status_code == 400 and response.json()["code"] == "text_from_template"
    for channels in ([], ["fax"], "email", None):
        response = _post(office, "/api/v1/notifications/customer/", {"ticket_id": ticket.id, "channels": channels})
        assert response.status_code == 400 and response.json()["code"] == "invalid_channels"
    assert _post(office, "/api/v1/notifications/customer/", {"ticket_id": 999999, "channels": ["sms"]}).status_code == 404


@pytest.mark.parametrize("role", ROLES)
def test_only_the_office_sends_and_reads_the_notices(client, role, django_capture_on_commit_callbacks):
    _login(client, role)
    _enable()
    ticket = _ready()
    allowed = role in STAFF_ROLES
    send = _send(client, ticket, ["email"], django_capture_on_commit_callbacks)
    listing = client.get(f"/api/v1/customer-notifications/?ticket_id={ticket.id}")
    bulk = _post(client, "/api/v1/notifications/oil-ready/bulk/", {"channels": ["sms"]})
    candidates = client.get("/api/v1/notifications/oil-ready/candidates/")
    if allowed:
        assert (send.status_code, listing.status_code, bulk.status_code, candidates.status_code) == (202, 200, 202, 200)
    else:
        for response in (send, listing, bulk, candidates):
            assert response.status_code in ((403,) if role is not None else (401, 403))
        assert not CustomerNotification.objects.exists()


def test_the_list_gives_the_notices_and_why_a_channel_cannot_be_used(office, sms, django_capture_on_commit_callbacks):
    _enable(email=False)
    ticket = _ready()
    _send(office, ticket, ["sms"], django_capture_on_commit_callbacks)
    body = office.get(f"/api/v1/customer-notifications/?ticket_id={ticket.id}").json()
    assert [(item["channel"], item["status"]) for item in body["results"]] == [("sms", "sent")]
    assert body["availability"] == {"email": {"ok": False, "reason": "channel_disabled"}, "sms": {"ok": True, "reason": ""}}
    assert office.get("/api/v1/customer-notifications/").json()["code"] == "ticket_id_required"


# --- bulk -------------------------------------------------------------------------------------


def test_notify_ready_considers_only_completed_partite_not_notified_yet(office, sms):
    _enable()
    fresh = _ready()
    no_consent = _ready(consent=False)
    already_sent = _ready()
    CustomerNotificationFactory(ticket=already_sent, status="sent")
    pending = _ready()
    CustomerNotificationFactory(ticket=pending, status="queued", channel="email")
    failed_before = _ready()
    CustomerNotificationFactory(ticket=failed_before, status="failed", error_code="sms_http_500")
    _ready(status=QueueTicket.STATUS_COLLECTED)
    _ready(status=QueueTicket.STATUS_MILLING)

    assert office.get("/api/v1/notifications/oil-ready/candidates/").json() == {"tickets": 3}
    response = _post(office, "/api/v1/notifications/oil-ready/bulk/", {"channels": ["sms"]})
    assert response.status_code == 202
    assert response.json() == {"tickets": 3, "queued": 2, "skipped": 1, "by_reason": {"no_consent": 1}}
    notified = set(CustomerNotification.objects.filter(requested_by__isnull=False).values_list("ticket_id", flat=True))
    assert notified == {fresh.id, no_consent.id, failed_before.id}
    # a second press finds nothing left but the partita without consent
    assert _post(office, "/api/v1/notifications/oil-ready/bulk/", {"channels": ["sms"]}).json()["tickets"] == 1


def test_two_bulk_sends_at_once_notify_a_partita_once(monkeypatch, sms):
    _enable()
    ticket = _ready()
    actor = UserFactory(role=UserProfile.ROLE_OFFICE)
    # the other press computed the same candidates before this one queued its notice
    candidates = list(notices.bulk_candidates().values_list("pk", flat=True))
    first = notices.notify_ready(["sms"], actor=actor)
    monkeypatch.setattr(notices, "bulk_candidates", lambda event=None: QueueTicket.objects.filter(pk__in=candidates))
    second = notices.notify_ready(["sms"], actor=actor)
    assert (first["queued"], second["tickets"], second["queued"]) == (1, 0, 0)
    assert CustomerNotification.objects.filter(ticket=ticket).count() == 1


def test_a_notice_queued_too_long_expires_and_is_never_sent_late(office, sms):
    _enable()
    ticket = _ready()
    stale = CustomerNotificationFactory(ticket=ticket, channel="sms", status="queued")
    CustomerNotification.objects.filter(pk=stale.pk).update(created_at=timezone.now() - notices.QUEUED_EXPIRY - timedelta(minutes=1))
    # shown as failed at once, and the partita is a candidate again
    body = office.get(f"/api/v1/customer-notifications/?ticket_id={ticket.id}").json()
    assert (body["results"][0]["status"], body["results"][0]["error_code"]) == ("failed", "expired")
    assert office.get("/api/v1/notifications/oil-ready/candidates/").json() == {"tickets": 1}
    # a late worker does not send it
    assert notices.send_notification_task(stale.id) == "failed"
    assert sms.calls == []
    assert CustomerNotification.objects.get(pk=stale.pk).error_code == "expired"


def test_the_bulk_send_expires_the_lost_notices():
    stale = CustomerNotificationFactory(status="queued")
    CustomerNotification.objects.filter(pk=stale.pk).update(created_at=timezone.now() - notices.QUEUED_EXPIRY - timedelta(minutes=1))
    fresh = CustomerNotificationFactory(status="queued")
    notices.notify_ready(["sms"], actor=UserFactory(role=UserProfile.ROLE_OFFICE))
    assert CustomerNotification.objects.get(pk=stale.pk).status == "failed"
    assert CustomerNotification.objects.get(pk=fresh.pk).status == "queued"


def test_an_unexpected_error_in_the_task_fails_the_notice(monkeypatch, sms):
    _enable()
    notification = CustomerNotificationFactory(ticket=_ready(), channel="sms", status="queued")

    def broken(*args, **kwargs):
        raise RuntimeError(f"database gone, {MOBILE}")

    monkeypatch.setattr(notices, "values_for", broken)
    assert notices.send_notification_task(notification.id) == "failed"
    stored = CustomerNotification.objects.get(pk=notification.pk)
    assert (stored.status, stored.error_code) == ("failed", "task_error")
    assert sms.calls == []


def test_the_task_does_not_send_for_a_partita_moved_back(sms):
    _enable()
    ticket = _ready()
    notification = CustomerNotificationFactory(ticket=ticket, channel="sms", status="queued")
    QueueTicket.objects.filter(pk=ticket.pk).update(status=QueueTicket.STATUS_MILLING)
    assert notices.send_notification_task(notification.id) == "skipped"
    assert CustomerNotification.objects.get(pk=notification.pk).error_code == "ticket_not_ready"
    assert sms.calls == []


def test_a_body_that_is_not_an_object_is_a_400(client):
    _login(client, UserProfile.ROLE_ADMIN)
    for url in ("/api/v1/notifications/customer/", "/api/v1/notifications/oil-ready/bulk/", f"/api/v1/notification-templates/{_template().id}/preview/"):
        response = client.post(url, json.dumps(["sms"]), content_type="application/json")
        assert response.status_code == 400, url
        assert response.json()["code"] in {"invalid", "invalid_channels"}


# --- consent ----------------------------------------------------------------------------------


@pytest.mark.parametrize("role", ROLES)
def test_only_the_office_records_the_consent(client, role):
    _login(client, role)
    customer = CustomerFactory()
    response = client.put(
        f"/api/v1/customers/{customer.id}/notification-consent/",
        json.dumps({"consent_email": True, "consent_sms": False, "preferred_language": "en"}),
        content_type="application/json",
    )
    customer.refresh_from_db()
    if role in STAFF_ROLES:
        assert response.status_code == 200
        assert response.json()["consent_email"] is True and response.json()["preferred_language"] == "en"
        assert (customer.consent_email, customer.consent_sms, customer.preferred_language) == (True, False, "en")
        assert customer.consent_updated_at is not None
        event = AuditEvent.objects.get(event_type="customer.consent_changed", target_id=str(customer.id))
        assert event.actor is not None
        assert event.before == {"consent_email": False, "consent_sms": False, "preferred_language": "it"}
        assert event.after == {"consent_email": True, "consent_sms": False, "preferred_language": "en"}
    else:
        assert response.status_code in ((403,) if role is not None else (401, 403))
        assert (customer.consent_email, customer.consent_updated_at) == (False, None)


def test_consent_is_off_for_customers_until_the_office_records_it(office):
    customer = CustomerFactory()
    assert (customer.consent_email, customer.consent_sms, customer.consent_updated_at) == (False, False, None)
    invalid = office.put(f"/api/v1/customers/{customer.id}/notification-consent/", json.dumps({"consent_email": True}), content_type="application/json")
    assert invalid.status_code == 400 and invalid.json()["code"] == "invalid"
    bad_language = office.put(
        f"/api/v1/customers/{customer.id}/notification-consent/",
        json.dumps({"consent_email": True, "consent_sms": True, "preferred_language": "fr"}), content_type="application/json",
    )
    assert bad_language.status_code == 400
    missing = office.put(
        "/api/v1/customers/999999/notification-consent/",
        json.dumps({"consent_email": True, "consent_sms": True, "preferred_language": "it"}), content_type="application/json",
    )
    assert missing.status_code == 404
    # the generic customer edit cannot change it (read-only there)
    office.patch(f"/api/v1/customers/{customer.id}/", json.dumps({"consent_sms": True}), content_type="application/json")
    customer.refresh_from_db()
    assert customer.consent_sms is False


def test_saving_the_same_consent_writes_nothing(office):
    customer = CustomerFactory()
    payload = json.dumps({"consent_email": False, "consent_sms": False, "preferred_language": "it"})
    assert office.put(f"/api/v1/customers/{customer.id}/notification-consent/", payload, content_type="application/json").status_code == 200
    assert not AuditEvent.objects.filter(event_type="customer.consent_changed").exists()


# --- privacy ----------------------------------------------------------------------------------


def test_no_contact_and_no_text_end_up_in_the_audit_or_the_notices(monkeypatch, office, sms, django_capture_on_commit_callbacks):
    _enable()
    ticket = _ready()
    sms.status = 500  # the provider's error text repeats the number (SmsResponse.text)
    _send(office, ticket, ["email", "sms"], django_capture_on_commit_callbacks)
    office.put(
        f"/api/v1/customers/{ticket.customer_id}/notification-consent/",
        json.dumps({"consent_email": False, "consent_sms": True, "preferred_language": "en"}), content_type="application/json",
    )
    message = mail.outbox[0].body
    stored = json.dumps(
        [list(AuditEvent.objects.values("payload", "before", "after"))]
        + [list(CustomerNotification.objects.values())],
        default=str,
    )
    for secret in (EMAIL, MOBILE, "3331234567", "Anna", ticket.customer.last_name, message[:40], "37,79", "refused for"):
        assert secret not in stored
    listing = json.dumps(office.get(f"/api/v1/customer-notifications/?ticket_id={ticket.id}").json())
    for secret in (EMAIL, MOBILE, ticket.customer.last_name):
        assert secret not in listing
    requested = AuditEvent.objects.get(event_type="customer.notification_requested")
    assert requested.payload["ticket_id"] == ticket.id
    assert requested.payload["channels"] == ["email", "sms"] and requested.payload["statuses"] == {"email": "queued", "sms": "queued"}
    assert requested.actor is not None


def test_a_copy_with_the_outbound_messages_off_sends_nothing(office, sms, settings, monkeypatch, django_capture_on_commit_callbacks):
    # docs/go-live.md §3: a restored copy holds the real contacts and the real SMTP/SMS settings
    settings.OUTBOUND_MESSAGES_ENABLED = False
    monkeypatch.setattr(notices, "get_connection", lambda **kwargs: pytest.fail("SMTP contacted"))
    _enable()
    results = _send(office, _ready(), ["email", "sms"], django_capture_on_commit_callbacks).json()["results"]
    for channel in ("email", "sms"):
        notification = CustomerNotification.objects.get(pk=results[channel]["notification_id"])
        assert (notification.status, notification.error_code) == ("failed", "channel_disabled")
    assert mail.outbox == [] and sms.calls == []

    settings.OUTBOUND_MESSAGES_ENABLED = True  # the same request on the live stack leaves
    result = _send(office, _ready(), ["sms"], django_capture_on_commit_callbacks).json()["results"]["sms"]
    assert CustomerNotification.objects.get(pk=result["notification_id"]).status == "sent"
    assert len(sms.calls) == 1
