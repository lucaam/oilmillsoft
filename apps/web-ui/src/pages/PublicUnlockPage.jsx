import React, { useState } from 'react'
import { getApiConfig, getJsonHeaders } from '../config'

export default function PublicUnlockPage() {
  const params = new URLSearchParams(window.location.search)
  const ticketIdParam = params.get('ticket_id')
  const [birthYear, setBirthYear] = useState('')
  const [result, setResult] = useState(null)
  const [error, setError] = useState(null)
  const [loading, setLoading] = useState(false)

  const submit = async (e) => {
    e && e.preventDefault()
    setError(null)
    setResult(null)
    if (!ticketIdParam) {
      setError('ticket_id mancante nella URL')
      return
    }
    if (!birthYear) {
      setError('Inserisci l\'anno di nascita (AAAA)')
      return
    }
    try {
      setLoading(true)
      const config = getApiConfig()
      const res = await fetch(`${config.api.base}/public-queue/unlock/`, {
        method: 'POST',
        credentials: 'include',
        headers: getJsonHeaders({ includeCsrf: true }),
        body: JSON.stringify({ ticket_id: Number(ticketIdParam), birth_year: Number(birthYear) }),
      })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) {
        setError(data.detail || 'Anno non corretto')
        return
      }
      setResult(data.unlocked_name || 'Nome sbloccato')
    } catch (err) {
      console.error(err)
      setError('Errore durante la richiesta')
    } finally {
      setLoading(false)
    }
  }

  return (
    <div style={{ maxWidth: '600px', margin: '2rem auto', padding: '1rem' }}>
      <h1 style={{ fontSize: '1.5rem', fontWeight: 800 }}>Sblocco nome pubblico</h1>
      <p style={{ color: 'var(--text-secondary)' }}>Inserisci l'anno di nascita associato al ticket per visualizzare il nome completo.</p>
      {!ticketIdParam && (
        <div style={{ marginTop: '1rem', color: 'var(--color-terracotta)' }}>URL invalida: manca il parametro <strong>ticket_id</strong>.</div>
      )}
      {ticketIdParam && (
        <form onSubmit={submit} style={{ display: 'grid', gap: '0.75rem', marginTop: '1rem' }}>
          <div style={{ fontSize: '0.95rem' }}>Ticket: <strong>#{ticketIdParam}</strong></div>
          <input type='number' placeholder='Anno di nascita (AAAA)' value={birthYear} onChange={(e) => setBirthYear(e.target.value)} />
          <div style={{ display: 'flex', gap: '0.5rem' }}>
            <button type='submit' disabled={loading} style={{ padding: '0.6rem 1rem', backgroundColor: 'var(--color-terracotta)', color: '#fff', border: 'none', borderRadius: '8px' }}>{loading ? 'Verifica...' : 'Verifica e sblocca'}</button>
            <button type='button' onClick={() => { const url = `${window.location.origin}/#/public_queue`; window.open(url, '_blank') }} style={{ padding: '0.6rem 1rem', borderRadius: '8px', backgroundColor: 'var(--surface-bg)', border: '1px solid var(--border-soft)', color: 'var(--text-primary)' }}>Apri coda pubblica</button>
          </div>
          {error && <div style={{ color: 'var(--color-marrone)', backgroundColor: '#fff4f1', padding: '0.6rem', borderRadius: '8px' }}>{error}</div>}
          {result && <div style={{ color: '#0f5132', backgroundColor: '#d1e7dd', padding: '0.6rem', borderRadius: '8px' }}><strong>Nome:</strong> {result}</div>}
        </form>
      )}
    </div>
  )
}
