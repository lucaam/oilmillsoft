import React, { useEffect, useState } from 'react'
import { getApiConfig, getJsonHeaders } from '../config'
import ChartArea from '../components/ChartArea'
import PageSectionHeader from '../components/PageSectionHeader'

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
      <PageSectionHeader
        title={t('stats.title')}
        subtitle='Panoramica rapida sull’andamento operativo corrente e sulle capacità di molitura.'
      />
      <div className='ui-stat-grid'>
        <div className='ui-stat-card'>
          <div className='ui-stat-label'>{t('stats.kpi_kg_hour_actual')}</div>
          <div className='ui-stat-value'>{kpis.throughput_kg_per_hour_actual ?? '—'}</div>
        </div>
        <div className='ui-stat-card'>
          <div className='ui-stat-label'>{t('stats.kpi_liters_hour_actual')}</div>
          <div className='ui-stat-value'>{kpis.throughput_liters_per_hour_actual ?? '—'}</div>
        </div>
        <div className='ui-stat-card'>
          <div className='ui-stat-label'>{t('stats.kpi_avg_milling_minutes')}</div>
          <div className='ui-stat-value'>{kpis.avg_milling_minutes_actual ?? '—'}</div>
        </div>
      </div>

      <section className='ui-card' style={{ marginTop: '1.25rem' }}>
        <h3 className='ui-section-title' style={{ marginBottom: '0.75rem' }}>Trend ultimi 14 giorni</h3>
        <div style={{ display: 'grid', gap: '1.25rem', gridTemplateColumns: 'repeat(auto-fit, minmax(280px, 1fr))' }}>
          <div>
            <div style={{ fontWeight: 700, marginBottom: '0.35rem' }}>Kg pesati</div>
            <ChartArea data={insights.charts?.period_weights || []} dataKey='kg' labelKey='label' />
          </div>
          <div>
            <div style={{ fontWeight: 700, marginBottom: '0.35rem' }}>Kg moliti</div>
            <ChartArea data={insights.charts?.period_milling || []} dataKey='milling_kg' labelKey='label' />
          </div>
          <div>
            <div style={{ fontWeight: 700, marginBottom: '0.35rem' }}>Litri prodotti</div>
            <ChartArea data={insights.charts?.period_oil || []} dataKey='oil_liters' labelKey='label' />
          </div>
        </div>
      </section>

      <section className='ui-card' style={{ marginTop: '1rem' }}>
        <h3 className='ui-section-title' style={{ marginBottom: '0.75rem' }}>{t('stats.queue_predictions')}</h3>
        <div className='ui-list-compact'>
          <div className='ui-list-row'><span>{t('stats.queued_now')}</span><strong>{insights.queue_snapshot?.queued}</strong></div>
          <div className='ui-list-row'><span>{t('stats.milling_now')}</span><strong>{insights.queue_snapshot?.milling}</strong></div>
          <div className='ui-list-row'><span>{t('stats.free_slots')}</span><strong>{insights.queue_snapshot?.free_milling_slots}</strong></div>
        </div>
      </section>
    </div>
  )
}
