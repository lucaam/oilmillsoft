// The service worker: registration, "new version available", and the update the user asks for.
// The new worker waits (no automatic skipWaiting) until applyUpdate, which never cuts an
// operation the outbox is sending: the ones still waiting stay in IndexedDB and leave again
// after the reload.
import { registerSW } from 'virtual:pwa-register'
import { sameVersion } from '../lib/appVersion'
import { getOutbox } from '../offline/runtime'

export const UPDATE_CHECK_INTERVAL_MS = 60 * 60 * 1000

let state = Object.freeze({ updateAvailable: false, applying: false })
const listeners = new Set()
let updateServiceWorker = null
// the page's worker: null (none: no support, not registered, or its registration failed),
// 'pending' until virtual:pwa-register has it, then its ServiceWorkerRegistration
let worker = null
// the server release already acted upon, and the one waiting for the registration
let offeredRelease = null
let releaseOnRegistration = null
// without a worker the update is a plain reload (index.html is never cached)
let reloadInstead = false
// the release a reload of this tab was for ({ release, at }): one that did not bring it is
// offered again only after a while (a rolling deploy: the backend first, the web after)
const RELOADED_FOR_KEY = 'oilmill:pwa-reloaded-for'
export const REOFFER_AFTER_MS = 10 * 60 * 1000
let reofferTimer = null

function setState(change) {
  state = Object.freeze({ ...state, ...change })
  listeners.forEach((listener) => listener())
}

export const getUpdateState = () => state

export function subscribeUpdate(listener) {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

// The tablets stay open all day: look for a new version when they come back on screen and every
// hour.
function watchForUpdates(registration) {
  if (!registration) return
  const check = () => {
    if (navigator.onLine === false) return
    registration.update().catch((error) => console.debug('[pwa] update check failed', error))
  }
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') check()
  })
  setInterval(check, UPDATE_CHECK_INTERVAL_MS)
}

export function registerPwa() {
  if (updateServiceWorker || !('serviceWorker' in navigator)) return
  worker = 'pending'
  updateServiceWorker = registerSW({
    onNeedRefresh: () => setState({ updateAvailable: true }),
    onRegisteredSW: (_url, registration) => {
      worker = registration ?? null
      watchForUpdates(registration)
      checkAfterRegistration()
    },
    onRegisterError: (error) => {
      worker = null
      console.warn('[pwa] service worker registration failed', error)
      checkAfterRegistration()
    },
  })
}

function checkAfterRegistration() {
  const release = releaseOnRegistration
  releaseOnRegistration = null
  if (release) lookForRelease(release)
}

const releaseKey = (server) => `${server.version}+${server.commit ?? ''}`

function readReloadedFor() {
  try {
    const saved = JSON.parse(window.sessionStorage.getItem(RELOADED_FOR_KEY))
    return typeof saved?.release === 'string' && Number.isFinite(saved.at) ? saved : null
  } catch {
    return null
  }
}

function offerReload() {
  reloadInstead = true
  setState({ updateAvailable: true })
}

function lookForRelease(release) {
  if (worker === 'pending') {
    releaseOnRegistration = release
  } else if (worker) {
    // a new worker that installs and waits calls onNeedRefresh: the banner. One that finds
    // nothing means the web still serves the old image, whose bundle a reload would bring
    // again: the next hourly or visibility check looks once more.
    worker.update().catch((error) => console.debug('[pwa] update check failed', error))
  } else {
    const reloaded = readReloadedFor()
    const wait = reloaded?.release === release ? reloaded.at + REOFFER_AFTER_MS - Date.now() : 0
    if (wait <= 0) {
      offerReload()
    } else {
      clearTimeout(reofferTimer)
      reofferTimer = setTimeout(offerReload, wait)
    }
  }
}

// After a read of /auth/state/ (`app`, hooks/useCurrentUser.js): a server on another release
// than this bundle is looked for now, rather than at the next hourly check. Once per release
// of the server, however many reads bring it.
export function offerUpdateFor(server) {
  if (sameVersion(server)) return
  const release = releaseKey(server)
  if (release === offeredRelease) return
  offeredRelease = release
  lookForRelease(release)
}

function reloadPage() {
  try {
    window.sessionStorage.setItem(RELOADED_FOR_KEY, JSON.stringify({ release: offeredRelease, at: Date.now() }))
  } catch {
    // a reload that did not help is then offered again at once
  }
  window.location.reload()
}

// Resolves once no operation is being sent, by this tab or another one of the device.
export function waitForIdleOutbox(outbox = getOutbox()) {
  return new Promise((resolve) => {
    let unsubscribe = null
    let done = false
    const check = async () => {
      let busy = false
      try {
        const { sending, progress } = await outbox.summary()
        busy = sending > 0 || Boolean(progress)
      } catch (error) {
        // an outbox that cannot be read sends nothing
        console.warn('[pwa] cannot read the outbox', error)
      }
      if (done || busy) return
      done = true
      unsubscribe?.()
      resolve()
    }
    unsubscribe = outbox.subscribe(check)
    check()
  })
}

// The waiting worker takes over; the page reloads when it controls it (virtual:pwa-register).
// Without a worker the page reloads itself.
export async function applyUpdate({ outbox } = {}) {
  const activate = reloadInstead ? reloadPage : updateServiceWorker
  if (!activate || state.applying) return
  setState({ applying: true })
  await waitForIdleOutbox(outbox)
  await activate()
}

export function resetUpdateForTests() {
  state = Object.freeze({ updateAvailable: false, applying: false })
  listeners.clear()
  updateServiceWorker = null
  worker = null
  offeredRelease = null
  releaseOnRegistration = null
  reloadInstead = false
  clearTimeout(reofferTimer)
  reofferTimer = null
  try {
    window.sessionStorage.removeItem(RELOADED_FOR_KEY)
  } catch {
    // no storage in this environment
  }
}
