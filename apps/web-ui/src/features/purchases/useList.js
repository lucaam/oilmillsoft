import { useCallback, useEffect, useRef, useState } from 'react'
import { onDataChanged } from '../../lib/api'
import { PURCHASE_EVENTS } from './purchasesApi'

const NONE = Object.freeze([])

// A list of a tab: `load(signal)` (memoized by the caller: it changes with the filters) read at
// once, again on the package's realtime events (ids only: the event reloads, never replaces the
// data) and after a resync. The items keep their identity until the next answer (the tables keep
// their page while the list reloads); a failed reload keeps the items shown with its error
// (`stale`), a failed first load is an error, never "no items".
export default function useList(load, { events = PURCHASE_EVENTS, enabled = true } = {}) {
  const [state, setState] = useState({ items: NONE, loaded: false, loading: enabled, error: null, raw: null, fetchedAt: 0 })
  const controller = useRef(null)

  const reload = useCallback(async () => {
    controller.current?.abort()
    const request = new AbortController()
    controller.current = request
    setState((previous) => ({ ...previous, loading: true }))
    try {
      const data = await load(request.signal)
      if (request.signal.aborted) return
      setState({ items: Array.isArray(data) ? data : (data?.results ?? NONE), loaded: true, loading: false, error: null, raw: data, fetchedAt: Date.now() })
    } catch (error) {
      if (error?.name === 'AbortError' || request.signal.aborted) return
      setState((previous) => ({ ...previous, loading: false, error }))
    }
  }, [load])

  useEffect(() => {
    if (!enabled) return undefined
    reload()
    const stop = onDataChanged(events, () => reload())
    return () => {
      stop()
      controller.current?.abort()
    }
    // the events are a constant list of the caller
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [reload, enabled])

  return { ...state, reload }
}
