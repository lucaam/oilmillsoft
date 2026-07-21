import React, { useEffect, useState } from 'react'
import { getApiConfig, getJsonHeaders } from '../config'

import { useTranslation } from 'react-i18next';


const undoableEvents = ['queue.enqueued', 'queue.status_changed', 'queue.removed']

const renderAuditDescription = (event) => {
  const payload = event.payload || {}
  switch (event.event_type) {
    case 'customer.created':
      return `Cliente creato ${payload.customer_number || ''} ${payload.full_name || ''}`
    case 'customer.updated':
      return `Cliente aggiornato ${payload.customer_number || ''} ${payload.full_name || ''}`
    case 'customer.deleted':
      return `Cliente eliminato ${payload.customer_number || ''} ${payload.full_name || ''}`
    case 'weighing.created':
      return `Pesata registrata ${payload.customer_number || ''} ${payload.net_kg ?? ''} kg`
    case 'weighing.updated':
      return `Pesata aggiornata ${payload.customer_number || ''}`
    case 'weighing.deleted':
      return `Pesata eliminata ${payload.customer_number || ''}`
    case 'weighing.validated':
      return `Pesata validata ${payload.customer_number || ''} ${payload.net_kg ?? ''} kg`
    case 'queue.enqueued':
      return `Ticket in coda #${payload.queue_number || payload.ticket_id} (${payload.customer_number || ''})`
    case 'queue.status_changed':
      return `Stato ticket cambiato ${payload.previous_status || '??'} → ${payload.current_status || '??'}`
    case 'queue.removed':
      return `Ticket rimosso #${payload.queue_number || payload.ticket_id} (${payload.customer_number || ''})`
    case 'queue.advance':
      return `Avanzamento coda: avviati ${payload.started_ids?.length || 0} ticket`
    case 'queue.undo.enqueued':
      return `Annullato inserimento in coda ticket #${payload.ticket_id}`
    case 'queue.undo.status_changed':
      return `Ripristinato stato ticket #${payload.ticket_id} a ${payload.restored_status}`
    case 'queue.undo.removed':
      return `Ripristinato ticket #${payload.ticket_id}`
    default:
      return event.event_type
  }
}

export default function AuditPage({ user }) {
  const [events, setEvents] = useState([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [busyId, setBusyId] = useState(null)
  const [filterType, setFilterType] = useState('all')

  useEffect(() => {
    fetchEvents()
  }, [filterType])

  const fetchEvents = async () => {
    setLoading(true)
    setError('')
    try {
      const config = getApiConfig()
      const url = new URL(`${config.api.base}/audit-events/`, window.location.origin)
      url.searchParams.set('limit', '120')
      if (filterType !== 'all') {
        url.searchParams.set('event_type', filterType)
      }
      const response = await fetch(url.toString(), { credentials: 'include' })
      if (!response.ok) {
        const errData = await response.json().catch(() => ({}))
        throw new Error(errData.detail || 'Impossibile caricare i movimenti.')
      }
      const data = await response.json()
      setEvents(Array.isArray(data) ? data : [])
    } catch (err) {
      console.error('Audit fetch failed:', err)
      setError(err.message || 'Errore durante il caricamento.')
    } finally {
      setLoading(false)
    }
  }

  const handleUndo = async (eventId) => {
    setBusyId(eventId)
    setError('')
    try {
      const config = getApiConfig()
      const response = await fetch(`${config.api.base}/queue-tickets/undo/`, {
        method: 'POST',
        credentials: 'include',
        headers: getJsonHeaders({ includeCsrf: true }),
        body: JSON.stringify({ event_id: eventId }),
      })
      const data = await response.json().catch(() => ({}))
      if (!response.ok) {
        throw new Error(data.detail || 'Impossibile annullare l evento.')
      }
      await fetchEvents()
    } catch (err) {
      console.error('Undo failed:', err)
      setError(err.message || 'Errore durante l annullamento.')
    } finally {
      setBusyId(null)
    }
  }

  const undoableQueueEvents = events.filter((event) => undoableEvents.includes(event.event_type))
  const types = Array.from(new Set(['all', ...events.map((e) => e.event_type)])).sort()

  return (
    <div style={{ height: '100%', display: 'flex', flexDirection: 'column' }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '1.25rem' }}>
        <div>
          <h1 style={{ fontSize: '1.875rem', fontWeight: 'bold' }}>Movimenti</h1>
          <p style={{ color: 'var(--text-secondary)', marginTop: '0.35rem' }}>
            Cronologia globale delle azioni registrate dall&apos;applicazione.
          </p>
        </div>
        <button
          type='button'
          onClick={fetchEvents}
          disabled={loading}
          style={{ borderRadius: '10px', border: '1px solid var(--border-soft)', backgroundColor: '#fff', padding: '0.6rem 1rem', cursor: loading ? 'wait' : 'pointer' }}
        >
          {loading ? 'Aggiornando...' : 'Aggiorna'}
        </button>
      </div>

      {error && (
        <div style={{ backgroundColor: '#fee2e2', color: '#991b1b', borderRadius: '10px', padding: '0.9rem', marginBottom: '1rem' }}>
          {error}
        </div>
      )}

      <div style={{ display: 'grid', gridTemplateColumns: '1fr auto', gap: '1rem', marginBottom: '1rem' }}>
        <div>
          <label style={{ display: 'block', fontWeight: 700, marginBottom: '0.35rem' }}>Filtra per tipo evento</label>
          <select value={filterType} onChange={(e) => setFilterType(e.target.value)} style={{ width: '100%', padding: '0.75rem', borderRadius: '10px', border: '1px solid var(--border-soft)' }}>
            <option value='all'>{t('audit.all_events')}</option>
            {types.filter((t) => t !== 'all').map((eventType) => (
              <option key={eventType} value={eventType}>{eventType}</option>
            ))}
          </select>
        </div>
        <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'flex-end', gap: '0.5rem' }}>
          <div style={{ color: 'var(--text-secondary)' }}>Totale eventi: {events.length}</div>
          <div style={{ color: undoableQueueEvents.length ? '#166534' : '#4b5563', fontWeight: 600, fontSize: '0.9rem' }}>
            {undoableQueueEvents.length > 0 ? `${undoableQueueEvents.length} evento${undoableQueueEvents.length === 1 ? '' : 'i'} annullabile${undoableQueueEvents.length === 1 ? '' : 'i'}` : 'Nessun evento coda annullabile'}
          </div>
        </div>
      </div>

      {events.length === 0 && !loading ? (
        <div style={{ padding: '1rem', borderRadius: '10px', backgroundColor: '#f8fafc', color: 'var(--text-secondary)' }}>
          Nessun movimento trovato.
        </div>
      ) : (
        <div style={{ display: 'grid', gap: '0.85rem', flex: '1 1 auto', minHeight: 0, overflow: 'auto' }}>
          {events.map((event) => (
            <div key={event.id} style={{ display: 'grid', gridTemplateColumns: '1fr auto', gap: '0.75rem', padding: '1rem', borderRadius: '10px', border: '1px solid var(--border-soft)', backgroundColor: '#fff' }}>
              <div>
                <div style={{ fontWeight: 700 }}>{renderAuditDescription(event)}</div>
                <div style={{ marginTop: '0.35rem', fontSize: '0.85rem', color: 'var(--text-secondary)' }}>
                  {event.payload.performed_by ? `Operatore: ${event.payload.performed_by} · ` : ''}
                  {new Date(event.created_at).toLocaleString('it-IT', { hour: '2-digit', minute: '2-digit', second: '2-digit', day: '2-digit', month: '2-digit', year: 'numeric' })}
                </div>
              </div>
              <div style={{ display: 'flex', justifyContent: 'flex-end', alignItems: 'center', gap: '0.5rem' }}>
                {undoableEvents.includes(event.event_type) && (
                  <button
                    type='button'
                    onClick={() => handleUndo(event.id)}
                    disabled={busyId === event.id}
                    style={{ borderRadius: '10px', border: '1px solid var(--color-terracotta)', backgroundColor: busyId === event.id ? '#8c7760' : 'var(--color-terracotta)', color: '#fff', padding: '0.45rem 0.85rem', cursor: busyId === event.id ? 'wait' : 'pointer', fontWeight: 700 }}
                  >
                    {busyId === event.id ? 'Annullando...' : 'Annulla'}
                  </button>
                )}
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  )
}
❌ ERRORE in ../apps/web-ui/src/pages/AuditPage.jsx: impossibile inserire il hook automaticamente. Aggiungilo a mano.
