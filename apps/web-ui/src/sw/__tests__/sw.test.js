import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { NAVIGATION_DENYLIST, isBrandingRequest } from '../navigation'

// The wiring of sw.js, with Workbox replaced by recorders.
const workbox = vi.hoisted(() => ({ routes: [], precached: null, strategies: [], matchPrecache: null }))
vi.mock('workbox-precaching', () => ({
  precacheAndRoute: (entries, options) => { workbox.precached = { entries, options } },
  cleanupOutdatedCaches: vi.fn(),
  matchPrecache: (url) => workbox.matchPrecache(url),
}))
vi.mock('workbox-routing', () => ({
  registerRoute: (match, handler) => workbox.routes.push({ match, handler }),
  NavigationRoute: class {
    constructor(handler, options) {
      this.kind = 'navigation'
      this.handler = handler
      this.options = options
    }
  },
}))
vi.mock('workbox-strategies', () => {
  const strategy = (kind) => class {
    constructor(options) {
      this.kind = kind
      this.options = options
      workbox.strategies.push(this)
    }
  }
  return { NetworkFirst: strategy('NetworkFirst'), StaleWhileRevalidate: strategy('StaleWhileRevalidate') }
})
vi.mock('workbox-expiration', () => ({
  ExpirationPlugin: class {
    constructor(options) {
      this.options = options
    }
  },
}))

const listeners = {}
const MANIFEST = [{ url: 'index.html', revision: 'abc' }, { url: 'assets/index-1.js', revision: null }]

beforeAll(async () => {
  vi.stubEnv('PROD', true)
  self.__WB_MANIFEST = MANIFEST
  self.skipWaiting = vi.fn()
  vi.spyOn(self, 'addEventListener').mockImplementation((type, listener) => { listeners[type] = listener })
  await import('../sw.js')
})

afterAll(() => {
  vi.unstubAllEnvs()
  delete self.__WB_MANIFEST
  delete self.skipWaiting
})

describe('sw.js', () => {
  it('precaches the build manifest, without serving "/" from it', () => {
    expect(workbox.precached).toEqual({ entries: MANIFEST, options: { directoryIndex: '', cleanURLs: false } })
  })

  it('has the navigation route with the denylist and the branding route, nothing else', () => {
    expect(workbox.routes).toHaveLength(2)
    const [navigation, branding] = workbox.routes
    expect(navigation.match.kind).toBe('navigation')
    expect(navigation.match.options.denylist).toEqual([...NAVIGATION_DENYLIST])
    expect(branding.match).toBe(isBrandingRequest)
    expect(branding.handler.kind).toBe('StaleWhileRevalidate')
    expect(branding.handler.options.plugins[0].options).toEqual({ maxEntries: 10 })
  })

  it('serves pages from the network for 3 s, then the precached shell, and never stores them', async () => {
    const pages = workbox.routes[0].match.handler
    expect(pages.kind).toBe('NetworkFirst')
    expect(pages.options.networkTimeoutSeconds).toBe(3)
    const [plugin] = pages.options.plugins
    expect(await plugin.cacheWillUpdate({ response: new Response('<html>') })).toBeNull()
    const shell = new Response('<html>shell')
    workbox.matchPrecache = vi.fn(async () => shell)
    expect(await plugin.cachedResponseWillBeUsed({ cachedResponse: undefined })).toBe(shell)
    expect(workbox.matchPrecache).toHaveBeenCalledWith('index.html')
  })

  it('waits for the user before taking over: skipWaiting only on SKIP_WAITING', () => {
    expect(listeners.install).toBeUndefined()
    expect(listeners.activate).toBeUndefined()
    expect(self.skipWaiting).not.toHaveBeenCalled()
    listeners.message({ data: { type: 'other' } })
    expect(self.skipWaiting).not.toHaveBeenCalled()
    listeners.message({ data: { type: 'SKIP_WAITING' } })
    expect(self.skipWaiting).toHaveBeenCalledTimes(1)
  })

  it('handles push, the click and the renewal of the subscription', () => {
    expect(Object.keys(listeners).sort()).toEqual(['message', 'notificationclick', 'push', 'pushsubscriptionchange'])
  })
})
