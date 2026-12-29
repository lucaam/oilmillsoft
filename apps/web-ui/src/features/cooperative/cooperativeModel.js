import i18n from '../../i18n'
import { describeError } from '../../lib/api'
import { FOUR_DIGIT_YEAR, formatDate, formatEuro, formatKg, formatNumber, formatPercent, readableDates } from '../../lib/format'

// Pure helpers of the cooperative. The server checks every rule again: here only what the forms need
// to say before sending.

export const EXIT_STATUSES = Object.freeze(['withdrawn', 'excluded', 'deceased'])
export const MEMBER_STATUSES = Object.freeze(['active', ...EXIT_STATUSES])
export const CATEGORIES = Object.freeze(['cooperator', 'investor'])
export const SHARE_KINDS = Object.freeze(['subscription', 'payment', 'refund', 'revaluation'])
export const METHODS = Object.freeze(['per_kg_olives', 'per_yield', 'per_quality', 'points'])
export const OIL_CATEGORIES = Object.freeze(['', 'evo', 'virgin', 'lampante'])
export const CERTIFICATIONS = Object.freeze(['', 'dop', 'igp'])
export const PAYMENT_METHODS = Object.freeze(['bank_transfer', 'cheque', 'cash', 'pos', 'other'])
export const RISTORNO_BASES = Object.freeze(['value', 'kg', 'services'])
export const REASON_MIN = 10
export const REASON_MAX = 200

export const reasonValid = (text, minimum = REASON_MIN) => {
  const length = String(text ?? '').trim().length
  return length >= minimum && length <= REASON_MAX
}

// A decimal typed in a field ("1.500,50" is not accepted: "1500,50" or "1500.50"), with at most
// `places` decimals and above zero (or zero with `zero`): the text the API takes, else null.
export function decimalValue(text, places = 2, { zero = false, max = null } = {}) {
  const value = String(text ?? '').trim().replace(',', '.')
  const pattern = new RegExp(`^\\d{1,9}(\\.\\d{1,${places}})?$`)
  if (!pattern.test(value)) return null
  const number = Number(value)
  if (number < 0 || (!zero && number === 0) || (max !== null && number > max)) return null
  return value
}

export const amountValue = (text) => decimalValue(text, 2)
export const priceValue = (text) => decimalValue(text, 4)
export const percentValue = (text) => decimalValue(text, 2, { zero: true, max: 100 })

export const euro = (value) => (value === null || value === undefined || value === '' ? '—' : formatEuro(value))
export const kg = (value, digits = 3) => (value === null || value === undefined || value === '' ? '—' : formatKg(value, digits))

// the amounts in euro a code names (`threshold` is a threshold's code, `ratio` and `rate` are not euro)
const EURO_KEYS = Object.freeze(['limit', 'estimate', 'advances', 'amount', 'outstanding', 'paid', 'expected_amount', 'allocated',
  'total_amount', 'residual', 'subscribed', 'share_value_min', 'share_value_max', 'expected', 'share_nominal_value', 'capital'])
const KG_KEYS = Object.freeze(['shortfall_kg', 'expected_kg', 'delivered_kg'])
// decimals the texts follow with their unit (« %»): the language's separator only
const DECIMAL_KEYS = Object.freeze(['ratio_percent', 'threshold_percent', 'kg_ratio_percent', 'value_ratio_percent', 'free_acidity'])

// The values a translated code may name (numbers, dates, codes: never a name).
export function codeValues(data) {
  if (!data || typeof data !== 'object') return {}
  const values = {}
  for (const key of ['member_number', 'number', ...EURO_KEYS, 'ratio', 'threshold', 'vat_regime', 'basis', ...KG_KEYS, ...DECIMAL_KEYS,
    'due_on', 'limit_date', 'terms_days', 'since', 'paid_on', 'category', 'intake_id', 'exit_date', 'day', 'einvoice_id', 'rate',
    'resolution_date', 'series', 'vat_rate', 'supplier_payment_id', 'vat_mode', 'proposal', 'reason', 'source_title']) {
    if (data[key] !== undefined && data[key] !== null) values[key] = data[key]
  }
  for (const key of EURO_KEYS) if (key in values) values[key] = euro(values[key])
  for (const key of KG_KEYS) if (key in values) values[key] = kg(values[key])
  for (const key of DECIMAL_KEYS) if (key in values) values[key] = formatNumber(values[key])
  // the days a warning names, as people read them
  for (const key of ['due_on', 'paid_on', 'since', 'limit_date', 'exit_date', 'resolution_date', 'day']) {
    if (typeof values[key] === 'string' && /^\d{4}-\d{2}-\d{2}/.test(values[key])) values[key] = formatDate(values[key], FOUR_DIGIT_YEAR)
  }
  for (const key of ['member_numbers', 'plan_ids', 'settlement_ids', 'customer_ids']) {
    if (Array.isArray(data[key])) values[key] = data[key].join(', ')
  }
  // the code of a refusal a warning names (member_invoice_not_created {reason}): its text
  if (typeof data.reason === 'string' && i18n.exists(`cooperative.errors.${data.reason}`)) {
    // without its final stop: the warning's text goes on after it
    values.reason_text = i18n.t(`cooperative.errors.${data.reason}`, { threshold: data.threshold ?? '', vat_regime: data.vat_regime ?? '' })
      .replace(/\.\s*$/, '')
  } else if (typeof data.reason === 'string') {
    values.reason_text = data.reason
  }
  // the state of an intake a refusal names (contribution_priced_as_purchase): its text
  if (typeof data.price_status === 'string') values.state = i18n.t(`purchases.price_statuses.${data.price_status}`, { defaultValue: data.price_status })
  if (Array.isArray(data.errors) && data.errors.length) {
    values.count = data.errors.length
    values.first = data.errors[0]?.code ?? ''
  }
  return readableDates(values)
}

function translated(t, code, namespace, data) {
  if (!code) return null
  const key = `${namespace}.${code}`
  return i18n.exists(key) ? t(key, codeValues(data)) : null
}

// What to tell about a failed request: its code translated, else describeError.
// The choices a refused value admits (400 invalid_value with `allowed`), as the form names them
const CHOICE_KEYS = Object.freeze({
  category: (value) => `cooperative.oil_categories.${value || 'any'}`,
  certification: (value) => `cooperative.certifications.${value || 'none'}`,
  method: (value) => `cooperative.methods.${value}`,
  obligation: (value) => `cooperative.obligations.${value}`,
  delivery_mode: (value) => `cooperative.delivery_modes.${value || 'default'}`,
})
export function allowedText(t, data) {
  if (!Array.isArray(data?.allowed) || data.allowed.length === 0) return null
  const key = CHOICE_KEYS[String(data.field ?? '').split('.').pop()]
  const name = (value) => (key && i18n.exists(key(value)) ? t(key(value)) : String(value || '—'))
  return t('cooperative.errors.allowed', { values: data.allowed.map(name).join(', ') })
}

// The codes with a text per case: cooperative.errors.<code>_<variant> first.
const VARIANTS = Object.freeze({
  // a contribution in an approved plan stays in it; the member's advances are voided first
  intake_settled: (data) => (Array.isArray(data?.plan_ids) && data.plan_ids.length ? 'plan' : 'advances'),
})

export function cooperativeErrorText(t, error, fallbackKey) {
  const variant = error?.code ? VARIANTS[error.code]?.(error.data) : null
  const text = (variant ? translated(t, `${error.code}_${variant}`, 'cooperative.errors', error?.data) : null)
    ?? translated(t, error?.code, 'cooperative.errors', error?.data) ?? describeError(error, t(fallbackKey))
  const allowed = error?.code === 'invalid_value' ? allowedText(t, error.data) : null
  return allowed ? `${text} ${allowed}` : text
}

// A refusal about one field of a form ({ [field]: text }, the field as the server names it), else null
export function fieldRefusal(t, error, fallbackKey) {
  const field = error?.data?.field
  return typeof field === 'string' && field ? { [field]: cooperativeErrorText(t, error, fallbackKey) } : null
}

// The source of the withholding's rate in force ({source_title, source_url, rate, valid_from, valid_to}) in a line
export const withholdingReferenceText = (t, reference) => t('cooperative.ristorni.reference', {
  rate: reference.rate ? formatPercent(reference.rate, 2) : '—', from: formatDate(reference.valid_from, FOUR_DIGIT_YEAR), source: reference.source_title,
})

// The text of a contribution the plan cannot settle ({code, member_number, intake_id, ...}); an unknown one keeps its code.
export function planErrorText(t, item) {
  return translated(t, item?.code, 'cooperative.errors', item) ?? t('cooperative.warning_generic', { code: String(item?.code ?? '') })
}

// The text of a warning ({code, severity, ...}); an unknown one keeps its code.
export function cooperativeWarningText(t, warning) {
  return translated(t, warning?.code, 'cooperative.warnings', warning) ?? t('cooperative.warning_generic', { code: String(warning?.code ?? '') })
}

// The warnings of a 409 confirmation_required, else null.
export const confirmationWarnings = (error) => (error?.code === 'confirmation_required' && Array.isArray(error?.data?.warnings)
  ? error.data.warnings
  : null)

// A plan's pools from the form rows: [{category, is_organic, certification, method, unit_price,
// quality_grid}], or null while a row is not valid.
export function poolsBody(rows) {
  const pools = []
  for (const row of rows) {
    const price = priceValue(row.unit_price)
    if (!price || !METHODS.includes(row.method)) return null
    const grid = []
    for (const band of row.quality_grid || []) {
      const acidity = decimalValue(band.acidity_max, 2, { zero: true })
      const coefficient = decimalValue(band.coefficient, 4)
      if (acidity === null || coefficient === null) return null
      grid.push({ acidity_max: acidity, coefficient })
    }
    if (row.method === 'per_quality' && grid.length === 0) return null
    pools.push({ category: row.category || '', is_organic: Boolean(row.is_organic), certification: row.certification || '',
      method: row.method, unit_price: price, quality_grid: grid })
  }
  return pools.length ? pools : null
}
