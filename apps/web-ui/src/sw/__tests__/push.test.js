import { describe, expect, it, vi } from 'vitest'
import { APP_BADGE, APP_ICON, handleNotificationClick, handlePush, handlePushSubscriptionChange } from '../push'

const ORIGIN = 'https://frantoio.example'

function windowClient(path, { focused = false, visible = focused } = {}) {
  const client = {
    url: `${ORIGIN}${path}`,
    focused,
    visibilityState: visible ? 'visible' : 'hidden',
    postMessage: vi.fn(),
  }
  client.focus = vi.fn(async () => client)
  return client
}

const answer = (data, status = 200) => ({ ok: status < 400, status, json: async () => data })

// The service worker's global scope, with what the handlers use.
function fakeWorker({ windows = [], fetchAnswers = [] } = {}) {
  const fetchMock = vi.fn(async () => fetchAnswers.shift() ?? answer({ subscribed: true }))
  return {
    location: new URL(`${ORIGIN}/sw.js`),
    clients: {
      matchAll: vi.fn(async () => windows),
      openWindow: vi.fn(async () => null),
    },
    registration: {
      showNotification: vi.fn(async () => {}),
      pushManager: {
        subscribe: vi.fn(async () => ({
          endpoint: 'https://updates.push.services.mozilla.com/wpush/v2/new',
          toJSON: () => ({ endpoint: 'https://updates.push.services.mozilla.com/wpush/v2/new', keys: { p256dh: 'p', auth: 'a' } }),
        })),
      },
    },
    navigator: { setAppBadge: vi.fn(async () => {}) },
    cookieStore: { get: vi.fn(async (name) => (name === 'csrftoken' ? { name, value: 'csrf-123' } : null)) },
    fetch: fetchMock,
  }
}

const pushEvent = (payload) => ({ data: { json: () => payload } })
const notificationEvent = (data) => ({ notification: { data, close: vi.fn() } })

describe('push', () => {
  it('shows a notification even for an empty push or one that is not JSON', async () => {
    const sw = fakeWorker()
    await handlePush(sw, { data: null })
    await handlePush(sw, { data: { json: () => { throw new SyntaxError('not json') } } })
    expect(sw.registration.showNotification).toHaveBeenCalledTimes(2)
    for (const [title, options] of sw.registration.showNotification.mock.calls) {
      expect(title).toBe('OilMill')
      expect(options).toMatchObject({ body: 'Nuova notifica', icon: APP_ICON, badge: APP_BADGE, data: {}, silent: false })
      expect(options.tag).toBeUndefined()
    }
  })

  it('shows the server text with its tag, and keeps only the event, ids and state', async () => {
    const sw = fakeWorker()
    await handlePush(sw, pushEvent({
      title: 'Partita 12 pronta',
      body: 'Apri la coda di OilMill.',
      tag: 'queue.updated',
      data: { event: 'queue.updated', id: 12, status: 'completed', customer_name: 'Mario Rossi', url: 'https://evil.example/' },
    }))
    const [title, options] = sw.registration.showNotification.mock.calls[0]
    expect(title).toBe('Partita 12 pronta')
    expect(options).toMatchObject({ body: 'Apri la coda di OilMill.', tag: 'queue.updated', renotify: true, silent: false })
    expect(options.data).toEqual({ event: 'queue.updated', id: 12, status: 'completed' })
    expect(sw.navigator.setAppBadge).toHaveBeenCalled()
  })

  it('is silent while a window of the app is visible and focused (the toast is already there)', async () => {
    const focused = fakeWorker({ windows: [windowClient('/queue', { focused: true })] })
    await handlePush(focused, pushEvent({ title: 'Nuova pesata' }))
    expect(focused.registration.showNotification.mock.calls[0][1].silent).toBe(true)

    const behind = fakeWorker({ windows: [windowClient('/queue', { visible: true })] })
    await handlePush(behind, pushEvent({ title: 'Nuova pesata' }))
    expect(behind.registration.showNotification.mock.calls[0][1].silent).toBe(false)

    const manual = fakeWorker({ windows: [windowClient('/manuale/coda/', { focused: true })] })
    await handlePush(manual, pushEvent({ title: 'Nuova pesata' }))
    expect(manual.registration.showNotification.mock.calls[0][1].silent).toBe(false)

    // the TV of the public queue shows no toasts: the notification is not silent there
    const tv = fakeWorker({ windows: [windowClient('/public_queue', { focused: true })] })
    await handlePush(tv, pushEvent({ title: 'Partita 12 pronta' }))
    expect(tv.registration.showNotification.mock.calls[0][1].silent).toBe(false)
  })
})

describe('notification click', () => {
  const DATA = { event: 'queue.updated', id: 12, status: 'completed', url: 'https://evil.example/phish' }

  it('brings an open window forward and lets its router navigate', async () => {
    const other = windowClient('/dashboard')
    const current = windowClient('/queue', { focused: true })
    const sw = fakeWorker({ windows: [other, current] })
    const event = notificationEvent(DATA)
    await handleNotificationClick(sw, event)
    expect(event.notification.close).toHaveBeenCalled()
    expect(current.focus).toHaveBeenCalled()
    expect(current.postMessage).toHaveBeenCalledWith({
      type: 'oilmill:notification-click',
      event: 'queue.updated',
      data: { event: 'queue.updated', id: 12, status: 'completed' },
    })
    expect(other.postMessage).not.toHaveBeenCalled()
    expect(sw.clients.openWindow).not.toHaveBeenCalled()
  })

  it('opens a window of this origin with the ids and the state only, whatever the data says', async () => {
    const sw = fakeWorker()
    await handleNotificationClick(sw, notificationEvent(DATA))
    expect(sw.clients.openWindow).toHaveBeenCalledWith('/?notification=queue.updated&id=12&status=completed')
    const [url] = sw.clients.openWindow.mock.calls[0]
    expect(new URL(url, ORIGIN).origin).toBe(ORIGIN)
  })

  it('never hands the click to the manuals site', async () => {
    const manual = windowClient('/manuale/', { focused: true })
    const sw = fakeWorker({ windows: [manual] })
    await handleNotificationClick(sw, notificationEvent({ event: 'credit.overdue', count: 3 }))
    expect(manual.postMessage).not.toHaveBeenCalled()
    expect(sw.clients.openWindow).toHaveBeenCalledWith('/?notification=credit.overdue&count=3')
  })

  it.each(['/public_queue', '/public/booking', '/public/booking/manage?token=x', '/public/weighing', '/public/unlock'])(
    'never hands the click to a public page (%s), and opens the app instead',
    async (path) => {
      const kiosk = windowClient(path, { focused: true })
      const sw = fakeWorker({ windows: [kiosk] })
      await handleNotificationClick(sw, notificationEvent({ event: 'queue.updated', id: 12 }))
      expect(kiosk.postMessage).not.toHaveBeenCalled()
      expect(kiosk.focus).not.toHaveBeenCalled()
      expect(sw.clients.openWindow).toHaveBeenCalledWith('/?notification=queue.updated&id=12')
    },
  )

  it('prefers a window of the app to a focused public page', async () => {
    const kiosk = windowClient('/public_queue', { focused: true })
    const app = windowClient('/queue')
    const sw = fakeWorker({ windows: [kiosk, app] })
    await handleNotificationClick(sw, notificationEvent({ event: 'queue.updated', id: 12 }))
    expect(app.postMessage).toHaveBeenCalledWith({ type: 'oilmill:notification-click', event: 'queue.updated', data: { event: 'queue.updated', id: 12 } })
    expect(kiosk.postMessage).not.toHaveBeenCalled()
    expect(sw.clients.openWindow).not.toHaveBeenCalled()
  })

  it('opens the app without parameters for a notification with no data', async () => {
    const sw = fakeWorker()
    await handleNotificationClick(sw, notificationEvent(undefined))
    expect(sw.clients.openWindow).toHaveBeenCalledWith('/')
  })
})

describe('pushsubscriptionchange', () => {
  const OLD = { endpoint: 'https://updates.push.services.mozilla.com/wpush/v2/old', options: { applicationServerKey: new Uint8Array([4, 1, 2]).buffer } }
  const sent = (sw) => sw.fetch.mock.calls.map(([url, init]) => ({ url, method: init.method, credentials: init.credentials, csrf: init.headers['X-CSRFToken'], body: init.body && JSON.parse(init.body) }))

  it('subscribes again with the same key, saves the new subscription, then deletes the old one', async () => {
    const sw = fakeWorker()
    await handlePushSubscriptionChange(sw, { oldSubscription: OLD, newSubscription: null })
    expect(sw.registration.pushManager.subscribe).toHaveBeenCalledWith({ userVisibleOnly: true, applicationServerKey: OLD.options.applicationServerKey })
    expect(sent(sw)).toEqual([
      {
        url: '/api/v1/notifications/push/',
        method: 'POST',
        credentials: 'same-origin',
        csrf: 'csrf-123',
        body: { subscription: { endpoint: 'https://updates.push.services.mozilla.com/wpush/v2/new', keys: { p256dh: 'p', auth: 'a' } } },
      },
      { url: '/api/v1/notifications/push/', method: 'DELETE', credentials: 'same-origin', csrf: 'csrf-123', body: { endpoint: OLD.endpoint } },
    ])
  })

  it('uses the subscription the browser already renewed', async () => {
    const sw = fakeWorker()
    const renewed = { endpoint: 'https://fcm.googleapis.com/fcm/send/renewed', toJSON: () => ({ endpoint: 'https://fcm.googleapis.com/fcm/send/renewed', keys: { p256dh: 'p', auth: 'a' } }) }
    await handlePushSubscriptionChange(sw, { oldSubscription: OLD, newSubscription: renewed })
    expect(sw.registration.pushManager.subscribe).not.toHaveBeenCalled()
    expect(sent(sw).map(({ method }) => method)).toEqual(['POST', 'DELETE'])
  })

  it('asks the server for its key when the old subscription does not tell it', async () => {
    const sw = fakeWorker({ fetchAnswers: [answer({ public_key: 'BKey', enabled: true })] })
    await handlePushSubscriptionChange(sw, { oldSubscription: null, newSubscription: null })
    expect(sent(sw)[0]).toMatchObject({ method: 'GET', credentials: 'same-origin' })
    expect(sw.registration.pushManager.subscribe).toHaveBeenCalledWith({ userVisibleOnly: true, applicationServerKey: 'BKey' })
    expect(sent(sw).map(({ method }) => method)).toEqual(['GET', 'POST'])
  })

  it('stops when the session is gone, without subscribing', async () => {
    const sw = fakeWorker({ fetchAnswers: [answer({ detail: 'no' }, 403)] })
    await expect(handlePushSubscriptionChange(sw, { oldSubscription: null })).rejects.toThrow('HTTP 403')
    expect(sw.registration.pushManager.subscribe).not.toHaveBeenCalled()
  })
})
