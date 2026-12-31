// The weighings of the page and the crate settings of the manual weighing.
//   const data = useWeighingsData({ period, search })
//     -> { weighings, loading, error, savedAt, lastUpdated, total, truncated, params, reload }
// - the period is read on the server (occurred_after), the free text too (?search=);
// - every page of the period, up to MAX_ROWS (then `truncated`, with the server's `total`);
// - the list without a search goes through the read cache (`weighings`, the latest 50 as a
//   projection: masked names, no price). Without the server it comes back from there, with
//   `savedAt` (the table's "Data of hh:mm"); names seen in this session come from memory;
// - it reloads on the realtime events of weighings and partite (ids only: the event never
//   replaces the data), after a resync, and every 30 s while the page is visible;
// - an error never empties the list: the rows stay, with the error next to them;
// - `params`: the { period, search } the rows were read for (null before the first answer).
//   const settings = useWeighingSettings() -> { boxTareKg, limitKg, loading, failed }
//   const joinMode = usePartitaJoinMode(enabled) -> 'same_day' | 'ask' | 'never' | null
import { useCallback, useEffect, useRef, useState } from 'react'
import { apiFetch, nextPagePath, onDataChanged, onResync } from '../../lib/api'
import { readThrough } from '../../offline/readCache'
import { recall, remember, rememberCustomers } from '../../offline/sessionCache'
import { periodStart } from './weighingModel'

export const PAGE_SIZE = 200
export const MAX_ROWS = 1000
const RELOAD_DEBOUNCE_MS = 300
const POLL_MS = 30_000
// the backend's defaults (WeighingConfiguration): only for the preview, the server computes
// the real tare
export const DEFAULT_BOX_TARE_KG = '5.500'
export const DEFAULT_BOX_LIMIT_KG = '150.000'

export function weighingsPath({ period, search, now }) {
  const params = new URLSearchParams({ page_size: String(PAGE_SIZE) })
  const start = periodStart(period, now)
  if (start) params.set('occurred_after', start)
  if (search) params.set('search', search)
  return `/weighings/?${params.toString()}`
}

// Every page of `path` up to MAX_ROWS: { results, count }
export async function fetchWeighingPages(path, { signal } = {}) {
  const results = []
  let count = null
  let next = path
  while (next && results.length < MAX_ROWS) {
    const data = await apiFetch(next, { signal })
    if (Array.isArray(data)) return { results: data, count: data.length }
    results.push(...(data?.results || []))
    count = typeof data?.count === 'number' ? data.count : count
    next = nextPagePath(data?.next)
  }
  return { results: results.slice(0, MAX_ROWS), count: count ?? results.length }
}

// A row of the read cache (a projection) with the name this session already knows.
function fromSnapshot(row) {
  const known = row.customer?.id != null ? recall('customers', row.customer.id) : null
  return known ? { ...row, customer: { ...row.customer, full_name: known.full_name } } : row
}

const isAbort = (error) => error?.name === 'AbortError'

export default function useWeighingsData({ period, search = '' }) {
  const [state, setState] = useState({
    weighings: [],
    loading: true,
    error: null,
    savedAt: null,
    lastUpdated: null,
    total: null,
    truncated: false,
    params: null,
  })
  const sequence = useRef(0)
  const controller = useRef(null)

  // `quiet`: a background reload (realtime, poll) does not flash the loading state
  const load = useCallback(async ({ quiet = false } = {}) => {
    const seq = ++sequence.current
    controller.current?.abort()
    const request = new AbortController()
    controller.current = request
    if (!quiet) setState((previous) => ({ ...previous, loading: true }))
    const path = weighingsPath({ period, search })
    const fetcher = () => fetchWeighingPages(path, { signal: request.signal })
    try {
      // a search is not "the list": it never replaces the snapshot of the latest weighings
      const { data, fromCache, savedAt } = search
        ? { data: await fetcher(), fromCache: false, savedAt: null }
        : await readThrough('weighings', fetcher)
      if (seq !== sequence.current) return
      const rows = Array.isArray(data) ? data : (data?.results || [])
      if (fromCache) {
        setState({ weighings: rows.map(fromSnapshot), loading: false, error: null, savedAt, lastUpdated: savedAt, total: rows.length, truncated: false, params: { period, search } })
        return
      }
      // names in memory only (the customer picker and the offline rows of this session)
      rememberCustomers(rows.map((row) => row.customer).filter(Boolean))
      remember('weighings', rows)
      setState({
        weighings: rows,
        loading: false,
        error: null,
        savedAt: null,
        lastUpdated: new Date().toISOString(),
        total: data?.count ?? rows.length,
        truncated: (data?.count ?? rows.length) > rows.length,
        params: { period, search },
      })
    } catch (error) {
      if (isAbort(error) || seq !== sequence.current) return
      // the rows stay as they were: the failure is shown next to them
      setState((previous) => ({ ...previous, loading: false, error }))
    }
  }, [period, search])

  useEffect(() => {
    load()
  }, [load])

  useEffect(() => () => controller.current?.abort(), [])

  // realtime (weighings and partite), resync, and a slow poll while the page is visible
  const loadRef = useRef(load)
  loadRef.current = load
  useEffect(() => {
    let timer = null
    const schedule = () => {
      window.clearTimeout(timer)
      timer = window.setTimeout(() => loadRef.current({ quiet: true }), RELOAD_DEBOUNCE_MS)
    }
    const stop = onDataChanged(['weighing.', 'queue.'], schedule)
    const poll = window.setInterval(() => {
      if (document.visibilityState === 'visible') loadRef.current({ quiet: true })
    }, POLL_MS)
    return () => {
      stop()
      window.clearTimeout(timer)
      window.clearInterval(poll)
    }
  }, [])

  const reload = useCallback((options) => load(options), [load])
  return { ...state, reload }
}

// The crate tare and limit for the manual weighing preview, through the read cache (the
// `settings` snapshot): the preview works offline too. Read at mount and again after every
// resync: a snapshot read while the server was away marks the page as stale until the
// settings are read again.
export function useWeighingSettings() {
  const [settings, setSettings] = useState({ boxTareKg: DEFAULT_BOX_TARE_KG, limitKg: DEFAULT_BOX_LIMIT_KG, loading: true, failed: false })

  useEffect(() => {
    let alive = true
    const read = () => readThrough('settings', () => apiFetch('/weighing-settings/'))
      .then(({ data }) => {
        if (!alive) return
        setSettings({
          boxTareKg: data?.box_tare_kg ?? DEFAULT_BOX_TARE_KG,
          limitKg: data?.single_box_weight_limit_kg ?? DEFAULT_BOX_LIMIT_KG,
          loading: false,
          failed: data?.box_tare_kg == null,
        })
      })
      .catch(() => {
        // the preview keeps the backend's defaults, and says so; the server computes the tare
        if (alive) setSettings((previous) => ({ ...previous, loading: false, failed: true }))
      })
    read()
    const stop = onResync(read)
    return () => {
      alive = false
      stop()
    }
  }, [])

  return settings
}

// The mill's `partita_join_mode` ('same_day', 'ask', 'never'), which the queue's operators and the
// intake read in the settings; null before the answer, or when it cannot be read (the choice of the
// partita then proposes the server's rule).
export function usePartitaJoinMode(enabled) {
  const [mode, setMode] = useState(null)
  useEffect(() => {
    if (!enabled) return undefined
    const controller = new AbortController()
    apiFetch('/app-settings/', { signal: controller.signal })
      .then((data) => setMode(data?.partita_join_mode ?? null))
      .catch((error) => {
        if (error?.name !== 'AbortError') console.warn('partita_join_mode not read', error)
      })
    return () => controller.abort()
  }, [enabled])
  return mode
}
