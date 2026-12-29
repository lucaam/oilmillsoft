// What a weighing is for the page: its status, what the operator can do with it, the operations
// still waiting on this device, and the rows of the weighings created offline that the server
// has not numbered yet.
import { can } from '../../capabilities'
import { MILL_TIME_ZONE, lineAmount, millTimeNow, millToday, toNumber } from '../../lib/format'
import { idFromPath } from '../../offline/operations'

export const PERIODS = Object.freeze(['today', 'week', 'all'])
export const DEFAULT_PERIOD = 'today'
export const normalizePeriod = (value) => (PERIODS.includes(value) ? value : DEFAULT_PERIOD)

// Start of the period in the mill's time zone, as the API reads it (ISO without offset:
// Europe/Rome); null for "all". A week is today and the 6 days before.
export function periodStart(period, now = new Date()) {
  if (period === 'today') return `${millToday(now)}T00:00:00`
  if (period === 'week') return `${millToday(new Date(now.getTime() - 6 * 24 * 60 * 60 * 1000))}T00:00:00`
  return null
}

// The mill's clock for a date-and-time field ("2026-12-28T10:30"), and back to the API with the
// offset of Europe/Rome on that day ("2026-12-28T10:30:00+01:00").
export const millLocalNow = (now = new Date()) => `${millToday(now)}T${millTimeNow(now)}`
export const millLocalOf = (iso) => millLocalNow(new Date(iso))

const ROME_PARTS = new Intl.DateTimeFormat('en-US', {
  timeZone: MILL_TIME_ZONE, hourCycle: 'h23', year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric',
})
const romeOffsetAt = (instant) => {
  const parts = Object.fromEntries(ROME_PARTS.formatToParts(new Date(instant)).map((part) => [part.type, part.value]))
  return Date.UTC(Number(parts.year), Number(parts.month) - 1, Number(parts.day), Number(parts.hour), Number(parts.minute)) - instant
}

export function millLocalToIso(local) {
  const match = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})/.exec(local || '')
  if (!match) return null
  const [year, month, day, hour, minute] = match.slice(1).map(Number)
  const wall = Date.UTC(year, month - 1, day, hour, minute)
  // the offset of the instant the wall clock shows (twice: the first guess may cross a DST change)
  const offset = romeOffsetAt(wall - romeOffsetAt(wall))
  const minutes = Math.round(offset / 60_000)
  const sign = minutes < 0 ? '-' : '+'
  const pad = (value) => String(Math.floor(Math.abs(value))).padStart(2, '0')
  return `${match[0]}:00${sign}${pad(minutes / 60)}:${pad(Math.abs(minutes) % 60)}`
}

// A partita that has not started milling: its weighings can still change (services.weighings
// _open_ticket). registered/accepted are legacy states of the same waiting.
const WAITING = new Set(['registered', 'accepted', 'queued'])
export const inWaitingPartita = (weighing) => Boolean(weighing.queue_ticket_id) && WAITING.has(weighing.queue_ticket_status)
export const isLocked = (weighing) => Boolean(weighing.queue_ticket_id) && !WAITING.has(weighing.queue_ticket_status)

export function weighingStatus(weighing) {
  if (!weighing.customer && !weighing.pending_customer) return 'no_customer'
  if (weighing.is_validated || weighing.pending_validation) return 'validated'
  return 'unvalidated'
}

// manual, scale_device, forklift.log/forklift.backup, legacy imports (excel.*, csv.*, accdb)
export function sourceKey(source) {
  if (!source) return null
  if (source === 'manual') return 'manual'
  if (source.startsWith('scale')) return 'scale'
  if (source.startsWith('forklift')) return 'forklift'
  return 'import'
}

export const movementKey = (movementType) => (Number(movementType) === 2 ? 'exit' : 'entry')

// --- what the user may do (the server enforces the same rules: services/weighings.py) ---

export function permissionsFor(user) {
  return {
    manage: can(user, 'weighings.manage'),
    price: can(user, 'weighings.price'),
    editValidated: can(user, 'weighings.edit_validated'),
    invalidate: can(user, 'weighings.invalidate'),
    queue: can(user, 'queue.manage'),
  }
}

// where the saved price comes from: 'manual' (typed) or 'auto' (the customer's list); null without one
export const priceSourceOf = (weighing) => (weighing.applied_price_per_kg == null || !['manual', 'auto'].includes(weighing.price_source)
  ? null
  : weighing.price_source)

// prices and deletions: the office; on a validated (billed) weighing, administrators only
export const canEditPrice = (perms, weighing) => perms.price && !weighing.provisional && (!weighing.is_validated || perms.editValidated)
export const canDelete = (perms, weighing) => perms.price && !weighing.provisional && !isLocked(weighing) && (!weighing.is_validated || perms.editValidated)
export const canAssign = (perms, weighing) => perms.manage && !weighing.provisional && !weighing.is_validated && !weighing.queue_ticket_id && !weighing.pending_validation
export const canValidate = (perms, weighing) => perms.manage && weighingStatus(weighing) === 'unvalidated'
// Never with a change of customer still waiting on this device (`pending_customer`): the
// partita would go to the customer the server still has, not to the one being assigned.
export const canEnqueue = (perms, weighing) => perms.manage && !weighing.provisional && weighing.is_validated && !weighing.queue_ticket_id && Boolean(weighing.customer) && !weighing.pending_customer
export const canUnqueue = (perms, weighing) => perms.queue && !weighing.provisional && inWaitingPartita(weighing)
export const canInvalidate = (perms, weighing) => perms.invalidate && !weighing.provisional && weighing.is_validated && !isLocked(weighing)
export const canReissue = (perms, weighing) => perms.price && !weighing.provisional
// tare and net: whoever records weighings, until the partita mills; a validated one, administrators
// After a change of customer the server may reissue the weighing's public link
// (public_link_reissued): a receipt already printed then carries a QR that no longer works.
export const linkReissued = (before, after) => Boolean(before?.receipt_number) && after?.public_link_reissued === true

// The office's warnings about the price of an assignment or a validation: `manual_price_kept`, a
// price typed by hand that stays while the customer's list says another.
export const keptPrices = (data) => (data?.warnings || []).filter((warning) => warning?.code === 'manual_price_kept')

export const canEditWeights = (perms, weighing) => perms.manage && !weighing.provisional && !weighing.sync && !isLocked(weighing)
  && (!weighing.is_validated || perms.editValidated)

// --- operations waiting on this device (offline/outbox.js items) ---

const WEIGHING_TYPES = new Set(['weighing.create_manual', 'weighing.assign_customer', 'weighing.validate'])
const opOf = (resource) => String(resource || '').match(/^weighing:op:(.+)$/)?.[1] ?? null
const idOf = (resource) => String(resource || '').match(/^weighing:(\d+)$/)?.[1] ?? null

// The state a row shows for its operations: a conflict first, then a failure, then waiting.
export function syncStateOf(items) {
  if (!items?.length) return null
  if (items.some((item) => item.displayState === 'conflict' || item.state === 'conflict')) return 'conflict'
  if (items.some((item) => ['failed', 'expired'].includes(item.displayState ?? item.state))) return 'failed'
  return 'pending'
}

// The user's weighing operations not done yet, by weighing id (a weighing of the server) and
// by creation (a weighing created offline, `weighing:op:<id>`). A dependent operation whose path
// already names the created weighing (the creation was sent) goes with that weighing.
export function groupPendingOperations(items) {
  const byId = new Map()
  const byCreation = new Map()
  const creations = []
  for (const item of items || []) {
    if (item.state === 'done' || !WEIGHING_TYPES.has(item.type)) continue
    if (item.type === 'weighing.create_manual') {
      creations.push(item)
      continue
    }
    // `/weighings/{ref:<op>.id}/validate/` names no id until the creation was answered
    const id = idOf(item.resource) ?? idFromPath(item.request?.path)
    const created = opOf(item.resource)
    const [map, key] = id ? [byId, String(id)] : [byCreation, created]
    if (!key) continue
    map.set(key, [...(map.get(key) ?? []), item])
  }
  return { byId, byCreation, creations }
}

// --- the rows of the table ---

const customerText = (customer, fallbackNumber) => {
  if (!customer) return fallbackNumber ?? ''
  const name = customer.full_name || customer.masked || ''
  return [customer.customer_number, name].filter(Boolean).join(' ')
}

// The optimistic view of the operations waiting for a weighing: the customer being
// assigned, the validation being sent.
function optimistic(items) {
  const view = { pending_customer: null, pending_validation: false }
  for (const item of items || []) {
    if (item.type === 'weighing.assign_customer') view.pending_customer = item.label?.params?.customer ?? '—'
    if (item.type === 'weighing.validate') view.pending_validation = true
  }
  return view
}

// A weighing of the server as a row: search, chips and filters read these precomputed fields.
export function decorateWeighing(weighing, { t, items = [] }) {
  const view = optimistic(items)
  const row = { ...weighing, ...view, provisional: false, sync: syncStateOf(items), syncItems: items }
  const status = weighingStatus(row)
  const price = weighing.applied_price_per_kg ?? null
  return {
    ...row,
    customer_label: weighing.customer
      ? customerText(weighing.customer)
      : (view.pending_customer ?? t('weighings.status_no_customer')),
    status_key: status,
    status_label: t(`weighings.status_${status}`),
    source_key: sourceKey(weighing.source) ?? 'import',
    movement_key: movementKey(weighing.movement_type),
    in_queue: inWaitingPartita(weighing),
    price_value: toNumber(price),
    amount: price !== null && weighing.net_kg ? lineAmount(price, weighing.net_kg) : '',
  }
}

// A weighing created on this device and not sent yet: what its operation will send. Its number
// comes with the answer ("P-— (numero alla sincronizzazione)").
export function provisionalWeighing(item, { t, items = [], customer = null }) {
  const body = item.request?.body || {}
  const view = optimistic(items)
  const number = item.label?.params?.customer ?? customer?.customer_number ?? null
  const row = {
    id: `op:${item.id}`,
    opId: item.id,
    provisional: true,
    customer: customer ?? (body.customer_id != null ? { id: body.customer_id, customer_number: number } : null),
    occurred_at: body.occurred_at ?? null,
    gross_kg: body.gross_kg ?? null,
    tare_kg: body.tare_kg ?? null,
    net_kg: null,
    box_count: body.box_count ?? null,
    movement_type: body.movement_type ?? 1,
    source: 'manual',
    source_ref: '',
    is_validated: false,
    queue_ticket_id: null,
    applied_price_per_kg: null,
    version: null,
    ...view,
    sync: syncStateOf([item, ...items]),
    syncItems: [item, ...items],
  }
  const status = weighingStatus(row)
  return {
    ...row,
    customer_label: customerText(row.customer, number),
    status_key: status,
    status_label: t(`weighings.status_${status}`),
    source_key: 'manual',
    movement_key: movementKey(row.movement_type),
    in_queue: false,
    price_value: null,
    amount: '',
  }
}
