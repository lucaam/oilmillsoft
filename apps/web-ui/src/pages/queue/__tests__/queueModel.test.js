import { describe, expect, it } from 'vitest'
import {
  LANES,
  advancePreview,
  applyPending,
  capacityOf,
  customersBeingEnqueued,
  decimalText,
  dueState,
  groupByLane,
  isDecimalText,
  isRemovable,
  keepsBookingLine,
  laneOf,
  matchesSearch,
  menuMoves,
  millingMinutes,
  pendingByTicket,
  primaryMove,
  provisionalTickets,
  suggestionKey,
} from '../queueModel'

// The server's map (GET /queue-tickets/transitions/, services.queue.TRANSITIONS): the tests use
// it as the API sends it; the module itself has no copy of it.
const TRANSITIONS = {
  registered: ['accepted', 'queued'],
  accepted: ['registered', 'queued'],
  queued: ['milling'],
  milling: ['queued', 'completed'],
  completed: ['milling', 'collected'],
  collected: ['completed'],
}
const ticket = (id, status, extra = {}) => ({ id, queue_number: id, position: id, status, allowed_transitions: TRANSITIONS[status], olives_kg: '100.00', customer: { id: id + 100, customer_number: `C00${id}`, full_name: `Cliente ${id}` }, ...extra })

describe('lanes and actions', () => {
  it('puts every state in one of the four lanes, the unconfirmed ones in the first', () => {
    expect(LANES).toEqual(['queued', 'milling', 'completed', 'collected'])
    expect(['registered', 'accepted', 'queued', 'milling', 'completed', 'collected'].map(laneOf))
      .toEqual(['queued', 'queued', 'queued', 'milling', 'completed', 'collected'])
  })

  it('gives each card at most one primary move, the others go in the menu, together the server\'s moves', () => {
    const expected = {
      registered: ['queued', ['accepted']],
      accepted: ['queued', ['registered']],
      queued: ['milling', []],
      milling: ['completed', ['queued']],
      completed: ['collected', ['milling']],
      collected: [null, ['completed']],
    }
    for (const [status, [primary, menu]] of Object.entries(expected)) {
      const item = ticket(1, status)
      expect(primaryMove(item), status).toBe(primary)
      expect(menuMoves(item), status).toEqual(menu)
      expect([primary, ...menu].filter(Boolean).sort(), status).toEqual([...TRANSITIONS[status]].sort())
    }
  })

  it('offers no move the server does not allow (a collected partita with its oil delivered)', () => {
    const delivered = ticket(1, 'collected', { allowed_transitions: [] })
    expect(primaryMove(delivered)).toBeNull()
    expect(menuMoves(delivered)).toEqual([])
    expect(primaryMove(ticket(2, 'queued', { allowed_transitions: [] }))).toBeNull()
  })

  it('removes only before milling', () => {
    expect(['registered', 'accepted', 'queued', 'milling', 'completed'].map((status) => isRemovable(ticket(1, status))))
      .toEqual([true, true, true, false, false])
    expect(isRemovable(ticket(1, 'queued'), ['registered'])).toBe(false)
  })
})

describe('order, capacity, advance', () => {
  const board = [
    ticket(3, 'queued', { position: 9 }),
    ticket(4, 'queued', { position: 2 }),
    ticket(5, 'milling', { batch: { started_at: '2026-11-13T09:30:00+01:00' } }),
    ticket(6, 'milling', { batch: { started_at: '2026-11-13T08:10:00+01:00' } }),
    ticket(7, 'completed', { updated_at: '2026-11-13T08:00:00+01:00' }),
    ticket(8, 'completed', { updated_at: '2026-11-13T10:00:00+01:00' }),
    ticket(9, 'collected'),
  ]

  it('orders the queue by position, the milling by start, the ready ones latest first', () => {
    const lanes = groupByLane(board)
    expect(lanes.queued.map((item) => item.id)).toEqual([4, 3])
    expect(lanes.milling.map((item) => item.id)).toEqual([6, 5])
    expect(lanes.completed.map((item) => item.id)).toEqual([8, 7])
    expect(lanes.collected.map((item) => item.id)).toEqual([9])
  })

  it('counts the partite milling against the capacity, never "full" when it is unknown', () => {
    expect(capacityOf(board, 2)).toEqual({ used: 2, total: 2, full: true })
    expect(capacityOf(board, 3)).toEqual({ used: 2, total: 3, full: false })
    expect(capacityOf(board, undefined)).toEqual({ used: 2, total: null, full: false })
    // the insights may send it as a decimal string
    expect(capacityOf(board, '3')).toEqual({ used: 2, total: 3, full: false })
    expect(capacityOf(board, '2.5')).toEqual({ used: 2, total: null, full: false })
    expect(advancePreview(board, '3').started.map((item) => item.id)).toEqual([4, 3])
  })

  it('previews "Avanza…" as the server runs it: the longest milling completes, the free slots start by position', () => {
    expect(advancePreview(board, 2)).toEqual({ completed: board[3], started: [board[1]], startsUnknown: false })
    expect(advancePreview(board, 3).started.map((item) => item.id)).toEqual([4, 3])
    expect(advancePreview(board, 1).started).toEqual([])
    expect(advancePreview([ticket(1, 'queued')], 1)).toEqual({ completed: null, started: [expect.objectContaining({ id: 1 })], startsUnknown: false })
  })

  it('never assumes a capacity of 1 when it is unknown, and leaves provisional cards out', () => {
    const unknown = advancePreview(board, null)
    expect(unknown.completed).toBe(board[3])
    expect(unknown.started).toEqual([])
    expect(unknown.startsUnknown).toBe(true)
    expect(advancePreview([ticket(5, 'milling')], undefined).startsUnknown).toBe(false)
    const provisional = { ...ticket('op:x', 'queued'), provisional: true }
    expect(advancePreview([provisional], 2).started).toEqual([])
  })
})

describe('the line of a booked partita', () => {
  const LINES = [{ id: 1, code: 'L1' }, { id: 2, code: 'L2' }]
  const booked = (lineId) => ticket(3, 'queued', { booking: { id: 9, code: 'PR-9', slot_starts_at: '2026-11-19T10:00:00+01:00', ...(lineId === undefined ? {} : { line_id: lineId }) } })

  it('keeps the booking\'s line only while it is active: one switched off mills as without a booking', () => {
    expect(keepsBookingLine(booked(2), LINES)).toBe(true)
    expect(keepsBookingLine(booked(7), LINES)).toBe(false)
    expect(keepsBookingLine(ticket(3, 'queued'), LINES)).toBe(false)
  })

  it('takes the booking as kept without its line (an older payload) or without the active lines', () => {
    expect(keepsBookingLine(booked(undefined), LINES)).toBe(true)
    expect(keepsBookingLine(booked(null), LINES)).toBe(true)
    expect(keepsBookingLine(booked(7), [])).toBe(true)
  })
})

describe('deadlines, times, search', () => {
  const now = new Date('2026-11-13T10:00:00+01:00')

  it('says when a partita still to mill is overdue, due today, tomorrow or later (mill time zone)', () => {
    const due = (iso, status = 'queued') => dueState(ticket(1, status, { milling_due_date: iso }), now)
    expect(due('2026-11-13T09:00:00+01:00')).toBe('overdue')
    expect(due('2026-11-13T23:30:00+01:00')).toBe('today')
    expect(due('2026-11-14T08:00:00+01:00')).toBe('soon')
    expect(due('2026-11-20T08:00:00+01:00')).toBe('later')
    expect(due('2026-11-13T09:00:00+01:00', 'milling')).toBeNull() // milled: no deadline badge
    expect(dueState(ticket(1, 'queued'), now)).toBeNull()
  })

  it('counts the minutes of milling from the batch start', () => {
    expect(millingMinutes(ticket(1, 'milling', { batch: { started_at: '2026-11-13T09:18:00+01:00' } }), now)).toBe(42)
    expect(millingMinutes(ticket(1, 'milling', { batch: null }), now)).toBeNull()
  })

  it('finds a card by number, code or name (accents and case ignored), every word', () => {
    const item = ticket(12, 'queued', { customer: { customer_number: 'C0005', full_name: 'Zoë Ünal' } })
    expect(matchesSearch(item, '#12')).toBe(true)
    expect(matchesSearch(item, 'c0005')).toBe(true)
    expect(matchesSearch(item, 'zoe unal')).toBe(true)
    expect(matchesSearch(item, 'zoe rossi')).toBe(false)
    expect(matchesSearch({ ...item, customer: { customer_number: 'C0005', masked: 'Z*** Ü***' } }, 'z***')).toBe(true)
  })

  it('sends kilos and litres as decimal strings', () => {
    expect(decimalText(' 52,4 ')).toBe('52.4')
    expect(isDecimalText('52.4')).toBe(true)
    expect(isDecimalText('-1')).toBe(false)
    expect(isDecimalText('1e3')).toBe(false)
    expect(suggestionKey({ customer_id: 3, group: { is_organic: true } })).toBe('3:{"is_organic":true}')
  })
})

describe('operations waiting on this device', () => {
  const op = (id, type, body, state = 'pending', extra = {}) => ({
    id, type, state, displayState: state, resource: extra.resource ?? 'ticket:5', request: { body }, label: { params: { customer: 'C0036' } }, ...extra,
  })

  it('groups the open operations by ticket, leaving out the answered ones', () => {
    const grouped = pendingByTicket([
      op('a', 'queue.set_status', { status: 'milling' }),
      op('b', 'queue.set_status', { status: 'completed' }, 'done'),
      op('c', 'queue.enqueue_manual', {}, 'pending', { resource: 'enqueue:customer:9' }),
    ])
    expect(Object.keys(grouped)).toEqual(['5'])
    expect(grouped[5].map((item) => item.id)).toEqual(['a'])
  })

  it('shows the state a waiting transition will give, with the moves of that state', () => {
    const queued = ticket(5, 'queued')
    const shown = applyPending(queued, [op('a', 'queue.set_status', { status: 'milling', expect_status: 'queued' })], TRANSITIONS)
    expect(shown).toMatchObject({ status: 'milling', allowed_transitions: ['queued', 'completed'], sync: { state: 'pending', opId: 'a' } })
    // without the map: no further move until it is sent
    expect(applyPending(queued, [op('a', 'queue.set_status', { status: 'milling' })], null).allowed_transitions).toEqual([])
    expect(applyPending(queued, [], TRANSITIONS)).toBe(queued)
  })

  it('shows a move already answered (settled) in its new state with its moves, and no waiting badge', () => {
    const queued = ticket(5, 'queued')
    const shown = applyPending(queued, [op('a', 'queue.set_status', { status: 'milling', expect_status: 'queued' }, 'settled')], TRANSITIONS)
    expect(shown).toMatchObject({ status: 'milling', allowed_transitions: ['queued', 'completed'] })
    expect(shown.sync).toBeUndefined()
    // a settled move and a newer one still waiting: the waiting one gives the badge
    const both = applyPending(queued, [op('a', 'queue.set_status', { status: 'milling' }, 'settled'), op('b', 'queue.set_status', { status: 'completed' })], TRANSITIONS)
    expect(both).toMatchObject({ status: 'completed', sync: { state: 'pending', opId: 'b' } })
  })

  it('keeps the server state of a conflict or a refusal, and carries the oil still waiting', () => {
    const milling = ticket(5, 'milling', { batch: { id: 41, version: 3 } })
    const conflict = applyPending(milling, [op('a', 'queue.set_status', { status: 'completed' }, 'conflict')], TRANSITIONS)
    expect(conflict).toMatchObject({ status: 'milling', sync: { state: 'conflict', opId: 'a' } })
    const failed = applyPending(milling, [op('a', 'queue.set_status', { status: 'completed' }, 'failed')], TRANSITIONS)
    expect(failed.sync.state).toBe('failed')
    const withOil = applyPending(milling, [op('a', 'queue.set_status', { status: 'completed', oil_kg: '48.00' })], TRANSITIONS)
    expect(withOil).toMatchObject({ status: 'completed', pendingOil: { unit: 'kg', value: '48.00' } })
    const correction = applyPending(ticket(5, 'completed'), [op('b', 'batch.record_oil', { oil_liters: '50.10' }, 'blocked')], TRANSITIONS)
    expect(correction).toMatchObject({ status: 'completed', pendingOil: { unit: 'l', value: '50.10' }, sync: { state: 'pending' } })
  })

  it('shows the enqueues still waiting as provisional cards, and hides their suggestions', () => {
    const items = [
      op('c', 'queue.enqueue_manual', { customer_id: 9, olives_kg: '120' }, 'pending', { resource: 'enqueue:customer:9' }),
      op('d', 'queue.enqueue_weighings', { customer_id: 10, weighing_ids: [1] }, 'failed', { resource: 'enqueue:customer:10' }),
      op('e', 'queue.enqueue_weighings', { customer_id: 11, weighing_ids: [2] }, 'done', { resource: 'enqueue:customer:11' }),
    ]
    const cards = provisionalTickets(items)
    expect(cards.map((card) => [card.id, card.queue_number, card.status, card.sync.state])).toEqual([
      ['op:c', null, 'queued', 'pending'],
      ['op:d', null, 'queued', 'failed'],
    ])
    expect(cards[0]).toMatchObject({ provisional: true, olives_kg: '120', customer: { id: 9, customer_number: 'C0036' }, allowed_transitions: [] })
    expect([...customersBeingEnqueued(items)]).toEqual([9])
  })
})
