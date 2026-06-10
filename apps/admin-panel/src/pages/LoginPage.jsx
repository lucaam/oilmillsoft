import React, { useState } from 'react'
import { getApiConfig, getJsonHeaders } from '../config'

export default function LoginPage({ hasUsers, onAuthSuccess }) {
  const config = getApiConfig()
  const [username, setUsername] = useState('')
  const [password, setPassword] = useState('')
  const [firstName, setFirstName] = useState('')
  const [lastName, setLastName] = useState('')
  const [submitting, setSubmitting] = useState(false)
  const [error, setError] = useState('')

  const handleSubmit = async (event) => {
    event.preventDefault()
    setSubmitting(true)
    setError('')

    const endpoint = hasUsers ? 'auth/login/' : 'auth/bootstrap-first-user/'
    const payload = hasUsers
      ? { username, password }
      : { username, password, first_name: firstName, last_name: lastName }

    try {
      const response = await fetch(`${config.api.base}/${endpoint}`, {
        method: 'POST',
        credentials: 'include',
        headers: getJsonHeaders({ includeCsrf: true }),
        body: JSON.stringify(payload),
      })

      const data = await response.json().catch(() => ({}))
      if (!response.ok) {
        setError(data.detail || 'Operazione non riuscita')
        return
      }

      onAuthSuccess?.(data.user || null)
    } catch (err) {
      setError(err.message)
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <div style={{
      display: 'flex',
      alignItems: 'center',
      justifyContent: 'center',
      minHeight: '100vh',
      backgroundColor: '#f3f4f6',
    }}>
      <div style={{
        backgroundColor: 'white',
        padding: '2rem',
        borderRadius: '8px',
        boxShadow: '0 1px 3px rgba(0,0,0,0.1)',
        maxWidth: '30rem',
        width: '100%',
      }}>
        <h1 style={{ fontSize: '1.5rem', fontWeight: 'bold', marginBottom: '1.5rem', textAlign: 'center' }}>OilMill Admin Panel</h1>

        {!hasUsers ? (
          <p style={{ color: '#4b5563', textAlign: 'center', marginBottom: '1.5rem' }}>
            Primo avvio: crea il primo utente. Diventerà superuser/amministratore.
          </p>
        ) : (
          <p style={{ color: '#4b5563', textAlign: 'center', marginBottom: '1.5rem' }}>
            Accedi con le tue credenziali
          </p>
        )}

        <form onSubmit={handleSubmit} style={{ display: 'grid', gap: '0.75rem' }}>
          {!hasUsers && (
            <>
              <input
                type="text"
                placeholder="Nome"
                value={firstName}
                onChange={(e) => setFirstName(e.target.value)}
                style={{ padding: '0.75rem', borderRadius: '6px', border: '1px solid #d1d5db' }}
              />
              <input
                type="text"
                placeholder="Cognome"
                value={lastName}
                onChange={(e) => setLastName(e.target.value)}
                style={{ padding: '0.75rem', borderRadius: '6px', border: '1px solid #d1d5db' }}
              />
            </>
          )}

          <input
            type="text"
            placeholder="Username"
            autoComplete="username"
            required
            value={username}
            onChange={(e) => setUsername(e.target.value)}
            style={{ padding: '0.75rem', borderRadius: '6px', border: '1px solid #d1d5db' }}
          />

          <input
            type="password"
            placeholder={hasUsers ? 'Password' : 'Password (min 8 caratteri)'}
            autoComplete={hasUsers ? 'current-password' : 'new-password'}
            required
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            style={{ padding: '0.75rem', borderRadius: '6px', border: '1px solid #d1d5db' }}
          />

          {error && (
            <div style={{ color: '#b91c1c', fontSize: '0.875rem' }}>{error}</div>
          )}

          <button
            type="submit"
            disabled={submitting}
            style={{
              padding: '0.75rem',
              borderRadius: '6px',
              border: '1px solid #111827',
              backgroundColor: '#111827',
              color: '#ffffff',
              cursor: submitting ? 'wait' : 'pointer',
            }}
          >
            {submitting
              ? 'Attendere...'
              : hasUsers
                ? 'Accedi'
                : 'Crea primo utente'}
          </button>
        </form>
      </div>
    </div>
  )
}
