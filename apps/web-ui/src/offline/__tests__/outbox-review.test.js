// Fixes of the wave B review of WP3 (ALTO 1-3, BASSO 7-9) and the WP1 contract changes.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ApiError, NetworkError } from '../../lib/api'
import { memoryStore } from '../db'
import { uuidv4 } from '../ids'
import { createLease } from '../lease'
import {
  MAX_ATTEMPTS,
  OCCURRED_AT_MARGIN_MS,
  OCCURRED_AT_WINDOW_MS,
  PERSONAL_TTL_MS,
  TTL_MS,
  classify,
  createOutbox,
  expiryFor,
} from '../outbox'

const START = Date.parse('2026-11-12T10:00:00+01:00')

// The fixtures are dated START and the outbox expires operations after 48 h: without a frozen
// clock they expired as soon as the real date moved past START + 48 h (a time bomb).
beforeEach(() => {
  vi.useFakeTimers({ now: START, toFake: ['Date'] })
})
const HOUR = 60 * 60 * 1000
const ok = (data = {}, status = 200, headers = {}) => ({ status, data, headers: new Headers(headers) })
const refusal = (status, data = {}, headers = {}) => new ApiError(data.detail || 'refused', status, data, new Headers(headers))

// Tabs of one device: what one posts, the others receive (never the sender).
function signalHub() {
  const tabs = []
  return () => {
    const listeners = new Set()
    const tab = {
      post: (type) => tabs.filter((other) => other !== tab).forEach((other) => other.deliver(type)),
      subscribe: (listener) => {
        listeners.add(listener)
        return () => listeners.delete(listener)
      },
      deliver: (type) => listeners.forEach((listener) => listener(type)),
      close: () => listeners.clear(),
    }
    tabs.push(tab)
    return tab
  }
}

function operation(overrides = {}) {
  return {
    id: uuidv4(),
    userId: 1,
    type: 'queue.set_status',
    resource: 'ticket:1',
    dependsOn: [],
    request: { method: 'POST', path: '/queue-tickets/1/set-status/', body: { status: 'milling' }, ifMatch: null },
    label: { key: 'offline.ops.set_status', params: { number: 1, status: 'milling' } },
    personal: false,
    createdAt: START,
    queuedAt: '2026-11-12T10:00:00.000+01:00',
    expiresAt: START + TTL_MS,
    ...overrides,
  }
}

afterEach(() => {
  vi.useRealTimers()
})

describe('ALTO 1: never send one user\'s operations under another user\'s session', () => {
  it('checks the session before every round and sends nothing when it is somebody else\'s', async () => {
    const send = vi.fn(async () => ok({}))
    const onSessionLost = vi.fn()
    const verifySession = vi.fn(async () => 'invalid')
    const outbox = createOutbox({ send, store: memoryStore('id'), autoSchedule: false, verifySession, onSessionLost })
    outbox.bindUser(1)
    await outbox.flush()
    expect(verifySession).not.toHaveBeenCalled() // nothing to send, nothing to ask

    const item = await outbox.add(operation())
    await outbox.flush()
    expect(verifySession).toHaveBeenCalledWith(1)
    expect(send).not.toHaveBeenCalled()
    expect(onSessionLost).toHaveBeenCalledTimes(1)
    expect((await outbox.list()).find((entry) => entry.id === item.id).displayState).toBe('paused')

    verifySession.mockResolvedValue('unknown') // the check itself failed: wait, never guess
    outbox.setPaused(false)
    await outbox.flush()
    expect(send).not.toHaveBeenCalled()

    verifySession.mockResolvedValue('valid')
    await outbox.flush()
    expect(send).toHaveBeenCalledTimes(1)
  })

  it('tells the other tabs which user it bound; a tab bound to another user stops and re-reads the session', async () => {
    const newSignal = signalHub()
    const store = memoryStore('id')
    const sendA = vi.fn(async () => ok({}))
    const lostA = vi.fn()
    const tabA = createOutbox({ send: sendA, store, autoSchedule: false, signal: newSignal(), onSessionLost: lostA, owner: 'a' })
    const tabB = createOutbox({ send: vi.fn(async () => ok({})), store, autoSchedule: false, signal: newSignal(), owner: 'b' })
    tabA.bindUser(1)
    await tabA.flush()
    await tabA.add(operation()) // user 1 kept an operation for later
    tabB.bindUser(1)
    expect(lostA).not.toHaveBeenCalled() // the same user: nothing to do

    tabB.bindUser(2) // user 2 signs in on tab B: the cookie of tab A is user 2's now
    expect(lostA).toHaveBeenCalledTimes(1)
    expect(tabA.isPaused()).toBe(true)
    await tabA.flush()
    expect(sendA).not.toHaveBeenCalled()
  })
})

describe('ALTO 2: "Retry" after network failures keeps the key', () => {
  it('resets the attempts and sends with the same Idempotency-Key', async () => {
    let now = START
    let fail = true
    const calls = []
    const send = vi.fn(async (request) => {
      calls.push(request.idempotencyKey)
      if (fail) throw new NetworkError('timeout')
      return ok({ id: 7 }, 201)
    })
    const outbox = createOutbox({ send, store: memoryStore('id'), autoSchedule: false, now: () => now })
    outbox.bindUser(1)
    const item = await outbox.add(operation({ type: 'weighing.create_manual', resource: 'weighing:op:1', request: { method: 'POST', path: '/weighings/manual/', body: { customer_id: 3 }, ifMatch: null } }))
    for (let attempt = 0; attempt < MAX_ATTEMPTS; attempt += 1) {
      await outbox.flush()
      now += 61_000
    }
    expect((await outbox.get(item.id))).toMatchObject({ state: 'failed', lastError: { code: 'network' }, attempts: MAX_ATTEMPTS })

    fail = false
    const retried = await outbox.retry(item.id)
    expect(retried).toMatchObject({ id: item.id, state: 'pending', attempts: 0, lastError: null })
    await outbox.flush()
    expect(new Set(calls)).toEqual(new Set([item.id])) // the server replays it if the first one applied
    expect((await outbox.get(item.id)).state).toBe('done')
  })

  it('never resends an expired operation that carries the time of the fact or personal data', async () => {
    let now = START
    const outbox = createOutbox({ send: async () => ok({}), store: memoryStore('id'), autoSchedule: false, now: () => now })
    const timed = await outbox.add(operation({ expiresAt: expiryFor({ createdAt: START, body: { occurred_at: 'x' } }), request: { method: 'POST', path: '/x/', body: { occurred_at: 'x' }, ifMatch: null } }))
    const enqueue = await outbox.add(operation({ resource: 'enqueue:customer:3', request: { method: 'POST', path: '/queue-tickets/enqueue-weighings/', body: { customer_id: 3, weighing_ids: [1] }, ifMatch: null } }))
    now = START + TTL_MS + 1
    await outbox.purge()
    expect(await outbox.retry(timed.id)).toBeNull()
    const again = await outbox.retry(enqueue.id)
    expect(again).toMatchObject({ id: enqueue.id, state: 'pending' })
    expect(again.expiresAt).toBe(now + TTL_MS)
  })
})

describe('ALTO 3: personal data go at 24 h whatever the outbox is doing', () => {
  it.each([
    ['nobody signed in', { userId: null, offline: false }],
    ['offline', { userId: 1, offline: true }],
  ])('expires and deletes the body with %s, on its own timer (no flush, no purge)', async (_name, { userId, offline }) => {
    vi.useFakeTimers({ now: START, toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'Date'] })
    const store = memoryStore('id')
    const outbox = createOutbox({ send: vi.fn(async () => ok({})), store, isOffline: () => offline, counter: memoryStore('key') })
    outbox.bindUser(userId)
    await vi.advanceTimersByTimeAsync(0)
    await outbox.add(operation({ type: 'customer.create', resource: 'customer:op:1', personal: true, expiresAt: START + PERSONAL_TTL_MS, request: { method: 'POST', path: '/customers/', body: { full_name: 'Mario Rossi', tax_code: 'RSSMRA80A01H501U' }, ifMatch: null } }))

    await vi.advanceTimersByTimeAsync(PERSONAL_TTL_MS - 1000)
    expect((await store.getAll())[0].request.body).not.toBeNull()
    await vi.advanceTimersByTimeAsync(2000)
    const [item] = await store.getAll()
    expect(item.state).toBe('expired')
    expect(JSON.stringify(item)).not.toMatch(/Rossi|RSSMRA/)
    outbox.dispose()
  })

  it('is not extended by coalescing nor by a new attempt', async () => {
    let now = START
    const outbox = createOutbox({ send: async () => { throw refusal(409, { code: 'capacity_full' }) }, store: memoryStore('id'), autoSchedule: false, now: () => now })
    outbox.bindUser(1)
    const first = await outbox.add(operation({ type: 'customer.update', resource: 'customer:4', personal: true, expiresAt: START + PERSONAL_TTL_MS, request: { method: 'PATCH', path: '/customers/4/', body: { phone: '1' }, ifMatch: 3 } }))
    now = START + 10 * HOUR
    const merged = await outbox.add(operation({ type: 'customer.update', resource: 'customer:4', personal: true, createdAt: now, expiresAt: now + PERSONAL_TTL_MS, request: { method: 'PATCH', path: '/customers/4/', body: { email: 'a@b.it' }, ifMatch: 3 } }), {
      coalesce: (existing, incoming) => ({ request: { ...existing.request, body: { ...existing.request.body, ...incoming.request.body } } }),
    })
    expect(merged).toMatchObject({ id: first.id, coalesced: true, expiresAt: START + PERSONAL_TTL_MS })
    const replaced = await outbox.replace(first.id, { request: { ifMatch: 5 } })
    expect(replaced.expiresAt).toBe(START + PERSONAL_TTL_MS)
  })

  it('keeps the operations with the time of the fact inside the server window', () => {
    expect(TTL_MS).toBeLessThanOrEqual(OCCURRED_AT_WINDOW_MS)
    expect(expiryFor({ createdAt: START, body: { status: 'milling', occurred_at: 'x' } })).toBe(START + OCCURRED_AT_WINDOW_MS - OCCURRED_AT_MARGIN_MS)
    expect(expiryFor({ createdAt: START, body: { customer_id: 3 } })).toBe(START + TTL_MS)
    expect(expiryFor({ personal: true, createdAt: START, body: {} })).toBe(START + PERSONAL_TTL_MS)
    expect(classify({ status: 400, data: { code: 'occurred_at_out_of_range' } })).toMatchObject({ state: 'failed', retriable: false })
  })
})

describe('BASSO 7: idempotency_in_progress and Retry-After are retried, never conflicts', () => {
  it('classifies them as retry with the server\'s wait', () => {
    expect(classify({ status: 503, data: { code: 'idempotency_in_progress' }, headers: new Headers({ 'Retry-After': '2' }) })).toMatchObject({ state: 'retry', retryAfterMs: 2000 })
    expect(classify({ status: 409, data: { code: 'idempotency_in_progress' } })).toMatchObject({ state: 'retry' })
    expect(classify({ status: 409, data: { code: 'stale_status' }, headers: new Headers({ 'Retry-After': '1' }) })).toMatchObject({ state: 'retry' })
    expect(classify({ status: 503, data: null })).toMatchObject({ state: 'retry', retryAfterMs: null })
  })

  it('reads a Retry-After given as an HTTP date, up to the longest wait', () => {
    // START is 09:00:00 UTC, a whole second: the date's wait is exact
    const retry = (value, status = 503) => classify({ status, data: null, headers: new Headers({ 'Retry-After': value }) })
    expect(retry('Thu, 12 Nov 2026 09:02:00 GMT')).toMatchObject({ state: 'retry', retryAfterMs: 120_000 })
    expect(retry('Thu, 12 Nov 2026 09:20:00 GMT')).toMatchObject({ state: 'retry', retryAfterMs: 5 * 60 * 1000 }) // the clock jumped
    // a date gone by, or no wait at all: retry now, whatever the status
    expect(retry('Thu, 12 Nov 2026 08:59:00 GMT', 400)).toMatchObject({ state: 'retry', retryAfterMs: 0 })
    expect(retry('0', 400)).toMatchObject({ state: 'retry', retryAfterMs: 0 })
    // what it cannot read is no Retry-After: the status decides
    expect(retry('soon', 400)).toMatchObject({ state: 'failed' })
    expect(retry('soon')).toMatchObject({ state: 'retry', retryAfterMs: null })
  })

  it('waits as long as Retry-After says, with the same key', async () => {
    const now = START
    let first = true
    const keys = []
    const send = async (request) => {
      keys.push(request.idempotencyKey)
      if (first) {
        first = false
        throw refusal(503, { code: 'idempotency_in_progress' }, { 'Retry-After': '3' })
      }
      return ok({})
    }
    const outbox = createOutbox({ send, store: memoryStore('id'), autoSchedule: false, now: () => now })
    outbox.bindUser(1)
    const item = await outbox.add(operation())
    await outbox.flush()
    expect(await outbox.get(item.id)).toMatchObject({ state: 'pending', nextAttemptAt: START + 3000 })
  })
})

describe('BASSO 8: lease and claims', () => {
  it('takes over a lease or a claim that ends further away than it can last (the clock jumped back)', async () => {
    let now = START
    const meta = memoryStore('key')
    const tabA = createLease({ owner: 'a', store: meta, now: () => now })
    await tabA.acquire()
    now -= 10 * 60 * 1000 // the device's clock went back ten minutes
    expect(await createLease({ owner: 'b', store: meta, now: () => now }).acquire()).toBe(true)

    const store = memoryStore('id')
    const send = vi.fn(async () => ok({}))
    const outbox = createOutbox({ send, store, autoSchedule: false, now: () => now })
    outbox.bindUser(1)
    await store.put({ ...operation(), state: 'sending', claimedBy: 'dead-tab', claimedUntil: now + 20 * 60 * 1000, attempts: 1, everSent: true })
    await outbox.flush()
    expect(send).toHaveBeenCalledTimes(1)
  })

  it('posts "released" when idle, and a tab that did not get the lease tries again when it ends', async () => {
    vi.useFakeTimers({ now: START, toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'Date'] })
    const meta = memoryStore('key')
    const store = memoryStore('id')
    const newSignal = signalHub()
    const heard = []
    const listener = newSignal()
    listener.subscribe((type) => heard.push(type))
    // tab A holds the lease and froze
    await createLease({ owner: 'a', store: meta }).acquire()
    const send = vi.fn(async () => ok({}))
    const tabB = createOutbox({ send, store, lease: createLease({ owner: 'b', store: meta }), signal: newSignal(), owner: 'b', counter: memoryStore('key') })
    tabB.bindUser(1)
    await tabB.add(operation())
    tabB.flush() // as submit() does after queuing: B finds the lease taken
    await vi.advanceTimersByTimeAsync(0)
    expect(send).not.toHaveBeenCalled()
    await vi.advanceTimersByTimeAsync(15_100) // A's lease ends: B's own timer, no other trigger
    expect(send).toHaveBeenCalledTimes(1)
    expect(heard).toContain('released')
    tabB.dispose()
  })

  it('renews the lease while a slow attempt lasts', async () => {
    vi.useFakeTimers({ now: START, toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'Date'] })
    const meta = memoryStore('key')
    let answer
    const send = () => new Promise((resolve) => { answer = resolve })
    const tabA = createOutbox({ send, store: memoryStore('id'), lease: createLease({ owner: 'a', store: meta }), autoSchedule: false, owner: 'a', counter: memoryStore('key') })
    tabA.bindUser(1)
    await tabA.add(operation())
    const flushing = tabA.flush()
    await vi.advanceTimersByTimeAsync(40_000) // longer than a lease
    expect(await createLease({ owner: 'b', store: meta }).acquire()).toBe(false)
    answer(ok({}))
    await flushing
  })
})

describe('BASSO 9 and the enqueue contract', () => {
  it('keeps the weighing as the id of a weighing answer, the partita apart', async () => {
    const outbox = createOutbox({ send: async () => ok({ id: 77, version: 1, queue_ticket_id: 10, customer: { full_name: 'X' } }, 201), store: memoryStore('id'), autoSchedule: false })
    outbox.bindUser(1)
    const item = await outbox.add(operation({ resource: 'weighing:op:2', request: { method: 'POST', path: '/weighings/manual/', body: {}, ifMatch: null } }))
    await outbox.flush()
    expect((await outbox.get(item.id)).result).toMatchObject({ id: 77, queueTicketId: 10, version: 1 })
  })

  it('takes nothing_to_enqueue as a failure the operator sees, already_enqueued as done', async () => {
    expect(classify({ status: 400, data: { code: 'nothing_to_enqueue', detail: 'Nessuna pesata libera.' } })).toMatchObject({ state: 'failed', code: 'nothing_to_enqueue' })
    expect(classify({ status: 409, data: { code: 'already_enqueued', queue_ticket_id: 4, queue_number: 9 } })).toMatchObject({ state: 'done', alreadyApplied: true })
  })

  it('keeps the batch of an oil conflict for "apply mine"', async () => {
    const outbox = createOutbox({ send: async () => { throw refusal(409, { code: 'has_oil', detail: 'Olio già registrato.', batch_id: 4, batch_version: 3, current_status: 'completed' }) }, store: memoryStore('id'), autoSchedule: false })
    outbox.bindUser(1)
    const item = await outbox.add(operation({ request: { method: 'POST', path: '/queue-tickets/1/set-status/', body: { status: 'completed', oil_liters: '52.4' }, ifMatch: null } }))
    await outbox.flush()
    expect((await outbox.get(item.id)).lastError).toEqual({ status: 409, code: 'has_oil', fields: [], batchId: 4, batchVersion: 3, currentStatus: 'completed', currentVersion: null })
  })
})
