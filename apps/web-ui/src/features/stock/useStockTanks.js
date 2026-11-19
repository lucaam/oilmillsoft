import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { fetchAll } from '../../lib/api'

const NONE = Object.freeze([])

// The tanks for a choice (destination, molenda, stock operations): GET /storage-tanks/, every
// page. The staff get the whole tank (owners, origins, retired_at), the tablet a reduced one
// without the retired tanks (§4.4). `active`: the tanks that may still receive oil (a retired
// tank receives no load; it can still be emptied). `enabled: false` loads nothing.
export default function useStockTanks({ enabled = true } = {}) {
  const [state, setState] = useState({ tanks: NONE, loading: enabled, error: null })
  const controller = useRef(null)

  const load = useCallback(async () => {
    controller.current?.abort()
    const request = new AbortController()
    controller.current = request
    setState((previous) => ({ ...previous, loading: true }))
    try {
      const tanks = await fetchAll('/storage-tanks/', { signal: request.signal })
      if (!request.signal.aborted) setState({ tanks: Array.isArray(tanks) ? tanks : NONE, loading: false, error: null })
    } catch (error) {
      if (error?.name === 'AbortError' || request.signal.aborted) return
      setState((previous) => ({ ...previous, loading: false, error }))
    }
  }, [])

  useEffect(() => {
    if (!enabled) return undefined
    load()
    return () => controller.current?.abort()
  }, [enabled, load])

  const active = useMemo(() => state.tanks.filter((tank) => !tank.retired_at), [state.tanks])
  return { ...state, active, reload: load }
}
