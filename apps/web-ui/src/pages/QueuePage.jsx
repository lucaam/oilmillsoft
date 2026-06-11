import React, { useState, useEffect } from 'react'
import { getApiConfig, getJsonHeaders } from '../config'

export default function QueuePage({ user }) {
  const [queue, setQueue] = useState([])
  const [insights, setInsights] = useState(null)
  const [customers, setCustomers] = useState([])
  const [suggestions, setSuggestions] = useState([])
  const [filterStatus, setFilterStatus] = useState('all')
  const [searchText, setSearchText] = useState('')
  const [enqueueCustomerId, setEnqueueCustomerId] = useState('')
  const [enqueueKg, setEnqueueKg] = useState('0')
  const [actionError, setActionError] = useState('')
  const [actionBusyId, setActionBusyId] = useState(null)
  const [loading, setLoading] = useState(true)
  const [advancingQueue, setAdvancingQueue] = useState(false)
  const [advanceResult, setAdvanceResult] = useState(null)
  const [viewMode, setViewMode] = useState('table')
  const canManageQueue = user?.role === 'admin' || user?.role === 'tablet'

  useEffect(() => {
    fetchQueueAndSupportData()
  }, [])

  const fetchQueueAndSupportData = async () => {
    try {
      const config = getApiConfig()
      const [queueRes, insightsRes, customersRes] = await Promise.all([
        fetch(`${config.api.base}/queue-tickets/`, { credentials: 'include' }),
        fetch(`${config.api.base}/operations/insights/`, { credentials: 'include' }),
        fetch(`${config.api.base}/customers/`, { credentials: 'include' }),
      ])

      const queueData = await queueRes.json()
      setQueue(Array.isArray(queueData) ? queueData : queueData.results || [])

      if (insightsRes.ok) {
        const insightsData = await insightsRes.json()
        setInsights(insightsData)
      }

      if (customersRes.ok) {
        const customersData = await customersRes.json()
        const normalized = Array.isArray(customersData) ? customersData : customersData.results || []
        setCustomers(normalized)
      }

      try {
        const sugRes = await fetch(`${config.api.base}/queue-tickets/suggestions/`, { credentials: 'include' })
        if (sugRes.ok) {
          const sugData = await sugRes.json()
          setSuggestions(Array.isArray(sugData) ? sugData : [])
        }
      } catch (e) { console.error(e) }
    } catch (err) {
      console.error('Failed to load queue:', err)
    } finally {
      setLoading(false)
    }
  }

  const filteredQueue = queue.filter((ticket) => {
    const matchesStatus = filterStatus === 'all' || ticket.status === filterStatus
    const txt = searchText.trim().toLowerCase()
    const composed = [
      ticket.queue_number,
      ticket.customer?.customer_number,
      ticket.customer?.full_name,
      ticket.status,
    ]
      .filter(Boolean)
      .join(' ')
      .toLowerCase()
    const matchesText = !txt || composed.includes(txt)
    return matchesStatus && matchesText
  })

  const enqueueCustomer = async (event) => {
    event.preventDefault()
    if (!enqueueCustomerId) {
      setActionError('Seleziona un cliente da inserire in coda.')
      return
    }

    try {
      setActionError('')
      const config = getApiConfig()
      const response = await fetch(`${config.api.base}/queue-tickets/enqueue-customer/`, {
        method: 'POST',
        credentials: 'include',
        headers: getJsonHeaders({ includeCsrf: true }),
        body: JSON.stringify({
          customer_id: Number(enqueueCustomerId),
          olives_kg: Number(enqueueKg || 0),
        }),
      })
      if (!response.ok) {
        const data = await response.json().catch(() => ({}))
        setActionError(data?.detail || 'Inserimento in coda non riuscito.')
        return
      }
      await fetchQueueAndSupportData()
    } catch (err) {
      setActionError(err.message)
    }
  }

  const setTicketStatus = async (ticketId, nextStatus, body = {}) => {
    try {
      setActionBusyId(ticketId)
      setActionError('')
      const config = getApiConfig()
      const response = await fetch(`${config.api.base}/queue-tickets/${ticketId}/set-status/`, {
        method: 'POST',
        credentials: 'include',
        headers: getJsonHeaders({ includeCsrf: true }),
        body: JSON.stringify({ status: nextStatus, ...body }),
      })
      if (!response.ok) {
        const data = await response.json().catch(() => ({}))
        setActionError(data?.detail || 'Aggiornamento stato non riuscito.')
        return
      }
      await fetchQueueAndSupportData()
    } catch (err) {
      setActionError(err.message)
    } finally {
      setActionBusyId(null)
    }
  }

  const promptCompletionYield = async (ticket) => {
    if (ticket.status !== 'milling') {
      return setTicketStatus(ticket.id, 'completed')
    }

    const rawLiters = window.prompt('Inserisci litri di olio prodotti (lascia vuoto se non vuoi registrare).')
    if (rawLiters === null) {
      return
    }
    const rawYield = window.prompt('Inserisci resa L/kg (lascia vuoto se non vuoi registrare).')
    if (rawYield === null) {
      return
    }

    const payload = {}
    if (rawLiters.trim()) {
      const liters = Number(rawLiters)
      if (Number.isNaN(liters)) {
        setActionError('Valore litri non valido.')
        return
      }
      payload.oil_liters = liters
    }
    if (rawYield.trim()) {
      const yieldValue = Number(rawYield)
      if (Number.isNaN(yieldValue)) {
        setActionError('Valore resa non valido.')
        return
      }
      payload.oil_yield_l_per_kg = yieldValue
    }

    await setTicketStatus(ticket.id, 'completed', payload)
  }

  const removeTicket = async (ticketId) => {    if (!confirm('Rimuovere questo ticket dalla coda/molitura?')) return
    try {
      setActionBusyId(ticketId)
      setActionError('')
      const config = getApiConfig()
      const response = await fetch(`${config.api.base}/queue-tickets/${ticketId}/remove/`, {
        method: 'POST',
        credentials: 'include',
        headers: getJsonHeaders({ includeCsrf: true }),
      })
      if (!response.ok) {
        const data = await response.json().catch(() => ({}))
        setActionError(data?.detail || 'Rimozione ticket non riuscita.')
        return
      }
      await fetchQueueAndSupportData()
    } catch (err) {
      setActionError(err.message)
    } finally {
      setActionBusyId(null)
    }
  }

  const advanceQueue = async () => {
    setAdvancingQueue(true)
    setAdvanceResult(null)
    setActionError('')
    try {
      const config = getApiConfig()
      const response = await fetch(`${config.api.base}/queue-tickets/advance-queue/`, {
        method: 'POST',
        credentials: 'include',
        headers: getJsonHeaders({ includeCsrf: true }),
      })
      const data = await response.json().catch(() => ({}))
      if (!response.ok) {
        setActionError(data?.detail || 'Avanzamento coda non riuscito.')
        return
      }
      setAdvanceResult(data)
      await fetchQueueAndSupportData()
    } catch (err) {
      setActionError(err.message)
    } finally {
      setAdvancingQueue(false)
    }
  }

  const predictionByQueue = new Map((insights?.predictions || []).map((item) => [item.queue_number, item]))

  const statusColors = {
    registered: { bg: '#f3f4f6', text: '#1f2937' },
    accepted: { bg: '#dbeafe', text: '#1e40af' },
    queued: { bg: '#fef3c7', text: '#92400e' },
    milling: { bg: '#fed7aa', text: '#92400e' },
    completed: { bg: '#dcfce7', text: '#15803d' },
    collected: { bg: '#e9d5ff', text: '#6b21a8' },
  }

  return (
    <div>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '1.5rem', flexWrap: 'wrap', gap: '0.75rem' }}>
        <h1 style={{ fontSize: '1.875rem', fontWeight: 'bold' }}>Coda Attiva</h1>
        <div style={{ display: 'flex', gap: '0.5rem', alignItems: 'center' }}>
          <div style={{ display: 'flex', backgroundColor: 'var(--surface-panel)', borderRadius: '999px', padding: '0.25rem', border: '1px solid var(--border-soft)' }}>
            {[['table', 'Tabellare'], ['tablet', 'Vista Tablet']].map(([key, label]) => (
              <button key={key} type='button' onClick={() => setViewMode(key)}
                style={{ padding: '0.35rem 0.85rem', borderRadius: '999px', border: 'none', cursor: 'pointer', fontSize: '0.84rem',
                  fontWeight: viewMode === key ? 700 : 400,
                  backgroundColor: viewMode === key ? 'var(--color-terracotta)' : 'transparent',
                  color: viewMode === key ? '#fff' : 'var(--text-secondary)' }}>
                {label}
              </button>
            ))}
          </div>
          {canManageQueue && (
          <button
            type='button'
            onClick={advanceQueue}
            disabled={advancingQueue}
            style={{
              display: 'flex', alignItems: 'center', gap: '0.5rem',
              backgroundColor: advancingQueue ? '#8c7760' : 'var(--color-verde-oliva)',
              color: '#fff', padding: '0.55rem 1.15rem',
              borderRadius: '8px', border: 'none',
              cursor: advancingQueue ? 'wait' : 'pointer',
              fontWeight: 700, fontSize: '0.95rem',
            }}
          >
            {advancingQueue ? 'Avanzamento...' : 'Avanza molitura'}
          </button>
          )}
        </div>
      </div>

      {advanceResult && (
        <div style={{
          backgroundColor: '#d4edda', border: '1px solid #c3e6cb',
          borderRadius: '8px', padding: '0.65rem 0.9rem', marginBottom: '1rem',
          color: '#155724', fontWeight: 600,
        }}>
          {advanceResult.started_id
            ? `Avanzato: #{advanceResult.started_queue_number} - ${advanceResult.customer_name} ora in molitura.`
            : advanceResult.detail || 'Nessun ticket successivo in coda.'}
        </div>
      )}

      {loading ? (
        <div style={{ textAlign: 'center', paddingTop: '3rem' }}>Caricamento...</div>
      ) : (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '1rem' }}>
          {canManageQueue && (
            <form
              onSubmit={enqueueCustomer}
              style={{
                backgroundColor: 'var(--surface-panel)',
                border: '1px solid var(--border-soft)',
                borderRadius: '10px',
                padding: '0.85rem 1rem',
                display: 'grid',
                gap: '0.75rem',
              }}
            >
              <strong>Inserimento rapido in coda</strong>
              <div style={{ display: 'grid', gridTemplateColumns: '2fr 1fr auto', gap: '0.75rem' }}>
                <select value={enqueueCustomerId} onChange={(e) => setEnqueueCustomerId(e.target.value)} required>
                  <option value=''>Seleziona cliente</option>
                  {customers.map((customer) => (
                    <option key={customer.id} value={customer.id}>
                      {customer.customer_number} - {customer.full_name}
                    </option>
                  ))}
                </select>
                <input
                  type='number'
                  min='0'
                  step='0.01'
                  value={enqueueKg}
                  onChange={(e) => setEnqueueKg(e.target.value)}
                  placeholder='Kg olive'
                />
                <button
                  type='submit'
                  style={{
                    border: '1px solid var(--color-terracotta)',
                    borderRadius: '8px',
                    backgroundColor: 'var(--color-terracotta)',
                    color: '#fff',
                    cursor: 'pointer',
                    padding: '0.5rem 0.85rem',
                  }}
                >
                  Inserisci
                </button>
              </div>
              <div style={{ fontSize: '0.85rem', color: 'var(--text-secondary)' }}>
                Gestione completa: inserimento, avanzamento stato (queued a milling a completed a collected), rimozione ticket.
              </div>
            </form>
          )}

          {canManageQueue && suggestions && suggestions.length > 0 && (
            <section style={{
              backgroundColor: 'var(--surface-panel)',
              border: '1px solid var(--border-soft)',
              borderRadius: '10px',
              padding: '0.85rem 1rem',
              display: 'grid',
              gap: '0.75rem',
            }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '1rem', flexWrap: 'wrap' }}>
                <strong>Suggerimenti pesate da aggiungere in coda</strong>
                <span style={{ fontSize: '0.85rem', color: 'var(--text-secondary)' }}>
                  Clicca su una proposta per precompilare il form di inserimento.
                </span>
              </div>
              <div style={{ display: 'grid', gap: '0.5rem' }}>
                {suggestions.slice(0, 8).map((s) => (
                  <button type='button' key={s.customer_id}
                    onClick={() => {
                      setEnqueueCustomerId(String(s.customer_id))
                      setEnqueueKg(String(Math.round(s.total_kg * 100) / 100))
                    }}
                    style={{
                      width: '100%',
                      textAlign: 'left',
                      padding: '0.85rem 1rem',
                      borderRadius: '10px',
                      border: '1px solid var(--border-soft)',
                      backgroundColor: 'var(--surface-bg)',
                      cursor: 'pointer',
                      display: 'grid',
                      gridTemplateColumns: '1fr auto',
                      gap: '1rem',
                    }}
                  >
                    <div>
                      <div style={{ fontWeight: 700 }}>{s.customer_number} - {s.full_name}</div>
                      <div style={{ fontSize: '0.9rem', color: 'var(--text-secondary)' }}>{s.total_kg} kg da pesare</div>
                    </div>
                    <span style={{ fontSize: '0.9rem', color: 'var(--color-terracotta)', fontWeight: 700 }}>Usa</span>
                  </button>
                ))}
              </div>
            </section>
          )}

          <div style={{ backgroundColor: 'var(--surface-panel)', border: '1px solid var(--border-soft)', borderRadius: '10px', padding: '0.75rem 1rem', color: 'var(--text-primary)', fontWeight: 600 }}>
            Prossimo avvio molitura previsto tra {(insights?.queue_snapshot?.predicted_next_start_in_minutes || 0).toFixed(1)} minuti
          </div>

          {viewMode === 'table' && (
          <div style={{
            backgroundColor: 'var(--surface-panel)',
            border: '1px solid var(--border-soft)',
            borderRadius: '10px',
            padding: '0.75rem 1rem',
            display: 'grid',
            gridTemplateColumns: '2fr 1fr',
            gap: '0.75rem',
          }}>
            <input
              placeholder='Filtro: numero coda, codice cliente, nome cliente'
              value={searchText}
              onChange={(e) => setSearchText(e.target.value)}
            />
            <select value={filterStatus} onChange={(e) => setFilterStatus(e.target.value)}>
              <option value='all'>Tutti gli stati</option>
              {Object.keys(statusColors).map((statusKey) => (
                <option key={statusKey} value={statusKey}>{statusKey}</option>
              ))}
            </select>
          </div>
          )}

          {actionError && (
            <div style={{
              backgroundColor: '#f4d7b6',
              border: '1px solid var(--color-terracotta)',
              borderRadius: '8px',
              padding: '0.65rem 0.75rem',
              color: 'var(--color-marrone)',
              fontWeight: 600,
            }}>
              {actionError}
            </div>
          )}

          {viewMode === 'table' && filteredQueue.map((ticket) => {
            const status = statusColors[ticket.status] || statusColors.registered
            const prediction = predictionByQueue.get(ticket.queue_number)
            return (
              <div key={ticket.id} style={{
                backgroundColor: 'white',
                padding: '1rem',
                borderRadius: '8px',
                border: '1px solid #e5e7eb',
                display: 'flex',
                justifyContent: 'space-between',
                alignItems: 'center',
              }}>
                <div>
                  <div style={{ fontWeight: '500', fontSize: '1.125rem' }}>#{ticket.queue_number}</div>
                  <div style={{ color: '#4b5563' }}>{ticket.customer?.full_name}</div>
                  <div style={{ fontSize: '0.875rem', color: '#9ca3af' }}>{ticket.customer?.customer_number}</div>
                </div>
                <div style={{ textAlign: 'right' }}>
                  <div style={{ fontSize: '0.875rem', color: '#4b5563', marginBottom: '0.5rem' }}>{ticket.olives_kg} kg</div>
                  {prediction && (
                    <div style={{ fontSize: '0.8rem', color: '#5a4633', marginBottom: '0.5rem' }}>
                      ETA {new Date(prediction.estimated_start_at).toLocaleTimeString('it-IT', { hour: '2-digit', minute: '2-digit' })}
                    </div>
                  )}
                  <span style={{
                    padding: '0.25rem 0.75rem',
                    borderRadius: '9999px',
                    fontSize: '0.875rem',
                    fontWeight: '500',
                    backgroundColor: status.bg,
                    color: status.text,
                  }}>
                    {ticket.status}
                  </span>

                  {canManageQueue && (
                    <div style={{ marginTop: '0.55rem', display: 'flex', flexWrap: 'wrap', justifyContent: 'flex-end', gap: '0.35rem' }}>
                      {ticket.status === 'milling' && (
                        <button
                          type='button'
                          onClick={() => setTicketStatus(ticket.id, 'queued')}
                          disabled={actionBusyId === ticket.id}
                          style={{ border: '1px solid var(--border-soft)', borderRadius: '999px', padding: '0.2rem 0.55rem', background: '#fff8eb', cursor: 'pointer' }}
                        >
                          Riporta in coda
                        </button>
                      )}
                      {ticket.status !== 'milling' && (
                        <button
                          type='button'
                          onClick={() => setTicketStatus(ticket.id, 'milling')}
                          disabled={actionBusyId === ticket.id}
                          style={{ border: '1px solid var(--border-soft)', borderRadius: '999px', padding: '0.2rem 0.55rem', background: '#fff8eb', cursor: 'pointer' }}
                        >
                          In molitura
                        </button>
                      )}
                      {ticket.status !== 'completed' && (
                        <button
                          type='button'
                          onClick={() => promptCompletionYield(ticket)}
                          disabled={actionBusyId === ticket.id}
                          style={{ border: '1px solid var(--border-soft)', borderRadius: '999px', padding: '0.2rem 0.55rem', background: '#fff8eb', cursor: 'pointer' }}
                        >
                          Completa
                        </button>
                      )}
                      {ticket.status !== 'collected' && (
                        <button
                          type='button'
                          onClick={() => setTicketStatus(ticket.id, 'collected')}
                          disabled={actionBusyId === ticket.id}
                          style={{ border: '1px solid var(--border-soft)', borderRadius: '999px', padding: '0.2rem 0.55rem', background: '#fff8eb', cursor: 'pointer' }}
                        >
                          Ritirato
                        </button>
                      )}
                      <button
                        type='button'
                        onClick={() => removeTicket(ticket.id)}
                        disabled={actionBusyId === ticket.id}
                        style={{ border: '1px solid #c0572c', borderRadius: '999px', padding: '0.2rem 0.55rem', background: '#c0572c', color: '#fff', cursor: 'pointer' }}
                      >
                        Rimuovi
                      </button>
                    </div>
                  )}
                </div>
              </div>
            )
          })}

          {viewMode === 'table' && filteredQueue.length === 0 && (
            <div style={{ textAlign: 'center', padding: '1rem', border: '1px solid var(--border-soft)', borderRadius: '10px', backgroundColor: 'var(--surface-panel)', color: 'var(--text-secondary)' }}>
              Nessun ticket trovato con i filtri correnti.
            </div>
          )}

          {viewMode === 'tablet' && (
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(260px, 1fr))', gap: '1rem' }}>
              {filteredQueue.map((ticket) => {
                const st = statusColors[ticket.status] || statusColors.registered
                const prediction = predictionByQueue.get(ticket.queue_number)
                const busy = actionBusyId === ticket.id
                return (
                  <div key={ticket.id} style={{
                    backgroundColor: st.bg, border: `2px solid ${st.text}22`,
                    borderRadius: '18px', padding: '1.25rem', display: 'flex', flexDirection: 'column', gap: '0.6rem',
                    opacity: busy ? 0.65 : 1,
                  }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                      <span style={{ fontSize: '2.5rem', fontWeight: 900, color: 'var(--color-marrone)', lineHeight: 1 }}>#{ticket.queue_number}</span>
                      <span style={{ backgroundColor: st.bg, color: st.text, border: `1px solid ${st.text}44`, borderRadius: '999px', padding: '0.25rem 0.75rem', fontWeight: 700, fontSize: '0.82rem' }}>
                        {ticket.status}
                      </span>
                    </div>
                    <div style={{ fontWeight: 700, fontSize: '1.1rem', color: 'var(--color-marrone)' }}>{ticket.customer?.full_name}</div>
                    <div style={{ fontSize: '0.9rem', color: 'var(--text-secondary)' }}>{ticket.customer?.customer_number} &bull; {ticket.olives_kg} kg</div>
                    {prediction && (
                      <div style={{ fontSize: '0.85rem', color: '#5a4633', fontWeight: 600 }}>
                        ETA inizio: {new Date(prediction.estimated_start_at).toLocaleTimeString('it-IT', { hour: '2-digit', minute: '2-digit' })}
                      </div>
                    )}
                    {canManageQueue && (
                      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '0.5rem', marginTop: '0.25rem' }}>
                        {ticket.status === 'milling' && (
                          <button type='button' disabled={busy} onClick={() => setTicketStatus(ticket.id, 'queued')}
                            style={{ padding: '0.65rem', borderRadius: '10px', border: '2px solid #a16207', backgroundColor: '#fde68a', color: '#92400e', fontWeight: 700, cursor: busy ? 'wait' : 'pointer', fontSize: '0.9rem' }}>
                            Riporta in coda
                          </button>
                        )}
                        {ticket.status !== 'milling' && (
                          <button type='button' disabled={busy} onClick={() => setTicketStatus(ticket.id, 'milling')}
                            style={{ padding: '0.65rem', borderRadius: '10px', border: '2px solid var(--color-verde-oliva)', backgroundColor: 'var(--color-verde-oliva)', color: '#fff', fontWeight: 700, cursor: busy ? 'wait' : 'pointer', fontSize: '0.9rem' }}>
                            Avvia molitura
                          </button>
                        )}
                        {ticket.status !== 'completed' && (
                          <button type='button' disabled={busy} onClick={() => promptCompletionYield(ticket)}
                            style={{ padding: '0.65rem', borderRadius: '10px', border: '2px solid var(--color-terracotta)', backgroundColor: 'var(--color-terracotta)', color: '#fff', fontWeight: 700, cursor: busy ? 'wait' : 'pointer', fontSize: '0.9rem' }}>
                            Completa
                          </button>
                        )}
                        {ticket.status !== 'collected' && (
                          <button type='button' disabled={busy} onClick={() => setTicketStatus(ticket.id, 'collected')}
                            style={{ padding: '0.65rem', borderRadius: '10px', border: '2px solid var(--color-pesca)', backgroundColor: 'var(--color-pesca)', color: 'var(--color-marrone)', fontWeight: 700, cursor: busy ? 'wait' : 'pointer', fontSize: '0.9rem' }}>
                            Ritirato
                          </button>
                        )}
                        <button type='button' disabled={busy} onClick={() => removeTicket(ticket.id)}
                          style={{ padding: '0.65rem', borderRadius: '10px', border: '2px solid #c0572c', backgroundColor: 'transparent', color: '#c0572c', fontWeight: 700, cursor: busy ? 'wait' : 'pointer', fontSize: '0.9rem' }}>
                          Rimuovi
                        </button>
                      </div>
                    )}
                  </div>
                )
              })}
              {filteredQueue.length === 0 && (
                <div style={{ gridColumn: '1 / -1', textAlign: 'center', padding: '1.5rem', color: 'var(--text-secondary)' }}>
                  Nessun ticket trovato.
                </div>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  )
}
