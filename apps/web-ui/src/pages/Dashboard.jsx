import { toNumber } from '../lib/format'
import React, { useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Axis, BarSeries, Chart, Settings } from '@elastic/charts'
import {
  EuiBasicTable,
  EuiButtonGroup,
  EuiDescriptionList,
  EuiFlexGrid,
  EuiHealth,
  EuiFlexGroup,
  EuiFlexItem,
  EuiPageTemplate,
  EuiPanel,
  EuiProgress,
  EuiSkeletonRectangle,
  EuiSkeletonText,
  EuiSpacer,
  EuiStat,
  EuiText,
  EuiTitle,
} from '@elastic/eui'
import { getApiConfig } from '../config'
import { skeletonTable } from '../components/DataTable'
import useChartBaseTheme from '../lib/useChartBaseTheme'

const PERIODS = [
  { key: 'day', labelKey: 'dashboard.period_day' },
  { key: 'week', labelKey: 'dashboard.period_week' },
  { key: 'month', labelKey: 'dashboard.period_month' },
]

function MetricCard({ title, value, color, subtitle, isLoading }) {
  return (
    <EuiPanel paddingSize="m" hasBorder>
      <EuiStat title={value} description={title} titleColor={color} isLoading={isLoading}>
        {subtitle && <EuiText size="s" color="subdued"><p>{subtitle}</p></EuiText>}
      </EuiStat>
    </EuiPanel>
  )
}

export default function Dashboard({ user }) {
  const [stats, setStats] = useState(null)
  const [loading, setLoading] = useState(true)
  const [period, setPeriod] = useState('week')
  const { t, i18n } = useTranslation()
  const chartBaseTheme = useChartBaseTheme()
  const locale = i18n.language === 'it' ? 'it-IT' : 'en-US'

  useEffect(() => {
    const fetchStats = async () => {
      setLoading(true)
      try {
        const config = getApiConfig()
        const response = await fetch(`${config.api.base}/dashboard/summary/?period=${period}`, { credentials: 'include' })
        setStats(response.ok ? await response.json() : null)
      } catch (err) {
        console.error('Failed to load stats:', err)
      } finally {
        setLoading(false)
      }
    }
    fetchStats()
  }, [period])

  const predictionColumns = [
    { field: 'queue_number', name: t('dashboard.table.queue'), dataType: 'number', render: (value) => `#${value}` },
    { field: 'customer_name', name: t('dashboard.table.customer') },
    { field: 'estimated_wait_minutes', name: t('dashboard.table.estimated_wait'), render: (value) => `${value.toFixed(1)} min` },
    { field: 'estimated_start_at', name: t('dashboard.table.estimated_start'), render: (value) => new Date(value).toLocaleString(locale) },
    { field: 'estimated_end_at', name: t('dashboard.table.estimated_end'), render: (value) => new Date(value).toLocaleString(locale) },
  ]

  const tankColumns = [
    { field: 'code', name: t('dashboard.table.tank', 'Botte'), render: (code, item) => <EuiText size="s"><strong>{code}</strong><br />{item.tank}</EuiText> },
    {
      field: 'fill_percentage',
      name: t('dashboard.tanks_fill'),
      width: '50%',
      render: (value) => <EuiProgress value={Math.min(value, 100)} max={100} size="m" color="primary" label={`${value.toFixed(1)}%`} valueText />,
    },
    { field: 'liters', name: 'Litri', align: 'right', render: (value) => `${value.toFixed(0)} L` },
  ]

  const kpis = stats?.operations?.kpis || {}
  const totals = stats?.totals || {}
  const periodStats = stats?.period_stats
  const queueByStatus = stats?.charts?.queue_by_status || []
  const maxQueueCount = Math.max(...queueByStatus.map((item) => item.count), 1)
  const weightsHeading = period === 'day' ? t('dashboard.weights_heading_day') : period === 'month' ? t('dashboard.weights_heading_month') : t('dashboard.weights_heading_week')

  return (
    <>
      <EuiPageTemplate.Header
        pageTitle={t('dashboard.title')}
        description={t('dashboard.welcome', { name: user?.first_name || user?.username })}
        rightSideItems={[
          <EuiButtonGroup
            key="period"
            legend={t('dashboard.title')}
            options={PERIODS.map((p) => ({ id: p.key, label: t(p.labelKey) }))}
            idSelected={period}
            onChange={(id) => setPeriod(id)}
          />,
        ]}
      />
      <EuiPageTemplate.Section>
        <EuiFlexGrid columns={3} gutterSize="m">
          <EuiFlexItem><MetricCard isLoading={loading} title={t('dashboard.metrics.customers')} value={totals.customers || 0} color="primary" /></EuiFlexItem>
          <EuiFlexItem><MetricCard isLoading={loading} title={t('dashboard.metrics.weighings')} value={totals.weighings || 0} color="accent" /></EuiFlexItem>
          <EuiFlexItem><MetricCard isLoading={loading} title={t('dashboard.metrics.queued')} value={totals.queued_tickets || 0} color="default" /></EuiFlexItem>
          <EuiFlexItem><MetricCard isLoading={loading} title={t('dashboard.metrics.olive_today')} value={`${(totals.olive_kg_today || 0).toFixed(0)} kg`} color="primary" /></EuiFlexItem>
          <EuiFlexItem><MetricCard isLoading={loading} title={t('dashboard.metrics.oil_produced')} value={`${(totals.oil_liters_total || 0).toFixed(1)} L`} color="accent" /></EuiFlexItem>
          <EuiFlexItem>
            <MetricCard
              isLoading={loading}
              title={t('dashboard.metrics.oil_in_tanks')}
              value={`${(totals.oil_in_tanks_total || 0).toFixed(1)} L`}
              color="default"
              subtitle={t('dashboard.metrics.active_tanks', { count: totals.active_tanks || 0 })}
            />
          </EuiFlexItem>
        </EuiFlexGrid>

        {(stats?.devices || []).length > 0 && (
          <>
            <EuiSpacer size="m" />
            {/* field devices ping every 5 minutes: a silent scale or forklift is shown at once */}
            <EuiPanel paddingSize="m" hasBorder data-test-subj="dashboard-devices">
              <EuiTitle size="xs"><h3>{t('dashboard.devices.title')}</h3></EuiTitle>
              <EuiSpacer size="s" />
              <EuiFlexGroup gutterSize="l" wrap responsive={false}>
                {stats.devices.map((device) => (
                  <EuiFlexItem grow={false} key={device.name}>
                    <EuiHealth color={!device.is_active ? 'subdued' : device.stale ? 'danger' : 'success'}>
                      <strong>{device.name}</strong>{' '}
                      {!device.is_active
                        ? t('dashboard.devices.disabled')
                        : device.minutes_since_last_seen === null
                          ? t('dashboard.devices.never_seen')
                          : t('dashboard.devices.last_seen', { minutes: device.minutes_since_last_seen })}
                    </EuiHealth>
                  </EuiFlexItem>
                ))}
              </EuiFlexGroup>
            </EuiPanel>
          </>
        )}

        <EuiSpacer size="l" />

        <EuiFlexGroup gutterSize="m">
          <EuiFlexItem grow={2}>
            <EuiPanel paddingSize="m" hasBorder>
              <EuiTitle size="s"><h2>{weightsHeading}</h2></EuiTitle>
              {periodStats && (
                <>
                  <EuiSpacer size="s" />
                  <EuiDescriptionList
                    type="inline"
                    compressed
                    listItems={[
                      { title: t('dashboard.stats_total'), description: `${periodStats.total_kg.toFixed(0)} kg` },
                      { title: t('dashboard.stats_max'), description: `${periodStats.max_kg.toFixed(0)} kg` },
                      { title: t('dashboard.stats_min'), description: `${periodStats.min_kg.toFixed(0)} kg` },
                      { title: t('dashboard.stats_count'), description: String(periodStats.count) },
                    ]}
                  />
                </>
              )}
              <EuiSpacer size="m" />
              <EuiSkeletonRectangle isLoading={loading} width="100%" height={220} borderRadius="m">
                <Chart size={{ height: 220 }}>
                  <Settings baseTheme={chartBaseTheme} />
                  <BarSeries
                    id="period-weights"
                    name="kg"
                    data={(stats?.charts?.period_weights || []).map((row) => ({ ...row, kg: toNumber(row.kg) ?? 0 }))}
                    xAccessor="label"
                    yAccessors={['kg']}
                    xScaleType="ordinal"
                  />
                  <Axis id="x" position="bottom" />
                  <Axis id="y" position="left" tickFormat={(value) => `${Number(value).toFixed(0)} kg`} />
                </Chart>
              </EuiSkeletonRectangle>
            </EuiPanel>
          </EuiFlexItem>

          <EuiFlexItem grow={1}>
            <EuiPanel paddingSize="m" hasBorder>
              <EuiTitle size="s"><h2>{t('dashboard.queue_by_status')}</h2></EuiTitle>
              <EuiSpacer size="m" />
              <EuiSkeletonText lines={6} isLoading={loading}>
                {queueByStatus.map((item) => (
                  <React.Fragment key={item.status}>
                    <EuiProgress value={item.count} max={maxQueueCount} size="m" label={item.label} valueText={String(item.count)} />
                    <EuiSpacer size="m" />
                  </React.Fragment>
                ))}
              </EuiSkeletonText>
            </EuiPanel>
          </EuiFlexItem>
        </EuiFlexGroup>

        <EuiSpacer size="l" />

        <EuiPanel paddingSize="m" hasBorder>
          <EuiTitle size="s"><h2>{t('dashboard.prediction_title')}</h2></EuiTitle>
          <EuiText size="s" color="subdued"><p>{t('dashboard.prediction_desc')}</p></EuiText>
          <EuiSpacer size="m" />
          <EuiFlexGrid columns={4} gutterSize="s">
            <EuiFlexItem><MetricCard isLoading={loading} title={t('dashboard.prediction_metrics.weighing_to_queue')} value={`${(kpis.avg_weighing_to_queue_minutes || 0).toFixed(1)} min`} color="primary" /></EuiFlexItem>
            <EuiFlexItem><MetricCard isLoading={loading} title={t('dashboard.prediction_metrics.queue_to_milling')} value={`${(kpis.avg_queue_to_milling_minutes || 0).toFixed(1)} min`} color="default" /></EuiFlexItem>
            <EuiFlexItem><MetricCard isLoading={loading} title={t('dashboard.prediction_metrics.milling_duration')} value={`${(kpis.avg_milling_minutes || 0).toFixed(1)} min`} color="accent" /></EuiFlexItem>
            <EuiFlexItem><MetricCard isLoading={loading} title={t('dashboard.prediction_metrics.total_cycle')} value={`${(kpis.avg_total_cycle_minutes || 0).toFixed(1)} min`} color="primary" /></EuiFlexItem>
            <EuiFlexItem><MetricCard isLoading={loading} title={t('dashboard.prediction_metrics.avg_throughput')} value={`${(kpis.throughput_liters_per_hour || 0).toFixed(2)} L/h`} color="default" /></EuiFlexItem>
          </EuiFlexGrid>
          <EuiSpacer size="m" />
          <EuiSkeletonText lines={1} isLoading={loading}>
            <EuiText>
              <p>{t('dashboard.next_start', { minutes: (stats?.operations?.queue_snapshot?.predicted_next_start_in_minutes || 0).toFixed(1) })}</p>
            </EuiText>
          </EuiSkeletonText>
          <EuiSpacer size="s" />
          <EuiBasicTable
            {...(loading
              ? skeletonTable(predictionColumns, 5, 'ticket_id')
              : { items: (stats?.operations?.predictions || []).slice(0, 8), columns: predictionColumns })}
            loading={loading}
            itemId="ticket_id"
            rowHeader="customer_name"
            tableCaption={t('dashboard.prediction_title')}
          />
        </EuiPanel>

        <EuiSpacer size="l" />

        <EuiPanel paddingSize="m" hasBorder>
          <EuiFlexGroup justifyContent="spaceBetween" alignItems="center">
            <EuiFlexItem>
              <EuiTitle size="xs"><h2>{t('dashboard.tanks_fill')}</h2></EuiTitle>
              <EuiText size="s" color="subdued"><p>{t('dashboard.tanks_desc')}</p></EuiText>
            </EuiFlexItem>
            <EuiFlexItem grow={false}>
              <EuiText size="s"><strong>{t('dashboard.storage_tanks', { count: totals.storage_tanks || 0 })}</strong></EuiText>
            </EuiFlexItem>
          </EuiFlexGroup>
          <EuiSpacer size="m" />
          <EuiBasicTable
            {...(loading
              ? skeletonTable(tankColumns, 3, 'code')
              : { items: stats?.charts?.oil_by_tank || [], columns: tankColumns })}
            itemId="code"
            tableCaption={t('dashboard.tanks_fill')}
          />
        </EuiPanel>
      </EuiPageTemplate.Section>
    </>
  )
}
