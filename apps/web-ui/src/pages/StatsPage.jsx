import { toNumber } from '../lib/format'
import React, { useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { AreaSeries, Axis, Chart, Settings } from '@elastic/charts'
import {
  EuiDescriptionList,
  EuiFlexGrid,
  EuiFlexItem,
  EuiPageTemplate,
  EuiPanel,
  EuiSkeletonRectangle,
  EuiSkeletonText,
  EuiSpacer,
  EuiStat,
  EuiTitle,
} from '@elastic/eui'
import { getApiConfig } from '../config'
import useChartBaseTheme from '../lib/useChartBaseTheme'

const TRENDS = [
  { id: 'period_weights', title: 'Kg pesati', yKey: 'kg' },
  { id: 'period_milling', title: 'Kg moliti', yKey: 'milling_kg' },
  { id: 'period_oil', title: 'Litri prodotti', yKey: 'oil_liters' },
]

export default function StatsPage() {
  const { t } = useTranslation()
  const [insights, setInsights] = useState(null)
  const config = getApiConfig()
  const chartBaseTheme = useChartBaseTheme()

  useEffect(() => {
    let mounted = true
    fetch(`${config.api.base}/operations/insights/`)
      .then((r) => r.json())
      .then((data) => { if (mounted) setInsights(data) })
      .catch(() => {})
    return () => { mounted = false }
  }, [])

  const loading = !insights
  const kpis = insights?.kpis || {}
  const snapshot = insights?.queue_snapshot || {}

  return (
    <>
      <EuiPageTemplate.Header
        pageTitle={t('stats.title')}
        description="Panoramica rapida sull’andamento operativo corrente e sulle capacità di molitura."
      />
      <EuiPageTemplate.Section>
        <EuiFlexGrid columns={3} gutterSize="m">
          <EuiFlexItem>
            <EuiPanel paddingSize="m" hasBorder>
              <EuiStat title={kpis.throughput_kg_per_hour_actual ?? '—'} description={t('stats.kpi_kg_hour_actual')} titleColor="primary" isLoading={loading} />
            </EuiPanel>
          </EuiFlexItem>
          <EuiFlexItem>
            <EuiPanel paddingSize="m" hasBorder>
              <EuiStat title={kpis.throughput_liters_per_hour_actual ?? '—'} description={t('stats.kpi_liters_hour_actual')} titleColor="accent" isLoading={loading} />
            </EuiPanel>
          </EuiFlexItem>
          <EuiFlexItem>
            <EuiPanel paddingSize="m" hasBorder>
              <EuiStat title={kpis.avg_milling_minutes_actual ?? '—'} description={t('stats.kpi_avg_milling_minutes')} titleColor="default" isLoading={loading} />
            </EuiPanel>
          </EuiFlexItem>
        </EuiFlexGrid>

        <EuiSpacer size="l" />

        <EuiTitle size="s"><h2>Trend ultimi 14 giorni</h2></EuiTitle>
        <EuiSpacer size="m" />
        <EuiFlexGrid columns={3} gutterSize="m">
          {TRENDS.map((trend, index) => (
            <EuiFlexItem key={trend.id}>
              <EuiPanel paddingSize="m" hasBorder>
                <EuiTitle size="xxs"><h3>{trend.title}</h3></EuiTitle>
                <EuiSpacer size="s" />
                <EuiSkeletonRectangle
                  isLoading={loading}
                  width="100%"
                  height={240}
                  borderRadius="m"
                  contentAriaLabel={index === 0 ? t('stats.loading') : trend.title}
                >
                  <Chart size={{ height: 240 }}>
                    <Settings baseTheme={chartBaseTheme} />
                    <AreaSeries
                      id={trend.id}
                      name={trend.title}
                      // the API sends decimal strings: numbers only for the chart
                      data={(insights?.charts?.[trend.id] || []).map((row) => ({ ...row, [trend.yKey]: toNumber(row[trend.yKey]) ?? 0 }))}
                      xAccessor="label"
                      yAccessors={[trend.yKey]}
                      xScaleType="ordinal"
                    />
                    <Axis id="x" position="bottom" />
                    <Axis id="y" position="left" ticks={4} />
                  </Chart>
                </EuiSkeletonRectangle>
              </EuiPanel>
            </EuiFlexItem>
          ))}
        </EuiFlexGrid>

        <EuiSpacer size="l" />

        <EuiPanel paddingSize="m" hasBorder>
          <EuiTitle size="s"><h2>{t('stats.queue_predictions')}</h2></EuiTitle>
          <EuiSpacer size="m" />
          <EuiSkeletonText lines={3} isLoading={loading}>
            <EuiDescriptionList
              type="column"
              compressed
              listItems={[
                { title: t('stats.queued_now'), description: String(snapshot.queued ?? '—') },
                { title: t('stats.milling_now'), description: String(snapshot.milling ?? '—') },
                { title: t('stats.free_slots'), description: String(snapshot.free_milling_slots ?? '—') },
              ]}
            />
          </EuiSkeletonText>
        </EuiPanel>
      </EuiPageTemplate.Section>
    </>
  )
}
