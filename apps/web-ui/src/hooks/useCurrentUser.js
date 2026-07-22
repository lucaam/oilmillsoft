import { useState, useEffect } from 'react'
import { getApiConfig } from '../config'

export default function useCurrentUser() {
  const config = getApiConfig()
  const [user, setUser] = useState(null)
  const [hasUsers, setHasUsers] = useState(true)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState(null)
  const [oidcEnabled, setOidcEnabled] = useState(false)
  const [oidcAllowLocalLogin, setOidcAllowLocalLogin] = useState(true)
  const AUTH_STATE_TIMEOUT_MS = 5000

  const refreshUser = async () => {
    const abortController = new AbortController()
    const timeoutId = window.setTimeout(() => abortController.abort(), AUTH_STATE_TIMEOUT_MS)

    try {
      const response = await fetch(`${config.api.base}/auth/state/`, {
        credentials: 'include',
        signal: abortController.signal,
      })

      if (!response.ok) {
        throw new Error('Failed to load auth state')
      }

      const data = await response.json()
      setHasUsers(Boolean(data.has_users))
      setOidcEnabled(Boolean(data.oidc_enabled))
      setOidcAllowLocalLogin(data.oidc_allow_local_login !== false)
      setUser(data.authenticated ? data.user : null)
      setError(null)
    } catch (err) {
      setError(err.name === 'AbortError' ? 'Auth state request timed out' : err.message)
    } finally {
      window.clearTimeout(timeoutId)
      setLoading(false)
    }
  }

  useEffect(() => {
    refreshUser()
  }, [])

  return { user, hasUsers, loading, error, refreshUser, oidcEnabled, oidcAllowLocalLogin }
}
