// Shared API client: every page should go through these helpers instead of hand-written
// fetch() calls, so credentials, CSRF, error messages and pagination are handled once.
// Offline contract (docs/specs/fase-2-ux-offline.md §3.2, §3.4):
//   - three errors: ApiError (an HTTP answer), NetworkError (no answer: network or timeout,
//     status 0), OfflineError (refused here, never sent: status 0);
//   - a write that is not `offlineCapable` is refused with an OfflineError while the device is
//     offline: deletions, prices, settings and notices never wait in a queue (§3.1);
//   - options for the outbox: `idempotencyKey` (Idempotency-Key), `ifMatch` (If-Match: "<v>"),
//     `queuedAt` (X-Client-Queued-At); `timeoutMs` (15 s for reads and idempotent writes,
//     none for the other writes; 0 for none), `probe` (the connectivity probe);
//   - `report: false`: a request to the web front's own files (the app shell probes of pwa/), whose
//     answer says nothing about the API: it never moves the network state below;
//   - every outcome goes to offline/network.js, which tells online, offline and unreachable
//     apart and keeps the offset of the server's clock (the Date header).
import { getApiConfig, getCsrfToken, getJsonHeaders } from '../config'
import i18n from '../i18n'
import { isBrowserOffline, reportNetworkFailure, reportResponse, requestProbe } from '../offline/network'

export const DEFAULT_TIMEOUT_MS = 15_000
// uploads (logos, legacy imports) and downloads (PDF) are bigger than a JSON answer, and the
// development tools (/debug/: reset, seed) work for a long time
export const TRANSFER_TIMEOUT_MS = 120_000
const LONG_PATHS = /^(\/api\/v1)?\/debug\//

export class ApiError extends Error {
  constructor(message, status, data, headers = null) {
    super(message)
    this.name = 'ApiError'
    this.status = status
    this.data = data
    // stable code of the backend's conflicts and refusals (stale_status, version_mismatch, ...)
    this.code = data && typeof data === 'object' && typeof data.code === 'string' ? data.code : null
    this.headers = headers
  }
}

// No answer at all: the network is down, the server does not respond, or it took longer than
// the timeout ('network' | 'timeout' | 'uncertain': a write without a key that may have been
// applied). The request may or may not have reached the server.
export class NetworkError extends Error {
  constructor(reason = 'network', cause = null) {
    super({ timeout: 'Request timed out', uncertain: 'No answer in time: the outcome is uncertain' }[reason] ?? 'Network unreachable')
    this.name = 'NetworkError'
    this.status = 0
    this.reason = reason
    this.cause = cause
  }
}

// Refused on this device without sending anything ('offline' | 'outbox_full' | 'no_session' |
// 'missing_weighing_ids'): describeError translates offline.errors.<reason>.
export class OfflineError extends Error {
  constructor(reason = 'offline') {
    super(reason === 'outbox_full' ? 'Too many operations waiting on this device' : 'Not available offline')
    this.name = 'OfflineError'
    this.status = 0
    this.reason = reason
  }
}

// Absolute URLs and paths that already carry the API base are used as they are; other
// API paths get the base (calling it twice must not produce /api/v1/api/v1/...).
export function apiUrl(path) {
  if (/^https?:\/\//.test(path)) return path
  const base = getApiConfig().api.base
  if (base.startsWith('/') && (path === base || path.startsWith(`${base}/`))) return path
  return `${base}${path}`
}

// DRF `next` links are absolute and built from the backend's view of the request (behind a
// TLS proxy they can say http://, i.e. mixed content): keep only the API path and query.
export function nextPagePath(next) {
  if (!next) return null
  const url = new URL(next, window.location.origin)
  const basePath = new URL(getApiConfig().api.base, window.location.origin).pathname.replace(/\/$/, '')
  const path = basePath && url.pathname.startsWith(`${basePath}/`) ? url.pathname.slice(basePath.length) : url.pathname
  return `${path}${url.search}`
}

// Human readable message from a DRF error payload ({detail} or {field: [errors]}).
export function errorMessage(data, status) {
  const fallback = i18n.t('common.error_status', { status })
  if (!data || typeof data !== 'object') return fallback
  if (typeof data.detail === 'string') return data.detail
  const parts = Object.entries(data)
    // `code` as a string is the backend's stable error code; as a list it is the field error
    // of a field named `code` (a duplicate StorageTank.code), and the user must see it
    .filter(([field, value]) => !(field === 'code' && typeof value === 'string'))
    .map(([field, value]) => `${field}: ${Array.isArray(value) ? value.join(' ') : value}`)
  return parts.join(' · ') || fallback
}

// What to tell the user about a failed request: the backend's own explanation when it gave
// one (DRF detail or field errors; for a known stable code, its translation when the user does
// not read Italian), otherwise the page's message for that action, with the
// HTTP status for support (a proxy error page, a backend restarting), or with what went wrong
// on the way: the network, the timeout, or "not available offline".
export function describeError(error, fallback) {
  if (error instanceof NetworkError) return `${fallback} (${i18n.t(`offline.errors.${['timeout', 'uncertain'].includes(error.reason) ? error.reason : 'network'}`)})`
  if (error instanceof OfflineError) {
    const key = `offline.errors.${error.reason}`
    return `${fallback} (${i18n.exists(key) ? i18n.t(key) : i18n.t('offline.errors.offline')})`
  }
  // A stable code the UI knows (offline.codes.<code>, e.g. charges_closed): the backend writes
  // its details in Italian, so an Italian user reads the detail as it is (it can say more than
  // the code), anyone else the translation of the code; the translation also when the answer
  // has no detail at all.
  if (error instanceof ApiError) {
    const throttled = throttledMessage(error)
    if (throttled) return throttled
    const known = errorCodeMessage(error.code, error.data && typeof error.data === 'object' ? error.data : {})
    const detail = typeof error.data?.detail === 'string' ? error.data.detail.trim() : ''
    if (known && (!detail || !i18n.language?.startsWith('it'))) return known
  }
  const data = error instanceof ApiError ? error.data : null
  if (data && typeof data === 'object' && Object.keys(data).length > 0) return error.message
  return error instanceof ApiError && error.status ? `${fallback} (HTTP ${error.status})` : fallback
}

// The wait a refusal (or any answer with `headers`) asks for with Retry-After, in seconds or as an
// HTTP date: whole seconds, 0 for no wait (0, a date gone by), null without one it can read.
export function retryAfterSeconds(error) {
  const value = String(error?.headers?.get?.('Retry-After') ?? '').trim()
  if (!value) return null
  // whole seconds, or an HTTP date (it names its day and month): anything else ("1.5", "-5") is
  // unreadable, never a date that Date.parse would make of it
  const seconds = /^\d+$/.test(value) ? Number(value) : /[A-Za-z]/.test(value) ? (Date.parse(value) - Date.now()) / 1000 : NaN
  return Number.isFinite(seconds) ? Math.max(0, Math.ceil(seconds)) : null
}

// A throttled request (429 `throttled`, or a proxy's 429 without a code) with its wait: "riprova
// tra N secondi", in minutes beyond a minute and a half; null for any other answer (a PIN locked
// has its own text), or without Retry-After.
export function throttledMessage(error) {
  if (!(error instanceof ApiError) || error.status !== 429 || (error.code && error.code !== 'throttled')) return null
  const seconds = retryAfterSeconds(error)
  if (!seconds) return null
  return seconds > 90
    ? i18n.t('offline.throttled.minutes', { count: Math.ceil(seconds / 60) })
    : i18n.t('offline.throttled.seconds', { count: seconds })
}

// The translated text of a stable error code (offline.codes.<code>), or null.
// `values`: the answer's fields, for the codes that name a number (image_too_large: max_side)
export function errorCodeMessage(code, values = {}) {
  if (!code) return null
  const key = `offline.codes.${code}`
  return i18n.exists(key) ? i18n.t(key, values) : null
}

const isWriteMethod = (method) => !['GET', 'HEAD', 'OPTIONS'].includes(method)

// `body`: a plain object is sent as JSON; a FormData (file uploads) as multipart, with the
// browser's own Content-Type (boundary) and the CSRF header.
function requestInit({ method, body, signal, headers, idempotencyKey, ifMatch, queuedAt, outboxUser }) {
  const isWrite = isWriteMethod(method)
  const isForm = typeof FormData !== 'undefined' && body instanceof FormData
  let baseHeaders = {}
  if (isForm) {
    const csrfToken = isWrite ? getCsrfToken() : ''
    baseHeaders = csrfToken ? { 'X-CSRFToken': csrfToken } : {}
  } else if (isWrite || body !== undefined) {
    baseHeaders = getJsonHeaders({ includeCsrf: isWrite })
  }
  const offlineHeaders = {}
  if (idempotencyKey) offlineHeaders['Idempotency-Key'] = idempotencyKey
  if (ifMatch !== null && ifMatch !== undefined && ifMatch !== '') offlineHeaders['If-Match'] = `"${String(ifMatch).replace(/^W\//, '').replace(/"/g, '')}"`
  if (queuedAt) offlineHeaders['X-Client-Queued-At'] = queuedAt
  // the user the outbox sends for: the server answers 409 outbox_user_mismatch when its
  // session is someone else's (a login in another tab)
  if (outboxUser !== null && outboxUser !== undefined) offlineHeaders['X-Outbox-User'] = String(outboxUser)
  return {
    method,
    credentials: 'include',
    signal,
    headers: { ...baseHeaders, ...offlineHeaders, ...headers },
    body: body === undefined ? undefined : isForm ? body : JSON.stringify(body),
  }
}

async function refused(response) {
  const data = await response.json().catch(() => null)
  return new ApiError(errorMessage(data, response.status), response.status, data, response.headers ?? null)
}

const abortError = () => (typeof DOMException === 'function'
  ? new DOMException('The operation was aborted.', 'AbortError')
  : Object.assign(new Error('The operation was aborted.'), { name: 'AbortError' }))

// The client timeout of a request without `timeoutMs`. Only where giving up is safe: reads,
// and writes with an Idempotency-Key (the retry replays them). Any other write has none: it
// may still be running on the server (an e-mail or SMS sent synchronously), and a second press
// after a timeout would do it twice.
// Uploads and imports (FormData) and the development tools (/debug/) keep a long cap even
// without a key: their timeout says "outcome uncertain" (reason 'uncertain'), not "failed".
function defaultTimeout(path, { method = 'GET', body, idempotencyKey, transfer }) {
  const isForm = typeof FormData !== 'undefined' && body instanceof FormData
  const long = isForm || transfer || LONG_PATHS.test(path)
  if (isWriteMethod(method) && !idempotencyKey) return long ? TRANSFER_TIMEOUT_MS : 0
  return long ? TRANSFER_TIMEOUT_MS : DEFAULT_TIMEOUT_MS
}

// fetch with the caller's AbortSignal and our own timeout. The caller's abort stays an
// AbortError (pages ignore it); the timeout and the network become a NetworkError.
// A failed connection marks the server unreachable; a timeout alone does not (one slow answer
// is not an outage): it asks the ConnectivityProvider to probe, and the probe decides
// (`probe: true` on the probe's own request).
async function send(path, options) {
  const { method = 'GET', signal, timeoutMs, report = true } = options
  const limit = timeoutMs ?? defaultTimeout(path, options)
  if (signal?.aborted) throw abortError()
  const controller = new AbortController()
  let timedOut = false
  const forwardAbort = () => controller.abort()
  signal?.addEventListener?.('abort', forwardAbort)
  const timer = limit > 0 ? setTimeout(() => {
    timedOut = true
    controller.abort()
  }, limit) : null
  const startedAt = Date.now()
  try {
    const response = await fetch(apiUrl(path), requestInit({ ...options, method, signal: controller.signal }))
    if (report) reportResponse({
      status: response.status,
      date: response.headers?.get?.('Date') ?? null,
      contentType: response.headers?.get?.('Content-Type') ?? null,
      startedAt,
      endedAt: Date.now(),
    })
    return response
  } catch (error) {
    if (signal?.aborted && !timedOut) throw error?.name === 'AbortError' ? error : abortError()
    // a write without a key may have been applied: its timeout is an uncertain outcome
    const uncertain = timedOut && isWriteMethod(method) && !options.idempotencyKey
    const networkError = new NetworkError(uncertain ? 'uncertain' : timedOut ? 'timeout' : 'network', error)
    if (!report) {
      // the web front's own file: no verdict on the API
    } else if (timedOut && !options.probe) requestProbe()
    else reportNetworkFailure(networkError.reason)
    throw networkError
  } finally {
    if (timer) clearTimeout(timer)
    signal?.removeEventListener?.('abort', forwardAbort)
  }
}

function refuseOffline({ method = 'GET', offlineCapable = false }) {
  if (isWriteMethod(method) && !offlineCapable && isBrowserOffline()) throw new OfflineError('offline')
}

// The whole answer: { status, data, headers } (the outbox reads Idempotent-Replayed and ETag).
// A refusal throws an ApiError with the status, the DRF payload and the headers.
export async function apiRequest(path, options = {}) {
  refuseOffline(options)
  const response = await send(path, options)
  if (!response.ok) throw await refused(response)
  const data = response.status === 204 ? null : await response.json().catch(() => null)
  return { status: response.status, data, headers: response.headers ?? null }
}

export async function apiFetch(path, options = {}) {
  return (await apiRequest(path, options)).data
}

// A file from the API (PDF receipts): the body as a Blob and the response headers (e.g. the
// receipt number and PIN). Same credentials, CSRF and errors as apiFetch: a refusal is DRF JSON.
export async function apiFetchBlob(path, options = {}) {
  refuseOffline(options)
  const response = await send(path, { transfer: true, ...options })
  if (!response.ok) throw await refused(response)
  return { blob: await response.blob(), headers: response.headers }
}

// Every item of a paginated list endpoint (follows DRF `next` links).
export async function fetchAll(path, { pageSize = 200, signal, timeoutMs } = {}) {
  const separator = path.includes('?') ? '&' : '?'
  let next = `${path}${separator}page_size=${pageSize}`
  const items = []
  while (next) {
    const data = await apiFetch(next, { signal, timeoutMs })
    if (Array.isArray(data)) return data
    items.push(...(data?.results || []))
    next = nextPagePath(data?.next)
  }
  return items
}

// One page of a list paged on the server: { count, results, page, ...the other fields of the
// answer }. A page beyond the last is a 404: the list shrank (the last row of the last page was
// deleted) and the first page comes instead, with `page: 1`.
export async function fetchPage(path, { page = 1, pageSize = 25, signal, timeoutMs } = {}) {
  const separator = path.includes('?') ? '&' : '?'
  const read = (number) => apiFetch(`${path}${separator}page=${number}&page_size=${pageSize}`, { signal, timeoutMs })
  try {
    const data = await read(page)
    return { ...data, count: data?.count ?? 0, results: data?.results ?? [], page }
  } catch (error) {
    if (!(error instanceof ApiError && error.status === 404 && page > 1)) throw error
    const data = await read(1)
    return { ...data, count: data?.count ?? 0, results: data?.results ?? [], page: 1 }
  }
}

// Realtime: the NotificationProvider re-emits every websocket event as a DOM event, so pages
// can refetch what changed (payloads carry ids only, never personal data).
export const DATA_CHANGED_EVENT = 'oilmill:data-changed'
// After a gap (the network or the websocket came back, docs/specs/fase-2-ux-offline.md §3.2):
// what changed meanwhile was never announced, so every page reloads.
export const RESYNC_EVENT = 'oilmill:resync'

export function onResync(handler) {
  const listener = () => handler({ event: 'resync' })
  window.addEventListener(RESYNC_EVENT, listener)
  return () => window.removeEventListener(RESYNC_EVENT, listener)
}

// The page's handler runs for the events of its prefixes and after every resync.
export function onDataChanged(prefixes, handler) {
  const listener = (event) => {
    const type = event.detail?.event || ''
    if (prefixes.some((prefix) => type.startsWith(prefix))) handler(event.detail)
  }
  window.addEventListener(DATA_CHANGED_EVENT, listener)
  const stopResync = onResync(handler)
  return () => {
    window.removeEventListener(DATA_CHANGED_EVENT, listener)
    stopResync()
  }
}
