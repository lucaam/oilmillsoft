// Recovery when the app shell does not start (docs/specs/pwa-notifiche.md §4.3).
//
// - reloadOnStaleChunk: a page opened before a deploy asks for a chunk the server no longer
//   has (Vite, "Load Error Handling": the `vite:preloadError` event). The first time in the
//   session the page reloads by itself; if the chunk fails again right after, the error goes on
//   to the error boundaries.
// - canRepair / repairApp: throw away the app shell this browser keeps, the Workbox precache
//   and the worker that serves it (as TREK does, client/src/utils/serviceWorkerShell.ts). The
//   next navigation goes to the server, and the app registers a fresh worker. Only while the
//   server answers: offline, the precache is the only way the app can start at all.
import { apiRequest } from '../lib/api'

// Not personal data: only when the last automatic reload happened.
export const CHUNK_RELOAD_KEY = 'oilmill-pwa-chunk-reload'
// A failure within this time of the automatic reload is the same failure: no second reload.
export const CHUNK_RELOAD_GUARD_MS = 10_000
export const HEALTH_TIMEOUT_MS = 3_000
const PRECACHE_NAME = 'workbox-precache'

// The failures that reached the boundaries after the automatic reload: they can tell a chunk
// that does not load from a bug of the page.
const chunkFailures = new WeakSet()

export function isChunkLoadFailure(error) {
  return Boolean(error) && typeof error === 'object' && chunkFailures.has(error)
}

function readGuard() {
  try {
    return Number(window.sessionStorage.getItem(CHUNK_RELOAD_KEY)) || 0
  } catch {
    return null // storage unavailable: no automatic reload, it could never stop
  }
}

function writeGuard(now) {
  try {
    window.sessionStorage.setItem(CHUNK_RELOAD_KEY, String(now))
    return true
  } catch {
    return false
  }
}

export function handlePreloadError(event, { now = Date.now() } = {}) {
  const last = readGuard()
  if (last !== null && now - last >= CHUNK_RELOAD_GUARD_MS && writeGuard(now)) {
    event.preventDefault()
    window.location.reload()
    return true
  }
  if (event.payload && typeof event.payload === 'object') chunkFailures.add(event.payload)
  return false
}

const onPreloadError = (event) => handlePreloadError(event)

// Before the app mounts: the first lazy page can already fail. (The same listener twice is
// added once.)
export function reloadOnStaleChunk() {
  window.addEventListener('vite:preloadError', onPreloadError)
}

async function hasAppShell() {
  try {
    const registrations = await navigator.serviceWorker?.getRegistrations?.()
    if (registrations?.length) return true
  } catch {
    // no service worker API in this context: the caches may still be there
  }
  try {
    const names = await globalThis.caches?.keys?.()
    return Boolean(names?.some((name) => name.includes(PRECACHE_NAME)))
  } catch {
    return false
  }
}

// True when this browser keeps an app shell (a worker or a Workbox precache) and the web front
// serves it now: only then the app can be downloaded again. The probe is /sw.js, a static file
// nginx serves without the backend (the shell needs no backend: with the backend down the app
// starts with the session kept on the device) and the worker never answers from its cache; it
// must come back as JavaScript, not as a page put there by something in between.
export async function canRepair({ timeoutMs = HEALTH_TIMEOUT_MS } = {}) {
  if (navigator.onLine === false) return false
  if (!(await hasAppShell())) return false
  try {
    const { headers } = await apiRequest(`${window.location.origin}/sw.js`, { method: 'HEAD', timeoutMs, probe: true })
    return /javascript/i.test(headers?.get?.('Content-Type') ?? '')
  } catch {
    return false
  }
}

// Deletes the Workbox precache (only that: the branding cache stays), unregisters this origin's
// service workers and reloads, so the next navigation goes to the server.
// IndexedDB is not touched: the outbox with the operations still waiting and the read cache stay.
// The push subscription of the device goes with the worker's registration: the server deletes
// its row at the first 404/410 of the push service, as in TREK. After the repair the user turns
// notifications on again from their card.
export async function repairApp() {
  try {
    const names = (await globalThis.caches?.keys?.()) ?? []
    await Promise.all(names.filter((name) => name.includes(PRECACHE_NAME)).map((name) => globalThis.caches.delete(name)))
  } catch (error) {
    console.warn('[pwa] cannot delete the precache', error)
  }
  try {
    const registrations = (await navigator.serviceWorker?.getRegistrations?.()) ?? []
    await Promise.all(registrations.map((registration) => registration.unregister()))
  } catch (error) {
    console.warn('[pwa] cannot unregister the service worker', error)
  }
  window.location.reload()
}

export function resetRepairForTests() {
  window.removeEventListener('vite:preloadError', onPreloadError)
}
