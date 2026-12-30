// Network state of this device, without React (docs/specs/fase-2-ux-offline.md §3.2): lib/api.js
// reports every outcome here, the ConnectivityProvider turns it into
// online · offline · unreachable · syncing, and the outbox asks it before sending.
// It never imports lib/api.js (api.js imports this module).
//   offline: the browser says there is no network (navigator.onLine === false);
//   unreachable: there is a network but the API does not answer (a failed connection, the
//     probe's timeout, 502/503/504 from the proxy), until a request or the probe gets an
//     answer again. One request's timeout only asks for a probe (requestProbe).
// It also keeps the offset of the server's clock (the `Date` header), so the times of the
// operations sent later (occurred_at, X-Client-Queued-At) are the server's.

const UNREACHABLE_STATUSES = new Set([502, 503, 504])
// beyond this the Date header is not believable (a proxy with a wrong clock, a cached page)
const MAX_CLOCK_OFFSET_MS = 7 * 24 * 60 * 60 * 1000

const browserOnline = () => (typeof navigator === 'undefined' ? true : navigator.onLine !== false)

let state = {
  browserOnline: browserOnline(),
  reachable: true,
  lastSuccessAt: null,
  lastFailureAt: null,
  failureReason: null,
  // websocket of the NotificationProvider: connecting · live · polling
  realtime: 'connecting',
  clockOffsetMs: 0,
}
const listeners = new Set()

function emit() {
  listeners.forEach((listener) => {
    try {
      listener(state)
    } catch (error) {
      console.error('[network] listener failed', error)
    }
  })
}

function update(change) {
  const next = { ...state, ...change }
  if (Object.keys(change).every((key) => next[key] === state[key])) return
  state = next
  emit()
}

export function getNetworkState() {
  return state
}

export function subscribeNetwork(listener) {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

// online · offline · unreachable (syncing is the provider's, from the outbox)
export function networkStatus(current = state) {
  if (!current.browserOnline) return 'offline'
  if (!current.reachable) return 'unreachable'
  return 'online'
}

export const isBrowserOffline = () => !state.browserOnline

// Offset from the Date header: the server's second, half way through the request.
function clockOffset(dateHeader, startedAt, endedAt) {
  const serverMs = Date.parse(dateHeader || '')
  if (!Number.isFinite(serverMs)) return null
  const localMs = startedAt + (endedAt - startedAt) / 2
  const offset = serverMs + 500 - localMs // the header truncates to the second
  return Math.abs(offset) > MAX_CLOCK_OFFSET_MS ? null : Math.round(offset)
}

// An HTTP answer arrived (any status). A 502/503/504 page of the proxy says the backend is down;
// one in JSON is the backend itself answering (idempotency_in_progress, address_lookup_failed when
// the address service does not answer): it is up.
export function reportResponse({ status, date, contentType = null, startedAt = Date.now(), endedAt = Date.now() } = {}) {
  const change = {}
  const fromBackend = /json/i.test(contentType || '')
  if (UNREACHABLE_STATUSES.has(status) && !fromBackend) {
    Object.assign(change, { reachable: false, lastFailureAt: endedAt, failureReason: `http_${status}` })
  } else {
    Object.assign(change, { reachable: true, lastSuccessAt: endedAt, failureReason: null })
    const offset = clockOffset(date, startedAt, endedAt)
    if (offset !== null) change.clockOffsetMs = offset
  }
  change.browserOnline = browserOnline()
  update(change)
}

// The request never got an answer: network error, or the probe's own timeout.
export function reportNetworkFailure(reason = 'network') {
  update({ reachable: false, lastFailureAt: Date.now(), failureReason: reason, browserOnline: browserOnline() })
}

// One request timed out: not a verdict on the whole server. The ConnectivityProvider probes,
// and the probe's outcome decides (onProbeRequest).
const probeListeners = new Set()
export function requestProbe() {
  probeListeners.forEach((listener) => {
    try {
      listener()
    } catch (error) {
      console.error('[network] probe listener failed', error)
    }
  })
}

export function onProbeRequest(listener) {
  probeListeners.add(listener)
  return () => probeListeners.delete(listener)
}

export function setRealtime(mode) {
  update({ realtime: mode })
}

// Now on the server's clock.
export function serverNow() {
  return new Date(Date.now() + state.clockOffsetMs)
}

// ISO 8601 with the device's own offset (+01:00), as the backend expects for occurred_at.
export function toServerIso(localMs = Date.now()) {
  const date = new Date(localMs + state.clockOffsetMs)
  const pad = (value, size = 2) => String(Math.abs(Math.trunc(value))).padStart(size, '0')
  const offsetMinutes = -date.getTimezoneOffset()
  const sign = offsetMinutes >= 0 ? '+' : '-'
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}:${pad(date.getSeconds())}`
    + `.${pad(date.getMilliseconds(), 3)}${sign}${pad(offsetMinutes / 60)}:${pad(offsetMinutes % 60)}`
}

if (typeof window !== 'undefined') {
  window.addEventListener('online', () => update({ browserOnline: true }))
  window.addEventListener('offline', () => update({ browserOnline: false }))
}

// Tests only: back to a fresh device.
export function resetNetworkForTests(change = {}) {
  state = {
    browserOnline: browserOnline(),
    reachable: true,
    lastSuccessAt: null,
    lastFailureAt: null,
    failureReason: null,
    realtime: 'connecting',
    clockOffsetMs: 0,
    ...change,
  }
  emit()
}
