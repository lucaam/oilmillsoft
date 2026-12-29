import { afterEach, describe, expect, it, vi } from 'vitest'

const updateServiceWorker = vi.fn(async () => {})
let registerOptions = null
vi.mock('virtual:pwa-register', () => ({
  registerSW: (options) => {
    registerOptions = options
    return updateServiceWorker
  },
}))

const { UPDATE_CHECK_INTERVAL_MS, applyUpdate, getUpdateState, registerPwa, resetUpdateForTests, subscribeUpdate, waitForIdleOutbox } = await import('../register')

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
