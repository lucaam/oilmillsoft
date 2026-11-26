import { useCallback, useRef, useState } from 'react'
import { attemptKeys } from '../stock/stockFormat'

// One write of a form at a time (a double click never sends twice), with its Idempotency-Key:
// the same key while the same request is sent again after no answer at all (network, timeout:
// the server replays it if it was applied), a new one after any answer (a 409 too).
//   const { busy, run } = useWrite()
//   const result = await run(path, body, (idempotencyKey) => api.call(..., { idempotencyKey }))
//   result: { ok: true, data } | { ok: false, error } | { skipped: true } (one already in flight)
export default function useWrite() {
  const keys = useRef(attemptKeys())
  const busyRef = useRef(false)
  const [busy, setBusy] = useState(false)

  const run = useCallback(async (path, body, send) => {
    if (busyRef.current) return { skipped: true }
    busyRef.current = true
    setBusy(true)
    try {
      const data = await send(keys.current.keyFor({ path, body }))
      keys.current.settle(null)
      return { ok: true, data }
    } catch (error) {
      keys.current.settle(error)
      return { ok: false, error }
    } finally {
      busyRef.current = false
      setBusy(false)
    }
  }, [])

  return { busy, run }
}
