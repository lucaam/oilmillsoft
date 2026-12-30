import { useCallback, useEffect, useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Box, Button, Checkbox, Group, NativeSelect, Paper, SegmentedControl, SimpleGrid, Skeleton, Stack, Text, Title } from '@mantine/core'
import { LineChart } from '@mantine/charts'
import { IconArrowDownRight, IconArrowUpRight, IconDownload, IconRefresh } from '@tabler/icons-react'
import { apiFetch, describeError } from '../../lib/api'
import { FOUR_DIGIT_YEAR, formatDate, formatKg, formatNumber, formatPercent, toCsv } from '../../lib/format'
import { DataTable, EmptyState, ErrorAlert, StatTile, StatusBadge } from '../../ui'
import { CHART_METRICS, KPIS, comparisonPath, csvRows, deltaBadge, overlaySeries, previousCampaignId, statsPath, todayAsOf, withSortValues } from './campaignStats'

const NO_COMPARE = 'none'
const ZONE_KINDS = ['customer_comune', 'customer_province', 'origin_comune']
const CUSTOMER_PAGE = 500 // the API's maximum per request
// one colour of the theme per campaign laid over the others, never the chart's default palette
const LINE_COLORS = ['brand.5', 'secondary.7', 'gray.5']

// Every customer row of the campaign, page after page (the table sorts and pages in the
// browser, the CSV has them all): one that stopped delivering sorts last by kg and must not
// fall off a cut list.
export async function fetchCustomers(campaignId, asOf, params) {
  const path = (offset) => statsPath(`/stats/campaigns/${campaignId}/customers/`, asOf, {
    order: '-weighed_kg', limit: String(CUSTOMER_PAGE), offset: String(offset), ...params,
  })
  const first = await apiFetch(path(0))
  const results = [...(first?.results || [])]
  while (results.length < (first?.count ?? 0)) {
    const page = await apiFetch(path(results.length))
    if (!page?.results?.length) break
    results.push(...page.results)
  }
  return { ...first, results }
}

// The lines of overlaySeries as the chart's rows: one per day of the campaign, a key per campaign.
function overlayRows(lines) {
  const byDay = new Map()
  for (const line of lines) {
    for (const point of line.data) {
      const row = byDay.get(point.x) ?? { day: point.x }
      row[line.label] = point.y
      byDay.set(point.x, row)
    }
  }
  return [...byDay.values()].sort((a, b) => a.day - b.day)
}

const kg = (value) => formatKg(value, 3)
const percent = (value) => (value === null || value === undefined ? '—' : formatPercent(value, 2))
const wholeNumber = (value) => formatNumber(value, { maximumFractionDigits: 0 })

function download(filename, rows) {
  // ";" and decimal comma with a UTF-8 BOM (toCsv): Italian Excel opens it in columns
  const blob = new Blob([toCsv(rows)], { type: 'text/csv;charset=utf-8;' })
  const url = URL.createObjectURL(blob)
  const link = document.createElement('a')
  link.href = url
  link.download = filename
  document.body.appendChild(link)
  link.click()
  link.remove()
  URL.revokeObjectURL(url)
}

function KpiTile({ kpi, current, previous, delta, loading, compareLabel }) {
  const { t } = useTranslation()
  const badge = deltaBadge(delta)
  const value = current?.[kpi.key]
  const DirectionIcon = badge?.direction === 'up' ? IconArrowUpRight : badge?.direction === 'down' ? IconArrowDownRight : null
  return (
    <StatTile title={t(`campaign_stats.kpi.${kpi.key}`)} value={kpi.format(value)} loading={loading} testSubj={`cstats-kpi-${kpi.key}`} data-value={value ?? ''}>
      {previous && (
        <Group gap="xs" mt={4} wrap="wrap">
          {badge ? (
            <StatusBadge tone={badge.tone} leftSection={DirectionIcon ? <DirectionIcon size={12} /> : null} data-test-subj={`cstats-kpi-${kpi.key}-delta`}>{badge.text}</StatusBadge>
          ) : (
            <StatusBadge variant="outline" data-test-subj={`cstats-kpi-${kpi.key}-delta`}>{t('campaign_stats.no_delta')}</StatusBadge>
          )}
          <Text size="xs" c="dimmed">{t('campaign_stats.previous_value', { campaign: compareLabel, value: kpi.format(previous[kpi.key]) })}</Text>
        </Group>
      )}
    </StatTile>
  )
}

function ExportButton({ table, onClick, disabled }) {
  const { t } = useTranslation()
  return (
    <Group justify="flex-end">
      <Button variant="default" leftSection={<IconDownload size={16} />} onClick={onClick} disabled={disabled} data-test-subj={`cstats-export-${table}`}>
        {t('campaign_stats.export_csv')}
      </Button>
    </Group>
  )
}

// A campaign against another one, also "at the same date": KPI tiles with the delta badge, the
// running totals laid over each other by day of the campaign, and the tables per customer,
// zone and cultivar with their CSV. STAFF only (the route and the API).
export default function CampaignStatsTab() {
  const { t } = useTranslation()
  const [campaigns, setCampaigns] = useState(null)
  const [campaignId, setCampaignId] = useState(null)
  const [compareId, setCompareId] = useState(NO_COMPARE)
  const [sameDate, setSameDate] = useState(true)
  const [metric, setMetric] = useState('weighed')
  const [zoneBy, setZoneBy] = useState('customer_comune')
  const [comparison, setComparison] = useState(null)
  const [daily, setDaily] = useState([])
  const [customers, setCustomers] = useState(null)
  const [zones, setZones] = useState(null)
  const [cultivars, setCultivars] = useState(null)
  // the failures themselves, not their text: the message follows the language
  const [loadError, setLoadError] = useState(null)
  const [zonesError, setZonesError] = useState(null)
  const [loading, setLoading] = useState(true)
  const [reload, setReload] = useState(0)

  // the campaigns, again on a retry when their read failed
  const [campaignsReload, setCampaignsReload] = useState(0)
  useEffect(() => {
    let mounted = true
    setLoadError(null)
    apiFetch('/campaigns/')
      .then((data) => {
        if (!mounted) return
        const list = data?.results || []
        setCampaigns(list)
        const current = list.find((campaign) => campaign.is_current) || list[0]
        if (current) {
          setCampaignId(current.id)
          const previous = previousCampaignId(list, current.id)
          setCompareId(previous ?? NO_COMPARE)
        } else {
          setLoading(false)
        }
      })
      .catch((err) => {
        if (!mounted) return
        setLoadError(err)
        setLoading(false)
      })
    return () => { mounted = false }
  }, [campaignsReload])

  const compare = compareId === NO_COMPARE ? null : compareId
  const asOf = sameDate && compare ? todayAsOf() : ''

  useEffect(() => {
    if (!campaignId) return undefined
    let mounted = true
    setLoading(true)
    setLoadError(null)
    const ids = [campaignId, compare].filter(Boolean)
    const customerParams = compare ? { compare: String(compare) } : {}
    Promise.all([
      apiFetch(comparisonPath(campaignId, compare, asOf)),
      Promise.all(ids.map((id) => apiFetch(statsPath(`/stats/campaigns/${id}/daily/`, asOf)))),
      fetchCustomers(campaignId, asOf, customerParams),
      apiFetch(statsPath(`/stats/campaigns/${campaignId}/cultivars/`, asOf)),
    ])
      .then(([kpis, series, customerPage, cultivarRows]) => {
        if (!mounted) return
        setComparison(kpis)
        setDaily(series.map((item) => ({ label: item.campaign.label, days: item.days })))
        setCustomers(customerPage)
        setCultivars(cultivarRows)
      })
      .catch((err) => { if (mounted) setLoadError(err) })
      .finally(() => { if (mounted) setLoading(false) })
    return () => { mounted = false }
  }, [campaignId, compare, asOf, reload])

  useEffect(() => {
    if (!campaignId) return undefined
    let mounted = true
    setZones(null)
    setZonesError(null)
    apiFetch(statsPath(`/stats/campaigns/${campaignId}/zones/`, asOf, { by: zoneBy }))
      .then((data) => { if (mounted) setZones(data) })
      .catch((err) => { if (mounted) setZonesError(err) })
    return () => { mounted = false }
  }, [campaignId, asOf, zoneBy, reload])

  const retry = useCallback(() => {
    if (campaigns === null) setCampaignsReload((value) => value + 1)
    else setReload((value) => value + 1)
  }, [campaigns])
  const error = loadError ? describeError(loadError, t('campaign_stats.load_failed')) : ''
  const zonesErrorText = zonesError ? describeError(zonesError, t('campaign_stats.load_failed')) : ''

  const compareCampaigns = (campaigns || []).filter((campaign) => campaign.id !== campaignId)

  const [currentRow, previousRow] = comparison?.campaigns || []
  const compareLabel = previousRow?.label || ''
  const lines = overlaySeries(daily, metric)
  const chartRows = overlayRows(lines)

  const customerItems = useMemo(() => withSortValues(customers?.results, [
    'weighed_kg', 'compare_weighed_kg', 'delta_kg', 'delta_percent', 'partite', 'oil_kg', 'yield_percent',
  ]), [customers])
  const zoneItems = useMemo(() => withSortValues(zones?.results, ['weighed_kg', 'share_percent', 'oil_kg', 'yield_percent'])
    .map((row, index) => ({ ...row, row_id: row.code ?? `unknown-${index}`, zone_name: row.is_unknown ? t('campaign_stats.not_indicated') : (row.name || row.code) })), [zones, t])
  const cultivarItems = useMemo(() => withSortValues(cultivars?.results, ['weighed_kg', 'share_percent', 'oil_kg', 'yield_percent'])
    .map((row, index) => ({
      ...row,
      row_id: row.cultivar_id ?? (row.is_blend ? 'blend' : `unknown-${index}`),
      cultivar_name: row.is_blend ? t('campaign_stats.blend') : row.is_unknown ? t('campaign_stats.not_indicated') : row.name,
    })), [cultivars, t])

  const kgColumn = (field, nameKey) => ({ field: `${field}_value`, name: t(nameKey), dataType: 'number', render: (_, row) => (row[field] === null || row[field] === undefined ? '—' : kg(row[field])) })
  const percentColumn = (field, nameKey) => ({ field: `${field}_value`, name: t(nameKey), dataType: 'number', render: (_, row) => percent(row[field]) })
  const millingColumns = [
    { field: 'partite', name: t('campaign_stats.col.partite'), dataType: 'number' },
    { field: 'oil_kg_value', name: t('campaign_stats.col.oil_kg'), dataType: 'number', render: (_, row) => formatKg(row.oil_kg, 2) },
    percentColumn('yield_percent', 'campaign_stats.col.yield_percent'),
  ]
  const customerColumns = [
    { field: 'customer_number', name: t('campaign_stats.col.customer_number'), hideable: false },
    { field: 'customer_name', name: t('campaign_stats.col.customer_name') },
    kgColumn('weighed_kg', 'campaign_stats.col.weighed_kg'),
    ...(customers?.compare ? [
      kgColumn('compare_weighed_kg', 'campaign_stats.col.compare_weighed_kg'),
      kgColumn('delta_kg', 'campaign_stats.col.delta_kg'),
      percentColumn('delta_percent', 'campaign_stats.col.delta_percent'),
    ] : []),
    // the partite and the oil in the column chooser: a customer's row reads by its kilos and yield
    ...millingColumns.map((column) => (column.field === 'yield_percent_value' ? column : { ...column, defaultHidden: true })),
  ]
  const zoneColumns = [
    { field: 'zone_name', name: t('campaign_stats.col.zone'), hideable: false },
    kgColumn('weighed_kg', 'campaign_stats.col.weighed_kg'),
    percentColumn('share_percent', 'campaign_stats.col.share_percent'),
    { field: 'customers', name: t('campaign_stats.col.customers'), dataType: 'number' },
    ...millingColumns,
  ]
  const cultivarColumns = [
    { field: 'cultivar_name', name: t('campaign_stats.col.cultivar'), hideable: false },
    kgColumn('weighed_kg', 'campaign_stats.col.weighed_kg'),
    percentColumn('share_percent', 'campaign_stats.col.share_percent'),
    ...millingColumns,
  ]

  const label = currentRow?.label?.replace('/', '-') || 'campagna'
  const exportCustomers = () => download(`clienti_${label}.csv`, csvRows(
    [t('campaign_stats.col.customer_number'), t('campaign_stats.col.customer_name'), t('campaign_stats.col.weighed_kg'),
      t('campaign_stats.col.compare_weighed_kg'), t('campaign_stats.col.delta_kg'), t('campaign_stats.col.delta_percent'),
      t('campaign_stats.col.partite'), t('campaign_stats.col.oil_kg'), t('campaign_stats.col.yield_percent')],
    customers?.results,
    ['customer_number', 'customer_name', { key: 'weighed_kg', number: true }, { key: 'compare_weighed_kg', number: true },
      { key: 'delta_kg', number: true }, { key: 'delta_percent', number: true }, 'partite', { key: 'oil_kg', number: true },
      { key: 'yield_percent', number: true }],
  ))
  const millingCsv = [{ key: 'partite' }, { key: 'oil_kg', number: true }, { key: 'yield_percent', number: true }]
  const millingHeader = [t('campaign_stats.col.partite'), t('campaign_stats.col.oil_kg'), t('campaign_stats.col.yield_percent')]
  const exportZones = () => download(`zone_${zoneBy}_${label}.csv`, csvRows(
    [t('campaign_stats.col.zone'), t('campaign_stats.col.weighed_kg'), t('campaign_stats.col.share_percent'), t('campaign_stats.col.customers'), ...millingHeader],
    zoneItems,
    ['zone_name', { key: 'weighed_kg', number: true }, { key: 'share_percent', number: true }, 'customers', ...millingCsv],
  ))
  const exportCultivars = () => download(`cultivar_${label}.csv`, csvRows(
    [t('campaign_stats.col.cultivar'), t('campaign_stats.col.weighed_kg'), t('campaign_stats.col.share_percent'), ...millingHeader],
    cultivarItems,
    ['cultivar_name', { key: 'weighed_kg', number: true }, { key: 'share_percent', number: true }, ...millingCsv],
  ))

  if (campaigns && campaigns.length === 0) {
    return <EmptyState title={t('campaign_stats.no_campaigns')} data-test-subj="cstats-empty" />
  }

  return (
    <Stack gap="lg" data-test-subj="cstats-panel">
      <Group gap="md" align="flex-end" wrap="wrap">
        <NativeSelect
          label={t('campaign_stats.campaign')}
          miw={200}
          value={campaignId === null ? '' : String(campaignId)}
          onChange={(event) => {
            const value = Number(event.currentTarget.value)
            setCampaignId(value)
            if (value === compare) setCompareId(previousCampaignId(campaigns, value) ?? NO_COMPARE)
          }}
          disabled={!campaigns}
          data-test-subj="cstats-campaign"
        >
          {campaignId === null && <option value="" disabled>{'—'}</option>}
          {(campaigns || []).map((campaign) => (
            <option key={campaign.id} value={String(campaign.id)} data-test-subj={`cstats-campaign-option-${campaign.id}`}>
              {campaign.is_current ? `${campaign.label} · ${t('campaign_stats.current')}` : campaign.label}
            </option>
          ))}
        </NativeSelect>
        <NativeSelect
          label={t('campaign_stats.compare')}
          miw={200}
          value={String(compareId)}
          onChange={(event) => {
            const { value } = event.currentTarget
            setCompareId(value === NO_COMPARE ? NO_COMPARE : Number(value))
          }}
          data-test-subj="cstats-compare"
        >
          <option value={NO_COMPARE} data-test-subj="cstats-compare-option-none">{t('campaign_stats.no_compare')}</option>
          {compareCampaigns.map((campaign) => (
            <option key={campaign.id} value={String(campaign.id)} data-test-subj={`cstats-compare-option-${campaign.id}`}>{campaign.label}</option>
          ))}
        </NativeSelect>
        <Checkbox
          mb={8}
          label={t('campaign_stats.same_date', { date: formatAsOf(todayAsOf()) })}
          checked={sameDate}
          onChange={(event) => setSameDate(event.currentTarget.checked)}
          disabled={!compare}
          data-test-subj="cstats-as-of"
        />
      </Group>

      {error && (
        <ErrorAlert error={error} data-test-subj="cstats-error">
          <Button mt="xs" size="xs" variant="outline" color="red" leftSection={<IconRefresh size={14} />} onClick={retry} data-test-subj="cstats-retry">{t('campaign_stats.retry')}</Button>
        </ErrorAlert>
      )}
      {currentRow && (
        <Text size="sm" c="dimmed" data-test-subj="cstats-period">
          {t('campaign_stats.period', { campaign: currentRow.label, from: formatDate(currentRow.date_from, FOUR_DIGIT_YEAR), to: formatDate(currentRow.date_to, FOUR_DIGIT_YEAR) })}
          {previousRow ? ` · ${t('campaign_stats.period_compare', { campaign: previousRow.label, from: formatDate(previousRow.date_from, FOUR_DIGIT_YEAR), to: formatDate(previousRow.date_to, FOUR_DIGIT_YEAR) })}` : ''}
        </Text>
      )}

      <SimpleGrid cols={{ base: 1, xs: 2, md: 4 }}>
        {KPIS.map((kpi) => (
          <KpiTile
            key={kpi.key}
            kpi={kpi}
            current={currentRow?.kpis}
            previous={previousRow?.kpis}
            delta={currentRow?.delta?.[kpi.key]}
            loading={loading && !currentRow}
            compareLabel={compareLabel}
          />
        ))}
      </SimpleGrid>

      <Paper withBorder p="md">
        <Group justify="space-between" align="center" wrap="wrap" mb="sm">
          <Title order={2} size="h5">{t('campaign_stats.chart_title')}</Title>
          <SegmentedControl
            aria-label={t('campaign_stats.chart_metric')}
            size="xs"
            data={CHART_METRICS.map((id) => ({ value: id, label: <span data-test-subj={`cstats-chart-metric-${id}`}>{t(`campaign_stats.metric.${id}`)}</span> }))}
            value={metric}
            onChange={setMetric}
            data-test-subj="cstats-chart-metric"
          />
        </Group>
        {/* the unit above the chart: a rotated axis label runs into the title on a short chart */}
        <Text size="xs" c="dimmed" mb={4} data-test-subj="cstats-chart-axis">{t(`campaign_stats.metric_axis.${metric}`)}</Text>
        <Box data-test-subj="cstats-chart">
          {loading && daily.length === 0 ? (
            <Skeleton h={280} aria-label={t('campaign_stats.chart_title')} />
          ) : (
            <LineChart
              h={280}
              data={chartRows}
              dataKey="day"
              series={lines.map((line, index) => ({ name: line.label, color: LINE_COLORS[index % LINE_COLORS.length] }))}
              withLegend={lines.length > 1}
              legendProps={{ verticalAlign: 'bottom' }}
              connectNulls
              withDots={false}
              curveType="linear"
              xAxisProps={{ type: 'number', domain: ['dataMin', 'dataMax'], tickFormatter: wholeNumber }}
              xAxisLabel={t('campaign_stats.day_of_campaign')}
              valueFormatter={wholeNumber}
            />
          )}
        </Box>
      </Paper>

      <Stack gap="xs">
        <Title order={2} size="h5">{t('campaign_stats.customers_title')}</Title>
        <Box data-test-subj="cstats-customers">
          <DataTable
            tableId="cstats-customers"
            items={customerItems}
            columns={customerColumns}
            itemId="customer_id"
            rowHeader="customer_number"
            loading={loading && !customers}
            initialSort={{ field: 'weighed_kg_value', direction: 'desc' }}
            toolbar={<ExportButton table="customers" onClick={exportCustomers} disabled={!customers?.results?.length} />}
            noItemsMessage={t('campaign_stats.no_data')}
            caption={t('campaign_stats.customers_title')}
          />
        </Box>
      </Stack>

      <Stack gap="xs">
        <Group justify="space-between" align="center" wrap="wrap">
          <Title order={2} size="h5">{t('campaign_stats.zones_title')}</Title>
          <SegmentedControl
            aria-label={t('campaign_stats.zone_by')}
            size="xs"
            data={ZONE_KINDS.map((id) => ({ value: id, label: <span data-test-subj={`cstats-zone-by-${id}`}>{t(`campaign_stats.zone.${id}`)}</span> }))}
            value={zoneBy}
            onChange={setZoneBy}
            data-test-subj="cstats-zone-by"
          />
        </Group>
        <Box data-test-subj="cstats-zones">
          <DataTable
            tableId="cstats-zones"
            items={zoneItems}
            columns={zoneColumns}
            itemId="row_id"
            rowHeader="zone_name"
            loading={!zones && !zonesError}
            error={zonesErrorText || undefined}
            onRetry={retry}
            toolbar={<ExportButton table="zones" onClick={exportZones} disabled={!zoneItems.length} />}
            noItemsMessage={t('campaign_stats.no_data')}
            caption={t('campaign_stats.zones_title')}
          />
        </Box>
      </Stack>

      <Stack gap="xs">
        <div>
          <Title order={2} size="h5">{t('campaign_stats.cultivars_title')}</Title>
          <Text size="xs" c="dimmed">{t('campaign_stats.cultivars_help')}</Text>
        </div>
        <Box data-test-subj="cstats-cultivars">
          <DataTable
            tableId="cstats-cultivars"
            items={cultivarItems}
            columns={cultivarColumns}
            itemId="row_id"
            rowHeader="cultivar_name"
            loading={loading && !cultivars}
            toolbar={<ExportButton table="cultivars" onClick={exportCultivars} disabled={!cultivarItems.length} />}
            noItemsMessage={t('campaign_stats.no_data')}
            caption={t('campaign_stats.cultivars_title')}
          />
        </Box>
      </Stack>
    </Stack>
  )
}

// "11-13" -> "13/11"
function formatAsOf(asOf) {
  const [month, day] = asOf.split('-')
  return `${day}/${month}`
}
