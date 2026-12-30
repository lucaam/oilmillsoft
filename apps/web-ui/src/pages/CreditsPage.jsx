import { useCallback, useEffect, useMemo, useState } from 'react'
import { ActionIcon, Box, Button, Group, NativeSelect, Paper, SimpleGrid, Stack, Switch, Text, Tooltip } from '@mantine/core'
import { IconChevronDown, IconChevronRight, IconDownload, IconMail } from '@tabler/icons-react'
import { useTranslation } from 'react-i18next'
import { useSearchParams } from 'react-router-dom'
import { can } from '../capabilities'
import CustomerAccountPanel from '../features/credits/CustomerAccountPanel'
import FiscalDocumentsTab from '../features/credits/FiscalDocumentsTab'
import PaymentFlyout from '../features/credits/PaymentFlyout'
import { downloadCsv, errorText, warningText } from '../features/credits/creditsApi'
import { SEVERITY_TONE } from '../features/compliance/complianceModel'
import PaymentReminderAction from '../features/notifications/PaymentReminderAction'
import { apiFetch, onDataChanged } from '../lib/api'
import { formatDate, formatEuro, millToday } from '../lib/format'
import { useConnectivity } from '../offline/ConnectivityProvider'
import { DataTable, DecimalInput, EmptyState, ErrorAlert, Page, StatusBadge, notify, useTabParam } from '../ui'

const TABS = ['credits', 'documents']
const STATUSES = ['with_residual', 'overdue', 'not_overdue', 'all']
const TYPES = ['', 'person', 'company', 'unknown']
// the rows of the list are computed on the server for the filters: all of them are read, then
// searched, sorted and paged here
const PAGE_SIZE = 200
const SEARCH_FIELDS = ['customer.customer_number', 'customer.full_name']
const NO_FILTERS = { status: 'with_residual', campaign: '', member: '', type: '', min_days: '', min_residual: '', no_document: false }
const MEMBERS = ['', 'true', 'false']
const DIGITS = /^\d+$/
const AMOUNT = /^\d+([.,]\d{1,2})?$/

// The filters a link may carry (`/credits?status=overdue`, the staff alerts): only valid values,
// the others keep their default. They stay in the address while they change.
function filtersFromParams(params) {
  const value = (key) => params.get(key) ?? ''
  return {
    status: STATUSES.includes(value('status')) ? value('status') : NO_FILTERS.status,
    campaign: DIGITS.test(value('campaign')) ? value('campaign') : '',
    member: MEMBERS.includes(value('member')) ? value('member') : '',
    type: TYPES.includes(value('type')) ? value('type') : '',
    min_days: DIGITS.test(value('min_days')) ? value('min_days') : '',
    min_residual: AMOUNT.test(value('min_residual')) ? value('min_residual') : '',
    no_document: ['1', 'true'].includes(value('no_document')),
  }
}

function writeFilters(params, filters) {
  const next = new URLSearchParams(params)
  for (const [key, fallback] of Object.entries(NO_FILTERS)) {
    const current = filters[key]
    if (current === fallback || current === '') next.delete(key)
    else next.set(key, current === true ? '1' : String(current))
  }
  return next
}

// A warning of the row (`credits-warning-<code>`); one the UI does not know reads as a generic
// warning, its code in the tooltip.
function WarningBadge({ warning }) {
  const { t } = useTranslation()
  const text = warningText(t, warning)
  const badge = (
    <StatusBadge tone={SEVERITY_TONE[warning.severity] ?? 'warning'} tabIndex={text ? undefined : 0} data-test-subj={`credits-warning-${warning.code}`}>
      {text ?? t('credits.warning_other')}
    </StatusBadge>
  )
  return text ? badge : <Tooltip label={warning.code}>{badge}</Tooltip>
}

function Stat({ label, value, color, children, ...rest }) {
  return (
    <Paper withBorder p="sm" {...rest}>
      <Text size="xs" c="dimmed">{label}</Text>
      <Text fw={700} size="lg" c={color}>{value}</Text>
      {children}
    </Paper>
  )
}

// Today's cash by method, a tile of the header: { summary, error, reload }. A failed read leaves
// the tile at "—" and the list unaffected; the page shows the error.
function useCashToday() {
  const [state, setState] = useState({ summary: null, error: null })
  const reload = useCallback(() => {
    apiFetch(`/credits/cash-summary/?date=${millToday()}`)
      .then((summary) => setState({ summary, error: null }))
      .catch((error) => setState({ summary: null, error }))
  }, [])
  useEffect(() => { reload() }, [reload])
  useEffect(() => onDataChanged(['payment.'], reload), [reload])
  return { ...state, reload }
}

function CashToday({ summary }) {
  const { t } = useTranslation()
  return (
    <Stat label={t('credits.page.today')} value={summary ? formatEuro(summary.total) : '—'} data-test-subj="credits-stat-today">
      {summary && summary.methods.length > 0 && (
        <Stack gap={0}>
          {summary.methods.map((entry) => (
            <Text key={entry.method} size="xs" c="dimmed">{t(`credits.methods.${entry.method}`)}: {entry.count} · {formatEuro(entry.amount)}</Text>
          ))}
          {Number(summary.undocumented) > 0 && <Text size="xs" c="dimmed">{t('credits.page.undocumented', { amount: formatEuro(summary.undocumented) })}</Text>}
        </Stack>
      )}
    </Stat>
  )
}

function CreditsTab({ user }) {
  const { t } = useTranslation()
  const { online } = useConnectivity()
  const [searchParams, setSearchParams] = useSearchParams()
  const [filters, setFilters] = useState(() => filtersFromParams(searchParams))
  const [search, setSearch] = useState('')
  const [campaigns, setCampaigns] = useState([])
  const [campaignsError, setCampaignsError] = useState(null)
  const cash = useCashToday()
  const [rows, setRows] = useState([])
  const [totals, setTotals] = useState(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [expanded, setExpanded] = useState({})
  const [selectedCredits, setSelectedCredits] = useState([])
  const [paying, setPaying] = useState(null)

  // without the campaigns the filter offers "all campaigns" only, and the page says why
  const loadCampaigns = useCallback(() => {
    apiFetch('/campaigns/')
      .then((body) => {
        setCampaigns(body?.results || [])
        setCampaignsError(null)
      })
      .catch((err) => {
        setCampaigns([])
        setCampaignsError(err)
      })
  }, [])
  useEffect(() => { loadCampaigns() }, [loadCampaigns])

  const query = useMemo(() => {
    const params = new URLSearchParams({ status: filters.status })
    for (const key of ['campaign', 'member', 'type', 'min_days', 'min_residual']) {
      if (String(filters[key]).trim()) params.set(key, String(filters[key]).trim())
    }
    if (filters.no_document) params.set('no_document', '1')
    return params
  }, [filters])

  const load = useCallback(async () => {
    setLoading(true)
    try {
      const loaded = []
      let first = null
      for (let page = 1; ; page += 1) {
        const params = new URLSearchParams(query)
        params.set('page', String(page))
        params.set('page_size', String(PAGE_SIZE))
        const data = await apiFetch(`/credits/?${params}`)
        first = first ?? data
        loaded.push(...(data?.results ?? []))
        if (!(data?.results ?? []).length || loaded.length >= (data?.count ?? 0)) break
      }
      setRows(loaded)
      setTotals(first?.totals ?? null)
      setError('')
    } catch (err) {
      setError(errorText(err, 'credits.page.load_failed'))
    } finally {
      setLoading(false)
    }
  }, [query])

  useEffect(() => { load() }, [load])
  useEffect(() => onDataChanged(['payment.', 'credit.', 'reconciliation.'], () => load()), [load])

  const set = (key, value) => {
    const next = { ...filters, [key]: value }
    setFilters(next)
    setSearchParams((previous) => writeFilters(previous, next), { replace: true })
  }

  const exportCsv = async () => {
    const params = new URLSearchParams(query)
    if (search.trim()) params.set('q', search.trim())
    try {
      await downloadCsv(`/credits/export.csv?${params}`, 'crediti.csv')
    } catch (err) {
      notify.error(errorText(err, 'credits.page.export_failed'))
    }
  }

  const toggle = (row) => setExpanded((previous) => {
    const next = { ...previous }
    if (next[row.customer.id]) delete next[row.customer.id]
    else next[row.customer.id] = <CustomerAccountPanel customer={row.customer} user={user} onChanged={load} compact />
    return next
  })

  const columns = [
    {
      name: t('credits.page.expand'),
      isExpander: true,
      hideable: false,
      render: (row) => (
        <ActionIcon variant="subtle" color="gray" aria-label={t('credits.page.expand')} aria-expanded={Boolean(expanded[row.customer.id])}
          onClick={() => toggle(row)} data-test-subj={`credits-row-expand-${row.customer.id}`}>
          {expanded[row.customer.id] ? <IconChevronDown size={18} /> : <IconChevronRight size={18} />}
        </ActionIcon>
      ),
    },
    { field: 'customer.customer_number', name: t('credits.columns.customer'), sortable: true, render: (_number, row) => (
      <Group gap={6} wrap="nowrap">
        <span><strong>{row.customer.customer_number}</strong> {row.customer.full_name}</span>
        {row.customer.is_member && <StatusBadge tone="neutral">{t('credits.page.member')}</StatusBadge>}
      </Group>
    ) },
    { field: 'customer.kind', name: t('credits.columns.type'), defaultHidden: true, render: (kind) => t(`credits.kinds.${kind}`) },
    { field: 'open_partite', name: t('credits.columns.open_partite'), dataType: 'number', defaultHidden: true },
    { field: 'charged', name: t('credits.columns.charged'), align: 'right', render: (value) => formatEuro(value) },
    { field: 'paid', name: t('credits.columns.paid'), align: 'right', render: (value) => formatEuro(value) },
    { field: 'residual', name: t('credits.columns.residual'), align: 'right', render: (value) => <span data-test-subj="credits-row-residual">{formatEuro(value)}</span> },
    { field: 'advances', name: t('credits.columns.advances'), align: 'right', defaultHidden: true, render: (value) => formatEuro(value) },
    { field: 'oldest_due_date', name: t('credits.columns.oldest_due'), render: (value, row) => (
      <Group gap={6} wrap="nowrap">
        {formatDate(value)}
        {row.overdue_days > 0 && <StatusBadge tone="danger">{t('credits.badge.overdue', { count: row.overdue_days })}</StatusBadge>}
      </Group>
    ) },
    { field: 'last_payment_on', name: t('credits.columns.last_payment'), defaultHidden: true, render: (value) => formatDate(value) },
    { field: 'warnings', name: t('credits.columns.warnings'), render: (warnings) => (
      <Group gap={4} wrap="wrap">
        {warnings.map((warning) => <WarningBadge key={warning.code} warning={warning} />)}
      </Group>
    ) },
  ]

  const primaryAction = can(user, 'payments.write')
    ? () => ({ name: t('credits.record_payment'), isDisabled: !online, onClick: (row) => setPaying(row.customer), 'data-test-subj': 'credits-register-payment' })
    : undefined
  const actions = [{
    name: t('notices.reminder_open'),
    available: (row) => row.open_credits.length > 0,
    render: (row) => <PaymentReminderAction credits={row.open_credits} user={user} onSent={load} />,
  }]
  const bulkActions = can(user, 'credits.remind') ? [{
    name: t('credits.page.remind_selected'),
    icon: IconMail,
    'data-test-subj': 'credits-bulk-remind',
    onClick: (selected) => setSelectedCredits(selected.flatMap((row) => row.open_credits)),
  }] : []

  const filterBar = (
    <Group gap="sm" align="flex-end" wrap="wrap">
      <NativeSelect label={t('credits.filters.status')} data={STATUSES.map((value) => ({ value, label: t(`credits.filters.statuses.${value}`) }))}
        value={filters.status} onChange={(event) => set('status', event.currentTarget.value)} data-test-subj="credits-filter-status" />
      <NativeSelect label={t('credits.campaign')}
        data={[{ value: '', label: t('credits.all_campaigns') }, ...campaigns.map((item) => ({ value: String(item.id), label: item.label }))]}
        value={filters.campaign} onChange={(event) => set('campaign', event.currentTarget.value)} data-test-subj="credits-filter-campaign" />
      <NativeSelect label={t('credits.filters.member')}
        data={[{ value: '', label: t('credits.filters.any') }, { value: 'true', label: t('credits.filters.members') }, { value: 'false', label: t('credits.filters.non_members') }]}
        value={filters.member} onChange={(event) => set('member', event.currentTarget.value)} data-test-subj="credits-filter-member" />
      <NativeSelect label={t('credits.columns.type')} data={TYPES.map((value) => ({ value, label: value ? t(`credits.kinds.${value}`) : t('credits.filters.any') }))}
        value={filters.type} onChange={(event) => set('type', event.currentTarget.value)} data-test-subj="credits-filter-type" />
      <DecimalInput label={t('credits.filters.min_days')} value={filters.min_days} w={120} onChange={(value) => set('min_days', value)}
        data-test-subj="credits-filter-min-days" />
      <DecimalInput label={t('credits.filters.min_residual')} value={filters.min_residual} unit="€" w={140} onChange={(value) => set('min_residual', value)}
        data-test-subj="credits-filter-min-residual" />
      <Switch label={t('credits.filters.no_document')} checked={filters.no_document} onChange={(event) => set('no_document', event.currentTarget.checked)}
        mb={8} data-test-subj="credits-filter-no-document" />
    </Group>
  )

  return (
    <Stack gap="md">
      <SimpleGrid cols={{ base: 2, md: 4 }} spacing="sm">
        <Stat label={t('credits.page.total_residual')} value={formatEuro(totals?.residual)} data-test-subj="credits-stat-residual" />
        <Stat label={t('credits.page.total_overdue')} value={formatEuro(totals?.overdue)} color="red" data-test-subj="credits-stat-overdue" />
        <Stat label={t('credits.page.customers_overdue')} value={String(totals?.customers_overdue ?? '—')} data-test-subj="credits-stat-customers-overdue" />
        <CashToday summary={cash.summary} />
      </SimpleGrid>
      <ErrorAlert error={cash.error} title={t('credits.page.cash_failed')} onRetry={cash.reload} data-test-subj="credits-cash-error" />
      <ErrorAlert error={campaignsError} title={t('credits.page.campaigns_failed')} onRetry={loadCampaigns} data-test-subj="credits-campaigns-error" />
      {/* credits, payments and documents are gross */}
      <Text size="xs" c="dimmed" data-test-subj="credits-vat-note">{t('credits.amounts_vat_included')}</Text>
      <Group justify="flex-end" gap="sm">
        {selectedCredits.length > 0 && (
          <PaymentReminderAction credits={selectedCredits} user={user} bulk onSent={() => { setSelectedCredits([]); load() }} />
        )}
        <Button variant="default" leftSection={<IconDownload size={16} />} onClick={exportCsv} data-test-subj="credits-export">{t('credits.page.export')}</Button>
      </Group>
      <Box data-test-subj="credits-table">
        <DataTable
          tableId="credits"
          items={rows}
          itemId={(row) => row.customer.id}
          columns={columns}
          toolbar={filterBar}
          searchFields={SEARCH_FIELDS}
          searchProps={{ placeholder: t('credits.filters.search'), 'aria-label': t('credits.filters.search'), 'data-test-subj': 'credits-filter-search' }}
          onSearchChange={setSearch}
          primaryAction={primaryAction}
          actions={actions}
          bulkActions={bulkActions}
          itemIdToExpandedRowMap={expanded}
          loading={loading}
          error={error ? <span data-test-subj="credits-load-error">{error}</span> : null}
          onRetry={load}
          rowProps={(row) => ({ 'data-test-subj': `credits-row-${row.customer.id}` })}
          noItemsMessage={<EmptyState title={t('credits.page.empty')} data-test-subj="credits-empty" />}
          caption={t('credits.page.tab_credits')}
        />
      </Box>
      {paying && <PaymentFlyout customer={paying} onClose={() => setPaying(null)} onSaved={load} />}
    </Stack>
  )
}

// The open credits, for the STAFF: the totals and today's cash by method, one row per customer
// with the filters of the server, the expanded row with the customer's credits and payments,
// recording a payment, the reminders (per row and for the selected rows), the CSV export; the tab
// of the fiscal documents. Amounts never leave the office: nothing goes to localStorage.
export default function CreditsPage({ user }) {
  const { t } = useTranslation()
  const [tab, setTab] = useTabParam(TABS)
  return (
    <Page
      title={t('nav.credits')}
      description={t('credits.page.description')}
      help="credits"
      tab={tab}
      tabs={[
        { value: 'credits', label: t('credits.page.tab_credits'), 'data-test-subj': 'credits-tab-credits' },
        { value: 'documents', label: t('credits.page.tab_documents'), 'data-test-subj': 'credits-tab-documents' },
      ]}
      onTabChange={setTab}
      data-test-subj="credits-page"
    >
      {tab === 'credits' ? <CreditsTab user={user} /> : <FiscalDocumentsTab user={user} />}
    </Page>
  )
}
