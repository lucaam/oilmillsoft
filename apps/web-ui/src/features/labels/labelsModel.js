import i18n from '../../i18n'
import { describeError } from '../../lib/api'
import { toNumber } from '../../lib/format'
import { bottlingValues } from '../bottling/bottlingModel'

// Pure helpers of the finished product and its labels.
// The server composes every label and checks every rule again at the print; here only what the
// forms need to say before sending.

export const CATEGORIES = Object.freeze(['evo', 'virgin'])
export const FBO_MODES = Object.freeze(['mill', 'customer', 'packed_for'])
export const NUTRITION_BASES = Object.freeze(['', 'analysis', 'calculation', 'generally_accepted', 'exempt'])
// per 100 ml, in the order of the table (Reg. UE 1169/2011 annex XV)
export const NUTRITION_KEYS = Object.freeze(['energy_kj', 'energy_kcal', 'fat', 'saturates', 'carbohydrate', 'sugars', 'protein', 'salt'])
export const CLAIMS = Object.freeze(['claim_cold', 'claim_vintage', 'claim_acidity', 'claim_organic', 'claim_dop'])
// the SIAN origin macro-areas of a lot (guida v6 §7.6 p. 55), the key of an origin text
export const ORIGIN_CODES = Object.freeze(Array.from({ length: 14 }, (_value, index) => String(index + 1)))
// the fields of a template, in their order on the label (services.labels.FIELDS)
export const FIELDS = Object.freeze([
  'name', 'denomination', 'origin', 'quantity', 'claims', 'organic', 'best_before', 'lot', 'fbo', 'storage', 'acidity', 'organoleptic',
  'nutrition', 'environmental', 'ean',
])
export const FRONT_FIXED = Object.freeze(['name', 'denomination', 'quantity'])
export const PAGES = Object.freeze(['a4', 'roll'])
// the movements of the office (the wholesale has its DDT, the counter sale its own page)
export const OFFICE_KINDS = Object.freeze(['gift', 'shop_transfer', 'emptying', 'breakage', 'return'])
// the packages that leave with no counterparty nor document: only for can(user, 'stock.adjust'), as the
// adjustments of the other warehouses (services.finished_goods.ADJUSTMENT_KINDS)
export const ADJUSTMENT_KINDS = Object.freeze(['gift', 'breakage'])
export const REASON_KINDS = Object.freeze(['emptying', 'breakage', 'return'])
// a lot awaiting classification is not yet oil on sale (guida SIAN v6 §7.7 p. 56), a lampante one
// never is: neither sold, given away nor sent to a company shop (409 category_unclassified_sale,
// category_lampante_sale)
export const CLASSIFIED_ONLY_KINDS = Object.freeze(['gift', 'shop_transfer', 'sale'])
export const unclassified = (lot) => !lot?.category || lot.category === 'pending'
export const notForSale = (lot) => unclassified(lot) || lot.category === 'lampante'
export const REASON_MIN = 10
export const REASON_MAX = 200
export const reasonValid = (text) => {
  const length = String(text ?? '').trim().length
  return length >= REASON_MIN && length <= REASON_MAX
}

// A GTIN-8/12/13/14 with its check digit (GS1), or '' (optional).
export function eanValid(value) {
  const text = String(value ?? '').trim()
  if (!text) return true
  if (!/^\d+$/.test(text) || ![8, 12, 13, 14].includes(text.length)) return false
  const digits = [...text].map(Number)
  const check = digits.pop()
  const total = digits.reverse().reduce((sum, digit, index) => sum + digit * (index % 2 === 0 ? 3 : 1), 0)
  return (10 - (total % 10)) % 10 === check
}

// A count typed in a field: a positive integer (`zero`: also 0), `undefined` when `optional` and
// empty (the server's default), else null.
export function parseCount(text, { optional = false, zero = false } = {}) {
  const value = String(text ?? '').trim()
  if (value === '') return optional ? undefined : null
  if (!/^\d{1,5}$/.test(value)) return null
  const number = Number(value)
  return number > 0 || (zero && number === 0) ? number : null
}

// A body in points ("7.5", 3-72 with one decimal), or null.
export function sizeValue(text) {
  const value = String(text ?? '').trim().replace(',', '.')
  if (!/^\d{1,2}(\.\d)?$/.test(value)) return null
  const number = Number(value)
  return number >= 3 && number <= 72 ? value : null
}

// A size in millimetres (one decimal) within [low, high], or null.
export function mmValue(text, low, high) {
  const value = String(text ?? '').trim().replace(',', '.')
  if (!/^\d{1,3}(\.\d)?$/.test(value)) return null
  const number = Number(value)
  return number >= low && number <= high ? value : null
}

// Whether a body is below the least one of the origin (the server's legibility).
export const belowMinimum = (size, minimum) => {
  const value = toNumber(size)
  const least = toNumber(minimum)
  return value !== null && least !== null && value < least
}

// The values a translated code may name (ids, units, fields, sizes: no personal data).
export function labelValues(data, t) {
  const values = bottlingValues(data, t)
  if (!data || typeof data !== 'object') return values
  if (Array.isArray(data.fields)) values.fields = data.fields.map((field) => t(`labels.fields_names.${field}`, { defaultValue: field })).join(', ')
  if (Array.isArray(data.texts)) values.texts = data.texts.map((field) => t(`labels.fields_names.${field}`, { defaultValue: field })).join(', ')
  if (Array.isArray(data.missing)) values.missing = data.missing.map((field) => t(`labels.analysis_fields.${field}`, { defaultValue: field })).join(', ')
  if (data.size_pt) values.size = data.size_pt
  if (data.min_body_pt) values.min = data.min_body_pt
  if (data.months != null) values.months = data.months
  if (data.warning_months != null) values.warning_months = data.warning_months
  if (data.returnable_units != null) values.units = data.returnable_units
  if (data.panel) values.panel = t(`labels.templates.panel_${data.panel}`, { defaultValue: data.panel })
  if (data.digit_height_mm) values.digit_height = data.digit_height_mm
  if (data.min_digit_mm) values.min_digit = data.min_digit_mm
  if (typeof data.field === 'string') values.field = t(`labels.fields_names.${data.field}`, { defaultValue: data.field })
  if (data.value != null) values.value = data.value
  if (data.analysis_value != null) values.analysis_value = data.analysis_value
  return values
}

const NAMESPACES = Object.freeze(['labels.errors', 'bottling.errors', 'stock.errors'])
const WARNING_NAMESPACES = Object.freeze(['labels.warnings', 'bottling.warnings', 'stock.warnings'])

function translated(t, code, namespaces, data) {
  if (!code) return null
  for (const namespace of namespaces) {
    const key = `${namespace}.${code}`
    if (i18n.exists(key)) return t(key, labelValues(data, t))
  }
  return null
}

// What to tell about a failed request: its code translated, else describeError.
export function labelsErrorText(t, error, fallbackKey) {
  return translated(t, error?.code, NAMESPACES, error?.data) ?? describeError(error, t(fallbackKey))
}

// The text of a warning ({code, severity, ...}); an unknown one keeps its code.
export function labelsWarningText(t, warning) {
  return translated(t, warning?.code, WARNING_NAMESPACES, warning) ?? t('labels.warning_generic', { code: String(warning?.code ?? '') })
}
