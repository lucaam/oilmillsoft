// The queue board as data: which lane a partita is in,
// its one primary action, the moves of its "⋯" menu, the capacity, the preview of "Avanza…"
// and the optimistic state of the operations still waiting on this device. Pure functions:
// no React, no requests (tested in __tests__/queueModel.test.js).
//
// The moves always come from the server: `allowed_transitions` of the ticket, or, for a state
// still waiting in the outbox, GET /queue-tickets/transitions/ (services.queue.TRANSITIONS).
// There is no transition map in the client.

import { millToday } from '../../lib/format'

export const LANES = Object.freeze(['queued', 'milling', 'completed', 'collected'])

// registered and accepted are not produced by today's enqueue paths, but the model allows them:
// they wait in the first lane with a "to confirm" badge
const LANE_OF = Object.freeze({
  registered: 'queued',
  accepted: 'queued',
  queued: 'queued',
  milling: 'milling',
  completed: 'completed',
  collected: 'collected',
})

export const laneOf = (status) => LANE_OF[status] ?? 'queued'
export const needsConfirmation = (status) => status === 'registered' || status === 'accepted'

// The move of the big button, per state (null: no primary action, the collected lane).
const PRIMARY = Object.freeze({
  registered: 'queued',
  accepted: 'queued',
  queued: 'milling',
  milling: 'completed',
  completed: 'collected',
  collected: null,
})

// One primary action per card: the lane's move, when the server allows it now.
export function primaryMove(ticket) {
  const move = PRIMARY[ticket?.status] ?? null
  return move && (ticket.allowed_transitions || []).includes(move) ? move : null
}

// The other moves the server allows: they go in the "⋯" menu (never a second big button).
export function menuMoves(ticket) {
  const primary = primaryMove(ticket)
  return (ticket?.allowed_transitions || []).filter((move) => move !== primary)
}

// A partita can leave the queue only before milling (services.queue.REMOVABLE); the transitions
// endpoint says which states, the default is the server's rule of today.
export function isRemovable(ticket, removable = null) {
  const states = Array.isArray(removable) ? removable : ['registered', 'accepted', 'queued']
  return states.includes(ticket?.status)
}

const byPosition = (a, b) => (a.position ?? 0) - (b.position ?? 0) || (a.queue_number ?? 0) - (b.queue_number ?? 0)
// the milling that has run the longest first (as services.queue.advance), then the position
const byStart = (a, b) => String(a.batch?.started_at || '9').localeCompare(String(b.batch?.started_at || '9')) || byPosition(a, b)
// the last picked up or completed first
const byLatest = (a, b) => String(b.updated_at || '').localeCompare(String(a.updated_at || '')) || byPosition(a, b)

const SORTERS = Object.freeze({ queued: byPosition, milling: byStart, completed: byLatest, collected: byLatest })

// { queued: [...], milling: [...], completed: [...], collected: [...] }, each in its order.
export function groupByLane(tickets) {
  const lanes = Object.fromEntries(LANES.map((lane) => [lane, []]))
  for (const ticket of tickets || []) lanes[laneOf(ticket.status)].push(ticket)
  for (const lane of LANES) lanes[lane].sort(SORTERS[lane])
  return lanes
}

// { used, total, full }: the partite milling against the configured capacity (insights'
// queue_snapshot.milling_capacity). Unknown capacity: never "full" here, the server decides.
// The capacity may come as a number or as a decimal string ("2"): both are read.
const capacityNumber = (capacity) => {
  if (capacity === null || capacity === undefined || capacity === '') return null
  const number = Number(String(capacity).trim())
  return Number.isInteger(number) && number > 0 ? number : null
}

export function capacityOf(tickets, capacity) {
  const used = (tickets || []).filter((ticket) => ticket.status === 'milling').length
  const total = capacityNumber(capacity)
  return { used, total, full: total !== null && used >= total }
}

// A processing line as the operator reads it: "L1 · Linea 1", the code alone when the name repeats it
export const lineLabel = (line) => (line.name && line.name !== line.code ? `${line.code} · ${line.name}` : line.code)

// Whether a booked partita mills on its booking's line, as services.queue._line: only while that line
// is among the active `lines` (one switched off since mills as without a booking). Without the line
// in the payload or without the active lines, the booking is taken as kept.
export function keepsBookingLine(ticket, lines) {
  if (!ticket?.booking) return false
  const lineId = ticket.booking.line_id
  return lineId == null || !lines?.length || lines.some((line) => line.id === lineId)
}

// What "Avanza…" will do, as services.queue.advance does it: complete the milling that has run
// the longest, then start as many queued partite (by position) as the free slots allow.
// `tickets` must be the SERVER's state (never the optimistic one of this device's operations):
// the preview names what the server will complete. Unknown capacity (insights unavailable):
// `started` is [] and `startsUnknown` says that queued partite may start, never "only one".
export function advancePreview(tickets, capacity) {
  const real = (tickets || []).filter((ticket) => !ticket.provisional)
  const milling = real.filter((ticket) => ticket.status === 'milling').sort(byStart)
  const completed = milling[0] ?? null
  const queued = real.filter((ticket) => ticket.status === 'queued').sort(byPosition)
  const total = capacityNumber(capacity)
  if (total === null) {
    return { completed, started: [], startsUnknown: queued.length > 0 }
  }
  const running = milling.length - (completed ? 1 : 0)
  const free = Math.max(total - running, 0)
  return { completed, started: queued.slice(0, free), startsUnknown: false }
}

const DAY_MS = 24 * 60 * 60 * 1000

// The milling deadline of a partita still to mill: 'overdue' | 'today' | 'soon' (tomorrow) |
// 'later' | null (no deadline, or already milled).
export function dueState(ticket, now = new Date()) {
  if (!ticket?.milling_due_date || !['registered', 'accepted', 'queued'].includes(ticket.status)) return null
  const due = new Date(ticket.milling_due_date)
  if (Number.isNaN(due.getTime())) return null
  if (due.getTime() <= now.getTime()) return 'overdue'
  if (millToday(due) === millToday(now)) return 'today'
  if (millToday(due) === millToday(new Date(now.getTime() + DAY_MS))) return 'soon'
  return 'later'
}

// Minutes since the milling started (null without a start).
export function millingMinutes(ticket, now = new Date()) {
  const started = ticket?.batch?.started_at ? new Date(ticket.batch.started_at) : null
  if (!started || Number.isNaN(started.getTime())) return null
  return Math.max(0, Math.floor((now.getTime() - started.getTime()) / 60000))
}

const normalize = (text) => String(text ?? '')
  .normalize('NFD')
  .replace(/[\u0300-\u036f]/g, '')
  .toLowerCase()
  .trim()

// The board's search: number (#12 or 12), customer code or name, every word; an own partita (no
// customer) by `ownLabel` ("Conto proprio").
export function matchesSearch(ticket, query, ownLabel = '') {
  const words = normalize(query).replace(/#/g, ' ').split(/\s+/).filter(Boolean)
  if (words.length === 0) return true
  const haystack = normalize([
    ticket.queue_number != null ? `#${ticket.queue_number} ${ticket.queue_number}` : '',
    ticket.customer?.customer_number,
    ticket.customer?.full_name,
    ticket.customer?.masked,
    ticket.account === 'own' ? ownLabel : '',
  ].join(' '))
  return words.every((word) => haystack.includes(word))
}

const DONE = new Set(['done'])
const ticketIdOf = (item) => String(item?.resource || '').match(/^ticket:(\d+)$/)?.[1] ?? null

// The operations of this device still to answer, per ticket id: { 12: [item, ...] } (oldest
// first, as the outbox lists them).
export function pendingByTicket(items) {
  const byTicket = {}
  for (const item of items || []) {
    if (DONE.has(item.state)) continue
    const id = ticketIdOf(item)
    if (!id) continue
    ;(byTicket[id] ||= []).push(item)
  }
  return byTicket
}

const WAITING = new Set(['pending', 'sending', 'blocked', 'paused'])
// answered by the server, its next read of the queue not back yet: applied without a badge
export const SETTLED = 'settled'
const displayed = (item) => item.displayState || item.state

// A ticket as it will be once this device's operations are sent: the status of the last
// transition still waiting (its moves from the transitions map), the oil of a completion or a
// correction waiting, and `sync`: { state: 'pending' | 'conflict' | 'failed', opId, item }.
// A conflict or a refusal keeps the server's state (the operation was not applied). An operation
// already answered (SETTLED) is applied too, without `sync`, until the server's next read is back.
export function applyPending(ticket, items, transitions = null) {
  if (!items || items.length === 0) return ticket
  let status = ticket.status
  let pendingOil = null
  let sync = null
  let settled = false
  for (const item of items) {
    const state = displayed(item)
    if (state === 'conflict' || state === 'failed' || state === 'expired') {
      sync = { state: state === 'conflict' ? 'conflict' : 'failed', opId: item.id, item }
      continue
    }
    const body = item.request?.body || {}
    if (state === SETTLED) {
      // the server has it, its oil too: only the state it gave
      settled = true
      if (item.type === 'queue.set_status' && body.status) status = body.status
      continue
    }
    if (!WAITING.has(state)) continue
    if (!sync || sync.state === 'pending') sync = { state: 'pending', opId: item.id, item }
    if (item.type === 'queue.set_status' && body.status) status = body.status
    const oil = body.oil_kg != null ? { unit: 'kg', value: body.oil_kg } : body.oil_liters != null ? { unit: 'l', value: body.oil_liters } : null
    if (oil && (item.type === 'batch.record_oil' || body.status === 'completed')) pendingOil = oil
  }
  if (!sync && !settled) return ticket
  if (!sync) {
    const moved = status !== ticket.status
    return moved ? { ...ticket, status, allowed_transitions: transitions?.[status] ? [...transitions[status]] : [], pendingOil } : ticket
  }
  const moved = status !== ticket.status
  const allowed = moved ? (transitions?.[status] ? [...transitions[status]] : []) : ticket.allowed_transitions
  return { ...ticket, status, allowed_transitions: allowed, pendingOil, sync }
}

// Partite being enqueued on this device (resource `enqueue:customer:<id>`): provisional cards
// in the first lane, "#—" until the server gives them a number.
export function provisionalTickets(items) {
  return (items || [])
    .filter((item) => !DONE.has(item.state) && String(item.resource || '').startsWith('enqueue:customer:'))
    .map((item) => {
      const state = displayed(item)
      return {
        id: `op:${item.id}`,
        provisional: true,
        queue_number: null,
        status: 'queued',
        position: Number.MAX_SAFE_INTEGER,
        allowed_transitions: [],
        olives_kg: item.request?.body?.olives_kg ?? null,
        customer: { id: item.request?.body?.customer_id ?? null, customer_number: item.label?.params?.customer ?? null },
        sync: { state: state === 'conflict' ? 'conflict' : ['failed', 'expired'].includes(state) ? 'failed' : 'pending', opId: item.id, item },
      }
    })
}

// The customers with an enqueue still waiting: their suggestions are hidden meanwhile.
export function customersBeingEnqueued(items) {
  return new Set((items || [])
    .filter((item) => !DONE.has(item.state) && !['failed', 'expired'].includes(displayed(item)) && String(item.resource || '').startsWith('enqueue:customer:'))
    .map((item) => Number(item.request?.body?.customer_id))
    .filter(Number.isFinite))
}

// One suggestion per (customer, provenance group): the key the page dismisses it by.
export const suggestionKey = (suggestion) => `${suggestion.customer_id}:${JSON.stringify(suggestion.group ?? null)}`

// Kilos and litres to the API as decimal strings (never floats): "52,4" -> "52.4".
export const decimalText = (value) => String(value ?? '').trim().replace(',', '.')
export const isDecimalText = (value) => /^\d+(\.\d+)?$/.test(decimalText(value))
