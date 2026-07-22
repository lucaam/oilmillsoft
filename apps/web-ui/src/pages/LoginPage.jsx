import React, { useState } from 'react'
import { getApiConfig, getJsonHeaders } from '../config'

export default function LoginPage({ hasUsers, onAuthSuccess, oidcEnabled = false, oidcAllowLocalLogin = true }) {
  const config = getApiConfig()
  const [username, setUsername] = useState('')
  const [password, setPassword] = useState('')
  const [firstName, setFirstName] = useState('')
  const [lastName, setLastName] = useState('')
  const [submitting, setSubmitting] = useState(false)
  const [error, setError] = useState('')
  // When SSO is active and local login is disabled, allow users to reveal the form manually.
  const [showLocalForm, setShowLocalForm] = useState(!oidcEnabled || oidcAllowLocalLogin)

  // During first-user bootstrap always show the local form
  const localFormVisible = !hasUsers || showLocalForm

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
      backgroundColor: 'var(--surface-bg)',
    }}>
      <div style={{
        backgroundColor: 'var(--surface-panel)',
        padding: '2rem',
        borderRadius: '8px',
        boxShadow: 'var(--shadow)',
        border: '1px solid var(--border-soft)',
        maxWidth: '30rem',
        width: '100%',
      }}>
        <h1 style={{ fontSize: '1.5rem', fontWeight: 'bold', marginBottom: '1.5rem', textAlign: 'center', color: 'var(--color-marrone)' }}>OilMill Admin Panel</h1>

        {!hasUsers ? (
          <p style={{ color: 'var(--text-secondary)', textAlign: 'center', marginBottom: '1.5rem' }}>
            Primo avvio: crea il primo utente. Diventerà superuser/amministratore.
          </p>
        ) : (
          <p style={{ color: 'var(--text-secondary)', textAlign: 'center', marginBottom: '1.5rem' }}>
            Accedi con le tue credenziali
          </p>
        )}

        {oidcEnabled && (
          <button
            onClick={() => { window.location.href = `${config.api.base}/auth/oidc/login/` }}
            type="button"
            style={{
              width: '100%',
              padding: '0.75rem',
              borderRadius: '6px',
              border: '1px solid var(--color-marrone)',
              backgroundColor: 'var(--color-marrone)',
              color: '#ffffff',
              cursor: 'pointer',
              marginBottom: '1rem',
            }}
          >
            Accedi con SSO / provider esterno
          </button>
        )}

        {localFormVisible ? (
          <form onSubmit={handleSubmit} style={{ display: 'grid', gap: '0.75rem' }}>
            {!hasUsers && (
              <>
                <input
                  type="text"
                  placeholder="Nome"
                  value={firstName}
                  onChange={(e) => setFirstName(e.target.value)}
                  style={{ padding: '0.75rem', borderRadius: '6px', border: '1px solid var(--border-soft)', color: 'var(--text-primary)' }}
                />
                <input
                  type="text"
                  placeholder="Cognome"
                  value={lastName}
                  onChange={(e) => setLastName(e.target.value)}
                  style={{ padding: '0.75rem', borderRadius: '6px', border: '1px solid var(--border-soft)', color: 'var(--text-primary)' }}
                />
              </>
            )}

            <input
              name="username"
              type="text"
              placeholder="Username"
              autoComplete="username"
              required
              value={username}
              onChange={(e) => setUsername(e.target.value)}
              style={{ padding: '0.75rem', borderRadius: '6px', border: '1px solid var(--border-soft)', color: 'var(--text-primary)' }}
            />

            <input
              name="password"
              type="password"
              placeholder={hasUsers ? 'Password' : 'Password (min 8 caratteri)'}
              autoComplete={hasUsers ? 'current-password' : 'new-password'}
              required
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              style={{ padding: '0.75rem', borderRadius: '6px', border: '1px solid var(--border-soft)', color: 'var(--text-primary)' }}
            />

            {error && (
              <div style={{ color: 'var(--color-terracotta)', fontSize: '0.875rem', fontWeight: 600 }}>{error}</div>
            )}

            <button
              type="submit"
              disabled={submitting}
              style={{
                padding: '0.75rem',
                borderRadius: '6px',
                border: '1px solid var(--color-terracotta)',
                backgroundColor: 'var(--color-terracotta)',
                color: '#ffffff',
                cursor: submitting ? 'wait' : 'pointer',
              }}
            >
              {submitting ? 'Attendere...' : hasUsers ? 'Accedi' : 'Crea primo utente'}
            </button>

            {oidcEnabled && !oidcAllowLocalLogin && (
              <button
                type="button"
                onClick={() => setShowLocalForm(false)}
                style={{ background: 'none', border: 'none', color: 'var(--text-secondary)', fontSize: '0.8rem', cursor: 'pointer', textDecoration: 'underline' }}
              >
                Torna al login SSO
              </button>
            )}
          </form>
        ) : (
          oidcEnabled && !oidcAllowLocalLogin && (
            <div style={{ textAlign: 'center' }}>
              <button
                type="button"
                onClick={() => setShowLocalForm(true)}
                style={{ background: 'none', border: 'none', color: 'var(--text-secondary)', fontSize: '0.8rem', cursor: 'pointer', textDecoration: 'underline' }}
              >
                Accedi con credenziali locali
              </button>
            </div>
          )
        )}
      </div>
    </div>
  )
}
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
      backgroundColor: 'var(--surface-bg)',
    }}>
      <div style={{
        backgroundColor: 'var(--surface-panel)',
        padding: '2rem',
        borderRadius: '8px',
        boxShadow: 'var(--shadow)',
        border: '1px solid var(--border-soft)',
        maxWidth: '30rem',
        width: '100%',
      }}>
        <h1 style={{ fontSize: '1.5rem', fontWeight: 'bold', marginBottom: '1.5rem', textAlign: 'center', color: 'var(--color-marrone)' }}>OilMill Admin Panel</h1>

        {!hasUsers ? (
          <p style={{ color: 'var(--text-secondary)', textAlign: 'center', marginBottom: '1.5rem' }}>
            Primo avvio: crea il primo utente. Diventerà superuser/amministratore.
          </p>
        ) : (
          <p style={{ color: 'var(--text-secondary)', textAlign: 'center', marginBottom: '1.5rem' }}>
            Accedi con le tue credenziali
          </p>
        )}

        {config.oidc.enabled && (
          <button
            onClick={() => {
              window.location.href = `${config.api.base}/auth/oidc/login/`
            }}
            type="button"
            style={{
              width: '100%',
              padding: '0.75rem',
              borderRadius: '6px',
              border: '1px solid var(--color-marrone)',
              backgroundColor: 'var(--color-marrone)',
              color: '#ffffff',
              cursor: 'pointer',
              marginBottom: '1rem',
            }}
          >
            Accedi con provider esterno
          </button>
        )}

        <form onSubmit={handleSubmit} style={{ display: 'grid', gap: '0.75rem' }}>
          {!hasUsers && (
            <>
              <input
                type="text"
                placeholder="Nome"
                value={firstName}
                onChange={(e) => setFirstName(e.target.value)}
                style={{ padding: '0.75rem', borderRadius: '6px', border: '1px solid var(--border-soft)', color: 'var(--text-primary)' }}
              />
              <input
                type="text"
                placeholder="Cognome"
                value={lastName}
                onChange={(e) => setLastName(e.target.value)}
                style={{ padding: '0.75rem', borderRadius: '6px', border: '1px solid var(--border-soft)', color: 'var(--text-primary)' }}
              />
            </>
          )}

          <input
            name="username"
            type="text"
            placeholder="Username"
            autoComplete="username"
            required
            value={username}
            onChange={(e) => setUsername(e.target.value)}
            style={{ padding: '0.75rem', borderRadius: '6px', border: '1px solid var(--border-soft)', color: 'var(--text-primary)' }}
          />

          <input
            name="password"
            type="password"
            placeholder={hasUsers ? 'Password' : 'Password (min 8 caratteri)'}
            autoComplete={hasUsers ? 'current-password' : 'new-password'}
            required
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            style={{ padding: '0.75rem', borderRadius: '6px', border: '1px solid var(--border-soft)', color: 'var(--text-primary)' }}
          />

          {error && (
            <div style={{ color: 'var(--color-terracotta)', fontSize: '0.875rem', fontWeight: 600 }}>{error}</div>
          )}

          <button
            type="submit"
            disabled={submitting}
            style={{
              padding: '0.75rem',
              borderRadius: '6px',
              border: '1px solid var(--color-terracotta)',
              backgroundColor: 'var(--color-terracotta)',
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
