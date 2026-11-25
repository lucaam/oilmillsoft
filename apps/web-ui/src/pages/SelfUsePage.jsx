import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import {
  EuiBadge,
  EuiButton,
  EuiCallOut,
  EuiFilterButton,
  EuiFilterGroup,
  EuiFlexGroup,
  EuiFlexItem,
  EuiFlyout,
  EuiFlyoutBody,
  EuiFlyoutHeader,
  EuiFormRow,
  EuiHealth,
  EuiPageTemplate,
  EuiProgress,
  EuiSelect,
  EuiSpacer,
  EuiStat,
  EuiSuperSelect,
  EuiText,
  EuiTitle,
} from '@elastic/eui'
import DataTable from '../components/DataTable'
import ComplianceBadges from '../features/compliance/ComplianceBadges'
import CustomerCompliancePanel from '../features/compliance/CustomerCompliancePanel'
import { DESTINATIONS, FASCICOLO_STATUSES, STATUSES, STATUS_COLOR, complianceErrorText, progressOf } from '../features/compliance/complianceModel'
import useLayoutMode, { TOUCH_TARGET } from '../hooks/useLayoutMode'
import { apiFetch, apiFetchBlob, nextPagePath, onDataChanged } from '../lib/api'
import { formatKg } from '../lib/format'

// the server's cap for this view: a campaign's customers in one request, evaluated together
const PAGE_SIZE = 5000
const HEALTH = { red: 'danger', yellow: 'warning', green: 'success' }

// The query string of the server's filters (the search is done here, on the rows).
function queryOf({ campaign, status, fascicolo, destination }) {
  const params = new URLSearchParams()
  if (campaign) params.set('campaign', campaign)
  if (status) params.set('status', status)
  if (fascicolo) params.set('fascicolo', fascicolo)
  if (destination) params.set('destination', destination)
  return params.toString()
}

// Every row of the view and the first page's data: campaign, campaigns, threshold and the counts
// per status. Normally one request; beyond the cap the next pages follow, and a customer that
// moved between two pages meanwhile is listed once.
async function fetchView(filters) {
  const query = queryOf(filters)
  let next = `/compliance/self-use/?${query}${query ? '&' : ''}page_size=${PAGE_SIZE}`
  let meta = null
  const rows = new Map()
  while (next) {
    const page = await apiFetch(next)
    meta = meta || page
    for (const row of page?.results || []) if (!rows.has(row.customer_id)) rows.set(row.customer_id, row)
    next = nextPagePath(page?.next)
  }
  return { meta, rows: [...rows.values()] }
}

function filenameOf(headers, fallback) {
  const match = /filename="?([^";]+)"?/.exec(headers?.get?.('Content-Disposition') || '')
  return match ? match[1] : fallback
}

// "Autoconsumo" (docs/specs/amministrazione-sian-pacchetti.md §3.5), route /self_use for the
// STAFF: one row per customer of the campaign with the oil loaded at this mill, milled elsewhere,
// the prudent forecast, the total against the fascicolo threshold, the residual and the status
// (red: fascicolo required, yellow: near the threshold, green). The office's Excel file, kept up
// to date by the server. Filters: campaign, status (chips), fascicolo and destination on the
// server; the search on the rows (DataTable). The CSV comes from the server (never a CF or a
// CUAA). A row opens the customer's "Conformità" panel in a flyout. Refreshed on the queue and
// compliance events.
export default function SelfUsePage({ user }) {
  const { t } = useTranslation()
  const { touch } = useLayoutMode()
  const target = touch ? TOUCH_TARGET : undefined
  const [filters, setFilters] = useState({ campaign: null, status: null, fascicolo: '', destination: '' })
  const [view, setView] = useState({ meta: null, rows: [] })
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [stale, setStale] = useState(null)
  const [exporting, setExporting] = useState(false)
  const [exportError, setExportError] = useState('')
  const [openCustomer, setOpenCustomer] = useState(null)
  const generation = useRef(0)

  const load = useCallback(async () => {
    const mine = ++generation.current
    setLoading(true)
    setError('')
    try {
      const result = await fetchView(filters)
      if (mine !== generation.current) return
      setView(result)
      setStale(new Date())
    } catch (loadError) {
      if (mine === generation.current) setError(complianceErrorText(t, loadError, 'compliance.selfuse.load_failed'))
    } finally {
      if (mine === generation.current) setLoading(false)
    }
  }, [filters, t])

  useEffect(() => {
    load()
  }, [load])

  const loadRef = useRef(load)
  loadRef.current = load
  useEffect(() => {
    let timer = null
    const stop = onDataChanged(['queue.', 'compliance.'], () => {
      clearTimeout(timer)
      timer = setTimeout(() => loadRef.current(), 500)
    })
    return () => {
      clearTimeout(timer)
      stop()
    }
  }, [])

  const set = (field, value) => setFilters((previous) => ({ ...previous, [field]: value }))
  const meta = view.meta
  const stats = meta?.stats || { red: 0, yellow: 0, green: 0 }

  const exportCsv = async () => {
    setExporting(true)
    setExportError('')
    try {
      const query = queryOf(filters)
      const { blob, headers } = await apiFetchBlob(`/compliance/self-use/export.csv${query ? `?${query}` : ''}`)
      const url = URL.createObjectURL(blob)
      const link = document.createElement('a')
      link.href = url
      link.download = filenameOf(headers, 'autoconsumo.csv')
      document.body.appendChild(link)
      link.click()
      link.remove()
      setTimeout(() => URL.revokeObjectURL(url), 1000)
    } catch (exportFailure) {
      setExportError(complianceErrorText(t, exportFailure, 'compliance.selfuse.export_failed'))
    } finally {
      setExporting(false)
    }
  }

  const columns = useMemo(() => [
    { field: 'customer_number', name: t('compliance.selfuse.customer_number'), width: '8rem' },
    {
      field: 'display_name',
      name: t('compliance.selfuse.customer'),
      render: (name, row) => (
        <span>
          {name}
          {row.group_size > 1 && (
            <>
              {' '}
              <EuiBadge color="hollow" title={t('compliance.selfuse.same_cuaa_help', { count: row.group_size })} data-test-subj={`selfuse-same-cuaa-${row.customer_id}`}>
                {t('compliance.selfuse.same_cuaa')}
              </EuiBadge>
            </>
          )}
        </span>
      ),
    },
    {
      field: 'status',
      name: t('compliance.selfuse.status'),
      sortable: (row) => STATUSES.indexOf(row.status),
      render: (state, row) => (
        <EuiHealth color={HEALTH[state]} data-test-subj={`selfuse-status-${row.customer_id}`}>
          {state === 'green' && row.fascicolo_ok ? t('compliance.fascicolo_ok') : t(`compliance.status.${state}`)}
        </EuiHealth>
      ),
    },
    { field: 'loaded_kg', name: t('compliance.loaded_here'), dataType: 'number', render: (kg) => formatKg(kg) },
    { field: 'external_kg', name: t('compliance.external'), dataType: 'number', render: (kg) => formatKg(kg) },
    { field: 'forecast_kg', name: t('compliance.forecast'), dataType: 'number', render: (kg) => formatKg(kg) },
    {
      field: 'total_kg',
      name: t('compliance.total'),
      dataType: 'number',
      render: (kg, row) => {
        const progress = progressOf(kg, row.threshold_kg)
        return (
          <div css={{ minWidth: '8rem' }}>
            <EuiText size="s"><span data-test-subj={`selfuse-total-${row.customer_id}`}>{formatKg(kg)}</span></EuiText>
            <EuiProgress value={progress.value} max={progress.max} size="xs" color={STATUS_COLOR[row.status]}
              aria-label={t('compliance.selfuse.progress', { total: formatKg(kg), threshold: formatKg(row.threshold_kg) })} />
          </div>
        )
      },
    },
    { field: 'residual_kg', name: t('compliance.residual'), dataType: 'number', render: (kg) => formatKg(kg) },
    {
      field: 'oil_destination',
      name: t('compliance.fields.destination'),
      defaultHidden: true,
      render: (value) => t(`compliance.destination.${value}`),
    },
    {
      field: 'fascicolo_status',
      name: t('compliance.fields.fascicolo'),
      render: (value) => t(`compliance.fascicolo.${value}`),
    },
    // a computed column (no field): it does not sort, and EUI takes no `sortable: false` here
    {
      id: 'codes',
      name: t('compliance.selfuse.codes'),
      render: (row) => <ComplianceBadges compliance={row.codes.filter((code) => code.severity === 'info')} user={user} context="selfuse" />,
    },
  ], [t, user])

  const campaignOptions = (meta?.campaigns || []).map((campaign) => ({
    value: String(campaign.id),
    inputDisplay: campaign.is_current ? t('compliance.campaign_current', { label: campaign.label }) : campaign.label,
    'data-test-subj': `selfuse-campaign-option-${campaign.id}`,
  }))

  const toolbar = (
    <EuiFlexGroup gutterSize="s" alignItems="flexEnd" wrap responsive={false}>
      <EuiFlexItem grow={false} css={{ minWidth: 180 }}>
        <EuiFormRow label={t('compliance.campaign')} display="rowCompressed">
          <EuiSuperSelect options={campaignOptions} valueOfSelected={meta?.campaign ? String(meta.campaign.id) : ''}
            onChange={(value) => set('campaign', Number(value))} compressed isLoading={!meta}
            data-test-subj="selfuse-filter-campaign" />
        </EuiFormRow>
      </EuiFlexItem>
      <EuiFlexItem grow={false}>
        <EuiFormRow label={t('compliance.selfuse.status')} display="rowCompressed">
          <EuiFilterGroup compressed data-test-subj="selfuse-filter-status">
            {STATUSES.map((state) => (
              <EuiFilterButton key={state} hasActiveFilters={filters.status === state} withNext={state !== 'green'}
                onClick={() => set('status', filters.status === state ? null : state)} numFilters={stats[state]}
                isSelected={filters.status === state} data-test-subj={`selfuse-filter-status-${state}`}>
                {t(`compliance.status.${state}`)}
              </EuiFilterButton>
            ))}
          </EuiFilterGroup>
        </EuiFormRow>
      </EuiFlexItem>
      <EuiFlexItem grow={false}>
        <EuiFormRow label={t('compliance.fields.fascicolo')} display="rowCompressed">
          <EuiSelect compressed value={filters.fascicolo} onChange={(event) => set('fascicolo', event.target.value)}
            options={[{ value: '', text: t('compliance.selfuse.all') }, ...FASCICOLO_STATUSES.map((value) => ({ value, text: t(`compliance.fascicolo.${value}`) }))]}
            data-test-subj="selfuse-filter-fascicolo" />
        </EuiFormRow>
      </EuiFlexItem>
      <EuiFlexItem grow={false}>
        <EuiFormRow label={t('compliance.fields.destination')} display="rowCompressed">
          <EuiSelect compressed value={filters.destination} onChange={(event) => set('destination', event.target.value)}
            options={[{ value: '', text: t('compliance.selfuse.all') }, ...DESTINATIONS.map((value) => ({ value, text: t(`compliance.destination.${value}`) }))]}
            data-test-subj="selfuse-filter-destination" />
        </EuiFormRow>
      </EuiFlexItem>
    </EuiFlexGroup>
  )

  return (
    <>
      <EuiPageTemplate.Header
        pageTitle={t('nav.self_use')}
        description={t('compliance.selfuse.description', { threshold: meta ? formatKg(meta.threshold_kg) : '…' })}
        rightSideItems={[
          <EuiButton key="export" iconType="exportAction" isLoading={exporting} onClick={exportCsv} css={target} data-test-subj="selfuse-export">
            {t('compliance.selfuse.export')}
          </EuiButton>,
        ]}
      />
      <EuiPageTemplate.Section>
        <EuiFlexGroup gutterSize="l" responsive={false} wrap data-test-subj="selfuse-stats">
          {STATUSES.map((state) => (
            <EuiFlexItem key={state} grow={false} css={{ minWidth: '10rem' }}>
              <EuiStat title={String(stats[state])} description={t(`compliance.status.${state}`)} titleColor={STATUS_COLOR[state]}
                titleSize="m" isLoading={!meta && loading} data-test-subj={`selfuse-stats-${state}`} />
            </EuiFlexItem>
          ))}
        </EuiFlexGroup>
        <EuiSpacer size="m" />
        {exportError && (
          <>
            <EuiCallOut color="danger" iconType="error" size="s" title={exportError} onDismiss={() => setExportError('')} data-test-subj="selfuse-export-error" />
            <EuiSpacer size="s" />
          </>
        )}
        <div data-test-subj="selfuse-table">
          <DataTable
            tableId="self_use"
            items={view.rows}
            itemId="customer_id"
            columns={columns}
            toolbar={toolbar}
            loading={loading && view.rows.length === 0}
            error={error || null}
            onRetry={load}
            stale={stale}
            caption={t('nav.self_use')}
            rowHeader="customer_number"
            searchProps={{ placeholder: t('compliance.selfuse.search'), 'aria-label': t('compliance.selfuse.search'), 'data-test-subj': 'selfuse-search' }}
            noItemsMessage={t('compliance.selfuse.empty')}
            primaryAction={() => ({
              name: t('compliance.selfuse.open_customer'),
              icon: 'inspect',
              onClick: (row) => setOpenCustomer(row),
              'data-test-subj': 'selfuse-open-customer',
            })}
            rowProps={(row) => ({ 'data-test-subj': `selfuse-row-${row.customer_id}` })}
          />
        </div>
      </EuiPageTemplate.Section>
      {openCustomer && (
        <EuiFlyout onClose={() => setOpenCustomer(null)} size="m" ownFocus aria-labelledby="selfuse-customer-title" data-test-subj="selfuse-customer-flyout">
          <EuiFlyoutHeader hasBorder>
            <EuiTitle size="m"><h2 id="selfuse-customer-title">{`${openCustomer.customer_number} · ${openCustomer.display_name}`}</h2></EuiTitle>
            <EuiText size="s" color="subdued"><p>{t('compliance.tab')}</p></EuiText>
          </EuiFlyoutHeader>
          <EuiFlyoutBody>
            <CustomerCompliancePanel
              customer={{ id: openCustomer.customer_id, customer_number: openCustomer.customer_number }}
              campaignId={meta?.campaign && !meta.campaign.is_current ? meta.campaign.id : null}
              user={user}
              onChanged={() => load()}
            />
          </EuiFlyoutBody>
        </EuiFlyout>
      )}
    </>
  )
}
