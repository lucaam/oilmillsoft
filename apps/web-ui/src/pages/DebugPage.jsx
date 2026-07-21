import React, { useState } from 'react'
import { getApiConfig, getJsonHeaders } from '../config'

import { useTranslation } from 'react-i18next';


export default function DebugPage({ user }) {
  const [result, setResult] = useState(null)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState(null)

  const handleResetDatabase = async () => {
    if (!confirm('Sei SICURO? Questo cancellerà TUTTI i dati del database!')) return
    if (!confirm('Confermazione finale? I dati verranno persi PERMANENTEMENTE!')) return

    setLoading(true)
    setError(null)
    setResult(null)

    try {
      const config = getApiConfig()
      const response = await fetch(`${config.api.base}/debug/reset-and-seed/`, {
        method: 'POST',
        credentials: 'include',
        headers: getJsonHeaders({ includeCsrf: true }),
      })

      if (response.ok) {
        const data = await response.json()
        setResult(data)
      } else {
        setError(`Errore: ${response.status}`)
      }
    } catch (err) {
      setError(err.message)
    } finally {
      setLoading(false)
    }
  }

  return (
    <div>
      <h1 style={{ fontSize: '1.875rem', fontWeight: 'bold', marginBottom: '1.5rem', color: '#dc2626' }}>Debug Panel</h1>
      <p style={{ color: '#4b5563', marginBottom: '1.5rem' }}>Solo gli amministratori possono accedere a questa sezione.</p>

      <div style={{
        backgroundColor: '#fef2f2',
        border: '2px solid #fecaca',
        padding: '1.5rem',
        borderRadius: '8px',
        marginBottom: '1.5rem',
      }}>
        <h2 style={{ fontSize: '1.25rem', fontWeight: 'bold', color: '#dc2626', marginBottom: '0.75rem' }}>Reset Database</h2>
        <p style={{ color: '#1f2937', marginBottom: '1rem' }}>
          Cancella TUTTI i dati e ricrea il database con:
          <ul style={{ listStyleType: 'disc', paddingLeft: '1.5rem', marginTop: '0.5rem', fontSize: '0.875rem' }}>
            <li>3 clienti di test</li>
            <li>3 pesate odierne</li>
            <li>{t('debug.ticket_processing')}</li>
            <li>2 botti con movimenti di esempio</li>
          </ul>
        </p>
        <button
          onClick={handleResetDatabase}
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
          {loading ? 'Elaborazione...' : 'Reset Database'}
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
❌ ERRORE in ../apps/web-ui/src/pages/DebugPage.jsx: impossibile inserire il hook automaticamente. Aggiungilo a mano.
