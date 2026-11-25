// Shared helpers of the SIAN registry (ADM-4, docs/specs/amministrazione-sian-pacchetti.md §9.4,
// §9.5; domain opinion of wave F §2): the vocabulary of the lines (states, actions, codes of the
// checks), the API paths, the Idempotency-Key of a submission, the translated text of a refusal,
// the labels of subjects, tanks and documents, the downloads. Every request goes through
// lib/api.js; quantities stay the API's decimal strings and are formatted by lib/format.js.
import { useMemo, useRef } from 'react'
import i18n from '../../i18n'
import { ApiError, apiFetch, apiFetchBlob, describeError } from '../../lib/api'
import { formatKg, formatLiters, millToday } from '../../lib/format'
import { uuidv4 } from '../../offline/ids'

export const STATUSES = Object.freeze([
  'draft', 'awaiting_second', 'confirmed', 'exported', 'accepted', 'accepted_with_errors', 'rejected', 'cancelled',
])
export const OPEN_STATUSES = Object.freeze(['draft', 'awaiting_second', 'confirmed'])
export const SENT_STATUSES = Object.freeze(['exported', 'accepted', 'accepted_with_errors', 'rejected'])
export const STATUS_COLORS = Object.freeze({
  draft: 'hollow',
  awaiting_second: 'warning',
  confirmed: 'primary',
  exported: 'accent',
  accepted: 'success',
  accepted_with_errors: 'warning',
  rejected: 'danger',
  cancelled: 'default',
})
export const DUE_COLORS = Object.freeze({ overdue: 'danger', soon: 'warning', ok: 'hollow', late: 'danger' })
export const HEALTH_COLORS = Object.freeze({ block: 'danger', warn: 'warning', ok: 'success', unchecked: 'subdued' })
export const DOCUMENT_TYPES = Object.freeze(['', 'ddt', 'customer_ddt', 'invoice', 'commercial', 'none', 'see_notes'])
export const CATEGORIES = Object.freeze(['evo', 'virgin', 'lampante', 'pending'])
export const DEADLINE_REASON_CODES = Object.freeze(['sian_malfunction', 'other'])
export const OUTCOMES = Object.freeze(['accepted', 'accepted_with_errors', 'rejected', 'processing'])
export const FILE_OUTCOMES = Object.freeze(['acquired', 'acquired_with_errors', 'rejected', 'processing'])
export const RETTIFICA_ACTIONS = Object.freeze(['update', 'cancel'])
// the checks of the backend (services/sian/checks.py), in its order: the fixed ones first
export const CHECK_CODES = Object.freeze([
  'code_valid', 'campaign_from_date', 'unit_consistency', 'quantity_positive', 'lot_ddt_linked', 'source_unchanged', 'needs_review',
  'stock_non_negative', 'category_consistent', 'origin_required', 'tl_t9_balance', 'subject_code', 'tank_code', 'pending_correction',
  'document_required', 'older_drafts_pending', 'chronological_order', 'deadline', 'density_range', 'code_unverified', 'fascicolo',
  'establishment_code',
])
export const REASON_MIN = 10
export const REASON_MAX = 300
export const NOTES_MAX = 1000
export const PAGE_SIZE = 25
export const OUTCOME_FILE_MAX_BYTES = 2 * 1024 * 1024
export const PROVISIONAL_ADAPTER = 'provisional_csv_v0'
// the realtime events that change what the registry shows (§9.5)
export const SIAN_EVENTS = Object.freeze(['sian.', 'stock.', 'queue.', 'bottling.'])

// --- paths ------------------------------------------------------------------------------------

export const paths = Object.freeze({
  operations: '/sian/operations/',
  operation: (id) => `/sian/operations/${id}/`,
  check: '/sian/operations/check/',
  confirm: '/sian/operations/confirm/',
  unconfirm: (id) => `/sian/operations/${id}/unconfirm/`,
  discard: (id) => `/sian/operations/${id}/discard/`,
  rettifica: (id) => `/sian/operations/${id}/rettifica/`,
  manual: '/sian/operations/manual/',
  rebuild: '/sian/operations/rebuild/',
  submissions: '/sian/submissions/',
  submission: (id) => `/sian/submissions/${id}/`,
  submissionFile: (id) => `/sian/submissions/${id}/file/`,
  submissionUploaded: (id) => `/sian/submissions/${id}/uploaded/`,
  submissionOutcome: (id) => `/sian/submissions/${id}/outcome/`,
  codes: '/sian/codes/',
  code: (id) => `/sian/codes/${id}/`,
  deadlines: '/sian/deadlines/',
  policy: '/admin-policy/sian/',
  subjectCode: (customerId) => `/customers/${customerId}/sian-subject/`,
})

// The query of a list of lines: only the filters that have a value.
export function operationsQuery(filters = {}, { page = 0, pageSize = PAGE_SIZE } = {}) {
  const query = new URLSearchParams()
  for (const key of ['status', 'code', 'due_before', 'campaign', 'customer_id', 'ticket_id', 'submission_id', 'tank_id', 'needs_review',
    'source_key', 'heads', 'ordering']) {
    const value = filters[key]
    if (value !== undefined && value !== null && String(value) !== '') query.set(key, String(value))
  }
  query.set('page', String(page + 1))
  query.set('page_size', String(pageSize))
  return query
}

// --- submissions ------------------------------------------------------------------------------

export const newIdempotencyKey = () => uuidv4()

// The Idempotency-Key of each pending action of a component (`name`, e.g. `confirm:12,13`): the
// same key until the server answers (a retry after a network error is replayed, never applied
// twice), then a new one. send(name, request) -> request(key)'s result.
export function useIdempotentSend() {
  const keys = useRef(new Map())
  return useMemo(() => ({
    async send(name, request) {
      if (!keys.current.has(name)) keys.current.set(name, newIdempotencyKey())
      try {
        const result = await request(keys.current.get(name))
        keys.current.delete(name)
        return result
      } catch (error) {
        if (error instanceof ApiError) keys.current.delete(name)
        throw error
      }
    },
  }), [])
}

// --- errors -----------------------------------------------------------------------------------

// The text of a refusal: the backend writes its detail in Italian, so an Italian user reads it as
// it is (it names the field and the limit); anyone else, or an answer without a detail, the
// translation of its stable code (`sian.errors.<code>`, with the hint of a derived field);
// otherwise describeError with the page's message for that action.
export function sianErrorText(error, fallbackKey) {
  if (error instanceof ApiError && error.code) {
    const key = `sian.errors.${error.code}`
    if (i18n.exists(key)) {
      const detail = typeof error.data?.detail === 'string' ? error.data.detail.trim() : ''
      if (detail && i18n.language?.startsWith('it')) return detail
      const data = error.data || {}
      const hint = data.hint && i18n.exists(`sian.derived_hints.${data.hint}`) ? i18n.t(`sian.derived_hints.${data.hint}`) : ''
      return i18n.t(key, { ...data, field: data.field ?? '', min: data.min ?? data.min_length ?? REASON_MIN, max: data.max ?? data.max_length ?? REASON_MAX, hint })
    }
  }
  return describeError(error, i18n.t(fallbackKey))
}

// The field a 400 names ({field}), for the error under that input.
export const errorField = (error) => (error instanceof ApiError && typeof error.data?.field === 'string' ? error.data.field : null)

// --- labels -----------------------------------------------------------------------------------

export const reasonState = (text) => {
  const length = String(text ?? '').trim().length
  if (length < REASON_MIN) return 'short'
  if (length > REASON_MAX) return 'long'
  return 'ok'
}

// The subject of a line: the customer (number and name, STAFF only) or the mill itself.
export function subjectLabel(line, t = i18n.t.bind(i18n)) {
  if (!line?.customer) return t('sian.mill_subject')
  return [line.customer.customer_number, line.customer.name].filter(Boolean).join(' · ')
}

export function tankText(tank) {
  if (!tank) return ''
  return tank.sian_code ? `${tank.code} (${tank.sian_code})` : tank.code
}

// Tank, destination and lot of a line in one cell: "S1 → S2", "S1 · L2611-03".
export function placeLabel(line) {
  const tanks = [tankText(line?.tank), tankText(line?.tank_to)].filter(Boolean).join(' → ')
  return [tanks, line?.lot?.lot_code].filter(Boolean).join(' · ') || '—'
}

export function documentLabel(line, t = i18n.t.bind(i18n)) {
  if (!line?.document_type) return '—'
  const kind = t(`sian.document_types.${line.document_type}`, { defaultValue: line.document_type })
  return [kind, line.document_number, line.document_date].filter(Boolean).join(' · ')
}

export const codeLabel = (line) => line?.code?.code || (line?.needs_code ? '?' : '—')
export const kgText = (value) => (value === null || value === undefined || value === '' ? '—' : formatKg(value))
export const litersText = (value) => (value === null || value === undefined || value === '' ? '—' : formatLiters(value))

// The yesterday of the mill as YYYY-MM-DD (the "overdue" filter: due before today).
export function millYesterday(now = new Date()) {
  const [year, month, day] = millToday(now).split('-').map(Number)
  const date = new Date(Date.UTC(year, month - 1, day - 1))
  return date.toISOString().slice(0, 10)
}

// The day `days` after today of the mill, as YYYY-MM-DD.
export function millDayPlus(days, now = new Date()) {
  const [year, month, day] = millToday(now).split('-').map(Number)
  return new Date(Date.UTC(year, month - 1, day + days)).toISOString().slice(0, 10)
}

// The failed checks of a line, blocks first, in the backend's order.
export function failedChecks(results) {
  const failed = (results || []).filter((result) => result && result.passed === false)
  const order = (result) => (result.severity === 'block' ? 0 : 1) * 100 + Math.max(0, CHECK_CODES.indexOf(result.code))
  return [...failed].sort((a, b) => order(a) - order(b))
}

// --- downloads --------------------------------------------------------------------------------

// A file of the API (the ZIP of a submission): through the blob path of lib/api.js, saved with
// the name of the answer's Content-Disposition (never personal data in it, §1.4).
export async function downloadFile(path, fallbackName) {
  const { blob, headers } = await apiFetchBlob(path)
  const disposition = headers?.get?.('Content-Disposition') || ''
  const match = /filename="([^"]+)"/.exec(disposition)
  const name = match ? match[1] : fallbackName
  const url = URL.createObjectURL(blob)
  const link = document.createElement('a')
  link.href = url
  link.download = name
  document.body.appendChild(link)
  link.click()
  link.remove()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
  return { name, size: blob.size, type: blob.type }
}

// --- reads shared by the tabs and the flyout ---------------------------------------------------

export const loadCodes = (signal) => apiFetch(paths.codes, { signal }).then((data) => data?.results ?? [])
export const loadPolicy = (signal) => apiFetch(paths.policy, { signal })
