import { useState, useEffect } from 'react'
import { getApiConfig } from '../config'

export default function useCurrentUser() {
  const [user, setUser] = useState(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState(null)

  useEffect(() => {
    const fetchUser = async () => {
      try {
        const config = getApiConfig()
        const response = await fetch(`${config.api.base}/me/`, {
          credentials: 'include',
        })
        if (response.ok) {
          const data = await response.json()
          setUser(data)
        } else if (response.status === 401) {
          setUser(null)
        } else {
          setError('Failed to load user profile')
        }
      } catch (err) {
        setError(err.message)
      } finally {
        setLoading(false)
      }
    }

    fetchUser()
  }, [])

  return { user, loading, error }
}
