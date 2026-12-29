import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Button, CloseButton, Group, NativeSelect, Stack, Switch, Text, TextInput } from '@mantine/core'
import { IconDownload, IconFolderOpen, IconSearch } from '@tabler/icons-react'
import { can } from '../../capabilities'
import { fetchPage, onDataChanged } from '../../lib/api'
import { formatEuro } from '../../lib/format'
import OnlineOnly from '../../offline/OnlineOnly'
import { CustomerPicker, DataTable, DateField, ErrorAlert, StatusBadge, notify } from '../../ui'
import {
  DOCUMENT_TYPES, EINVOICES_PATH, EXPORT_ZIP_PATH, LIST_SOURCES, MEMBER_SERIES, MEMBER_SOURCES, PAGE_SIZE, STATUS_TONES, TABS, downloadFile, errorText,
  formatDay, loadSeries, statusText,
} from './einvoicingApi'
import RetryButton from './RetryButton'

const NO_FILTERS = Object.freeze({ q: '', document_type: '', source: '', series: '', customer_id: '', date_from: '', date_to: '', courtesy: false })
// the search is sent once the typing pauses (the API's `q`: at most 100 characters)
const SEARCH_DELAY_MS = 300
const SEARCH_MAX = 100

// The e-invoices of a tab of EInvoicesPage: the states of the tab, the filters of the API (the
// search `q`: the number as printed "A/12", the customer's number or name; type, source, series,
// customer, dates, the courtesy copies still to give), paged by the server (the page stays while
// the list reloads on the `einvoice.` events; only `count` and `results` of the answer are read).
// The rows with a file can be chosen and downloaded in one ZIP named for the SdI. A row reversed
// by a certified credit note says so.
// Props: { user, tab, onOpen(id), reloadKey (a change reloads the page shown: a write of a drawer) };
// mounted with key={tab}: a new tab starts from its first page, with its own filters.
export default function EInvoicesList({ user, tab, onOpen, reloadKey = 0 }) {
  const { t } = useTranslation()
  const [filters, setFilters] = useState(NO_FILTERS)
  const [search, setSearch] = useState('')
  const [page, setPage] = useState(0)
  const [pageSize, setPageSize] = useState(PAGE_SIZE)
  const [data, setData] = useState(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [series, setSeries] = useState([])
  const [selected, setSelected] = useState(() => new Set()) // the ids chosen for the ZIP, of the page shown
  const [exporting, setExporting] = useState(false)
  const controller = useRef(null)
  const canIssue = can(user, 'einvoice.issue')
  // the server hides the invoices on a member's behalf (series AS) from whoever does not settle the members
  const settles = can(user, 'cooperative.settlement')
  const sources = settles ? LIST_SOURCES : LIST_SOURCES.filter((value) => !MEMBER_SOURCES.includes(value))

  useEffect(() => {
    const request = new AbortController()
    // the series only name the filter's options: without them the filter is a text-less select
    loadSeries({ signal: request.signal }).then((rows) => setSeries(Array.isArray(rows) ? rows : [])).catch((err) => {
      if (err?.name !== 'AbortError') setSeries([])
    })
    return () => request.abort()
  }, [])

  // the typed search becomes the filter once the typing pauses: the first page, nothing selected
  useEffect(() => {
    const term = search.trim().slice(0, SEARCH_MAX)
    if (term === filters.q) return undefined
    const timer = setTimeout(() => {
      setFilters((previous) => ({ ...previous, q: term }))
      setPage(0)
      setSelected(new Set())
    }, SEARCH_DELAY_MS)
    return () => clearTimeout(timer)
  }, [search, filters.q])

  const query = useMemo(() => {
    const params = new URLSearchParams()
    const statuses = TABS[tab] ?? []
    if (statuses.length) params.set('status', statuses.join(','))
    for (const key of ['q', 'document_type', 'source', 'series', 'customer_id', 'date_from', 'date_to']) {
      if (filters[key]) params.set(key, String(filters[key]))
    }
    if (filters.courtesy) params.set('courtesy_copy', 'pending')
    return params.toString()
  }, [tab, filters])

  const load = useCallback(async () => {
    controller.current?.abort()
    const request = new AbortController()
    controller.current = request
    setLoading(true)
    try {
      const answer = await fetchPage(query ? `${EINVOICES_PATH}?${query}` : EINVOICES_PATH, { page: page + 1, pageSize, signal: request.signal })
      setData(answer)
      setError('')
      // the page asked is gone (the list shrank): the first one came instead
      if (answer.page !== page + 1) {
        setPage(answer.page - 1)
        setSelected(new Set())
      }
    } catch (err) {
      if (err?.name === 'AbortError') return
      setError(errorText(err, 'einvoicing.list.load_failed'))
    } finally {
      if (controller.current === request) setLoading(false)
    }
  }, [query, page, pageSize])

  useEffect(() => {
    load()
    return () => controller.current?.abort()
  }, [load, reloadKey])
  useEffect(() => onDataChanged(['einvoice.'], () => load()), [load])

  const set = (key, value) => {
    setFilters((previous) => ({ ...previous, [key]: value }))
    setPage(0)
    setSelected(new Set())
  }

  const exportZip = async () => {
    if (exporting || selected.size === 0) return
    setExporting(true)
    try {
      const name = await downloadFile(EXPORT_ZIP_PATH, 'fatture.zip', { method: 'POST', body: { ids: [...selected] } })
      notify.success(t('einvoicing.list.exported', { name, count: selected.size }))
    } catch (err) {
      notify.error(errorText(err, 'einvoicing.list.export_failed'))
    } finally {
      setExporting(false)
    }
  }

  const rows = useMemo(() => data?.results ?? [], [data])
  const selectable = canIssue && tab !== 'drafts'
  const seriesOptions = useMemo(() => [
    { value: '', label: t('einvoicing.list.all_series') },
    ...series.filter((row) => settles || row.code !== MEMBER_SERIES)
      .map((row) => ({ value: row.code, label: `${row.code}${row.description ? ` · ${row.description}` : ''}` })),
  ], [series, settles, t])
  const empty = filters.q ? t('einvoicing.list.empty_search', { q: filters.q }) : t(`einvoicing.list.empty_${tab}`)

  // taxable, VAT and the SdI id are in the drawer: the list keeps what tells the invoices apart
  const columns = [
    {
      field: 'number_text', name: t('einvoicing.columns.number'),
      render: (number, row) => (
        <Group gap={6} wrap="nowrap">
          <Text size="sm" fw={700} data-test-subj="einvoice-row-number">{number || t('einvoicing.label_draft', { id: row.id })}</Text>
          {row.self_invoice && <StatusBadge tone="secondary" size="sm">{t('einvoicing.self_invoice_badge')}</StatusBadge>}
        </Group>
      ),
    },
    {
      field: 'document_type', name: t('einvoicing.columns.type'),
      render: (type) => <span title={t(`einvoicing.document_types.${type}`, { defaultValue: type })}>{type}</span>,
    },
    { field: 'issued_on', name: t('einvoicing.columns.date'), render: (day) => formatDay(day) },
    { field: 'customer_number', name: t('einvoicing.columns.customer'), render: (number, row) => `${number} · ${row.customer_name}` },
    {
      field: 'total_amount', name: t('einvoicing.columns.total'), align: 'right',
      render: (total, row) => (
        <div data-test-subj="einvoice-row-total">
          {formatEuro(total)}
          {row.stamp_duty_amount && <Text size="xs" c="dimmed">{t('einvoicing.list.stamp_duty', { amount: formatEuro(row.stamp_duty_amount) })}</Text>}
        </div>
      ),
    },
    {
      field: 'status', name: t('einvoicing.columns.status'), mobileOptions: { header: false },
      render: (status, row) => (
        <Group gap={4} wrap="wrap">
          <StatusBadge tone={STATUS_TONES[status] ?? 'neutral'} data-test-subj="einvoice-row-status">{statusText(status)}</StatusBadge>
          {row.credited && (
            <StatusBadge tone="warning" title={t('einvoicing.detail.credited_help')} data-test-subj="einvoice-credited">{t('einvoicing.detail.credited')}</StatusBadge>
          )}
          {row.courtesy_copy_required && !row.courtesy_copy_done_at && (
            <StatusBadge tone="warning" data-test-subj="einvoice-row-courtesy">{t('einvoicing.list.courtesy_pending')}</StatusBadge>
          )}
        </Group>
      ),
    },
  ]

  return (
    <Stack gap="sm" data-test-subj={`einvoice-list-${tab}`}>
      <Group gap="sm" align="flex-end" wrap="wrap">
        <TextInput flex="1 1 14rem" label={t('einvoicing.list.search')} placeholder={t('einvoicing.list.search_placeholder')} maxLength={SEARCH_MAX}
          leftSection={<IconSearch size={16} />} inputMode="search" autoComplete="off" value={search} onChange={(event) => setSearch(event.currentTarget.value)}
          rightSectionPointerEvents="all"
          rightSection={search ? <CloseButton size="sm" aria-label={t('table.search_clear')} onClick={() => setSearch('')} /> : null}
          data-test-subj="einvoice-filter-search" />
        <NativeSelect label={t('einvoicing.columns.type')} value={filters.document_type} onChange={(event) => set('document_type', event.currentTarget.value)}
          data={[{ value: '', label: t('einvoicing.list.all_types') }, ...DOCUMENT_TYPES.map((value) => ({ value, label: `${value} · ${t(`einvoicing.document_types.${value}`)}` }))]}
          data-test-subj="einvoice-filter-type" />
        <NativeSelect label={t('einvoicing.list.source')} value={filters.source} onChange={(event) => set('source', event.currentTarget.value)}
          data={[{ value: '', label: t('einvoicing.list.all_sources') }, ...sources.map((value) => ({ value, label: t(`einvoicing.sources.${value}`) }))]}
          data-test-subj="einvoice-filter-source" />
        <NativeSelect label={t('einvoicing.fields.series')} data={seriesOptions} value={filters.series} onChange={(event) => set('series', event.currentTarget.value)}
          data-test-subj="einvoice-filter-series" />
        <CustomerPicker miw="14rem" label={t('einvoicing.columns.customer')} value={filters.customer_id} onChange={(id) => set('customer_id', id ? String(id) : '')}
          data-test-subj="einvoice-filter-customer" />
        <DateField label={t('einvoicing.list.date_from')} value={filters.date_from} onChange={(value) => set('date_from', value)} data-test-subj="einvoice-filter-from" />
        <DateField label={t('einvoicing.list.date_to')} value={filters.date_to} onChange={(value) => set('date_to', value)} data-test-subj="einvoice-filter-to" />
        {tab !== 'drafts' && tab !== 'rejected' && (
          <Switch mb={8} label={t('einvoicing.list.courtesy_filter')} checked={filters.courtesy} onChange={(event) => set('courtesy', event.currentTarget.checked)}
            data-test-subj="einvoice-filter-courtesy" />
        )}
        {selectable && (
          <OnlineOnly showReason={false}>
            <Button variant="default" leftSection={<IconDownload size={16} />} loading={exporting} disabled={selected.size === 0} onClick={exportZip}
              data-test-subj="einvoice-export-zip">
              {t('einvoicing.list.export_zip', { count: selected.size })}
            </Button>
          </OnlineOnly>
        )}
      </Group>
      <ErrorAlert error={error} data-test-subj="einvoice-list-error">
        <RetryButton onClick={load} testSubj="einvoice-list-retry" label={t('einvoicing.retry')} />
      </ErrorAlert>
      {/* a failed read is never "no e-invoices": without an answer the table is not drawn */}
      {(data || !error) && (
        <DataTable
          items={rows}
          columns={columns}
          loading={loading}
          searchable={false}
          pagination={{
            total: data?.count ?? 0,
            pageIndex: page,
            pageSize,
            testSubj: 'einvoice-pagination',
            onChange: (next) => {
              setPage(next.pageIndex)
              setPageSize(next.pageSize)
              setSelected(new Set())
            },
          }}
          selection={selectable ? {
            selected,
            onChange: setSelected,
            isSelectable: (row) => Boolean(row.file_name),
            notSelectableLabel: t('einvoicing.list.no_file'),
          } : undefined}
          primaryAction={(row) => ({ name: t('einvoicing.list.open'), icon: IconFolderOpen, onClick: () => onOpen(row.id), 'data-test-subj': 'einvoice-open' })}
          rowProps={(row) => ({ 'data-test-subj': `einvoice-row-${row.id}` })}
          noItemsMessage={empty}
          data-test-subj="einvoice-table"
        />
      )}
    </Stack>
  )
}
