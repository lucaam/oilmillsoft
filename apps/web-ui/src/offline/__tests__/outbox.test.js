import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ApiError, NetworkError, OfflineError } from '../../lib/api'
import { memoryStore, objectStore } from '../db'
import { UUID_V4, uuidv4 } from '../ids'
import { LEASE_TTL_MS, createLease } from '../lease'
import { OPERATIONS } from '../operations'
import {
  DONE_RETENTION_MS,
  MAX_ATTEMPTS,
  OUTBOX_LIMIT,
  PERSONAL_TTL_MS,
  TTL_MS,
  backoffMs,
  classify,
  classifyError,
  createOutbox,
} from '../outbox'

const START = Date.parse('2026-11-12T10:00:00+01:00')

// The fixtures are dated START and the outbox expires operations after 48 h: without a frozen
// clock they expired as soon as the real date moved past START + 48 h (a time bomb).
beforeEach(() => {
  vi.useFakeTimers({ now: START, toFake: ['Date'] })
})
afterEach(() => {
  vi.useRealTimers()
})
const ok = (data = {}, status = 200, headers = {}) => ({ status, data, headers: new Headers(headers) })
const refusal = (status, data = {}) => new ApiError(data.detail || 'refused', status, data, new Headers())

function harness({ respond, userId = 1, ...options } = {}) {
  const clock = { now: START }
  const calls = []
  const send = vi.fn(async (request) => {
    calls.push(request)
    if (respond) return respond(request, calls.length)
    return ok({ event_id: calls.length })
  })
  const outbox = createOutbox({ send, now: () => clock.now, autoSchedule: false, store: objectStore('outbox'), ...options })
  outbox.bindUser(userId)
  const item = (overrides = {}) => ({
    id: uuidv4(),
    userId,
    type: 'queue.set_status',
    resource: 'ticket:1',
    dependsOn: [],
    request: { method: 'POST', path: '/queue-tickets/1/set-status/', body: { status: 'milling', expect_status: 'queued' }, ifMatch: null },
    label: { key: 'offline.ops.set_status', params: { number: 1, status: 'milling' } },
    personal: false,
    baseFingerprints: null,
    createdAt: clock.now++,
    queuedAt: '2026-11-12T10:00:00.000+01:00',
    expiresAt: START + TTL_MS,
    ...overrides,
  })
  return { outbox, send, calls, clock, item }
}

const stateOf = async (outbox, id) => (await outbox.list()).find((entry) => entry.id === id)

describe('classify (fase-2-ux-offline.md §3.6)', () => {
  it.each([
    ['2xx', { status: 201, data: { id: 1 } }, 'done'],
    ['already_applied', { status: 200, data: { already_applied: true } }, 'done'],
    ['409 already_enqueued', { status: 409, data: { code: 'already_enqueued', queue_number: 4 } }, 'done'],
    ['409 stale_status', { status: 409, data: { code: 'stale_status', current_status: 'completed' } }, 'conflict'],
    ['409 has_oil', { status: 409, data: { code: 'has_oil' } }, 'conflict'],
    ['409 transition_not_allowed', { status: 409, data: { code: 'transition_not_allowed' } }, 'conflict'],
    ['409 capacity_full', { status: 409, data: { code: 'capacity_full' } }, 'failed'],
    ['412 version_mismatch', { status: 412, data: { code: 'version_mismatch', current_version: 8 } }, 'conflict'],
    ['400', { status: 400, data: { gross_kg: ['Obbligatorio.'] } }, 'failed'],
    ['404', { status: 404, data: { detail: 'Non trovato.' } }, 'failed'],
    ['422 idempotency_key_reused', { status: 422, data: { code: 'idempotency_key_reused' } }, 'failed'],
    ['401', { status: 401, data: {} }, 'auth'],
    ['403', { status: 403, data: {} }, 'auth'],
    ['408', { status: 408, data: null }, 'retry'],
    ['429', { status: 429, data: null }, 'retry'],
    ['500', { status: 500, data: null }, 'retry'],
    ['502 from the proxy', { status: 502, data: null }, 'retry'],
  ])('%s -> %s', (_name, response, state) => {
    expect(classify(response).state).toBe(state)
  })

  it('tells a replay, an already applied operation and a retriable failure apart', () => {
    expect(classify(ok({}, 200, { 'Idempotent-Replayed': 'true' }))).toMatchObject({ state: 'done', replayed: true })
    expect(classify({ status: 200, data: { already_applied: true } })).toMatchObject({ alreadyApplied: true })
    expect(classify({ status: 409, data: { code: 'already_enqueued' } })).toMatchObject({ alreadyApplied: true })
    expect(classify({ status: 409, data: { code: 'capacity_full' } })).toMatchObject({ retriable: true })
    expect(classify({ status: 400, data: {} })).toMatchObject({ retriable: false })
  })

  // amministrazione-sian-pacchetti.md §3.3, §4.4, §5.3: a rule refuses them, nobody's change
  // overtook them, so the ConflictModal could resolve nothing
  it.each([
    'fascicolo_required', 'oil_locked', 'correction_pending',
    'tank_retired', 'tank_capacity_exceeded', 'stock_negative', 'tank_multiple_owners',
    'open_balance', 'member_book_managed', 'charges_closed', 'sian_line_sent', 'partita_without_weighings', 'partita_other_campaign',
    // the number another device gave first: the form, reopened with "Edit", takes another one
    'customer_number_taken',
  ])('409 %s is a refusal of wave E, never a conflict', (code) => {
    expect(classify({ status: 409, data: { code, detail: 'Rifiutata.' } })).toEqual({ state: 'failed', status: 409, code, retriable: false })
  })

  // the role may not change a validated weighing: a new sign-in would not let it, so it fails on its card
  it.each(['validated_weighing_admins_only', 'validated_weighing_staff_only'])('403 %s is a refusal, never auth', (code) => {
    expect(classify({ status: 403, data: { code, detail: 'Pesata validata.' } })).toEqual({ state: 'failed', status: 403, code, retriable: false })
    expect(classify({ status: 403, data: { code: 'forbidden' } }).state).toBe('auth')
  })

  it('retries a network error or a timeout, fails a bug of ours', () => {
    expect(classifyError(new NetworkError('network'))).toMatchObject({ state: 'retry', code: 'network' })
    expect(classifyError(new NetworkError('timeout'))).toMatchObject({ state: 'retry', code: 'timeout' })
    expect(classifyError(refusal(409, { code: 'stale_status' }))).toMatchObject({ state: 'conflict', code: 'stale_status' })
    expect(classifyError(new TypeError('x is undefined'))).toMatchObject({ state: 'failed' })
  })
})

describe('outbox: order, keys and retries', () => {
  it('sends one item at a time, oldest first, with the same Idempotency-Key at every attempt', async () => {
    const { outbox, calls, clock, item } = harness({
      respond: (_request, call) => {
        if (call === 1) throw new NetworkError('timeout') // the answer is lost: the outcome is unknown
        return ok({ status: 'milling', event_id: call })
      },
    })
    await outbox.flush()
    const first = await outbox.add(item({ resource: 'ticket:1' }))
    const second = await outbox.add(item({ resource: 'ticket:2', request: { method: 'POST', path: '/queue-tickets/2/set-status/', body: { status: 'milling' }, ifMatch: null } }))

    await outbox.flush()
    expect(calls).toHaveLength(1) // a retry stops the round: the network is likely down for all
    expect((await stateOf(outbox, first.id))).toMatchObject({ state: 'pending', attempts: 1, nextAttemptAt: clock.now + 2000 })

    clock.now += 2000
    await outbox.flush()
    expect(calls.map((call) => call.idempotencyKey)).toEqual([first.id, first.id, second.id])
    expect(first.id).toMatch(UUID_V4)
    expect(calls[0].queuedAt).toBe('2026-11-12T10:00:00.000+01:00')
    expect((await outbox.list()).map((entry) => entry.state)).toEqual(['done', 'done'])
  })

  it('backs off 2-4-8…60 s, resets on resync and gives up after 20 attempts', async () => {
    expect([1, 2, 3, 4, 5, 6, 7, 10].map(backoffMs)).toEqual([2000, 4000, 8000, 16000, 32000, 60000, 60000, 60000])
    const { outbox, calls, clock, item } = harness({ respond: () => { throw new NetworkError('network') } })
    await outbox.flush()
    const doomed = await outbox.add(item())
    for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt += 1) {
      await outbox.flush()
      const current = await stateOf(outbox, doomed.id)
      if (attempt < MAX_ATTEMPTS) {
        expect(current.nextAttemptAt - clock.now).toBe(backoffMs(attempt))
        await outbox.flush() // not before its time
        expect(calls).toHaveLength(attempt)
        clock.now = current.nextAttemptAt
      } else {
        expect(current).toMatchObject({ state: 'failed', retriable: true, lastError: { code: 'network' } })
      }
    }
    expect(new Set(calls.map((call) => call.idempotencyKey))).toEqual(new Set([doomed.id]))

    const other = await outbox.add(item({ resource: 'ticket:9' }))
    await outbox.flush()
    expect((await stateOf(outbox, other.id)).attempts).toBe(1)
    await outbox.flush({ resetBackoff: true }) // network back: try now, the counter starts again
    expect((await stateOf(outbox, other.id)).attempts).toBe(1)
    expect(calls.filter((call) => call.idempotencyKey === other.id)).toHaveLength(2)
  })

  it('holds the later items of a resource behind a conflict, not the other resources', async () => {
    const { outbox, calls, item } = harness({
      respond: (request) => {
        if (request.path === '/queue-tickets/1/set-status/' && request.body.status === 'milling') throw refusal(409, { code: 'stale_status', current_status: 'completed' })
        return ok({ event_id: 5 })
      },
    })
    await outbox.flush()
    const start = await outbox.add(item())
    const complete = await outbox.add(item({ request: { method: 'POST', path: '/queue-tickets/1/set-status/', body: { status: 'completed' }, ifMatch: null } }))
    const other = await outbox.add(item({ resource: 'ticket:2', request: { method: 'POST', path: '/queue-tickets/2/set-status/', body: { status: 'milling' }, ifMatch: null } }))

    await outbox.flush()
    expect(calls.map((call) => call.idempotencyKey)).toEqual([start.id, other.id])
    expect((await stateOf(outbox, start.id))).toMatchObject({ state: 'conflict', lastError: { status: 409, code: 'stale_status' } })
    expect((await stateOf(outbox, complete.id)).displayState).toBe('blocked')
    expect(await outbox.summary()).toMatchObject({ conflicts: 1, pending: 1 })

    await outbox.discard(start.id) // "keep the server's version"
    await outbox.flush()
    expect(calls.at(-1).idempotencyKey).toBe(complete.id)
  })

  it('waits for its dependency and resolves {ref:<opId>.id} in the path and the If-Match', async () => {
    const { outbox, calls, item } = harness({
      respond: (request, call) => {
        if (call === 1) throw new NetworkError('network')
        return request.path === '/weighings/manual/' ? ok({ id: 77, version: 1, customer: { full_name: 'Mario Rossi' } }, 201) : ok({ id: 77, version: 2 })
      },
    })
    await outbox.flush()
    const create = await outbox.add(item({ type: 'weighing.create_manual', resource: 'weighing:op:x', request: { method: 'POST', path: '/weighings/manual/', body: { customer_id: 3, gross_kg: '400' }, ifMatch: null } }))
    const validate = await outbox.add(item({
      type: 'weighing.validate',
      resource: 'weighing:op:x',
      dependsOn: [create.id],
      request: { method: 'POST', path: `/weighings/{ref:${create.id}.id}/validate/`, body: {}, ifMatch: `{ref:${create.id}.version}` },
    }))
    await outbox.flush()
    expect(calls).toHaveLength(1) // the creation failed: the validation did not start
    expect((await stateOf(outbox, validate.id)).state).toBe('pending')

    await outbox.flush({ resetBackoff: true })
    expect(calls.slice(1).map((call) => [call.path, call.ifMatch])).toEqual([['/weighings/manual/', null], ['/weighings/77/validate/', '1']])
  })

  it('discards the operations that depend on a discarded one', async () => {
    const { outbox, item } = harness({ respond: () => { throw new NetworkError('network') } })
    await outbox.flush()
    const create = await outbox.add(item({ resource: 'weighing:op:y', request: { method: 'POST', path: '/weighings/manual/', body: {}, ifMatch: null } }))
    const validate = await outbox.add(item({ resource: 'weighing:op:y', dependsOn: [create.id], request: { method: 'POST', path: `/weighings/{ref:${create.id}.id}/validate/`, body: {}, ifMatch: null } }))
    await outbox.add(item({ dependsOn: [validate.id], resource: 'enqueue:customer:3' }))
    const unrelated = await outbox.add(item({ resource: 'ticket:4' }))
    expect(await outbox.discard(create.id)).toBe(3)
    expect((await outbox.list()).map((entry) => entry.id)).toEqual([unrelated.id])
  })

  it('sends again with a NEW key, in the same place, and moves the dependents to it', async () => {
    const { outbox, item } = harness({ respond: () => { throw refusal(409, { code: 'capacity_full' }) } })
    await outbox.flush()
    const start = await outbox.add(item())
    const later = await outbox.add(item({ dependsOn: [start.id], request: { method: 'POST', path: `/x/{ref:${start.id}.id}/`, body: {}, ifMatch: null } }))
    await outbox.flush()
    expect(await stateOf(outbox, start.id)).toMatchObject({ state: 'failed', retriable: true })

    const again = await outbox.replace(start.id)
    expect(again.id).not.toBe(start.id)
    expect(again).toMatchObject({ state: 'pending', attempts: 0, everSent: false, createdAt: start.createdAt, replaces: start.id })
    const dependent = await stateOf(outbox, later.id)
    expect(dependent.dependsOn).toEqual([again.id])
    expect(dependent.request.path).toBe(`/x/{ref:${again.id}.id}/`)
    expect((await outbox.list()).map((entry) => entry.id)).toEqual([again.id, later.id])
  })
})

describe('outbox: coalescing', () => {
  it('puts the liters into a completion never sent, and replaces liters never sent', async () => {
    const { outbox, calls, item } = harness({ respond: () => { throw new NetworkError('network') } })
    await outbox.flush()
    const coalesce = OPERATIONS['batch.record_oil'].coalesce
    const complete = await outbox.add(item({ request: { method: 'POST', path: '/queue-tickets/1/set-status/', body: { status: 'completed', expect_status: 'milling', oil_liters: '50.0' }, ifMatch: null } }))
    const liters = item({ type: 'batch.record_oil', request: { method: 'PATCH', path: '/milling-batches/8/', body: { oil_liters: '52.4' }, ifMatch: 3 } })
    const merged = await outbox.add(liters, { coalesce })
    expect(merged).toMatchObject({ id: complete.id, coalesced: true })
    const [only] = await outbox.list()
    expect(only.request.body).toEqual({ status: 'completed', expect_status: 'milling', oil_liters: '52.4' })
    expect(calls).toHaveLength(0)

    const oil = await outbox.add(item({ resource: 'ticket:2', type: 'batch.record_oil', request: { method: 'PATCH', path: '/milling-batches/9/', body: { oil_liters: '10' }, ifMatch: 1 } }))
    const replaced = await outbox.add(item({ resource: 'ticket:2', type: 'batch.record_oil', request: { method: 'PATCH', path: '/milling-batches/9/', body: { oil_liters: '12' }, ifMatch: 1 } }), { coalesce })
    expect(replaced.id).toBe(oil.id)
    expect((await stateOf(outbox, oil.id)).request.body).toEqual({ oil_liters: '12' })
  })

  it('never changes an operation already attempted (its key may have reached the server)', async () => {
    const { outbox, item } = harness({ respond: () => { throw new NetworkError('timeout') } })
    await outbox.flush()
    const coalesce = OPERATIONS['batch.record_oil'].coalesce
    const first = await outbox.add(item({ type: 'batch.record_oil', request: { method: 'PATCH', path: '/milling-batches/8/', body: { oil_liters: '50' }, ifMatch: 1 } }))
    await outbox.flush()
    const second = await outbox.add(item({ type: 'batch.record_oil', request: { method: 'PATCH', path: '/milling-batches/8/', body: { oil_liters: '51' }, ifMatch: 1 } }), { coalesce })
    expect(second.id).not.toBe(first.id)
    expect((await stateOf(outbox, first.id)).request.body).toEqual({ oil_liters: '50' })
  })
})

describe('outbox: answers, TTL and bodies', () => {
  it('keeps ids and numbers of an answer, never its body, and deletes the request body', async () => {
    const { outbox, item } = harness({
      respond: () => ok({ id: 5, queue_ticket_id: 5, queue_number: 12, event_id: 44, customer: { full_name: 'Mario Rossi', tax_code: 'RSSMRA80A01H501U' } }, 201),
    })
    await outbox.flush()
    const enqueue = await outbox.add(item({ resource: 'enqueue:customer:3', request: { method: 'POST', path: '/queue-tickets/enqueue-weighings/', body: { customer_id: 3 }, ifMatch: null } }))
    await outbox.flush()
    const stored = await objectStore('outbox').get(enqueue.id)
    expect(stored).toMatchObject({ state: 'done', result: { status: 201, eventId: 44, id: 5, queueNumber: 12, alreadyApplied: false }, request: { body: null } })
    expect(JSON.stringify(stored)).not.toMatch(/Rossi|RSSMRA/)
  })

  it('takes already_applied and already_enqueued as done, without a conflict', async () => {
    const { outbox, item } = harness({
      respond: (request) => {
        if (request.path.includes('enqueue')) throw refusal(409, { code: 'already_enqueued', queue_ticket_id: 7, queue_number: 3, detail: 'Già in coda.' })
        return ok({ status: 'milling', ticket_id: 1, event_id: null, already_applied: true })
      },
    })
    await outbox.flush()
    const start = await outbox.add(item())
    const enqueue = await outbox.add(item({ resource: 'enqueue:customer:3', request: { method: 'POST', path: '/queue-tickets/enqueue-weighings/', body: { customer_id: 3 }, ifMatch: null } }))
    await outbox.flush()
    expect((await stateOf(outbox, start.id)).result).toMatchObject({ alreadyApplied: true, eventId: null })
    expect((await stateOf(outbox, enqueue.id)).result).toMatchObject({ alreadyApplied: true, code: 'already_enqueued', queueNumber: 3, id: 7 })
    expect(await outbox.summary()).toMatchObject({ conflicts: 0, failed: 0, done: 2 })
  })

  it('expires after 48 h, after 24 h with personal data (and then deletes their body), and forgets the sent after 10 minutes', async () => {
    const { outbox, clock, item } = harness({ respond: () => { throw new NetworkError('network') } })
    await outbox.flush()
    outbox.bindUser(2) // nobody sends: only the clock moves
    const personal = await outbox.add(item({ type: 'customer.create', resource: 'customer:op:1', personal: true, expiresAt: START + PERSONAL_TTL_MS, request: { method: 'POST', path: '/customers/', body: { full_name: 'Mario Rossi', phone: '+393331234567' }, ifMatch: null } }))
    const plain = await outbox.add(item())

    clock.now = START + PERSONAL_TTL_MS + 1
    await outbox.purge()
    const expired = await objectStore('outbox').get(personal.id)
    expect(expired).toMatchObject({ state: 'expired', request: { body: null }, label: { key: 'offline.ops.set_status' } })
    expect(JSON.stringify(expired)).not.toMatch(/Rossi|3331234567/)
    expect((await objectStore('outbox').get(plain.id)).state).toBe('pending')

    clock.now = START + TTL_MS + 1
    await outbox.purge()
    expect(await objectStore('outbox').get(plain.id)).toMatchObject({ state: 'expired', request: { body: { status: 'milling' } } })

    const sent = harness({ userId: 3 })
    await sent.outbox.flush()
    const done = await sent.outbox.add(sent.item({ userId: 3 }))
    await sent.outbox.flush()
    sent.clock.now += DONE_RETENTION_MS - 1
    await sent.outbox.purge()
    expect(await sent.outbox.get(done.id)).not.toBeNull()
    sent.clock.now += 1
    await sent.outbox.purge()
    expect(await sent.outbox.get(done.id)).toBeNull()
  })

  it('refuses a new operation when 500 are waiting on the device', async () => {
    const store = memoryStore('id')
    const { outbox, item } = harness({ store })
    for (let index = 0; index < OUTBOX_LIMIT; index += 1) await store.put({ ...item({ userId: 9, resource: `ticket:${index}` }), state: 'pending' })
    await expect(outbox.add(item())).rejects.toBeInstanceOf(OfflineError)
    await expect(outbox.add(item())).rejects.toMatchObject({ reason: 'outbox_full' })
  })
})

describe('outbox: users and sessions', () => {
  it("sends only the bound user's operations and only counts the others", async () => {
    const { outbox, calls, item } = harness()
    await outbox.flush()
    const mine = await outbox.add(item())
    const theirs = await outbox.add(item({ userId: 2, resource: 'ticket:2' }))
    await outbox.flush()
    expect(calls.map((call) => call.idempotencyKey)).toEqual([mine.id])
    expect(await outbox.summary()).toMatchObject({ otherUsers: 1 })
    expect((await outbox.list()).map((entry) => entry.id)).toEqual([mine.id]) // no details of theirs

    outbox.bindUser(2) // their author signs in again on this device
    await outbox.flush()
    expect(calls.map((call) => call.idempotencyKey)).toEqual([mine.id, theirs.id])
  })

  it('removes a user at logout: all their operations, or only those with personal data', async () => {
    const { outbox, item } = harness({ respond: () => { throw new NetworkError('network') } })
    await outbox.flush()
    await outbox.add(item())
    const personal = await outbox.add(item({ resource: 'customer:4', personal: true }))
    const theirs = await outbox.add(item({ userId: 2 }))
    expect(await outbox.clearUser(1, { personalOnly: true })).toBe(1)
    expect((await outbox.all()).map((entry) => entry.id)).not.toContain(personal.id)
    expect(await outbox.clearUser(1)).toBe(1)
    expect((await outbox.all()).map((entry) => entry.id)).toEqual([theirs.id])
  })

  it('pauses on a 401/403 without a session and resumes after the login; a 403 with the session fails', async () => {
    const onSessionLost = vi.fn()
    // valid before the round, gone when the server answers 403, valid again after the login
    const verifySession = vi.fn().mockResolvedValueOnce('valid').mockResolvedValueOnce('invalid').mockResolvedValue('valid')
    const { outbox, calls, item } = harness({
      respond: (_request, call) => {
        if (call <= 2) throw refusal(403, { detail: 'Authentication credentials were not provided.' })
        return ok({})
      },
      verifySession,
      onSessionLost,
    })
    await outbox.flush()
    const operation = await outbox.add(item())
    await outbox.flush()
    expect(onSessionLost).toHaveBeenCalledTimes(1)
    expect(await stateOf(outbox, operation.id)).toMatchObject({ state: 'pending', displayState: 'paused' })
    await outbox.flush()
    expect(calls).toHaveLength(1) // paused: nothing is sent until the session is back

    outbox.setPaused(false)
    await outbox.flush()
    expect(await stateOf(outbox, operation.id)).toMatchObject({ state: 'failed', lastError: { status: 403, code: 'forbidden' } })
  })

  it('retries a 403 for a rotated CSRF token when the session is valid', async () => {
    const { outbox, item } = harness({
      respond: (_request, call) => {
        if (call === 1) throw refusal(403, { detail: 'CSRF Failed: CSRF token missing.' })
        return ok({})
      },
      verifySession: async () => 'valid',
    })
    await outbox.flush()
    const operation = await outbox.add(item())
    await outbox.flush()
    expect(await stateOf(outbox, operation.id)).toMatchObject({ state: 'pending', attempts: 1 })
  })
})

describe('outbox: order inside one millisecond', () => {
  it('orders by the device sequence, shared by the tabs, not by the time or the random id', async () => {
    const store = objectStore('outbox')
    const send = vi.fn(async () => ok({}))
    const tabA = createOutbox({ send, store, autoSchedule: false, owner: 'a' })
    const tabB = createOutbox({ send, store, autoSchedule: false, owner: 'b' })
    tabA.bindUser(1)
    await tabA.flush()
    const at = START
    const make = (n) => ({ id: uuidv4(), userId: 1, type: 'queue.set_status', resource: 'ticket:1', request: { method: 'POST', path: `/x/${n}/`, body: {}, ifMatch: null }, label: {}, createdAt: at, expiresAt: at + TTL_MS })
    const added = []
    for (let n = 0; n < 8; n += 1) added.push(await (n % 2 ? tabB : tabA).add(make(n)))
    const sequences = added.map((item) => item.seq)
    expect(new Set(sequences).size).toBe(8)
    expect([...sequences].sort((a, b) => a - b)).toEqual(sequences)
    expect((await tabA.all()).map((item) => item.id)).toEqual(added.map((item) => item.id))
    await tabA.flush()
    expect(send.mock.calls.map(([request]) => request.path)).toEqual(added.map((_item, n) => `/x/${n}/`))
  })
})

describe('outbox: one sender per device', () => {
  it('lets only the holder of the lease send; another tab takes over when it expires', async () => {
    const clock = { now: START }
    const store = objectStore('outbox')
    const meta = objectStore('meta')
    const sendA = vi.fn(async () => ok({}))
    const sendB = vi.fn(async () => ok({}))
    const tabA = createOutbox({ send: sendA, store, now: () => clock.now, autoSchedule: false, owner: 'tab-a', lease: createLease({ owner: 'tab-a', store: meta, now: () => clock.now }) })
    const leaseB = createLease({ owner: 'tab-b', store: meta, now: () => clock.now })
    const tabB = createOutbox({ send: sendB, store, now: () => clock.now, autoSchedule: false, owner: 'tab-b', lease: leaseB })
    tabA.bindUser(1)
    tabB.bindUser(1)
    await Promise.all([tabA.flush(), tabB.flush()])

    // tab A holds the lease (frozen in the background, say): tab B must not send
    await createLease({ owner: 'tab-a', store: meta, now: () => clock.now }).acquire()
    await store.put({ id: uuidv4(), userId: 1, type: 'queue.set_status', resource: 'ticket:1', dependsOn: [], request: { method: 'POST', path: '/x/', body: {}, ifMatch: null }, label: {}, createdAt: clock.now, expiresAt: clock.now + TTL_MS, state: 'pending', attempts: 0, everSent: false })
    await tabB.flush()
    expect(sendB).not.toHaveBeenCalled()

    clock.now += LEASE_TTL_MS // the lease of tab A expired
    await tabB.flush()
    expect(sendB).toHaveBeenCalledTimes(1)
    expect(sendA).not.toHaveBeenCalled()
    expect(await leaseB.acquire()).toBe(true) // released when idle, free to take again
  })

  it('never sends the same operation twice from two tabs racing on it', async () => {
    const store = objectStore('outbox')
    let release
    const gate = new Promise((resolve) => { release = resolve })
    const send = vi.fn(async () => {
      await gate
      return ok({})
    })
    const tabA = createOutbox({ send, store, autoSchedule: false, owner: 'tab-a' })
    const tabB = createOutbox({ send, store, autoSchedule: false, owner: 'tab-b' })
    tabA.bindUser(1)
    tabB.bindUser(1)
    await Promise.all([tabA.flush(), tabB.flush()])
    const operation = await tabA.add({ id: uuidv4(), userId: 1, type: 'queue.set_status', resource: 'ticket:1', request: { method: 'POST', path: '/x/', body: {}, ifMatch: null }, label: {}, createdAt: Date.now(), expiresAt: Date.now() + TTL_MS })
    const racing = Promise.all([tabA.sendNow(operation.id), tabB.sendNow(operation.id), tabB.flush()])
    await new Promise((resolve) => setTimeout(resolve, 20))
    release()
    await racing
    expect(send).toHaveBeenCalledTimes(1)
    expect((await store.get(operation.id)).state).toBe('done')
  })
})
