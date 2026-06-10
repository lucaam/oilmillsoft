import React, { useEffect, useState } from 'react'
import { getApiConfig } from '../config'

function MetricCard({ title, value, accent, subtitle }) {
  return (
    <div style={{ backgroundColor: 'white', borderRadius: '18px', padding: '1.25rem', border: `1px solid ${accent}33`, boxShadow: '0 12px 30px rgba(15, 23, 42, 0.06)' }}>
      <div style={{ fontSize: '0.8rem', textTransform: 'uppercase', letterSpacing: '0.08em', color: '#6b7280', marginBottom: '0.5rem' }}>{title}</div>
      <div style={{ fontSize: '2rem', fontWeight: '700', color: accent }}>{value}</div>
      {subtitle ? <div style={{ marginTop: '0.35rem', color: '#4b5563', fontSize: '0.95rem' }}>{subtitle}</div> : null}
    </div>
  )
}

function BarsChart({ items }) {
  const maxValue = Math.max(...items.map((item) => item.kg), 1)

  return (
    <div style={{ display: 'flex', gap: '0.75rem', alignItems: 'flex-end', minHeight: '220px' }}>
      {items.map((item) => (
        <div key={item.date} style={{ flex: 1, display: 'flex', flexDirection: 'column', alignItems: 'center', gap: '0.5rem' }}>
          <div style={{ fontSize: '0.75rem', color: '#4b5563' }}>{item.kg.toFixed(0)} kg</div>
          <div style={{ width: '100%', display: 'flex', alignItems: 'flex-end', minHeight: '160px' }}>
            <div style={{ width: '100%', height: `${Math.max((item.kg / maxValue) * 160, 8)}px`, borderRadius: '14px 14px 6px 6px', background: 'linear-gradient(180deg, #14532d 0%, #4d7c0f 100%)', boxShadow: '0 10px 24px rgba(20, 83, 45, 0.18)' }} />
          </div>
          <div style={{ fontSize: '0.8rem', color: '#6b7280' }}>{item.label}</div>
        </div>
      ))}
    </div>
  )
}

function HorizontalBars({ items }) {
  const maxValue = Math.max(...items.map((item) => item.count), 1)

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '0.85rem' }}>
      {items.map((item) => (
        <div key={item.status}>
          <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: '0.35rem', fontSize: '0.9rem' }}>
            <span style={{ color: '#374151' }}>{item.label}</span>
            <strong>{item.count}</strong>
          </div>
          <div style={{ height: '12px', backgroundColor: '#e5e7eb', borderRadius: '999px', overflow: 'hidden' }}>
            <div style={{ width: `${(item.count / maxValue) * 100}%`, height: '100%', background: 'linear-gradient(90deg, #fb923c 0%, #f97316 100%)' }} />
          </div>
        </div>
      ))}
    </div>
  )
}

function TankChart({ items }) {
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '1rem' }}>
      {items.map((item) => (
        <div key={item.code} style={{ display: 'grid', gridTemplateColumns: '120px 1fr 72px', gap: '1rem', alignItems: 'center' }}>
          <div>
            <div style={{ fontWeight: '600' }}>{item.code}</div>
            <div style={{ fontSize: '0.85rem', color: '#6b7280' }}>{item.tank}</div>
          </div>
          <div style={{ height: '18px', backgroundColor: '#e5e7eb', borderRadius: '999px', overflow: 'hidden' }}>
            <div style={{ width: `${Math.min(item.fill_percentage, 100)}%`, height: '100%', background: 'linear-gradient(90deg, #0ea5e9 0%, #2563eb 100%)' }} />
          </div>
          <div style={{ textAlign: 'right', fontSize: '0.85rem', color: '#374151' }}>{item.liters.toFixed(0)} L</div>
        </div>
      ))}
    </div>
  )
}

export default function Dashboard({ user }) {
  const [stats, setStats] = useState(null)
  const [loading, setLoading] = useState(true)

  useEffect(() => {
    const fetchStats = async () => {
      try {
        const config = getApiConfig()
        const response = await fetch(`${config.api.base}/dashboard/summary/`, { credentials: 'include' })
        const data = response.ok ? await response.json() : null
        setStats(data)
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
      <div style={{ marginBottom: '2rem' }}>
        <h1 style={{ fontSize: '2.2rem', fontWeight: '800', marginBottom: '0.75rem', color: '#111827' }}>Dashboard Operativa</h1>
        <p style={{ color: '#4b5563' }}>Benvenuto, {user?.first_name || user?.username}. Qui trovi coda, produzione, stoccaggio e andamento settimanale.</p>
      </div>

      {loading ? (
        <div style={{ textAlign: 'center', paddingTop: '3rem' }}>Caricamento...</div>
      ) : (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '1.5rem' }}>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))', gap: '1rem' }}>
            <MetricCard title="Clienti" value={stats?.totals?.customers || 0} accent="#2563eb" />
            <MetricCard title="Pesate" value={stats?.totals?.weighings || 0} accent="#16a34a" />
            <MetricCard title="In coda" value={stats?.totals?.queued_tickets || 0} accent="#ea580c" />
            <MetricCard title="Olive oggi" value={`${(stats?.totals?.olive_kg_today || 0).toFixed(0)} kg`} accent="#14532d" />
            <MetricCard title="Olio prodotto" value={`${(stats?.totals?.oil_liters_total || 0).toFixed(1)} L`} accent="#0f766e" />
            <MetricCard title="Olio in botte" value={`${(stats?.totals?.oil_in_tanks_total || 0).toFixed(1)} L`} accent="#1d4ed8" subtitle={`${stats?.totals?.active_tanks || 0} botti attive`} />
          </div>

          <div style={{ display: 'grid', gridTemplateColumns: '1.4fr 1fr', gap: '1rem' }}>
            <section style={{ background: 'white', borderRadius: '20px', padding: '1.5rem', boxShadow: '0 12px 30px rgba(15, 23, 42, 0.06)' }}>
              <h2 style={{ fontSize: '1.2rem', fontWeight: '700', marginBottom: '1rem' }}>Andamento pesate ultimi 7 giorni</h2>
              <BarsChart items={stats?.charts?.daily_weights || []} />
            </section>

            <section style={{ background: 'white', borderRadius: '20px', padding: '1.5rem', boxShadow: '0 12px 30px rgba(15, 23, 42, 0.06)' }}>
              <h2 style={{ fontSize: '1.2rem', fontWeight: '700', marginBottom: '1rem' }}>Coda per stato</h2>
              <HorizontalBars items={stats?.charts?.queue_by_status || []} />
            </section>
          </div>

          <section style={{ background: 'white', borderRadius: '20px', padding: '1.5rem', boxShadow: '0 12px 30px rgba(15, 23, 42, 0.06)' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: '1rem', alignItems: 'center' }}>
              <div>
                <h2 style={{ fontSize: '1.2rem', fontWeight: '700', marginBottom: '0.2rem' }}>Riempimento botti</h2>
                <p style={{ color: '#6b7280', fontSize: '0.9rem' }}>Capienza e contenuto attuale delle botti di stoccaggio.</p>
              </div>
              <div style={{ color: '#374151', fontWeight: '600' }}>{stats?.totals?.storage_tanks || 0} botti</div>
            </div>
            <TankChart items={stats?.charts?.oil_by_tank || []} />
          </section>
        </div>
      )}
    </div>
  )
}
