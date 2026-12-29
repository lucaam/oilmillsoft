import { vi } from 'vitest'

export const CHROME = 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36'
export const IPHONE = 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Mobile/15E148 Safari/604.1'
export const KEY = window.btoa(String.fromCharCode(...Uint8Array.from({ length: 65 }, (_, index) => index + 1))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
export const ENDPOINT = 'https://fcm.googleapis.com/fcm/send/device'

export const json = (data, status = 200) => ({ ok: status < 400, status, headers: new Headers(), json: async () => data })

// A browser with push: secure context, PushManager, Notification and the registration's push
// manager (one subscription at most). `apis: false`: none of them, as in Safari outside the Home Screen.
// `worker`: 'active' (the default), 'installing' (a first visit: the worker is still fetching the
// app, `registration.activate()` makes it active) or 'none' (no registration at all).
export function pushBrowser({ userAgent = CHROME, secure = true, apis = true, permission = 'default', subscribed = false, grant = 'granted', worker = 'active' } = {}) {
  const registration = { current: null, active: worker === 'active' ? {} : null }
  let activate = () => {}
  const ready = worker === 'active' ? Promise.resolve(registration) : new Promise((resolve) => { activate = resolve })
  registration.activate = () => { registration.active = {}; activate(registration) }
  const subscription = () => ({
    endpoint: ENDPOINT,
    options: { applicationServerKey: null },
    toJSON: () => ({ endpoint: ENDPOINT, keys: { p256dh: 'p', auth: 'a' } }),
    unsubscribe: vi.fn(async () => { registration.current = null }),
  })
  registration.pushManager = {
    getSubscription: vi.fn(async () => registration.current),
    subscribe: vi.fn(async () => {
      registration.current = subscription()
      return registration.current
    }),
  }
  if (subscribed) registration.current = subscription()
  vi.stubGlobal('isSecureContext', secure)
  vi.stubGlobal('navigator', {
    userAgent,
    // read by the focus handling of Mantine's tooltips and popovers (floating-ui)
    platform: userAgent === IPHONE ? 'iPhone' : 'Linux x86_64',
    maxTouchPoints: userAgent === IPHONE ? 5 : 0,
    onLine: true,
    ...(apis ? { serviceWorker: { ready, getRegistration: async () => (worker === 'none' ? undefined : registration) } } : {}),
  })
  if (apis) {
    vi.stubGlobal('PushManager', function PushManager() {})
    const notification = { permission, requestPermission: vi.fn(async () => { notification.permission = grant; return grant }) }
    vi.stubGlobal('Notification', notification)
  }
  return registration
}

// fetch answered by `routes` ('GET /notifications/push/': (body) => response), 404 otherwise.
export function server(routes = {}) {
  const fetchMock = vi.fn(async (url, init = {}) => {
    const key = `${init.method ?? 'GET'} ${String(url).replace(/^.*\/api\/v1/, '')}`
    const handler = routes[key] ?? (() => json({ detail: 'not found' }, 404))
    return handler(init.body ? JSON.parse(init.body) : undefined)
  })
  vi.stubGlobal('fetch', fetchMock)
  return fetchMock
}

export const ENABLED = { 'GET /notifications/push/': () => json({ public_key: KEY, enabled: true }) }
