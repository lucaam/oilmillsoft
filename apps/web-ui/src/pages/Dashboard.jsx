import { useCallback, useEffect, useRef, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import { Button, ColorSwatch, Grid, Group, NativeSelect, Paper, Progress, SegmentedControl, SimpleGrid, Skeleton, Stack, Text, Title } from '@mantine/core'
import { BarChart } from '@mantine/charts'
import { apiFetch, describeError, onDataChanged } from '../lib/api'
import { formatDateTime, formatKg, formatLiters, formatMinutes, formatNumber, formatPercent, formatTime, toNumber } from '../lib/format'
import { can } from '../capabilities'
import { DataTable, ErrorAlert, Figures, Notice, Page, StatTile, StatusBadge } from '../ui'
import SianDeadlinesPanel from '../features/sian/SianDeadlinesPanel'

const PERIODS = [
  { key: 'day', labelKey: 'dashboard.period_day' },
  { key: 'week', labelKey: 'dashboard.period_week' },
  { key: 'month', labelKey: 'dashboard.period_month' },
]
const QUEUE_STATUSES = ['registered', 'accepted', 'queued', 'milling', 'completed', 'collected']
// What changes the numbers: weighings, partite and customers. Realtime events carry ids only,
// so the summary is fetched again; a burst of events gives one request.
export const REFRESH_EVENTS = ['weighing.', 'queue.', 'customer.']
export const REFRESH_DELAY_MS = 1000
// devices and tanks send no events: a slow refresh keeps them current
const FALLBACK_REFRESH_MS = 60_000

const deviceColor = (device) => (!device.is_active ? 'gray' : device.stale ? 'red' : 'green')
// where the queue's estimates come from (insights.kpis.estimates_source): the average of the
// recent operations once there are enough of them, else the minutes of the settings
const ESTIMATES = ['weighing_to_queue', 'queue_to_milling', 'milling']
function estimatesSource(sources) {
  const values = ESTIMATES.map((key) => sources?.[key]).filter(Boolean)
  if (values.length === 0) return 'configured'
  return values.every((value) => value === values[0]) ? values[0] : 'mixed'
}

// The staff dashboard. It reloads by itself on the realtime events of weighings, partite and
// customers and after a resync, and every minute as a fallback. A failed reload keeps the numbers
// on screen, with the error and the time they are from; a failed read with no numbers shows the
// error and its retry alone.
export default function Dashboard({ user }) {
  const [stats, setStats] = useState(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [lastUpdated, setLastUpdated] = useState(null)
  const [period, setPeriod] = useState('week')
  // in the address (?campaign=), so a reload or a link keeps it; none: the current campaign, as the
  // server counts by default
  const [searchParams, setSearchParams] = useSearchParams()
  const campaignId = Number(searchParams.get('campaign')) || null
  const setCampaignId = (id) => setSearchParams((previous) => {
    const next = new URLSearchParams(previous)
    if (id) next.set('campaign', String(id))
    else next.delete('campaign')
    return next
  }, { replace: true })
  const [campaigns, setCampaigns] = useState(null)
  const { t } = useTranslation()
  const controllerRef = useRef(null)

  const fetchStats = useCallback(async () => {
    controllerRef.current?.abort()
    const controller = new AbortController()
    controllerRef.current = controller
    setLoading(true)
    try {
      const query = new URLSearchParams({ period, ...(campaignId ? { campaign: String(campaignId) } : {}) })
      const data = await apiFetch(`/dashboard/summary/?${query}`, { signal: controller.signal })
      // overtaken by a newer read after its headers arrived: the newer one decides
      if (controllerRef.current !== controller) return
      setStats(data)
      setLastUpdated(new Date())
      setError('')
    } catch (err) {
      if (err?.name === 'AbortError' || controllerRef.current !== controller) return
      setError(describeError(err, t('dashboard.load_failed')))
    } finally {
      if (controllerRef.current === controller) setLoading(false)
    }
  }, [period, campaignId, t])

  // the campaigns of the selector; without them it offers the ones the summary names
  useEffect(() => {
    const controller = new AbortController()
    apiFetch('/campaigns/', { signal: controller.signal })
      .then((data) => setCampaigns(data?.results ?? []))
      .catch((err) => {
        if (err?.name !== 'AbortError') console.warn('dashboard: campaigns not read', err)
      })
    return () => controller.abort()
  }, [])

  useEffect(() => {
    fetchStats()
    let timer = null
    const refresh = () => {
      window.clearTimeout(timer)
      timer = window.setTimeout(fetchStats, REFRESH_DELAY_MS)
    }
    const stop = onDataChanged(REFRESH_EVENTS, refresh)
    const interval = window.setInterval(fetchStats, FALLBACK_REFRESH_MS)
    return () => {
      stop()
      window.clearTimeout(timer)
      window.clearInterval(interval)
      controllerRef.current?.abort()
    }
  }, [fetchStats])

  // the numbers on hand are of the period and campaign chosen (no campaign chosen: the current one)
  const current = Boolean(stats) && stats.period === period
    && (campaignId === null ? Boolean(stats.campaign?.is_current) : stats.campaign?.id === campaignId)
  // skeletons for the first load, a new period or campaign only: a refresh updates the numbers in place
  const showSkeleton = loading && !current
  // a failed read with no numbers of this choice: the error and its retry, never zeros that look like an empty mill
  const failed = Boolean(error) && !current
  const retry = () => {
    setError('')
    fetchStats()
  }
  // no weighing in the period: there is no heaviest or lightest one (null)
  const kgOrDash = (value) => (value === null || value === undefined ? '—' : formatKg(value, 0))
  const statusLabel = (item) => (QUEUE_STATUSES.includes(item.status) ? t(`dashboard.statuses.${item.status}`) : item.label)

  // a partita in milling has its real start, past: no wait, "in molitura dalle"
  const milling = (item) => item.status === 'milling'
  const predictionColumns = [
    { field: 'queue_number', name: t('dashboard.table.queue'), dataType: 'number', render: (value) => `#${value}` },
    { field: 'customer_name', name: t('dashboard.table.customer') },
    { field: 'estimated_wait_minutes', name: t('dashboard.table.estimated_wait'), render: (value, item) => (milling(item) ? '—' : formatMinutes(value)) },
    {
      field: 'estimated_start_at',
      name: t('dashboard.table.estimated_start'),
      render: (value, item) => (milling(item) ? t('dashboard.table.milling_since', { time: formatTime(value) }) : formatDateTime(value)),
    },
    { field: 'estimated_end_at', name: t('dashboard.table.estimated_end'), render: (value) => formatDateTime(value) },
  ]

  const tankColumns = [
    { field: 'code', name: t('dashboard.table.tank'), render: (code, item) => <div><Text size="sm" fw={600}>{code}</Text><Text size="sm">{item.tank}</Text></div> },
    {
      field: 'fill_percentage',
      name: t('dashboard.tanks_fill'),
      width: '50%',
      render: (value) => (
        <Group gap="xs" wrap="nowrap">
          <Progress value={Math.min(toNumber(value) ?? 0, 100)} size="md" flex={1} color="brand.5" aria-label={formatPercent(value)} />
          <Text size="sm" w={56} ta="right">{formatPercent(value)}</Text>
        </Group>
      ),
    },
    { field: 'liters', name: t('dashboard.table.liters'), align: 'right', render: (value) => formatLiters(value, 2) },
  ]

  const kpis = stats?.operations?.kpis || {}
  const source = estimatesSource(kpis.estimates_source)
  // in a mixed case each estimate says where it comes from
  const sourceOf = (key) => (source === 'mixed' && kpis.estimates_source?.[key]
    ? <Text size="xs" c="dimmed" data-test-subj={`dashboard-estimate-${key}`}>{t(`dashboard.estimate_${kpis.estimates_source[key]}`)}</Text>
    : null)
  const totals = stats?.totals || {}
  const campaign = stats?.campaign ?? null
  const campaignOptions = (campaigns ?? [campaign, stats?.previous_campaign].filter(Boolean))
    .map((item) => ({ value: String(item.id), label: item.label }))
  // July to September: the current campaign has nothing yet, the previous one has the numbers
  const emptyCurrent = campaign?.is_current && totals.weighings === 0 && stats?.previous_campaign
  const periodStats = stats?.period_stats
  const queueByStatus = stats?.charts?.queue_by_status || []
  const maxQueueCount = Math.max(...queueByStatus.map((item) => item.count), 1)
  const weightsHeading = period === 'day' ? t('dashboard.weights_heading_day') : period === 'month' ? t('dashboard.weights_heading_month') : t('dashboard.weights_heading_week')
  const weights = (stats?.charts?.period_weights || []).map((row) => ({ label: row.label, kg: toNumber(row.kg) ?? 0 }))
  // the backend says 0 both when a queued partita can start now and when none is queued
  const snapshot = stats?.operations?.queue_snapshot ?? {}
  const nextStartMinutes = toNumber(snapshot.predicted_next_start_in_minutes) ?? 0
  let nextStart = t('dashboard.next_start_none')
  if (nextStartMinutes > 0) nextStart = t('dashboard.next_start', { minutes: formatNumber(nextStartMinutes, { minimumFractionDigits: 1, maximumFractionDigits: 1 }) })
  else if (toNumber(snapshot.queued) > 0) nextStart = t('dashboard.next_start_now')

  return (
    <Page
      title={t('nav.dashboard')}
      help="dashboard"
      description={!failed && campaign && (
        <>
          <span data-test-subj="dashboard-campaign-label">
            {t(campaign.is_current ? 'dashboard.campaign_current' : 'dashboard.campaign_past', { label: campaign.label })}
          </span>
          {' · '}
          <span data-test-subj="dashboard-updated">{t('dashboard.updated_at', { time: formatTime(lastUpdated, { seconds: true }) })}</span>
        </>
      )}
      actions={(
        <>
          {campaignOptions.length > 0 && (
            <NativeSelect
              aria-label={t('dashboard.campaign')}
              data={campaignOptions}
              value={String(campaignId ?? campaign?.id ?? '')}
              onChange={(event) => setCampaignId(Number(event.currentTarget.value))}
              data-test-subj="dashboard-campaign"
            />
          )}
          <SegmentedControl
            aria-label={t('dashboard.period')}
            data={PERIODS.map((item) => ({ value: item.key, label: t(item.labelKey) }))}
            value={period}
            onChange={setPeriod}
            data-test-subj="dashboard-period"
          />
        </>
      )}
    >
      {error && (
        <ErrorAlert error={error} onRetry={retry} data-test-subj="dashboard-error">
          {current && lastUpdated && t('dashboard.stale', { time: formatTime(lastUpdated) })}
        </ErrorAlert>
      )}
      {!failed && (
        <>
          {emptyCurrent && (
            <Notice tone="info" title={t('dashboard.campaign_empty', { label: campaign.label })} data-test-subj="dashboard-campaign-empty">
              <Button mt="xs" variant="light" onClick={() => setCampaignId(stats.previous_campaign.id)} data-test-subj="dashboard-previous-campaign">
                {t('dashboard.show_campaign', { label: stats.previous_campaign.label })}
              </Button>
            </Notice>
          )}
          <SimpleGrid cols={{ base: 2, md: 3 }}>
            <StatTile testSubj="dashboard-metric-customers" loading={showSkeleton} title={t('dashboard.metrics.customers')} value={formatNumber(totals.customers ?? 0)}>
              {totals.customers_total != null && <Text size="xs" c="dimmed">{t('dashboard.metrics.customers_total', { count: totals.customers_total })}</Text>}
            </StatTile>
            <StatTile testSubj="dashboard-metric-weighings" loading={showSkeleton} title={t('dashboard.metrics.weighings')} value={formatNumber(totals.weighings ?? 0)} />
            <StatTile testSubj="dashboard-metric-oil-produced" loading={showSkeleton} title={t('dashboard.metrics.oil_produced')} value={formatKg(totals.oil_kg_total ?? 0, 2)}>
              <Text size="xs" c="dimmed" data-test-subj="dashboard-metric-oil-split">
                {t('dashboard.metrics.oil_split', {
                  liters: formatLiters(totals.oil_liters_total ?? 0, 2),
                  third: formatKg(totals.oil_kg_third_party ?? 0, 2),
                  own: formatKg(totals.oil_kg_own ?? 0, 2),
                })}
              </Text>
            </StatTile>
            <StatTile testSubj="dashboard-metric-queued" loading={showSkeleton} title={t('dashboard.metrics.queued')} value={formatNumber(totals.queued_tickets ?? 0)} />
            <StatTile testSubj="dashboard-metric-olive-today" loading={showSkeleton} title={t('dashboard.metrics.olive_today')} value={formatKg(totals.olive_kg_today ?? 0, 3)} />
            <StatTile
              testSubj="dashboard-metric-oil-in-tanks"
              loading={showSkeleton}
              title={t('dashboard.metrics.oil_in_tanks')}
              value={formatLiters(totals.oil_in_tanks_total ?? 0, 2)}
            >
              <Text size="xs" c="dimmed">{t('dashboard.metrics.active_tanks', { count: totals.active_tanks ?? 0 })}</Text>
            </StatTile>
          </SimpleGrid>

          {(stats?.devices || []).length > 0 && (
            // field devices ping every 5 minutes: a silent scale or forklift is shown at once
            <Paper withBorder p="md" data-test-subj="dashboard-devices">
              <Title order={3} size="h6" mb="xs">{t('dashboard.devices.title')}</Title>
              <Group gap="lg">
                {stats.devices.map((device) => (
                  <Group key={device.name} gap={6} wrap="nowrap">
                    <ColorSwatch color={`var(--mantine-color-${deviceColor(device)}-6)`} size={10} withShadow={false} aria-hidden />
                    <Text size="sm">
                      <Text span fw={600}>{t(`dashboard.devices.kinds.${device.name}`, { defaultValue: device.name })}</Text>{' '}
                      {/* a revoked token stays in the list: it no longer sends anything */}
                      {!device.is_active
                        ? <StatusBadge tone="neutral" size="sm" data-test-subj="dashboard-device-revoked">{t('dashboard.devices.revoked')}</StatusBadge>
                        : device.minutes_since_last_seen === null
                          ? t('dashboard.devices.never_seen')
                          : t('dashboard.devices.last_seen', { minutes: device.minutes_since_last_seen })}
                    </Text>
                  </Group>
                ))}
              </Group>
            </Paper>
          )}
        </>
      )}

      {/* outside the conditions: a read that fails or comes back never mounts it again */}
      {can(user, 'sian.read') && <SianDeadlinesPanel user={user} />}

      {!failed && (
        <>
          <Grid>
            <Grid.Col span={{ base: 12, md: 8 }}>
              <Paper withBorder p="md" h="100%">
                <Stack gap="sm">
                  <Title order={2} size="h4">{weightsHeading}</Title>
                  {periodStats && (
                    <Figures
                      items={[
                        { title: t('dashboard.stats_total'), description: <span data-test-subj="dashboard-period-total">{formatKg(periodStats.total_kg, 0)}</span> },
                        { title: t('dashboard.stats_max'), description: kgOrDash(periodStats.max_kg) },
                        { title: t('dashboard.stats_min'), description: kgOrDash(periodStats.min_kg) },
                        { title: t('dashboard.stats_count'), description: <span data-test-subj="dashboard-period-count">{formatNumber(periodStats.count ?? 0)}</span> },
                      ]}
                    />
                  )}
                  <Skeleton visible={showSkeleton} h={220}>
                    <BarChart
                      h={220}
                      data={weights}
                      dataKey="label"
                      series={[{ name: 'kg', label: t('dashboard.chart_kg'), color: 'brand.5' }]}
                      valueFormatter={(value) => formatKg(value, 0)}
                      tickLine="y"
                    />
                  </Skeleton>
                </Stack>
              </Paper>
            </Grid.Col>

            <Grid.Col span={{ base: 12, md: 4 }}>
              <Paper withBorder p="md" h="100%">
                <Stack gap="md">
                  <div>
                    <Title order={2} size="h4">{t('dashboard.queue_by_status')}</Title>
                    {campaign && <Text size="sm" c="dimmed">{t('dashboard.queue_by_status_hint', { label: campaign.label })}</Text>}
                  </div>
                  {showSkeleton ? (
                    <Stack gap="sm">{Array.from({ length: 6 }, (_, index) => <Skeleton key={index} h={12} />)}</Stack>
                  ) : queueByStatus.map((item) => (
                    <div key={item.status} data-test-subj={`dashboard-queue-${item.status}`}>
                      <Group justify="space-between" gap="xs">
                        <Text size="sm">{statusLabel(item)}</Text>
                        <Text size="sm" fw={600}>{formatNumber(item.count)}</Text>
                      </Group>
                      <Progress value={(item.count / maxQueueCount) * 100} size="md" mt={4} color="brand.5" aria-label={statusLabel(item)} />
                    </div>
                  ))}
                </Stack>
              </Paper>
            </Grid.Col>
          </Grid>

          <Paper withBorder p="md">
            <Stack gap="md">
              <div>
                <Title order={2} size="h4">{t('dashboard.prediction_title')}</Title>
                <Text size="sm" c="dimmed" data-test-subj="dashboard-estimates-source">{t(`dashboard.prediction_desc_${source}`)}</Text>
              </div>
              <SimpleGrid cols={{ base: 2, md: 5 }} spacing="sm">
                <StatTile loading={showSkeleton} title={t('dashboard.prediction_metrics.weighing_to_queue')} value={formatMinutes(kpis.avg_weighing_to_queue_minutes ?? 0)}>
                  {sourceOf('weighing_to_queue')}
                </StatTile>
                <StatTile loading={showSkeleton} title={t('dashboard.prediction_metrics.queue_to_milling')} value={formatMinutes(kpis.avg_queue_to_milling_minutes ?? 0)}>
                  {sourceOf('queue_to_milling')}
                </StatTile>
                <StatTile loading={showSkeleton} title={t('dashboard.prediction_metrics.milling_duration')} value={formatMinutes(kpis.avg_milling_minutes ?? 0)}>
                  {sourceOf('milling')}
                </StatTile>
                <StatTile loading={showSkeleton} title={t('dashboard.prediction_metrics.total_cycle')} value={formatMinutes(kpis.avg_total_cycle_minutes ?? 0)} />
                <StatTile loading={showSkeleton} title={t('dashboard.prediction_metrics.avg_throughput')} value={t('dashboard.per_hour', { value: formatLiters(kpis.throughput_liters_per_hour ?? 0, 2) })} />
              </SimpleGrid>
              {showSkeleton ? <Skeleton h={16} w="50%" /> : (
                <Text data-test-subj="dashboard-next-start">{nextStart}</Text>
              )}
              <DataTable
                items={(stats?.operations?.predictions || []).slice(0, 8)}
                columns={predictionColumns}
                loading={showSkeleton}
                skeletonRows={5}
                searchable={false}
                itemId="ticket_id"
                rowHeader="customer_name"
                caption={t('dashboard.prediction_title')}
              />
            </Stack>
          </Paper>

          <Paper withBorder p="md">
            <Stack gap="md">
              <Group justify="space-between" align="flex-start">
                <Title order={2} size="h4">{t('dashboard.tanks_fill')}</Title>
                <Text size="sm" fw={600}>{t('dashboard.storage_tanks', { count: totals.storage_tanks ?? 0 })}</Text>
              </Group>
              <DataTable
                items={stats?.charts?.oil_by_tank || []}
                columns={tankColumns}
                loading={showSkeleton}
                skeletonRows={3}
                searchable={false}
                itemId="code"
                caption={t('dashboard.tanks_fill')}
              />
            </Stack>
          </Paper>
        </>
      )}
    </Page>
  )
}
