import { NOTIFICATION_CLICK, notificationData, notificationUrl } from '../pwa/notificationData'

export const APP_ICON = '/icons/icon-192.png'
export const APP_BADGE = '/icons/icon-96.png'
export const PUSH_API = '/api/v1/notifications/push/'
const DEFAULT_TITLE = 'OilMill'
const DEFAULT_BODY = 'Nuova notifica'
// windows that are not the app: the manuals site, the public queue, the portal and the booking pages
const NOT_THE_APP = /^\/(?:manuale|public|public_queue)(?:\/|$)/

const text = (value) => (typeof value === 'string' ? value.trim() : '')

export function readPayload(event) {
  try {
    const payload = event?.data?.json()
    return payload && typeof payload === 'object' ? payload : {}
  } catch {
    return {}
  }
}

// The app's windows of this origin.
export async function appWindows(sw) {
  const windows = await sw.clients.matchAll({ type: 'window', includeUncontrolled: true })
  return windows.filter((client) => {
    const url = new URL(client.url)
    return url.origin === sw.location.origin && !NOT_THE_APP.test(url.pathname)
  })
}

// Always a notification, even for an empty payload: WebKit revokes the subscriptions of pushes
// that show nothing. Silent while the app is on screen: its toast is already there.
export async function handlePush(sw, event) {
  const payload = readPayload(event)
  const windows = await appWindows(sw)
  const inForeground = windows.some((client) => client.visibilityState === 'visible' && client.focused)
  const tag = text(payload.tag)
  await sw.registration.showNotification(text(payload.title) || DEFAULT_TITLE, {
    body: text(payload.body) || DEFAULT_BODY,
    icon: APP_ICON,
    badge: APP_BADGE,
    data: notificationData(payload.data),
    silent: inForeground,
    ...(tag ? { tag, renotify: true } : {}),
  })
  if (typeof sw.navigator?.setAppBadge === 'function') {
    await sw.navigator.setAppBadge().catch((error) => console.debug('[sw] app badge', error))
  }
}

// An open window navigates with its router; otherwise a new one opens on this origin only.
export async function handleNotificationClick(sw, event) {
  event.notification.close()
  const data = notificationData(event.notification.data)
  const windows = await appWindows(sw)
  const target = windows.find((client) => client.focused) ?? windows.find((client) => client.visibilityState === 'visible') ?? windows[0]
  if (!target) {
    await sw.clients.openWindow(notificationUrl(data))
    return
  }
  try {
    await target.focus()
  } catch (error) {
    console.debug('[sw] focus refused', error)
  }
  target.postMessage({ type: NOTIFICATION_CLICK, event: data.event ?? null, data })
}

// The CSRF cookie src/lib/api.js reads, through the Cookie Store API: a worker has no
// document.cookie. Without that API the server refuses the write, and resyncPush mends it.
async function csrfToken(sw) {
  try {
    return (await sw.cookieStore?.get('csrftoken'))?.value ?? ''
  } catch {
    return ''
  }
}

async function callPushApi(sw, method, body) {
  const token = await csrfToken(sw)
  const response = await sw.fetch(PUSH_API, {
    method,
    credentials: 'same-origin',
    headers: { 'Content-Type': 'application/json', ...(token ? { 'X-CSRFToken': token } : {}) },
    body: body === undefined ? undefined : JSON.stringify(body),
  })
  if (!response.ok) throw new Error(`${method} ${PUSH_API}: HTTP ${response.status}`)
  return response.status === 204 ? null : response.json().catch(() => null)
}

async function serverKey(sw, oldSubscription) {
  const key = oldSubscription?.options?.applicationServerKey
  if (key) return key
  return text((await callPushApi(sw, 'GET'))?.public_key)
}

// The push service replaced or dropped the subscription: the server gets the new one, then
// forgets the old one. A failure is mended by resyncPush at the next start of the app.
export async function handlePushSubscriptionChange(sw, event) {
  const oldSubscription = event.oldSubscription ?? null
  let subscription = event.newSubscription ?? null
  if (!subscription) {
    const applicationServerKey = await serverKey(sw, oldSubscription)
    if (!applicationServerKey) return
    subscription = await sw.registration.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey })
  }
  await callPushApi(sw, 'POST', { subscription: subscription.toJSON() })
  if (oldSubscription?.endpoint && oldSubscription.endpoint !== subscription.endpoint) {
    await callPushApi(sw, 'DELETE', { endpoint: oldSubscription.endpoint })
  }
}
