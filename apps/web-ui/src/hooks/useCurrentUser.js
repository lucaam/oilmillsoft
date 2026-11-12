import { useState, useEffect } from 'react'
import i18n from '../i18n'
import { apiFetch } from '../lib/api'

export default function useCurrentUser() {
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
      const data = await apiFetch('/auth/state/', { signal: abortController.signal })
      setHasUsers(Boolean(data.has_users))
      setOidcEnabled(Boolean(data.oidc_enabled))
      setOidcAllowLocalLogin(data.oidc_allow_local_login !== false)
      setUser(data.authenticated ? data.user : null)
      setError(null)
    } catch (err) {
      setError(err.name === 'AbortError' ? i18n.t('auth_state.timeout') : i18n.t('auth_state.failed'))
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
