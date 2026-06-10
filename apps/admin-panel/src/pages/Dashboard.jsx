import React, { useState, useEffect } from 'react'
import { getApiConfig } from '../config'

export default function Dashboard({ user }) {
  const [stats, setStats] = useState(null)
  const [loading, setLoading] = useState(true)

  useEffect(() => {
    const fetchStats = async () => {
      try {
        const config = getApiConfig()
        const [customersRes, weighingsRes, queueRes] = await Promise.all([
          fetch(`${config.api.base}/customers/?limit=1`, { credentials: 'include' }),
          fetch(`${config.api.base}/weighings/?limit=1`, { credentials: 'include' }),
          fetch(`${config.api.base}/queue-tickets/?status=queued&limit=1`, { credentials: 'include' }),
        ])

        const customers = customersRes.ok ? await customersRes.json() : {}
        const weighings = weighingsRes.ok ? await weighingsRes.json() : {}
        const queue = queueRes.ok ? await queueRes.json() : {}

        setStats({
          totalCustomers: customers.count || 0,
          totalWeighings: weighings.count || 0,
          queuedTickets: queue.count || 0,
        })
      } catch (err) {
        console.error('Failed to load stats:', err)
      } finally {
        setLoading(false)
      }
    }

    fetchStats()
  }, [])

  return (
    <div>
      <h1 style={{ fontSize: '1.875rem', fontWeight: 'bold', marginBottom: '1.5rem' }}>Dashboard</h1>
      <p style={{ color: '#4b5563', marginBottom: '2rem' }}>Benvenuto, {user?.first_name || user?.username}!</p>

      {loading ? (
        <div style={{ textAlign: 'center', paddingTop: '3rem' }}>Caricamento...</div>
      ) : (
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: '1rem' }}>
          <div style={{
            backgroundColor: '#eff6ff',
            padding: '1.5rem',
            borderRadius: '8px',
            border: '1px solid #bfdbfe',
          }}>
            <div style={{ fontSize: '2.25rem', fontWeight: 'bold', color: '#2563eb', marginBottom: '0.5rem' }}>
              {stats?.totalCustomers || 0}
            </div>
            <div style={{ color: '#4b5563' }}>Clienti registrati</div>
          </div>
          <div style={{
            backgroundColor: '#f0fdf4',
            padding: '1.5rem',
            borderRadius: '8px',
            border: '1px solid #bbf7d0',
          }}>
            <div style={{ fontSize: '2.25rem', fontWeight: 'bold', color: '#16a34a', marginBottom: '0.5rem' }}>
              {stats?.totalWeighings || 0}
            </div>
            <div style={{ color: '#4b5563' }}>Pesate totali</div>
          </div>
          <div style={{
            backgroundColor: '#fff7ed',
            padding: '1.5rem',
            borderRadius: '8px',
            border: '1px solid #fed7aa',
          }}>
            <div style={{ fontSize: '2.25rem', fontWeight: 'bold', color: '#ea580c', marginBottom: '0.5rem' }}>
              {stats?.queuedTickets || 0}
            </div>
            <div style={{ color: '#4b5563' }}>In coda</div>
          </div>
        </div>
      )}
    </div>
  )
}
