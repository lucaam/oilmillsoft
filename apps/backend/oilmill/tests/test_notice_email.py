"""The HTML of the customer emails (services.notice_email): escaped text in the mill's layout, the
logo inline or as a data: URI, colours readable whatever the mill picks."""

import logging
import re
from decimal import Decimal
from html.parser import HTMLParser
from io import BytesIO

import pytest
from django.core import mail
from django.core.files.base import ContentFile
from django.utils import timezone

from oilmill.models import AppConfiguration, CustomerNotification, MillingBatch, NotificationTemplate, QueueTicket
from oilmill.services import notice_email, notices
from oilmill.tests.factories import CustomerFactory, CustomerNotificationFactory, QueueTicketFactory, WeighingFactory
from oilmill.tests.label_helpers import bomb_png

pytestmark = pytest.mark.django_db

PORTAL = "https://coda.frantoio.example/public/weighing?t=Ab3-x_9"


def _config(**fields):
    config = AppConfiguration.get_current()
    config.mill_name = "Frantoio Collaudo"
    for name, value in fields.items():
        setattr(config, name, value)
    config.save()
    return config


def _image(width=120, height=40, kind="PNG"):
    from PIL import Image

    buffer = BytesIO()
    Image.new("RGB", (width, height), "#a95a18").save(buffer, kind)
    return buffer.getvalue()


def _with_logo(settings, tmp_path, data, name="logo.png"):
    settings.MEDIA_ROOT = tmp_path
    config = _config()
    config.mill_logo.save(name, ContentFile(data), save=True)
    return config


def _inner(html, tag):
    return re.findall(rf"<{tag}\b[^>]*>(.*?)</{tag}>", html, re.S)


def _paragraphs(html):
    """The inner HTML of the body's paragraphs, without the inline styles and targets."""
    return [re.sub(r'\s(?:style|target)="[^"]*"', "", inner) for inner in _inner(html, "p")]


class _Elements(HTMLParser):
    """The ``<a>`` and ``<img>`` of a page, with their attributes and (for a link) its text, unescaped."""

    def __init__(self, html):
        super().__init__()
        self.links, self.images, self._open = [], [], None
        self.feed(html)

    def handle_starttag(self, tag, attrs):
        if tag == "a":
            self._open = {"attrs": dict(attrs), "text": ""}
        elif tag == "img":
            self.images.append(dict(attrs))

    def handle_data(self, data):
        if self._open is not None:
            self._open["text"] += data

    def handle_endtag(self, tag):
        if tag == "a" and self._open is not None:
            self.links.append(self._open)
            self._open = None


def _links(html):
    """``(href, text, is_button)`` of each link, in the page's order."""
    return [(item["attrs"]["href"], item["text"], "inline-block" in item["attrs"]["style"]) for item in _Elements(html).links]


def _ratio(foreground, background):
    """WCAG 2.2 contrast ratio, written apart from the service's."""

    def relative(color):
        values = [int(color[index:index + 2], 16) / 255 for index in (1, 3, 5)]
        r, g, b = (v / 12.92 if v <= 0.03928 else ((v + 0.055) / 1.055) ** 2.4 for v in values)
        return 0.2126 * r + 0.7152 * g + 0.0722 * b

    light, dark = sorted((relative(foreground), relative(background)), reverse=True)
    return (light + 0.05) / (dark + 0.05)


def _layout(body, *, language="it", portal_url="", config=None, logo=None):
    return notice_email.layout(config or _config(), "Oggetto", body, language=language, portal_url=portal_url, logo=logo)


# --- the text ---------------------------------------------------------------------------------


def test_the_body_is_escaped_text_never_markup():
    html = _layout("Prova <script>alert(1)</script> e <b>grassetto</b> & \"virgolette\"",
                   config=_config(mill_name="<i>Frantoio</i>"))

    assert _paragraphs(html) == ["Prova &lt;script&gt;alert(1)&lt;/script&gt; e &lt;b&gt;grassetto&lt;/b&gt; &amp; &quot;virgolette&quot;"]
    assert "<script" not in html and "<b>" not in html and "<i>" not in html
    assert "&lt;i&gt;Frantoio&lt;/i&gt;" in html  # the mill's name too


def test_blank_lines_make_paragraphs_single_newlines_breaks_and_urls_links():
    body = "Buongiorno Anna,\r\nl'olio è pronto.\n\n\n  \nDettagli: https://example.org/a?b=1&c=2. Grazie\n"

    html = _layout(body)

    assert _paragraphs(html) == [
        "Buongiorno Anna,<br>l&#x27;olio è pronto.",
        'Dettagli: <a href="https://example.org/a?b=1&amp;c=2">https://example.org/a?b=1&amp;c=2</a>. Grazie',
    ]
    assert _links(html) == [("https://example.org/a?b=1&c=2", "https://example.org/a?b=1&c=2", False)]


def test_only_web_addresses_become_links():
    html = _layout("javascript:alert(1) ftp://example.org/x www.example.org")

    assert _links(html) == []
    assert _paragraphs(html) == ["javascript:alert(1) ftp://example.org/x www.example.org"]


@pytest.mark.parametrize("language, label", [("it", "Vedi la tua partita"), ("en", "See your batch"), ("fr", "Vedi la tua partita")])
def test_the_portal_link_alone_on_a_line_is_the_button(language, label):
    body = f"Il suo olio è pronto.\n  {PORTAL}  \nA presto, il link è {PORTAL}."

    html = _layout(body, language=language, portal_url=PORTAL)

    # named in the template's language; its line is the button, and the same link in a sentence adds no other
    assert _links(html) == [(PORTAL, label, True), (PORTAL, PORTAL, False)]
    assert _paragraphs(html) == ["Il suo olio è pronto.", f'A presto, il link è <a href="{PORTAL}">{PORTAL}</a>.']
    assert f'lang="{language if language != "fr" else "it"}"' in html


def test_the_portal_link_in_a_sentence_stays_a_link_and_the_button_follows_the_text():
    body = f"Lo stato della partita è qui: {PORTAL}\nA presto.\n\nGrazie."

    html = _layout(body, portal_url=PORTAL)

    assert _links(html) == [(PORTAL, PORTAL, False), (PORTAL, "Vedi la tua partita", True)]
    assert _paragraphs(html) == [f'Lo stato della partita è qui: <a href="{PORTAL}">{PORTAL}</a><br>A presto.', "Grazie."]
    button = html.index("Vedi la tua partita")
    assert html.rindex("</p>") < button < html.index("<div>")  # after the text, before the footer


@pytest.mark.parametrize("language, hint", [
    ("it", "Con il PIN a 6 cifre della ricevuta vedi anche olio, addebiti e ricevuta."),
    ("en", "With the 6-digit PIN on your receipt you also see the oil, the charges and the receipt."),
])
def test_under_the_button_the_email_says_what_the_receipt_pin_opens(language, hint):
    html = _layout(f"Il suo olio è pronto.\n{PORTAL}", language=language, portal_url=PORTAL)

    button = html.index('style="display:inline-block')
    assert button < html.index(hint.replace("'", "&#x27;")) < html.index("<div>")
    assert "Esempio" not in html and "Sample" not in html
    assert hint not in _layout("Il suo olio è pronto.", language=language, portal_url=PORTAL)  # no button, no hint


def test_on_sample_values_the_button_and_the_link_are_shown_and_never_followed():
    sample = "https://coda.frantoio.example/public/weighing?t=esempio"
    body = f"Lo stato della partita è qui: {sample}\n\n{sample}"

    html = notice_email.layout(_config(), "Oggetto", body, language="it", portal_url=sample, sample=True)

    assert _links(html) == []  # no link at all to a partita that does not exist
    assert ">Vedi la tua partita</span>" in html
    assert f"Lo stato della partita è qui: {sample}" in _paragraphs(html)[0]
    assert "<em>Esempio: nel messaggio vero il pulsante apre la pagina della partita del cliente.</em>" in html


def test_another_url_alone_on_a_line_is_a_link_not_a_button():
    other = "https://example.org/listino"

    html = _layout(f"Il listino:\n{other}\n\n{other}", portal_url=PORTAL)

    assert _links(html) == [(other, other, False), (other, other, False)]
    assert _paragraphs(html) == [f'Il listino:<br><a href="{other}">{other}</a>', f'<a href="{other}">{other}</a>']
    assert _links(_layout(PORTAL)) == [(PORTAL, PORTAL, False)]  # without the portal's link nothing is a button


# --- the mill ---------------------------------------------------------------------------------


def test_without_a_logo_the_header_is_the_mill_name_and_there_is_no_image():
    html = _layout("Testo.")

    assert _inner(html, "h1") == ["Frantoio Collaudo"]
    assert _Elements(html).images == [] and "<img" not in html


def test_the_footer_has_the_mill_details_when_they_are_set():
    plain = _layout("Testo.", config=_config(legal_name="", plant_address="", vat_number=""))
    full = _layout("Testo.", language="en", config=_config(
        legal_name="Oleificio Collaudo S.r.l.", plant_address="Via degli Ulivi 3, Bitonto", vat_number="01234567890"))

    assert "Frantoio Collaudo</div>" in plain and "P. IVA" not in plain and "VAT" not in plain
    for text in ("Oleificio Collaudo S.r.l.</div>", "Via degli Ulivi 3, Bitonto</div>", "VAT no. 01234567890</div>"):
        assert text in full


def test_the_footer_takes_the_registered_office_when_the_plant_is_not_set():
    seat_only = _layout("Testo.", config=_config(plant_address="", registered_office="Piazza Grande 1, Bitonto"))
    both = _layout("Testo.", config=_config(
        plant_address="Via degli Ulivi 3, Bitonto", registered_office="Piazza Grande 1, Bitonto"))

    assert "Piazza Grande 1, Bitonto</div>" in seat_only
    assert "Via degli Ulivi 3, Bitonto</div>" in both and "Piazza Grande 1" not in both


def test_the_email_adds_nothing_but_the_text_and_the_mill():
    html = _layout("Buongiorno Anna.", config=_config(legal_name="Oleificio Collaudo S.r.l."))
    visible = re.sub(r"\s+", " ", re.sub(r"<[^>]+>", " ", re.sub(r"<(title|style)\b.*?</\1>", " ", html, flags=re.S)))

    assert visible.split() == ["Frantoio", "Collaudo", "Buongiorno", "Anna.", "Oleificio", "Collaudo", "S.r.l."]


# --- the colours ------------------------------------------------------------------------------


@pytest.mark.parametrize("primary, button", [
    # the web-ui's buttons (actionColor of apps/web-ui/src/ui/theme.js) give the same colours
    ("", "#8e4c14"),  # the default primary #a95a18
    ("#e0b873", "#6e5a38"),  # a light primary
    ("#000000", "#000000"),
])
def test_the_button_text_reads_at_least_4_5_to_1(primary, button):
    config = _config(brand_color_primary=primary)

    colors = notice_email.palette(config)
    html = _layout(PORTAL, config=config, portal_url=PORTAL)

    assert (colors["button"], colors["button_text"]) == (button, "#ffffff")
    assert _ratio(colors["button_text"], colors["button"]) >= 4.5
    assert f'bgcolor="{button}"' in html
    assert "color:#ffffff" in _Elements(html).links[0]["attrs"]["style"]


def test_a_blank_palette_is_the_web_ui_default_and_a_dark_background_is_lightened():
    default = notice_email.palette(_config(brand_color_primary="", brand_color_background="", brand_color_text=""))
    dark = notice_email.palette(_config(brand_color_background="#202020", brand_color_text="#f0f0f0"))

    assert (default["accent"], default["background"], default["text"]) == ("#a95a18", "#f8edd8", "#362518")
    # a light text colour does not read on the white card: the darkest neutral instead
    assert dark["text"] == "#2b2521"
    assert _ratio(dark["text"], dark["background"]) >= 4.5 and dark["background"] != "#202020"


# --- the logo ---------------------------------------------------------------------------------


def test_a_small_logo_goes_as_it_is_shown_at_its_size(settings, tmp_path):
    data = _image(120, 40)
    logo = notice_email.mill_logo(_with_logo(settings, tmp_path, data))

    assert (logo.data, logo.subtype, logo.width, logo.height) == (data, "png", 120, 40)


@pytest.mark.parametrize("width, height, kind, shown, sent", [
    (1200, 300, "PNG", (240, 60), (480, 120)),  # larger than twice its box: reduced
    (100, 40, "WEBP", (100, 40), (100, 40)),  # not every client shows WebP: as PNG
])
def test_a_large_or_webp_logo_is_sent_as_a_png_twice_its_box(settings, tmp_path, width, height, kind, shown, sent):
    from PIL import Image

    logo = notice_email.mill_logo(_with_logo(settings, tmp_path, _image(width, height, kind), name=f"logo.{kind.lower()}"))

    assert (logo.subtype, (logo.width, logo.height)) == ("png", shown)
    with Image.open(BytesIO(logo.data)) as image:
        assert (image.format, image.size) == ("PNG", sent)


def test_a_logo_refused_by_the_size_check_is_left_out(settings, tmp_path):
    # wider than images.MAX_SIDE, though Pillow would open it
    config = _with_logo(settings, tmp_path, bomb_png(5000, 10))

    assert notice_email.mill_logo(config) is None
    html = _layout("Testo.", config=config, logo=notice_email.mill_logo(config))
    assert "<img" not in html and _inner(html, "h1") == ["Frantoio Collaudo"]


@pytest.mark.parametrize("broken", ["missing", "not_an_image"])
def test_an_unreadable_logo_is_left_out(settings, tmp_path, broken):
    config = _with_logo(settings, tmp_path, b"not an image at all" if broken == "not_an_image" else _image())
    if broken == "missing":
        (tmp_path / config.mill_logo.name).unlink()

    assert notice_email.mill_logo(config) is None


@pytest.mark.parametrize("kind, subtype", [("PNG", "png"), ("JPEG", "jpeg"), ("GIF", "gif"), ("WEBP", "png"),
                                           ("BMP", "png"), ("TIFF", "png")])
def test_the_formats_of_a_small_logo(settings, tmp_path, kind, subtype):
    logo = notice_email.mill_logo(_with_logo(settings, tmp_path, _image(100, 40, kind), name=f"logo.{kind.lower()}"))

    assert (logo.subtype, logo.width, logo.height) == (subtype, 100, 40)


@pytest.mark.parametrize("broken", ["too_large", "missing", "not_an_image"])
def test_a_logo_left_out_of_the_emails_is_logged(settings, tmp_path, monkeypatch, caplog, broken):
    data = {"too_large": bomb_png(5000, 10), "not_an_image": b"not an image at all"}.get(broken) or _image()
    config = _with_logo(settings, tmp_path, data)
    if broken == "missing":
        (tmp_path / config.mill_logo.name).unlink()
    monkeypatch.setattr(logging.getLogger("oilmill"), "propagate", True)  # to caplog, on the root logger

    with caplog.at_level(logging.WARNING):
        assert notice_email.mill_logo(config) is None

    assert [record.levelno for record in caplog.records if "logo" in record.getMessage().lower()][-1:] == [logging.WARNING]


def test_the_logo_is_the_header_image_with_the_mill_name_as_its_text(settings, tmp_path):
    config = _with_logo(settings, tmp_path, _image(400, 100))
    logo = notice_email.mill_logo(config)

    inline = _Elements(_layout("Testo.", config=config, logo=logo)).images
    shown = _Elements(notice_email.preview("Oggetto", "Testo.", language="it", config=config)).images

    assert [(item["src"], item["alt"], item["width"], item["height"]) for item in inline] == [
        ("cid:mill-logo@oilmill", "Frantoio Collaudo", "240", "60")]
    assert [item["src"][:22] for item in shown] == ["data:image/png;base64,"]


def test_a_layout_that_fails_leaves_the_email_as_its_text_alone(monkeypatch, caplog):
    _config(notification_email_enabled=True, notification_smtp_host="smtp.example.org", notification_smtp_port=25,
            notification_smtp_use_tls=False, notification_from_email="frantoio@example.org")
    NotificationTemplate.objects.filter(event="oil_ready", channel="email", language="it").update(
        body="Buongiorno {first_name},\nolio pronto: {oil_kg} kg.")
    customer = CustomerFactory(first_name="Anna", email="anna.cliente@example.org", consent_email=True, preferred_language="it")
    ticket = QueueTicketFactory(customer=customer, status=QueueTicket.STATUS_COMPLETED, weighings=[WeighingFactory(customer=customer)])
    MillingBatch.objects.create(ticket=ticket, started_at=timezone.now(), completed_at=timezone.now(),
                                oil_liters=Decimal("41.25"), oil_kg=Decimal("37.79"))
    notification = CustomerNotificationFactory(ticket=ticket, channel="email")

    def broken(*args, **kwargs):
        raise RuntimeError("layout of the text for Anna")

    monkeypatch.setattr(notice_email, "layout", broken)
    monkeypatch.setattr(logging.getLogger("oilmill"), "propagate", True)  # to caplog, on the root logger

    assert notices.send_notification_task(notification.id) == CustomerNotification.STATUS_SENT
    assert CustomerNotification.objects.get(pk=notification.pk).status == CustomerNotification.STATUS_SENT
    message = mail.outbox[0]
    assert [part.get_content_type() for part in message.message().walk()] == ["text/plain"]
    assert message.alternatives == []
    assert message.body == "Buongiorno Anna,\nolio pronto: 37,79 kg."
    # the error's type, never its text: it may quote the message
    assert "layout failed (RuntimeError)" in caplog.text and "Anna" not in caplog.text
