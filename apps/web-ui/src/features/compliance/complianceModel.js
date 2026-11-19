// Shared helpers of the ADM-1 features (docs/specs/amministrazione-sian-pacchetti.md §3.5): the
// codes and their colours, the reasons, the error texts, the form diffs and the client-only
// preview of a correction. The server decides everything: nothing here is sent as a value of
// its own (the preview of a deviation is for the eye only).
import i18n from '../../i18n'
import { describeError } from '../../lib/api'
import { toNumber } from '../../lib/format'

export const STATUSES = Object.freeze(['red', 'yellow', 'green'])
export const DESTINATIONS = Object.freeze(['unknown', 'self_use', 'sale_own', 'sold_to_mill', 'mixed'])
export const FASCICOLO_STATUSES = Object.freeze(['unknown', 'absent', 'present', 'verified', 'exempt_declared'])
export const STATUS_COLOR = Object.freeze({ red: 'danger', yellow: 'warning', green: 'success' })
export const SEVERITY_COLOR = Object.freeze({ danger: 'danger', warning: 'warning', info: 'hollow' })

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

// The badge text and its explanation (with the kg when the code carries them).
export function codeLabel(t, code) {
  return t(`compliance.codes.${code.code}`, { defaultValue: code.code })
}

export function codeHelp(t, code, formatKg) {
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

// Fraction of the threshold reached, for EuiProgress (value, max): never above 120 % of it.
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
