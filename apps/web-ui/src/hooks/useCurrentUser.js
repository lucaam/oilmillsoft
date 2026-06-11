import { useState, useEffect } from 'react'
import { getApiConfig } from '../config'

export default function useCurrentUser() {
  const config = getApiConfig()
  const [user, setUser] = useState(null)
  const [hasUsers, setHasUsers] = useState(true)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState(null)

  const refreshUser = async () => {
    try {
      const response = await fetch(`${config.api.base}/auth/state/`, {
        credentials: 'include',
      })

      if (!response.ok) {
        throw new Error('Failed to load auth state')
      }

      const data = await response.json()
      setHasUsers(Boolean(data.has_users))
      setUser(data.authenticated ? data.user : null)
      setError(null)
    } catch (err) {
      setError(err.message)
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    refreshUser()
  }, [])

  return { user, hasUsers, loading, error, refreshUser }
}
