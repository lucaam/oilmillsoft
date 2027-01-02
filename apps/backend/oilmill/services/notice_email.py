"""The HTML of a customer email: the plain text of its template, escaped, in the mill's layout (logo,
brand colours, the mill's details in the footer), with tables and inline styles for the email
clients. The logo is the only image: inline (CID) in a message, a data: URI in a preview. The layout
adds nothing about the customer: beyond the text it shows only the mill's own data.
"""

import logging
import re
from base64 import b64encode
from dataclasses import dataclass
from email.mime.image import MIMEImage
from io import BytesIO

from django.core.mail import EmailMultiAlternatives
from django.template.loader import render_to_string

from ..models import AppConfiguration
from . import images

logger = logging.getLogger(__name__)

TEMPLATE = "oilmill/notice_email.html"
LOGO_CID = "mill-logo@oilmill"
# the logo's box in CSS pixels; the image sent is at most twice as large (sharp on HiDPI screens)
LOGO_WIDTH = 240
LOGO_HEIGHT = 64
# what every email client shows (Outlook has no WebP): any other format goes as PNG
EMAIL_IMAGE_TYPES = {"PNG": "png", "JPEG": "jpeg", "GIF": "gif"}
PNG_MODES = frozenset({"1", "L", "LA", "P", "RGB", "RGBA"})

# the web-ui's default palette (DEFAULT_BRAND_COLORS of apps/web-ui/src/ui/theme.js)
DEFAULT_COLORS = {"primary": "#a95a18", "background": "#f8edd8", "text": "#362518"}
HEX = re.compile(r"#[0-9a-f]{6}", re.IGNORECASE)
WHITE = "#ffffff"
BLACK = "#000000"
DARK_TEXT = "#2b2521"  # the web-ui's darkest neutral
# the web-ui's buttons (theme.js, actionColor): the primary darkened until white reads 6.5:1 on it,
# above the 4.5:1 of WCAG 1.4.3
ACTION_CONTRAST = 6.5
TEXT_CONTRAST = 7  # the body text on the white card, as the web-ui's text on its page
FOOTER_CONTRAST = 4.5

# a web address, without the punctuation that ends a sentence after it
URL = re.compile(r"https?://[^\s<>\"']*[^\s<>\"'.,;:!?)\]}]")
BLANK_LINE = re.compile(r"\n[ \t]*\n")
FALLBACK_LANGUAGE = "it"  # the labels of a language they do not have (as notices.FALLBACK_LANGUAGE)
# the link opens the partita's public page (its state, weights and wait); the receipt's PIN opens the rest
BUTTON_LABELS = {"it": "Vedi la tua partita", "en": "See your batch"}
PIN_HINTS = {"it": "Con il PIN a 6 cifre della ricevuta vedi anche olio, addebiti e ricevuta.",
             "en": "With the 6-digit PIN on your receipt you also see the oil, the charges and the receipt."}
# the preview on sample values: its link opens no partita, so it is shown and never followed
SAMPLE_NOTES = {"it": "Esempio: nel messaggio vero il pulsante apre la pagina della partita del cliente.",
                "en": "Sample: in the real message the button opens the customer's batch page."}
VAT_LABELS = {"it": "P. IVA", "en": "VAT no."}


@dataclass(frozen=True)
class Logo:
    data: bytes
    subtype: str  # of the MIME type image/<subtype>
    width: int  # shown at, in CSS pixels
    height: int

    def data_uri(self) -> str:
        return f"data:image/{self.subtype};base64,{b64encode(self.data).decode('ascii')}"


# --- colours ----------------------------------------------------------------------------------


def _rgb(color):
    return [int(color[start:start + 2], 16) for start in (1, 3, 5)]


def mix(color, other, ratio) -> str:
    """``color`` moved towards ``other`` by ``ratio`` (0 to 1) in sRGB, rounded as the web-ui's ``mix``."""
    return "#" + "".join(f"{int(a + (b - a) * ratio + 0.5):02x}" for a, b in zip(_rgb(color), _rgb(other), strict=True))


def luminance(color) -> float:
    """The WCAG 2.2 relative luminance of a ``#rrggbb`` colour."""
    r, g, b = (value / 12.92 if value <= 0.03928 else ((value + 0.055) / 1.055) ** 2.4
               for value in (channel / 255 for channel in _rgb(color)))
    return 0.2126 * r + 0.7152 * g + 0.0722 * b


def contrast(color, other) -> float:
    light, dark = sorted((luminance(color), luminance(other)), reverse=True)
    return (light + 0.05) / (dark + 0.05)


def _towards(color, target, reads) -> str:
    """The first colour from ``color`` to ``target``, in hundredths, that ``reads``."""
    for step in range(101):
        candidate = mix(color, target, step / 100)
        if reads(candidate):
            return candidate
    return target


def palette(config) -> dict:
    """The email's colours from the mill's brand colours (the web-ui's defaults when blank), each readable where it goes."""
    colors = {**DEFAULT_COLORS, **{name: value.lower() for name, value in config.brand_colors().items()
                                   if name in DEFAULT_COLORS and HEX.fullmatch(value)}}
    text = colors["text"] if contrast(colors["text"], WHITE) >= TEXT_CONTRAST else DARK_TEXT
    return {
        "accent": colors["primary"],
        "button": _towards(colors["primary"], BLACK, lambda color: contrast(WHITE, color) >= ACTION_CONTRAST),
        "button_text": WHITE,
        "text": text,
        # the page around the card, light enough for the footer's text
        "background": _towards(colors["background"], WHITE, lambda color: contrast(text, color) >= FOOTER_CONTRAST),
    }


# --- logo -------------------------------------------------------------------------------------


def mill_logo(config) -> Logo | None:
    """The mill's logo for an email, at most twice its box; None without one, or when it cannot be used."""
    if not config.mill_logo:
        return None
    try:
        with config.mill_logo.open("rb") as handle:
            data = handle.read()
        # a logo stored before the upload's size check must not be decoded either
        images.check_size(BytesIO(data), field="mill_logo")
        return _email_logo(data)
    except images.ImageError:
        logger.warning("Mill logo too large for the emails: sent without it")
    except Exception as exc:  # missing, unreadable, not an image: the email carries the name instead
        logger.warning("Mill logo unreadable for the emails (%s): sent without it", type(exc).__name__)
    return None


def _email_logo(data) -> Logo:
    from PIL import Image  # reportlab's dependency

    with Image.open(BytesIO(data)) as image:
        width, height = image.size
        scale = min(1, LOGO_WIDTH / width, LOGO_HEIGHT / height)
        shown = (max(1, round(width * scale)), max(1, round(height * scale)))
        subtype = EMAIL_IMAGE_TYPES.get(image.format)
        if subtype and width <= 2 * LOGO_WIDTH and height <= 2 * LOGO_HEIGHT:
            return Logo(data, subtype, *shown)
        image.thumbnail((2 * LOGO_WIDTH, 2 * LOGO_HEIGHT))
        reduced = image if image.mode in PNG_MODES else image.convert("RGBA")
        buffer = BytesIO()
        reduced.save(buffer, "PNG")
    return Logo(buffer.getvalue(), "png", *shown)


# --- layout -----------------------------------------------------------------------------------


def _parts(line) -> list:
    """``line`` as ``{"text"}`` and ``{"url"}`` pieces."""
    parts, start = [], 0
    for match in URL.finditer(line):
        if match.start() > start:
            parts.append({"text": line[start:match.start()]})
        parts.append({"url": match.group()})
        start = match.end()
    if start < len(line):
        parts.append({"text": line[start:]})
    return parts


def blocks(text, *, language=FALLBACK_LANGUAGE, portal_url="", sample=False) -> list:
    """The body as paragraphs (``{"lines"}`` of text and links, blank lines between them) and the portal's button
    (``{"button", "label", "hint", "sample"}``): in place of a line that is only its link, else after the text when a
    sentence cites it. ``sample``: the link is a sample one, shown as text and never as a link."""
    button = {"button": portal_url, "label": BUTTON_LABELS.get(language, BUTTON_LABELS[FALLBACK_LANGUAGE]),
              "hint": PIN_HINTS.get(language, PIN_HINTS[FALLBACK_LANGUAGE]),
              "sample": SAMPLE_NOTES.get(language, SAMPLE_NOTES[FALLBACK_LANGUAGE]) if sample else ""}
    result, placed, cited = [], False, False
    paragraphs = (item.strip() for item in BLANK_LINE.split((text or "").replace("\r\n", "\n").replace("\r", "\n")))
    for paragraph in filter(None, paragraphs):
        lines = []
        for line in paragraph.split("\n"):
            if portal_url and line.strip() == portal_url:
                if lines:
                    result.append({"lines": lines})
                    lines = []
                result.append(button)
                placed = True
                continue
            parts = _parts(line)
            cited = cited or (bool(portal_url) and {"url": portal_url} in parts)
            if sample:
                parts = [{"text": portal_url} if part == {"url": portal_url} else part for part in parts]
            lines.append(parts)
        if lines:
            result.append({"lines": lines})
    if cited and not placed:
        result.append(button)
    return result


def footer(config, language) -> list:
    """The mill's lines at the bottom: its legal name (else its name), the plant's address (else the
    registered office: the plant is filled in only when it differs from it), the VAT number."""
    vat = f"{VAT_LABELS.get(language, VAT_LABELS[FALLBACK_LANGUAGE])} {config.vat_number}" if config.vat_number else ""
    address = config.plant_address or config.registered_office
    return [line for line in (config.legal_name or config.mill_name, address, vat) if line]


def layout(config, subject, body, *, language, portal_url="", logo=None, inline=True, sample=False) -> str:
    """The HTML of an email; the logo by its Content-ID when ``inline``, else as a data: URI; ``sample``: the
    portal's link is a sample one (see ``blocks``)."""
    language = language if language in BUTTON_LABELS else FALLBACK_LANGUAGE
    shown = None
    if logo is not None:
        shown = {"src": f"cid:{LOGO_CID}" if inline else logo.data_uri(), "width": logo.width, "height": logo.height}
    # every value is escaped by the template's autoescape: nothing here is marked safe
    return render_to_string(TEMPLATE, {
        "language": language,
        "subject": subject,
        "mill_name": config.mill_name,
        "logo": shown,
        "blocks": blocks(body, language=language, portal_url=portal_url, sample=sample),
        "footer": footer(config, language),
        "colors": palette(config),
    })


def message(config, subject, body, *, language, portal_url="", **email) -> EmailMultiAlternatives:
    """``body`` as the text part and its layout as the HTML one, with the logo inline; the text alone when the layout fails."""
    result = EmailMultiAlternatives(subject, body, **email)
    logo = mill_logo(config)
    try:
        html = layout(config, subject, body, language=language, portal_url=portal_url, logo=logo)
    except Exception as exc:
        # the notice still leaves; the error's type only: its text may quote the message
        logger.error("Notice email: layout failed (%s), sent as plain text", type(exc).__name__)
        return result
    result.attach_alternative(html, "text/html")
    if logo is not None:
        image = MIMEImage(logo.data, _subtype=logo.subtype)
        image.add_header("Content-ID", f"<{LOGO_CID}>")
        image.add_header("Content-Disposition", "inline", filename=f"logo.{logo.subtype}")
        result.attach(image)
        result.mixed_subtype = "related"  # the image belongs to the HTML part
    return result


def preview(subject, body, *, language, portal_url="", config=None, sample=False) -> str:
    """The layout of an email as a browser shows it, the logo as a data: URI; ``sample``: on sample values."""
    config = config or AppConfiguration.get_current()
    return layout(config, subject, body, language=language, portal_url=portal_url, logo=mill_logo(config), inline=False,
                  sample=sample)
