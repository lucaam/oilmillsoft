self.addEventListener('install', (event) => {
  self.skipWaiting()
})

self.addEventListener('activate', (event) => {
  event.waitUntil(self.clients.claim())
})

self.addEventListener('push', (event) => {
  let data = {}
  try {
    data = event.data ? event.data.json() : {}
  } catch (error) {
    data = { body: event.data?.text() || '' }
  }

  const title = data.title || 'OilMill'
  const options = {
    body: data.body || data.message || 'Nuova notifica',
    icon: data.icon || '/manifest.json',
    tag: data.tag || data.id || 'oilmill-notification',
    data: data.data || data,
  }
  event.waitUntil(self.registration.showNotification(title, options))
})

self.addEventListener('message', (event) => {
  if (event.data?.type !== 'show-notification') return
  const { title, body, tag, data } = event.data
  event.waitUntil(self.registration.showNotification(title || 'OilMill', {
    body: body || '',
    tag: tag || 'oilmill-notification',
    data: data || {},
  }))
})

self.addEventListener('notificationclick', (event) => {
  event.notification.close()
  const targetUrl = event.notification.data?.url || self.registration.scope
  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((clients) => {
      const currentClient = clients.find((client) => 'focus' in client)
      if (currentClient) {
        currentClient.navigate(targetUrl)
        return currentClient.focus()
      }
      return self.clients.openWindow(targetUrl)
    })
  )
})

self.addEventListener('fetch', (event) => {
  // Basic runtime fallback for navigation requests in the SPA
  if (event.request.mode === 'navigate') {
    event.respondWith(
      fetch(event.request).catch(() => caches.match('/index.html'))
    )
  }
})
