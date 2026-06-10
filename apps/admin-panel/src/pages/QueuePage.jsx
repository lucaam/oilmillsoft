import React, { useState, useEffect } from 'react'
import { getApiConfig } from '../config'

export default function QueuePage({ user }) {
  const [queue, setQueue] = useState([])
  const [loading, setLoading] = useState(true)

  useEffect(() => {
    fetchQueue()
  }, [])

  const fetchQueue = async () => {
    try {
      const config = getApiConfig()
      const response = await fetch(`${config.api.base}/queue-tickets/`, {
        credentials: 'include',
      })
      const data = await response.json()
      setQueue(Array.isArray(data) ? data : data.results || [])
    } catch (err) {
      console.error('Failed to load queue:', err)
    } finally {
      setLoading(false)
    }
  }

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
      <h1 style={{ fontSize: '1.875rem', fontWeight: 'bold', marginBottom: '1.5rem' }}>Coda Attiva</h1>

      {loading ? (
        <div style={{ textAlign: 'center', paddingTop: '3rem' }}>Caricamento...</div>
      ) : (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '1rem' }}>
          {queue.map((ticket) => {
            const status = statusColors[ticket.status] || statusColors.registered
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
                </div>
              </div>
            )
          })}
        </div>
      )}
    </div>
  )
}
