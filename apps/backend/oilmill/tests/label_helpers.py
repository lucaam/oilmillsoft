"""Shared helpers of the WH-E tests (test_labels, test_finished_goods; docs/specs/parere-ondata-h.md §4):
the mill's own oil in a tank (an opening balance of the mill, a month back, so that a lot dated in the
past finds it), a lot of the mill (L/L1) of 0.75 L bottles, the texts of the label (never seeded: the
tests enter them, unverified unless asked), a template and an article ready to print."""

from datetime import timedelta
from decimal import Decimal

from django.utils import timezone

from oilmill.models import CategoryLabelText, LabelTemplate, OriginLabelText, TankMovement
from oilmill.services import bottling, stock
from oilmill.tests.bottling_helpers import R, bottle, mill_data, office_user, tank  # noqa: F401 (re-exported)
from oilmill.tests.factories import ProductArticleFactory

D = Decimal
ARTICLES = "/api/v1/labels/articles/"
CATEGORY_TEXTS = "/api/v1/labels/category-texts/"
ORIGIN_TEXTS = "/api/v1/labels/origin-texts/"
TEMPLATES = "/api/v1/labels/templates/"
PREVIEW = "/api/v1/labels/preview/"
PRINTS = "/api/v1/labels/prints/"
LOTS = "/api/v1/finished-goods/lots/"
MOVEMENTS = "/api/v1/finished-goods/movements/"
STOCK = "/api/v1/finished-goods/stock/"
SALES = "/api/v1/finished-goods/sales/"
POLICY = "/api/v1/admin-policy/labels/"
COLD = {"cold_extraction": True, "first_cold_pressing": False}


def mill_oil(kg="500.00", storage=None, *, days=30, cold=None, category="evo"):
    """``storage`` (a new tank by default) holding ``kg`` of the mill's own oil since ``days`` ago; with
    ``cold`` the load carries that "a freddo" (as a milling's load would)."""
    storage = storage or tank()
    movement, _warnings = stock.move(kind=TankMovement.KIND_OPENING_BALANCE, tank=storage, owner=None, kg=D(kg), actor=None,
                                     reason="Giacenza di avvio del frantoio", occurred_at=timezone.now() - timedelta(days=days))
    TankMovement.objects.filter(pk=movement.pk).update(opening_category=category, cold_after=cold)
    return storage


def three_quarter():
    """A 0.75 L glass bottle."""
    return bottle("0.750")


def mill_lot(storage=None, *, kg="82.44", units=120, fmt=None, actor=None, **options):
    """A lot of the mill of ``units`` bottles of 0.75 L (90.00 L) from ``storage`` (500 kg of the mill's
    oil by default): ``(run, warnings, fmt)``."""
    storage = storage or mill_oil()
    fmt = fmt or three_quarter()
    options.setdefault("category", "evo")
    run, warnings = bottling.record_mill_run(tank_id=storage.id, bulk_kg=kg, lines=[{"format_id": fmt.id, "units": units}],
                                             actor=actor or office_user(), **options)
    return run, warnings, fmt


def texts(*, verified=False, category="evo", origin="1"):
    """The category and origin texts of the label, entered by hand (``verified`` False by default)."""
    moment = timezone.now() if verified else None
    category_text = CategoryLabelText.objects.create(
        category=category, text="Olio extra vergine di oliva - olio d'oliva di categoria superiore ottenuto direttamente "
                                "dalle olive e unicamente mediante procedimenti meccanici", verified=verified, verified_at=moment)
    origin_text = OriginLabelText.objects.create(origin_code=origin, text="Prodotto in Italia da olive raccolte in Italia",
                                                 verified=verified, verified_at=moment)
    return category_text, origin_text


def template(**fields):
    """A template of 70 × 50 mm on A4 (2 × 5 per sheet with 3 mm margins), the default fields."""
    values = {"code": "STD", "name": "Etichetta standard", "width_mm": D("70.0"), "height_mm": D("50.0"), **fields}
    return LabelTemplate.objects.create(**values)


def article(fmt, **fields):
    """An extra virgin article of ``fmt``, the mill's operator, a storage text and a nutrition table."""
    values = {"category": "evo", "format": fmt, "storage_text": "Conservare in luogo fresco e asciutto, lontano dalla luce",
              "nutrition_basis": "generally_accepted",
              "nutrition": {"energy_kj": "3404.0", "energy_kcal": "828.0", "fat": "92.00", "saturates": "14.00",
                            "carbohydrate": "0.00", "sugars": "0.00", "protein": "0.00", "salt": "0.00"}, **fields}
    return ProductArticleFactory(**values)


def ready(**lot_options):
    """Everything a print of a lot of the mill needs: the mill's data, verified texts, a template, a lot
    with a TMC and an article of its format. ``(run, fmt, article, template)``."""
    mill_data()
    texts(verified=True)
    lot_options.setdefault("best_before", (timezone.localdate() + timedelta(days=540)).isoformat())
    run, _warnings, fmt = mill_lot(**lot_options)
    layout = template()
    return run, fmt, article(fmt), layout


def _png(width, height, bit_depth, colour_type, idat):
    import struct
    import zlib

    def chunk(kind, data):
        return struct.pack(">I", len(data)) + kind + data + struct.pack(">I", zlib.crc32(kind + data) & 0xFFFFFFFF)

    return (b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR", struct.pack(">IIBBBBB", width, height, bit_depth, colour_type, 0, 0, 0))
            + chunk(b"IDAT", idat) + chunk(b"IEND", b""))


def png_bytes(width=30, height=20):
    """A small valid PNG (a green rectangle): the EU organic logo of the tests (domain fix A-4)."""
    import zlib

    rows = b"".join(b"\x00" + b"\x2e\x8b\x57" * width for _row in range(height))
    return _png(width, height, 8, 2, zlib.compress(rows))


def bomb_png(width=20000, height=20000):
    """A valid PNG of a few KB with ``width`` x ``height`` black pixels (1 bit): by default a decompression bomb."""
    import zlib

    row, packer = b"\x00" * (1 + (width + 7) // 8), zlib.compressobj()
    return _png(width, height, 1, 0, b"".join(packer.compress(row) for _row in range(height)) + packer.flush())


def organic_logo(item, *, actor=None):
    """``item`` (an article) with the EU organic logo uploaded (services.labels.attach_organic_logo)."""
    from django.core.files.uploadedfile import SimpleUploadedFile

    from oilmill.services import labels

    return labels.attach_organic_logo(item.id, SimpleUploadedFile("logo-bio.png", png_bytes(), content_type="image/png"),
                                      actor=actor or office_user())


def print_body(run, item=None, layout=None, **fields):
    body = {"run_id": run.id, **fields}
    if item is not None:
        body["article_id"] = item.id
    if layout is not None:
        body["template_id"] = layout.id
    return body
