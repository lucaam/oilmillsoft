// Outbox of the operations not sent yet (docs/specs/fase-2-ux-offline.md §3.3, §3.6, §3.8).
// An item is a write to replay: its id is the Idempotency-Key, sent unchanged at every attempt,
// so a retry after a lost answer never applies the operation twice.
//   - one send at a time, oldest first; an item waits for the earlier items on its `resource`
//     and for its `dependsOn` (which may carry `{ref:<opId>.<field>}` in path and If-Match);
//   - network errors, timeouts, 408, 429 and 5xx retry with backoff 2-4-8-…-60 s, at most 20
//     attempts; online/resync resets the counter;
//   - answers are classified as in §3.6 (done · conflict · failed · paused);
//   - items of other users stay untouched: only their author sends them;
//   - items expire after 48 h (24 h with personal data, whose body is then deleted); the body
//     of a done item is deleted at once, the item stays 10 minutes for the outbox panel.
// The engine is plain JavaScript: offline/runtime.js wires the device's instance, the tests
// build their own with a fake `send` and clock.
import { ApiError, NetworkError, OfflineError } from '../lib/api'
import { memoryStore, objectStore } from './db'
import { tabId, uuidv4 } from './ids'

const HOUR_MS = 60 * 60 * 1000
export const OUTBOX_LIMIT = 500
export const MAX_ATTEMPTS = 20
export const TTL_MS = 48 * HOUR_MS
export const PERSONAL_TTL_MS = 24 * HOUR_MS
export const DONE_RETENTION_MS = 10 * 60 * 1000
// a claim outlives the request timeout (15 s): a tab that dies mid-send frees its item later
export const CLAIM_MS = 45_000

// 2 s after the first failure, then doubling up to a minute
export function backoffMs(attempt) {
  return Math.min(60_000, 2000 * 2 ** Math.max(0, attempt - 1))
}

const RETRY_STATUSES = new Set([408, 429])
const AUTO_DONE_CODES = new Set(['already_enqueued'])
const RETRIABLE_FAILURES = new Set(['capacity_full'])

// §3.6: what an answer means for the item.
//   done      2xx (also replayed or already_applied), 409 already_enqueued
//   conflict  409 (stale_status, has_oil, transition_not_allowed, ...), 412 version_mismatch
//   failed    400, 404, 410, 422, 409 capacity_full (retriable with a new key)
//   auth      401/403: the session is verified before deciding (paused or failed)
//   retry     408, 429, 5xx
export function classify({ status, data = null, headers = null }) {
  const code = (data && typeof data === 'object' && typeof data.code === 'string') ? data.code : null
  if (status >= 200 && status < 300) {
    return {
      state: 'done',
      status,
      code,
      alreadyApplied: Boolean(data?.already_applied),
      replayed: headers?.get?.('Idempotent-Replayed') === 'true',
    }
  }
  if (status === 409 && AUTO_DONE_CODES.has(code)) return { state: 'done', status, code, alreadyApplied: true, replayed: false }
  if (status === 409 && RETRIABLE_FAILURES.has(code)) return { state: 'failed', status, code, retriable: true }
  if (status === 409 || status === 412) return { state: 'conflict', status, code: code ?? (status === 412 ? 'version_mismatch' : 'conflict') }
  if (status === 401 || status === 403) return { state: 'auth', status, code }
  if (RETRY_STATUSES.has(status) || status >= 500) return { state: 'retry', status, code }
  return { state: 'failed', status, code, retriable: false }
}

export function classifyError(error) {
  if (error instanceof ApiError) return classify({ status: error.status, data: error.data, headers: error.headers })
  if (error instanceof NetworkError || error instanceof OfflineError) return { state: 'retry', status: 0, code: error.reason || 'network' }
  return { state: 'failed', status: 0, code: 'client_error', retriable: false }
}

// What stays of an answer: ids and numbers only, never the body (it may carry personal data).
function summarize(outcome, data) {
  const body = data && typeof data === 'object' ? data : {}
  return {
    status: outcome.status,
    code: outcome.code ?? null,
    alreadyApplied: Boolean(outcome.alreadyApplied),
    replayed: Boolean(outcome.replayed),
    eventId: body.event_id ?? null,
    id: body.queue_ticket_id ?? body.id ?? null,
    version: body.version ?? null,
    queueNumber: body.queue_number ?? null,
  }
}

// Field names of a 400, without the messages (they may quote the values).
function errorSummary(outcome, data) {
  const fields = data && typeof data === 'object' && !Array.isArray(data)
    ? Object.keys(data).filter((key) => !['detail', 'code'].includes(key))
    : []
  return { status: outcome.status, code: outcome.code ?? null, fields }
}

const REF = /\{ref:([0-9a-f-]{36})\.([A-Za-z_]+)\}/g

// `{ref:<opId>.id}` -> the id in the answer of that operation; null while it is unknown.
export function resolveRefs(value, items) {
  if (typeof value !== 'string' || !value.includes('{ref:')) return value
  let resolved = true
  const text = value.replace(REF, (_match, id, field) => {
    const result = items.find((item) => item.id === id)?.result
    const found = result?.[field]
    if (found === null || found === undefined) {
      resolved = false
      return ''
    }
    return String(found)
  })
  return resolved ? text : null
}

const byOrder = (a, b) => (a.createdAt - b.createdAt) || String(a.id).localeCompare(String(b.id))
const isEarlier = (a, b) => byOrder(a, b) < 0
const ACTIVE = new Set(['pending', 'sending'])
const STUCK = new Set(['conflict', 'failed', 'expired'])

const inFlight = (item, at) => item.state === 'sending' && (item.claimedUntil ?? 0) > at

function claimable(item, at) {
  if (item.state === 'pending') return !item.nextAttemptAt || item.nextAttemptAt <= at
  return item.state === 'sending' && (item.claimedUntil ?? 0) <= at
}

// Ready to send: claimable, not expired, earlier items of its resource done, dependencies done
// with an answer for its refs.
export function isReady(item, items, at) {
  if (!claimable(item, at)) return false
  if (item.expiresAt && item.expiresAt <= at) return false
  if (items.some((other) => other.id !== item.id && other.resource === item.resource && isEarlier(other, item) && other.state !== 'done')) return false
  for (const dependency of item.dependsOn || []) {
    if (items.find((other) => other.id === dependency)?.state !== 'done') return false
  }
  // If-Match refs are soft (an answer without `version` sends no precondition), path refs are not
  return resolveRefs(item.request?.path, items) !== null
}

function blocked(item, items) {
  if (items.some((other) => other.resource === item.resource && isEarlier(other, item) && STUCK.has(other.state))) return true
  return (item.dependsOn || []).some((dependency) => {
    const found = items.find((other) => other.id === dependency)
    return !found || STUCK.has(found.state)
  })
}

export function createOutbox({
  store = objectStore('outbox'),
  volatile = memoryStore('id'),
  send,
  now = Date.now,
  lease = null,
  signal = null,
  isOffline = () => false,
  // (userId) -> 'valid' | 'invalid' | 'unknown': the session behind a 401/403
  verifySession = async () => 'unknown',
  onSessionLost = () => {},
  // (item, outcome) -> null | { drop: true } | { request }: the automatic merge of a 412
  autoResolve = null,
  autoSchedule = true,
  owner = tabId(),
} = {}) {
  if (typeof send !== 'function') throw new TypeError('createOutbox needs send()')
  let userId = null
  let paused = false
  let progress = null
  let running = null
  let rerun = false
  let resetRequested = false
  let wakeTimer = null
  const listeners = new Set()

  const storeOf = (item) => (item.volatile ? volatile : store)

  async function all() {
    const [stored, inMemory] = await Promise.all([store.getAll().catch(() => []), volatile.getAll()])
    return [...stored, ...inMemory.map((item) => ({ ...item, volatile: true }))].sort(byOrder)
  }

  const mineOf = (items, id = userId) => items.filter((item) => item.userId === id)

  function notify() {
    listeners.forEach((listener) => {
      try {
        listener()
      } catch (error) {
        console.error('[outbox] listener failed', error)
      }
    })
  }

  function changed() {
    notify()
    signal?.post('changed')
  }

  async function get(id) {
    const stored = await store.get(id).catch(() => null)
    if (stored) return stored
    const inMemory = await volatile.get(id)
    return inMemory ? { ...inMemory, volatile: true } : null
  }

  async function add(item, { coalesce = null, allowPersist = true } = {}) {
    const items = await all()
    if (items.filter((other) => other.state !== 'done').length >= OUTBOX_LIMIT) throw new OfflineError('outbox_full')
    const last = items.filter((other) => other.userId === item.userId && other.resource === item.resource).at(-1)
    if (coalesce && last && !last.volatile && (!item.volatile || allowPersist)) {
      let applied = false
      const merged = await store.update(last.id, (current) => {
        if (!current || current.state !== 'pending' || current.everSent || current.claimedBy) return undefined
        const change = coalesce(current, item)
        if (!change) return undefined
        applied = true
        return { ...current, ...change, id: current.id, createdAt: current.createdAt, expiresAt: Math.max(current.expiresAt, item.expiresAt) }
      })
      if (applied) {
        changed()
        return { ...merged, coalesced: true }
      }
    }
    const record = {
      dependsOn: [],
      state: 'pending',
      attempts: 0,
      everSent: false,
      nextAttemptAt: null,
      claimedBy: null,
      claimedUntil: null,
      result: null,
      lastError: null,
      ...item,
    }
    await storeOf(record).put(record)
    changed()
    return record
  }

  async function settle(claim, outcome, data) {
    const at = now()
    const base = { claimedBy: null, claimedUntil: null, everSent: true, lastAttemptAt: at, attempts: claim.attempts + 1 }
    let change
    if (outcome.state === 'done') {
      change = {
        ...base,
        state: 'done',
        doneAt: at,
        result: summarize(outcome, data),
        request: { ...claim.request, body: null },
        baseFingerprints: null,
        baseValues: null,
        lastError: null,
      }
    } else if (outcome.state === 'retry') {
      change = base.attempts >= MAX_ATTEMPTS
        ? { ...base, state: 'failed', lastError: { status: outcome.status, code: 'network', fields: [] }, retriable: true }
        : { ...base, state: 'pending', nextAttemptAt: at + backoffMs(base.attempts), lastError: { status: outcome.status, code: outcome.code ?? null, fields: [] } }
    } else if (outcome.state === 'paused') {
      change = { ...base, attempts: claim.attempts, state: 'pending', lastError: { status: outcome.status, code: 'session', fields: [] } }
    } else {
      change = { ...base, state: outcome.state, retriable: Boolean(outcome.retriable), lastError: errorSummary(outcome, data) }
    }
    return storeOf(claim).update(claim.id, (current) => (current ? { ...current, ...change } : undefined))
  }

  async function verify(claim, outcome, error) {
    const verdict = await verifySession(claim.userId).catch(() => 'unknown')
    if (verdict === 'invalid') {
      paused = true
      try {
        onSessionLost()
      } catch (hookError) {
        console.error(hookError)
      }
      return { state: 'paused', status: outcome.status, code: 'session' }
    }
    // a rotated CSRF token is a 403 with a valid session: the next attempt reads the new one
    if (verdict === 'valid' && !/csrf/i.test(String(error?.data?.detail || ''))) return { ...outcome, state: 'failed', code: outcome.code ?? 'forbidden', retriable: false }
    return { ...outcome, state: 'retry' }
  }

  // One attempt of one item: claim it (atomic, also between tabs), send, classify, settle.
  async function attempt(item, items, { autoMerged = false } = {}) {
    const at = now()
    let claimed = false
    const claim = await storeOf(item).update(item.id, (current) => {
      if (!current || !claimable(current, at)) return undefined
      claimed = true
      return { ...current, state: 'sending', claimedBy: owner, claimedUntil: at + CLAIM_MS }
    })
    if (!claimed) return { state: 'busy', item }
    notify()
    const path = resolveRefs(claim.request.path, items)
    const ifMatch = resolveRefs(claim.request.ifMatch ?? null, items)
    let response = null
    let error = null
    try {
      response = await send({
        method: claim.request.method,
        path,
        body: claim.request.body ?? undefined,
        ifMatch,
        idempotencyKey: claim.id,
        queuedAt: claim.queuedAt,
      })
    } catch (caught) {
      error = caught
    }
    let outcome = response ? classify(response) : classifyError(error)
    const data = response?.data ?? error?.data ?? null
    if (outcome.state === 'auth') outcome = await verify(claim, outcome, error)
    if (outcome.state === 'conflict' && autoResolve && !autoMerged) {
      let decision = null
      try {
        decision = await autoResolve({ ...claim, request: { ...claim.request, path, ifMatch } }, outcome)
      } catch (resolveError) {
        console.warn('[outbox] automatic merge failed', resolveError)
      }
      if (decision?.drop) {
        const settled = await settle(claim, { state: 'done', status: outcome.status, code: 'merged', alreadyApplied: true }, null)
        changed()
        return { state: 'done', outcome: { ...outcome, state: 'done', code: 'merged', alreadyApplied: true }, item: settled }
      }
      if (decision?.request) {
        await storeOf(claim).update(claim.id, (current) => (current ? { ...current, state: 'pending', claimedBy: null, claimedUntil: null } : undefined))
        const replacement = await replace(claim.id, { request: { ...claim.request, ...decision.request } })
        return attempt(replacement, await all(), { autoMerged: true })
      }
    }
    const settled = await settle(claim, outcome, data)
    changed()
    return { state: outcome.state, outcome, response, error, item: settled }
  }

  // The first send of a new operation, for the page that is waiting (offline/operations.js):
  // 'queued' when it has to wait for earlier operations or the network.
  async function sendNow(id) {
    const item = await get(id)
    if (!item) return { state: 'missing' }
    if (paused || isOffline()) return { state: 'queued', item }
    const items = mineOf(await all(), item.userId)
    if (!isReady(item, items, now())) return { state: 'queued', item }
    return attempt(item, items)
  }

  async function expireAndPurge() {
    const at = now()
    let touched = false
    for (const item of await all()) {
      if (item.state === 'done' && (item.doneAt ?? 0) + DONE_RETENTION_MS <= at) {
        await storeOf(item).delete(item.id)
        touched = true
      } else if (item.state !== 'done' && item.state !== 'expired' && item.expiresAt && item.expiresAt <= at && !inFlight(item, at)) {
        await storeOf(item).update(item.id, (current) => (current ? {
          ...current,
          state: 'expired',
          claimedBy: null,
          claimedUntil: null,
          // personal data never outlive their TTL: only the label (numbers and codes) stays
          ...(current.personal ? { request: { ...current.request, body: null }, baseFingerprints: null, baseValues: null } : {}),
        } : undefined))
        touched = true
      }
    }
    if (touched) changed()
  }

  async function resetRetries() {
    for (const item of mineOf(await all())) {
      if (item.state === 'pending' && (item.attempts || item.nextAttemptAt)) {
        await storeOf(item).update(item.id, (current) => (current?.state === 'pending' ? { ...current, attempts: 0, nextAttemptAt: null } : undefined))
      }
    }
  }

  function scheduleWake(items) {
    if (!autoSchedule) return
    clearTimeout(wakeTimer)
    wakeTimer = null
    if (userId == null || paused) return
    const at = now()
    const times = mineOf(items)
      .map((item) => (item.state === 'pending' ? item.nextAttemptAt : item.state === 'sending' ? item.claimedUntil : null))
      .filter((time) => time && time > at)
    if (times.length === 0) return
    wakeTimer = setTimeout(() => { flush() }, Math.min(...times) - at + 50)
  }

  // One pass: send what is ready, one item at a time, until nothing is ready or a retry says
  // the network (or the server) is down.
  async function pass() {
    let lastItems = []
    try {
      if (userId == null || paused || isOffline()) return
      if (lease && !(await lease.acquire())) return
      await expireAndPurge()
      if (resetRequested) {
        resetRequested = false
        await resetRetries()
      }
      for (let guard = 0; guard < OUTBOX_LIMIT * 2; guard += 1) {
        const mine = mineOf(await all())
        lastItems = mine
        const next = mine.find((item) => isReady(item, mine, now()))
        if (!next) break
        if (!progress) progress = { done: 0, total: mine.filter((item) => ACTIVE.has(item.state)).length }
        if (lease && !(await lease.acquire())) break
        const result = await attempt(next, mine)
        if (result.state === 'busy') continue
        progress = { ...progress, done: progress.done + 1 }
        notify()
        if (result.state === 'retry' || result.state === 'paused' || isOffline() || paused) break
      }
    } finally {
      progress = null
      lastItems = await all().catch(() => lastItems)
      // idle: another tab may take over at once (a frozen tab would otherwise hold it)
      if (lease && !mineOf(lastItems).some((item) => ACTIVE.has(item.state))) await lease.release()
      notify()
      scheduleWake(lastItems)
    }
  }

  async function drain() {
    try {
      do {
        rerun = false
        await pass()
      } while (rerun)
    } finally {
      running = null
    }
  }

  // Send what is ready. Concurrent calls join the running loop (and make it look again); the
  // loop always starts on a later tick, so `running` is set before it can end.
  function flush({ resetBackoff = false } = {}) {
    if (resetBackoff) resetRequested = true
    if (running) {
      rerun = true
      return running
    }
    running = Promise.resolve().then(drain)
    return running
  }

  // A new attempt with a NEW key (§3.6: "apply mine", "retry", "resend" after expiry): the
  // server would replay the stored answer for the old one. It keeps its place in the order;
  // the operations depending on it follow the new id.
  async function replace(id, change = {}) {
    const item = await get(id)
    if (!item) return null
    const items = await all()
    const at = now()
    const next = {
      ...item,
      ...change,
      request: { ...item.request, ...(change.request || {}) },
      id: uuidv4(),
      replaces: id,
      fingerprintSalt: item.fingerprintSalt ?? item.id,
      state: 'pending',
      attempts: 0,
      everSent: false,
      nextAttemptAt: null,
      claimedBy: null,
      claimedUntil: null,
      result: null,
      lastError: null,
      retriable: false,
      expiresAt: at + (item.personal ? PERSONAL_TTL_MS : TTL_MS),
    }
    await storeOf(next).put(next)
    await storeOf(item).delete(id)
    const pattern = `{ref:${id}.`
    for (const dependent of items.filter((other) => (other.dependsOn || []).includes(id))) {
      await storeOf(dependent).update(dependent.id, (current) => (current ? {
        ...current,
        dependsOn: current.dependsOn.map((dependency) => (dependency === id ? next.id : dependency)),
        request: {
          ...current.request,
          path: String(current.request.path).split(pattern).join(`{ref:${next.id}.`),
          ifMatch: typeof current.request.ifMatch === 'string' ? current.request.ifMatch.split(pattern).join(`{ref:${next.id}.`) : current.request.ifMatch,
        },
      } : undefined))
    }
    changed()
    return next
  }

  // "Discard": the item and everything that depends on it (a validation of a weighing that will
  // never exist). Undo of what was not sent is just this.
  async function discard(id) {
    const items = await all()
    const doomed = new Set([id])
    let grew = true
    while (grew) {
      grew = false
      for (const item of items) {
        if (!doomed.has(item.id) && (item.dependsOn || []).some((dependency) => doomed.has(dependency))) {
          doomed.add(item.id)
          grew = true
        }
      }
    }
    for (const item of items.filter((other) => doomed.has(other.id))) await storeOf(item).delete(item.id)
    changed()
    return doomed.size
  }

  // Answered to the waiting page: nothing left to show.
  async function remove(id) {
    const item = await get(id)
    if (item) await storeOf(item).delete(id)
    changed()
  }

  // A personal operation whose first send failed for the network goes to IndexedDB now.
  async function persist(id) {
    const item = await volatile.get(id)
    if (!item) return null
    const { volatile: _volatile, baseValues: _baseValues, ...stored } = item
    await store.put(stored)
    await volatile.delete(id)
    changed()
    return stored
  }

  async function setItem(id, change) {
    const item = await get(id)
    if (!item) return null
    const next = await storeOf(item).update(id, (current) => (current ? { ...current, ...change } : undefined))
    changed()
    return next
  }

  // Logout: this user's items go (only the personal ones when they keep the others for later).
  async function clearUser(id, { personalOnly = false } = {}) {
    let removed = 0
    for (const item of mineOf(await all(), id)) {
      if (personalOnly && !item.personal) continue
      await storeOf(item).delete(item.id)
      removed += 1
    }
    changed()
    return removed
  }

  function displayState(item, items, at) {
    if (item.state === 'pending' || (item.state === 'sending' && (item.claimedUntil ?? 0) <= at)) {
      if (blocked(item, items)) return 'blocked'
      if (paused) return 'paused'
      return 'pending'
    }
    return item.state
  }

  // The current user's items, oldest first, with the state to show.
  async function list() {
    const mine = mineOf(await all())
    const at = now()
    return mine.map((item) => ({ ...item, displayState: displayState(item, mine, at) }))
  }

  async function summary() {
    const items = await all()
    const mine = mineOf(items)
    const at = now()
    const states = mine.map((item) => displayState(item, mine, at))
    const count = (...wanted) => states.filter((state) => wanted.includes(state)).length
    return {
      pending: count('pending', 'sending', 'blocked', 'paused'),
      sending: count('sending'),
      conflicts: count('conflict'),
      failed: count('failed', 'expired'),
      done: count('done'),
      otherUsers: userId == null ? 0 : items.filter((item) => item.userId !== userId && item.state !== 'done').length,
      waitingForLogin: userId == null ? items.filter((item) => item.state !== 'done').length : 0,
      paused,
      progress,
    }
  }

  const unsubscribeSignal = signal?.subscribe((type) => {
    notify()
    if (type === 'changed' || type === 'released') flush()
  })

  return {
    add,
    all,
    get,
    list,
    summary,
    sendNow,
    flush,
    replace,
    discard,
    remove,
    persist,
    setItem,
    clearUser,
    purge: expireAndPurge,
    subscribe(listener) {
      listeners.add(listener)
      return () => listeners.delete(listener)
    },
    bindUser(id) {
      const next = id ?? null
      if (next === userId) return
      userId = next
      paused = false
      progress = null
      notify()
      if (userId != null) flush()
    },
    get userId() {
      return userId
    },
    setPaused(flag) {
      paused = Boolean(flag)
      notify()
      if (!paused) flush()
    },
    isPaused: () => paused,
    dispose() {
      clearTimeout(wakeTimer)
      unsubscribeSignal?.()
      listeners.clear()
    },
  }
}
