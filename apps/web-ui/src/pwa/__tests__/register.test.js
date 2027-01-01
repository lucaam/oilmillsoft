import { afterEach, describe, expect, it, vi } from 'vitest'

const updateServiceWorker = vi.fn(async () => {})
let registerOptions = null
vi.mock('virtual:pwa-register', () => ({
  registerSW: (options) => {
    registerOptions = options
    return updateServiceWorker
  },
}))

// the bundle of a release (lib/appVersion.js reads it once, at import)
vi.stubEnv('VITE_APP_VERSION', '0.3.0')
vi.stubEnv('VITE_APP_COMMIT', 'a0a0a0a')
const { getNetworkState, resetNetworkForTests } = await import('../../offline/network')
const { REOFFER_AFTER_MS, UPDATE_CHECK_INTERVAL_MS, UPDATE_RETRY_AFTER_MS, applyUpdate, getUpdateState, offerUpdateFor, registerPwa, resetUpdateForTests, subscribeUpdate, waitForIdleOutbox } = await import('../register')

// The outbox's summary and change listeners, as offline/outbox.js has them.
function fakeOutbox(summary) {
  const listeners = new Set()
  let current = summary
  return {
    summary: vi.fn(async () => current),
    subscribe: (listener) => {
      listeners.add(listener)
      return () => listeners.delete(listener)
    },
    change(next) {
      current = next
      listeners.forEach((listener) => listener())
    },
    listeners,
  }
}

const IDLE = { pending: 0, sending: 0, progress: null }
const flush = () => new Promise((resolve) => setTimeout(resolve, 0))

afterEach(() => {
  resetUpdateForTests()
  updateServiceWorker.mockClear()
  registerOptions = null
  vi.useRealTimers()
  vi.restoreAllMocks()
})

function register() {
  vi.stubGlobal('navigator', { serviceWorker: {}, onLine: true })
  registerPwa()
}

describe('service worker updates', () => {
  it('tells the app a new version waits, without activating it', () => {
    register()
    const listener = vi.fn()
    subscribeUpdate(listener)
    expect(getUpdateState().updateAvailable).toBe(false)
    registerOptions.onNeedRefresh()
    expect(getUpdateState()).toEqual({ updateAvailable: true, applying: false })
    expect(listener).toHaveBeenCalledTimes(1)
    expect(updateServiceWorker).not.toHaveBeenCalled()
  })

  it('applyUpdate waits until the outbox stops sending, then activates the new worker', async () => {
    register()
    registerOptions.onNeedRefresh()
    const outbox = fakeOutbox({ pending: 2, sending: 1, progress: { done: 0, total: 2 } })
    const applied = applyUpdate({ outbox })
    await flush()
    expect(getUpdateState().applying).toBe(true)
    expect(updateServiceWorker).not.toHaveBeenCalled()

    // one sent, the second still on its way
    outbox.change({ pending: 1, sending: 1, progress: { done: 1, total: 2 } })
    await flush()
    expect(updateServiceWorker).not.toHaveBeenCalled()

    // what still waits stays in IndexedDB and leaves after the reload
    outbox.change({ pending: 1, sending: 0, progress: null })
    await applied
    expect(updateServiceWorker).toHaveBeenCalledTimes(1)
    expect(outbox.listeners.size).toBe(0)
  })

  it('applies at once with the outbox idle', async () => {
    register()
    registerOptions.onNeedRefresh()
    await applyUpdate({ outbox: fakeOutbox(IDLE) })
    expect(updateServiceWorker).toHaveBeenCalledTimes(1)
  })

  it('an outbox that cannot be read does not hold the update', async () => {
    register()
    vi.spyOn(console, 'warn').mockImplementation(() => {})
    const outbox = fakeOutbox(IDLE)
    outbox.summary.mockRejectedValue(new Error('IndexedDB unavailable'))
    await waitForIdleOutbox(outbox)
    expect(outbox.summary).toHaveBeenCalled()
  })

  it('looks for a new version every hour and when the page comes back on screen', () => {
    vi.useFakeTimers()
    register()
    const registration = { update: vi.fn(async () => {}) }
    registerOptions.onRegisteredSW('/sw.js', registration)
    vi.advanceTimersByTime(UPDATE_CHECK_INTERVAL_MS)
    expect(registration.update).toHaveBeenCalledTimes(1)
    document.dispatchEvent(new Event('visibilitychange'))
    expect(registration.update).toHaveBeenCalledTimes(2)
  })
})

const NEWER = { version: '0.3.1', commit: 'b1b1b1b' }

describe('a server on another release than the bundle', () => {
  function registered() {
    register()
    const registration = { update: vi.fn(async () => {}) }
    registerOptions.onRegisteredSW('/sw.js', registration)
    return registration
  }

  function withoutWorker() {
    vi.stubGlobal('navigator', { onLine: true })
    registerPwa()
  }

  // the web's /index.html naming its entry module (null: the web does not answer)
  function serveIndex(entry) {
    const fetch = vi.fn(async () => (entry === null
      ? Promise.reject(new TypeError('Failed to fetch'))
      : new Response(`<!doctype html><script type="module" crossorigin src="${entry}"></script>`, { status: 200, headers: { 'Content-Type': 'text/html' } })))
    vi.stubGlobal('fetch', fetch)
    return fetch
  }

  function spyReload() {
    const reload = vi.fn()
    vi.spyOn(window, 'location', 'get').mockReturnValue({ ...window.location, reload })
    return reload
  }

  it('asks the worker to look for it now, and the waiting worker offers the update', async () => {
    const registration = registered()
    offerUpdateFor(NEWER)
    expect(registration.update).toHaveBeenCalledTimes(1)
    // no banner until a new worker waits
    expect(getUpdateState().updateAvailable).toBe(false)
    registerOptions.onNeedRefresh()
    expect(getUpdateState().updateAvailable).toBe(true)
    await applyUpdate({ outbox: fakeOutbox(IDLE) })
    expect(updateServiceWorker).toHaveBeenCalledTimes(1)
  })

  it('looks once per release of the server, however many reads bring it', () => {
    const registration = registered()
    offerUpdateFor(NEWER)
    offerUpdateFor({ ...NEWER })
    offerUpdateFor(NEWER)
    expect(registration.update).toHaveBeenCalledTimes(1)
    offerUpdateFor({ version: '0.3.2', commit: 'c2c2c2c' })
    expect(registration.update).toHaveBeenCalledTimes(2)
  })

  it('does nothing for the same release, an unknown one or a development server', () => {
    const registration = registered()
    const reload = spyReload()
    for (const server of [{ version: '0.3.0', commit: 'a0a0a0a' }, { version: '0.3.0', commit: '' }, { version: 'sviluppo', commit: '' }, null, undefined, {}]) {
      offerUpdateFor(server)
    }
    expect(registration.update).not.toHaveBeenCalled()
    expect(getUpdateState().updateAvailable).toBe(false)
    expect(reload).not.toHaveBeenCalled()
  })

  it('leaves a worker that finds nothing new to the next check, without reloading', async () => {
    const registration = registered()
    const reload = spyReload()
    offerUpdateFor(NEWER)
    await flush()
    expect(registration.update).toHaveBeenCalledTimes(1)
    // no banner: nothing to apply, and the page never reloads by itself
    expect(getUpdateState().updateAvailable).toBe(false)
    expect(reload).not.toHaveBeenCalled()
  })

  it('waits for a registration still on its way, then looks once', () => {
    register()
    offerUpdateFor(NEWER)
    offerUpdateFor(NEWER)
    expect(getUpdateState().updateAvailable).toBe(false)
    const registration = { update: vi.fn(async () => {}) }
    registerOptions.onRegisteredSW('/sw.js', registration)
    expect(registration.update).toHaveBeenCalledTimes(1)
  })

  it('without a worker offers a reload, which waits until the outbox stops sending', async () => {
    withoutWorker()
    const reload = spyReload()
    const fetch = serveIndex('/assets/index-NEW.js')
    offerUpdateFor(NEWER)
    await vi.waitFor(() => expect(getUpdateState()).toEqual({ updateAvailable: true, applying: false }))
    expect(fetch.mock.calls[0][0]).toMatch(/\/index\.html\?build-probe=\d+$/)

    const outbox = fakeOutbox({ pending: 1, sending: 1, progress: { done: 0, total: 1 } })
    const applied = applyUpdate({ outbox })
    await flush()
    expect(getUpdateState().applying).toBe(true)
    expect(reload).not.toHaveBeenCalled()

    outbox.change({ pending: 0, sending: 0, progress: null })
    await applied
    expect(reload).toHaveBeenCalledTimes(1)
    expect(updateServiceWorker).not.toHaveBeenCalled()
  })

  it('offers the reload when the registration fails', async () => {
    register()
    serveIndex('/assets/index-NEW.js')
    vi.spyOn(console, 'warn').mockImplementation(() => {})
    offerUpdateFor(NEWER)
    expect(getUpdateState().updateAvailable).toBe(false)
    registerOptions.onRegisterError(new Error('insecure context'))
    await vi.waitFor(() => expect(getUpdateState().updateAvailable).toBe(true))
  })

  it('offers again, 10 minutes later, a release the reload did not bring (a rolling deploy)', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'] })
    withoutWorker()
    spyReload()
    serveIndex('/assets/index-NEW.js')
    offerUpdateFor(NEWER)
    await vi.waitFor(() => expect(getUpdateState().updateAvailable).toBe(true))
    await applyUpdate({ outbox: fakeOutbox(IDLE) })
    // the page after the reload: the web still serves the old bundle, the backend the new one
    const kept = Object.entries(window.sessionStorage)
    resetUpdateForTests()
    kept.forEach(([key, value]) => window.sessionStorage.setItem(key, value))
    withoutWorker()
    offerUpdateFor(NEWER)
    expect(getUpdateState().updateAvailable).toBe(false)
    await vi.advanceTimersByTimeAsync(REOFFER_AFTER_MS - 1000)
    expect(getUpdateState().updateAvailable).toBe(false)
    await vi.advanceTimersByTimeAsync(1000)
    await vi.waitFor(() => expect(getUpdateState()).toEqual({ updateAvailable: true, applying: false }))
  })

  it('offers at once a later release than the one the reload was for', async () => {
    withoutWorker()
    spyReload()
    serveIndex('/assets/index-NEW.js')
    offerUpdateFor(NEWER)
    await vi.waitFor(() => expect(getUpdateState().updateAvailable).toBe(true))
    await applyUpdate({ outbox: fakeOutbox(IDLE) })
    const kept = Object.entries(window.sessionStorage)
    resetUpdateForTests()
    kept.forEach(([key, value]) => window.sessionStorage.setItem(key, value))
    withoutWorker()
    offerUpdateFor({ version: '0.3.2', commit: 'c2c2c2c' })
    await vi.waitFor(() => expect(getUpdateState().updateAvailable).toBe(true))
  })

  it('a worker that finds nothing looks again 2 and 10 minutes later, then leaves it to the hourly check', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
    const registration = registered()
    offerUpdateFor(NEWER)
    await vi.advanceTimersByTimeAsync(0)
    expect(registration.update).toHaveBeenCalledTimes(1)
    await vi.advanceTimersByTimeAsync(UPDATE_RETRY_AFTER_MS[0])
    expect(registration.update).toHaveBeenCalledTimes(2)
    await vi.advanceTimersByTimeAsync(UPDATE_RETRY_AFTER_MS[1] - UPDATE_RETRY_AFTER_MS[0])
    expect(registration.update).toHaveBeenCalledTimes(3)
    await vi.advanceTimersByTimeAsync(60 * 60 * 1000 - 1)
    expect(registration.update).toHaveBeenCalledTimes(3) // no more retries (the hourly check is its own timer)
  })

  it('stops looking again once the new worker is installing', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
    const registration = registered()
    offerUpdateFor(NEWER)
    await vi.advanceTimersByTimeAsync(0)
    registration.installing = {} // the second look found it
    await vi.advanceTimersByTimeAsync(UPDATE_RETRY_AFTER_MS[1])
    expect(registration.update).toHaveBeenCalledTimes(1)
  })

  it('without a worker offers no reload while the web serves this page\'s bundle, and looks again later', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'] })
    document.head.innerHTML = '<script type="module" src="/assets/index-OLD.js"></script>'
    withoutWorker()
    const fetch = serveIndex('/assets/index-OLD.js') // the web is behind the backend (or ahead of it)
    offerUpdateFor(NEWER)
    await vi.advanceTimersByTimeAsync(0)
    expect(fetch).toHaveBeenCalledTimes(1)
    expect(getUpdateState().updateAvailable).toBe(false)
    serveIndex('/assets/index-NEW.js') // the web's rollout reached this device
    await vi.advanceTimersByTimeAsync(REOFFER_AFTER_MS)
    await vi.waitFor(() => expect(getUpdateState().updateAvailable).toBe(true))
    document.head.innerHTML = ''
  })

  it('the build probe never moves the network state: the web front restarting is not the API down', async () => {
    resetNetworkForTests()
    withoutWorker()
    const fetch = vi.fn(async () => new Response('<h1>502 Bad Gateway</h1>', { status: 502, headers: { 'Content-Type': 'text/html' } }))
    vi.stubGlobal('fetch', fetch)
    offerUpdateFor(NEWER)
    await vi.waitFor(() => expect(fetch).toHaveBeenCalledTimes(1))
    await flush()
    expect(getNetworkState().reachable).toBe(true)
    expect(getUpdateState().updateAvailable).toBe(false)
  })

  it('nor does a web front that answers while the API is down make it reachable', async () => {
    resetNetworkForTests({ reachable: false, failureReason: 'http_502' })
    withoutWorker()
    serveIndex('/assets/index-NEW.js')
    offerUpdateFor(NEWER)
    await vi.waitFor(() => expect(getUpdateState().updateAvailable).toBe(true))
    expect(getNetworkState().reachable).toBe(false)
  })

  it('without a worker offers nothing while the web does not answer', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'] })
    withoutWorker()
    serveIndex(null)
    offerUpdateFor(NEWER)
    await vi.advanceTimersByTimeAsync(REOFFER_AFTER_MS * 2)
    expect(getUpdateState().updateAvailable).toBe(false)
  })
})
