// The service worker: registration, "new version available", and the update the user asks for.
// The new worker waits (no automatic skipWaiting) until applyUpdate, which never cuts an
// operation the outbox is sending: the ones still waiting stay in IndexedDB and leave again
// after the reload.
import { registerSW } from 'virtual:pwa-register'
import { getOutbox } from '../offline/runtime'

export const UPDATE_CHECK_INTERVAL_MS = 60 * 60 * 1000

let state = Object.freeze({ updateAvailable: false, applying: false })
const listeners = new Set()
let updateServiceWorker = null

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
  updateServiceWorker = registerSW({
    onNeedRefresh: () => setState({ updateAvailable: true }),
    onRegisteredSW: (_url, registration) => watchForUpdates(registration),
    onRegisterError: (error) => console.warn('[pwa] service worker registration failed', error),
  })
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
export async function applyUpdate({ outbox } = {}) {
  if (!updateServiceWorker || state.applying) return
  setState({ applying: true })
  await waitForIdleOutbox(outbox)
  await updateServiceWorker()
}

export function resetUpdateForTests() {
  state = Object.freeze({ updateAvailable: false, applying: false })
  listeners.clear()
  updateServiceWorker = null
}
