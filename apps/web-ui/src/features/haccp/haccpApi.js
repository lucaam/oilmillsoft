// Shared helpers of the light HACCP (WG-H, docs/specs/parere-ondata-g.md §4): the API paths and
// reads, the translated error of a refusal (`haccp.errors.<code>`, else describeError), the
// closed lists of outcomes and document kinds, the decimal strings of the temperatures (never
// floats) and the instant of an entry from a date and a time of the mill (Europe/Rome).
import i18n from '../../i18n'
import { ApiError, apiFetch, apiFetchBlob, describeError, fetchAll } from '../../lib/api'
import { formatDateTime, millTimeNow, millToday } from '../../lib/format'

export const REGISTERS_PATH = '/haccp/registers/'
export const ENTRIES_PATH = '/haccp/entries/'
export const NCS_PATH = '/haccp/non-conformities/'
export const DOCUMENTS_PATH = '/haccp/documents/'
export const TRAINING_PATH = '/haccp/training/'
export const TEMPERATURES_PATH = '/haccp/temperatures/'
export const RETENTION_PATH = '/haccp/retention/'
export const POLICY_PATH = '/admin-policy/haccp/'

export const registerPath = (id) => `${REGISTERS_PATH}${id}/`
export const entryPath = (id) => `${ENTRIES_PATH}${id}/`
export const ncPath = (id) => `${NCS_PATH}${id}/`
export const documentPath = (document, personal = false) => `${personal ? TRAINING_PATH : DOCUMENTS_PATH}${document.id}/`

// '' is "not given" (a storage room reading without thresholds)
export const OUTCOMES = Object.freeze(['ok', 'ko', 'not_applicable'])
// the kinds the office records (the training certificates are the administrators': TRAINING_PATH)
export const DOCUMENT_KINDS = Object.freeze([
  'self_control_plan', 'water_analysis', 'pest_control_contract', 'moca_declaration', 'calibration_certificate', 'other',
])
// what each kind cannot do without (services.haccp.KIND_REQUIRED)
export const KIND_REQUIRED = Object.freeze({
  self_control_plan: Object.freeze(['version', 'valid_from']),
  moca_declaration: Object.freeze(['supplier', 'material']),
})
export const DOCUMENT_STATUS_COLORS = Object.freeze({
  valid: 'success', expiring: 'warning', expired: 'danger', no_expiry: 'hollow', voided: 'default', superseded: 'default',
})
// the documents still in force: neither voided nor superseded (H-1)
export const inForce = (document) => !document.voided_at && !document.superseded_at
export const OUTCOME_COLORS = Object.freeze({ ok: 'success', ko: 'danger', not_applicable: 'hollow' })
export const VOID_REASON_MIN = 3
export const REASON_MAX = 300
export const NC_STATUSES = Object.freeze(['open', 'closed', 'all'])

export const loadRegisters = (options) => apiFetch(REGISTERS_PATH, options)
export const loadPolicy = (options) => apiFetch(POLICY_PATH, options)
export const loadTanks = () => fetchAll('/storage-tanks/')
export const loadLots = () => apiFetch('/bottling/lots/?page_size=200').then((data) => data?.results ?? data ?? [])

// The text of a refusal: haccp.errors.<code> with the answer's data, else describeError with the
// fallback key.
export function errorText(error, fallbackKey) {
  if (error instanceof ApiError && error.code) {
    const key = `haccp.errors.${error.code}`
    if (i18n.exists(key)) {
      const data = error.data || {}
      return i18n.t(key, {
        ...data,
        codes: (data.codes || []).join(', '),
        numbers: (data.numbers || []).join(', '),
      })
    }
  }
  return describeError(error, i18n.t(fallbackKey))
}

// The errors per field of a 400 (invalid_values, invalid_register): { field: message }
export const fieldErrors = (error) => (error instanceof ApiError && error.data?.errors && typeof error.data.errors === 'object'
  ? error.data.errors
  : {})

// "YYYY-MM-DDTHH:MM" of the mill from the form's date and time (the server reads it in Europe/Rome)
export function instantOf(day, clock) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(day || ''))) return null
  const time = /^\d{2}:\d{2}$/.test(String(clock || '')) ? clock : '12:00'
  return `${day}T${time}`
}

// Whether a date and a time of the mill are later than now (the server refuses them)
export function isFuture(day, clock, now = new Date()) {
  const today = millToday(now)
  if (!day) return false
  if (day !== today) return day > today
  return Boolean(clock) && clock > millTimeNow(now)
}

// A temperature as the API takes it (one decimal at most, "18,5" -> "18.5"), or null
export function parseCelsius(value) {
  const text = String(value ?? '').trim().replace(',', '.')
  if (!/^-?\d{1,2}(\.\d)?$/.test(text)) return null
  return text
}

// "18.5 °C" in the language's decimal separator, from a decimal string
export function celsiusText(value) {
  if (value === null || value === undefined || value === '') return '—'
  const [whole, fraction = '0'] = String(value).split('.')
  const separator = i18n.language?.startsWith('en') ? '.' : ','
  return `${whole}${separator}${fraction.slice(0, 1)} °C`
}

// "3/2026" of a non-conformity
export const ncLabel = (nc) => (nc ? `${nc.number}/${nc.year}` : '')

export const dayText = (value) => (value ? formatDateTime(`${value}T12:00:00`, { dateStyle: 'short' }) : '—')

// The value of a structured field for the tables: a choice translated, a date formatted.
export function valueText(field, value, t) {
  if (value === null || value === undefined || value === '') return '—'
  if (field?.type === 'choice') return t(`haccp.choices.${field.name}.${value}`, { defaultValue: String(value) })
  if (field?.type === 'date') return dayText(value)
  if (field?.name === 'celsius') return celsiusText(value)
  return String(value)
}

// A file of the protected archive (attachment, certificate): through the blob path of lib/api.js,
// saved with the name the answer gives.
export async function downloadFile(path, fallbackName) {
  const { blob, headers } = await apiFetchBlob(path)
  const disposition = headers?.get?.('Content-Disposition') || ''
  const quoted = /filename="([^"]+)"/.exec(disposition)
  const encoded = /filename\*=utf-8''([^;]+)/i.exec(disposition)
  const name = encoded ? decodeURIComponent(encoded[1]) : quoted ? quoted[1] : fallbackName
  const url = URL.createObjectURL(blob)
  const link = document.createElement('a')
  link.href = url
  link.download = name
  document.body.appendChild(link)
  link.click()
  link.remove()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
  return name
}

// A multipart body: the plain fields as text, the lists and objects as JSON, the file under `fileField`.
export function formBody(fields, file, fileField) {
  const form = new FormData()
  for (const [key, value] of Object.entries(fields)) {
    if (value === undefined || value === null) continue
    form.append(key, typeof value === 'object' ? JSON.stringify(value) : String(value))
  }
  if (file) form.append(fileField, file)
  return form
}
