import React, { useState } from 'react'
import { getApiConfig, getJsonHeaders } from '../config'

import { useTranslation } from 'react-i18next';


export default function DebugPage({ user }) {
  const { t } = useTranslation()
  const [result, setResult] = useState(null)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState(null)
  const [activeAction, setActiveAction] = useState('')

  const runAction = async (endpoint, actionName) => {
    if (!confirm('Sei SICURO? Questa operazione modificherà in modo massivo il database.')) return
    if (!confirm('Conferma finale?')) return

    setLoading(true)
    setActiveAction(actionName)
    setError(null)
    setResult(null)

    try {
      const config = getApiConfig()
      const response = await fetch(`${config.api.base}${endpoint}`, {
        method: 'POST',
        credentials: 'include',
        headers: getJsonHeaders({ includeCsrf: true }),
      })

      if (response.ok) {
        const data = await response.json()
        setResult(data)
      } else {
        const payload = await response.json().catch(() => ({}))
        setError(payload.detail || `Errore: ${response.status}`)
      }
    } catch (err) {
      setError(err.message)
    } finally {
      setLoading(false)
      setActiveAction('')
    }
  }

  const handleResetProduction = async () => runAction('/debug/reset-production-clean/', 'reset-production')
  const handleSeedExtended = async () => runAction('/debug/seed-test-data/', 'seed-extended')

  return (
    <div>
      <h1 style={{ fontSize: '1.875rem', fontWeight: 'bold', marginBottom: '1.5rem', color: '#dc2626' }}>Debug Panel</h1>
      <p style={{ color: '#4b5563', marginBottom: '1.5rem' }}>Solo i superuser possono accedere a questa sezione.</p>

      <div style={{
        backgroundColor: '#fef2f2',
        border: '2px solid #fecaca',
        padding: '1.5rem',
        borderRadius: '8px',
        marginBottom: '1.5rem',
      }}>
        <h2 style={{ fontSize: '1.25rem', fontWeight: 'bold', color: '#dc2626', marginBottom: '0.75rem' }}>Opzione 1: Pulisci DB production</h2>
        <p style={{ color: '#1f2937', marginBottom: '1rem' }}>
          Cancella tutti i dati operativi (clienti, pesate, coda, batch, botti, movimenti, audit).
          Il sistema rimane vuoto e pronto per uso production.
        </p>
        <button
          onClick={handleResetProduction}
          disabled={loading}
          style={{
            backgroundColor: '#dc2626',
            color: 'white',
            padding: '0.75rem 1.5rem',
            borderRadius: '8px',
            border: 'none',
            cursor: loading ? 'not-allowed' : 'pointer',
            fontWeight: 'bold',
            opacity: loading ? 0.5 : 1,
          }}
        >
          {loading && activeAction === 'reset-production' ? 'Elaborazione...' : 'Pulisci DB production'}
        </button>
      </div>

      <div style={{
        backgroundColor: '#eff6ff',
        border: '2px solid #bfdbfe',
        padding: '1.5rem',
        borderRadius: '8px',
        marginBottom: '1.5rem',
      }}>
        <h2 style={{ fontSize: '1.25rem', fontWeight: 'bold', color: '#1d4ed8', marginBottom: '0.75rem' }}>Opzione 2: Seed DB test esteso</h2>
        <p style={{ color: '#1f2937', marginBottom: '0.7rem' }}>
          Ricrea un dataset ricco per test funzionali e statistiche storiche, con pesate validate retroattive.
        </p>
        <div style={{ fontSize: '0.9rem', color: '#1f2937', marginBottom: '1rem' }}>
          Include: molti clienti, molte pesate validate su mesi storici, ticket coda recenti, batch, botti e movimenti.
        </div>
        <button
          onClick={handleSeedExtended}
          disabled={loading}
          style={{
            backgroundColor: '#1d4ed8',
            color: 'white',
            padding: '0.75rem 1.5rem',
            borderRadius: '8px',
            border: 'none',
            cursor: loading ? 'not-allowed' : 'pointer',
            fontWeight: 'bold',
            opacity: loading ? 0.5 : 1,
          }}
        >
          {loading && activeAction === 'seed-extended' ? 'Elaborazione...' : 'Seed DB test esteso'}
        </button>
      </div>

      {error && (
        <div style={{
          backgroundColor: '#fee2e2',
          border: '1px solid #fecaca',
          color: '#991b1b',
          padding: '1rem',
          borderRadius: '8px',
          marginBottom: '1rem',
        }}>
          <strong>Errore:</strong> {error}
        </div>
      )}

      {result && (
        <div style={{
          backgroundColor: '#f0fdf4',
          border: '1px solid #bbf7d0',
          color: '#166534',
          padding: '1rem',
          borderRadius: '8px',
        }}>
          <strong>{t('debug.reset_complete')}</strong>
          <pre style={{
            marginTop: '1rem',
            backgroundColor: 'white',
            padding: '1rem',
            borderRadius: '8px',
            border: '1px solid #e5e7eb',
            overflow: 'auto',
            fontSize: '0.875rem',
          }}>
            {JSON.stringify(result, null, 2)}
          </pre>
        </div>
      )}
    </div>
  )
}
