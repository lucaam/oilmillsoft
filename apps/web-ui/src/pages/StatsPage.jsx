import { useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Paper, SimpleGrid, Skeleton, Stack, Text, Title } from '@mantine/core'
import { AreaChart } from '@mantine/charts'
import { apiFetch, describeError } from '../lib/api'
import { formatKg, formatNumber, toNumber } from '../lib/format'
import { ErrorAlert, Figures, Page, StatTile, useTabParam } from '../ui'
import CampaignStatsTab from '../features/campaign-stats/CampaignStatsTab'

const TRENDS = [
  { id: 'period_weights', titleKey: 'stats.trend_weighed', yKey: 'kg', color: 'brand.5' },
  { id: 'period_milling', titleKey: 'stats.trend_milled', yKey: 'milling_kg', color: 'secondary.7' },
  { id: 'period_oil', titleKey: 'stats.trend_oil', yKey: 'oil_liters', color: 'highlight.8' },
]

// The points of a trend chart: the API sends the y values (kg, milling_kg, oil_liters) as
// numbers or as decimal strings ("499.750"); the chart needs numbers.
export function trendData(rows, yKey) {
  return (Array.isArray(rows) ? rows : []).map((row) => ({ ...row, [yKey]: toNumber(row?.[yKey]) ?? 0 }))
}

const TABS = ['operations', 'campaigns']
const TAB_SUBJECTS = { operations: 'cstats-tab-operations', campaigns: 'cstats-tab' }

// Two tabs: Operations (throughput, the last 14 days, the queue) and Campaigns.
export default function StatsPage() {
  const { t } = useTranslation()
  const [tab, setTab] = useTabParam(TABS)
  return (
    <Page
      title={t('nav.stats')}
      help="stats"
      description={tab === 'campaigns' ? t('campaign_stats.description') : t('stats.description')}
      tabs={TABS.map((id) => ({ value: id, label: t(`campaign_stats.tab.${id}`), 'data-test-subj': TAB_SUBJECTS[id] }))}
      tab={tab}
      onTabChange={setTab}
    >
      {tab === 'campaigns' ? <CampaignStatsTab /> : <OperationsTab />}
    </Page>
  )
}

function OperationsTab() {
  const { t } = useTranslation()
  const [insights, setInsights] = useState(null)
  const [error, setError] = useState('')

  useEffect(() => {
    let mounted = true
    apiFetch('/operations/insights/')
      .then((data) => { if (mounted) setInsights(data) })
      .catch((err) => { if (mounted) setError(describeError(err, t('stats.load_failed'))) })
    return () => { mounted = false }
  }, [t])

  const loading = !insights && !error
  const kpis = insights?.kpis || {}
  // numbers or decimal strings ("812.50") alike, in the user's language ("812,5")
  const kpiText = (value) => formatNumber(value, { maximumFractionDigits: 1 })
  const snapshot = insights?.queue_snapshot || {}
  // the expected throughput of the settings: 0 when nobody set it
  const expectedSet = [kpis.expected_kg_per_hour, kpis.expected_kg_per_day].some((value) => (toNumber(value) ?? 0) > 0)
  // the average of the millings measured (null without any), and the queue's estimate, which the
  // settings give until enough millings are measured
  const millingMeasured = kpis.measured_counts?.milling ?? 0
  const millingConfigured = kpis.estimates_source?.milling === 'configured'

  return (
    <Stack gap="lg">
      <ErrorAlert error={error} data-test-subj="stats-error" />
      <SimpleGrid cols={{ base: 1, sm: 3 }}>
        <StatTile title={t('stats.kpi_kg_hour_actual')} value={kpiText(kpis.throughput_kg_per_hour_actual)} loading={loading}>
          {insights && (
            <Text size="xs" c="dimmed" data-test-subj="stats-expected-throughput">
              {expectedSet
                ? t('stats.expected_throughput', { hour: formatKg(kpis.expected_kg_per_hour, 0), day: formatKg(kpis.expected_kg_per_day, 0) })
                : t('stats.expected_unset')}
            </Text>
          )}
        </StatTile>
        <StatTile title={t('stats.kpi_liters_hour_actual')} value={kpiText(kpis.throughput_liters_per_hour_actual)} loading={loading} />
        <StatTile
          title={t('stats.kpi_avg_milling_minutes')}
          value={kpiText(kpis.avg_milling_minutes_actual)}
          loading={loading}
          testSubj="stats-avg-milling"
        >
          {insights && kpis.avg_milling_minutes_actual != null && millingMeasured > 0 && (
            <Text size="xs" c="dimmed" data-test-subj="stats-avg-milling-count">{t('stats.milling_measured', { count: millingMeasured })}</Text>
          )}
          {insights && millingConfigured && (
            <Text size="xs" c="dimmed" data-test-subj="stats-avg-milling-source">
              {t('stats.milling_from_settings', { minutes: kpiText(kpis.avg_milling_minutes) })}
            </Text>
          )}
        </StatTile>
      </SimpleGrid>

      <Title order={2} size="h4">{t('stats.trends_title')}</Title>
      <SimpleGrid cols={{ base: 1, md: 3 }}>
        {TRENDS.map((trend, index) => (
          <Paper key={trend.id} withBorder p="md">
            <Title order={3} size="h6" mb="sm">{t(trend.titleKey)}</Title>
            {loading ? (
              <Skeleton h={240} aria-label={index === 0 ? t('stats.loading') : t(trend.titleKey)} />
            ) : (
              <AreaChart
                h={240}
                data={trendData(insights?.charts?.[trend.id], trend.yKey)}
                dataKey="label"
                series={[{ name: trend.yKey, label: t(trend.titleKey), color: trend.color }]}
                valueFormatter={(value) => formatNumber(value, { maximumFractionDigits: 0 })}
                withDots={false}
                tickLine="y"
              />
            )}
          </Paper>
        ))}
      </SimpleGrid>

      <Paper withBorder p="md">
        <Title order={2} size="h4" mb="sm">{t('stats.queue_predictions')}</Title>
        {loading ? <Skeleton h={40} /> : (
          <Figures
            items={[
              { title: t('stats.queued_now'), description: String(snapshot.queued ?? '—') },
              { title: t('stats.milling_now'), description: String(snapshot.milling ?? '—') },
              { title: t('stats.free_slots'), description: String(snapshot.free_milling_slots ?? '—') },
            ]}
          />
        )}
      </Paper>
    </Stack>
  )
}
