import { apiFetch } from '../lib/api'

// Before the session ends: this device stops receiving the user's push notifications (the next
// person using it would read them). Best effort: a failure never blocks the logout.
export async function unsubscribePush() {
  try {
    if (!('serviceWorker' in navigator)) return
    const registration = await navigator.serviceWorker.getRegistration()
    const subscription = await registration?.pushManager?.getSubscription()
    if (!subscription) return
    await apiFetch('/notifications/push/', { method: 'DELETE', body: { endpoint: subscription.endpoint } }).catch(() => {})
    await subscription.unsubscribe()
  } catch (error) {
    console.warn('[push] unsubscribe failed', error)
  }
}
