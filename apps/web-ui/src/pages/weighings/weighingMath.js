// Exact decimal arithmetic for the weighings page (docs/specs/fase-2-ux-offline.md §5.3 WP6):
// the API sends kilos (3 decimals), euros (2) and prices per kg (4) as decimal strings, and the
// previews must say what the backend will compute (Decimal, ROUND_HALF_UP). Floats and toFixed
// gave 5.5 × 3 = 16.499999 and 55.35 / 410 = 0.13499999. Here every value is an integer of
// 10^-digits units (BigInt), and goes back to a decimal string.

const DECIMAL = /^\s*(-?)(\d*)(?:[.,](\d*))?\s*$/

// "16,5" -> "16.5": what the inputs accept, as the API wants it (a string, never a float)
export const decimalInput = (value) => String(value ?? '').trim().replace(',', '.')

// A decimal text (or a finite number) as BigInt units of 10^-digits, rounded half up; null
// when it is not a number.
export function toUnits(value, digits) {
  if (typeof value === 'number') {
    if (!Number.isFinite(value)) return null
    value = String(value)
  }
  const match = DECIMAL.exec(String(value ?? ''))
  if (!match || (match[2] === '' && !match[3])) return null
  const [, sign, whole, fraction = ''] = match
  let units = BigInt((whole || '0') + fraction.padEnd(digits, '0').slice(0, digits))
  if (fraction.length > digits && Number(fraction[digits]) >= 5) units += 1n
  return sign && units !== 0n ? -units : units
}

// BigInt units of 10^-digits -> "16.500"
export function unitsText(units, digits) {
  if (units === null || units === undefined) return ''
  const negative = units < 0n
  const absolute = negative ? -units : units
  const scale = 10n ** BigInt(digits)
  const whole = absolute / scale
  const fraction = digits > 0 ? `.${String(absolute % scale).padStart(digits, '0')}` : ''
  return `${negative ? '-' : ''}${whole}${fraction}`
}

// The decimal places a text has ("0.1235" -> 4); null when it is not a number.
export function decimalPlaces(value) {
  const match = DECIMAL.exec(String(value ?? ''))
  if (!match || (match[2] === '' && !match[3])) return null
  return (match[3] || '').length
}

// a non-negative decimal with at most `digits` decimals ("0.135", "410", "0,5")
export function isDecimal(value, digits, { positive = false } = {}) {
  const text = decimalInput(value)
  const places = decimalPlaces(text)
  if (places === null || places > digits || text.startsWith('-')) return false
  return positive ? toUnits(text, digits) > 0n : true
}

const KG = 3

// Crates of a load the operator did not count, as the backend counts them
// (WeighingConfiguration.box_count_for): ceil(gross / limit), at least 1. null without a gross.
export function crateCount(grossKg, limitKg) {
  const gross = toUnits(grossKg, KG)
  if (gross === null || gross <= 0n) return null
  const limit = toUnits(limitKg, KG)
  if (limit === null || limit <= 0n || gross <= limit) return 1
  return Number((gross + limit - 1n) / limit)
}

// The preview of a manual weighing: crates, tare and net as decimal strings with 3 decimals
// ('' where unknown). `mode` 'crates' (tare = crates × tare per crate; crates from the gross
// unless `boxCount` is given) or 'manual' (the typed tare). The net never goes below zero here:
// the backend refuses a net ≤ 0 with its own message.
export function weighingPreview({ grossKg, mode = 'crates', boxCount = null, boxTareKg, limitKg, manualTareKg }) {
  const gross = toUnits(grossKg, KG)
  const validGross = gross !== null && gross > 0n
  const autoBoxes = validGross ? crateCount(grossKg, limitKg) : null
  const boxes = mode === 'crates' ? (boxCount ?? autoBoxes) : null
  let tare = null
  if (mode === 'manual') {
    tare = toUnits(manualTareKg, KG)
  } else if (boxes !== null) {
    const perCrate = toUnits(boxTareKg, KG)
    tare = perCrate === null ? null : perCrate * BigInt(boxes)
  }
  let net = null
  if (validGross && tare !== null) net = gross > tare ? gross - tare : 0n
  return {
    autoBoxes,
    boxes,
    tare: unitsText(tare, KG),
    net: unitsText(net, KG),
  }
}

// The tare the backend would take for this gross without a manual entry (to tell whether a
// typed tare needs the confirmation).
export function defaultTare(grossKg, boxTareKg, limitKg) {
  return weighingPreview({ grossKg, mode: 'crates', boxTareKg, limitKg }).tare
}

// The same weight in two texts ("20" and "20.000")?
export function sameKg(a, b) {
  const left = toUnits(a, KG)
  const right = toUnits(b, KG)
  return left !== null && right !== null && left === right
}

// A total in euros typed by the operator over `netKg` kilos -> the price per kg with 4 decimals
// (half up), as the API stores it: 55.35 € on 410 kg is "0.1350" (0.135 €/kg), never 0.14.
// '' when either is not a number or the net is zero.
export function pricePerKgFromTotal(total, netKg) {
  const cents = toUnits(decimalInput(total), 2)
  const grams = toUnits(netKg, KG)
  if (cents === null || grams === null || grams <= 0n || cents < 0n) return ''
  // € / kg = (cents / 100) / (grams / 1000); in units of 10^-4: cents × 10^5 / grams
  const numerator = cents * 100000n
  const units = (2n * numerator + grams) / (2n * grams) // half up
  return unitsText(units, 4)
}
