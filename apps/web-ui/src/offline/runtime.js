// The device's outbox, wired once: IndexedDB store, the sender lease between tabs, the API
// client, the session check of a 401/403 and the automatic merge of the operations catalog.
// The ConnectivityProvider binds the user and registers the hooks (session lost, conflict).
import { apiFetch, apiRequest } from '../lib/api'
import { createLease, createSignal } from './lease'
import { isBrowserOffline } from './network'
import { autoResolve, createSubmit } from './operations'
import { createOutbox } from './outbox'

const hooks = {
  onSessionLost: () => {},
  onConflict: () => {},
}

export function setRuntimeHooks(change) {
  Object.assign(hooks, change)
}

// 'valid' only when the server still knows this very user
async function verifySession(userId) {
  try {
    const state = await apiFetch('/auth/state/', { timeoutMs: 8000, probe: true })
    return state?.authenticated && state.user?.id === userId ? 'valid' : 'invalid'
  } catch {
    return 'unknown'
  }
}

let instance = null

export function getOutbox() {
  if (!instance) {
    const lease = createLease()
    const signal = typeof window === 'undefined' ? null : createSignal()
    // a closing tab frees the lease at once and tells the others (best effort: otherwise it
    // expires in 15 s)
    if (typeof window !== 'undefined') {
      window.addEventListener('pagehide', () => {
        if (!lease.isHolder()) return
        lease.release()
        signal?.post('released')
      })
    }
    instance = createOutbox({
      send: ({ method, path, body, ifMatch, idempotencyKey, queuedAt, userId }) => apiRequest(path, {
        method,
        body,
        ifMatch,
        idempotencyKey,
        queuedAt,
        outboxUser: userId,
        offlineCapable: true,
      }),
      lease,
      signal,
      isOffline: isBrowserOffline,
      verifySession,
      onSessionLost: () => hooks.onSessionLost(),
      autoResolve,
    })
  }
  return instance
}

// The user the server has now (null: nobody), told to the other tabs at once.
export function announceUser(userId) {
  getOutbox().announce(userId ?? null)
}

let submitInstance = null

// submit(type, params, { user, dependsOn }) on the device's outbox (offline/operations.js).
export function submitOperation(type, params, options) {
  if (!submitInstance) submitInstance = createSubmit(getOutbox(), { onConflict: (opId) => hooks.onConflict(opId) })
  return submitInstance(type, params, options)
}

// Tests only.
export function resetRuntimeForTests() {
  instance?.dispose()
  instance = null
  submitInstance = null
}
