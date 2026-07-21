import React, { useEffect, useState } from 'react'
import { getApiConfig } from '../config'
import { useTranslation } from 'react-i18next'

const PERIODS = [
  { key: 'day',   labelKey: 'dashboard.period_day' },
  { key: 'week',  labelKey: 'dashboard.period_week' },
  { key: 'month', labelKey: 'dashboard.period_month' },
]

function MetricCard({ title, value, accent, subtitle }) {
  return (
    <div style={{ backgroundColor: 'var(--surface-panel)', borderRadius: '18px', padding: '1.25rem', border: '1px solid var(--border-soft)', boxShadow: 'var(--shadow)' }}>
      <div style={{ fontSize: '0.8rem', textTransform: 'uppercase', letterSpacing: '0.08em', color: 'var(--text-secondary)', marginBottom: '0.5rem' }}>{title}</div>
      <div style={{ fontSize: '2rem', fontWeight: '700', color: accent }}>{value}</div>
      {subtitle ? <div style={{ marginTop: '0.35rem', color: 'var(--text-secondary)', fontSize: '0.95rem' }}>{subtitle}</div> : null}
    </div>
  )
}

function BarsChart({ items }) {
  const maxValue = Math.max(...items.map((item) => item.kg), 1)

  return (
    <div style={{ display: 'flex', gap: '0.75rem', alignItems: 'flex-end', minHeight: '220px' }}>
      {items.map((item) => (
        <div key={item.date} style={{ flex: 1, display: 'flex', flexDirection: 'column', alignItems: 'center', gap: '0.5rem' }}>
          <div style={{ fontSize: '0.75rem', color: 'var(--text-secondary)' }}>{item.kg.toFixed(0)} kg</div>
          <div style={{ width: '100%', display: 'flex', alignItems: 'flex-end', minHeight: '160px' }}>
            <div style={{ width: '100%', height: `${Math.max((item.kg / maxValue) * 160, 8)}px`, borderRadius: '14px 14px 6px 6px', background: 'linear-gradient(180deg, var(--color-terracotta) 0%, var(--color-marrone) 100%)', boxShadow: '0 10px 24px rgba(54, 37, 24, 0.22)' }} />
          </div>
          <div style={{ fontSize: '0.8rem', color: 'var(--text-secondary)' }}>{item.label}</div>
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
            <span style={{ color: 'var(--text-primary)' }}>{item.label}</span>
            <strong>{item.count}</strong>
          </div>
          <div style={{ height: '12px', backgroundColor: '#ead7b4', borderRadius: '999px', overflow: 'hidden' }}>
            <div style={{ width: `${(item.count / maxValue) * 100}%`, height: '100%', background: 'linear-gradient(90deg, var(--color-pesca) 0%, var(--color-terracotta) 100%)' }} />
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
            <div style={{ fontSize: '0.85rem', color: 'var(--text-secondary)' }}>{item.tank}</div>
          </div>
          <div style={{ height: '18px', backgroundColor: '#ead7b4', borderRadius: '999px', overflow: 'hidden' }}>
            <div style={{ width: `${Math.min(item.fill_percentage, 100)}%`, height: '100%', background: 'linear-gradient(90deg, var(--color-verde-oliva) 0%, var(--color-terracotta) 100%)' }} />
          </div>
          <div style={{ textAlign: 'right', fontSize: '0.85rem', color: 'var(--text-primary)' }}>{item.liters.toFixed(0)} L</div>
        </div>
      ))}
    </div>
  )
}

export default function Dashboard({ user }) {
  const [stats, setStats]   = useState(null)
  const [loading, setLoading] = useState(true)
  const [period, setPeriod] = useState('week')
  const { t, i18n } = useTranslation()

  useEffect(() => {
    const fetchStats = async () => {
      setLoading(true)
      try {
        const config = getApiConfig()
        const response = await fetch(`${config.api.base}/dashboard/summary/?period=${period}`, { credentials: 'include' })
        const data = response.ok ? await response.json() : null
        setStats(data)
      } catch (err) {
        console.error('Failed to load stats:', err)
      } finally {
        setLoading(false)
      }
    }
    fetchStats()
  }, [period])

  return (
    <div>
      <div style={{ marginBottom: '2rem' }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', flexWrap: 'wrap', gap: '1rem' }}>
          <div>
            <h1 style={{ fontSize: '2.2rem', fontWeight: '800', marginBottom: '0.75rem', color: 'var(--color-marrone)' }}>{t('dashboard.title')}</h1>
            <p style={{ color: 'var(--text-secondary)' }}>{t('dashboard.welcome', { name: user?.first_name || user?.username })}</p>
          </div>
          <div style={{ display: 'flex', gap: '0.5rem', backgroundColor: 'var(--surface-panel)', borderRadius: '999px', padding: '0.3rem', border: '1px solid var(--border-soft)' }}>
            {PERIODS.map((p) => (
              <button key={p.key} onClick={() => setPeriod(p.key)}
                style={{
                  padding: '0.4rem 0.9rem', borderRadius: '999px', border: 'none',
                  cursor: 'pointer', fontWeight: period === p.key ? 700 : 500,
                  backgroundColor: period === p.key ? 'var(--color-terracotta)' : 'transparent',
                  color: period === p.key ? '#fff' : 'var(--text-secondary)',
                  fontSize: '0.88rem', transition: 'all 0.15s',
                }}>
                {t(p.labelKey)}
              </button>
            ))}
          </div>
        </div>
      </div>

      {loading ? (
        <div style={{ textAlign: 'center', paddingTop: '3rem' }}>{t('loading')}</div>
      ) : (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '1.5rem' }}>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))', gap: '1rem' }}>
            <MetricCard title={t('dashboard.metrics.customers')} value={stats?.totals?.customers || 0} accent="var(--color-terracotta)" />
            <MetricCard title={t('dashboard.metrics.weighings')} value={stats?.totals?.weighings || 0} accent="var(--color-verde-oliva)" />
            <MetricCard title={t('dashboard.metrics.queued')} value={stats?.totals?.queued_tickets || 0} accent="var(--color-marrone)" />
            <MetricCard title={t('dashboard.metrics.olive_today')} value={`${(stats?.totals?.olive_kg_today || 0).toFixed(0)} kg`} accent="var(--color-terracotta)" />
            <MetricCard title={t('dashboard.metrics.oil_produced')} value={`${(stats?.totals?.oil_liters_total || 0).toFixed(1)} L`} accent="var(--color-verde-oliva)" />
            <MetricCard title={t('dashboard.metrics.oil_in_tanks')} value={`${(stats?.totals?.oil_in_tanks_total || 0).toFixed(1)} L`} accent="var(--color-marrone)" subtitle={t('dashboard.metrics.active_tanks', { count: stats?.totals?.active_tanks || 0 })} />
          </div>

          <div style={{ display: 'grid', gridTemplateColumns: '1.4fr 1fr', gap: '1rem' }}>
            <section style={{ background: 'var(--surface-panel)', borderRadius: '20px', padding: '1.5rem', boxShadow: 'var(--shadow)' }}>
              <h2 style={{ fontSize: '1.2rem', fontWeight: '700', marginBottom: '0.35rem' }}>
                {period === 'day' ? t('dashboard.weights_heading_day') : period === 'month' ? t('dashboard.weights_heading_month') : t('dashboard.weights_heading_week')}
              </h2>
              {stats?.period_stats && (
                <div style={{ display: 'flex', gap: '1.5rem', marginBottom: '1rem', fontSize: '0.88rem', color: 'var(--text-secondary)' }}>
                  <span>{t('dashboard.stats_total')}: <strong style={{ color: 'var(--text-primary)' }}>{stats.period_stats.total_kg.toFixed(0)} kg</strong></span>
                  <span>{t('dashboard.stats_max')}: <strong style={{ color: 'var(--text-primary)' }}>{stats.period_stats.max_kg.toFixed(0)} kg</strong></span>
                  <span>{t('dashboard.stats_min')}: <strong style={{ color: 'var(--text-primary)' }}>{stats.period_stats.min_kg.toFixed(0)} kg</strong></span>
                  <span>{t('dashboard.stats_count')}: <strong style={{ color: 'var(--text-primary)' }}>{stats.period_stats.count}</strong></span>
                </div>
              )}
              <BarsChart items={stats?.charts?.period_weights || []} />
            </section>

            <section style={{ background: 'var(--surface-panel)', borderRadius: '20px', padding: '1.5rem', boxShadow: 'var(--shadow)' }}>
              <h2 style={{ fontSize: '1.2rem', fontWeight: '700', marginBottom: '1rem' }}>{t('dashboard.queue_by_status')}</h2>
              <HorizontalBars items={stats?.charts?.queue_by_status || []} />
            </section>
          </div>

          <section className="panel-table compact" style={{ background: 'var(--surface-panel)', borderRadius: '20px', padding: '1.5rem', boxShadow: 'var(--shadow)' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: '1rem', alignItems: 'center' }}>
              <div>
                <h2 style={{ fontSize: '1.2rem', fontWeight: '700', marginBottom: '0.2rem' }}>{t('dashboard.tanks_fill')}</h2>
                <p style={{ color: 'var(--text-secondary)', fontSize: '0.9rem' }}>{t('dashboard.tanks_desc')}</p>
              </div>
              <div style={{ color: 'var(--text-primary)', fontWeight: '600' }}>{t('dashboard.storage_tanks', { count: stats?.totals?.storage_tanks || 0 })}</div>
            </div>
            <TankChart items={stats?.charts?.oil_by_tank || []} />
          </section>

          <section style={{ background: 'var(--surface-panel)', borderRadius: '20px', padding: '1.5rem', boxShadow: 'var(--shadow)' }}>
            <h2 style={{ fontSize: '1.2rem', fontWeight: '700', marginBottom: '0.35rem' }}>{t('dashboard.prediction_title')}</h2>
            <p style={{ color: 'var(--text-secondary)', marginBottom: '1rem' }}>
              {t('dashboard.prediction_desc')}
            </p>

            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(190px, 1fr))', gap: '0.75rem', marginBottom: '1rem' }}>
              <MetricCard title={t('dashboard.prediction_metrics.weighing_to_queue')} value={`${(stats?.operations?.kpis?.avg_weighing_to_queue_minutes || 0).toFixed(1)} min`} accent="var(--color-terracotta)" />
              <MetricCard title={t('dashboard.prediction_metrics.queue_to_milling')} value={`${(stats?.operations?.kpis?.avg_queue_to_milling_minutes || 0).toFixed(1)} min`} accent="var(--color-marrone)" />
              <MetricCard title={t('dashboard.prediction_metrics.milling_duration')} value={`${(stats?.operations?.kpis?.avg_milling_minutes || 0).toFixed(1)} min`} accent="var(--color-verde-oliva)" />
              <MetricCard title={t('dashboard.prediction_metrics.total_cycle')} value={`${(stats?.operations?.kpis?.avg_total_cycle_minutes || 0).toFixed(1)} min`} accent="var(--color-terracotta)" />
              <MetricCard title={t('dashboard.prediction_metrics.avg_throughput')} value={`${(stats?.operations?.kpis?.throughput_liters_per_hour || 0).toFixed(2)} L/h`} accent="var(--color-marrone)" />
            </div>

            <div style={{ marginBottom: '0.75rem', color: 'var(--text-primary)', fontWeight: 600 }}>
              {t('dashboard.next_start', { minutes: (stats?.operations?.queue_snapshot?.predicted_next_start_in_minutes || 0).toFixed(1) })}
            </div>

            <div className="panel-body" style={{ overflowX: 'auto', padding: 0 }}>
              <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '0.92rem' }}>
                <thead>
                  <tr style={{ textAlign: 'left', borderBottom: '1px solid var(--border-soft)' }}>
                    <th style={{ padding: '0.5rem' }}>{t('dashboard.table.queue')}</th>
                    <th style={{ padding: '0.5rem' }}>{t('dashboard.table.customer')}</th>
                    <th style={{ padding: '0.5rem' }}>{t('dashboard.table.estimated_wait')}</th>
                    <th style={{ padding: '0.5rem' }}>{t('dashboard.table.estimated_start')}</th>
                    <th style={{ padding: '0.5rem' }}>{t('dashboard.table.estimated_end')}</th>
                  </tr>
                </thead>
                <tbody>
                  {(stats?.operations?.predictions || []).slice(0, 8).map((item) => (
                    <tr key={item.ticket_id} style={{ borderBottom: '1px solid #ead7b4' }}>
                      <td style={{ padding: '0.5rem' }}>#{item.queue_number}</td>
                      <td style={{ padding: '0.5rem' }}>{item.customer_name}</td>
                      <td style={{ padding: '0.5rem' }}>{item.estimated_wait_minutes.toFixed(1)} min</td>
                      <td style={{ padding: '0.5rem' }}>{new Date(item.estimated_start_at).toLocaleString(i18n.language === 'it' ? 'it-IT' : 'en-US')}</td>
                      <td style={{ padding: '0.5rem' }}>{new Date(item.estimated_end_at).toLocaleString(i18n.language === 'it' ? 'it-IT' : 'en-US')}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>
        </div>
      )}
    </div>
  )
}
