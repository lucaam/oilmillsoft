// F7: the "Campaigns" tab of StatsPage (docs/specs/fase-2-funzioni-competitor.md §4 F7). A
// campaign against another one, also "at the same date": KPI tiles with the delta badge, the
// running totals laid over each other by day of the campaign, and the tables per customer,
// zone and cultivar with their CSV. STAFF only (the route and the API).
import { useCallback, useEffect, useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Axis, Chart, LineSeries, Position, Settings } from '@elastic/charts'
import {
  EuiBadge,
  EuiButton,
  EuiButtonGroup,
  EuiCallOut,
  EuiFlexGrid,
  EuiFlexGroup,
  EuiFlexItem,
  EuiFormRow,
  EuiPanel,
  EuiSkeletonRectangle,
  EuiSpacer,
  EuiStat,
  EuiSuperSelect,
  EuiSwitch,
  EuiText,
  EuiTitle,
} from '@elastic/eui'
import DataTable from '../../components/DataTable'
import { apiFetch, describeError } from '../../lib/api'
import { formatKg, formatNumber, formatPercent, toCsv } from '../../lib/format'
import useChartBaseTheme from '../../lib/useChartBaseTheme'
import {
  CHART_METRICS,
  KPIS,
  comparisonPath,
  csvRows,
  deltaBadge,
  overlaySeries,
  formatDay,
  previousCampaignId,
  statsPath,
  todayAsOf,
  withSortValues,
} from './campaignStats'

const NO_COMPARE = 'none'
const ZONE_KINDS = ['customer_comune', 'customer_province', 'origin_comune']
const CUSTOMER_PAGE = 500 // the API's maximum per request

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

const kg = (value) => formatKg(value, 3)
const percent = (value) => (value === null || value === undefined ? '—' : formatPercent(value, 2))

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
  return (
    <EuiPanel paddingSize="m" hasBorder data-test-subj={`cstats-kpi-${kpi.key}`} data-value={value ?? ''}>
      <EuiStat
        title={kpi.format(value)}
        description={t(`campaign_stats.kpi.${kpi.key}`)}
        titleSize="s"
        isLoading={loading}
      >
        {previous && (
          <EuiFlexGroup gutterSize="xs" alignItems="center" responsive={false} wrap>
            <EuiFlexItem grow={false}>
              {badge ? (
                <EuiBadge color={badge.color} iconType={badge.iconType} data-test-subj={`cstats-kpi-${kpi.key}-delta`}>{badge.text}</EuiBadge>
              ) : (
                <EuiBadge color="hollow" data-test-subj={`cstats-kpi-${kpi.key}-delta`}>{t('campaign_stats.no_delta')}</EuiBadge>
              )}
            </EuiFlexItem>
            <EuiFlexItem grow={false}>
              <EuiText size="xs" color="subdued">
                {t('campaign_stats.previous_value', { campaign: compareLabel, value: kpi.format(previous[kpi.key]) })}
              </EuiText>
            </EuiFlexItem>
          </EuiFlexGroup>
        )}
      </EuiStat>
    </EuiPanel>
  )
}

function ExportButton({ table, onClick, disabled }) {
  const { t } = useTranslation()
  return (
    <EuiButton size="s" iconType="exportAction" onClick={onClick} isDisabled={disabled} data-test-subj={`cstats-export-${table}`}>
      {t('campaign_stats.export_csv')}
    </EuiButton>
  )
}

export default function CampaignStatsTab() {
  const { t } = useTranslation()
  const chartBaseTheme = useChartBaseTheme()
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

  useEffect(() => {
    let mounted = true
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
  }, [])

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

  const retry = useCallback(() => setReload((value) => value + 1), [])
  const error = loadError ? describeError(loadError, t('campaign_stats.load_failed')) : ''
  const zonesErrorText = zonesError ? describeError(zonesError, t('campaign_stats.load_failed')) : ''

  const campaignOptions = useMemo(() => (campaigns || []).map((campaign) => ({
    value: campaign.id,
    inputDisplay: campaign.label,
    dropdownDisplay: campaign.is_current ? `${campaign.label} · ${t('campaign_stats.current')}` : campaign.label,
    'data-test-subj': `cstats-campaign-option-${campaign.id}`,
  })), [campaigns, t])
  const compareOptions = useMemo(() => [
    { value: NO_COMPARE, inputDisplay: t('campaign_stats.no_compare'), 'data-test-subj': 'cstats-compare-option-none' },
    ...(campaigns || []).filter((campaign) => campaign.id !== campaignId).map((campaign) => ({
      value: campaign.id, inputDisplay: campaign.label, 'data-test-subj': `cstats-compare-option-${campaign.id}`,
    })),
  ], [campaigns, campaignId, t])

  const [currentRow, previousRow] = comparison?.campaigns || []
  const compareLabel = previousRow?.label || ''
  const lines = overlaySeries(daily, metric)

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
    ...millingColumns,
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
    return <EuiCallOut title={t('campaign_stats.no_campaigns')} iconType="iInCircle" data-test-subj="cstats-empty" />
  }

  return (
    <div data-test-subj="cstats-panel">
      <EuiFlexGroup gutterSize="m" alignItems="flexEnd" wrap>
        <EuiFlexItem grow={false} style={{ minWidth: 200 }}>
          <EuiFormRow label={t('campaign_stats.campaign')}>
            <EuiSuperSelect
              options={campaignOptions}
              valueOfSelected={campaignId ?? undefined}
              onChange={(value) => {
                setCampaignId(value)
                if (value === compare) setCompareId(previousCampaignId(campaigns, value) ?? NO_COMPARE)
              }}
              isLoading={!campaigns}
              data-test-subj="cstats-campaign"
            />
          </EuiFormRow>
        </EuiFlexItem>
        <EuiFlexItem grow={false} style={{ minWidth: 200 }}>
          <EuiFormRow label={t('campaign_stats.compare')}>
            <EuiSuperSelect options={compareOptions} valueOfSelected={compareId} onChange={setCompareId} data-test-subj="cstats-compare" />
          </EuiFormRow>
        </EuiFlexItem>
        <EuiFlexItem grow={false}>
          <EuiFormRow hasEmptyLabelSpace>
            <EuiSwitch
              label={t('campaign_stats.same_date', { date: formatAsOf(todayAsOf()) })}
              checked={sameDate}
              onChange={(event) => setSameDate(event.target.checked)}
              disabled={!compare}
              data-test-subj="cstats-as-of"
            />
          </EuiFormRow>
        </EuiFlexItem>
      </EuiFlexGroup>

      <EuiSpacer size="m" />
      {error && (
        <>
          <EuiCallOut color="danger" iconType="error" title={error} data-test-subj="cstats-error">
            <EuiButton size="s" color="danger" iconType="refresh" onClick={retry} data-test-subj="cstats-retry">{t('campaign_stats.retry')}</EuiButton>
          </EuiCallOut>
          <EuiSpacer size="m" />
        </>
      )}
      {currentRow && (
        <EuiText size="s" color="subdued" data-test-subj="cstats-period">
          {t('campaign_stats.period', { campaign: currentRow.label, from: formatDay(currentRow.date_from), to: formatDay(currentRow.date_to) })}
          {previousRow ? ` · ${t('campaign_stats.period_compare', { campaign: previousRow.label, from: formatDay(previousRow.date_from), to: formatDay(previousRow.date_to) })}` : ''}
        </EuiText>
      )}
      <EuiSpacer size="s" />

      <EuiFlexGrid columns={4} gutterSize="m">
        {KPIS.map((kpi) => (
          <EuiFlexItem key={kpi.key}>
            <KpiTile
              kpi={kpi}
              current={currentRow?.kpis}
              previous={previousRow?.kpis}
              delta={currentRow?.delta?.[kpi.key]}
              loading={loading && !currentRow}
              compareLabel={compareLabel}
            />
          </EuiFlexItem>
        ))}
      </EuiFlexGrid>

      <EuiSpacer size="l" />
      <EuiPanel paddingSize="m" hasBorder>
        <EuiFlexGroup alignItems="center" justifyContent="spaceBetween" wrap>
          <EuiFlexItem grow={false}>
            <EuiTitle size="xs"><h2>{t('campaign_stats.chart_title')}</h2></EuiTitle>
          </EuiFlexItem>
          <EuiFlexItem grow={false}>
            <EuiButtonGroup
              legend={t('campaign_stats.chart_metric')}
              options={CHART_METRICS.map((id) => ({ id, label: t(`campaign_stats.metric.${id}`), 'data-test-subj': `cstats-chart-metric-${id}` }))}
              idSelected={metric}
              onChange={setMetric}
              buttonSize="compressed"
              data-test-subj="cstats-chart-metric"
            />
          </EuiFlexItem>
        </EuiFlexGroup>
        <EuiSpacer size="s" />
        <div data-test-subj="cstats-chart">
          <EuiSkeletonRectangle isLoading={loading && daily.length === 0} width="100%" height={280} borderRadius="m" contentAriaLabel={t('campaign_stats.chart_title')}>
            <Chart size={{ height: 280 }}>
              {/* the EUI chart theme (light/dark): its palette gives each campaign its color */}
              <Settings baseTheme={chartBaseTheme} showLegend={lines.length > 1} legendPosition={Position.Bottom} />
              {lines.map((line) => (
                <LineSeries
                  key={line.label}
                  id={`cstats-line-${line.label}`}
                  name={line.label}
                  data={line.data}
                  xAccessor="x"
                  yAccessors={['y']}
                  xScaleType="linear"
                  yScaleType="linear"
                />
              ))}
              <Axis id="x" position={Position.Bottom} title={t('campaign_stats.day_of_campaign')} tickFormat={(value) => formatNumber(value, { maximumFractionDigits: 0 })} />
              <Axis id="y" position={Position.Left} ticks={4} title={t(`campaign_stats.metric_axis.${metric}`)} tickFormat={(value) => formatNumber(value, { maximumFractionDigits: 0 })} />
            </Chart>
          </EuiSkeletonRectangle>
        </div>
      </EuiPanel>

      <EuiSpacer size="l" />
      <EuiTitle size="xs"><h2>{t('campaign_stats.customers_title')}</h2></EuiTitle>
      <EuiSpacer size="s" />
      <div data-test-subj="cstats-customers">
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
      </div>

      <EuiSpacer size="l" />
      <EuiFlexGroup alignItems="center" justifyContent="spaceBetween" wrap>
        <EuiFlexItem grow={false}>
          <EuiTitle size="xs"><h2>{t('campaign_stats.zones_title')}</h2></EuiTitle>
        </EuiFlexItem>
        <EuiFlexItem grow={false}>
          <EuiButtonGroup
            legend={t('campaign_stats.zone_by')}
            options={ZONE_KINDS.map((id) => ({ id, label: t(`campaign_stats.zone.${id}`), 'data-test-subj': `cstats-zone-by-${id}` }))}
            idSelected={zoneBy}
            onChange={setZoneBy}
            buttonSize="compressed"
            data-test-subj="cstats-zone-by"
          />
        </EuiFlexItem>
      </EuiFlexGroup>
      <EuiSpacer size="s" />
      <div data-test-subj="cstats-zones">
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
      </div>

      <EuiSpacer size="l" />
      <EuiTitle size="xs"><h2>{t('campaign_stats.cultivars_title')}</h2></EuiTitle>
      <EuiText size="xs" color="subdued"><p>{t('campaign_stats.cultivars_help')}</p></EuiText>
      <EuiSpacer size="s" />
      <div data-test-subj="cstats-cultivars">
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
      </div>
    </div>
  )
}

// "11-13" -> "13/11"
function formatAsOf(asOf) {
  const [month, day] = asOf.split('-')
  return `${day}/${month}`
}
