import React, { useEffect, useState } from 'react'
import { getApiConfig, getJsonHeaders } from '../config'
import ChartArea from '../components/ChartArea'
import PageSectionHeader from '../components/PageSectionHeader'
import {
  EuiPanel,
  EuiStat,
  EuiFlexGroup,
  EuiFlexItem,
  EuiTitle,
  EuiSpacer,
  EuiText,
} from '@elastic/eui'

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

  if (!insights) return <EuiText><p>{t('stats.loading')}</p></EuiText>

  const kpis = insights.kpis || {}
  return (
    <div>
      <PageSectionHeader
        title={t('stats.title')}
        subtitle='Panoramica rapida sull’andamento operativo corrente e sulle capacità di molitura.'
      />

      <EuiSpacer size="l" />

      <EuiFlexGroup wrap gutterSize="m">
        <EuiFlexItem css={{ minWidth: 220 }}>
          <EuiPanel paddingSize="m" hasBorder>
            <EuiStat title={kpis.throughput_kg_per_hour_actual ?? '—'} description={t('stats.kpi_kg_hour_actual')} titleColor="primary" />
          </EuiPanel>
        </EuiFlexItem>
        <EuiFlexItem css={{ minWidth: 220 }}>
          <EuiPanel paddingSize="m" hasBorder>
            <EuiStat title={kpis.throughput_liters_per_hour_actual ?? '—'} description={t('stats.kpi_liters_hour_actual')} titleColor="accent" />
          </EuiPanel>
        </EuiFlexItem>
        <EuiFlexItem css={{ minWidth: 220 }}>
          <EuiPanel paddingSize="m" hasBorder>
            <EuiStat title={kpis.avg_milling_minutes_actual ?? '—'} description={t('stats.kpi_avg_milling_minutes')} titleColor="default" />
          </EuiPanel>
        </EuiFlexItem>
      </EuiFlexGroup>

      <EuiSpacer size="l" />

      <EuiPanel paddingSize="m" hasBorder>
        <EuiTitle size="s"><h3>Trend ultimi 14 giorni</h3></EuiTitle>
        <EuiSpacer size="m" />
        <EuiFlexGroup wrap gutterSize="l">
          <EuiFlexItem css={{ minWidth: 280 }}>
            <EuiText size="s"><strong>Kg pesati</strong></EuiText>
            <EuiSpacer size="xs" />
            <ChartArea data={insights.charts?.period_weights || []} dataKey='kg' labelKey='label' />
          </EuiFlexItem>
          <EuiFlexItem css={{ minWidth: 280 }}>
            <EuiText size="s"><strong>Kg moliti</strong></EuiText>
            <EuiSpacer size="xs" />
            <ChartArea data={insights.charts?.period_milling || []} dataKey='milling_kg' labelKey='label' />
          </EuiFlexItem>
          <EuiFlexItem css={{ minWidth: 280 }}>
            <EuiText size="s"><strong>Litri prodotti</strong></EuiText>
            <EuiSpacer size="xs" />
            <ChartArea data={insights.charts?.period_oil || []} dataKey='oil_liters' labelKey='label' />
          </EuiFlexItem>
        </EuiFlexGroup>
      </EuiPanel>

      <EuiSpacer size="m" />

      <EuiPanel paddingSize="m" hasBorder>
        <EuiTitle size="s"><h3>{t('stats.queue_predictions')}</h3></EuiTitle>
        <EuiSpacer size="m" />
        <EuiFlexGroup direction="column" gutterSize="s">
          <EuiFlexItem><EuiFlexGroup justifyContent="spaceBetween"><EuiFlexItem grow={false}>{t('stats.queued_now')}</EuiFlexItem><EuiFlexItem grow={false}><strong>{insights.queue_snapshot?.queued}</strong></EuiFlexItem></EuiFlexGroup></EuiFlexItem>
          <EuiFlexItem><EuiFlexGroup justifyContent="spaceBetween"><EuiFlexItem grow={false}>{t('stats.milling_now')}</EuiFlexItem><EuiFlexItem grow={false}><strong>{insights.queue_snapshot?.milling}</strong></EuiFlexItem></EuiFlexGroup></EuiFlexItem>
          <EuiFlexItem><EuiFlexGroup justifyContent="spaceBetween"><EuiFlexItem grow={false}>{t('stats.free_slots')}</EuiFlexItem><EuiFlexItem grow={false}><strong>{insights.queue_snapshot?.free_milling_slots}</strong></EuiFlexItem></EuiFlexGroup></EuiFlexItem>
        </EuiFlexGroup>
      </EuiPanel>
    </div>
  )
}
