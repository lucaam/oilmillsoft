import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Badge, Box, Button, Group, Input, NativeSelect, Paper, Progress, Skeleton, Text } from '@mantine/core'
import { IconFileExport, IconListSearch } from '@tabler/icons-react'
import ComplianceBadges from '../features/compliance/ComplianceBadges'
import CustomerCompliancePanel from '../features/compliance/CustomerCompliancePanel'
import { DESTINATIONS, FASCICOLO_STATUSES, STATUSES, complianceErrorText, progressOf } from '../features/compliance/complianceModel'
import { DataTable, ErrorAlert, FormDrawer, Page, StatusBadge } from '../ui'
import { apiFetch, nextPagePath, onDataChanged } from '../lib/api'
import { downloadApiFile } from '../lib/download'
import { formatKg } from '../lib/format'

// the server's cap for this view: a campaign's customers in one request, evaluated together
const PAGE_SIZE = 5000
// the tone of a status, and the theme colour of its count and its bar
const TONES = { red: 'danger', yellow: 'warning', green: 'success' }
const COLORS = { red: 'red', yellow: 'yellow', green: 'green' }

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

// "Autoconsumo", route /self_use for the STAFF: one row per customer of the campaign with the oil
// loaded at this mill, milled elsewhere, the prudent forecast, the total against the fascicolo
// threshold, the residual and the status (red: fascicolo required, yellow: near the threshold,
// green). Filters: campaign, status, fascicolo and destination on the server; the search on the
// rows. The CSV comes from the server (never a CF or a CUAA). A row opens the customer's
// "Conformità" panel. Refreshed on the queue and compliance events.
export default function SelfUsePage({ user }) {
  const { t } = useTranslation()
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
      await downloadApiFile(`/compliance/self-use/export.csv${query ? `?${query}` : ''}`, 'autoconsumo.csv')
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
              <Badge variant="outline" color="gray" title={t('compliance.selfuse.same_cuaa_help', { count: row.group_size })} data-test-subj={`selfuse-same-cuaa-${row.customer_id}`}>
                {t('compliance.selfuse.same_cuaa')}
              </Badge>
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
        <StatusBadge tone={TONES[state]} variant="dot" data-test-subj={`selfuse-status-${row.customer_id}`}>
          {state === 'green' && row.fascicolo_ok ? t('compliance.fascicolo_ok') : t(`compliance.status.${state}`)}
        </StatusBadge>
      ),
    },
    { field: 'loaded_kg', name: t('compliance.selfuse.columns.loaded'), dataType: 'number', render: (kg) => formatKg(kg) },
    { field: 'external_kg', name: t('compliance.external'), dataType: 'number', defaultHidden: true, render: (kg) => formatKg(kg) },
    { field: 'forecast_kg', name: t('compliance.forecast'), dataType: 'number', render: (kg) => formatKg(kg) },
    {
      field: 'total_kg',
      name: t('compliance.total'),
      dataType: 'number',
      render: (kg, row) => {
        const progress = progressOf(kg, row.threshold_kg)
        return (
          <Box miw="8rem">
            <Text size="sm" span data-test-subj={`selfuse-total-${row.customer_id}`}>{formatKg(kg)}</Text>
            <Progress value={progress.max ? (progress.value / progress.max) * 100 : 0} size="xs" mt={2} color={COLORS[row.status]}
              aria-label={t('compliance.selfuse.progress', { total: formatKg(kg), threshold: formatKg(row.threshold_kg) })} />
          </Box>
        )
      },
    },
    { field: 'residual_kg', name: t('compliance.residual'), dataType: 'number', defaultHidden: true, render: (kg) => formatKg(kg) },
    {
      field: 'oil_destination',
      name: t('compliance.selfuse.columns.destination'),
      defaultHidden: true,
      render: (value) => t(`compliance.destination.${value}`),
    },
    // hidden by default: the state names the fascicolo where it matters («Fascicolo presente»,
    // «Fascicolo richiesto»), and the table fits the page with the sidebar open
    {
      field: 'fascicolo_status',
      name: t('compliance.selfuse.columns.fascicolo'),
      defaultHidden: true,
      render: (value) => t(`compliance.fascicolo.${value}`),
    },
    // a computed column (no field): it does not sort
    {
      id: 'codes',
      name: t('compliance.selfuse.codes'),
      render: (row) => <ComplianceBadges compliance={row.codes.filter((code) => code.severity === 'info')} user={user} context="selfuse" />,
    },
  ], [t, user])

  const toolbar = (
    <Group gap="sm" align="flex-end" wrap="wrap">
      <NativeSelect label={t('compliance.campaign')} miw={180} value={meta?.campaign ? String(meta.campaign.id) : ''} disabled={!meta}
        onChange={(event) => set('campaign', Number(event.currentTarget.value))} data-test-subj="selfuse-filter-campaign">
        {!meta && <option value="">…</option>}
        {(meta?.campaigns || []).map((campaign) => (
          <option key={campaign.id} value={String(campaign.id)} data-test-subj={`selfuse-campaign-option-${campaign.id}`}>
            {campaign.is_current ? t('compliance.campaign_current', { label: campaign.label }) : campaign.label}
          </option>
        ))}
      </NativeSelect>
      <Input.Wrapper label={t('compliance.selfuse.status')}>
        <Button.Group data-test-subj="selfuse-filter-status">
          {STATUSES.map((state) => (
            <Button key={state} variant={filters.status === state ? 'light' : 'default'} aria-pressed={filters.status === state}
              onClick={() => set('status', filters.status === state ? null : state)}
              rightSection={<Badge size="sm" variant="light" color={COLORS[state]} circle={stats[state] < 10}>{stats[state]}</Badge>}
              data-test-subj={`selfuse-filter-status-${state}`}>
              {t(`compliance.status.${state}`)}
            </Button>
          ))}
        </Button.Group>
      </Input.Wrapper>
      <NativeSelect label={t('compliance.fields.fascicolo')} value={filters.fascicolo} onChange={(event) => set('fascicolo', event.currentTarget.value)}
        data={[{ value: '', label: t('compliance.selfuse.all') }, ...FASCICOLO_STATUSES.map((value) => ({ value, label: t(`compliance.fascicolo.${value}`) }))]}
        data-test-subj="selfuse-filter-fascicolo" />
      <NativeSelect label={t('compliance.fields.destination')} value={filters.destination} onChange={(event) => set('destination', event.currentTarget.value)}
        data={[{ value: '', label: t('compliance.selfuse.all') }, ...DESTINATIONS.map((value) => ({ value, label: t(`compliance.destination.${value}`) }))]}
        data-test-subj="selfuse-filter-destination" />
    </Group>
  )

  return (
    <Page
      title={t('nav.self_use')}
      description={t('compliance.selfuse.description', { threshold: meta ? formatKg(meta.threshold_kg) : '…' })}
      actions={(
        <Button variant="default" leftSection={<IconFileExport size={16} />} loading={exporting} onClick={exportCsv} data-test-subj="selfuse-export">
          {t('compliance.selfuse.export')}
        </Button>
      )}
      help="self_use"
    >
      <Group gap="md" wrap="wrap" data-test-subj="selfuse-stats">
        {STATUSES.map((state) => (
          <Paper key={state} withBorder p="sm" miw="10rem" data-test-subj={`selfuse-stats-${state}`}>
            {!meta && loading ? <Skeleton height={28} width={40} radius="sm" /> : <Text fz={28} fw={700} lh={1.2} c={COLORS[state]}>{String(stats[state])}</Text>}
            <Text size="sm" c="dimmed">{t(`compliance.status.${state}`)}</Text>
          </Paper>
        ))}
      </Group>
      <ErrorAlert error={exportError} withCloseButton onClose={() => setExportError('')} data-test-subj="selfuse-export-error" />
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
            icon: IconListSearch,
            onClick: (row) => setOpenCustomer(row),
            'data-test-subj': 'selfuse-open-customer',
          })}
          rowProps={(row) => ({ 'data-test-subj': `selfuse-row-${row.customer_id}` })}
        />
      </div>
      {openCustomer && (
        <FormDrawer size="lg" title={`${openCustomer.customer_number} · ${openCustomer.display_name}`} subtitle={t('compliance.tab')}
          onClose={() => setOpenCustomer(null)} data-test-subj="selfuse-customer-flyout">
          <CustomerCompliancePanel
            customer={{ id: openCustomer.customer_id, customer_number: openCustomer.customer_number }}
            campaignId={meta?.campaign && !meta.campaign.is_current ? meta.campaign.id : null}
            user={user}
            onChanged={() => load()}
          />
        </FormDrawer>
      )}
    </Page>
  )
}
