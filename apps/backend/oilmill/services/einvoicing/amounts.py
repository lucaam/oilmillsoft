"""The amounts of an e-invoice (WG-F, docs/specs/parere-ondata-g.md §3.3): lines, VAT summary
(DatiRiepilogo), totals and the stamp duty.

In the file the lines are always net: ``PrezzoUnitario`` up to 8 decimals, ``PrezzoTotale`` at the
cent. How a line's amount was entered is the draft's ``prices_include_vat``:

- included (the price list's default, the partite and the by-product sales): the line's gross
  (``amount_gross``) is what the customer pays. The VAT is taken out per rate and nature on the
  sum of the gross amounts (taxable = gross × 100 / (100 + rate) at the cent, VAT = gross −
  taxable) and the taxable is spread on the lines in proportion to their gross (largest remainder
  at the cent): the document's total is the sum of the gross amounts, the lines add up to the
  taxable (control 00422) and the VAT differs from taxable × rate by less than a cent (00421);
- excluded (a self-invoice, free lines entered net): ``total_price`` is entered, the VAT of a rate
  is taxable × rate / 100 at the cent and is spread on the lines for their gross.

``unit_price`` is ``total_price / quantity`` (8 decimals; control 00423 holds within its cent),
or the net unit price entered (excluded); a line without quantity has the unit price of its total. A rate of zero needs its nature (N1…),
which never has VAT.

Stamp duty (§3.3): the sum of the lines whose nature counts for it (``VatNatureCode.stamp_duty``:
N1, N2.x, N4 as seeded, to be verified), the stamp duty's own refund line excluded, above
``BOLLO_THRESHOLD`` (77.47: strictly above) makes ``BolloVirtuale=SI`` with ``BOLLO_AMOUNT``
(2.00). A self-invoice carries VAT: never a stamp duty.
"""

from decimal import ROUND_FLOOR, ROUND_HALF_UP, Decimal

from ...models import EInvoiceLine
from ..common import CENT, quantize
from .common import HUNDRED, PRICE_STEP, ZERO


def allocate(total, weights):
    """``total`` (at the cent) spread on ``weights`` in proportion, at the cent, adding up exactly
    (largest remainder; ties to the first). All weights zero: everything on the first."""
    total = quantize(total)
    weights = [Decimal(weight) for weight in weights]
    if not weights:
        return []
    base = sum(weights, Decimal("0"))
    if base == 0:
        return [total] + [ZERO] * (len(weights) - 1)
    cents = int((total / CENT).to_integral_value())
    raw = [Decimal(cents) * weight / base for weight in weights]
    floors = [int(value.to_integral_value(rounding=ROUND_FLOOR)) for value in raw]
    left = cents - sum(floors)
    order = sorted(range(len(raw)), key=lambda index: (-(raw[index] - floors[index]), index))
    for index in order[:left]:
        floors[index] += 1
    return [quantize(Decimal(value) * CENT) for value in floors]


def scorporo(gross, rate):
    """``(taxable, vat)`` of a gross amount at ``rate`` (percent)."""
    gross = quantize(gross)
    if not rate:
        return gross, ZERO
    taxable = quantize(gross * HUNDRED / (HUNDRED + Decimal(rate)))
    return taxable, gross - taxable


def vat_on(taxable, rate):
    return quantize(Decimal(taxable) * Decimal(rate) / HUNDRED) if rate else ZERO


def _key(line):
    return (Decimal(line.vat_rate), line.vat_nature or "")


def reprice(lines, *, prices_include_vat):
    """Set ``total_price``, ``unit_price`` and ``amount_gross`` of ``lines`` (EInvoiceLine, in
    place) from what was entered (see the module); returns the summary rows."""
    groups = {}
    for line in lines:
        groups.setdefault(_key(line), []).append(line)
    for (rate, _nature), members in groups.items():
        if prices_include_vat:
            gross = sum((quantize(line.amount_gross) for line in members), ZERO)
            taxable, _vat = scorporo(gross, rate)
            for line, share in zip(members, allocate(taxable, [quantize(line.amount_gross) for line in members]), strict=True):
                line.total_price = share
        else:
            taxable = sum((quantize(line.total_price) for line in members), ZERO)
            vat = vat_on(taxable, rate)
            for line, share in zip(members, allocate(vat, [quantize(line.total_price) for line in members]), strict=True):
                line.amount_gross = quantize(line.total_price) + share
        for line in members:
            line.total_price = quantize(line.total_price)
            if not prices_include_vat and line.unit_price is not None:
                continue  # entered net: the total was computed from it
            if line.quantity:
                line.unit_price = (Decimal(line.total_price) / Decimal(line.quantity)).quantize(PRICE_STEP,
                                                                                              rounding=ROUND_HALF_UP)
            else:
                line.unit_price = Decimal(line.total_price).quantize(PRICE_STEP)
    return summary(lines)


def summary(lines):
    """The VAT summary of ``lines`` (DatiRiepilogo): ``[{"vat_rate", "nature", "taxable", "vat",
    "gross"}]`` (Decimal), the highest rate first, then the natures in order."""
    rows = {}
    for line in lines:
        key = _key(line)
        row = rows.setdefault(key, {"vat_rate": key[0].quantize(CENT), "nature": key[1], "taxable": ZERO, "vat": ZERO,
                                    "gross": ZERO})
        row["taxable"] += quantize(line.total_price)
        row["gross"] += quantize(line.amount_gross)
    for row in rows.values():
        row["vat"] = row["gross"] - row["taxable"]
    return sorted(rows.values(), key=lambda row: (-row["vat_rate"], row["nature"]))


def totals(rows):
    taxable = sum((row["taxable"] for row in rows), ZERO)
    vat = sum((row["vat"] for row in rows), ZERO)
    return {"taxable": taxable, "vat": vat, "total": taxable + vat}


def stamp_duty_base(lines, duty_natures):
    """The amount that counts for the stamp duty: the lines of a nature in ``duty_natures``, the
    refund line of the duty itself excluded."""
    return sum((quantize(line.total_price) for line in lines
                if line.vat_nature in duty_natures and line.kind != EInvoiceLine.KIND_STAMP_DUTY), ZERO)
