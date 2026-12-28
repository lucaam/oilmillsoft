import { ExpirationPlugin } from 'workbox-expiration'
import { cleanupOutdatedCaches, matchPrecache, precacheAndRoute } from 'workbox-precaching'
import { NavigationRoute, registerRoute } from 'workbox-routing'
import { NetworkFirst, StaleWhileRevalidate } from 'workbox-strategies'
import { BRANDING_MAX_ENTRIES, NAVIGATION_DENYLIST, isBrandingRequest } from './navigation'
import { handleNotificationClick, handlePush, handlePushSubscriptionChange } from './push'

const SHELL = 'index.html'

// '/' is a navigation like the others: no directory index from the precache
precacheAndRoute(self.__WB_MANIFEST, { directoryIndex: '', cleanURLs: false })
cleanupOutdatedCaches()

// In development Vite serves every page: a fallback would reload an old index.html.
if (import.meta.env.PROD) {
  // pages are never stored: past the timeout or offline, the precached shell answers
  const shellFallback = {
    cacheWillUpdate: async () => null,
    cachedResponseWillBeUsed: async ({ cachedResponse }) => cachedResponse ?? matchPrecache(SHELL),
  }
  const pages = new NetworkFirst({ cacheName: 'oilmill-pages', networkTimeoutSeconds: 3, plugins: [shellFallback] })
  registerRoute(new NavigationRoute(pages, { denylist: [...NAVIGATION_DENYLIST] }))
}

registerRoute(isBrandingRequest, new StaleWhileRevalidate({
  cacheName: 'oilmill-branding',
  plugins: [new ExpirationPlugin({ maxEntries: BRANDING_MAX_ENTRIES })],
}))

// the new version waits until the user asks for it
self.addEventListener('message', (event) => {
  if (event.data?.type === 'SKIP_WAITING') self.skipWaiting()
})

self.addEventListener('push', (event) => event.waitUntil(handlePush(self, event)))
self.addEventListener('notificationclick', (event) => event.waitUntil(handleNotificationClick(self, event)))
self.addEventListener('pushsubscriptionchange', (event) => event.waitUntil(handlePushSubscriptionChange(self, event)))
