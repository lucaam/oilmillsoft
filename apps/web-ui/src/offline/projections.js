// What the read cache may write to disk (docs/specs/fase-2-ux-offline.md §3.8): one closed
// list of keys per snapshot, so a page can never store a customer's name, tax code, phone or
// address by accident. A field not listed here is dropped; the tests check the keys.
// Names travel masked ("M*** R***", the algorithm of public_payloads.mask_customer_name):
// the full name stays in memory (offline/sessionCache.js) and never reaches IndexedDB.

const pick = (source, keys) => {
  if (!source || typeof source !== 'object') return null
  return Object.fromEntries(keys.map((key) => [key, source[key] ?? null]))
}
const list = (data) => (Array.isArray(data) ? data : Array.isArray(data?.results) ? data.results : [])

// 'Mario Rossi' -> 'M*** R***' (backend: oilmill/public_payloads.py mask_customer_name)
export function maskName(customer) {
  if (!customer) return 'Cliente'
  const raw = customer.full_name || `${customer.first_name || ''} ${customer.last_name || ''}`
  const parts = String(raw).split(/\s+/).filter(Boolean)
  if (parts.length >= 2) return `${Array.from(parts[0])[0]}*** ${Array.from(parts.at(-1))[0]}***`
  if (parts.length === 1) return `${Array.from(parts[0])[0]}***`
  const number = String(customer.customer_number || '').trim()
  return number ? `${number[0]}***` : 'Cliente'
}

// { id, customer_number, masked }: enough to show and to search by number
export function customerRef(customer, id = customer?.id) {
  if (!customer && id == null) return null
  return { id: id ?? null, customer_number: customer?.customer_number ?? null, masked: maskName(customer) }
}

export const BATCH_KEYS = Object.freeze([
  'id', 'version', 'started_at', 'completed_at', 'oil_kg', 'oil_liters', 'oil_density_kg_per_l',
  'oil_measured_unit', 'yield_percent', 'oil_yield_l_per_kg',
])
export const QUEUE_KEYS = Object.freeze([
  'id', 'queue_number', 'status', 'allowed_transitions', 'position', 'olives_kg', 'milling_due_date', 'updated_at',
])
export const SUGGESTION_KEYS = Object.freeze([
  'customer_id', 'customer_number', 'total_kg', 'weighings_count', 'weighing_ids', 'due_date', 'is_overdue',
])
export const SUGGESTION_GROUP_KEYS = Object.freeze(['is_organic', 'certification', 'certification_name'])
export const WEIGHING_KEYS = Object.freeze([
  'id', 'version', 'occurred_at', 'gross_kg', 'tare_kg', 'net_kg', 'box_count', 'movement_type', 'source',
  'is_validated', 'validated_at', 'queue_ticket_id', 'queue_ticket_number', 'queue_ticket_status', 'created_at',
])
export const INSIGHT_SNAPSHOT_KEYS = Object.freeze([
  'queued', 'milling', 'milling_capacity', 'free_milling_slots', 'predicted_next_start_in_minutes',
])
// `status`: a partita in milling has its real start, never the next start of the queue
export const PREDICTION_KEYS = Object.freeze([
  'ticket_id', 'queue_number', 'status', 'estimated_wait_minutes', 'estimated_start_at', 'estimated_end_at',
])
export const SETTINGS_KEYS = Object.freeze([
  'box_tare_kg', 'single_box_weight_limit_kg', 'milling_capacity', 'mill_name', 'transitions',
])
// the user of an offline start: no first or last name, no e-mail
export const SESSION_KEYS = Object.freeze(['id', 'username', 'role', 'is_superuser', 'auto_close_fullscreen_views'])
export const WEIGHINGS_LIMIT = 50

const projectQueueTicket = (ticket) => ({
  ...pick(ticket, QUEUE_KEYS),
  customer: ticket.customer ? customerRef(ticket.customer) : ticket.customer_id != null ? customerRef(null, ticket.customer_id) : null,
  batch: ticket.batch ? pick(ticket.batch, BATCH_KEYS) : null,
})

const projectWeighing = (weighing) => ({
  ...pick(weighing, WEIGHING_KEYS),
  customer: weighing.customer ? customerRef(weighing.customer) : weighing.customer_id != null ? customerRef(null, weighing.customer_id) : null,
})

const projectSuggestion = (suggestion) => ({
  ...pick(suggestion, SUGGESTION_KEYS),
  masked: maskName({ full_name: suggestion.full_name, customer_number: suggestion.customer_number }),
  group: suggestion.group ? pick(suggestion.group, SUGGESTION_GROUP_KEYS) : null,
})

const projectInsights = (insights) => ({
  kpis: { avg_milling_minutes: insights?.kpis?.avg_milling_minutes ?? null },
  queue_snapshot: pick(insights?.queue_snapshot || {}, INSIGHT_SNAPSHOT_KEYS),
  predictions: list(insights?.predictions).map((prediction) => pick(prediction, PREDICTION_KEYS)),
})

// Keys that must never be in a public payload, at any depth (the server already masks it:
// this is a second line of defence for the TV's cache).
const PERSONAL_KEYS = new Set([
  'full_name', 'first_name', 'middle_name', 'last_name', 'customer_name', 'name', 'tax_code', 'vat_number',
  'phone', 'mobile', 'email', 'address', 'street_name', 'street_number', 'street_type', 'residence',
  'birth_date', 'birth_place', 'pec', 'iban',
])
export function scrubPersonal(value) {
  if (Array.isArray(value)) return value.map(scrubPersonal)
  if (!value || typeof value !== 'object') return value
  return Object.fromEntries(Object.entries(value)
    .filter(([key]) => !PERSONAL_KEYS.has(key))
    .map(([key, item]) => [key, scrubPersonal(item)]))
}

export const PROJECTIONS = Object.freeze({
  queue: (data) => list(data).map(projectQueueTicket),
  insights: projectInsights,
  suggestions: (data) => list(data).map(projectSuggestion),
  weighings: (data) => list(data).slice(0, WEIGHINGS_LIMIT).map(projectWeighing),
  customer_index: (data) => list(data)
    .filter((customer) => customer?.id != null)
    .map((customer) => ({ id: customer.id, customer_number: customer.customer_number ?? null })),
  settings: (data) => Object.fromEntries(Object.entries(pick(data, SETTINGS_KEYS) || {}).filter(([key]) => key in (data || {}))),
  session: (data) => pick(data, SESSION_KEYS),
})

// Snapshots that merge with the stored one instead of replacing it (the settings come from
// two endpoints: weighing-settings and app-settings).
export const MERGED_SNAPSHOTS = new Set(['settings'])

export const isPublicSnapshot = (name) => typeof name === 'string' && name.startsWith('public:')
export const hasProjection = (name) => isPublicSnapshot(name) || Object.hasOwn(PROJECTIONS, name)

export function project(name, data) {
  if (isPublicSnapshot(name)) return scrubPersonal(data)
  const projection = PROJECTIONS[name]
  if (!projection) throw new Error(`No projection for snapshot "${name}"`)
  return projection(data)
}
