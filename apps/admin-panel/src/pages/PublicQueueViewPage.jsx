import React, { useEffect, useMemo, useState } from 'react'
import { getApiConfig } from '../config'

function maskCustomerName(customer) {
  const raw = customer?.full_name || customer?.customer_number || 'Cliente'
  const parts = raw.split(' ').filter(Boolean)
  if (parts.length === 0) return 'Cliente'
  if (parts.length === 1) return `${parts[0][0]}***`
  return `${parts[0][0]}*** ${parts[parts.length - 1][0]}***`
}

export default function PublicQueueViewPage() {
  const [tickets, setTickets] = useState([])
  const [insights, setInsights] = useState(null)
  const [loading, setLoading] = useState(true)

  const loadQueue = async () => {
    try {
      const config = getApiConfig()
      const [queueRes, insightsRes] = await Promise.all([
        fetch(`${config.api.base}/queue-tickets/`, { credentials: 'include' }),
        fetch(`${config.api.base}/operations/insights/`, { credentials: 'include' }),
      ])

      if (queueRes.ok) {
        const data = await queueRes.json()
        setTickets(Array.isArray(data) ? data : data.results || [])
      }

      if (insightsRes.ok) {
        const data = await insightsRes.json()
        setInsights(data)
      }
    } catch (error) {
      console.error('Failed to load public queue view:', error)
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    loadQueue()
  }, [])

  const visible = useMemo(() => {
    return tickets
      .filter((t) => ['queued', 'milling'].includes(t.status))
      .sort((a, b) => a.queue_number - b.queue_number)
  }, [tickets])

  const predictionByQueueNumber = useMemo(() => {
    const map = new Map()
    ;(insights?.predictions || []).forEach((item) => map.set(item.queue_number, item))
    return map
  }, [insights])

  return (
    <div style={{ display: 'grid', gap: '1rem' }}>
      <div>
        <h1 style={{ fontSize: '1.875rem', fontWeight: 700, marginBottom: '0.35rem' }}>Vista Coda Pubblica</h1>
        <p style={{ color: 'var(--text-secondary)' }}>Versione unificata con anonimizzazione cliente e stima orari di avvio.</p>
      </div>

      <div style={{ backgroundColor: 'var(--surface-panel)', border: '1px solid var(--border-soft)', borderRadius: '12px', padding: '0.85rem 1rem', fontWeight: 600 }}>
        Prossimo avvio molitura stimato tra {Number(insights?.queue_snapshot?.predicted_next_start_in_minutes || 0).toFixed(1)} minuti
      </div>

      {loading ? (
        <div style={{ textAlign: 'center', paddingTop: '2rem' }}>Caricamento...</div>
      ) : (
        <div style={{ backgroundColor: 'var(--surface-panel)', border: '1px solid var(--border-soft)', borderRadius: '12px', overflowX: 'auto' }}>
          <table style={{ width: '100%', borderCollapse: 'collapse' }}>
            <thead style={{ backgroundColor: 'var(--surface-strong)' }}>
              <tr>
                <th style={{ textAlign: 'left', padding: '0.65rem 0.75rem' }}>N. coda</th>
                <th style={{ textAlign: 'left', padding: '0.65rem 0.75rem' }}>Cliente</th>
                <th style={{ textAlign: 'left', padding: '0.65rem 0.75rem' }}>Stato</th>
                <th style={{ textAlign: 'left', padding: '0.65rem 0.75rem' }}>ETA inizio</th>
              </tr>
            </thead>
            <tbody>
              {visible.map((ticket) => {
                const prediction = predictionByQueueNumber.get(ticket.queue_number)
                return (
                  <tr key={ticket.id} style={{ borderTop: '1px solid var(--border-soft)' }}>
                    <td style={{ padding: '0.65rem 0.75rem' }}>#{ticket.queue_number}</td>
                    <td style={{ padding: '0.65rem 0.75rem' }}>{maskCustomerName(ticket.customer)}</td>
                    <td style={{ padding: '0.65rem 0.75rem' }}>{ticket.status}</td>
                    <td style={{ padding: '0.65rem 0.75rem' }}>
                      {prediction
                        ? new Date(prediction.estimated_start_at).toLocaleTimeString('it-IT', { hour: '2-digit', minute: '2-digit' })
                        : '-'}
                    </td>
                  </tr>
                )
              })}

              {visible.length === 0 && (
                <tr>
                  <td colSpan={4} style={{ padding: '0.9rem', textAlign: 'center', color: 'var(--text-secondary)' }}>
                    Nessun ticket in coda attiva.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      )}
    </div>
  )
}
