import React, { useState, useEffect } from 'react'
import { getApiConfig, getJsonHeaders } from '../config'

/**
 * Shown at #/confirm-oidc-link after the SSO provider redirects back.
 * The server stored the pending link in the session; this page lets the
 * user decide whether to link their SSO identity to the existing local
 * account or to continue as a separate SSO account.
 */
export default function SSOLinkConfirmPage({ onAuthSuccess }) {
  const config = getApiConfig()
  const [info, setInfo] = useState(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [submitting, setSubmitting] = useState(false)

  useEffect(() => {
    fetch(`${config.api.base}/auth/oidc/pending-link/`, { credentials: 'include' })
      .then((r) => r.json())
      .then((data) => {
        setInfo(data)
        if (!data.pending) {
          // No pending link – maybe already completed or session expired.
          // Redirect to the main app; refreshUser will pick up the session.
          onAuthSuccess?.()
        }
      })
      .catch(() => setError('Impossibile caricare le informazioni sul collegamento SSO.'))
      .finally(() => setLoading(false))
  }, [])

  const handleConfirm = async () => {
    setSubmitting(true)
    setError('')
    try {
      const r = await fetch(`${config.api.base}/auth/oidc/confirm-link/`, {
        method: 'POST',
        credentials: 'include',
        headers: getJsonHeaders({ includeCsrf: true }),
      })
      const data = await r.json().catch(() => ({}))
      if (!r.ok) {
        setError(data.detail || 'Errore durante il collegamento.')
        return
      }
      onAuthSuccess?.(data.user || null)
    } catch (err) {
      setError(err.message)
    } finally {
      setSubmitting(false)
    }
  }

  const handleReject = async () => {
    setSubmitting(true)
    setError('')
    try {
      const r = await fetch(`${config.api.base}/auth/oidc/reject-link/`, {
        method: 'POST',
        credentials: 'include',
        headers: getJsonHeaders({ includeCsrf: true }),
      })
      const data = await r.json().catch(() => ({}))
      if (!r.ok) {
        setError(data.detail || 'Accesso negato.')
        return
      }
      onAuthSuccess?.(data.user || null)
    } catch (err) {
      setError(err.message)
    } finally {
      setSubmitting(false)
    }
  }

  const cardStyle = {
    backgroundColor: 'var(--surface-panel)',
    padding: '2rem',
    borderRadius: '8px',
    boxShadow: 'var(--shadow)',
    border: '1px solid var(--border-soft)',
    maxWidth: '32rem',
    width: '100%',
  }

  const wrapStyle = {
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center',
    minHeight: '100vh',
    backgroundColor: 'var(--surface-bg)',
  }

  if (loading) {
    return (
      <div style={wrapStyle}>
        <div style={cardStyle}>
          <p style={{ textAlign: 'center', color: 'var(--text-secondary)' }}>Caricamento…</p>
        </div>
      </div>
    )
  }

  if (!info?.pending) {
    return null
  }

  return (
    <div style={wrapStyle}>
      <div style={cardStyle}>
        <h1 style={{ fontSize: '1.4rem', fontWeight: 'bold', marginBottom: '1rem', color: 'var(--color-marrone)' }}>
          Collega account SSO
        </h1>

        <p style={{ color: 'var(--text-secondary)', marginBottom: '1.25rem', lineHeight: '1.6' }}>
          L'identità SSO con email <strong>{info.sso_email}</strong>
          {info.sso_name && <> ({info.sso_name})</>} corrisponde all'account locale esistente{' '}
          <strong>{info.existing_username}</strong>.
        </p>

        <p style={{ color: 'var(--text-secondary)', marginBottom: '1.5rem', lineHeight: '1.6' }}>
          Vuoi collegare questi due account? Dopo il collegamento, il login SSO utilizzerà
          automaticamente l'account locale esistente.
        </p>

        {error && (
          <div style={{ backgroundColor: '#fee2e2', color: '#991b1b', borderRadius: '8px', padding: '0.75rem', marginBottom: '1rem', fontSize: '0.9rem' }}>
            {error}
          </div>
        )}

        <div style={{ display: 'grid', gap: '0.75rem' }}>
          <button
            type="button"
            onClick={handleConfirm}
            disabled={submitting}
            style={{
              padding: '0.75rem',
              borderRadius: '6px',
              border: 'none',
              backgroundColor: 'var(--color-marrone)',
              color: '#fff',
              cursor: submitting ? 'wait' : 'pointer',
              fontWeight: 700,
            }}
          >
            {submitting ? 'Attendere…' : 'Sì, collega gli account'}
          </button>

          <button
            type="button"
            onClick={handleReject}
            disabled={submitting}
            style={{
              padding: '0.75rem',
              borderRadius: '6px',
              border: '1px solid var(--border-soft)',
              backgroundColor: 'transparent',
              color: 'var(--text-primary)',
              cursor: submitting ? 'wait' : 'pointer',
            }}
          >
            No, usa un account SSO separato
          </button>
        </div>
      </div>
    </div>
  )
}
