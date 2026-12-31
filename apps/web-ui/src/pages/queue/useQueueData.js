// Data of the queue board:
//   const data = useQueueData({ user })
//   data.tickets      the active partite (scope=active) with this device's operations still
//                     waiting applied (queueModel.applyPending), plus provisional cards for the
//                     enqueues not answered yet
//   data.insights     ETAs and capacity (/operations/insights/), or null; data.insightsError
//   data.suggestions  the partite to form (/queue-tickets/suggestions/), or []; data.suggestionsError
//   data.serverTickets the active partite as the server last said, without this device's
//                     operations (what "Avanza…" will really act on)
//   data.transitions  { transitions: {status: [moves]}, removable } (GET /queue-tickets/transitions/,
//                     read again after every resync)
//   data.loading, data.error (nothing to show: the board's load failed), data.refreshError
//   (a later reload failed: the board keeps the last data), data.fromCache + data.savedAt (the
//   read cache's snapshot: masked names), data.loadedAt, data.reload(), data.settle(id, status)
//   (a move just answered, kept on its card until the read that follows)
// Every successful read writes the minimized projections `queue`, `insights`, `suggestions`
// and the transitions (in `settings`) to the read cache; offline or with the server out of
// reach the board starts from them. Realtime events (`queue.*`, `weighing.*`) and every resync
// reload it, as does a slow poll; so does an operation of this device once answered.
import { useCallback, useEffect, useEffectEvent, useMemo, useRef, useState } from 'react'
import { can } from '../../capabilities'
import { apiFetch, fetchAll, onDataChanged, onResync } from '../../lib/api'
import { readThrough } from '../../offline/readCache'
import { recall, rememberCustomers } from '../../offline/sessionCache'
import { usePendingOperations } from '../../offline/useOfflineOperation'
import { SETTLED, applyPending, customersBeingEnqueued, pendingByTicket, provisionalTickets } from './queueModel'

export const POLL_MS = 30_000
const RELOAD_DELAY_MS = 300
const NO_ITEMS = Object.freeze([])
// an answered move kept on its card at most this long when the queue cannot be read again
export const SETTLED_MAX_MS = 15_000
const FAILED_STATES = new Set(['conflict', 'failed', 'expired'])

// The cache keeps masked names only: the customers seen in this session (memory) give the
// full name back.
function withNames(tickets) {
  return tickets.map((ticket) => {
    const customer = ticket.customer
    if (!customer || customer.full_name || customer.id == null) return ticket
    const seen = recall('customers', customer.id)
    return seen ? { ...ticket, customer: { ...seen, ...customer, full_name: seen.full_name } } : ticket
  })
}

const listOf = (data) => (Array.isArray(data) ? data : Array.isArray(data?.results) ? data.results : [])

export default function useQueueData({ user }) {
  const canManage = can(user, 'queue.manage')
  const [state, setState] = useState({
    tickets: NO_ITEMS,
    insights: null,
    suggestions: NO_ITEMS,
    loading: true,
    error: null,
    refreshError: null,
    insightsError: null,
    suggestionsError: null,
    fromCache: false,
    savedAt: null,
    loadedAt: null,
    freshRun: 0, // the run of the last read the server answered (not the read cache)
  })
  const [transitions, setTransitions] = useState(null)
  const sequence = useRef(0)
  const alive = useRef(true)

  const load = useCallback(async () => {
    const run = ++sequence.current
    const [queue, insights, suggestions] = await Promise.allSettled([
      readThrough('queue', () => fetchAll('/queue-tickets/?scope=active')),
      readThrough('insights', () => apiFetch('/operations/insights/')),
      canManage ? readThrough('suggestions', () => apiFetch('/queue-tickets/suggestions/')) : Promise.resolve({ data: [] }),
    ])
    if (!alive.current || run !== sequence.current) return
    setState((previous) => {
      const next = { ...previous, loading: false }
      if (queue.status === 'fulfilled') {
        const tickets = listOf(queue.value.data)
        if (!queue.value.fromCache) rememberCustomers(tickets.map((ticket) => ticket.customer).filter(Boolean))
        next.tickets = withNames(tickets)
        next.fromCache = queue.value.fromCache
        next.savedAt = queue.value.savedAt
        next.error = null
        next.refreshError = null
        if (!queue.value.fromCache) {
          next.loadedAt = new Date().toISOString()
          next.freshRun = run
        }
      } else if (previous.loadedAt || previous.fromCache) {
        next.refreshError = queue.reason
      } else {
        next.error = queue.reason
      }
      if (insights.status === 'fulfilled') {
        next.insights = insights.value.data ?? null
        next.insightsError = null
      } else {
        next.insightsError = insights.reason
      }
      if (suggestions.status === 'fulfilled') {
        next.suggestions = listOf(suggestions.value.data)
        next.suggestionsError = null
      } else {
        next.suggestionsError = suggestions.reason
      }
      return next
    })
  }, [canManage])

  // the moves of a state still waiting in the outbox (kept in the read cache): read at mount
  // and again after every resync (network or websocket back, `oilmill:resync`), so a map
  // changed on the server while this device was away is never kept for the whole session
  useEffect(() => {
    if (!canManage) return undefined
    let cancelled = false
    const readTransitions = () => readThrough('settings', async () => ({ transitions: await apiFetch('/queue-tickets/transitions/') }))
      .then(({ data }) => {
        if (!cancelled && data?.transitions?.transitions) setTransitions(data.transitions)
      })
      .catch(() => {
        // without the map, a partita still waiting offers no further move until it is sent
      })
    readTransitions()
    const stop = onResync(readTransitions)
    return () => {
      cancelled = true
      stop()
    }
  }, [canManage])

  // the subscriptions below stay, and read with the user's rights of the latest render
  const loadLatest = useEffectEvent(() => load())
  useEffect(() => {
    alive.current = true
    loadLatest()
    let timer = null
    const scheduleReload = () => {
      window.clearTimeout(timer)
      timer = window.setTimeout(() => loadLatest(), RELOAD_DELAY_MS)
    }
    const stop = onDataChanged(['queue.', 'weighing.'], scheduleReload)
    const poll = window.setInterval(() => {
      if (document.visibilityState === 'visible') loadLatest()
    }, POLL_MS)
    return () => {
      alive.current = false
      stop()
      window.clearTimeout(timer)
      window.clearInterval(poll)
    }
  }, [])

  // this device's operations on the queue, not answered yet
  const ticketItems = usePendingOperations('ticket:')
  const enqueueItems = usePendingOperations('enqueue:customer:')

  // an operation answered (or discarded) since the last render: the board reads the server. A
  // move the server took stays on its card (SETTLED) until a read started after the answer is
  // back: meanwhile the card is in its new lane, never back in the old one for a tap
  const waitingKey = [...ticketItems, ...enqueueItems].map((item) => `${item.id}:${item.displayState || item.state}`).join(',')
  const previousKey = useRef(waitingKey)
  const previousTicketItems = useRef(ticketItems)
  const [settled, setSettled] = useState(NO_ITEMS)
  useEffect(() => {
    const before = previousKey.current
    const itemsBefore = previousTicketItems.current
    previousKey.current = waitingKey
    previousTicketItems.current = ticketItems
    if (!before) return
    const now = new Set(waitingKey.split(',').filter(Boolean).map((entry) => entry.split(':')[0]))
    const gone = before.split(',').filter(Boolean).some((entry) => !now.has(entry.split(':')[0]))
    if (!gone) return
    // answered, not discarded after a refusal: the next read to start is the one that settles them
    const answered = itemsBefore.filter((item) => !now.has(String(item.id)) && !FAILED_STATES.has(item.displayState || item.state))
    if (answered.length > 0) {
      const afterRun = sequence.current + 1
      const at = Date.now()
      // state too: an item the outbox marked done before removing it would be skipped as done
      setSettled((previous) => [...previous, ...answered.map((item) => ({ ...item, state: SETTLED, displayState: SETTLED, afterRun, at }))])
    }
    loadLatest()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [waitingKey])
  // a read the server answered after them settles them; a queue that cannot be read gives them up
  useEffect(() => {
    setSettled((previous) => (previous.some((item) => item.afterRun <= state.freshRun) ? previous.filter((item) => item.afterRun > state.freshRun) : previous))
  }, [state.freshRun])
  useEffect(() => {
    if (settled.length === 0) return undefined
    const timer = window.setTimeout(() => {
      setSettled((previous) => previous.filter((item) => Date.now() - item.at < SETTLED_MAX_MS))
    }, SETTLED_MAX_MS)
    return () => window.clearTimeout(timer)
  }, [settled])

  const map = transitions?.transitions ?? null
  const tickets = useMemo(() => {
    // the answered moves first (older), then those still waiting
    const byTicket = pendingByTicket([...settled, ...ticketItems])
    const merged = state.tickets.map((ticket) => applyPending(ticket, byTicket[ticket.id], map))
    return [...merged, ...provisionalTickets(enqueueItems)]
    // the items are new arrays at every outbox change: their key says when they really changed
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [state.tickets, waitingKey, map, settled])

  const enqueuing = useMemo(() => customersBeingEnqueued(enqueueItems), [waitingKey]) // eslint-disable-line react-hooks/exhaustive-deps

  // a move the server just answered, kept on its card until the read that follows is back (call
  // it before that read): an answer quicker than a render never shows the old lane either
  const settle = useCallback((ticketId, status) => {
    const afterRun = sequence.current + 1
    const at = Date.now()
    setSettled((previous) => [...previous, {
      id: `settled:${ticketId}:${at}`, type: 'queue.set_status', resource: `ticket:${ticketId}`, request: { body: { status } },
      state: SETTLED, displayState: SETTLED, afterRun, at,
    }])
  }, [])

  return {
    ...state,
    tickets,
    // the server's state alone, without this device's operations (the preview of "Avanza…")
    serverTickets: state.tickets,
    enqueuing,
    transitions,
    reload: load,
    settle,
  }
}

// The active processing lines a milling start may name, for the queue's operators (the tablet reads
// their id, code and name); [] when they cannot be read: the start then names no line, as with a
// single one. `reload()` reads them again (a line switched off since the page loaded) and resolves
// to the list it keeps: the previous one when the read fails.
//   const [lines, reload] = useMillingLines(user)
export function useMillingLines(user) {
  const allowed = can(user, 'queue.manage')
  const [lines, setLines] = useState(NO_ITEMS)
  const latest = useRef(NO_ITEMS)
  const read = useCallback(async (signal) => {
    if (!allowed) return latest.current
    try {
      const list = listOf(await apiFetch('/processing-lines/?active=true', { signal }))
      latest.current = list
      setLines(list)
    } catch (error) {
      if (error?.name !== 'AbortError') console.warn('processing lines not read', error)
    }
    return latest.current
  }, [allowed])
  useEffect(() => {
    const controller = new AbortController()
    read(controller.signal)
    return () => controller.abort()
  }, [read])
  const reload = useCallback(() => read(), [read])
  return [lines, reload]
}
