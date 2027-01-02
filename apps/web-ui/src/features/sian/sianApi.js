// The vocabulary of the SIAN registry (states, codes of the checks), its API paths, the
// Idempotency-Key of a submission, the text of a refusal and the labels of a line.
import { useMemo, useRef } from 'react'
import i18n from '../../i18n'
import { ApiError, apiFetch, describeError } from '../../lib/api'
import { downloadApiFile } from '../../lib/download'
import { formatDate, formatKg, formatLiters, readableDates } from '../../lib/format'
import { uuidv4 } from '../../offline/ids'

export const STATUSES = Object.freeze([
  'draft', 'awaiting_second', 'confirmed', 'exported', 'accepted', 'accepted_with_errors', 'rejected', 'cancelled',
])
// the tone of StatusBadge for each state of a line, of its deadline and of its checks
export const STATUS_TONES = Object.freeze({
  draft: 'neutral',
  awaiting_second: 'warning',
  confirmed: 'info',
  exported: 'info',
  accepted: 'success',
  accepted_with_errors: 'warning',
  rejected: 'danger',
  cancelled: 'neutral',
})
export const DUE_TONES = Object.freeze({ overdue: 'danger', soon: 'warning', ok: 'neutral', late: 'danger' })
export const HEALTH_TONES = Object.freeze({ block: 'danger', warn: 'warning', ok: 'success', unchecked: 'neutral' })
// An export format by its name, never its code (`adapter` of a submission, `code` of the policy's adapters)
export const adapterName = (t, code) => (i18n.exists(`sian.adapters.${code}`) ? t(`sian.adapters.${code}`) : t('sian.adapters.other'))
// the backend's SianOperation.DOCUMENT_TYPE_CHOICES, in its order
export const DOCUMENT_TYPES = Object.freeze(['', 'ddt', 'customer_ddt', 'invoice', 'commercial', 'none', 'see_notes', 'lab_report', 'fir', 'receipt', 'certificate'])
// the oil categories of the shared vocabulary (backend oil_categories.py): the policy GET gives
// them with the guide's labels and whether they carry an origin (`categories[]`)
export const CATEGORIES = Object.freeze(['evo', 'virgin', 'lampante', 'pending'])
export const PENDING = 'pending'
// what a classification attributes (never "in attesa")
export const CLASSIFICATION_TARGETS = Object.freeze(['evo', 'virgin', 'lampante'])
// the loads of a milling's oil: without the analysis their category follows the classification's policy
export const MILLED_OIL_CODES = Object.freeze(['T0A', 'T0B', 'C4'])
// the categories that carry an origin when the policy does not say (not the lampante, guida SIAN v6 §7.6)
const WITH_ORIGIN = Object.freeze(['evo', 'virgin', 'pending'])
// the codes a manual entry records without a fact of the system (the policy's `manual_codes`)
export const MANUAL_CODES = Object.freeze(['O0', 'O1', 'T10', 'T11', 'Z'])
// of those, the ones of a customer's oil (T10, T11) and the changes of category (both ends)
export const THIRD_PARTY_MANUAL_CODES = Object.freeze(['T10', 'T11'])
export const CHANGE_CODES = Object.freeze(['T10', 'T11', 'O0', 'O1'])
export const CLASSIFY_CODES = Object.freeze(['T10', 'O0']) // from "in attesa di classificazione"
// the macro-areas of the origin when the policy does not list them
export const ORIGIN_CODES = Object.freeze(Array.from({ length: 14 }, (_value, index) => String(index + 1)))
// the fields of the DOP/IGP oil a draft may complete: in the PATCH under their own names, in the
// line's body under `dop`
export const DOP_FIELDS = Object.freeze([
  { name: 'harvest_date', type: 'date' },
  { name: 'harvest_time', type: 'time' },
  { name: 'milling_date', type: 'date' },
  { name: 'milling_time', type: 'time' },
  { name: 'vintage', type: 'year' },
  { name: 'collar_series_from', type: 'text', max: 30 },
  { name: 'collar_series_to', type: 'text', max: 30 },
  { name: 'package_capacity_liters', type: 'liters' },
  { name: 'certificate_date', type: 'date' },
  { name: 'certificate_number', type: 'text', max: 40 },
])
export const DOP_FIELD_NAMES = Object.freeze(DOP_FIELDS.map((field) => field.name))
export const DEADLINE_REASON_CODES = Object.freeze(['sian_malfunction', 'other'])
export const OUTCOMES = Object.freeze(['accepted', 'accepted_with_errors', 'rejected', 'processing'])
export const FILE_OUTCOMES = Object.freeze(['acquired', 'acquired_with_errors', 'rejected', 'processing'])
export const RETTIFICA_ACTIONS = Object.freeze(['update', 'cancel'])
// the answers of a confirmation that take a line out of the review: an entry by hand waiting for its
// second user becomes `accepted` at that user's confirmation
export const CONFIRM_DONE_OUTCOMES = Object.freeze(['confirmed', 'awaiting_second', 'accepted'])
// the checks of the backend (services/sian/checks.py), in its order: the fixed ones first
export const CHECK_CODES = Object.freeze([
  'code_valid', 'campaign_from_date', 'operation_in_future', 'unit_consistency', 'quantity_positive', 'lot_ddt_linked', 'source_unchanged',
  'original_registered',
  'needs_review', 'stock_non_negative', 'olive_stock_non_negative', 'category_consistent', 'origin_required', 'tl_t9_balance', 'subject_code', 'tank_code',
  'pending_correction', 'document_required', 'dop_fields_required', 'older_drafts_pending', 'chronological_order', 'deadline',
  'density_range', 'code_unverified', 'lot_form_unverified', 'fascicolo', 'establishment_code',
])
// the deadline states the list filters by (?due_state=, the dashboard's rule)
export const DUE_STATES = Object.freeze(['overdue', 'soon'])
export const REASON_MIN = 10
export const REASON_MAX = 300
export const NOTES_MAX = 1000
export const PAGE_SIZE = 25
export const OUTCOME_FILE_MAX_BYTES = 2 * 1024 * 1024
// the realtime events that change what the registry shows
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
  classifications: '/sian/classifications/',
  classification: (id) => `/sian/classifications/${id}/`,
  classificationReverse: (id) => `/sian/classifications/${id}/reverse/`,
  certifications: '/sian/certifications/',
  certificationVoid: (id) => `/sian/certifications/${id}/void/`,
  tanks: '/storage-tanks/',
  policy: '/admin-policy/sian/',
  subjectCode: (customerId) => `/customers/${customerId}/sian-subject/`,
  facts: '/sian/facts-without-line/',
})

// The facts with no line to record from (GET /sian/facts-without-line/): their kinds (the first
// part of a source key, services/sian/facts.KINDS) and why they have none, with the tone of each.
export const FACT_KINDS = Object.freeze([
  'batch', 'movement', 'mix', 'run', 'ddt', 'settlement', 'declass', 'classification', 'pomace', 'pomace_inventory', 'intake', 'intake_day',
  'sale', 'retail', 'fg_movement', 'dop_cert',
])
export const FACT_REASONS = Object.freeze(['none', 'discarded', 'rejected', 'cancelled_at_sian'])
export const FACT_REASON_TONES = Object.freeze({ none: 'neutral', discarded: 'neutral', rejected: 'danger', cancelled_at_sian: 'warning' })
export const FACT_SEARCH_MAX = 60

// The query of a page of facts (?q=&since=&until=&kind=&reason=): only the filters that have a value.
export function factsQuery(filters = {}, { page = 0, pageSize = PAGE_SIZE } = {}) {
  const query = new URLSearchParams()
  for (const key of ['q', 'since', 'until', 'kind', 'reason']) {
    const value = String(filters[key] ?? '').trim()
    if (value) query.set(key, value)
  }
  query.set('page', String(page + 1))
  query.set('page_size', String(pageSize))
  return query
}

// The query of a list of lines: only the filters that have a value.
export function operationsQuery(filters = {}, { page = 0, pageSize = PAGE_SIZE } = {}) {
  const query = new URLSearchParams()
  for (const key of ['status', 'code', 'due_state', 'due_before', 'campaign', 'customer_id', 'ticket_id', 'submission_id', 'tank_id',
    'needs_review', 'source_key', 'heads', 'ordering']) {
    const value = filters[key]
    if (value !== undefined && value !== null && String(value) !== '') query.set(key, String(value))
  }
  query.set('page', String(page + 1))
  query.set('page_size', String(pageSize))
  return query
}

// The query of a page of classifications (?tank_id=&customer_id=&owner=mill&active=): ids and
// flags only.
export function classificationsQuery(filters = {}, { page = 0, pageSize = PAGE_SIZE } = {}) {
  const query = new URLSearchParams()
  for (const key of ['tank_id', 'customer_id', 'owner', 'active']) {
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
    // the parameters the latest analysis misses for the category: named here, never in the detail
    const missing = error.code === 'analysis_does_not_support_category' && Array.isArray(error.data?.missing) ? error.data.missing : []
    if (missing.length > 0) {
      return i18n.t('sian.errors.analysis_does_not_support_category_missing', {
        category: categoryText(error.data.category),
        parameters: missing.map((code) => i18n.t(`quality.parameters.${code}`, { defaultValue: code })).join(', '),
      })
    }
    const key = `sian.errors.${error.code}`
    if (i18n.exists(key)) {
      const detail = typeof error.data?.detail === 'string' ? error.data.detail.trim() : ''
      if (detail && i18n.language?.startsWith('it')) return detail
      const data = error.data || {}
      const hint = data.hint && i18n.exists(`sian.derived_hints.${data.hint}`) ? i18n.t(`sian.derived_hints.${data.hint}`) : ''
      // the values the server allows (invalid_code, invalid_category): named when it lists them
      const allowed = Array.isArray(data.allowed) ? data.allowed.join(', ') : ''
      const text = allowed && i18n.exists(`${key}_allowed`) ? `${key}_allowed` : key
      return i18n.t(text, {
        ...readableDates(data), field: data.field ?? '', min: data.min ?? data.min_length ?? REASON_MIN, max: data.max ?? data.max_length ?? REASON_MAX, hint, allowed,
      })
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
export const tanksLabel = (line) => [tankText(line?.tank), tankText(line?.tank_to)].filter(Boolean).join(' → ')

export function placeLabel(line) {
  return [tanksLabel(line), line?.lot?.lot_code].filter(Boolean).join(' · ') || '—'
}

export function documentLabel(line, t = i18n.t.bind(i18n)) {
  if (!line?.document_type) return '—'
  const kind = t(`sian.document_types.${line.document_type}`, { defaultValue: line.document_type })
  return [kind, line.document_number, line.document_date && formatDate(line.document_date)].filter(Boolean).join(' · ')
}

// The label of a category: the guide's wording the policy gives (categories[].label, Italian) to
// an Italian user, the translation to anyone else; the code itself when nobody knows it.
export function categoryText(code, policy, t = i18n.t.bind(i18n)) {
  if (!code) return '—'
  const known = (policy?.categories ?? []).find((item) => item?.code === code)
  if (known?.label && i18n.language?.startsWith('it')) return known.label
  return t(`sian.categories.${code}`, { defaultValue: known?.label || code })
}

// The categories of the policy (or the shared vocabulary), `only` keeping some of them.
export function categoryCodes(policy, only = null) {
  const codes = (policy?.categories ?? []).map((item) => item?.code).filter(Boolean)
  const all = codes.length > 0 ? codes : [...CATEGORIES]
  return only ? all.filter((code) => only.includes(code)) : all
}

// The categories a draft of a milling's oil cannot take without the analysis: those the quality
// policy blocks (409 category_requires_classification). None while that policy is unknown.
export function analysisBlockedCategories(qualityPolicy) {
  if (!qualityPolicy) return []
  return CLASSIFICATION_TARGETS.filter((code) => (code === 'lampante'
    ? qualityPolicy.classification_analysis_required_lampante
    : qualityPolicy.classification_analysis_required) === 'block')
}

// The lots of the tank a classification leaves "in attesa", from the ids the server names; null
// without any. After a classification, those bottled before its last load (other oil than the one
// analysed); in its refusal without oil (`noStock`, 409 no_stock), all the owner's lots up to the
// day, bottled before or after that load.
export const pendingLotsLeft = (t, runIds, { noStock = false } = {}) => (Array.isArray(runIds) && runIds.length > 0
  ? t(noStock ? 'sian.classifications.pending_lots_no_stock' : 'sian.classifications.pending_lots_left', { count: runIds.length })
  : null)

const LOTS_NAMED = 3
// The codes of `lots` ({id, lot_code}) as people list them, "L26-0001, L26-0002 e L26-0003"; past three,
// the first two and how many more, "L26-0001, L26-0002 e altri 3".
export function lotCodesText(t, lots) {
  const codes = (lots ?? []).map((lot) => lot?.lot_code).filter(Boolean)
  if (codes.length > LOTS_NAMED) return t('sian.classifications.lots_more', { lots: codes.slice(0, 2).join(', '), count: codes.length - 2 })
  return new Intl.ListFormat(i18n.language?.startsWith('en') ? 'en-GB' : 'it-IT', { type: 'conjunction' }).format(codes)
}

// Whether the oil of a category carries an origin (the policy's `with_origin`; not the lampante).
export function withOrigin(code, policy) {
  const known = (policy?.categories ?? []).find((item) => item?.code === code)
  return known ? Boolean(known.with_origin) : WITH_ORIGIN.includes(code)
}

// A decimal typed by the user ("100", "100,5", "0.75") as the API's string with `places`
// decimals ("100.00", "0.750"); null for an empty text, undefined for one that is not a
// positive decimal with at most `places` decimals. Never through a float.
export function parseDecimalInput(value, places = 2) {
  const text = String(value ?? '').trim().replace(',', '.')
  if (text === '') return null
  const match = new RegExp(`^(\\d+)(?:\\.(\\d{1,${places}}))?$`).exec(text)
  if (!match) return undefined
  const whole = BigInt(match[1])
  const fraction = (match[2] ?? '').padEnd(places, '0')
  if (whole === 0n && /^0*$/.test(fraction)) return undefined
  return places > 0 ? `${whole}.${fraction}` : String(whole)
}

export const codeLabel = (line) => line?.code?.code || (line?.needs_code ? '?' : '—')
export const lineName = (t, line) => `${codeLabel(line)} · ${subjectLabel(line, t)} · ${formatDate(line.operation_date)}`
export const kgText = (value) => (value === null || value === undefined || value === '' ? '—' : formatKg(value))
export const litersText = (value) => (value === null || value === undefined || value === '' ? '—' : formatLiters(value))

// What a confirmation did ({confirmed, awaiting_second, accepted}), as the modal (`partial`) or
// the toast says it; the entries by hand accepted are named only when there are some.
export function confirmResultText(t, totals, { partial = false } = {}) {
  const key = partial ? 'sian.confirm.partial' : 'sian.confirm.done'
  const values = { confirmed: totals?.confirmed ?? 0, awaiting: totals?.awaiting_second ?? 0, accepted: totals?.accepted ?? 0 }
  return t(values.accepted > 0 ? `${key}_accepted` : key, values)
}

// What an entry by hand became: registered (`accepted`), or waiting for a second user (four eyes).
export const manualDoneText = (t, line) => t(line?.status === 'awaiting_second' ? 'sian.manual.awaiting_second' : 'sian.manual.done')

// The number and the day of an entry by hand waiting for its second user, "2026/123 del 02/01/27".
export const manualPendingText = (t, pending) => t('sian.manual_pending.value', {
  number: pending?.sian_operation_number ?? '—', date: formatDate(pending?.operation_date),
})

// The failed checks of a line, blocks first, in the backend's order.
export function failedChecks(results) {
  const failed = (results || []).filter((result) => result && result.passed === false)
  const order = (result) => (result.severity === 'block' ? 0 : 1) * 100 + Math.max(0, CHECK_CODES.indexOf(result.code))
  return [...failed].sort((a, b) => order(a) - order(b))
}

// --- downloads --------------------------------------------------------------------------------

// A file of the API (the ZIP of a submission), saved with the name of its Content-Disposition
// (never personal data in it), never opened in a tab.
export const downloadFile = (path, fallbackName) => downloadApiFile(path, fallbackName)

// --- reads shared by the tabs and the flyout ---------------------------------------------------

export const loadCodes = (signal) => apiFetch(paths.codes, { signal }).then((data) => data?.results ?? [])
export const loadPolicy = (signal) => apiFetch(paths.policy, { signal })

const KEY_DAY = /^(\d{4})(\d{2})(\d{2})$/
const KEY_WEEK = /^(\d{4})-W(\d{2})$/
const KEY_SALE = /^sale-(\d+)$/

// A counter's period of a retail key (retail:<run>:<period>) in words: a week, a day or one sale.
function retailPeriodText(t, period) {
  const week = KEY_WEEK.exec(period)
  if (week) return t('sian.source.retail_week', { week: Number(week[2]), year: week[1] })
  const day = KEY_DAY.exec(period)
  if (day) return formatDate(`${day[1]}-${day[2]}-${day[3]}`)
  const sale = KEY_SALE.exec(period)
  return sale ? t('sian.source.retail_sale', { number: sale[1] }) : period
}

// A source key in words, for where the line's own source is not at hand: «Molitura #5 · T0A» for
// batch:5:T0A; a sale line by its own number, a supplier's day by the supplier's number
// (`customer`, the subject of the fact) and the day, a counter's period in words; an unknown kind
// keeps the key as it is.
export function sourceKeyText(t, key, { customer = null } = {}) {
  const text = String(key ?? '')
  const [kind, id, ...rest] = text.split(':')
  if (!kind || !i18n.exists(`sian.source_kinds.${kind}`)) return text
  if (kind === 'sale') return t('sian.source.sale_line', { id })
  if (kind === 'intake_day' && KEY_DAY.test(rest[0] ?? '')) {
    const [, year, month, day] = KEY_DAY.exec(rest[0])
    const date = formatDate(`${year}-${month}-${day}`)
    return customer?.customer_number ? t('sian.source.intake_day', { date, supplier: customer.customer_number }) : t('sian.source.intake_day_any', { date })
  }
  if (kind === 'retail' && rest.length > 0) return t('sian.source.retail', { run: id, period: retailPeriodText(t, rest.join(':')) })
  const tail = rest.filter(Boolean).join(' · ')
  return [t(`sian.source_kinds.${kind}`) + (id ? ` #${id}` : ''), tail].filter(Boolean).join(' · ')
}

const DECLASS_SIDES = Object.freeze(['src', 'dst', 'bio'])

// The fact a line comes from in words, from the `source` of a line or of a fact without a line and
// its partita (`ticket`): «Molitura #12 (T0A) della partita 8 · 2026/27». A kind with no words of
// its own (the pomace, a sale line, the counter) reads its key with its subject (`customer`),
// «Movimento della sansa #31»; never the raw key.
export function sourceText(t, source, { ticket = null, sourceKey = '', customer = null } = {}) {
  if (!source) return '—'
  switch (source.kind) {
    case 'batch': return t('sian.source.batch', { id: source.batch_id, mode: source.mode, number: ticket?.queue_number ?? '—', campaign: ticket?.campaign ?? '' })
    case 'movement': return t('sian.source.movement', { id: source.movement_id, kind: t(`stock.kinds.${source.movement_kind}`, { defaultValue: source.movement_kind ?? '' }) })
    case 'mix': return t('sian.source.mix', { id: source.movement_id })
    // the TL2 of a TL1 lot (run:<id>:TL2) is its labelling
    case 'run': return t(source.labelling ? 'sian.source.run_labelling' : 'sian.source.run', { id: source.bottling_run_id, lot: source.lot_code ?? '—' })
    case 'ddt': return t('sian.source.ddt', { id: source.delivery_note_id, run: source.bottling_run_id })
    case 'settlement': return t('sian.source.settlement', { id: source.settlement_id ?? '—' })
    // a transfer that mixes DOP/IGP oil (src: the oil moved, dst: the oil in the destination) or
    // that makes organic oil lose its qualification (bio, a line whose code the office chooses)
    case 'declass': return t(`sian.source.declass_${DECLASS_SIDES.includes(source.side) ? source.side : 'dst'}`, { id: source.movement_id })
    case 'classification': return t('sian.source.classification', { id: source.classification_id })
    case 'manual': return t('sian.source.manual')
    default: {
      const text = sourceKey ? sourceKeyText(t, sourceKey, { customer }) : ''
      return text && text !== sourceKey ? text : t('sian.source.unknown')
    }
  }
}

// Where the fact of a `source` is in the app (null: nowhere to open); `code` the code of its line.
export function sourcePath(source, code = '') {
  if (!source) return null
  if (source.kind === 'movement' || source.kind === 'mix' || source.kind === 'declass') return '/tanks'
  // a customer's lot (TL, TL1, TL2) is in the bottling; the mill's (L, L1, L2) and the DDT of its
  // sales (S1-S3) in the finished goods' stock
  if (source.kind === 'ddt') return '/products?tab=stock'
  if (source.kind === 'run') {
    if (source.order_id) return `/bottling?order=${source.order_id}`
    return String(code ?? '').startsWith('T') ? '/bottling' : '/products?tab=stock'
  }
  // the classifications of the tank, in the registry
  if (source.kind === 'classification') return `/sian_registry?${new URLSearchParams({ tab: 'classifications', ...(source.tank_id ? { tank_id: String(source.tank_id) } : {}) })}`
  return null
}

// A fact without a line (GET /sian/facts-without-line/) in words: the «Sorgente» of the line it would make.
export const factText = (t, fact) => sourceText(t, fact?.source, { ticket: fact?.ticket, sourceKey: fact?.source_key, customer: fact?.customer })
// Whether recording a fact by hand may be a revision of a registration sent (the four eyes on
// revisions): the list does not say whether an earlier line was sent, so any fact that had a line.
export const factMayRevise = (fact) => Boolean(fact?.reason) && fact.reason !== 'none'
export const factCode = (fact) => fact?.code || (fact?.needs_code ? '?' : '—')
// The subject of a fact by its customer number, or the mill.
export const factSubject = (t, fact) => (fact?.customer ? fact.customer.customer_number : t('sian.mill_subject'))

// What a fact moves: its oil in kg, else in litres (a lot given away), its pomace or its olives.
export function factQuantity(t, fact) {
  if (fact?.oil_kg) return kgText(fact.oil_kg)
  if (fact?.oil_liters) return litersText(fact.oil_liters)
  if (fact?.pomace_kg) return `${kgText(fact.pomace_kg)} ${t('sian.columns.pomace')}`
  if (fact?.olives_kg) return `${kgText(fact.olives_kg)} ${t('sian.facts.olives')}`
  return '—'
}

// The rest of a fact in one line: its day, code, subject, tank or lot, quantity and why it has no line.
export const factDetails = (t, fact) => [
  formatDate(fact?.occurred_at), factCode(fact), factSubject(t, fact), placeLabel(fact), factQuantity(t, fact),
  t(`sian.facts.reasons.${fact?.reason}`, { defaultValue: '' }),
].filter((part) => part && part !== '—').join(' · ')
