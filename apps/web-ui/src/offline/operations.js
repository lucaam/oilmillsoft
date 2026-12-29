// Catalog of the operations that work offline (docs/specs/fase-2-ux-offline.md §3.1, §3.3):
// for each type its endpoint, resource (the order of the outbox), precondition, personal data,
// TTL and coalescing. Pages never build these requests: they call submit(type, params), online
// and offline alike, through useOfflineOperation().
//
// submit resolves with
//   { ok: true, data, status, alreadyApplied, replayed, code, opId }  the server answered: the
//       page may register its undo (data.event_id), only now;
//   { queued: true, opId }       it waits on this device (network, earlier operations): no undo,
//       the outbox panel offers "Discard";
//   { conflict: true, opId, code }  the data changed meanwhile: the ConflictModal opens;
// and rejects with the ApiError of a refusal (400, 404, 422, 403, capacity_full), an
// OfflineError when it cannot even wait (offline without the right to keep personal data on
// the device, too many operations waiting), a NetworkError for personal data that cannot wait.
//
// Labels carry numbers and codes only (#12, P-182, C0012), never names. Bodies carry only what
// the server needs (§3.8): ids, states, kilos, litres and times; for customers the changed
// fields only, or the filled ones of a new customer.
import { can } from '../capabilities'
import { ApiError, NetworkError, OfflineError, apiFetch } from '../lib/api'
import { canonical, fingerprintFields, matchesFingerprint } from './fingerprint'
import { uuidv4 } from './ids'
import { isBrowserOffline, toServerIso } from './network'
import { expiryFor } from './outbox'

const compact = (object) => Object.fromEntries(Object.entries(object).filter(([, value]) => value !== undefined && value !== null))
const pickKeys = (source, keys) => Object.fromEntries(keys.filter((key) => source?.[key] !== undefined).map((key) => [key, source[key]]))
const nonEmpty = (source) => Object.fromEntries(Object.entries(source || {}).filter(([, value]) => value !== undefined && value !== null && value !== ''))

function need(params, ...keys) {
  for (const key of keys) {
    if (params?.[key] === undefined || params[key] === null || params[key] === '') {
      throw new TypeError(`Offline operation: "${key}" is required`)
    }
  }
}

export const MANUAL_WEIGHING_FIELDS = Object.freeze(['customer_id', 'gross_kg', 'box_count', 'tare_kg', 'tare_confirmed', 'net_kg', 'movement_type', 'occurred_at'])
export const GROUP_FIELDS = Object.freeze(['is_organic', 'certification', 'certification_name'])

// The oil of a label: the quantity and its unit ('kg' or 'l'), formatted by labels.js with the
// formatter of that unit (a quantity in kg is never shown as litres).
const oilLabel = (params) => (params.oilKg !== undefined && params.oilKg !== null
  ? { oil: params.oilKg, oilUnit: 'kg' }
  : params.oilLiters !== undefined && params.oilLiters !== null ? { oil: params.oilLiters, oilUnit: 'l' } : {})
const oilLabelOfBody = (body) => (body?.oil_kg != null ? { oil: body.oil_kg, oilUnit: 'kg' } : body?.oil_liters != null ? { oil: body.oil_liters, oilUnit: 'l' } : {})
// labels stored before the unit existed carry `liters`
const withoutOil = ({ liters: _liters, oil: _oil, oilUnit: _unit, ...rest } = {}) => rest

const queueUndo = (result) => (result?.eventId
  ? { endpoint: '/queue-tickets/undo/', method: 'POST', body: { event_id: result.eventId } }
  : null)

// Where an enqueue goes, as the server reads it: a new partita, or the partita to join.
export const enqueueTarget = (target) => {
  if (target === 'new') return { target: 'new' }
  return Number.isInteger(target) && target > 0 ? { target_ticket_id: target } : {}
}

// oil_kg or oil_liters, never both (the backend refuses both, F1)
const oilBody = (params) => (params.oilKg !== undefined && params.oilKg !== null ? { oil_kg: params.oilKg } : { oil_liters: params.oilLiters })

// A weighing known to the server, or one created offline (its id comes with the answer of the
// creation: one level of dependency, §3.3).
function weighingTarget(params) {
  if (params.weighingOpId) {
    return {
      resource: `weighing:op:${params.weighingOpId}`,
      path: `{ref:${params.weighingOpId}.id}`,
      ifMatch: params.version ?? `{ref:${params.weighingOpId}.version}`,
      dependsOn: [params.weighingOpId],
    }
  }
  return { resource: `weighing:${params.weighingId}`, path: String(params.weighingId), ifMatch: params.version ?? null, dependsOn: [] }
}

const requireWeighing = (params) => {
  if (!params.weighingOpId) need(params, 'weighingId')
}

// The liters of a completion still waiting go into it (one request: I6), or replace the liters
// still waiting.
function coalesceOil(existing, incoming) {
  const oil = incoming.request.body
  if (existing.type === 'batch.record_oil') {
    return {
      // the version the first edit started from (the incoming one may point at this very item)
      request: { ...existing.request, body: oil, ifMatch: existing.request.ifMatch },
      label: incoming.label,
    }
  }
  if (existing.type === 'queue.set_status' && existing.request.body?.status === 'completed') {
    const { oil_liters: _liters, oil_kg: _kg, ...transition } = existing.request.body
    return {
      request: { ...existing.request, body: { ...transition, ...oil } },
      label: { ...existing.label, params: { ...withoutOil(existing.label.params), ...oilLabelOfBody(oil) } },
    }
  }
  return null
}

// Two edits of the same customer still waiting: one PATCH with both differences. The first
// edit's If-Match and starting values stay (the later edit started from the first one's view).
function coalesceCustomer(existing, incoming) {
  if (existing.type !== 'customer.update') return null
  const body = { ...existing.request.body, ...incoming.request.body }
  return {
    request: { ...existing.request, body },
    baseFingerprints: existing.baseFingerprints || incoming.baseFingerprints
      ? { ...(incoming.baseFingerprints || {}), ...(existing.baseFingerprints || {}) }
      : null,
    label: { ...existing.label, params: { ...existing.label.params, count: Object.keys(body).length } },
  }
}

export const OPERATIONS = Object.freeze({
  'queue.set_status': {
    validate: (params) => need(params, 'ticketId', 'status'),
    resource: (params) => `ticket:${params.ticketId}`,
    request: (params, context) => ({
      method: 'POST',
      path: `/queue-tickets/${params.ticketId}/set-status/`,
      body: compact({
        // the extra fields a guard adds (the override reason of a guarded start): never
        // `status`, `expect_status` or the oil, which follow
        ...(params.extra && typeof params.extra === 'object' ? params.extra : {}),
        status: params.status,
        expect_status: params.expectStatus,
        occurred_at: params.occurredAt ?? context.occurredAt,
        oil_liters: params.oilKg != null ? undefined : params.oilLiters,
        oil_kg: params.oilKg,
      }),
    }),
    label: (params) => ({ key: 'offline.ops.set_status', params: compact({ number: params.queueNumber ?? '—', status: params.status, ...oilLabel(params) }) }),
    undo: queueUndo,
    conflict: 'ticket',
  },
  'queue.enqueue_weighings': {
    // the suggestion's deliveries: the server enqueues the free ones among them; 409
    // already_enqueued only when all of them are in one partita; 400 nothing_to_enqueue else
    // Without the list (a suggestion read before WP1 sent `weighing_ids`) the operation is
    // refused here, with a message: never the first `weighing_id` alone, which would leave the
    // other deliveries out of the partita.
    validate: (params) => {
      need(params, 'customerId')
      const ids = params.weighingIds
      if (!Array.isArray(ids) || ids.length === 0 || !ids.every((id) => Number.isInteger(id) && id > 0)) throw new OfflineError('missing_weighing_ids')
    },
    resource: (params) => `enqueue:customer:${params.customerId}`,
    // `target`: 'new', or the id of a partita to join; without it the server's rule decides
    request: (params) => ({
      method: 'POST',
      path: '/queue-tickets/enqueue-weighings/',
      body: { customer_id: params.customerId, weighing_ids: [...params.weighingIds], ...pickKeys(params.group, GROUP_FIELDS), ...enqueueTarget(params.target) },
    }),
    label: (params) => ({ key: 'offline.ops.enqueue_weighings', params: { customer: params.customerNumber ?? '—' } }),
    undo: queueUndo,
    conflict: null,
  },
  'queue.enqueue_manual': {
    validate: (params) => need(params, 'customerId'),
    resource: (params) => `enqueue:customer:${params.customerId}`,
    request: (params) => ({
      method: 'POST',
      path: '/queue-tickets/enqueue-customer/',
      body: compact({ customer_id: params.customerId, olives_kg: params.olivesKg }),
    }),
    label: (params) => ({ key: 'offline.ops.enqueue_manual', params: { customer: params.customerNumber ?? '—' } }),
    undo: queueUndo,
    conflict: null,
  },
  'batch.record_oil': {
    validate: (params) => need(params, 'ticketId', 'batchId'),
    // ordered on the ticket (after a completion still waiting, and coalesced into it), but its
    // precondition is about the BATCH: an If-Match chain only follows earlier batch PATCHes
    // (the set-status answer has no batch version: chaining to it would send no If-Match)
    resource: (params) => `ticket:${params.ticketId}`,
    record: (params) => `batch:${params.batchId}`,
    request: (params) => ({ method: 'PATCH', path: `/milling-batches/${params.batchId}/`, body: oilBody(params), ifMatch: params.version ?? null }),
    label: (params) => ({ key: 'offline.ops.record_oil', params: { number: params.queueNumber ?? '—', oil: '—', ...oilLabel(params) } }),
    coalesce: coalesceOil,
    conflict: 'ticket',
  },
  'weighing.create_manual': {
    validate: (params) => need(params?.fields, 'customer_id'),
    resource: (_params, context) => `weighing:op:${context.id}`,
    request: (params, context) => ({
      method: 'POST',
      path: '/weighings/manual/',
      // never a price: prices are online only (§3.1)
      body: { ...pickKeys(params.fields, MANUAL_WEIGHING_FIELDS), occurred_at: params.fields.occurred_at ?? context.occurredAt },
    }),
    label: (params) => ({ key: 'offline.ops.create_weighing', params: { customer: params.customerNumber ?? '—', kg: params.fields?.gross_kg ?? '—' } }),
    conflict: null,
  },
  'weighing.assign_customer': {
    // the quick creation from the forklift: first and last name only (§3.8)
    personal: (params) => Boolean(params.createCustomer),
    persistCapability: 'weighings.manage',
    validate: (params) => {
      requireWeighing(params)
      if (!params.createCustomer) need(params, 'customerId')
    },
    resource: (params) => weighingTarget(params).resource,
    dependsOn: (params) => weighingTarget(params).dependsOn,
    request: (params) => {
      const target = weighingTarget(params)
      return {
        method: 'POST',
        path: `/weighings/${target.path}/assign-customer/`,
        body: params.createCustomer
          // quick creation (name only) for every role: without the flag the backend validates a
          // full customer for the office and refuses it (400 address)
          ? { create_customer: { first_name: params.createCustomer.first_name ?? '', last_name: params.createCustomer.last_name ?? '', quick_create: true } }
          : { customer_id: params.customerId },
        ifMatch: target.ifMatch,
      }
    },
    label: (params) => ({
      key: params.createCustomer ? 'offline.ops.assign_new_customer' : 'offline.ops.assign_customer',
      params: { weighing: params.weighingId ?? '—', customer: params.customerNumber ?? '—' },
    }),
    conflict: 'weighing',
  },
  'weighing.validate': {
    validate: requireWeighing,
    resource: (params) => weighingTarget(params).resource,
    dependsOn: (params) => weighingTarget(params).dependsOn,
    request: (params) => {
      const target = weighingTarget(params)
      return { method: 'POST', path: `/weighings/${target.path}/validate/`, body: {}, ifMatch: target.ifMatch }
    },
    label: (params) => ({ key: 'offline.ops.validate_weighing', params: { weighing: params.weighingId ?? '—' } }),
    conflict: 'weighing',
  },
  'customer.create': {
    personal: true,
    persistCapability: 'offline.customer_ops',
    validate: (params) => {
      if (!params?.fields || typeof params.fields !== 'object') throw new TypeError('Offline operation: "fields" is required')
    },
    resource: (_params, context) => `customer:op:${context.id}`,
    request: (params) => ({ method: 'POST', path: '/customers/', body: nonEmpty(params.fields) }),
    label: (params) => ({ key: 'offline.ops.create_customer', params: { customer: params.fields?.customer_number || '—' } }),
    conflict: null,
  },
  'customer.update': {
    personal: true,
    persistCapability: 'offline.customer_ops',
    validate: (params) => {
      need(params, 'customerId')
      if (!params.changes || Object.keys(params.changes).length === 0) throw new TypeError('Offline operation: "changes" is required')
    },
    resource: (params) => `customer:${params.customerId}`,
    request: (params) => ({ method: 'PATCH', path: `/customers/${params.customerId}/`, body: { ...params.changes }, ifMatch: params.version ?? null }),
    // the starting values of the changed fields: fingerprints on disk, values in memory
    base: (params) => (params.base ? pickKeys(params.base, Object.keys(params.changes)) : null),
    label: (params) => ({ key: 'offline.ops.update_customer', params: { customer: params.customerNumber ?? '—', count: Object.keys(params.changes).length } }),
    coalesce: coalesceCustomer,
    autoMerge: true,
    conflict: 'customer',
  },
})

export const OPERATION_TYPES = Object.freeze(Object.keys(OPERATIONS))

// Field by field against the server's current record: a field the server did not touch since
// my starting value merges by itself; one it changed too is an overlap for the dialog; one it
// already has is dropped. Without starting values (an operation stored before the JavaScript
// SHA-256 existed, on plain HTTP) every difference is an overlap.
export async function mergeFields(item, server) {
  const body = item.request?.body || {}
  const merged = {}
  const overlaps = []
  const auto = []
  const same = []
  for (const [field, mine] of Object.entries(body)) {
    const current = server?.[field]
    if (canonical(mine) === canonical(current)) {
      same.push(field)
      continue
    }
    let untouched = false
    if (item.baseValues && Object.hasOwn(item.baseValues, field)) {
      untouched = canonical(item.baseValues[field]) === canonical(current)
    } else if (item.baseFingerprints?.[field]) {
      untouched = (await matchesFingerprint(item.baseFingerprints[field], current)) === true
    }
    if (untouched) {
      merged[field] = mine
      auto.push(field)
    } else {
      overlaps.push(field)
    }
  }
  return { body: merged, overlaps, auto, same }
}

// The id in `/customers/12/`, `/weighings/34/validate/`, `ticket:56`.
export const idFromPath = (path) => String(path || '').match(/\/(\d+)\//)?.[1] ?? null
export const ticketIdOf = (item) => String(item.resource || '').match(/^ticket:(\d+)$/)?.[1] ?? null

// Where the dialog reads the server's current version (a GET, never stored in the outbox).
export function conflictSource(item) {
  const kind = OPERATIONS[item.type]?.conflict ?? null
  if (kind === 'ticket') {
    const id = ticketIdOf(item)
    return id ? { kind, path: `/queue-tickets/${id}/` } : null
  }
  if (kind === 'weighing') {
    const id = idFromPath(item.request?.path)
    return id ? { kind, path: `/weighings/${id}/` } : null
  }
  if (kind === 'customer') {
    const id = idFromPath(item.request?.path)
    return id ? { kind, path: `/customers/${id}/` } : null
  }
  return null
}

// Can "apply mine" be offered against `server`, and with which change of the operation?
// It is always a new send with a new key (offline/outbox.js replace).
export function applyMine(item, server) {
  const code = item.lastError?.code ?? null
  if (!server) return null
  if (item.type === 'queue.set_status') {
    const body = item.request.body || {}
    const wanted = body.status
    const oil = body.oil_kg != null ? { oil_kg: body.oil_kg } : body.oil_liters != null ? { oil_liters: body.oil_liters } : null
    // a completion with its liters on a partita completed meanwhile (has_oil, or already in
    // that state): "apply mine" corrects the oil of its batch, "52,4 L sovrascrive 50,0"
    const batchId = server.batch?.id ?? item.lastError?.batchId ?? null
    if (wanted === 'completed' && oil && batchId && (code === 'has_oil' || server.status === wanted)) {
      return {
        type: 'batch.record_oil',
        record: `batch:${batchId}`,
        request: { method: 'PATCH', path: `/milling-batches/${batchId}/`, body: oil, ifMatch: server.batch?.version ?? item.lastError?.batchVersion ?? null },
        label: { key: 'offline.ops.record_oil', params: { number: item.label?.params?.number ?? '—', ...oilLabelOfBody(oil) } },
      }
    }
    if (!wanted || server.status === wanted || !(server.allowed_transitions || []).includes(wanted)) return null
    if (!['stale_status', 'transition_not_allowed', 'has_oil', 'conflict'].includes(code)) return null
    return { request: { body: { ...body, expect_status: server.status } } }
  }
  if (code !== 'version_mismatch') return null
  if (item.type === 'batch.record_oil') {
    return server.batch ? { request: { ifMatch: server.batch.version ?? null } } : null
  }
  if (item.type === 'weighing.validate') {
    return server.is_validated ? null : { request: { ifMatch: server.version ?? null } }
  }
  if (item.type === 'weighing.assign_customer') {
    return server.is_validated || server.queue_ticket_id ? null : { request: { ifMatch: server.version ?? null } }
  }
  return null
}

// The automatic merge of a 412 on a customer (§3.6), called by the outbox: null leaves the
// conflict to the dialog.
export async function autoResolve(item, outcome) {
  const definition = OPERATIONS[item.type]
  if (!definition?.autoMerge || outcome.status !== 412) return null
  const source = conflictSource(item)
  if (!source) return null
  const server = await apiFetch(source.path, { timeoutMs: 8000 })
  const merge = await mergeFields(item, server)
  if (merge.overlaps.length > 0) return null
  if (Object.keys(merge.body).length === 0) return { drop: true }
  return { request: { body: merge.body, ifMatch: server?.version ?? null } }
}

// "Edit" of a refused operation reopens the page's own form, prefilled: pages register one
// editor per type (registerOutboxEditor(type, (item) => ...)).
const editors = new Map()
export function registerOutboxEditor(type, editor) {
  editors.set(type, editor)
  return () => {
    if (editors.get(type) === editor) editors.delete(type)
  }
}
export const outboxEditorFor = (type) => editors.get(type) ?? null

// The undo of an operation the outbox sent (§3.7: only after `ok`, with its event_id).
export function undoFor(item) {
  if (item?.state !== 'done' || item.undone) return null
  return OPERATIONS[item.type]?.undo?.(item.result) ?? null
}

let persistenceRequested = false
// Ask the browser not to evict the operations, at the first write kept offline (§3.8).
export function requestPersistentStorage() {
  if (persistenceRequested) return
  persistenceRequested = true
  try {
    globalThis.navigator?.storage?.persist?.()?.catch?.(() => undefined)
  } catch {
    // not supported: the browser decides
  }
}

export function createSubmit(outbox, { onConflict = () => {} } = {}) {
  const queued = (item, paused = false) => {
    requestPersistentStorage()
    outbox.flush()
    return { ok: false, queued: true, opId: item.id, paused, coalesced: Boolean(item.coalesced) }
  }

  return async function submit(type, params = {}, { user, dependsOn = [] } = {}) {
    const definition = OPERATIONS[type]
    if (!definition) throw new TypeError(`Unknown offline operation "${type}"`)
    if (!user?.id) throw new OfflineError('no_session')
    definition.validate?.(params)

    const id = uuidv4()
    const createdAt = Date.now()
    const context = { id, occurredAt: toServerIso(createdAt) }
    const personal = typeof definition.personal === 'function' ? Boolean(definition.personal(params)) : Boolean(definition.personal)
    // personal data stay on the device only for the roles allowed to (§3.1, §3.8)
    const mayPersist = !personal || can(user, definition.persistCapability)
    const request = definition.request(params, context)
    const base = definition.base?.(params) ?? null
    const resource = definition.resource(params, context)
    const body = request.body ?? {}
    const item = {
      id,
      userId: user.id,
      type,
      resource,
      // the record a precondition is about, when it is not the resource that orders it
      record: definition.record?.(params, context) ?? resource,
      dependsOn: [...(definition.dependsOn?.(params) ?? []), ...dependsOn],
      // with an earlier operation on the same record still waiting (assign then validate a
      // weighing), the outbox names the version that one leaves (add: chainIfMatch)
      request: { ...request, body, ifMatch: request.ifMatch ?? null },
      label: definition.label(params),
      personal,
      baseFingerprints: base ? await fingerprintFields(base, id) : null,
      fingerprintSalt: id,
      createdAt,
      queuedAt: context.occurredAt,
      expiresAt: expiryFor({ personal, createdAt, body }),
    }

    const offline = isBrowserOffline()
    if (offline && !mayPersist) throw new OfflineError('offline')
    // with personal data: in memory while the first send is in flight, on disk only if it fails
    const inMemory = personal && !offline
    const stored = await outbox.add(inMemory ? { ...item, volatile: true, baseValues: base } : item, {
      coalesce: definition.coalesce ?? null,
      allowPersist: mayPersist,
      chainIfMatch: true,
    })
    if (offline) return queued(stored)

    const outcome = await outbox.sendNow(stored.id)
    const current = outcome.item ?? stored
    if (outcome.state === 'done') {
      await outbox.remove(current.id)
      return {
        ok: true,
        queued: false,
        opId: current.id,
        status: outcome.outcome.status,
        data: outcome.response?.data ?? outcome.error?.data ?? null,
        alreadyApplied: Boolean(outcome.outcome.alreadyApplied),
        replayed: Boolean(outcome.outcome.replayed),
        code: outcome.outcome.code ?? null,
      }
    }
    if (outcome.state === 'conflict') {
      onConflict(current.id)
      return { ok: false, conflict: true, opId: current.id, code: outcome.outcome?.code ?? null }
    }
    if (outcome.state === 'failed') {
      await outbox.remove(current.id)
      throw outcome.error ?? new ApiError(outcome.outcome?.code || 'failed', outcome.outcome?.status ?? 0, null)
    }
    if (outcome.state === 'missing') return { ok: false, queued: false, discarded: true, opId: stored.id }
    // retry, paused, queued behind earlier operations, claimed by another tab
    if (current.volatile) {
      if (!mayPersist) {
        await outbox.remove(current.id)
        throw outcome.error ?? new NetworkError('network')
      }
      await outbox.persist(current.id)
    }
    return queued(current, outcome.state === 'paused')
  }
}
