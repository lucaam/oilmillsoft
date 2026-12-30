// Web push on this device, outside React. The browser's subscription is the only copy: the
// server receives it (upsert by endpoint) and nothing is kept in localStorage or IndexedDB.
import { ApiError, apiFetch } from '../lib/api'
import { isIos, isStandalone } from './install'

export const PUSH_PATH = '/notifications/push/'
export const PUSH_TEST_PATH = '/notifications/push/test/'
export const LOGOUT_TIMEOUT_MS = 2000
// how often an open page reads the push configuration again (and whenever it becomes visible):
// the administrator may switch push off, or on, while the page stays open
export const PUSH_CONFIG_REFRESH_MS = 5 * 60 * 1000
const READY_TIMEOUT_MS = 5000

const ERROR_CODES = new Set([
  'push_endpoint_not_allowed', 'push_subscription_invalid', 'push_subscription_conflict', 'push_no_subscription', 'push_not_configured',
])

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))

export function decodeServerKey(value) {
  const padding = '='.repeat((4 - (value.length % 4)) % 4)
  const base64 = (value + padding).replace(/-/g, '+').replace(/_/g, '/')
  return Uint8Array.from(window.atob(base64), (character) => character.charCodeAt(0))
}

// A browser that does not tell the key of a subscription keeps it.
function sameKey(subscription, key) {
  const current = subscription?.options?.applicationServerKey
  if (!current) return true
  const bytes = new Uint8Array(current)
  return bytes.length === key.length && bytes.every((byte, index) => byte === key[index])
}

// { supported, reason }: 'insecure' (no HTTPS), 'ios_not_installed' (Safari outside the Home
// Screen has no push), 'unsupported', 'server_disabled' (no VAPID key, or a role without push),
// 'denied' (blocked in the browser).
export function pushSupport({ enabled = true } = {}) {
  if (!window.isSecureContext) return { supported: false, reason: 'insecure' }
  if (!('serviceWorker' in navigator) || !('PushManager' in window) || !('Notification' in window)) {
    return { supported: false, reason: isIos() && !isStandalone() ? 'ios_not_installed' : 'unsupported' }
  }
  if (!enabled) return { supported: false, reason: 'server_disabled' }
  if (window.Notification.permission === 'denied') return { supported: false, reason: 'denied' }
  return { supported: true, reason: null }
}

// { publicKey, enabled, pushEvents }: pushEvents are the events the server can push to this user
// (none while push is off; an older server that does not send them pushes nothing we know of).
export async function getPushConfig() {
  const data = await apiFetch(PUSH_PATH)
  const publicKey = typeof data?.public_key === 'string' ? data.public_key : ''
  const enabled = Boolean(data?.enabled) && Boolean(publicKey)
  const pushEvents = enabled && Array.isArray(data?.push_events) ? data.push_events.filter((event) => typeof event === 'string') : []
  return { publicKey, enabled, pushEvents }
}

// The registration of the active service worker, or null when none becomes active in time.
export async function pushRegistration(timeoutMs = READY_TIMEOUT_MS) {
  if (!('serviceWorker' in navigator)) return null
  return (await Promise.race([navigator.serviceWorker.ready, sleep(timeoutMs)])) ?? null
}

// True while this page's service worker is still installing: on a first visit it fetches the
// whole app before it becomes active, which can take longer than pushRegistration waits.
export async function serviceWorkerInstalling() {
  const registration = await navigator.serviceWorker?.getRegistration()
  return Boolean(registration && !registration.active)
}

export async function currentSubscription(registration) {
  const target = registration ?? (await navigator.serviceWorker?.getRegistration())
  return (await target?.pushManager?.getSubscription()) ?? null
}

async function subscribe(registration, publicKey) {
  const applicationServerKey = decodeServerKey(publicKey)
  const options = { userVisibleOnly: true, applicationServerKey }
  const existing = await registration.pushManager.getSubscription()
  if (existing && !sameKey(existing, applicationServerKey)) await existing.unsubscribe()
  try {
    return await registration.pushManager.subscribe(options)
  } catch (error) {
    // a subscription made with a previous server key: dropped, then one more try
    const stale = await registration.pushManager.getSubscription()
    if (!stale) throw error
    await stale.unsubscribe()
    return registration.pushManager.subscribe(options)
  }
}

const saveOnServer = (subscription) => apiFetch(PUSH_PATH, { method: 'POST', body: { subscription: subscription.toJSON() } })
const forgetOnServer = (endpoint, options = {}) => apiFetch(PUSH_PATH, { method: 'DELETE', body: { endpoint }, ...options })

// Call it from the click handler, with the key and the registration already loaded: the
// permission request comes first, or the browser does not tie it to the user's gesture.
export async function enablePush({ publicKey, registration }) {
  const permission = await window.Notification.requestPermission()
  if (permission !== 'granted') return { permission, subscription: null }
  const subscription = await subscribe(registration, publicKey)
  try {
    await saveOnServer(subscription)
  } catch (error) {
    // the card reads the browser's subscription: it must not say "on" when the server has none
    await subscription.unsubscribe().catch((cause) => console.warn('[push] rollback failed', cause))
    throw error
  }
  return { permission, subscription }
}

// The server first, while the session can still name the endpoint; the browser in any case.
export async function disablePush({ registration } = {}) {
  const subscription = await currentSubscription(registration)
  if (!subscription) return
  try {
    await forgetOnServer(subscription.endpoint)
  } catch (error) {
    console.warn('[push] the server drops the subscription at its first failed push', error)
  }
  await subscription.unsubscribe()
}

// After the login and at start-up: the subscription of this device goes to the user now signed in
// (a shared tablet changes hands); one made with a previous server key is made again.
export async function resyncPush(publicKey, registration) {
  if (!publicKey || window.Notification?.permission !== 'granted') return null
  const target = registration ?? (await navigator.serviceWorker?.getRegistration())
  const subscription = await target?.pushManager?.getSubscription()
  if (!subscription) return null
  if (sameKey(subscription, decodeServerKey(publicKey))) {
    await saveOnServer(subscription)
    return subscription
  }
  const renewed = await subscribe(target, publicKey)
  await saveOnServer(renewed)
  await forgetOnServer(subscription.endpoint).catch((error) => console.warn('[push] old subscription kept on the server', error))
  return renewed
}

export async function sendTestPush({ registration } = {}) {
  const subscription = await currentSubscription(registration)
  return apiFetch(PUSH_TEST_PATH, { method: 'POST', body: subscription ? { endpoint: subscription.endpoint } : {} })
}

// Logout: this device stops receiving the user's pushes. The browser keeps its subscription,
// which goes to whoever signs in next. Best effort, never longer than the timeout.
export async function unsubscribePush() {
  const forget = async () => {
    const subscription = await currentSubscription()
    if (subscription) await forgetOnServer(subscription.endpoint, { timeoutMs: LOGOUT_TIMEOUT_MS })
  }
  const work = forget().catch((error) => console.warn('[push] the device stays registered until the next login', error))
  await Promise.race([work, sleep(LOGOUT_TIMEOUT_MS)])
}

// The translation key under pwa.push.errors of a refusal, or null for any other failure.
export function pushErrorReason(error) {
  if (!(error instanceof ApiError)) return null
  if (ERROR_CODES.has(error.code)) return error.code
  if (error.status === 403) return 'forbidden'
  if (error.status === 429) return 'throttled'
  return null
}
