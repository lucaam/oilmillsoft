import { describe, expect, it, vi } from 'vitest'
import i18n from '../../i18n'
import { ApiError, NetworkError, OfflineError, describeError } from '../../lib/api'
import { objectStore } from '../db'
import { UUID_V4 } from '../ids'
import { isBrowserOffline, resetNetworkForTests } from '../network'
import { OPERATIONS, applyMine, autoResolve, createSubmit, mergeFields } from '../operations'
import { createOutbox } from '../outbox'

const office = { id: 1, role: 'office' }
const tablet = { id: 2, role: 'tablet' }
const forklift = { id: 3, role: 'forklift' }
const ok = (data = {}, status = 200) => ({ status, data, headers: new Headers() })
const refusal = (status, data = {}) => new ApiError(data.detail || 'refused', status, data, new Headers())
const json = (data, status = 200) => ({ ok: status < 400, status, headers: new Headers(), json: async () => data })

function harness(respond = () => ok({ event_id: 9 })) {
  const calls = []
  const onConflict = vi.fn()
  const send = vi.fn(async (request) => {
    calls.push(request)
    return respond(request, calls.length)
  })
  const outbox = createOutbox({ send, autoSchedule: false, isOffline: isBrowserOffline, autoResolve })
  const submit = createSubmit(outbox, { onConflict })
  return { outbox, submit, calls, onConflict }
}

const stored = () => objectStore('outbox').getAll()

describe('submit online', () => {
  it('sends at once with a v4 Idempotency-Key and answers with the server response; nothing stays', async () => {
    const { outbox, submit, calls } = harness(() => ok({ status: 'milling', ticket_id: 7, event_id: 9, already_applied: false }))
    const result = await submit('queue.set_status', { ticketId: 7, status: 'milling', expectStatus: 'queued', queueNumber: 12 }, { user: tablet })

    expect(result).toMatchObject({ ok: true, queued: false, status: 200, data: { event_id: 9 }, alreadyApplied: false })
    expect(calls).toHaveLength(1)
    expect(calls[0]).toMatchObject({ method: 'POST', path: '/queue-tickets/7/set-status/', idempotencyKey: result.opId, ifMatch: null })
    expect(calls[0].idempotencyKey).toMatch(UUID_V4)
    expect(calls[0].body).toMatchObject({ status: 'milling', expect_status: 'queued' })
    expect(calls[0].body.occurred_at).toMatch(/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}[+-]\d\d:\d\d$/)
    expect(calls[0].queuedAt).toBe(calls[0].body.occurred_at)
    expect(await outbox.all()).toEqual([])
  })

  it('throws the ApiError of a refusal and keeps nothing', async () => {
    const { outbox, submit } = harness(() => { throw refusal(400, { gross_kg: ['Obbligatorio.'] }) })
    await expect(submit('weighing.create_manual', { fields: { customer_id: 3 } }, { user: forklift })).rejects.toMatchObject({ name: 'ApiError', status: 400 })
    expect(await outbox.all()).toEqual([])
  })

  it('opens the conflict dialog and keeps the operation to resolve', async () => {
    const { outbox, submit, onConflict } = harness(() => { throw refusal(409, { code: 'stale_status', current_status: 'completed' }) })
    const result = await submit('queue.set_status', { ticketId: 7, status: 'milling', expectStatus: 'queued' }, { user: tablet })
    expect(result).toMatchObject({ conflict: true, code: 'stale_status' })
    expect(onConflict).toHaveBeenCalledWith(result.opId)
    expect(await outbox.get(result.opId)).toMatchObject({ state: 'conflict' })
  })

  it('waits behind an earlier operation of the same partita instead of overtaking it', async () => {
    const { submit, calls } = harness(() => { throw new NetworkError('network') })
    const first = await submit('queue.set_status', { ticketId: 7, status: 'milling' }, { user: tablet })
    const second = await submit('queue.set_status', { ticketId: 7, status: 'completed', oilLiters: '52.4' }, { user: tablet })
    expect(first).toMatchObject({ queued: true })
    expect(second).toMatchObject({ queued: true })
    expect(calls).toHaveLength(1) // only the first went out
  })
})

describe('submit offline', () => {
  it('waits on the device and goes out with the same key when the network is back', async () => {
    resetNetworkForTests({ browserOnline: false })
    const { outbox, submit, calls } = harness()
    const result = await submit('queue.enqueue_weighings', { customerId: 3, customerNumber: 'C0003', weighingIds: [11, 12], group: { is_organic: true, extra: 'x' } }, { user: tablet })
    expect(result).toMatchObject({ queued: true })
    expect(calls).toHaveLength(0)
    const [item] = await stored()
    expect(item).toMatchObject({ id: result.opId, userId: 2, state: 'pending', request: { body: { customer_id: 3, weighing_ids: [11, 12], is_organic: true } }, label: { params: { customer: 'C0003' } } })
    expect(item.request.body).not.toHaveProperty('extra')

    resetNetworkForTests({ browserOnline: true })
    outbox.bindUser(tablet.id) // the ConnectivityProvider binds the signed-in user
    await outbox.flush()
    expect(calls.map((call) => call.idempotencyKey)).toEqual([result.opId])
  })

  it('puts the liters into a completion still waiting: one request (I6)', async () => {
    resetNetworkForTests({ browserOnline: false })
    const { outbox, submit, calls } = harness(() => ok({ status: 'completed', ticket_id: 7, event_id: 3 }))
    const complete = await submit('queue.set_status', { ticketId: 7, status: 'completed', expectStatus: 'milling', oilLiters: '50.0', queueNumber: 12 }, { user: tablet })
    const liters = await submit('batch.record_oil', { ticketId: 7, batchId: 4, version: 2, oilLiters: '52.4', queueNumber: 12 }, { user: tablet })
    expect(liters).toMatchObject({ queued: true, opId: complete.opId, coalesced: true })
    resetNetworkForTests({ browserOnline: true })
    outbox.bindUser(tablet.id)
    await outbox.flush()
    expect(calls).toHaveLength(1)
    expect(calls[0].body).toMatchObject({ status: 'completed', oil_liters: '52.4' })
  })

  it('coalesces two offline edits of a customer into one PATCH with both fields', async () => {
    resetNetworkForTests({ browserOnline: false })
    const { submit } = harness()
    const first = await submit('customer.update', { customerId: 4, version: 3, customerNumber: 'C0004', changes: { phone: '333' }, base: { phone: '111' } }, { user: office })
    const second = await submit('customer.update', { customerId: 4, version: 3, customerNumber: 'C0004', changes: { email: 'a@b.it' }, base: { email: '' } }, { user: office })
    expect(second.opId).toBe(first.opId)
    const [item] = await stored()
    expect(item.request).toMatchObject({ method: 'PATCH', path: '/customers/4/', ifMatch: 3, body: { phone: '333', email: 'a@b.it' } })
    expect(item.label).toEqual({ key: 'offline.ops.update_customer', params: { customer: 'C0004', count: 2 } })
    expect(item.personal).toBe(true)
    // 24 h for personal data, from the last edit
    expect(item.expiresAt - item.createdAt).toBeGreaterThanOrEqual(24 * 60 * 60 * 1000)
    expect(item.expiresAt - item.createdAt).toBeLessThan(24 * 60 * 60 * 1000 + 5000)
  })
})

describe('personal data (§3.8)', () => {
  it('reach IndexedDB only when the first send fails for the network', async () => {
    const seenDuringSend = []
    let fail = false
    const { outbox, submit } = harness(async () => {
      seenDuringSend.push(JSON.stringify(await stored()))
      if (fail) throw new NetworkError('network')
      return ok({ id: 50, customer_number: 'C0050', version: 1 }, 201)
    })
    const created = await submit('customer.create', { fields: { first_name: 'Mario', last_name: 'Rossi', tax_code: 'RSSMRA80A01H501U', email: '' } }, { user: office })
    expect(created).toMatchObject({ ok: true, data: { id: 50 } })
    expect(seenDuringSend[0]).not.toMatch(/Rossi/) // in memory while in flight
    expect(JSON.stringify(await stored())).not.toMatch(/Rossi/)
    expect(await outbox.all()).toEqual([])

    fail = true
    const waiting = await submit('customer.create', { fields: { first_name: 'Anna', last_name: 'Verdi' } }, { user: office })
    expect(waiting).toMatchObject({ queued: true })
    const [item] = await stored()
    expect(item).toMatchObject({ personal: true, request: { body: { first_name: 'Anna', last_name: 'Verdi' } } })
    expect(item).not.toHaveProperty('volatile')
    expect(item).not.toHaveProperty('baseValues')
  })

  it('a new customer sends only the filled fields', () => {
    const request = OPERATIONS['customer.create'].request({ fields: { first_name: 'Mario', last_name: 'Rossi', phone: '', email: null, notes: undefined } }, { id: 'x' })
    expect(request.body).toEqual({ first_name: 'Mario', last_name: 'Rossi' })
  })

  it('are refused offline to the roles that may not keep them on the device', async () => {
    const { submit, outbox } = harness(() => { throw new NetworkError('network') })
    await expect(submit('customer.update', { customerId: 4, changes: { phone: '1' } }, { user: tablet })).rejects.toBeInstanceOf(NetworkError)
    expect(await outbox.all()).toEqual([])
    resetNetworkForTests({ browserOnline: false })
    await expect(submit('customer.create', { fields: { first_name: 'A' } }, { user: tablet })).rejects.toBeInstanceOf(OfflineError)
    // the forklift's quick creation keeps only first and last name, and may wait
    const quick = await submit('weighing.assign_customer', { weighingId: 9, createCustomer: { first_name: 'Ugo', last_name: 'Neri', tax_code: 'X', phone: '1' } }, { user: forklift })
    expect(quick).toMatchObject({ queued: true })
    const [item] = await stored()
    expect(item.request.body).toEqual({ create_customer: { first_name: 'Ugo', last_name: 'Neri', quick_create: true } })
    expect(item.personal).toBe(true)
    // the office queues the same quick creation (the backend would refuse a full customer without an address)
    const officeQuick = await submit('weighing.assign_customer', { weighingId: 10, createCustomer: { first_name: 'Ada', last_name: 'Riva' } }, { user: office })
    expect(officeQuick).toMatchObject({ queued: true })
    const officeItem = (await stored()).find((entry) => entry.request.path.includes('/weighings/10/'))
    expect(officeItem.request.body).toEqual({ create_customer: { first_name: 'Ada', last_name: 'Riva', quick_create: true } })
  })

  it('labels carry numbers and codes, never names', async () => {
    resetNetworkForTests({ browserOnline: false })
    const { submit } = harness()
    await submit('customer.create', { fields: { customer_number: 'C0099', first_name: 'Mario', last_name: 'Rossi' } }, { user: office })
    await submit('weighing.assign_customer', { weighingId: 9, customerId: 4, customerNumber: 'C0004' }, { user: forklift })
    for (const item of await stored()) expect(JSON.stringify(item.label)).not.toMatch(/Mario|Rossi/)
  })
})

describe('catalog', () => {
  it('never sends a price with a manual weighing', () => {
    const request = OPERATIONS['weighing.create_manual'].request({ fields: { customer_id: 3, gross_kg: '400', box_count: 5, applied_price_per_kg: '0.15', tare_kg: '16.5' } }, { id: 'x', occurredAt: '2026-11-12T10:00:00.000+01:00' })
    expect(request).toEqual({ method: 'POST', path: '/weighings/manual/', body: { customer_id: 3, gross_kg: '400', box_count: 5, tare_kg: '16.5', occurred_at: '2026-11-12T10:00:00.000+01:00' } })
  })

  it('validates a weighing created offline through its creation (dependency and refs)', async () => {
    resetNetworkForTests({ browserOnline: false })
    const { submit } = harness()
    const created = await submit('weighing.create_manual', { fields: { customer_id: 3, gross_kg: '400' }, customerNumber: 'C0003' }, { user: forklift })
    const validated = await submit('weighing.validate', { weighingOpId: created.opId }, { user: forklift })
    const item = (await stored()).find((entry) => entry.id === validated.opId)
    expect(item).toMatchObject({
      resource: `weighing:op:${created.opId}`,
      dependsOn: [created.opId],
      request: { path: `/weighings/{ref:${created.opId}.id}/validate/`, ifMatch: `{ref:${created.opId}.version}` },
    })
  })

  it('asks for what the server needs', async () => {
    const { submit } = harness()
    await expect(submit('queue.set_status', { status: 'milling' }, { user: tablet })).rejects.toThrow(/ticketId/)
    await expect(submit('customer.update', { customerId: 4, changes: {} }, { user: office })).rejects.toThrow(/changes/)
    await expect(submit('queue.set_status', { ticketId: 1, status: 'milling' }, { user: null })).rejects.toMatchObject({ reason: 'no_session' })
    await expect(submit('nope', {}, { user: office })).rejects.toThrow(/Unknown/)
  })

  it('sends oil in kilos or in liters, never both', () => {
    expect(OPERATIONS['batch.record_oil'].request({ ticketId: 1, batchId: 2, oilKg: '48.1', oilLiters: '52.5' }).body).toEqual({ oil_kg: '48.1' })
    expect(OPERATIONS['batch.record_oil'].request({ ticketId: 1, batchId: 2, oilLiters: '52.5' }).body).toEqual({ oil_liters: '52.5' })
  })
})

describe('conflicts', () => {
  it('offers "apply mine" for a transition only when the server allows it now', () => {
    const item = { type: 'queue.set_status', request: { body: { status: 'milling', expect_status: 'queued' } }, lastError: { code: 'stale_status' } }
    expect(applyMine(item, { status: 'completed', allowed_transitions: ['milling', 'collected'] })).toEqual({ request: { body: { status: 'milling', expect_status: 'completed' } } })
    expect(applyMine(item, { status: 'collected', allowed_transitions: ['completed'] })).toBeNull()
    expect(applyMine(item, { status: 'milling', allowed_transitions: ['completed', 'queued'] })).toBeNull()
  })

  it('offers "apply mine" for a 412 with the current version, not on a validated weighing', () => {
    const oil = { type: 'batch.record_oil', request: { body: { oil_liters: '52.4' } }, lastError: { code: 'version_mismatch' } }
    expect(applyMine(oil, { batch: { version: 6 } })).toEqual({ request: { ifMatch: 6 } })
    const validate = { type: 'weighing.validate', request: { body: {} }, lastError: { code: 'version_mismatch' } }
    expect(applyMine(validate, { is_validated: false, version: 4 })).toEqual({ request: { ifMatch: 4 } })
    expect(applyMine(validate, { is_validated: true, version: 4 })).toBeNull()
    expect(applyMine({ ...validate, lastError: { code: 'weighing_validated' } }, { is_validated: false })).toBeNull()
  })

  it('merges a customer by itself when the server changed other fields (412)', async () => {
    const fetchMock = vi.fn().mockResolvedValue(json({ id: 4, version: 5, phone: '111', email: 'new@example.com' }))
    vi.stubGlobal('fetch', fetchMock)
    const { submit, calls, onConflict } = harness((_request, call) => {
      if (call === 1) throw refusal(412, { code: 'version_mismatch', current_version: 5 })
      return ok({ id: 4, version: 6 })
    })
    const result = await submit('customer.update', { customerId: 4, version: 3, changes: { phone: '333' }, base: { phone: '111' } }, { user: office })
    expect(result).toMatchObject({ ok: true, data: { version: 6 } })
    expect(onConflict).not.toHaveBeenCalled()
    expect(calls[1]).toMatchObject({ ifMatch: 5, body: { phone: '333' } })
    expect(calls[1].idempotencyKey).not.toBe(calls[0].idempotencyKey) // a stored 412 would be replayed
    expect(fetchMock.mock.calls[0][0]).toBe('/api/v1/customers/4/')
    expect(JSON.stringify(await stored())).not.toMatch(/333|111/)
  })

  it('leaves the dialog the fields both sides changed', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(json({ id: 4, version: 5, phone: '222' })))
    const { submit, onConflict, outbox } = harness(() => { throw refusal(412, { code: 'version_mismatch' }) })
    const result = await submit('customer.update', { customerId: 4, version: 3, changes: { phone: '333' }, base: { phone: '111' } }, { user: office })
    expect(result).toMatchObject({ conflict: true })
    expect(onConflict).toHaveBeenCalledWith(result.opId)
    // in memory only: a conflict of an online edit never wrote the customer's data to disk
    expect(await stored()).toEqual([])
    expect((await outbox.get(result.opId)).state).toBe('conflict')
  })

  it('compares with fingerprints on disk, and sends every overlap to the dialog without them', async () => {
    vi.stubGlobal('isSecureContext', true)
    const { fingerprintFields } = await import('../fingerprint')
    const item = { id: 'op', request: { body: { phone: '333', city: 'Bari', email: 'x@y.it' } }, baseFingerprints: await fingerprintFields({ phone: '111', city: 'Roma', email: '' }, 'op') }
    expect(JSON.stringify(item.baseFingerprints)).not.toMatch(/111|Roma/)
    expect(await mergeFields(item, { phone: '111', city: 'Lecce', email: 'x@y.it' })).toEqual({ body: { phone: '333' }, overlaps: ['city'], auto: ['phone'], same: ['email'] })

    // plain HTTP (production): no crypto.subtle, the same fingerprints from the JavaScript
    // SHA-256, so the merge works there too
    vi.stubGlobal('isSecureContext', false)
    const plain = await fingerprintFields({ phone: '111', city: 'Roma', email: '' }, 'op')
    expect(plain).toEqual(item.baseFingerprints)
    expect(await mergeFields({ ...item, baseFingerprints: plain }, { phone: '111', city: 'Lecce', email: 'x@y.it' })).toEqual({ body: { phone: '333' }, overlaps: ['city'], auto: ['phone'], same: ['email'] })
    // without any starting value every difference is an overlap
    expect((await mergeFields({ ...item, baseFingerprints: null }, { phone: '111', city: 'Lecce', email: 'x@y.it' })).overlaps).toEqual(['phone', 'city'])
  })

  it('turns "apply mine" on a completion whose partita has oil into a PATCH of its batch (52,4 L over 50,0)', () => {
    const item = {
      type: 'queue.set_status',
      request: { method: 'POST', path: '/queue-tickets/7/set-status/', body: { status: 'completed', expect_status: 'milling', oil_liters: '52.4' } },
      label: { key: 'offline.ops.set_status', params: { number: 12, status: 'completed', liters: '52.4' } },
      lastError: { code: 'has_oil', batchId: 4, batchVersion: 3 },
    }
    const change = { type: 'batch.record_oil', record: 'batch:4', request: { method: 'PATCH', path: '/milling-batches/4/', body: { oil_liters: '52.4' }, ifMatch: 3 }, label: { key: 'offline.ops.record_oil', params: { number: 12, oil: '52.4', oilUnit: 'l' } } }
    expect(applyMine(item, { status: 'completed', allowed_transitions: ['collected'], batch: null })).toEqual(change)
    // the GET of the dialog is fresher than the 409
    expect(applyMine(item, { status: 'completed', batch: { id: 4, version: 5, oil_liters: '50.0' } }).request.ifMatch).toBe(5)
    // without oil a completion already done has nothing to apply
    expect(applyMine({ ...item, request: { body: { status: 'completed' } } }, { status: 'completed', batch: { id: 4, version: 5 } })).toBeNull()
  })
})

describe('preconditions in a row (MEDIO 4)', () => {
  it('names the version the earlier operation will leave: assign then validate do not share an If-Match', async () => {
    resetNetworkForTests({ browserOnline: false })
    const { outbox, submit, calls } = harness((request) => (request.path.endsWith('/assign-customer/') ? ok({ id: 9, version: 4 }) : ok({ id: 9, version: 5 })))
    const assign = await submit('weighing.assign_customer', { weighingId: 9, version: 3, customerId: 4, customerNumber: 'C0004' }, { user: forklift })
    const validate = await submit('weighing.validate', { weighingId: 9, version: 3 }, { user: forklift })
    const item = (await stored()).find((entry) => entry.id === validate.opId)
    expect(item.request.ifMatch).toBe(`{ref:${assign.opId}.version|3}`)

    resetNetworkForTests({ browserOnline: true })
    outbox.bindUser(forklift.id)
    await outbox.flush()
    expect(calls.map((call) => [call.path, call.ifMatch])).toEqual([['/weighings/9/assign-customer/', 3], ['/weighings/9/validate/', '4']])
  })

  it('falls back to the page\'s version when the earlier operation is discarded', async () => {
    resetNetworkForTests({ browserOnline: false })
    const { outbox, submit, calls } = harness(() => ok({ id: 9, version: 4 }))
    const assign = await submit('weighing.assign_customer', { weighingId: 9, version: 3, customerId: 4 }, { user: forklift })
    await submit('weighing.validate', { weighingId: 9, version: 3 }, { user: forklift })
    await outbox.discard(assign.opId)
    resetNetworkForTests({ browserOnline: true })
    outbox.bindUser(forklift.id)
    await outbox.flush()
    expect(calls.map((call) => call.ifMatch)).toEqual(['3'])
  })

  it('chains after a creation too: create, assign and validate a weighing made offline', async () => {
    resetNetworkForTests({ browserOnline: false })
    const { submit } = harness()
    const created = await submit('weighing.create_manual', { fields: { customer_id: 3, gross_kg: '400' } }, { user: office })
    const assign = await submit('weighing.assign_customer', { weighingOpId: created.opId, customerId: 4 }, { user: office })
    const validate = await submit('weighing.validate', { weighingOpId: created.opId }, { user: office })
    const items = await stored()
    expect(items.find((entry) => entry.id === assign.opId).request.ifMatch).toBe(`{ref:${created.opId}.version}`)
    expect(items.find((entry) => entry.id === validate.opId).request.ifMatch).toBe(`{ref:${assign.opId}.version}`)
  })
})

describe('operations made in the same millisecond (two quick taps)', () => {
  it('keep the order they were made in, and each If-Match names the one just before', async () => {
    vi.useFakeTimers({ now: Date.parse('2026-11-12T10:00:00+01:00'), toFake: ['Date'] }) // the clock never moves
    try {
      resetNetworkForTests({ browserOnline: false })
      const { outbox, submit, calls } = harness((request, call) => ok({ id: 9, version: 3 + call }))
      const made = []
      for (const params of [
        { weighingId: 9, version: 3, customerId: 4 },
        { weighingId: 9, version: 3, customerId: 5 },
        { weighingId: 9, version: 3, customerId: 6 },
      ]) made.push((await submit('weighing.assign_customer', params, { user: forklift })).opId)
      made.push((await submit('weighing.validate', { weighingId: 9, version: 3 }, { user: forklift })).opId)
      // and two at once, racing: the second waits for the first to be added
      const [racingA, racingB] = await Promise.all([
        submit('weighing.assign_customer', { weighingId: 9, version: 3, customerId: 7 }, { user: forklift }),
        submit('weighing.assign_customer', { weighingId: 9, version: 3, customerId: 8 }, { user: forklift }),
      ])
      made.push(racingA.opId, racingB.opId)

      const items = await outbox.all()
      expect(new Set(items.map((item) => item.createdAt)).size).toBe(1)
      expect(items.map((item) => item.id)).toEqual(made)
      expect(items.map((item) => item.request.ifMatch)).toEqual([3, ...made.slice(0, -1).map((id) => `{ref:${id}.version|3}`)])

      resetNetworkForTests({ browserOnline: true })
      outbox.bindUser(forklift.id)
      await outbox.flush()
      expect(calls.map((call) => call.body.customer_id ?? 'validate')).toEqual([4, 5, 6, 'validate', 7, 8])
      expect(calls.map((call) => String(call.ifMatch))).toEqual(['3', '4', '5', '6', '7', '8'])
    } finally {
      vi.useRealTimers()
    }
  })
})

describe('enqueue contract (WP1)', () => {
  it("sends the suggestion's weighings; a 400 nothing_to_enqueue is an error the operator sees", async () => {
    const { submit, calls, outbox } = harness(() => { throw refusal(400, { code: 'nothing_to_enqueue', detail: 'Nessuna pesata libera.' }) })
    await expect(submit('queue.enqueue_weighings', { customerId: 3 }, { user: tablet })).rejects.toMatchObject({ name: 'OfflineError', reason: 'missing_weighing_ids' })
    await expect(submit('queue.enqueue_weighings', { customerId: 3, weighingIds: [11, 12], group: { is_organic: false } }, { user: tablet })).rejects.toMatchObject({ status: 400, code: 'nothing_to_enqueue' })
    expect(calls[0].body).toEqual({ customer_id: 3, weighing_ids: [11, 12], is_organic: false })
    expect(await outbox.all()).toEqual([])
  })

  it("carries the operator's partita, a new one or the one to join, and nothing for the server's rule", async () => {
    const { submit, calls } = harness(() => ok({ id: 7, queue_number: 3, event_id: 9, attached: true }))
    for (const target of ['new', 7, null]) {
      await submit('queue.enqueue_weighings', { customerId: 3, weighingIds: [11], target }, { user: tablet })
    }
    expect(calls.map((call) => call.body)).toEqual([
      { customer_id: 3, weighing_ids: [11], target: 'new' },
      { customer_id: 3, weighing_ids: [11], target_ticket_id: 7 },
      { customer_id: 3, weighing_ids: [11] },
    ])
  })

  it('translates the refusals of a chosen partita or line and of the devices for a user who does not read Italian', async () => {
    const codes = ['invalid_target', 'partita_without_weighings', 'partita_other_campaign', 'no_weighings', 'source_not_allowed', 'source_ref_required',
      'invalid_line', 'invalid_processing_line']
    try {
      await i18n.changeLanguage('en')
      for (const code of codes) {
        expect(i18n.exists(`offline.codes.${code}`, { lng: 'it' }), `it ${code}`).toBe(true)
        expect(describeError(refusal(409, { detail: 'Dettaglio.', code }), 'Save failed.'), code).toBe(i18n.t(`offline.codes.${code}`))
      }
    } finally {
      await i18n.changeLanguage('it')
    }
  })
})
