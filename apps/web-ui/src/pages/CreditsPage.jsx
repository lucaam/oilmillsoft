import { useCallback, useEffect, useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'
import {
  EuiBadge,
  EuiBasicTable,
  EuiButton,
  EuiButtonIcon,
  EuiCallOut,
  EuiEmptyPrompt,
  EuiFieldNumber,
  EuiFieldSearch,
  EuiFlexGroup,
  EuiFlexItem,
  EuiFormRow,
  EuiPageTemplate,
  EuiPanel,
  EuiSelect,
  EuiSpacer,
  EuiStat,
  EuiSwitch,
  EuiTab,
  EuiTabs,
  EuiText,
} from '@elastic/eui'
import { can } from '../capabilities'
import CustomerAccountPanel from '../features/credits/CustomerAccountPanel'
import FiscalDocumentsTab from '../features/credits/FiscalDocumentsTab'
import PaymentFlyout from '../features/credits/PaymentFlyout'
import { downloadCsv, errorText } from '../features/credits/creditsApi'
import PaymentReminderAction from '../features/notifications/PaymentReminderAction'
import { apiFetch, onDataChanged } from '../lib/api'
import { formatEuro, millToday } from '../lib/format'
import { useNotificationContext } from '../notifications/NotificationProvider'
import OnlineOnly from '../offline/OnlineOnly'

// The open credits (docs/specs/fase-2-pagamenti-e-limiti.md §2.8; amministrazione-sian-pacchetti.md
// §5.5), route /credits for the STAFF: the totals and today's cash by method, one row per
// customer (`credits-table`, `credits-row-<customerId>`) with filters, the expanded row with the
// customer's credits and payments, recording a payment (`credits-register-payment`), the
// reminders (WP-NOT's PaymentReminderAction, per row and in bulk), the CSV export; the tab
// "Documenti fiscali" (`credits-tab-documents`). Reloads on the staff events of payments,
// credits and the reconciliation. Amounts never leave the office: no localStorage.
const STATUSES = ['with_residual', 'overdue', 'not_overdue', 'all']
const TYPES = ['', 'person', 'company', 'unknown']
const PAGE_SIZE = 25

function CashToday() {
  const { t } = useTranslation()
  const [summary, setSummary] = useState(null)
  const load = useCallback(() => {
    apiFetch(`/credits/cash-summary/?date=${millToday()}`).then(setSummary).catch(() => setSummary(null))
  }, [])
  useEffect(() => { load() }, [load])
  useEffect(() => onDataChanged(['payment.'], load), [load])
  return (
    <EuiStat
      titleSize="s"
      title={summary ? formatEuro(summary.total) : '—'}
      description={t('credits.page.today')}
      data-test-subj="credits-stat-today"
    >
      {summary && summary.methods.length > 0 && (
        <EuiText size="xs" color="subdued">
          {summary.methods.map((entry) => (
            <div key={entry.method}>{t(`credits.methods.${entry.method}`)}: {entry.count} · {formatEuro(entry.amount)}</div>
          ))}
          {Number(summary.undocumented) > 0 && <div>{t('credits.page.undocumented', { amount: formatEuro(summary.undocumented) })}</div>}
        </EuiText>
      )}
    </EuiStat>
  )
}

function CreditsTab({ user }) {
  const { t } = useTranslation()
  const { addToast } = useNotificationContext()
  const [filters, setFilters] = useState({ status: 'with_residual', campaign: '', q: '', member: '', type: '', min_days: '', min_residual: '', no_document: false })
  const [campaigns, setCampaigns] = useState([])
  const [data, setData] = useState(null)
  const [page, setPage] = useState(0)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [expanded, setExpanded] = useState({})
  const [selection, setSelection] = useState([])
  const [paying, setPaying] = useState(null)

  useEffect(() => {
    apiFetch('/campaigns/').then((body) => setCampaigns(body?.results || [])).catch(() => setCampaigns([]))
  }, [])

  const query = useMemo(() => {
    const params = new URLSearchParams({ status: filters.status })
    for (const key of ['campaign', 'member', 'type', 'min_days', 'min_residual']) {
      if (String(filters[key]).trim()) params.set(key, String(filters[key]).trim())
    }
    if (filters.q.trim()) params.set('q', filters.q.trim())
    if (filters.no_document) params.set('no_document', '1')
    return params
  }, [filters])

  const load = useCallback(async () => {
    setLoading(true)
    const params = new URLSearchParams(query)
    params.set('page', String(page + 1))
    params.set('page_size', String(PAGE_SIZE))
    try {
      setData(await apiFetch(`/credits/?${params}`))
      setError('')
    } catch (err) {
      setError(errorText(err, 'credits.page.load_failed'))
    } finally {
      setLoading(false)
    }
  }, [query, page])

  useEffect(() => { load() }, [load])
  useEffect(() => onDataChanged(['payment.', 'credit.', 'reconciliation.'], () => load()), [load])

  const set = (key, value) => {
    setFilters((previous) => ({ ...previous, [key]: value }))
    setPage(0)
  }

  const exportCsv = async () => {
    try {
      await downloadCsv(`/credits/export.csv?${query}`, 'crediti.csv')
    } catch (err) {
      addToast({ title: errorText(err, 'credits.page.export_failed'), color: 'danger' })
    }
  }

  const rows = data?.results || []
  const toggle = (row) => setExpanded((previous) => {
    const next = { ...previous }
    if (next[row.customer.id]) delete next[row.customer.id]
    else next[row.customer.id] = <CustomerAccountPanel customer={row.customer} user={user} onChanged={load} compact />
    return next
  })

  const columns = [
    {
      width: '40px',
      isExpander: true,
      render: (row) => (
        <EuiButtonIcon
          iconType={expanded[row.customer.id] ? 'arrowDown' : 'arrowRight'}
          aria-label={t('credits.page.expand')}
          onClick={() => toggle(row)}
          data-test-subj={`credits-row-expand-${row.customer.id}`}
        />
      ),
    },
    { field: 'customer', name: t('credits.columns.customer'), render: (customer) => (
      <span>
        <strong>{customer.customer_number}</strong> {customer.full_name}
        {customer.is_member && <> <EuiBadge color="hollow">{t('credits.page.member')}</EuiBadge></>}
      </span>
    ) },
    { field: 'customer', name: t('credits.columns.type'), render: (customer) => t(`credits.kinds.${customer.kind}`) },
    { field: 'open_partite', name: t('credits.columns.open_partite') },
    { field: 'charged', name: t('credits.columns.charged'), render: (value) => formatEuro(value) },
    { field: 'paid', name: t('credits.columns.paid'), render: (value) => formatEuro(value) },
    { field: 'residual', name: t('credits.columns.residual'), render: (value) => <span data-test-subj="credits-row-residual">{formatEuro(value)}</span> },
    { field: 'advances', name: t('credits.columns.advances'), render: (value) => formatEuro(value) },
    { field: 'oldest_due_date', name: t('credits.columns.oldest_due'), render: (value, row) => (
      <>{value || '—'}{row.overdue_days > 0 && <> <EuiBadge color="danger">{t('credits.badge.overdue', { count: row.overdue_days })}</EuiBadge></>}</>
    ) },
    { field: 'last_payment_on', name: t('credits.columns.last_payment'), render: (value) => value || '—' },
    { field: 'warnings', name: t('credits.columns.warnings'), render: (warnings) => warnings.map((warning) => (
      <EuiBadge key={warning.code} color="warning">
        {t(`credits.warnings.${warning.code}`, { count: warning.count ?? 1, defaultValue: warning.code })}
      </EuiBadge>
    )) },
    {
      name: t('credits.columns.actions'),
      render: (row) => (
        <EuiFlexGroup gutterSize="xs" responsive={false} wrap>
          {can(user, 'payments.write') && (
            <EuiFlexItem grow={false}>
              <OnlineOnly showReason={false}>
                <EuiButton size="s" onClick={() => setPaying(row.customer)} data-test-subj="credits-register-payment">{t('credits.record_payment')}</EuiButton>
              </OnlineOnly>
            </EuiFlexItem>
          )}
          <EuiFlexItem grow={false}>
            <PaymentReminderAction credits={row.open_credits} user={user} onSent={load} />
          </EuiFlexItem>
        </EuiFlexGroup>
      ),
    },
  ]

  const selectedCredits = selection.flatMap((row) => row.open_credits)
  return (
    <>
      <EuiFlexGroup gutterSize="l" wrap>
        <EuiFlexItem grow={false}><EuiStat titleSize="s" title={formatEuro(data?.totals?.residual)} description={t('credits.page.total_residual')} data-test-subj="credits-stat-residual" /></EuiFlexItem>
        <EuiFlexItem grow={false}><EuiStat titleSize="s" titleColor="danger" title={formatEuro(data?.totals?.overdue)} description={t('credits.page.total_overdue')} data-test-subj="credits-stat-overdue" /></EuiFlexItem>
        <EuiFlexItem grow={false}><EuiStat titleSize="s" title={String(data?.totals?.customers_overdue ?? '—')} description={t('credits.page.customers_overdue')} data-test-subj="credits-stat-customers-overdue" /></EuiFlexItem>
        <EuiFlexItem grow={false}><CashToday /></EuiFlexItem>
      </EuiFlexGroup>
      {/* review C2: credits, payments and documents are gross */}
      <EuiText size="xs" color="subdued" data-test-subj="credits-vat-note"><p>{t('credits.amounts_vat_included')}</p></EuiText>
      <EuiSpacer size="m" />
      <EuiPanel hasBorder paddingSize="s">
        <EuiFlexGroup gutterSize="s" wrap alignItems="flexEnd">
          <EuiFlexItem grow={false}>
            <EuiFormRow label={t('credits.filters.status')} display="rowCompressed">
              <EuiSelect compressed options={STATUSES.map((value) => ({ value, text: t(`credits.filters.statuses.${value}`) }))}
                value={filters.status} onChange={(event) => set('status', event.target.value)} data-test-subj="credits-filter-status" />
            </EuiFormRow>
          </EuiFlexItem>
          <EuiFlexItem grow={false}>
            <EuiFormRow label={t('credits.campaign')} display="rowCompressed">
              <EuiSelect compressed options={[{ value: '', text: t('credits.all_campaigns') }, ...campaigns.map((item) => ({ value: String(item.id), text: item.label }))]}
                value={filters.campaign} onChange={(event) => set('campaign', event.target.value)} data-test-subj="credits-filter-campaign" />
            </EuiFormRow>
          </EuiFlexItem>
          <EuiFlexItem grow={false}>
            <EuiFormRow label={t('credits.filters.member')} display="rowCompressed">
              <EuiSelect compressed options={[{ value: '', text: t('credits.filters.any') }, { value: 'true', text: t('credits.filters.members') }, { value: 'false', text: t('credits.filters.non_members') }]}
                value={filters.member} onChange={(event) => set('member', event.target.value)} data-test-subj="credits-filter-member" />
            </EuiFormRow>
          </EuiFlexItem>
          <EuiFlexItem grow={false}>
            <EuiFormRow label={t('credits.columns.type')} display="rowCompressed">
              <EuiSelect compressed options={TYPES.map((value) => ({ value, text: value ? t(`credits.kinds.${value}`) : t('credits.filters.any') }))}
                value={filters.type} onChange={(event) => set('type', event.target.value)} data-test-subj="credits-filter-type" />
            </EuiFormRow>
          </EuiFlexItem>
          <EuiFlexItem grow={false} style={{ width: 120 }}>
            <EuiFormRow label={t('credits.filters.min_days')} display="rowCompressed">
              <EuiFieldNumber compressed min={0} value={filters.min_days} onChange={(event) => set('min_days', event.target.value)} data-test-subj="credits-filter-min-days" />
            </EuiFormRow>
          </EuiFlexItem>
          <EuiFlexItem grow={false} style={{ width: 140 }}>
            <EuiFormRow label={t('credits.filters.min_residual')} display="rowCompressed">
              <EuiFieldNumber compressed min={0} step={0.01} value={filters.min_residual} onChange={(event) => set('min_residual', event.target.value)} data-test-subj="credits-filter-min-residual" />
            </EuiFormRow>
          </EuiFlexItem>
          <EuiFlexItem grow={false}>
            <EuiSwitch compressed label={t('credits.filters.no_document')} checked={filters.no_document} onChange={(event) => set('no_document', event.target.checked)} data-test-subj="credits-filter-no-document" />
          </EuiFlexItem>
          <EuiFlexItem>
            <EuiFieldSearch compressed placeholder={t('credits.filters.search')} value={filters.q} onChange={(event) => set('q', event.target.value)} data-test-subj="credits-filter-search" />
          </EuiFlexItem>
        </EuiFlexGroup>
      </EuiPanel>
      <EuiSpacer size="s" />
      <EuiFlexGroup gutterSize="s" justifyContent="flexEnd" responsive={false}>
        {selectedCredits.length > 0 && (
          <EuiFlexItem grow={false}><PaymentReminderAction credits={selectedCredits} user={user} onSent={load} /></EuiFlexItem>
        )}
        <EuiFlexItem grow={false}>
          <EuiButton size="s" iconType="exportAction" onClick={exportCsv} data-test-subj="credits-export">{t('credits.page.export')}</EuiButton>
        </EuiFlexItem>
      </EuiFlexGroup>
      <EuiSpacer size="s" />
      {error && <EuiCallOut color="danger" title={error} data-test-subj="credits-load-error" />}
      {!loading && !error && rows.length === 0 ? (
        <EuiEmptyPrompt iconType="checkInCircleFilled" title={<h3>{t('credits.page.empty')}</h3>} data-test-subj="credits-empty" />
      ) : (
        <EuiBasicTable
          items={rows}
          itemId={(row) => row.customer.id}
          itemIdToExpandedRowMap={expanded}
          columns={columns}
          loading={loading}
          selection={{ onSelectionChange: setSelection, selectable: (row) => row.open_credits.length > 0 }}
          rowProps={(row) => ({ 'data-test-subj': `credits-row-${row.customer.id}` })}
          pagination={{ pageIndex: page, pageSize: PAGE_SIZE, totalItemCount: data?.count ?? 0, showPerPageOptions: false }}
          onChange={({ page: next }) => next && setPage(next.index)}
          data-test-subj="credits-table"
        />
      )}
      {paying && <PaymentFlyout customer={paying} onClose={() => setPaying(null)} onSaved={load} />}
    </>
  )
}

export default function CreditsPage({ user }) {
  const { t } = useTranslation()
  const [tab, setTab] = useState('credits')
  return (
    <div data-test-subj="credits-page">
      <EuiPageTemplate.Header pageTitle={t('nav.credits')} description={t('credits.page.description')}>
        <EuiTabs size="m" bottomBorder={false}>
          <EuiTab isSelected={tab === 'credits'} onClick={() => setTab('credits')} data-test-subj="credits-tab-credits">{t('credits.page.tab_credits')}</EuiTab>
          <EuiTab isSelected={tab === 'documents'} onClick={() => setTab('documents')} data-test-subj="credits-tab-documents">{t('credits.page.tab_documents')}</EuiTab>
        </EuiTabs>
      </EuiPageTemplate.Header>
      <EuiPageTemplate.Section>
        {tab === 'credits' ? <CreditsTab user={user} /> : <FiscalDocumentsTab user={user} />}
      </EuiPageTemplate.Section>
    </div>
  )
}
