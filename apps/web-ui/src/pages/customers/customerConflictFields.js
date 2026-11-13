// What an edit of a customer sends, field by field (docs/specs/fase-2-ux-offline.md §3.3, §3.6,
// §3.8): only the fields that changed, with their starting values. The outbox keeps the
// changes (and fingerprints of the starting values, never the values on disk); a 412 is then
// merged per field by offline/operations.js: a field the server did not touch goes through by
// itself, one both sides changed goes to the ConflictModal (Field | Yours | Server | Choice),
// whose labels are the customers page's (customers.form.<field>, else customers.fields.<field>).
import { canonical } from '../../offline/fingerprint'
import { FORM_FIELDS, buildPayload, customerToForm } from './customerValidation'

// The person's name: the backend recomputes full_name from it (for a company it is the business
// name, which the form edits as "Cognome / Ragione sociale").
export const NAME_FIELDS = Object.freeze(['first_name', 'middle_name', 'last_name'])
// Never sent in an edit: the backend rebuilds the address from the street fields.
export const DERIVED_FIELDS = Object.freeze(['address'])
// Every field an edit can carry, hence every row the conflict dialog can show.
export const EDIT_FIELDS = Object.freeze([...FORM_FIELDS, 'full_name'])

// The value as the server has it: null stays null (a birth_date never set), '' stays ''. The
// undo sends it back as it was: '' for a date would be refused (400).
const rawValue = (customer, field) => (customer?.[field] === undefined ? null : customer[field])

// The changes of a form against the customer as it was when the form opened:
//   { changes: { field: new value }, base: { field: value at the start } }
// Both sides go through the same normalization (buildPayload of the form of the record), so a
// field the user did not touch never becomes a change because the record stores it in another
// shape (a lower-case province, an empty street type shown as "Via"). The starting values are
// the record's own: they are what the server still has if nobody changed them meanwhile.
export function customerChanges(original, payload) {
  const before = buildPayload(customerToForm(original))
  const changes = {}
  for (const field of EDIT_FIELDS) {
    if (DERIVED_FIELDS.includes(field) || !(field in payload)) continue
    if (canonical(payload[field]) !== canonical(before[field])) changes[field] = payload[field]
  }
  // full_name follows the names: sent only with a change of them
  if ('full_name' in changes && !NAME_FIELDS.some((field) => field in changes)) delete changes.full_name
  const base = Object.fromEntries(Object.keys(changes).map((field) => [field, rawValue(original, field)]))
  return { changes, base }
}

// One cell: { changes: { field }, base: { field } }, nothing when the value is the same.
export function fieldChange(customer, field, value) {
  if (canonical(value) === canonical(customer?.[field])) return { changes: {}, base: {} }
  return { changes: { [field]: value }, base: { [field]: rawValue(customer, field) } }
}

const WAITING = new Set(['pending', 'sending', 'blocked', 'paused'])

// The operations of the outbox on customers, by what the list shows of them:
//   byCustomer: Map id -> { state: 'pending' | 'conflict' | 'failed', opId, item, changes }
//     the last operation still to settle of each customer, and the changes still waiting
//     (shown in the row until the server has them);
//   creations: the new customers still to send ({ opId, state, item, fields }).
export function outboxCustomers(items) {
  const byCustomer = new Map()
  const creations = []
  for (const item of items || []) {
    const state = item.displayState || item.state
    if (state === 'done') continue
    const kind = WAITING.has(state) ? 'pending' : state === 'conflict' ? 'conflict' : 'failed'
    if (item.type === 'customer.create') {
      creations.push({ opId: item.id, state: kind, item, fields: item.request?.body || {} })
      continue
    }
    if (item.type !== 'customer.update') continue
    const id = Number(String(item.resource || '').match(/^customer:(\d+)$/)?.[1])
    if (!id) continue
    const previous = byCustomer.get(id)
    const changes = kind === 'pending' ? { ...(previous?.changes || {}), ...(item.request?.body || {}) } : (previous?.changes || {})
    // a conflict or a refusal outranks what is still waiting behind it
    const shown = previous && previous.state !== 'pending' ? previous : { state: kind, opId: item.id, item }
    byCustomer.set(id, { ...shown, changes })
  }
  return { byCustomer, creations }
}

// The row of a customer with the changes still waiting applied (in memory only).
export function withPendingChanges(customer, entry) {
  if (!entry || Object.keys(entry.changes || {}).length === 0) return customer
  return { ...customer, ...entry.changes }
}
