// One sender per device (docs/specs/fase-2-ux-offline.md §3.3 and §3.9). Web Locks need a
// secure context and production is plain HTTP, so the tabs agree through a lease kept in
// IndexedDB: taking it is one readwrite transaction (atomic between tabs), it lasts `ttlMs`
// and its holder renews it while it sends. A tab that closes or freezes simply lets it expire.
// The tabs tell each other about changes over a BroadcastChannel, or through `storage` events
// of a localStorage key where BroadcastChannel is missing. No personal data travels: only
// "changed" and "released".
import { objectStore } from './db'
import { tabId } from './ids'

export const LEASE_TTL_MS = 15_000

export function createLease({ name = 'outbox', owner = tabId(), ttlMs = LEASE_TTL_MS, now = Date.now, store = objectStore('meta') } = {}) {
  const key = `lease:${name}`
  let holding = false
  return {
    owner,
    // true when this tab holds the lease (taken now, renewed, or already ours)
    async acquire() {
      const at = now()
      try {
        const record = await store.update(key, (current) => (
          !current || current.expiresAt <= at || current.owner === owner ? { key, owner, expiresAt: at + ttlMs } : undefined
        ))
        holding = record?.owner === owner && record.expiresAt > at
      } catch (error) {
        console.warn('[lease] cannot take the outbox lease', error)
        holding = false
      }
      return holding
    },
    async release() {
      holding = false
      await store.update(key, (current) => (current?.owner === owner ? null : undefined)).catch(() => undefined)
    },
    isHolder: () => holding,
  }
}

// Messages between the tabs of this device: post(type) and subscribe(listener(type)).
export function createSignal(name = 'oilmill-outbox') {
  const listeners = new Set()
  const deliver = (type) => listeners.forEach((listener) => listener(type))
  let channel = null
  let onStorage = null
  const storageKey = `${name}-signal`
  if (typeof BroadcastChannel !== 'undefined') {
    channel = new BroadcastChannel(name)
    channel.onmessage = (event) => deliver(event.data?.type)
  } else if (typeof window !== 'undefined') {
    onStorage = (event) => {
      if (event.key === storageKey && event.newValue) deliver(event.newValue.split(':')[1])
    }
    window.addEventListener('storage', onStorage)
  }
  return {
    post(type) {
      if (channel) {
        channel.postMessage({ type })
        return
      }
      try {
        window.localStorage.setItem(storageKey, `${Date.now()}:${type}`)
      } catch {
        // storage refused: the other tabs catch up at their next probe or reload
      }
    },
    subscribe(listener) {
      listeners.add(listener)
      return () => listeners.delete(listener)
    },
    close() {
      listeners.clear()
      channel?.close()
      if (onStorage) window.removeEventListener('storage', onStorage)
    },
  }
}
