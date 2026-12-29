import i18n from '../../i18n'
import { describeError } from '../../lib/api'
import { formatNumber, toNumber } from '../../lib/format'
import { codeValues, kgText, litersText, WARNING_NAMESPACES } from '../stock/stockFormat'

// Pure helpers of the bottling on request. Quantities are the API's decimal strings; the previews here (litres of the formats, the implied density, the next lot) use
// exact integer arithmetic and the server's rounding (half up), and the server computes them
// again on every write.

// The categories of a TL: the codes of the server's oilmill/oil_categories.py, one vocabulary for
// bottling and the SIAN register. Extra virgin and virgin are
// packaged; "in attesa di classificazione" only once confirmed (`acknowledge:
// ['tl_unclassified']`, a question for the ICQRF); the lampante never. Olive oil and
// olive-pomace oil come from a refinery, never from a milling: not offered.
export const CATEGORIES = Object.freeze(['evo', 'virgin', 'pending', 'lampante'])
export const NOT_PACKAGEABLE = Object.freeze(['lampante'])
export const CONFIRM_CATEGORIES = Object.freeze(['pending'])
export const UNCLASSIFIED_WARNING = 'tl_unclassified'
// the SIAN origins of a DOP/IGP lot: the server gives them to the lots of a DOP/IGP tank, never chosen
export const DOP_ORIGINS = Object.freeze(['12', '13', '14'])

// The DOP/IGP provenance of the oil in a tank (its `origins`, services.stock.tank_provenance):
// `{ certification, name }` when every oil in it shares one certification and no load mixed it
// (a lot of it is DOP/IGP, origin 13), else null (the server decides again at the TL).
export function tankCertification(tank) {
  const origins = Array.isArray(tank?.origins) ? tank.origins : []
  if (tank?.mixed_origin || origins.length !== 1 || !origins[0]?.certification) return null
  return { certification: origins[0].certification, name: origins[0].certification_name || '' }
}
export const FORMAT_KINDS = Object.freeze(['can', 'bottle', 'bag_in_box', 'other'])
export const TRANSPORTS = Object.freeze(['recipient', 'sender', 'carrier'])
export const REASON_MIN = 10
export const REASON_MAX = 200
export const reasonValid = (text) => {
  const length = String(text ?? '').trim().length
  return length >= REASON_MIN && length <= REASON_MAX
}

// A decimal text as an integer of 10^-places units, rounded half up (BigInt), or null.
function scaled(value, places) {
  const match = /^(\d*)(?:[.,](\d*))?$/.exec(String(value ?? '').trim())
  if (!match || (match[1] === '' && !match[2])) return null
  const [, whole, fraction = ''] = match
  let units = BigInt((whole || '0') + fraction.padEnd(places, '0').slice(0, places))
  if (fraction.length > places && Number(fraction[places]) >= 5) units += 1n
  return units
}

const text2 = (hundredths) => `${hundredths / 100n}.${String(hundredths % 100n).padStart(2, '0')}`

// The litres of `units` of a format of `capacity` litres ("5.000"): units x capacity at the
// cent, half up, as "145.00"; null when either is not a number.
export function lineLiters(capacity, units) {
  const thousandths = scaled(capacity, 3)
  const count = Number.isInteger(units) ? BigInt(units) : null
  if (thousandths === null || count === null || count < 0n) return null
  const product = thousandths * count // 10^-3 L
  return text2((product + 5n) / 10n)
}

// Σ of decimal strings with 2 decimals, as "150.00" (null entries skipped).
export function sumLiters(values) {
  const total = values.reduce((sum, value) => {
    const units = scaled(value, 2)
    return units === null ? sum : sum + units
  }, 0n)
  return text2(total)
}

// kg / litres with 4 decimals, half up ("0.9160"), or null without both.
export function impliedDensity(kg, liters) {
  const kilos = scaled(kg, 2)
  const litres = scaled(liters, 2)
  if (kilos === null || litres === null || litres === 0n) return null
  const value = (kilos * 10000n * 2n + litres) / (2n * litres)
  return `${value / 10000n}.${String(value % 10000n).padStart(4, '0')}`
}

export function densityOutOfRange(density, min, max) {
  const value = toNumber(density)
  if (value === null) return false
  const low = toNumber(min)
  const high = toNumber(max)
  return (low !== null && value < low) || (high !== null && value > high)
}

// A positive integer typed in a field ("29"), or null; `zero` also accepts 0.
export function parseUnits(text, { zero = false } = {}) {
  const value = String(text ?? '').trim()
  if (!/^\d+$/.test(value)) return null
  const number = Number(value)
  return number > 0 || (zero && number === 0) ? number : null
}

// --- the lot format (the server's services.bottling.lot_format_problem) ---

const LOT_TOKEN = /\{(yyyy|yy|n{1,8})\}/g
export const LOT_MAX_LENGTH = 20

export function renderLotCode(format, year, number) {
  return String(format ?? '').replace(LOT_TOKEN, (_match, token) => {
    if (token === 'yyyy') return String(year).padStart(4, '0')
    if (token === 'yy') return String(year % 100).padStart(2, '0')
    return token.length > 1 ? String(number).padStart(token.length, '0') : String(number)
  })
}

// The translation key of what is wrong with a lot format, or null.
export function lotFormatProblem(value) {
  const format = String(value ?? '').trim()
  if (!format) return 'bottling.policy.lot_format_required'
  if (format.length > 40) return 'bottling.policy.lot_format_too_long'
  if (!format.startsWith('L')) return 'bottling.policy.lot_format_l'
  const tokens = [...format.matchAll(LOT_TOKEN)].map((match) => match[1])
  const literal = format.replace(LOT_TOKEN, '')
  if (/[{}]/.test(literal)) return 'bottling.policy.lot_format_placeholder'
  if (!/^[A-Z0-9\-/]*$/.test(literal)) return 'bottling.policy.lot_format_chars'
  if (!tokens.some((token) => token === 'yy' || token === 'yyyy')) return 'bottling.policy.lot_format_year'
  const numbers = tokens.filter((token) => token.startsWith('n'))
  if (numbers.length !== 1) return 'bottling.policy.lot_format_number'
  const sample = renderLotCode(format, 2026, 10 ** Math.max(numbers[0].length, 4) - 1)
  if (sample.length > LOT_MAX_LENGTH) return 'bottling.policy.lot_format_length'
  return null
}

// --- texts ---

export const capacityText = (value) => `${formatNumber(value, { maximumFractionDigits: 3 })} L`
export const densityText = (value) => (toNumber(value) === null ? '—' : formatNumber(value, { minimumFractionDigits: 4, maximumFractionDigits: 4 }))
export { kgText, litersText }

// The values a translated bottling code may name (ids, units, codes, dates: no personal data).
export function bottlingValues(data, t) {
  const values = codeValues(data, t)
  if (!data || typeof data !== 'object') return values
  if (data.available_units != null) values.units = data.available_units
  if (data.lot_code) values.lot = data.lot_code
  if (data.previous_number != null) values.previous = data.previous_number
  if (data.previous_issued_on) values.previous_date = data.previous_issued_on.split('-').reverse().join('/')
  if (data.not_before) values.not_before = data.not_before.split('-').reverse().join('/')
  if (data.max_liters) values.max = litersText(data.max_liters)
  if (data.density) values.density = densityText(data.density)
  if (data.min) values.min = densityText(data.min)
  if (data.max && !data.max_liters) values.max = densityText(data.max)
  if (Array.isArray(data.fields)) values.fields = data.fields.map((field) => t(`bottling.legal.${field}`, { defaultValue: field })).join(', ')
  if (Array.isArray(data.lots)) values.lots = data.lots.map((lot) => `${lot.lot_code} (${litersText(lot.residual_liters)})`).join(', ')
  if (data.certification) values.certification = String(data.certification).toUpperCase()
  return values
}

function translated(t, code, namespaces, data) {
  if (!code) return null
  for (const namespace of namespaces) {
    const key = `${namespace}.${code}`
    if (i18n.exists(key)) return t(key, bottlingValues(data, t))
  }
  return null
}

export const ERROR_NAMESPACES = Object.freeze(['bottling.errors', 'stock.errors'])

// What to tell about a failed bottling request: its code translated, else describeError.
export function bottlingErrorText(t, error, fallbackKey) {
  return translated(t, error?.code, ERROR_NAMESPACES, error?.data) ?? describeError(error, t(fallbackKey))
}

// The text of a warning ({code, severity, ...}); an unknown one keeps its code.
export function bottlingWarningText(t, warning) {
  return translated(t, warning?.code, ['bottling.warnings', ...WARNING_NAMESPACES], warning)
    ?? t('bottling.warning_generic', { code: String(warning?.code ?? '') })
}

// "C0007 · Mario Rossi" for the staff screens (never stored, never in an event).
export const customerLabel = (customer) => [customer?.customer_number, customer?.full_name].filter(Boolean).join(' · ')
