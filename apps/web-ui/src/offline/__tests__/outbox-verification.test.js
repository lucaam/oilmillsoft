// Fixes of the verification of the WP3 review fixes (MEDIO 1-4, BASSO 5-7).
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ApiError, NetworkError, OfflineError, describeError } from '../../lib/api'
import { memoryStore } from '../db'
import { uuidv4 } from '../ids'
import { isBrowserOffline, resetNetworkForTests } from '../network'
import { autoResolve, createSubmit } from '../operations'
import { project } from '../projections'
import { OCCURRED_AT_MARGIN_MS, OCCURRED_AT_WINDOW_MS, TTL_MS, classify, createOutbox } from '../outbox'

const START = Date.parse('2026-11-12T10:00:00+01:00')

// The fixtures are dated START and the outbox expires operations after 48 h: without a frozen
// clock they expired as soon as the real date moved past START + 48 h (a time bomb).
beforeEach(() => {
  vi.useFakeTimers({ now: START, toFake: ['Date'] })
})
afterEach(() => {
  vi.useRealTimers()
})
const forklift = { id: 3, role: 'forklift' }
const tablet = { id: 2, role: 'tablet' }
const ok = (data = {}, status = 200) => ({ status, data, headers: new Headers() })
const refusal = (status, data = {}) => new ApiError(data.detail || 'refused', status, data, new Headers())

function harness(respond, options = {}) {
  const calls = []
  const send = vi.fn(async (request) => {
    calls.push(request)
    return respond(request, calls.length)
  })
  const outbox = createOutbox({ send, store: memoryStore('id'), counter: memoryStore('key'), autoSchedule: false, isOffline: isBrowserOffline, autoResolve, ...options })
  return { outbox, submit: createSubmit(outbox), calls }
}

const operation = (overrides = {}) => ({
  id: uuidv4(),
  userId: 1,
  type: 'queue.set_status',
  resource: 'ticket:1',
  dependsOn: [],
  request: { method: 'POST', path: '/x/', body: {}, ifMatch: null },
  label: {},
  createdAt: START,
  expiresAt: START + TTL_MS,
  ...overrides,
})

describe('MEDIO 1: a done operation hands its version to the ones waiting on it', () => {
  it('assign answers version 4, validate fails on the network, then goes out with "4" even after the assign is gone', async () => {
    resetNetworkForTests({ browserOnline: false })
    let validateFails = true
    const { outbox, submit, calls } = harness((request) => {
      if (request.path.endsWith('/assign-customer/')) return ok({ id: 9, version: 4 })
      if (validateFails) throw new NetworkError('network')
      return ok({ id: 9, version: 5 })
    })
    const assign = await submit('weighing.assign_customer', { weighingId: 9, version: 3, customerId: 4 }, { user: forklift })
    const validate = await submit('weighing.validate', { weighingId: 9, version: 3 }, { user: forklift })
    resetNetworkForTests({ browserOnline: true })
    outbox.bindUser(forklift.id)
    await outbox.flush()
    expect(calls.map((call) => call.path)).toEqual(['/weighings/9/assign-customer/', '/weighings/9/validate/'])
    expect((await outbox.get(validate.opId)).request.ifMatch).toBe('4') // written in when the assign answered

    await outbox.remove(assign.opId) // the page, or the purge after 10 minutes
    validateFails = false
    await outbox.flush({ resetBackoff: true })
    expect(calls.at(-1)).toMatchObject({ path: '/weighings/9/validate/', ifMatch: '4' })
  })

  it('resolves the id of an offline creation into the validation, which no longer needs the creation to exist', async () => {
    resetNetworkForTests({ browserOnline: false })
    let validateFails = true
    const { outbox, submit, calls } = harness((request) => {
      if (request.path === '/weighings/manual/') return ok({ id: 77, version: 1, queue_ticket_id: 10 }, 201)
      if (validateFails) throw new NetworkError('network')
      return ok({ id: 77, version: 2 })
    })
    const created = await submit('weighing.create_manual', { fields: { customer_id: 3, gross_kg: '400' } }, { user: forklift })
    const validate = await submit('weighing.validate', { weighingOpId: created.opId }, { user: forklift })
    resetNetworkForTests({ browserOnline: true })
    outbox.bindUser(forklift.id)
    await outbox.flush()
    expect(await outbox.get(validate.opId)).toMatchObject({ dependsOn: [], request: { path: '/weighings/77/validate/', ifMatch: '1' } })
    await outbox.remove(created.opId)
    validateFails = false
    await outbox.flush({ resetBackoff: true })
    expect(calls.at(-1)).toMatchObject({ path: '/weighings/77/validate/', ifMatch: '1' })
    expect((await outbox.get(validate.opId)).state).toBe('done')
  })

  it("keeps the page's version only for an earlier operation that was discarded", async () => {
    resetNetworkForTests({ browserOnline: false })
    const { outbox, submit, calls } = harness(() => ok({ id: 9, version: 8 }))
    const assign = await submit('weighing.assign_customer', { weighingId: 9, version: 3, customerId: 4 }, { user: forklift })
    await submit('weighing.validate', { weighingId: 9, version: 3 }, { user: forklift })
    await outbox.discard(assign.opId)
    resetNetworkForTests({ browserOnline: true })
    outbox.bindUser(forklift.id)
    await outbox.flush()
    expect(calls.map((call) => call.ifMatch)).toEqual(['3'])
  })
})

describe('MEDIO 2: the oil correction always carries the batch version', () => {
  it('is ordered after the completion of its partita but chained only to earlier batch PATCHes', async () => {
    resetNetworkForTests({ browserOnline: false })
    let completionFails = true
    let patchFails = true
    let batchVersion = 10
    const { outbox, submit, calls } = harness((request) => {
      if (request.path.endsWith('/set-status/')) {
        if (completionFails) throw new NetworkError('timeout')
        return ok({ status: 'completed', ticket_id: 12, event_id: 5 }) // no batch version here
      }
      if (patchFails) {
        patchFails = false
        throw new NetworkError('timeout')
      }
      batchVersion += 1
      return ok({ id: 7, version: batchVersion })
    })
    await submit('queue.set_status', { ticketId: 12, status: 'completed', expectStatus: 'milling', oilLiters: '50.0' }, { user: tablet })
    resetNetworkForTests({ browserOnline: true })
    outbox.bindUser(tablet.id)
    await outbox.flush() // the completion was attempted: the liters cannot coalesce into it any more
    resetNetworkForTests({ browserOnline: false })
    const first = await submit('batch.record_oil', { ticketId: 12, batchId: 7, version: 2, oilLiters: '52.4' }, { user: tablet })
    expect((await outbox.get(first.opId)).request.ifMatch).toBe(2) // not a ref to the set-status

    completionFails = false
    resetNetworkForTests({ browserOnline: true })
    await outbox.flush({ resetBackoff: true }) // completion done, the PATCH times out (attempted)
    resetNetworkForTests({ browserOnline: false })
    const second = await submit('batch.record_oil', { ticketId: 12, batchId: 7, version: 2, oilLiters: '53.0' }, { user: tablet })
    expect(second.opId).not.toBe(first.opId)
    expect((await outbox.get(second.opId)).request.ifMatch).toBe(`{ref:${first.opId}.version|2}`)

    resetNetworkForTests({ browserOnline: true })
    await outbox.flush({ resetBackoff: true })
    expect(calls.map((call) => [call.method, call.path, call.ifMatch])).toEqual([
      ['POST', '/queue-tickets/12/set-status/', null],
      ['POST', '/queue-tickets/12/set-status/', null], // the completion first: per-ticket order
      ['PATCH', '/milling-batches/7/', 2],
      ['PATCH', '/milling-batches/7/', 2], // the same key again
      ['PATCH', '/milling-batches/7/', '11'], // the version the first PATCH left
    ])
    expect(calls.filter((call) => call.method === 'PATCH').every((call) => call.ifMatch !== null && call.ifMatch !== undefined)).toBe(true)
  })
})

describe('MEDIO 3: the suggestion\'s weighings', () => {
  it('are kept in the projection, and their absence is refused with a clear message', async () => {
    const [suggestion] = project('suggestions', [{ customer_id: 1, customer_number: 'C0001', full_name: 'Mario Rossi', weighing_id: 3, weighing_ids: [3, 4] }])
    expect(suggestion.weighing_ids).toEqual([3, 4])
    const { submit, calls } = harness(() => ok({}))
    const error = await submit('queue.enqueue_weighings', { customerId: 1, weighingId: 3 }, { user: tablet }).catch((caught) => caught)
    expect(error).toBeInstanceOf(OfflineError)
    expect(describeError(error, 'Accodamento non riuscito')).toBe('Accodamento non riuscito (il suggerimento non elenca le pesate da accodare: ricarica i suggerimenti)')
    await expect(submit('queue.enqueue_weighings', { customerId: 1, weighingIds: ['3'] }, { user: tablet })).rejects.toMatchObject({ reason: 'missing_weighing_ids' })
    expect(calls).toEqual([])
  })
})

describe('MEDIO 4: the order is the sequence, whatever the clock does', () => {
  it('keeps the place of an operation sent again with a new key (replace) or the same one (retry)', async () => {
    const { outbox } = harness(() => ok({}))
    const items = []
    for (let n = 0; n < 3; n += 1) items.push(await outbox.add(operation({ resource: 'ticket:1', request: { method: 'POST', path: `/x/${n}/`, body: {}, ifMatch: null } })))
    await outbox.setItem(items[0].id, { state: 'failed', retriable: true, lastError: { code: 'capacity_full' } })
    await outbox.setItem(items[1].id, { state: 'failed', retriable: true, lastError: { code: 'network' } })
    const replaced = await outbox.replace(items[0].id)
    const retried = await outbox.retry(items[1].id)
    expect(replaced.seq).toBe(items[0].seq)
    expect(retried.seq).toBe(items[1].seq)
    expect((await outbox.all()).map((item) => item.request.path)).toEqual(['/x/0/', '/x/1/', '/x/2/'])
  })

  it('does not reorder anything when the clock jumps back', async () => {
    let now = START
    const { outbox, calls } = harness(() => ok({}), { now: () => now })
    outbox.bindUser(1)
    const first = await outbox.add(operation({ createdAt: now, request: { method: 'POST', path: '/first/', body: {}, ifMatch: null } }))
    now -= 60 * 60 * 1000 // the tablet's clock goes back an hour
    const second = await outbox.add(operation({ createdAt: now, request: { method: 'POST', path: '/second/', body: {}, ifMatch: null } }))
    expect(second.createdAt).toBeLessThan(first.createdAt)
    expect((await outbox.all()).map((item) => item.id)).toEqual([first.id, second.id])
    await outbox.flush()
    expect(calls.map((call) => call.path)).toEqual(['/first/', '/second/'])
  })
})

describe('BASSO 5: the server checks the outbox user', () => {
  it('pauses on 409 outbox_user_mismatch and re-reads the session: neither a conflict nor a failure', async () => {
    expect(classify({ status: 409, data: { code: 'outbox_user_mismatch' } }).state).toBe('mismatch')
    const onSessionLost = vi.fn()
    const { outbox, calls } = harness(() => { throw refusal(409, { code: 'outbox_user_mismatch' }) }, { onSessionLost })
    outbox.bindUser(1)
    const item = await outbox.add(operation())
    await outbox.flush()
    expect(calls[0].userId).toBe(1) // sent as X-Outbox-User by the runtime
    expect(onSessionLost).toHaveBeenCalledTimes(1)
    expect(await outbox.get(item.id)).toMatchObject({ state: 'pending', attempts: 0, lastError: { code: 'outbox_user_mismatch' } })
    expect(await outbox.summary()).toMatchObject({ conflicts: 0, failed: 0, paused: true })
  })
})

describe('BASSO 7: expiry from the time of the fact', () => {
  it('counts from an older occurred_at, and a new attempt does not restart it', async () => {
    vi.useFakeTimers({ now: START, toFake: ['Date'] })
    try {
      const { outbox, submit } = harness(() => { throw refusal(409, { code: 'capacity_full' }) })
      resetNetworkForTests({ browserOnline: false })
      const sixHoursAgo = new Date(START - 6 * 60 * 60 * 1000).toISOString() // typed in later
      const result = await submit('queue.set_status', { ticketId: 1, status: 'milling', occurredAt: sixHoursAgo }, { user: tablet })
      const item = await outbox.get(result.opId)
      expect(item.createdAt).toBe(START)
      expect(item.expiresAt).toBe(Date.parse(sixHoursAgo) + OCCURRED_AT_WINDOW_MS - OCCURRED_AT_MARGIN_MS)
      vi.setSystemTime(START + 5 * 60 * 60 * 1000)
      const replaced = await outbox.replace(result.opId)
      expect(replaced.expiresAt).toBe(item.expiresAt)
    } finally {
      vi.useRealTimers()
    }
  })
})
