import { formatNumber, toNumber } from '../lib/format'
import { useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { AreaSeries, Axis, Chart, Settings } from '@elastic/charts'
import {
  EuiCallOut,
  EuiDescriptionList,
  EuiFlexGrid,
  EuiFlexItem,
  EuiPageTemplate,
  EuiPanel,
  EuiSkeletonRectangle,
  EuiSkeletonText,
  EuiSpacer,
  EuiStat,
  EuiTab,
  EuiTabs,
  EuiTitle,
} from '@elastic/eui'
import { apiFetch, describeError } from '../lib/api'
import useChartBaseTheme from '../lib/useChartBaseTheme'
import CampaignStatsTab from '../features/campaign-stats/CampaignStatsTab'

const TRENDS = [
  { id: 'period_weights', titleKey: 'stats.trend_weighed', yKey: 'kg' },
  { id: 'period_milling', titleKey: 'stats.trend_milled', yKey: 'milling_kg' },
  { id: 'period_oil', titleKey: 'stats.trend_oil', yKey: 'oil_liters' },
]

// The points of a trend chart: the API sends the y values (kg, milling_kg, oil_liters) as
// numbers or as decimal strings ("499.750"); the chart needs numbers.
export function trendData(rows, yKey) {
  return (Array.isArray(rows) ? rows : []).map((row) => ({ ...row, [yKey]: toNumber(row?.[yKey]) ?? 0 }))
}

const TABS = ['operations', 'campaigns']

// Two tabs: "Operations" (throughput, last 14 days, queue) and "Campaigns" (F7, WP-STAT).
export default function StatsPage() {
  const { t } = useTranslation()
  const [tab, setTab] = useState('operations')
  return (
    <>
      <EuiPageTemplate.Header
        pageTitle={t('campaign_stats.page_title')}
        description={tab === 'campaigns' ? t('campaign_stats.description') : t('stats.description')}
      >
        <EuiTabs size="m" bottomBorder={false}>
          {TABS.map((id) => (
            <EuiTab
              key={id}
              isSelected={tab === id}
              onClick={() => setTab(id)}
              data-test-subj={id === 'campaigns' ? 'cstats-tab' : 'cstats-tab-operations'}
            >
              {t(`campaign_stats.tab.${id}`)}
            </EuiTab>
          ))}
        </EuiTabs>
      </EuiPageTemplate.Header>
      <EuiPageTemplate.Section>
        {tab === 'campaigns' ? <CampaignStatsTab /> : <OperationsTab />}
      </EuiPageTemplate.Section>
    </>
  )
}

function OperationsTab() {
  const { t } = useTranslation()
  const [insights, setInsights] = useState(null)
  const [error, setError] = useState('')
  const chartBaseTheme = useChartBaseTheme()

  useEffect(() => {
    let mounted = true
    apiFetch('/operations/insights/')
      .then((data) => { if (mounted) setInsights(data) })
      // a failure used to leave the page on its loading skeletons forever
      .catch((err) => { if (mounted) setError(describeError(err, t('stats.load_failed'))) })
    return () => { mounted = false }
  }, [t])

  const loading = !insights && !error
  const kpis = insights?.kpis || {}
  // numbers or decimal strings ("812.50") alike, in the user's language ("812,5")
  const kpiText = (value) => formatNumber(value, { maximumFractionDigits: 1 })
  const snapshot = insights?.queue_snapshot || {}

  return (
    <>
      {error && (
        <>
          <EuiCallOut color="danger" iconType="error" title={error} data-test-subj="stats-error" />
          <EuiSpacer size="m" />
        </>
      )}
      <EuiFlexGrid columns={3} gutterSize="m">
        <EuiFlexItem>
          <EuiPanel paddingSize="m" hasBorder>
            <EuiStat title={kpiText(kpis.throughput_kg_per_hour_actual)} description={t('stats.kpi_kg_hour_actual')} titleColor="primary" isLoading={loading} />
          </EuiPanel>
        </EuiFlexItem>
        <EuiFlexItem>
          <EuiPanel paddingSize="m" hasBorder>
            <EuiStat title={kpiText(kpis.throughput_liters_per_hour_actual)} description={t('stats.kpi_liters_hour_actual')} titleColor="accent" isLoading={loading} />
          </EuiPanel>
        </EuiFlexItem>
        <EuiFlexItem>
          <EuiPanel paddingSize="m" hasBorder>
            <EuiStat title={kpiText(kpis.avg_milling_minutes_actual)} description={t('stats.kpi_avg_milling_minutes')} titleColor="default" isLoading={loading} />
          </EuiPanel>
        </EuiFlexItem>
      </EuiFlexGrid>

      <EuiSpacer size="l" />

      <EuiTitle size="s"><h2>{t('stats.trends_title')}</h2></EuiTitle>
      <EuiSpacer size="m" />
      <EuiFlexGrid columns={3} gutterSize="m">
        {TRENDS.map((trend, index) => (
          <EuiFlexItem key={trend.id}>
            <EuiPanel paddingSize="m" hasBorder>
              <EuiTitle size="xxs"><h3>{t(trend.titleKey)}</h3></EuiTitle>
              <EuiSpacer size="s" />
              <EuiSkeletonRectangle
                isLoading={loading}
                width="100%"
                height={240}
                borderRadius="m"
                contentAriaLabel={index === 0 ? t('stats.loading') : t(trend.titleKey)}
              >
                <Chart size={{ height: 240 }}>
                  <Settings baseTheme={chartBaseTheme} />
                  <AreaSeries
                    id={trend.id}
                    name={t(trend.titleKey)}
                    // the API sends decimal strings: numbers only for the chart
                    data={trendData(insights?.charts?.[trend.id], trend.yKey)}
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
    </>
  )
}
