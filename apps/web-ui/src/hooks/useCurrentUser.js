import { useCallback, useEffect, useState } from 'react'
import i18n from '../i18n'
import { ApiError, NetworkError, apiFetch } from '../lib/api'
import { clearSessionSnapshot, loadSessionSnapshot, saveSessionSnapshot } from '../offline/readCache'
import { announceUser } from '../offline/runtime'
import { offerUpdateFor } from '../pwa/register'

// /auth/state/ answers fast; a slower answer is the network or a backend in trouble
const AUTH_STATE_TIMEOUT_MS = 10_000
// the proxy is up, the backend is not
const UNREACHABLE = new Set([502, 503, 504])

const unreachable = (error) => error instanceof NetworkError || (error instanceof ApiError && UNREACHABLE.has(error.status))

const seenListeners = new Set()

// The news up to `version` are seen in this tab (features/novita): the signed-in user's `app`
// says so at once, until a read of /auth/state/ brings the server's value again.
export function markVersionSeen(version) {
  seenListeners.forEach((listener) => listener(version))
}

// The signed-in user, from /auth/state/. Offline start (docs/specs/fase-2-ux-offline.md §3.2):
// when the server cannot be reached and this device has the session snapshot of the last user
// (id, username, role and display flags, at most 24 h old), the app starts with that user
// marked `session_unverified`. The ConnectivityProvider re-reads the state as soon as the
// server answers: an expired session then shows the login and the outbox waits for it.
// `app` is the server's release and the last one whose news the user has seen ({ version,
// commit, seen_version }), known only from an authenticated answer: never in the snapshot, so
// null for an offline start until the server answers.
// refreshUser() resolves true when the server answered, false otherwise.
export default function useCurrentUser() {
  const [user, setUser] = useState(null)
  const [app, setApp] = useState(null)
  const [hasUsers, setHasUsers] = useState(true)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState(null)
  const [oidcEnabled, setOidcEnabled] = useState(false)
  const [oidcAllowLocalLogin, setOidcAllowLocalLogin] = useState(true)

  const refreshUser = useCallback(async () => {
    try {
      const data = await apiFetch('/auth/state/', { timeoutMs: AUTH_STATE_TIMEOUT_MS })
      setHasUsers(Boolean(data.has_users))
      setOidcEnabled(Boolean(data.oidc_enabled))
      setOidcAllowLocalLogin(data.oidc_allow_local_login !== false)
      const current = data.authenticated ? data.user : null
      // the other tabs share the cookie: they stop sending for their user at once (a login here
      // makes the session someone else's for them), before React rebinds anything
      announceUser(current?.id ?? null)
      const serverApp = current ? (data.app ?? null) : null
      setUser(current)
      setApp(serverApp)
      setError(null)
      offerUpdateFor(serverApp)
      if (current) await saveSessionSnapshot(current)
      else await clearSessionSnapshot()
      return true
    } catch (err) {
      let offlineUser = null
      if (unreachable(err)) {
        const snapshot = await loadSessionSnapshot()
        if (snapshot?.data?.id) offlineUser = { ...snapshot.data, session_unverified: true }
      }
      if (offlineUser) {
        // a user already signed in stays as they are: a network blip is not a logout
        setUser((current) => current ?? offlineUser)
        setError(null)
      } else {
        setError(err instanceof NetworkError && err.reason === 'timeout' ? i18n.t('auth_state.timeout') : i18n.t('auth_state.failed'))
      }
      return false
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    refreshUser()
  }, [refreshUser])

  useEffect(() => {
    const listener = (version) => setApp((current) => (current ? { ...current, seen_version: version } : current))
    seenListeners.add(listener)
    return () => {
      seenListeners.delete(listener)
    }
  }, [])

  return { user, app, hasUsers, loading, error, refreshUser, oidcEnabled, oidcAllowLocalLogin }
}
