import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ApiError } from '../../lib/api'
import {
  LOGOUT_TIMEOUT_MS, disablePush, enablePush, getPushConfig, pushErrorReason, pushSupport, resyncPush, sendTestPush,
  unsubscribePush,
} from '../push'

const toBase64Url = (bytes) => window.btoa(String.fromCharCode(...bytes)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
const KEY_BYTES = Uint8Array.from({ length: 65 }, (_, index) => index + 1)
const OLD_KEY_BYTES = Uint8Array.from({ length: 65 }, (_, index) => 200 - index)
const KEY = toBase64Url(KEY_BYTES)

const CHROME = 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36'
const IPHONE = 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Mobile/15E148 Safari/604.1'

const json = (data, status = 200) => ({ ok: status < 400, status, headers: new Headers(), json: async () => data })

// A browser's push manager: one subscription at most, as in the browsers.
function fakeRegistration({ keyBytes = null, endpoint = 'https://fcm.googleapis.com/fcm/send/old', calls = [] } = {}) {
  const registration = { current: null, calls }
  const makeSubscription = (url, key) => ({
    endpoint: url,
    options: { applicationServerKey: key ? Uint8Array.from(key).buffer : null },
    toJSON: () => ({ endpoint: url, keys: { p256dh: 'p256dh', auth: 'auth' } }),
    unsubscribe: vi.fn(async () => {
      calls.push(`unsubscribe ${url}`)
      if (registration.current?.endpoint === url) registration.current = null
      return true
    }),
  })
  registration.pushManager = {
    getSubscription: vi.fn(async () => registration.current),
    subscribe: vi.fn(async ({ applicationServerKey }) => {
      calls.push('subscribe')
      registration.current = makeSubscription('https://fcm.googleapis.com/fcm/send/new', applicationServerKey)
      return registration.current
    }),
  }
  if (keyBytes) registration.current = makeSubscription(endpoint, keyBytes)
  return registration
}

function browser({ userAgent = CHROME, permission = 'default', secure = true, push = true, standalone = false, maxTouchPoints = 0, registration = null } = {}) {
  vi.stubGlobal('isSecureContext', secure)
  vi.stubGlobal('navigator', {
    userAgent,
    maxTouchPoints,
    standalone,
    onLine: true,
    ...(push ? { serviceWorker: { getRegistration: vi.fn(async () => registration ?? undefined), ready: Promise.resolve(registration) } } : {}),
  })
  // jsdom has neither: without `push` they stay missing
  if (push) {
    vi.stubGlobal('PushManager', function PushManager() {})
    vi.stubGlobal('Notification', { permission, requestPermission: vi.fn(async () => permission) })
  }
}

const requests = (fetchMock) => fetchMock.mock.calls.map(([url, init]) => [init?.method ?? 'GET', String(url).replace(/^.*\/api\/v1/, ''), init?.body ? JSON.parse(init.body) : undefined])

describe('pushSupport', () => {
  it('needs a secure context first', () => {
    browser({ secure: false })
    expect(pushSupport()).toEqual({ supported: false, reason: 'insecure' })
  })

  it('tells an iPhone outside the Home Screen to add the app, not "unsupported"', () => {
    browser({ userAgent: IPHONE, push: false })
    expect(pushSupport()).toEqual({ supported: false, reason: 'ios_not_installed' })
  })

  it('says unsupported where the APIs are missing outside iOS, and on iOS already installed', () => {
    browser({ push: false })
    expect(pushSupport()).toEqual({ supported: false, reason: 'unsupported' })
    browser({ userAgent: IPHONE, push: false, standalone: true })
    expect(pushSupport()).toEqual({ supported: false, reason: 'unsupported' })
  })

  it('reports a server without push and a permission blocked in the browser', () => {
    browser()
    expect(pushSupport({ enabled: false })).toEqual({ supported: false, reason: 'server_disabled' })
    browser({ permission: 'denied' })
    expect(pushSupport({ enabled: true })).toEqual({ supported: false, reason: 'denied' })
    browser({ permission: 'granted' })
    expect(pushSupport({ enabled: true })).toEqual({ supported: true, reason: null })
  })
})

describe('getPushConfig', () => {
  it('is enabled only with a key and the server saying so, with the events it pushes', async () => {
    browser()
    vi.stubGlobal('fetch', vi.fn()
      .mockResolvedValueOnce(json({ public_key: KEY, enabled: true, push_events: ['weighing.created', 42, 'queue.updated'] }))
      .mockResolvedValueOnce(json({ public_key: '', enabled: true, push_events: ['weighing.created'] }))
      .mockResolvedValueOnce(json({ public_key: KEY, enabled: true })))
    expect(await getPushConfig()).toEqual({ publicKey: KEY, enabled: true, pushEvents: ['weighing.created', 'queue.updated'] })
    expect(await getPushConfig()).toEqual({ publicKey: '', enabled: false, pushEvents: [] })
    // a server that does not name them pushes none we can count on
    expect(await getPushConfig()).toEqual({ publicKey: KEY, enabled: true, pushEvents: [] })
  })
})

describe('enablePush', () => {
  it('asks for the permission before any request, then subscribes and saves the subscription', async () => {
    const calls = []
    const registration = fakeRegistration({ calls })
    browser({ registration })
    window.Notification.requestPermission = vi.fn(async () => {
      calls.push('permission')
      return 'granted'
    })
    const fetchMock = vi.fn(async (url, init) => {
      calls.push(`${init.method} ${url}`)
      return json({ subscribed: true })
    })
    vi.stubGlobal('fetch', fetchMock)

    const result = await enablePush({ publicKey: KEY, registration })

    expect(result.permission).toBe('granted')
    expect(result.subscription.endpoint).toBe('https://fcm.googleapis.com/fcm/send/new')
    expect(calls).toEqual(['permission', 'subscribe', 'POST /api/v1/notifications/push/'])
    expect(registration.pushManager.subscribe).toHaveBeenCalledWith({ userVisibleOnly: true, applicationServerKey: KEY_BYTES })
    expect(requests(fetchMock)[0][2]).toEqual({ subscription: { endpoint: 'https://fcm.googleapis.com/fcm/send/new', keys: { p256dh: 'p256dh', auth: 'auth' } } })
  })

  it('stops at a refused permission, without subscribing or calling the server', async () => {
    const registration = fakeRegistration()
    browser({ registration })
    window.Notification.requestPermission = vi.fn(async () => 'denied')
    const fetchMock = vi.fn()
    vi.stubGlobal('fetch', fetchMock)
    expect(await enablePush({ publicKey: KEY, registration })).toEqual({ permission: 'denied', subscription: null })
    expect(registration.pushManager.subscribe).not.toHaveBeenCalled()
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it('undoes the browser subscription when the server refuses it', async () => {
    const calls = []
    const registration = fakeRegistration({ calls })
    browser({ registration })
    window.Notification.requestPermission = vi.fn(async () => 'granted')
    vi.stubGlobal('fetch', vi.fn(async () => json({ detail: 'Endpoint non ammesso.', code: 'push_endpoint_not_allowed' }, 400)))

    const failure = await enablePush({ publicKey: KEY, registration }).catch((error) => error)

    expect(failure).toBeInstanceOf(ApiError)
    expect(pushErrorReason(failure)).toBe('push_endpoint_not_allowed')
    expect(calls).toEqual(['subscribe', 'unsubscribe https://fcm.googleapis.com/fcm/send/new'])
    expect(await registration.pushManager.getSubscription()).toBeNull()
  })

  it('undoes the browser subscription when the endpoint belongs to another user (409), then names the conflict', async () => {
    const calls = []
    const registration = fakeRegistration({ calls })
    browser({ registration })
    window.Notification.requestPermission = vi.fn(async () => 'granted')
    vi.stubGlobal('fetch', vi.fn(async () => json({ detail: "L'endpoint è di un altro utente.", code: 'push_subscription_conflict' }, 409)))
    const failure = await enablePush({ publicKey: KEY, registration }).catch((error) => error)
    expect(pushErrorReason(failure)).toBe('push_subscription_conflict')
    expect(calls).toEqual(['subscribe', 'unsubscribe https://fcm.googleapis.com/fcm/send/new'])
  })

  it('replaces a subscription made with a previous server key', async () => {
    const calls = []
    const registration = fakeRegistration({ keyBytes: OLD_KEY_BYTES, calls })
    browser({ registration })
    window.Notification.requestPermission = vi.fn(async () => 'granted')
    vi.stubGlobal('fetch', vi.fn(async () => json({ subscribed: true })))
    await enablePush({ publicKey: KEY, registration })
    expect(calls).toEqual(['unsubscribe https://fcm.googleapis.com/fcm/send/old', 'subscribe'])
  })
})

describe('resyncPush', () => {
  it('does nothing without a subscription on this device', async () => {
    const registration = fakeRegistration()
    browser({ permission: 'granted', registration })
    const fetchMock = vi.fn()
    vi.stubGlobal('fetch', fetchMock)
    expect(await resyncPush(KEY)).toBeNull()
    expect(registration.pushManager.subscribe).not.toHaveBeenCalled()
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it('presents the same subscription again to the server (the user signed in now owns it)', async () => {
    const registration = fakeRegistration({ keyBytes: KEY_BYTES })
    browser({ permission: 'granted', registration })
    const fetchMock = vi.fn(async () => json({ subscribed: true }))
    vi.stubGlobal('fetch', fetchMock)
    await resyncPush(KEY)
    expect(registration.pushManager.subscribe).not.toHaveBeenCalled()
    expect(requests(fetchMock)).toEqual([['POST', '/notifications/push/', { subscription: { endpoint: 'https://fcm.googleapis.com/fcm/send/old', keys: { p256dh: 'p256dh', auth: 'auth' } } }]])
  })

  it('subscribes again when the server key changed, and the server forgets the old endpoint', async () => {
    const calls = []
    const registration = fakeRegistration({ keyBytes: OLD_KEY_BYTES, calls })
    browser({ permission: 'granted', registration })
    const fetchMock = vi.fn(async () => json({ subscribed: true }))
    vi.stubGlobal('fetch', fetchMock)

    const renewed = await resyncPush(KEY)

    expect(calls).toEqual(['unsubscribe https://fcm.googleapis.com/fcm/send/old', 'subscribe'])
    expect(renewed.endpoint).toBe('https://fcm.googleapis.com/fcm/send/new')
    expect(requests(fetchMock).map(([method, , body]) => [method, body.endpoint ?? body.subscription.endpoint])).toEqual([
      ['POST', 'https://fcm.googleapis.com/fcm/send/new'],
      ['DELETE', 'https://fcm.googleapis.com/fcm/send/old'],
    ])
  })

  it('never asks for a permission it does not have', async () => {
    const registration = fakeRegistration({ keyBytes: KEY_BYTES })
    browser({ permission: 'default', registration })
    const fetchMock = vi.fn()
    vi.stubGlobal('fetch', fetchMock)
    expect(await resyncPush(KEY)).toBeNull()
    expect(window.Notification.requestPermission).not.toHaveBeenCalled()
    expect(fetchMock).not.toHaveBeenCalled()
  })
})

describe('disablePush and sendTestPush', () => {
  it('deletes on the server first, and unsubscribes the browser even when the server fails', async () => {
    const calls = []
    const registration = fakeRegistration({ keyBytes: KEY_BYTES, calls })
    browser({ permission: 'granted', registration })
    const fetchMock = vi.fn(async (_url, init) => {
      calls.push(init.method)
      return json({ detail: 'boom' }, 500)
    })
    vi.stubGlobal('fetch', fetchMock)
    vi.spyOn(console, 'warn').mockImplementation(() => {})
    await disablePush({ registration })
    expect(calls).toEqual(['DELETE', 'unsubscribe https://fcm.googleapis.com/fcm/send/old'])
    expect(requests(fetchMock)[0][2]).toEqual({ endpoint: 'https://fcm.googleapis.com/fcm/send/old' })
  })

  it('sends the test to this device only', async () => {
    const registration = fakeRegistration({ keyBytes: KEY_BYTES })
    browser({ permission: 'granted', registration })
    const fetchMock = vi.fn(async () => json({ sent: 1, failed: 0 }))
    vi.stubGlobal('fetch', fetchMock)
    expect(await sendTestPush({ registration })).toEqual({ sent: 1, failed: 0 })
    expect(requests(fetchMock)).toEqual([['POST', '/notifications/push/test/', { endpoint: 'https://fcm.googleapis.com/fcm/send/old' }]])
  })

  it.each([
    [new ApiError('x', 404, { code: 'push_no_subscription' }), 'push_no_subscription'],
    [new ApiError('x', 409, { code: 'push_not_configured' }), 'push_not_configured'],
    [new ApiError('x', 400, { code: 'push_subscription_invalid' }), 'push_subscription_invalid'],
    [new ApiError('x', 409, { code: 'push_subscription_conflict' }), 'push_subscription_conflict'],
    [new ApiError('x', 403, { detail: 'no' }), 'forbidden'],
    [new ApiError('x', 429, { detail: 'slow down' }), 'throttled'],
    [new ApiError('x', 500, null), null],
    [new Error('network'), null],
  ])('names the refusal %#', (error, reason) => {
    expect(pushErrorReason(error)).toBe(reason)
  })
})

describe('unsubscribePush (logout)', () => {
  beforeEach(() => vi.useFakeTimers())
  afterEach(() => vi.useRealTimers())

  it('deletes this device on the server and keeps the browser subscription', async () => {
    const calls = []
    const registration = fakeRegistration({ keyBytes: KEY_BYTES, calls })
    browser({ permission: 'granted', registration })
    const fetchMock = vi.fn(async () => ({ ok: true, status: 204, headers: new Headers(), json: async () => null }))
    vi.stubGlobal('fetch', fetchMock)
    await unsubscribePush()
    expect(requests(fetchMock)).toEqual([['DELETE', '/notifications/push/', { endpoint: 'https://fcm.googleapis.com/fcm/send/old' }]])
    expect(calls).toEqual([])
  })

  it('gives up after the timeout when the server does not answer', async () => {
    const registration = fakeRegistration({ keyBytes: KEY_BYTES })
    browser({ permission: 'granted', registration })
    vi.spyOn(console, 'warn').mockImplementation(() => {})
    vi.stubGlobal('fetch', vi.fn(() => new Promise(() => {})))
    let done = false
    const logout = unsubscribePush().then(() => { done = true })
    await vi.advanceTimersByTimeAsync(LOGOUT_TIMEOUT_MS - 1)
    expect(done).toBe(false)
    await vi.advanceTimersByTimeAsync(1)
    await logout
    expect(done).toBe(true)
  })

  it('gives up after the timeout even when the browser does not answer', async () => {
    browser({ permission: 'granted' })
    navigator.serviceWorker.getRegistration = vi.fn(() => new Promise(() => {}))
    let done = false
    const logout = unsubscribePush().then(() => { done = true })
    await vi.advanceTimersByTimeAsync(LOGOUT_TIMEOUT_MS)
    await logout
    expect(done).toBe(true)
  })
})
