// Outbox of the operations not sent yet (docs/specs/fase-2-ux-offline.md §3.3, §3.6, §3.8).
// An item is a write to replay: its id is the Idempotency-Key, sent unchanged at every attempt,
// so a retry after a lost answer never applies the operation twice.
//   - one send at a time, oldest first; an item waits for the earlier items on its `resource`
//     and for its `dependsOn` (which may carry `{ref:<opId>.<field>}` in path and If-Match);
//   - network errors, timeouts, 408, 429, 5xx and Retry-After retry with backoff 2-4-8-…-60 s
//     (or the server's Retry-After), at most 20 attempts; online/resync resets the counter;
//     "Retry" after the 20th keeps the same key: a lost answer may have applied it;
//   - answers are classified as in §3.6 (done · conflict · failed · paused);
//   - before every round of sends the session is checked: it must still be the bound user's
//     (another tab may have signed in someone else with the same cookie);
//   - items of other users stay untouched: only their author sends them;
//   - items expire after 48 h (24 h with personal data, whose body is then deleted), checked
//     at every wake-up, also offline, paused or with nobody signed in; the body of a done item
//     is deleted at once, the item stays 10 minutes for the outbox panel.
// The engine is plain JavaScript: offline/runtime.js wires the device's instance, the tests
// build their own with a fake `send` and clock.
import { ApiError, NetworkError, OfflineError, retryAfterSeconds } from '../lib/api'
import { memoryStore, objectStore } from './db'
import { tabId, uuidv4 } from './ids'

const HOUR_MS = 60 * 60 * 1000
export const OUTBOX_LIMIT = 500
export const MAX_ATTEMPTS = 20
export const TTL_MS = 48 * HOUR_MS
export const PERSONAL_TTL_MS = 24 * HOUR_MS
// the backend accepts occurred_at from now - 48 h: an operation carrying the time of the fact
// expires a little earlier, so its last attempts are not refused for the time alone
export const OCCURRED_AT_WINDOW_MS = 48 * HOUR_MS
export const OCCURRED_AT_MARGIN_MS = 10 * 60 * 1000
export const DONE_RETENTION_MS = 10 * 60 * 1000
// a claim outlives the request timeout (15 s): a tab that dies mid-send frees its item later
export const CLAIM_MS = 45_000
// the longest wait between two attempts (Retry-After included): beyond it the clock jumped
export const MAX_RETRY_WAIT_MS = 5 * 60 * 1000
// a session that could not be checked: look again in a while
const SESSION_RETRY_MS = 10_000

// 2 s after the first failure, then doubling up to a minute
export function backoffMs(attempt) {
  return Math.min(60_000, 2000 * 2 ** Math.max(0, attempt - 1))
}

// When an item created at `createdAt` expires.
// The server's window counts from the time of the fact: an occurred_at older than the
// operation itself (a delivery typed in later) brings its expiry forward.
export function expiryFor({ personal = false, createdAt, body = null }) {
  if (personal) return createdAt + PERSONAL_TTL_MS
  const timed = body && typeof body === 'object' && 'occurred_at' in body
  if (!timed) return createdAt + TTL_MS
  const fact = Date.parse(body.occurred_at ?? '')
  const from = Number.isFinite(fact) ? Math.min(createdAt, fact) : createdAt
  return from + Math.min(TTL_MS, OCCURRED_AT_WINDOW_MS - OCCURRED_AT_MARGIN_MS)
}

const RETRY_STATUSES = new Set([408, 429])
const RETRY_CODES = new Set(['idempotency_in_progress'])
const AUTO_DONE_CODES = new Set(['already_enqueued'])
const RETRIABLE_FAILURES = new Set(['capacity_full'])
// 409s of a rule, not of someone else's change (set-status and the oil of a batch): no merge and
// no "apply mine" resolves them, so they fail instead of opening the ConflictModal. Online the
// page gets the ApiError (the milling start guard asks for a reason and sends again); an
// operation sent later fails on its card.
const REFUSAL_CODES = new Set([
  'fascicolo_required', 'threshold_missing', 'oil_locked', 'correction_pending',
  // tank_mixed_origin: a completion or a corrected oil into a tank of another origin, which
  // set-status and the batch PATCH cannot confirm
  'tank_retired', 'tank_capacity_exceeded', 'stock_negative', 'tank_multiple_owners', 'tank_mixed_origin',
  'open_balance', // a pickup refused to the tablet
  'member_book_managed', // with the cooperative on, the membership changes in the member book
  // a customer number another device gave first: "Edit" reopens the form to choose another one
  'customer_number_taken',
  // an enqueue into a chosen partita that has moved on: the operator enqueues it again
  'charges_closed', 'sian_line_sent', 'partita_without_weighings', 'partita_other_campaign',
  // 403s of a validated weighing for the role: signing in again changes nothing
  'validated_weighing_admins_only', 'validated_weighing_staff_only',
])

// Retry-After in ms, at most the longest wait (null without one it can read)
function retryAfterMs(headers) {
  const seconds = retryAfterSeconds({ headers })
  return seconds === null ? null : Math.min(MAX_RETRY_WAIT_MS, seconds * 1000)
}

// §3.6: what an answer means for the item.
//   done      2xx (also replayed or already_applied), 409 already_enqueued
//   conflict  409 (stale_status, has_oil, transition_not_allowed, ...), 412 version_mismatch
//   failed    400 (also nothing_to_enqueue, occurred_at_out_of_range), 404, 410, 422,
//             409 capacity_full (retriable with a new key), the 409s and 403s of REFUSAL_CODES
//   auth      401/403: the session is verified before deciding (paused or failed)
//   retry     408, 429, 5xx, any Retry-After, idempotency_in_progress (never a conflict)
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
  const wait = retryAfterMs(headers)
  if (wait !== null || RETRY_CODES.has(code) || RETRY_STATUSES.has(status) || status >= 500) {
    return { state: 'retry', status, code, retryAfterMs: wait }
  }
  // the server's session is not the outbox's user (another tab signed someone else in):
  // never a conflict nor a failure, the outbox pauses and re-reads the session
  if (status === 409 && code === 'outbox_user_mismatch') return { state: 'mismatch', status, code }
  if (status === 409 && AUTO_DONE_CODES.has(code)) return { state: 'done', status, code, alreadyApplied: true, replayed: false }
  if (status === 409 && RETRIABLE_FAILURES.has(code)) return { state: 'failed', status, code, retriable: true }
  if ((status === 409 || status === 403) && REFUSAL_CODES.has(code)) return { state: 'failed', status, code, retriable: false }
  if (status === 409 || status === 412) return { state: 'conflict', status, code: code ?? (status === 412 ? 'version_mismatch' : 'conflict') }
  if (status === 401 || status === 403) return { state: 'auth', status, code }
  return { state: 'failed', status, code, retriable: false }
}

export function classifyError(error) {
  if (error instanceof ApiError) return classify({ status: error.status, data: error.data, headers: error.headers })
  if (error instanceof NetworkError || error instanceof OfflineError) return { state: 'retry', status: 0, code: error.reason || 'network' }
  return { state: 'failed', status: 0, code: 'client_error', retriable: false }
}

const integer = (value) => (Number.isInteger(value) ? value : null)

// What stays of an answer: ids and numbers only, never the body (it may carry personal data).
// `id` is the record answered (the weighing of /weighings/manual/, the partita of an enqueue);
// `queueTicketId` the partita it is in.
function summarize(outcome, data) {
  const body = data && typeof data === 'object' ? data : {}
  return {
    status: outcome.status,
    code: outcome.code ?? null,
    alreadyApplied: Boolean(outcome.alreadyApplied),
    replayed: Boolean(outcome.replayed),
    eventId: body.event_id ?? null,
    id: body.id ?? body.queue_ticket_id ?? body.ticket_id ?? null,
    queueTicketId: body.queue_ticket_id ?? null,
    version: body.version ?? null,
    queueNumber: body.queue_number ?? null,
  }
}

const STATUS_TEXT = /^[a-z_]{1,32}$/

// Field names of a 400, without the messages (they may quote the values), and the numbers of a
// conflict the dialog needs: the batch to correct ("apply mine" on a completion with oil), the
// current status and version.
function errorSummary(outcome, data) {
  const body = data && typeof data === 'object' && !Array.isArray(data) ? data : {}
  const conflictKeys = ['detail', 'code', 'batch_id', 'batch_version', 'current_status', 'current_version', 'updated_at']
  return {
    status: outcome.status,
    code: outcome.code ?? null,
    fields: Object.keys(body).filter((key) => !conflictKeys.includes(key)),
    batchId: integer(body.batch_id),
    batchVersion: integer(body.batch_version),
    currentStatus: typeof body.current_status === 'string' && STATUS_TEXT.test(body.current_status) ? body.current_status : null,
    currentVersion: integer(body.current_version),
  }
}

const REF = /\{ref:([0-9a-f-]{36})\.([A-Za-z_]+)(?:\|([^}]*))?\}/g

// `{ref:<opId>.id}` -> the id in the answer of that operation; null while it is unknown.
// `{ref:<opId>.version|7}`: 7 when that operation is gone (discarded, "keep the server's") or
// answered without a version. A done operation writes its values into the items that refer to
// it (materializeRefs), so "gone" here only means discarded.
export function resolveRefs(value, items) {
  if (typeof value !== 'string' || !value.includes('{ref:')) return value
  let resolved = true
  const text = value.replace(REF, (_match, id, field, fallback) => {
    const source = items.find((item) => item.id === id)
    const found = source?.result?.[field]
    if ((found === null || found === undefined) && fallback !== undefined && (!source || source.state === 'done')) return fallback
    if (found === null || found === undefined) {
      resolved = false
      return ''
    }
    return String(found)
  })
  return resolved ? text : null
}

// The refs to `id` in `value` replaced by the values of its answer (`result`).
function substituteRefs(value, id, result) {
  if (typeof value !== 'string' || !value.includes(`{ref:${id}.`)) return value
  return value.replace(REF, (match, refId, field, fallback) => {
    if (refId !== id) return match
    const found = result?.[field]
    if (found !== null && found !== undefined) return String(found)
    return fallback !== undefined ? fallback : match
  })
}

// The order of the operations is their sequence number: one counter per device, taken in the
// same IndexedDB transaction by every tab, so two operations queued in the same millisecond
// (two quick taps) keep the order they were made in. createdAt and the id only order the
// items written before the counter existed (sequence 0).
const byOrder = (a, b) => ((a.seq ?? 0) - (b.seq ?? 0)) || (a.createdAt - b.createdAt) || String(a.id).localeCompare(String(b.id))
const SEQUENCE_KEY = 'outbox-sequence'
const isEarlier = (a, b) => byOrder(a, b) < 0
const ACTIVE = new Set(['pending', 'sending'])
const STUCK = new Set(['conflict', 'failed', 'expired'])

// A claim ends at claimedUntil; one ending further away than a claim can last means the clock
// of this device jumped back: it is over too.
const claimOver = (item, at) => (item.claimedUntil ?? 0) <= at || item.claimedUntil > at + CLAIM_MS
const inFlight = (item, at) => item.state === 'sending' && !claimOver(item, at)

function claimable(item, at) {
  if (item.state === 'pending') return !item.nextAttemptAt || item.nextAttemptAt <= at || item.nextAttemptAt > at + MAX_RETRY_WAIT_MS
  return item.state === 'sending' && claimOver(item, at)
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
  // (userId) -> 'valid' | 'invalid' | 'unknown': is the session still this user's? Asked before
  // every round of sends and behind a 401/403.
  verifySession = async () => 'valid',
  // the session is not the bound user's any more (expired, or another user in another tab)
  onSessionLost = () => {},
  // (item, outcome) -> null | { drop: true } | { request }: the automatic merge of a 412
  autoResolve = null,
  autoSchedule = true,
  owner = tabId(),
  // where the device's sequence number lives (offline/db.js `meta`)
  counter = objectStore('meta'),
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

  function sessionLost() {
    paused = true
    try {
      onSessionLost()
    } catch (hookError) {
      console.error(hookError)
    }
  }

  async function get(id) {
    const stored = await store.get(id).catch(() => null)
    if (stored) return stored
    const inMemory = await volatile.get(id)
    return inMemory ? { ...inMemory, volatile: true } : null
  }

  // The next sequence number of the device (atomic between tabs: one readwrite transaction).
  async function nextSequence() {
    const record = await counter.update(SEQUENCE_KEY, (current) => ({ key: SEQUENCE_KEY, value: (current?.value ?? 0) + 1 }))
    return record.value
  }

  // One add at a time in this tab: the earlier operation of a resource (coalescing, the
  // If-Match chain) is the one added before, never one racing with it.
  let adding = Promise.resolve()
  function add(item, options) {
    const run = adding.then(() => addNow(item, options))
    adding = run.catch(() => undefined)
    return run
  }

  // chainIfMatch: with an earlier operation of the same user and record still waiting, the
  // precondition names the version that one leaves, `{ref:<op>.version|<page version>}` (the
  // page's version if that one is discarded; a ref to a creation gives way to the later one).
  async function addNow(item, { coalesce = null, allowPersist = true, chainIfMatch = false } = {}) {
    const items = await all()
    if (items.filter((other) => other.state !== 'done').length >= OUTBOX_LIMIT) throw new OfflineError('outbox_full')
    const last = items.filter((other) => other.userId === item.userId && other.resource === item.resource).at(-1)
    // the chain follows the RECORD the precondition is about (`record`: batch:7 for the oil,
    // while the partita's ticket:12 orders it after the completion), never another record
    const recordOf = (entry) => entry.record ?? entry.resource
    const earlier = items.filter((other) => other.userId === item.userId && recordOf(other) === recordOf(item) && other.state !== 'done').at(-1)
    const ifMatch = item.request?.ifMatch
    if (chainIfMatch && earlier && ifMatch !== null && ifMatch !== undefined && ifMatch !== '') {
      const chained = typeof ifMatch === 'string' && ifMatch.includes('{ref:') ? `{ref:${earlier.id}.version}` : `{ref:${earlier.id}.version|${ifMatch}}`
      item = { ...item, request: { ...item.request, ifMatch: chained } }
    }
    if (coalesce && last && !last.volatile && (!item.volatile || allowPersist)) {
      let applied = false
      const merged = await store.update(last.id, (current) => {
        if (!current || current.state !== 'pending' || current.everSent || current.claimedBy) return undefined
        const change = coalesce(current, item)
        if (!change) return undefined
        applied = true
        const personal = Boolean(current.personal || item.personal)
        return {
          ...current,
          ...change,
          id: current.id,
          createdAt: current.createdAt,
          personal,
          // personal data never stay past 24 h from when they were first written (UX-2)
          expiresAt: personal ? Math.min(current.expiresAt, item.expiresAt) : Math.max(current.expiresAt, item.expiresAt),
        }
      })
      if (applied) {
        changed()
        scheduleWake(await all())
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
      seq: await nextSequence(),
    }
    await storeOf(record).put(record)
    changed()
    scheduleWake([...items, record])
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
      const wait = outcome.retryAfterMs ?? backoffMs(base.attempts)
      change = base.attempts >= MAX_ATTEMPTS
        ? { ...base, state: 'failed', lastError: { status: outcome.status, code: 'network', fields: [] }, retriable: true }
        : { ...base, state: 'pending', nextAttemptAt: at + wait, lastError: { status: outcome.status, code: outcome.code ?? null, fields: [] } }
    } else if (outcome.state === 'paused') {
      change = { ...base, attempts: claim.attempts, state: 'pending', lastError: { status: outcome.status, code: outcome.code ?? 'session', fields: [] } }
    } else {
      change = { ...base, state: outcome.state, retriable: Boolean(outcome.retriable), lastError: errorSummary(outcome, data) }
    }
    const settled = await storeOf(claim).update(claim.id, (current) => (current ? { ...current, ...change } : undefined))
    if (outcome.state === 'done' && settled?.result) await materializeRefs(claim.id, settled.result)
    return settled
  }

  // A done operation hands its answer to the operations waiting on it: their refs become the
  // values (the weighing's id, the version it left) and it stops being a dependency. They no
  // longer need it to exist: the page removes it at once, the purge after 10 minutes.
  async function materializeRefs(id, result) {
    const pattern = `{ref:${id}.`
    for (const item of await all()) {
      const path = String(item.request?.path ?? '')
      const ifMatch = item.request?.ifMatch
      if (!(item.dependsOn || []).includes(id) && !path.includes(pattern) && !(typeof ifMatch === 'string' && ifMatch.includes(pattern))) continue
      await storeOf(item).update(item.id, (current) => (current ? {
        ...current,
        dependsOn: (current.dependsOn || []).filter((dependency) => dependency !== id),
        request: {
          ...current.request,
          path: substituteRefs(current.request.path, id, result),
          ifMatch: substituteRefs(current.request.ifMatch, id, result),
        },
      } : undefined))
    }
  }

  async function verify(claim, outcome, error) {
    const verdict = await verifySession(claim.userId).catch(() => 'unknown')
    if (verdict === 'invalid') {
      sessionLost()
      return { state: 'paused', status: outcome.status, code: 'session' }
    }
    // a rotated CSRF token is a 403 with a valid session: the next attempt reads the new one
    if (verdict === 'valid' && !/csrf/i.test(String(error?.data?.detail || ''))) return { ...outcome, state: 'failed', code: outcome.code ?? 'forbidden', retriable: false }
    return { ...outcome, state: 'retry' }
  }

  // The lease stays ours while an attempt lasts (send, session check, merge): renewed every
  // third of its life.
  function keepLease() {
    if (!lease) return () => {}
    const timer = setInterval(() => { lease.acquire() }, Math.max(1000, Math.floor((lease.ttlMs ?? 15_000) / 3)))
    return () => clearInterval(timer)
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
    const stopLease = keepLease()
    try {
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
          // the server refuses it (409 outbox_user_mismatch) when its session is someone else's
          userId: claim.userId,
        })
      } catch (caught) {
        error = caught
      }
      let outcome = response ? classify(response) : classifyError(error)
      const data = response?.data ?? error?.data ?? null
      if (outcome.state === 'auth') outcome = await verify(claim, outcome, error)
      if (outcome.state === 'mismatch') {
        sessionLost()
        outcome = { state: 'paused', status: outcome.status, code: 'outbox_user_mismatch' }
      }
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
    } finally {
      stopLease()
    }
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
    return touched
  }

  async function resetRetries() {
    for (const item of mineOf(await all())) {
      if (item.state === 'pending' && (item.attempts || item.nextAttemptAt)) {
        await storeOf(item).update(item.id, (current) => (current?.state === 'pending' ? { ...current, attempts: 0, nextAttemptAt: null } : undefined))
      }
    }
  }

  // The next wake-up: the next attempt or freed claim of this user's items, when the lease
  // comes free (`also`), and the expiry of ANY item on the device, even with nobody signed in,
  // offline or paused: personal data must go at their 24 h (UX-2).
  function scheduleWake(items, also = []) {
    if (!autoSchedule) return
    clearTimeout(wakeTimer)
    wakeTimer = null
    const at = now()
    const times = [...also]
    for (const item of items) {
      if (item.state === 'done') times.push((item.doneAt ?? at) + DONE_RETENTION_MS)
      else if (item.state !== 'expired' && item.expiresAt) times.push(item.expiresAt)
    }
    if (userId != null && !paused) {
      for (const item of mineOf(items)) {
        if (item.state === 'pending') times.push(item.nextAttemptAt)
        else if (item.state === 'sending') times.push(item.claimedUntil)
      }
    }
    const future = times.filter((time) => time && time > at)
    if (future.length === 0) return
    wakeTimer = setTimeout(() => { flush() }, Math.min(...future) - at + 50)
  }

  // One pass: expire what is due (always), then send what is ready, one item at a time, until
  // nothing is ready or a retry says the network (or the server) is down.
  async function pass() {
    let lastItems = []
    const also = []
    let leaseTaken = false
    try {
      await expireAndPurge()
      if (userId == null || paused || isOffline()) return
      if (resetRequested) {
        resetRequested = false
        await resetRetries()
      }
      let mine = mineOf(await all())
      lastItems = mine
      if (!mine.some((item) => isReady(item, mine, now()))) return
      if (lease) {
        leaseTaken = await lease.acquire()
        if (!leaseTaken) {
          // another tab sends: try again when its lease ends (it may have frozen)
          also.push((lease.heldUntil?.() ?? now() + (lease.ttlMs ?? 15_000)) + 1)
          return
        }
      }
      // The cookie is the device's: another tab may have signed in another user. Never send
      // this user's operations under someone else's session (wrong actor, double effects).
      const verdict = await verifySession(userId).catch(() => 'unknown')
      if (verdict === 'invalid') {
        sessionLost()
        return
      }
      if (verdict !== 'valid') {
        also.push(now() + SESSION_RETRY_MS)
        return
      }
      for (let guard = 0; guard < OUTBOX_LIMIT * 2; guard += 1) {
        mine = mineOf(await all())
        lastItems = mine
        const next = mine.find((item) => isReady(item, mine, now()))
        if (!next) break
        if (!progress) progress = { done: 0, total: mine.filter((item) => ACTIVE.has(item.state)).length }
        if (lease && !(await lease.acquire())) {
          also.push((lease.heldUntil?.() ?? now()) + 1)
          break
        }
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
      if (lease && leaseTaken && !mineOf(lastItems).some((item) => ACTIVE.has(item.state))) {
        await lease.release()
        signal?.post('released')
      }
      notify()
      scheduleWake(lastItems, also)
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

  // A new attempt with a NEW key: only when the request changes (§3.6: "apply mine" with a new
  // precondition, the merge of a customer, "retry" after capacity_full), or the server would
  // replay the stored answer for the old one. It keeps its place in the order; the operations
  // depending on it follow the new id. Personal data keep their expiry (never extended).
  async function replace(id, change = {}) {
    const item = await get(id)
    if (!item) return null
    const items = await all()
    const request = { ...item.request, ...(change.request || {}) }
    const next = {
      ...item,
      ...change,
      // same place in the order: the sequence stays, only the key changes
      seq: item.seq,
      request,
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
      // a new attempt does not restart the clock: from the operation and its fact, never later
      expiresAt: Math.min(item.expiresAt ?? Infinity, expiryFor({ personal: item.personal, createdAt: item.createdAt, body: request.body })),
    }
    await storeOf(next).put(next)
    await storeOf(item).delete(id)
    const pattern = `{ref:${id}.`
    for (const dependent of items.filter((other) => (other.dependsOn || []).includes(id) || String(other.request?.ifMatch ?? '').includes(pattern))) {
      await storeOf(dependent).update(dependent.id, (current) => (current ? {
        ...current,
        dependsOn: (current.dependsOn || []).map((dependency) => (dependency === id ? next.id : dependency)),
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

  // "Retry" of an operation that failed for the network (or expired without being answered):
  // the SAME key, because a lost answer may hide an operation already applied, which the
  // server replays (it keeps keys 72 h). Personal data cannot be retried after their expiry.
  async function retry(id) {
    const item = await get(id)
    if (!item) return null
    // expired: never with personal data (deleted), never with the time of the fact (the server
    // refuses an occurred_at older than 48 h)
    if (item.state === 'expired' && (item.personal || !item.request?.body || 'occurred_at' in item.request.body)) return null
    const at = now()
    const next = await storeOf(item).update(id, (current) => (current ? {
      ...current,
      state: 'pending',
      attempts: 0,
      nextAttemptAt: null,
      claimedBy: null,
      claimedUntil: null,
      lastError: null,
      retriable: false,
      expiresAt: current.state === 'expired' ? expiryFor({ createdAt: at, body: current.request.body }) : current.expiresAt,
    } : undefined))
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
    scheduleWake(await all())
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
    if (item.state === 'pending' || (item.state === 'sending' && claimOver(item, at))) {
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

  const userSignal = (id) => `user:${id ?? 'none'}`

  const unsubscribeSignal = signal?.subscribe((type) => {
    notify()
    if (typeof type === 'string' && type.startsWith('user:')) {
      // another tab bound another user: this tab's session is probably not its user's any more.
      // Stop sending and re-read the session (the provider rebinds and resumes).
      if (type !== userSignal(userId) && userId != null) sessionLost()
      return
    }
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
    retry,
    discard,
    remove,
    persist,
    setItem,
    clearUser,
    // expire what is due now and plan the next expiry (start-up, also with nobody signed in)
    async purge() {
      const touched = await expireAndPurge()
      scheduleWake(await all())
      return touched
    },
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
      // the other tabs re-read the session: the cookie is shared
      signal?.post(userSignal(userId))
      notify()
      flush()
    },
    get userId() {
      return userId
    },
    // Tell the other tabs at once which user the server now has (useCurrentUser, as soon as
    // /auth/state/ answers after a login): they stop sending before React rebinds anything.
    announce(id) {
      signal?.post(userSignal(id ?? null))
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
