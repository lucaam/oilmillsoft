import React, { useEffect, useState } from 'react'
import { getApiConfig, getJsonHeaders } from '../config'
import ChartArea from '../components/ChartArea'

import { useTranslation } from 'react-i18next';


export default function StatsPage() {
  const { t } = useTranslation()
  const [insights, setInsights] = useState(null)
  const config = getApiConfig()

  useEffect(() => {
    let mounted = true
    fetch(`${config.api.base}/operations/insights/`)
      .then(r => r.json())
      .then(data => { if (mounted) setInsights(data) })
      .catch(() => {})
    return () => { mounted = false }
  }, [])

  if (!insights) return <div>{t('stats.loading')}</div>

  const kpis = insights.kpis || {}
  return (
    <div>
      <h2>{t('stats.title')}</h2>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: '1rem' }}>
        <div style={{ padding: '1rem', background: 'var(--surface-panel)', borderRadius: 8 }}>
          <div style={{ color: 'var(--text-secondary)' }}>{t('stats.kpi_kg_hour_actual')}</div>
          <div style={{ fontSize: '1.5rem', fontWeight: 700 }}>{kpis.throughput_kg_per_hour_actual ?? '—'}</div>
        </div>
        <div style={{ padding: '1rem', background: 'var(--surface-panel)', borderRadius: 8 }}>
          <div style={{ color: 'var(--text-secondary)' }}>{t('stats.kpi_liters_hour_actual')}</div>
          <div style={{ fontSize: '1.5rem', fontWeight: 700 }}>{kpis.throughput_liters_per_hour_actual ?? '—'}</div>
        </div>
        <div style={{ padding: '1rem', background: 'var(--surface-panel)', borderRadius: 8 }}>
          <div style={{ color: 'var(--text-secondary)' }}>{t('stats.kpi_avg_milling_minutes')}</div>
          <div style={{ fontSize: '1.5rem', fontWeight: 700 }}>{kpis.avg_milling_minutes_actual ?? '—'}</div>
        </div>
      </div>

      <h3 style={{ marginTop: '1.25rem' }}>{t('stats.recent_weighings_trend')}</h3>
      <div style={{ padding: '1rem', background: 'var(--surface-panel)', borderRadius: 8 }}>
        <ChartArea data={insights.charts?.period_weights || []} dataKey="kg" labelKey="label" />
      </div>

      <h3 style={{ marginTop: '1rem' }}>{t('stats.queue_predictions')}</h3>
      <div style={{ padding: '1rem', background: 'var(--surface-panel)', borderRadius: 8 }}>
        <div>{t('stats.queued_now')}: {insights.queue_snapshot?.queued}</div>
        <div>{t('stats.milling_now')}: {insights.queue_snapshot?.milling}</div>
        <div>{t('stats.free_slots')}: {insights.queue_snapshot?.free_milling_slots}</div>
      </div>
    </div>
  )
}
