// Recovery when the app shell does not start (docs/specs/pwa-notifiche.md §4.3).
//
// - reloadOnStaleChunk: a page opened before a deploy asks for a chunk the server no longer
//   has (Vite, "Load Error Handling": the `vite:preloadError` event). The page reloads by itself
//   once per build in this tab; a chunk of the same build that fails again, however long the
//   reload took, goes on to the error boundaries and to "Ripara l'app".
// - canRepair / repairApp: throw away the app shell this browser keeps, the Workbox precache
//   and the worker that serves it (as TREK does, client/src/utils/serviceWorkerShell.ts). The
//   next navigation goes to the server, and the app registers a fresh worker. Only while the
//   server answers: offline, the precache is the only way the app can start at all.
import { apiRequest } from '../lib/api'

// Not personal data: the build that already reloaded this tab once (its entry module's URL).
export const CHUNK_RELOAD_KEY = 'oilmill-pwa-chunk-reload'
export const HEALTH_TIMEOUT_MS = 3_000
const PRECACHE_NAME = 'workbox-precache'

// The failures that reached the boundaries after the automatic reload: they can tell a chunk
// that does not load from a bug of the page.
const chunkFailures = new WeakSet()

export function isChunkLoadFailure(error) {
  return Boolean(error) && typeof error === 'object' && chunkFailures.has(error)
}

// This page's build: the URL of its entry module, which the build names by its hash
// (/assets/index-<hash>.js). The same at every reload of a build, another one after a deploy.
export function currentBuild(doc = document) {
  return doc.querySelector('script[type="module"][src]')?.getAttribute('src') || 'dev'
}

function reloadedBuild() {
  try {
    return window.sessionStorage.getItem(CHUNK_RELOAD_KEY) ?? ''
  } catch {
    return null // storage unavailable: no automatic reload, it could never stop
  }
}

function markReloaded(build) {
  try {
    window.sessionStorage.setItem(CHUNK_RELOAD_KEY, build)
    return true
  } catch {
    return false
  }
}

// No timer: on a slow tablet the reload itself can take longer than any guard time, and a chunk
// that is missing for good would reload the page forever.
export function handlePreloadError(event, { build = currentBuild() } = {}) {
  const reloaded = reloadedBuild()
  if (reloaded !== null && reloaded !== build && markReloaded(build)) {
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
// must come back as JavaScript, not as a page put there by something in between. Each probe has
// a query of its own, so no cache can answer it: a CDN in front (Cloudflare rewrites the
// Cache-Control of .js files to hours) would let the browser answer from its HTTP cache with
// the server out of reach, and the repair would then delete the only copy the app starts from.
export async function canRepair({ timeoutMs = HEALTH_TIMEOUT_MS, now = Date.now() } = {}) {
  if (navigator.onLine === false) return false
  if (!(await hasAppShell())) return false
  try {
    const { headers } = await apiRequest(`${window.location.origin}/sw.js?repair-probe=${now}`, { method: 'HEAD', timeoutMs, report: false })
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
