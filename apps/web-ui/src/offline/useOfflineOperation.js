// Hooks for the pages (wave C) on top of offline/operations.js:
//   const { submit, busy } = useOfflineOperation()
//   const result = await submit('queue.set_status', { ticketId, status, expectStatus, queueNumber })
//     result.ok      -> the server answered: register the undo (result.data.event_id), refetch
//     result.queued  -> waiting on this device: show "Waiting to be sent", no undo
//     result.conflict-> the ConflictModal opens by itself; the page refetches
//   refusals throw (ApiError, OfflineError, NetworkError): show describeError(error, ...)
// `busy` guards against double submits; a submit while busy resolves with null.
//   const pending = usePendingOperations('ticket:') -> the user's operations not done yet whose
//     resource starts with the prefix, oldest first ({ id, type, resource, displayState, request,
//     label }): badges `queue-card-pending` / `queue-card-conflict` and the optimistic state.
import { useCallback, useRef, useState } from 'react'
import { useConnectivity } from './ConnectivityProvider'
import { submitOperation } from './runtime'

export function useOfflineOperation() {
  const { user } = useConnectivity()
  const [busy, setBusy] = useState(false)
  const busyRef = useRef(false)
  const userRef = useRef(user)
  userRef.current = user

  const submit = useCallback(async (type, params, options = {}) => {
    if (busyRef.current) return null
    busyRef.current = true
    setBusy(true)
    try {
      return await submitOperation(type, params, { ...options, user: options.user ?? userRef.current })
    } finally {
      busyRef.current = false
      setBusy(false)
    }
  }, [])

  return { submit, busy }
}

export function usePendingOperations(prefix = '') {
  const { items } = useConnectivity()
  return (items || []).filter((item) => item.state !== 'done' && String(item.resource).startsWith(prefix))
}

// The last operation still waiting for each resource ({ 'ticket:12': item }): what the page
// shows optimistically (the status it will have, "waiting" or "to resolve").
export function pendingByResource(items) {
  const byResource = {}
  for (const item of items || []) {
    if (item.state === 'done') continue
    byResource[item.resource] = item
  }
  return byResource
}

export default useOfflineOperation
