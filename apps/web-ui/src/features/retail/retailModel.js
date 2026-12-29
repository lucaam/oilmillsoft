import i18n from '../../i18n'
import { describeError } from '../../lib/api'
import { formatEuro, readableDates } from '../../lib/format'

// Pure helpers of the counter. The server prices every line and checks every rule again; here
// only what the screen needs before sending: the cart's total and the payment split in cents
// (BigInt: never float maths on amounts), the document's number and serial, the translated codes.

export const RT_NUMBER = /^\d{4}-\d{4}$/
export const RT_SERIAL = /^[A-Z0-9]{1,20}$/
export const Z_NUMBER = /^\d{4}$/
export const REASON_MIN = 10
export const REASON_MAX = 200
export const SALE_STATUSES = Object.freeze(['draft', 'confirmed', 'voided', 'cancelled'])
export const POLICY_CHOICES = Object.freeze({
  retail_require_rt_document: ['require', 'warn'],
  retail_s0_period: ['weekly', 'daily', 'per_sale'],
  retail_void_roles: ['admins', 'staff'],
})

export const reasonValid = (text) => {
  const length = String(text ?? '').trim().length
  return length >= REASON_MIN && length <= REASON_MAX
}

// An amount typed or read ("12.50", "12,5", "3") as BigInt cents, or null when it is not one (more
// than two decimals included).
export function centsOf(value) {
  const match = /^(\d{1,9})(?:[.,](\d{0,2}))?$/.exec(String(value ?? '').trim())
  if (!match) return null
  return BigInt(match[1]) * 100n + BigInt((match[2] || '').padEnd(2, '0') || '0')
}

// BigInt cents as the API's decimal text ("12.50").
export function fromCents(cents) {
  const value = cents < 0n ? -cents : cents
  return `${cents < 0n ? '-' : ''}${value / 100n}.${String(value % 100n).padStart(2, '0')}`
}

// A positive whole number of units typed in a field, or null.
export function parseUnits(text) {
  const value = String(text ?? '').trim()
  if (!/^\d{1,6}$/.test(value)) return null
  const number = Number(value)
  return number > 0 ? number : null
}

// A decimal text with up to `digits` decimals as a BigInt of 10^-digits units, or null.
function scaled(value, digits) {
  const match = /^(\d{1,12})(?:\.(\d*))?$/.exec(String(value ?? '').trim())
  if (!match || (match[2] || '').length > digits) return null
  return BigInt(match[1] + (match[2] || '').padEnd(digits, '0'))
}

// The gross of `units` of a catalogue line in cents, as the server computes it (pricing.vat_of): the
// amount units × unit price (4 decimals) at the cent, half up; without VAT in the prices, the VAT
// amount × rate / 100 at the cent on top. Without a unit price, unit gross × units.
export function lineCents(line, units) {
  const count = BigInt(units)
  const price = scaled(line.unit_price, 4)
  if (price === null) {
    const unit = centsOf(line.unit_gross)
    return unit === null ? null : unit * count
  }
  const amount = (price * count + 50n) / 100n
  if (line.vat_included !== false) return amount
  const rate = scaled(line.vat_rate, 2)
  return rate === null ? null : amount + (amount * rate + 5000n) / 10000n
}

// The cart's total in cents: Σ the lines' gross (the server answers the exact total with the draft).
export function cartCents(lines) {
  return (lines || []).reduce((total, line) => {
    const units = parseUnits(line.units)
    const cents = units === null ? null : lineCents(line, units)
    return cents === null ? total : total + cents
  }, 0n)
}

// The payment split of a total: cash typed, the rest electronic (POS) unless typed too; null when the
// parts are not amounts or do not add up to the total.
export function splitOf(totalCents, { cash, electronic, notCollected }) {
  const parts = [cash, electronic, notCollected].map((value) => (String(value ?? '').trim() === '' ? 0n : centsOf(value)))
  if (parts.some((part) => part === null)) return null
  if (parts[0] + parts[1] + parts[2] !== totalCents) return null
  return { amount_cash: fromCents(parts[0]), amount_electronic: fromCents(parts[1]), amount_not_collected: fromCents(parts[2]) }
}

// The electronic part that completes the cash typed (never below zero), as text.
export function restOf(totalCents, cash) {
  const typed = String(cash ?? '').trim() === '' ? 0n : centsOf(cash)
  if (typed === null || typed > totalCents) return ''
  return fromCents(totalCents - typed)
}

// The next number of the till after "0012-0034": "0012-0035" (the same close).
export function nextNumber(number) {
  const match = /^(\d{4})-(\d{4})$/.exec(String(number ?? ''))
  if (!match) return ''
  const next = Number(match[2]) + 1
  return next > 9999 ? '' : `${match[1]}-${String(next).padStart(4, '0')}`
}

// The key of a cart line: an article from a lot, or a by-product.
export const lineKey = (line) => (line.byproduct_id ? `bp-${line.byproduct_id}` : `${line.article_id}-${line.run_id}`)

// The values a translated code may name (ids, units, amounts, codes: no personal data).
export function retailValues(data) {
  if (!data || typeof data !== 'object') return {}
  const values = {}
  for (const [key, value] of Object.entries(data)) {
    if (typeof value === 'string' || typeof value === 'number') values[key] = value
  }
  Object.assign(values, readableDates(values))
  for (const key of ['limit', 'amount_cash', 'sale_amount', 'rt_amount', 'total', 'original_amount', 'difference', 'available']) {
    if (data[key] != null) values[key] = formatEuro(data[key])
  }
  return values
}

const NAMESPACES = Object.freeze(['retail.errors', 'labels.errors', 'bottling.errors'])
const WARNING_NAMESPACES = Object.freeze(['retail.warnings', 'labels.warnings'])

function translated(t, code, namespaces, data) {
  if (!code) return null
  for (const namespace of namespaces) {
    const key = `${namespace}.${code}`
    if (i18n.exists(key)) return t(key, retailValues(data))
  }
  return null
}

// What to tell about a failed request: its code translated, else describeError.
export function retailErrorText(t, error, fallbackKey) {
  // a lot still to classify is refused with the category's code, its category "pending"
  const code = error?.code === 'sale_category_not_retail' && error?.data?.category === 'pending' ? 'sale_category_pending' : error?.code
  return translated(t, code, NAMESPACES, error?.data) ?? describeError(error, t(fallbackKey))
}

// The text of a warning ({code, severity, ...}); an unknown one keeps its code.
export function retailWarningText(t, warning) {
  return translated(t, warning?.code, WARNING_NAMESPACES, warning) ?? t('retail.warning_generic', { code: String(warning?.code ?? '') })
}

// The label of a line of a sale: "Olio EVO 0,75 L · L26-0004" or the by-product's name.
export function lineLabel(line) {
  if (line.byproduct) return line.byproduct.name
  const lot = line.run?.lot_code ? ` · ${line.run.lot_code}` : ''
  return `${line.article?.name ?? ''}${lot}`
}
