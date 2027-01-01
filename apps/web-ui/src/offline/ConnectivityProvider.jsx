import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react'
import { useInRouterContext, useLocation } from 'react-router-dom'
import { RESYNC_EVENT, apiFetch } from '../lib/api'
import { sameVersion } from '../lib/appVersion'
import ConflictModal from './ConflictModal'
import LogoutDialog from './LogoutDialog'
import OutboxFlyout from './OutboxFlyout'
import { getNetworkState, networkStatus, onProbeRequest, subscribeNetwork } from './network'
import { bindReadCacheUser, clearStaleMarks, clearUserSnapshots, getStaleSince, purgeExpiredSnapshots, subscribeStale } from './readCache'
import { getOutbox, setRuntimeHooks } from './runtime'
import { clearSessionCache } from './sessionCache'

// Connectivity of this device (docs/specs/fase-2-ux-offline.md §3.2, §3.7):
//   <ConnectivityProvider user refreshUser>   wraps the app (main.jsx)
//   useConnectivity() -> {
//     status: 'online' | 'offline' | 'unreachable' | 'syncing', online (true for online and
//     syncing), pending, conflicts, failed, otherUsers (operations of another user on this
//     device), paused (session to renew), progress ({ done, total } while sending),
//     realtime ('connecting' | 'live' | 'polling'), sessionUnverified (offline start),
//     staleSince (ISO time of the oldest cached data on screen), lastSuccessAt, items (the
//     user's outbox), user, openOutbox(), closeOutbox(), resolveConflict(opId), probeNow() }
// When not online it probes /auth/state/ every 10 s, at once on `online` and when the page
// becomes visible again; back online it emits `oilmill:resync` (pages reload, the outbox
// sends) and re-reads the session of an offline start. A probe that finds the server on another
// release than the bundle (an upgrade while the device was cut off) re-reads it too, once per
// release: useCurrentUser keeps the server's `app` and offers the update.
export const PROBE_INTERVAL_MS = 10_000
const noop = () => {}

const EMPTY_SUMMARY = Object.freeze({ pending: 0, sending: 0, conflicts: 0, failed: 0, done: 0, otherUsers: 0, paused: false, progress: null })

export const CONNECTIVITY_ONLINE = Object.freeze({
  status: 'online',
  online: true,
  pending: 0,
  conflicts: 0,
  failed: 0,
  otherUsers: 0,
  paused: false,
  progress: null,
  realtime: 'connecting',
  sessionUnverified: false,
  staleSince: null,
  lastSuccessAt: null,
  items: Object.freeze([]),
  user: null,
  openOutbox: noop,
  closeOutbox: noop,
  resolveConflict: noop,
  probeNow: noop,
})

// The default value is the online one: components used outside the provider (tests) read
// "online".
const ConnectivityContext = createContext(CONNECTIVITY_ONLINE)

// A new page: the cached data the previous page showed is no longer on screen.
function StaleMarksOnNavigation() {
  const { pathname } = useLocation()
  useEffect(() => {
    clearStaleMarks()
  }, [pathname])
  return null
}

export function ConnectivityProvider({ children, user = null, refreshUser }) {
  const userId = user?.id ?? null
  // bound during render, before the children's effects: a page reading its snapshot when it
  // mounts already finds this user's keys
  const boundUser = useRef(undefined)
  if (boundUser.current !== userId) {
    bindReadCacheUser(userId)
    boundUser.current = userId
  }
  const outbox = getOutbox()
  const inRouter = useInRouterContext()
  const [network, setNetwork] = useState(getNetworkState)
  const [summary, setSummary] = useState(EMPTY_SUMMARY)
  const [items, setItems] = useState(CONNECTIVITY_ONLINE.items)
  const [staleSince, setStaleSince] = useState(getStaleSince)
  const [outboxOpen, setOutboxOpen] = useState(false)
  const [conflictId, setConflictId] = useState(null)
  const refreshRef = useRef(refreshUser)
  refreshRef.current = refreshUser
  const userRef = useRef(user)
  userRef.current = user

  useEffect(() => subscribeNetwork(setNetwork), [])
  useEffect(() => subscribeStale(setStaleSince), [])

  // the outbox's counters and items, re-read after every change (also from other tabs)
  useEffect(() => {
    let alive = true
    let timer = null
    const refresh = () => {
      if (timer) return
      timer = setTimeout(async () => {
        timer = null
        try {
          const [nextSummary, nextItems] = await Promise.all([outbox.summary(), outbox.list()])
          if (alive) {
            setSummary(nextSummary)
            setItems(nextItems)
          }
        } catch (error) {
          console.warn('[offline] cannot read the outbox', error)
        }
      }, 0)
    }
    refresh()
    const unsubscribe = outbox.subscribe(refresh)
    return () => {
      alive = false
      clearTimeout(timer)
      unsubscribe()
    }
  }, [outbox])

  // A new user, with or without a logout in between (an expired session, then someone else
  // signs in): their outbox; what the previous one saw goes, in memory and on disk.
  const lastUser = useRef(userId)
  useEffect(() => {
    if (userId !== null) {
      const previous = lastUser.current
      if (previous !== null && previous !== userId) {
        clearSessionCache()
        clearUserSnapshots(previous)
      }
      lastUser.current = userId
    }
    outbox.bindUser(userId)
  }, [outbox, userId])

  // a session verified again (login after a 401/403, offline start confirmed): the paused
  // outbox resumes
  useEffect(() => {
    if (user && !user.session_unverified && outbox.isPaused()) outbox.setPaused(false)
  }, [outbox, user])

  // at start-up: snapshots and operations past their TTL, of anybody on this device
  useEffect(() => {
    purgeExpiredSnapshots()
    outbox.purge()
  }, [outbox])

  useEffect(() => {
    setRuntimeHooks({
      onSessionLost: () => refreshRef.current?.(),
      onConflict: (opId) => setConflictId(opId),
    })
    return () => setRuntimeHooks({ onSessionLost: noop, onConflict: noop })
  }, [])

  // The probe goes through the same proxy as the API (/healthz would answer while the API is
  // down) and also tells whether the session is still this user's.
  // One probe at a time; its own timeout is the one that marks the server unreachable.
  const probing = useRef(null)
  const releaseReRead = useRef(null)
  const probe = useCallback(() => {
    if (probing.current) return probing.current
    probing.current = (async () => {
      try {
        const state = await apiFetch('/auth/state/', { timeoutMs: 5000, probe: true })
        const current = userRef.current
        const release = state?.authenticated && !sameVersion(state.app) ? `${state.app.version}+${state.app.commit ?? ''}` : null
        if (!current) return
        if (release !== null && release !== releaseReRead.current) {
          // spent only by a re-read that reached the server: a failed one leaves it to the next probe
          if ((await refreshRef.current?.()) === true) releaseReRead.current = release
        } else if (current.session_unverified || !state?.authenticated || state.user?.id !== current.id) {
          refreshRef.current?.()
        }
      } catch {
        // the failure is already in offline/network.js
      } finally {
        probing.current = null
      }
    })()
    return probing.current
  }, [])

  // a request timed out somewhere: is the server down, or was it just slow?
  useEffect(() => onProbeRequest(() => { probe() }), [probe])

  const base = networkStatus(network)
  useEffect(() => {
    if (base === 'online' || !network.browserOnline) return undefined
    const timer = setInterval(probe, PROBE_INTERVAL_MS)
    return () => clearInterval(timer)
  }, [base, network.browserOnline, probe])

  useEffect(() => {
    const onVisible = () => {
      if (document.visibilityState === 'visible' && networkStatus(getNetworkState()) !== 'online') probe()
    }
    window.addEventListener('online', probe)
    document.addEventListener('visibilitychange', onVisible)
    return () => {
      window.removeEventListener('online', probe)
      document.removeEventListener('visibilitychange', onVisible)
    }
  }, [probe])

  // back online: everybody re-reads (what changed meanwhile was never announced)
  const previousBase = useRef(base)
  useEffect(() => {
    const was = previousBase.current
    previousBase.current = base
    if (was !== 'online' && base === 'online') {
      window.dispatchEvent(new CustomEvent(RESYNC_EVENT, { detail: { source: 'connectivity' } }))
      if (userRef.current?.session_unverified) refreshRef.current?.()
    }
  }, [base])

  // after any resync (network back, websocket reconnected) the outbox tries again at once
  useEffect(() => {
    const onResync = () => getOutbox().flush({ resetBackoff: true })
    window.addEventListener(RESYNC_EVENT, onResync)
    return () => window.removeEventListener(RESYNC_EVENT, onResync)
  }, [])

  const openOutbox = useCallback(() => setOutboxOpen(true), [])
  const closeOutbox = useCallback(() => setOutboxOpen(false), [])
  const resolveConflict = useCallback((opId) => setConflictId(opId ?? null), [])

  const status = base === 'online' && summary.progress ? 'syncing' : base
  const sessionUnverified = Boolean(user?.session_unverified)
  const value = useMemo(() => ({
    status,
    online: base === 'online',
    pending: summary.pending,
    conflicts: summary.conflicts,
    failed: summary.failed,
    otherUsers: summary.otherUsers,
    paused: summary.paused,
    progress: summary.progress,
    realtime: network.realtime,
    sessionUnverified,
    staleSince,
    lastSuccessAt: network.lastSuccessAt,
    items,
    user,
    openOutbox,
    closeOutbox,
    resolveConflict,
    probeNow: probe,
  }), [status, base, summary, network.realtime, network.lastSuccessAt, sessionUnverified, staleSince, items, user, openOutbox, closeOutbox, resolveConflict, probe])

  return (
    <ConnectivityContext value={value}>
      {inRouter && <StaleMarksOnNavigation />}
      {children}
      {outboxOpen && <OutboxFlyout onClose={closeOutbox} onResolve={resolveConflict} />}
      {conflictId && <ConflictModal opId={conflictId} onClose={() => setConflictId(null)} />}
      <LogoutDialog />
    </ConnectivityContext>
  )
}

export function useConnectivity() {
  return useContext(ConnectivityContext)
}

export default ConnectivityProvider
