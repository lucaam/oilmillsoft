// The server decides every regulatory value: these helpers only guide the forms (the preview of
// a correction is for the eye only).
import i18n from '../../i18n'
import { describeError } from '../../lib/api'
import { formatNumber, formatPercent, millToday, toNumber } from '../../lib/format'

export const STATUSES = Object.freeze(['red', 'yellow', 'green'])
export const DESTINATIONS = Object.freeze(['unknown', 'self_use', 'sale_own', 'sold_to_mill', 'mixed'])
export const FASCICOLO_STATUSES = Object.freeze(['unknown', 'absent', 'present', 'verified', 'exempt_declared'])
// the tone of a status or a severity (StatusBadge), and its Mantine colour (a progress bar)
export const STATUS_COLOR = Object.freeze({ red: 'danger', yellow: 'warning', green: 'success' })
export const SEVERITY_TONE = Object.freeze({ danger: 'danger', warning: 'warning', info: 'neutral' })
export const TONE_COLOR = Object.freeze({ danger: 'red', warning: 'yellow', success: 'green' })

// reasons: the start over the threshold 10-200 characters, a correction and its decisions 10-300
export const GUARD_REASON = Object.freeze({ min: 10, max: 200 })
export const CORRECTION_REASON = Object.freeze({ min: 10, max: 300 })

export function reasonState(text, { min, max }) {
  const length = (text || '').trim().length
  if (length === 0) return 'empty'
  if (length < min) return 'short'
  if (length > max) return 'long'
  return 'ok'
}

// The structured reason of an override: the fascicolo being set up at the CAA (the day of the
// request, required), checked on the SIAN, or another reason (its text, 10-200 characters). The
// first two take an optional note.
export const REASON_CODES = Object.freeze(['caa_pending', 'sian_verified', 'other'])
// a profile carried over from the previous campaign shows it; nobody chooses it (the server's)
export const FASCICOLO_CARRIED = 'to_reconfirm'
const REASON_DATE_MAX_AGE_DAYS = 365
export const EMPTY_STRUCTURED_REASON = Object.freeze({ code: 'other', date: '', text: '' })

// 'ok', or why not: 'code', 'date_required', 'date_future', 'date_old', 'empty', 'short', 'long'
// (the server checks it again: this only guides the form).
export function structuredReasonState(reason, { today = millToday() } = {}) {
  const code = reason?.code || ''
  const text = (reason?.text || '').trim()
  if (!REASON_CODES.includes(code)) return 'code'
  if (text.length > GUARD_REASON.max) return 'long'
  if (code === 'other') return reasonState(text, GUARD_REASON)
  if (code === 'caa_pending') {
    if (!reason?.date) return 'date_required'
    if (reason.date > today) return 'date_future'
    const oldest = new Date(`${today}T00:00:00`)
    oldest.setDate(oldest.getDate() - REASON_DATE_MAX_AGE_DAYS)
    if (new Date(`${reason.date}T00:00:00`) < oldest) return 'date_old'
  }
  return 'ok'
}

// The fields of a structured reason for the API: `{reason_code, reason_date, reason}` (a delivery
// confirmation), or with `prefix` `override_` the set-status body of the milling start guard.
export function structuredReasonBody(reason, prefix = '') {
  const code = reason?.code || 'other'
  return {
    [`${prefix}reason_code`]: code,
    [`${prefix}reason_date`]: code === 'caa_pending' && reason?.date ? reason.date : null,
    [`${prefix}reason`]: (reason?.text || '').trim(),
  }
}

// The text of a refusal: compliance.errors.<code> when the UI knows the code (English readers
// never see the Italian detail of the server), otherwise the shared describeError.
export function complianceErrorText(t, error, fallbackKey) {
  const code = error?.code ?? error?.data?.code
  const key = code ? `compliance.errors.${code}` : null
  if (key && i18n.exists(key)) {
    const detail = typeof error?.data?.detail === 'string' ? error.data.detail.trim() : ''
    if (!detail || !i18n.language?.startsWith('it')) return t(key)
    return detail
  }
  return describeError(error, t(fallbackKey))
}

// The badge text and its explanation (with the kg when the code carries them). The list of codes
// is open-ended: one the UI does not know reads as a generic warning, its code as the explanation.
const knownCode = (code) => i18n.exists(`compliance.codes.${code?.code}`)

export function codeLabel(t, code) {
  return knownCode(code) ? t(`compliance.codes.${code.code}`) : t('compliance.code_other')
}

export function codeHelp(t, code, formatKg) {
  if (!knownCode(code)) return String(code?.code ?? '')
  const values = {
    total: code.total_kg != null ? formatKg(code.total_kg) : '',
    threshold: code.threshold_kg != null ? formatKg(code.threshold_kg) : '',
    limit: code.limit_kg != null ? formatKg(code.limit_kg) : '',
  }
  const key = code.code === 'FASCICOLO_REQUIRED' && code.reason === 'destination'
    ? 'compliance.code_help.FASCICOLO_REQUIRED_destination'
    : `compliance.code_help.${code.code}`
  return t(key, { ...values, defaultValue: '' })
}

// The explanation of a warning of a saved profile or policy (`compliance.warnings.<code>_help`);
// a code the UI does not know reads as a generic warning.
export function warningHelp(t, warning) {
  const key = `compliance.warnings.${warning?.code}_help`
  if (!i18n.exists(key)) return t('compliance.code_other')
  return t(key, { yield: formatPercent(warning.yield_percent, 2), history: formatPercent(warning.history_yield_percent, 2) })
}

// A legal threshold's value with its unit, in words ("12 mesi", "4 %", "30 giorni"); the unit's
// symbol alone for an input. A unit the UI does not know leaves the number alone.
const THRESHOLD_UNITS = Object.freeze(['EUR', 'KG', 'DAYS', 'KG_L', 'RATIO', 'PERCENT', 'CELSIUS', 'M3_HA', 'HOURS', 'MONTHS', 'MM'])
export function thresholdValue(t, value, unit) {
  const number = formatNumber(value, { maximumFractionDigits: 4 })
  if (!THRESHOLD_UNITS.includes(unit)) return number
  return t(`compliance.thresholds.units.${unit}`, { value: number, count: toNumber(value) ?? 0 })
}
export const thresholdUnit = (t, unit) => (THRESHOLD_UNITS.includes(unit) ? t(`compliance.thresholds.unit_symbols.${unit}`) || undefined : undefined)

// Fraction of the threshold reached (value, max) for a progress bar: never above 120 % of it.
export function progressOf(total, threshold) {
  const max = toNumber(threshold) ?? 0
  const value = Math.max(0, toNumber(total) ?? 0)
  if (max <= 0) return { value: 0, max: 1 }
  return { value: Math.min(value, max * 1.2), max: max * 1.2 }
}

// The fields of `form` that differ from `original` (strings compared as typed, trimmed).
export function changedFields(original, form, fields) {
  const normalize = (value) => (value === null || value === undefined ? '' : String(value).trim())
  return fields.filter((field) => normalize(original?.[field]) !== normalize(form?.[field]))
}

// A decimal text for the API: "" -> null, a comma becomes a point.
export function decimalOrNull(value) {
  const text = value === null || value === undefined ? '' : String(value).trim().replace(',', '.')
  return text === '' ? null : text
}

// The correction's preview: the value in both units through the batch's density, and the
// deviation % on the kg, as the server computes them (2 decimals, half up).
const round2 = (value) => Math.round((value + Number.EPSILON) * 100) / 100

export function correctionPreview({ value, unit, density, beforeKg }) {
  const number = toNumber(typeof value === 'string' ? value.replace(',', '.') : value)
  const rho = toNumber(density)
  const before = toNumber(beforeKg)
  if (!(number > 0) || !(rho > 0)) return null
  const kg = unit === 'kg' ? round2(number) : round2(number * rho)
  const liters = unit === 'kg' ? round2(number / rho) : round2(number)
  const deviation = before > 0 ? round2((Math.abs(kg - before) / before) * 100) : null
  return { kg, liters, deviation }
}

// The kg of a batch as the server counts them: its kg, else its litres × its density.
export function batchKg(batch, fallbackDensity = 0.916) {
  const kg = toNumber(batch?.oil_kg)
  if (kg > 0) return kg
  const liters = toNumber(batch?.oil_liters)
  const density = toNumber(batch?.oil_density_kg_per_l) || fallbackDensity
  return liters > 0 ? round2(liters * density) : null
}
