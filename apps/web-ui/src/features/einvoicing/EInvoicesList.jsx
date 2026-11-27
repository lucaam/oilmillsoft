import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import {
  EuiBadge,
  EuiBasicTable,
  EuiButton,
  EuiButtonEmpty,
  EuiCallOut,
  EuiFieldSearch,
  EuiFieldText,
  EuiFlexGroup,
  EuiFlexItem,
  EuiFormRow,
  EuiSelect,
  EuiSpacer,
  EuiSwitch,
  EuiText,
} from '@elastic/eui'
import { can } from '../../capabilities'
import CustomerComboBox from '../../components/CustomerComboBox'
import useLayoutMode, { TOUCH_TARGET } from '../../hooks/useLayoutMode'
import { apiFetch, onDataChanged } from '../../lib/api'
import { formatEuro } from '../../lib/format'
import { useNotificationContext } from '../../notifications/NotificationProvider'
import OnlineOnly from '../../offline/OnlineOnly'
import {
  DOCUMENT_TYPES, EINVOICES_PATH, EXPORT_ZIP_PATH, LIST_SOURCES, PAGE_SIZE, STATUS_COLORS, TABS, downloadFile, errorText, formatDay, loadSeries,
  statusText,
} from './einvoicingApi'

const NO_FILTERS = Object.freeze({ q: '', document_type: '', source: '', series: '', customer_id: '', date_from: '', date_to: '', courtesy: false })
// the search is sent once the typing pauses (the API's `q`: at most 100 characters)
const SEARCH_DELAY_MS = 300
const SEARCH_MAX = 100

// The e-invoices of a tab of EInvoicesPage (`einvoice-table`, rows `einvoice-row-<id>`): the
// states of the tab (einvoicingApi.TABS), the filters of the API (the search `einvoice-filter-search`,
// `q`: the number as printed "A/12", the customer's number or name; type `einvoice-filter-type`, source
// `einvoice-filter-source` (einvoicingApi.LIST_SOURCES: WH-C's `member_settlement` too),
// series `einvoice-filter-series`, customer `einvoice-filter-customer`, dates
// `einvoice-filter-from`/`-to`, the courtesy copies still to give `einvoice-filter-courtesy`),
// paginated by the server (the page stays while the list reloads on `einvoice.` events). The rows
// with a file can be selected and downloaded in one ZIP named for the SdI (`einvoice-export-zip`,
// einvoice.issue). A row reversed by a certified credit note says so (`einvoice-credited`, the
// list's `credited`: its partite and sale can be billed again). "Apri" (`einvoice-open`) calls
// onOpen(id).
// Props: { user, tab, onOpen, reloadKey (a change reloads the page shown: a write of the flyouts) }
export default function EInvoicesList({ user, tab, onOpen, reloadKey = 0 }) {
  const { t } = useTranslation()
  const { addToast } = useNotificationContext()
  const { touch } = useLayoutMode()
  const target = touch ? TOUCH_TARGET : undefined
  const [filters, setFilters] = useState(NO_FILTERS)
  const [search, setSearch] = useState('')
  const [page, setPage] = useState(0)
  const [data, setData] = useState(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [series, setSeries] = useState([])
  const [selected, setSelected] = useState([])
  const [exporting, setExporting] = useState(false)
  const controller = useRef(null)
  const canIssue = can(user, 'einvoice.issue')

  useEffect(() => {
    const request = new AbortController()
    // the series only name the filter's options: without them the filter is a text-less select
    loadSeries({ signal: request.signal }).then((rows) => setSeries(Array.isArray(rows) ? rows : [])).catch((err) => {
      if (err?.name !== 'AbortError') setSeries([])
    })
    return () => request.abort()
  }, [])

  // a new tab starts from its first page, with its own filters
  useEffect(() => {
    setPage(0)
    setFilters(NO_FILTERS)
    setSearch('')
    setSelected([])
  }, [tab])

  // the typed search becomes the filter once the typing pauses: the first page, nothing selected
  useEffect(() => {
    const term = search.trim().slice(0, SEARCH_MAX)
    if (term === filters.q) return undefined
    const timer = setTimeout(() => {
      setFilters((previous) => ({ ...previous, q: term }))
      setPage(0)
      setSelected([])
    }, SEARCH_DELAY_MS)
    return () => clearTimeout(timer)
  }, [search, filters.q])

  const query = useMemo(() => {
    const params = new URLSearchParams({ page: String(page + 1), page_size: String(PAGE_SIZE) })
    const statuses = TABS[tab] ?? []
    if (statuses.length) params.set('status', statuses.join(','))
    for (const key of ['q', 'document_type', 'source', 'series', 'customer_id', 'date_from', 'date_to']) {
      if (filters[key]) params.set(key, String(filters[key]))
    }
    if (filters.courtesy) params.set('courtesy_copy', 'pending')
    return params.toString()
  }, [tab, page, filters])

  const load = useCallback(async () => {
    controller.current?.abort()
    const request = new AbortController()
    controller.current = request
    setLoading(true)
    try {
      const answer = await apiFetch(`${EINVOICES_PATH}?${query}`, { signal: request.signal })
      setData(answer)
      setError('')
    } catch (err) {
      if (err?.name === 'AbortError') return
      setError(errorText(err, 'einvoicing.list.load_failed'))
    } finally {
      if (controller.current === request) setLoading(false)
    }
  }, [query])

  useEffect(() => {
    load()
    return () => controller.current?.abort()
  }, [load, reloadKey])
  useEffect(() => onDataChanged(['einvoice.', 'fiscal_document.'], () => load()), [load])

  const set = (key, value) => {
    setFilters((previous) => ({ ...previous, [key]: value }))
    setPage(0)
    setSelected([])
  }

  const exportZip = async () => {
    if (exporting || selected.length === 0) return
    setExporting(true)
    try {
      const name = await downloadFile(EXPORT_ZIP_PATH, 'fatture.zip', { method: 'POST', body: { ids: selected.map((row) => row.id) } })
      addToast({ title: t('einvoicing.list.exported', { name, count: selected.length }), color: 'success' })
    } catch (err) {
      addToast({ title: errorText(err, 'einvoicing.list.export_failed'), color: 'danger' })
    } finally {
      setExporting(false)
    }
  }

  const rows = useMemo(() => data?.results ?? [], [data])
  const columns = useMemo(() => [
    {
      field: 'number_text',
      name: t('einvoicing.columns.number'),
      render: (number, row) => (
        <EuiFlexGroup gutterSize="xs" responsive={false} wrap alignItems="center">
          <EuiFlexItem grow={false}>
            <strong data-test-subj="einvoice-row-number">{number || t('einvoicing.label_draft', { id: row.id })}</strong>
          </EuiFlexItem>
          {row.self_invoice && <EuiFlexItem grow={false}><EuiBadge color="accent">{t('einvoicing.self_invoice_badge')}</EuiBadge></EuiFlexItem>}
        </EuiFlexGroup>
      ),
    },
    {
      field: 'document_type',
      name: t('einvoicing.columns.type'),
      render: (type) => <span title={t(`einvoicing.document_types.${type}`, { defaultValue: type })}>{type}</span>,
    },
    { field: 'issued_on', name: t('einvoicing.columns.date'), render: (value) => formatDay(value) },
    { field: 'customer_number', name: t('einvoicing.columns.customer'), render: (number, row) => `${number} · ${row.customer_name}` },
    { field: 'taxable_amount', name: t('einvoicing.columns.taxable'), align: 'right', render: (value) => formatEuro(value) },
    { field: 'vat_amount', name: t('einvoicing.columns.vat'), align: 'right', render: (value) => formatEuro(value) },
    {
      field: 'total_amount',
      name: t('einvoicing.columns.total'),
      align: 'right',
      render: (value, row) => (
        <span data-test-subj="einvoice-row-total">
          {formatEuro(value)}
          {row.stamp_duty_amount && <EuiText size="xs" color="subdued">{t('einvoicing.list.stamp_duty', { amount: formatEuro(row.stamp_duty_amount) })}</EuiText>}
        </span>
      ),
    },
    {
      field: 'status',
      name: t('einvoicing.columns.status'),
      render: (status, row) => (
        <EuiFlexGroup gutterSize="xs" responsive={false} wrap>
          <EuiFlexItem grow={false}>
            <EuiBadge color={STATUS_COLORS[status] ?? 'default'} data-test-subj="einvoice-row-status">{statusText(status)}</EuiBadge>
          </EuiFlexItem>
          {row.credited && (
            <EuiFlexItem grow={false}>
              <EuiBadge color="warning" iconType="editorUndo" title={t('einvoicing.detail.credited_help')} data-test-subj="einvoice-credited">
                {t('einvoicing.detail.credited')}
              </EuiBadge>
            </EuiFlexItem>
          )}
          {row.courtesy_copy_required && !row.courtesy_copy_done_at && (
            <EuiFlexItem grow={false}><EuiBadge color="warning" data-test-subj="einvoice-row-courtesy">{t('einvoicing.list.courtesy_pending')}</EuiBadge></EuiFlexItem>
          )}
        </EuiFlexGroup>
      ),
    },
    { field: 'sdi_id', name: t('einvoicing.columns.sdi_id'), render: (value) => value || '—' },
    {
      name: t('einvoicing.columns.actions'),
      render: (row) => (
        <EuiButtonEmpty size="xs" iconType="folderOpen" onClick={() => onOpen(row.id)} css={target} data-test-subj="einvoice-open">
          {t('einvoicing.list.open')}
        </EuiButtonEmpty>
      ),
    },
  ], [onOpen, t, target])

  const seriesOptions = useMemo(() => [
    { value: '', text: t('einvoicing.list.all_series') },
    ...series.map((row) => ({ value: row.code, text: `${row.code}${row.description ? ` · ${row.description}` : ''}` })),
  ], [series, t])

  return (
    <div data-test-subj={`einvoice-list-${tab}`}>
      <EuiFlexGroup gutterSize="s" wrap alignItems="flexEnd">
        <EuiFlexItem style={{ minWidth: 220 }}>
          <EuiFormRow label={t('einvoicing.list.search')} display="rowCompressed">
            <EuiFieldSearch compressed fullWidth maxLength={SEARCH_MAX} placeholder={t('einvoicing.list.search_placeholder')} value={search}
              onChange={(event) => setSearch(event.target.value)} isClearable aria-label={t('einvoicing.list.search')}
              data-test-subj="einvoice-filter-search" />
          </EuiFormRow>
        </EuiFlexItem>
        <EuiFlexItem grow={false}>
          <EuiFormRow label={t('einvoicing.columns.type')} display="rowCompressed">
            <EuiSelect
              compressed
              options={[{ value: '', text: t('einvoicing.list.all_types') }, ...DOCUMENT_TYPES.map((value) => ({ value, text: `${value} · ${t(`einvoicing.document_types.${value}`)}` }))]}
              value={filters.document_type}
              onChange={(event) => set('document_type', event.target.value)}
              data-test-subj="einvoice-filter-type"
            />
          </EuiFormRow>
        </EuiFlexItem>
        <EuiFlexItem grow={false}>
          <EuiFormRow label={t('einvoicing.list.source')} display="rowCompressed">
            <EuiSelect
              compressed
              options={[{ value: '', text: t('einvoicing.list.all_sources') }, ...LIST_SOURCES.map((value) => ({ value, text: t(`einvoicing.sources.${value}`) }))]}
              value={filters.source}
              onChange={(event) => set('source', event.target.value)}
              data-test-subj="einvoice-filter-source"
            />
          </EuiFormRow>
        </EuiFlexItem>
        <EuiFlexItem grow={false}>
          <EuiFormRow label={t('einvoicing.fields.series')} display="rowCompressed">
            <EuiSelect compressed options={seriesOptions} value={filters.series} onChange={(event) => set('series', event.target.value)} data-test-subj="einvoice-filter-series" />
          </EuiFormRow>
        </EuiFlexItem>
        <EuiFlexItem style={{ minWidth: 220 }}>
          <EuiFormRow label={t('einvoicing.columns.customer')} display="rowCompressed">
            <CustomerComboBox compressed value={filters.customer_id} onChange={(id) => set('customer_id', id ? String(id) : '')} data-test-subj="einvoice-filter-customer" />
          </EuiFormRow>
        </EuiFlexItem>
        <EuiFlexItem grow={false}>
          <EuiFormRow label={t('einvoicing.list.date_from')} display="rowCompressed">
            <EuiFieldText compressed type="date" value={filters.date_from} onChange={(event) => set('date_from', event.target.value)} data-test-subj="einvoice-filter-from" />
          </EuiFormRow>
        </EuiFlexItem>
        <EuiFlexItem grow={false}>
          <EuiFormRow label={t('einvoicing.list.date_to')} display="rowCompressed">
            <EuiFieldText compressed type="date" value={filters.date_to} onChange={(event) => set('date_to', event.target.value)} data-test-subj="einvoice-filter-to" />
          </EuiFormRow>
        </EuiFlexItem>
        {tab !== 'drafts' && tab !== 'rejected' && (
          <EuiFlexItem grow={false}>
            <EuiFormRow hasEmptyLabelSpace display="rowCompressed">
              <EuiSwitch compressed label={t('einvoicing.list.courtesy_filter')} checked={filters.courtesy}
                onChange={(event) => set('courtesy', event.target.checked)} data-test-subj="einvoice-filter-courtesy" />
            </EuiFormRow>
          </EuiFlexItem>
        )}
        {canIssue && tab !== 'drafts' && (
          <EuiFlexItem grow={false}>
            <EuiFormRow hasEmptyLabelSpace display="rowCompressed">
              <OnlineOnly showReason={false}>
                <EuiButton size="s" iconType="download" isLoading={exporting} isDisabled={selected.length === 0} onClick={exportZip} css={target}
                  data-test-subj="einvoice-export-zip">
                  {t('einvoicing.list.export_zip', { count: selected.length })}
                </EuiButton>
              </OnlineOnly>
            </EuiFormRow>
          </EuiFlexItem>
        )}
      </EuiFlexGroup>
      <EuiSpacer size="m" />
      {error && (
        <>
          <EuiCallOut color="danger" iconType="error" size="s" title={error} data-test-subj="einvoice-list-error">
            <EuiButton size="s" onClick={load} data-test-subj="einvoice-list-retry">{t('einvoicing.retry')}</EuiButton>
          </EuiCallOut>
          <EuiSpacer size="s" />
        </>
      )}
      {/* a failed read is never "no e-invoices": without an answer the table is not drawn */}
      {(data || !error) && (
        <EuiBasicTable
          items={rows}
          itemId="id"
          columns={columns}
          loading={loading}
          selection={canIssue && tab !== 'drafts' ? {
            selectable: (row) => Boolean(row.file_name),
            selectableMessage: (selectable) => (selectable ? '' : t('einvoicing.list.no_file')),
            onSelectionChange: setSelected,
          } : undefined}
          rowProps={(row) => ({ 'data-test-subj': `einvoice-row-${row.id}` })}
          pagination={{ pageIndex: page, pageSize: PAGE_SIZE, totalItemCount: data?.count ?? 0, showPerPageOptions: false }}
          onChange={({ page: next }) => {
            if (next && next.index !== page) {
              setPage(next.index)
              setSelected([])
            }
          }}
          noItemsMessage={loading && !data ? t('einvoicing.list.loading')
            : filters.q ? t('einvoicing.list.empty_search', { q: filters.q }) : t(`einvoicing.list.empty_${tab}`)}
          data-test-subj="einvoice-table"
        />
      )}
    </div>
  )
}
