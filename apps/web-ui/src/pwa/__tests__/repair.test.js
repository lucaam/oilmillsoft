import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  CHUNK_RELOAD_KEY, canRepair, currentBuild, handlePreloadError, isChunkLoadFailure, reloadOnStaleChunk, repairApp,
  resetRepairForTests,
} from '../repair'
import { getNetworkState, resetNetworkForTests } from '../../offline/network'

let reload

beforeEach(() => {
  reload = vi.fn()
  vi.spyOn(window, 'location', 'get').mockReturnValue({ ...window.location, origin: 'https://frantoio.lan', reload })
})

afterEach(() => {
  resetRepairForTests()
  window.sessionStorage.clear()
  vi.useRealTimers()
})

// What Vite's preload helper does when a dynamic import fails.
function preloadError(payload = new TypeError('Failed to fetch dynamically imported module')) {
  const event = new Event('vite:preloadError', { cancelable: true })
  event.payload = payload
  window.dispatchEvent(event)
  return event
}

describe('reloadOnStaleChunk', () => {
  it('reloads at the first stale chunk, and lets the second one through to the boundaries', () => {
    reloadOnStaleChunk()

    const first = preloadError()
    expect(first.defaultPrevented).toBe(true)
    expect(reload).toHaveBeenCalledTimes(1)
    expect(isChunkLoadFailure(first.payload)).toBe(false)

    const second = preloadError()
    expect(second.defaultPrevented).toBe(false)
    expect(reload).toHaveBeenCalledTimes(1)
    expect(isChunkLoadFailure(second.payload)).toBe(true)
  })

  it('reloads once per build however slow the reload: a tablet that takes a minute to load never loops', () => {
    vi.useFakeTimers({ now: new Date('2026-12-30T10:00:00Z'), toFake: ['Date'] })
    reloadOnStaleChunk()
    preloadError()
    vi.setSystemTime(new Date('2026-12-30T10:01:00Z')) // the reload took 60 s
    const again = preloadError()
    expect(again.defaultPrevented).toBe(false)
    expect(isChunkLoadFailure(again.payload)).toBe(true)
    vi.setSystemTime(new Date('2026-12-30T11:00:00Z'))
    expect(preloadError().defaultPrevented).toBe(false)
    expect(reload).toHaveBeenCalledTimes(1)
  })

  it('a new build, after a deploy, gets its own single reload', () => {
    const stale = () => new Event('vite:preloadError', { cancelable: true })
    expect(handlePreloadError(stale(), { build: '/assets/index-AAAA.js' })).toBe(true)
    expect(handlePreloadError(stale(), { build: '/assets/index-AAAA.js' })).toBe(false)
    expect(handlePreloadError(stale(), { build: '/assets/index-BBBB.js' })).toBe(true)
    expect(handlePreloadError(stale(), { build: '/assets/index-BBBB.js' })).toBe(false)
    expect(reload).toHaveBeenCalledTimes(2)
  })

  it('names the build by the entry module of the page', () => {
    const doc = document.implementation.createHTMLDocument('')
    doc.head.innerHTML = '<link rel="modulepreload" href="/assets/vendor-1.js"><script type="module" crossorigin src="/assets/index-Cw7v_qt5.js"></script>'
    expect(currentBuild(doc)).toBe('/assets/index-Cw7v_qt5.js')
    expect(currentBuild(document.implementation.createHTMLDocument(''))).toBe('dev')
  })

  it('keeps only the build in the session storage', () => {
    reloadOnStaleChunk()
    preloadError()
    expect(Object.keys(window.sessionStorage)).toEqual([CHUNK_RELOAD_KEY])
    expect(window.sessionStorage.getItem(CHUNK_RELOAD_KEY)).toBe(currentBuild())
  })

  it('without a session storage it never reloads (no way to stop a loop)', () => {
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => { throw new Error('denied') })
    reloadOnStaleChunk()
    expect(preloadError().defaultPrevented).toBe(false)
    expect(reload).not.toHaveBeenCalled()
  })

  it('an ordinary error is not a chunk failure', () => {
    expect(isChunkLoadFailure(new Error('bug in the page'))).toBe(false)
    expect(isChunkLoadFailure(null)).toBe(false)
  })
})

// A browser with this origin's worker registrations and Cache Storage.
function stubBrowser({ online = true, registrations = [], cacheNames = [] } = {}) {
  const names = [...cacheNames]
  const caches = {
    keys: vi.fn(async () => [...names]),
    delete: vi.fn(async (name) => {
      const index = names.indexOf(name)
      if (index >= 0) names.splice(index, 1)
      return index >= 0
    }),
    names,
  }
  vi.stubGlobal('caches', caches)
  vi.stubGlobal('navigator', { onLine: online, serviceWorker: { getRegistrations: vi.fn(async () => registrations) } })
  return caches
}

const registration = () => ({ unregister: vi.fn(async () => true) })
const script = () => new Response(null, { status: 200, headers: { 'Content-Type': 'application/javascript' } })
const PRECACHE = 'workbox-precache-v2-https://frantoio.lan/'

describe('canRepair', () => {
  it('is false offline: the precache is the only way the app starts', async () => {
    const fetch = vi.fn(async () => new Response('{}', { status: 200 }))
    vi.stubGlobal('fetch', fetch)
    stubBrowser({ online: false, registrations: [registration()], cacheNames: [PRECACHE] })
    expect(await canRepair()).toBe(false)
    expect(fetch).not.toHaveBeenCalled()
  })

  it('is false without a service worker and without a precache: nothing to repair', async () => {
    const fetch = vi.fn(async () => new Response('{}', { status: 200 }))
    vi.stubGlobal('fetch', fetch)
    stubBrowser({ cacheNames: ['oilmill-branding'] })
    expect(await canRepair()).toBe(false)
    expect(fetch).not.toHaveBeenCalled()
  })

  it('is true with a registration and the web front serving the worker script, backend or not', async () => {
    const fetch = vi.fn(async () => script())
    vi.stubGlobal('fetch', fetch)
    stubBrowser({ registrations: [registration()] })
    expect(await canRepair()).toBe(true)
    expect(fetch.mock.calls[0][0]).toMatch(/^https:\/\/frantoio\.lan\/sw\.js\?repair-probe=\d+$/)
    expect(fetch.mock.calls[0][1].method).toBe('HEAD')
  })

  it('asks the server each time, with a query no cache has seen', async () => {
    const fetch = vi.fn(async () => script())
    vi.stubGlobal('fetch', fetch)
    stubBrowser({ registrations: [registration()] })
    await canRepair({ now: 1000 })
    await canRepair({ now: 2000 })
    expect(fetch.mock.calls.map(([url]) => new URL(url).search)).toEqual(['?repair-probe=1000', '?repair-probe=2000'])
  })

  it('is false when /sw.js comes back as a page (the SPA fallback or a proxy in between)', async () => {
    stubBrowser({ registrations: [registration()] })
    vi.stubGlobal('fetch', vi.fn(async () => new Response('', { status: 200, headers: { 'Content-Type': 'text/html' } })))
    expect(await canRepair()).toBe(false)
  })

  it('is true with only a precache left (the worker already gone)', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => script()))
    stubBrowser({ cacheNames: [PRECACHE] })
    expect(await canRepair()).toBe(true)
  })

  it('is false when the server does not answer, or answers with an error', async () => {
    stubBrowser({ registrations: [registration()] })
    vi.stubGlobal('fetch', vi.fn(async () => { throw new TypeError('Failed to fetch') }))
    expect(await canRepair()).toBe(false)
    vi.stubGlobal('fetch', vi.fn(async () => new Response('', { status: 502 })))
    expect(await canRepair()).toBe(false)
  })

  it('never moves the network state: it asks the web front, not the API', async () => {
    resetNetworkForTests()
    stubBrowser({ registrations: [registration()] })
    vi.stubGlobal('fetch', vi.fn(async () => new Response('', { status: 502, headers: { 'Content-Type': 'text/html' } })))
    expect(await canRepair()).toBe(false)
    vi.stubGlobal('fetch', vi.fn(async () => { throw new TypeError('Failed to fetch') }))
    expect(await canRepair()).toBe(false)
    expect(getNetworkState().reachable).toBe(true)

    resetNetworkForTests({ reachable: false })
    vi.stubGlobal('fetch', vi.fn(async () => script()))
    expect(await canRepair()).toBe(true)
    expect(getNetworkState().reachable).toBe(false)
  })

  it('gives up on a server that does not answer in time', async () => {
    stubBrowser({ registrations: [registration()] })
    vi.stubGlobal('fetch', vi.fn((_url, { signal }) => new Promise((_resolve, reject) => {
      signal.addEventListener('abort', () => reject(new DOMException('aborted', 'AbortError')))
    })))
    expect(await canRepair({ timeoutMs: 20 })).toBe(false)
  })
})

describe('repairApp', () => {
  it('deletes only the Workbox precache, unregisters the workers and reloads, leaving IndexedDB alone', async () => {
    const first = registration()
    const second = registration()
    const caches = stubBrowser({ registrations: [first, second], cacheNames: [PRECACHE, 'oilmill-branding', 'oilmill-pages'] })
    const deleteDatabase = vi.spyOn(globalThis.indexedDB, 'deleteDatabase')
    const open = vi.spyOn(globalThis.indexedDB, 'open')

    await repairApp()

    expect(caches.delete).toHaveBeenCalledTimes(1)
    expect(caches.names).toEqual(['oilmill-branding', 'oilmill-pages'])
    expect(first.unregister).toHaveBeenCalled()
    expect(second.unregister).toHaveBeenCalled()
    expect(deleteDatabase).not.toHaveBeenCalled()
    expect(open).not.toHaveBeenCalled()
    expect(reload).toHaveBeenCalledTimes(1)
  })

  it('reloads even when the caches cannot be read', async () => {
    stubBrowser({ registrations: [registration()] })
    vi.stubGlobal('caches', { keys: vi.fn(async () => { throw new Error('SecurityError') }) })
    vi.spyOn(console, 'warn').mockImplementation(() => {})
    await repairApp()
    expect(reload).toHaveBeenCalledTimes(1)
  })
})
