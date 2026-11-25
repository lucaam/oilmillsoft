import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import {
  EuiBadge,
  EuiButton,
  EuiCallOut,
  EuiEmptyPrompt,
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
import useDialog from '../../hooks/useDialog'
import useLayoutMode, { TOUCH_TARGET } from '../../hooks/useLayoutMode'
import { ApiError, apiFetch, onDataChanged } from '../../lib/api'
import { useNotificationContext } from '../../notifications/NotificationProvider'
import OnlineOnly from '../../offline/OnlineOnly'
import { checkLabel } from './SianChecks'
import SianConfirmModal from './SianConfirmModal'
import SianOperationsTable from './SianOperationsTable'
import { PAGE_SIZE, SIAN_EVENTS, STATUSES, millDayPlus, millYesterday, operationsQuery, paths, sianErrorText, useIdempotentSend } from './sianApi'

// What each tab lists (§9.5): the lines to review (drafts, waiting for the second confirmation,
// ordered by deadline), the confirmed ones (the export), the ones sent with their outcome, and all
// of them with the filters of the address.
export const TAB_QUERIES = Object.freeze({
  drafts: { status: 'draft,awaiting_second' },
  confirmed: { status: 'confirmed' },
  sent: { status: 'exported,accepted,accepted_with_errors,rejected', ordering: '-operation_date' },
  all: {},
})
const DEFAULT_SORT = { drafts: 'due_date', confirmed: 'due_date', sent: 'operation_date', all: 'due_date' }
const DEFAULT_DIRECTION = { sent: 'desc' }
const DUE_FILTERS = ['', 'overdue', 'soon']

// The partita or the customer the address scopes every tab to (?ticket_id=, ?customer_id=: the
// reconciliation's links, a customer's lines), ids only.
export const SCOPE_KEYS = Object.freeze(['ticket_id', 'customer_id'])
export function scopeFilters(params) {
  return Object.fromEntries(SCOPE_KEYS.filter((key) => params.get(key)).map((key) => [key, params.get(key)]))
}

// The server filters of the "all" tab from the address (?status=&code=&campaign=&customer_id=
// &ticket_id=&submission_id=&due=&heads=): only ids, codes and states, never personal data.
export function allFilters(params, warningDays = 2) {
  const filters = {}
  for (const key of ['status', 'code', 'campaign', 'customer_id', 'ticket_id', 'submission_id']) {
    const value = params.get(key)
    if (value) filters[key] = value
  }
  if (params.get('heads') === 'true') filters.heads = 'true'
  const due = params.get('due')
  if (due === 'overdue') {
    filters.due_before = millYesterday()
    if (!filters.status) filters.status = 'draft,awaiting_second,confirmed,exported'
  } else if (due === 'soon') {
    filters.due_before = millDayPlus(warningDays)
    if (!filters.status) filters.status = 'draft,awaiting_second,confirmed'
  }
  return filters
}

// A tab of lines of the registry: the table (SianOperationsTable) with its server page, order and
// filters; the selection with "Verifica" (`sian-check`, STAFF) and "Conferma" (`sian-confirm`,
// can(user, 'sian.confirm')) on "Da rivedere", "Genera file" (`sian-export`, the same policy) on
// "Confermate", all three on "Tutte" (each for the selected lines whose actions allow it).
// Reloaded on the SIAN, stock, queue and bottling events, on the same page.
// Props: { tab, user, policy, codes, campaigns, params, setParam(key, value), onOpen(id),
//          onExported(submission), refreshKey (a change made on the page: reload) }
export default function SianOperationsTab({ tab, user, policy, codes, campaigns, params, setParam, onOpen, onExported, refreshKey = 0 }) {
  const { t } = useTranslation()
  const { addToast } = useNotificationContext()
  const { confirm, dialog } = useDialog()
  const { touch } = useLayoutMode()
  const target = touch ? TOUCH_TARGET : undefined
  const [page, setPage] = useState(0)
  const [pageSize, setPageSize] = useState(PAGE_SIZE)
  const [sort, setSort] = useState({ field: DEFAULT_SORT[tab], direction: DEFAULT_DIRECTION[tab] ?? 'asc' })
  const [data, setData] = useState(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [selectedIds, setSelectedIds] = useState(new Set())
  const [confirming, setConfirming] = useState(null)
  const [checking, setChecking] = useState(false)
  const [exporting, setExporting] = useState(false)
  const [exportProblem, setExportProblem] = useState(null)
  const sender = useIdempotentSend()
  const busyRef = useRef(false)
  const canConfirm = can(user, 'sian.confirm')
  const warningDays = policy?.sian_due_warning_days ?? 2

  const filters = useMemo(() => {
    const base = tab === 'all' ? allFilters(params, warningDays) : { ...TAB_QUERIES[tab], ...scopeFilters(params) }
    base.ordering = `${sort.direction === 'desc' ? '-' : ''}${sort.field},${sort.field === 'due_date' ? 'operation_date' : 'due_date'}`
    return base
  }, [tab, params, warningDays, sort])
  const filterKey = JSON.stringify(filters)

  // a new filter or order starts from the first page
  const previousKey = useRef(filterKey)
  useEffect(() => {
    if (previousKey.current !== filterKey) {
      previousKey.current = filterKey
      setPage(0)
    }
  }, [filterKey])

  const load = useCallback(async (signal) => {
    setLoading(true)
    try {
      const answer = await apiFetch(`${paths.operations}?${operationsQuery(JSON.parse(filterKey), { page, pageSize })}`, { signal })
      // a page that emptied (its lines moved to another tab): the last one that has lines
      if ((answer?.results ?? []).length === 0 && page > 0 && (answer?.count ?? 0) > 0) {
        setPage(Math.max(0, Math.ceil(answer.count / pageSize) - 1))
        return
      }
      setData(answer)
      setError('')
      // the selection keeps only the lines still listed here
      const listed = new Set((answer?.results ?? []).map((line) => line.id))
      setSelectedIds((previous) => {
        const next = new Set([...previous].filter((id) => listed.has(id)))
        return next.size === previous.size ? previous : next
      })
    } catch (err) {
      if (err?.name === 'AbortError') return
      // a failed read is an error, never "no lines": what was shown stays
      setError(sianErrorText(err, 'sian.load_failed'))
    } finally {
      setLoading(false)
    }
  }, [filterKey, page, pageSize])

  useEffect(() => {
    const controller = new AbortController()
    load(controller.signal)
    return () => controller.abort()
  }, [load])
  useEffect(() => onDataChanged(SIAN_EVENTS, () => load()), [load])
  // a change made on this page (the flyout, the rebuild): reload now, on the same page
  const loadRef = useRef(load)
  loadRef.current = load
  useEffect(() => {
    if (refreshKey > 0) loadRef.current()
  }, [refreshKey])

  const items = useMemo(() => data?.results ?? [], [data])
  const selected = useMemo(() => items.filter((line) => selectedIds.has(line.id)), [items, selectedIds])

  // the bulk actions of the tab, each for the selected lines whose actions allow it
  const BULK = { drafts: ['check', 'confirm'], confirmed: ['export'], all: ['check', 'confirm', 'export'] }
  const bulk = BULK[tab] ?? []
  const selectable = bulk.length > 0 ? (line) => bulk.some((action) => line.actions?.includes(action)) : null
  const checkable = selected.filter((line) => line.actions?.includes('check'))
  const confirmable = selected.filter((line) => line.actions?.includes('confirm'))
  const exportable = selected.filter((line) => line.actions?.includes('export'))

  const runCheck = async () => {
    if (busyRef.current || checkable.length === 0) return
    busyRef.current = true
    setChecking(true)
    try {
      const answer = await apiFetch(paths.check, { method: 'POST', body: { ids: checkable.map((line) => line.id) } })
      const states = (answer?.results ?? []).map((row) => row.summary?.state)
      addToast({
        title: t('sian.check_done', {
          ok: states.filter((state) => state === 'ok').length,
          warn: states.filter((state) => state === 'warn').length,
          block: states.filter((state) => state === 'block').length,
        }),
        color: states.includes('block') ? 'warning' : 'success',
      })
      load()
    } catch (err) {
      addToast({ title: sianErrorText(err, 'sian.check_failed'), color: 'danger' })
    } finally {
      busyRef.current = false
      setChecking(false)
    }
  }

  const runExport = async () => {
    if (busyRef.current || exportable.length === 0) return
    const ok = await confirm(t('sian.export.confirm_text', { count: exportable.length }), {
      title: t('sian.export.confirm_title'), confirmText: t('sian.actions.export'),
    })
    if (!ok) return
    busyRef.current = true
    setExporting(true)
    setExportProblem(null)
    const ids = exportable.map((line) => line.id).sort((a, b) => a - b)
    try {
      const submission = await sender.send(`export:${ids.join(',')}`, (idempotencyKey) => apiFetch(paths.submissions, {
        method: 'POST', body: { ids }, idempotencyKey,
      }))
      setSelectedIds(new Set())
      addToast({ title: t('sian.export.done', { id: submission?.id, count: submission?.line_count ?? ids.length }), color: 'success' })
      onExported?.(submission)
    } catch (err) {
      if (err instanceof ApiError && (err.code === 'export_check_failed' || err.code === 'not_confirmed')) {
        setExportProblem({ code: err.code, failures: err.data?.failures ?? [], ids: err.data?.operation_ids ?? [], message: sianErrorText(err, 'sian.export.failed') })
      } else {
        addToast({ title: sianErrorText(err, 'sian.export.failed'), color: 'danger' })
      }
      load()
    } finally {
      busyRef.current = false
      setExporting(false)
    }
  }


  const codeOptions = useMemo(() => [...new Set((codes ?? []).map((code) => code.code))].map((code) => ({ value: code, text: code })), [codes])
  const ticket = params.get('ticket_id')
  const customer = params.get('customer_id')
  const submission = params.get('submission_id')

  return (
    <>
      {tab === 'all' && (
        <>
          <EuiFlexGroup gutterSize="s" wrap alignItems="flexEnd" responsive={false}>
            <EuiFlexItem grow={false}>
              <EuiFormRow label={t('sian.filters.status')} display="rowCompressed">
                <EuiSelect compressed value={params.get('status') ?? ''} onChange={(event) => setParam('status', event.target.value)}
                  options={[{ value: '', text: t('sian.filters.all_statuses') }, ...STATUSES.map((value) => ({ value, text: t(`sian.statuses.${value}`) }))]}
                  data-test-subj="sian-filter-status" />
              </EuiFormRow>
            </EuiFlexItem>
            <EuiFlexItem grow={false}>
              <EuiFormRow label={t('sian.filters.code')} display="rowCompressed">
                <EuiSelect compressed value={params.get('code') ?? ''} onChange={(event) => setParam('code', event.target.value)}
                  options={[{ value: '', text: t('sian.filters.all_codes') }, ...codeOptions]} data-test-subj="sian-filter-code" />
              </EuiFormRow>
            </EuiFlexItem>
            <EuiFlexItem grow={false}>
              <EuiFormRow label={t('sian.filters.campaign')} display="rowCompressed">
                <EuiSelect compressed value={params.get('campaign') ?? ''} onChange={(event) => setParam('campaign', event.target.value)}
                  options={[{ value: '', text: t('sian.filters.all_campaigns') }, ...(campaigns ?? []).map((item) => ({ value: String(item.id), text: item.label }))]}
                  data-test-subj="sian-filter-campaign" />
              </EuiFormRow>
            </EuiFlexItem>
            <EuiFlexItem grow={false}>
              <EuiFormRow label={t('sian.filters.due')} display="rowCompressed">
                <EuiSelect compressed value={params.get('due') ?? ''} onChange={(event) => setParam('due', event.target.value)}
                  options={DUE_FILTERS.map((value) => ({ value, text: t(`sian.filters.due_${value || 'any'}`) }))} data-test-subj="sian-filter-due" />
              </EuiFormRow>
            </EuiFlexItem>
            <EuiFlexItem css={{ minWidth: 220 }}>
              <EuiFormRow label={t('sian.filters.customer')} display="rowCompressed" fullWidth>
                <CustomerComboBox compressed value={params.get('customer_id') ?? ''} onChange={(value) => setParam('customer_id', value ? String(value) : '')}
                  data-test-subj="sian-filter-customer" />
              </EuiFormRow>
            </EuiFlexItem>
            <EuiFlexItem grow={false}>
              <EuiSwitch compressed label={t('sian.filters.heads')} checked={params.get('heads') === 'true'}
                onChange={(event) => setParam('heads', event.target.checked ? 'true' : '')} data-test-subj="sian-filter-heads" />
            </EuiFlexItem>
          </EuiFlexGroup>
          <EuiSpacer size="m" />
        </>
      )}

      {(ticket || submission || (customer && tab !== 'all')) && (
        <>
          <EuiFlexGroup gutterSize="xs" responsive={false} wrap>
            {ticket && (
              <EuiFlexItem grow={false}>
                <EuiBadge color="primary" iconType="cross" iconSide="right" iconOnClick={() => setParam('ticket_id', '')}
                  iconOnClickAriaLabel={t('sian.filters.clear')} data-test-subj="sian-filter-ticket">{t('sian.filters.ticket', { id: ticket })}</EuiBadge>
              </EuiFlexItem>
            )}
            {customer && tab !== 'all' && (
              <EuiFlexItem grow={false}>
                <EuiBadge color="primary" iconType="cross" iconSide="right" iconOnClick={() => setParam('customer_id', '')}
                  iconOnClickAriaLabel={t('sian.filters.clear')} data-test-subj="sian-filter-customer-badge">{t('sian.filters.customer_id', { id: customer })}</EuiBadge>
              </EuiFlexItem>
            )}
            {submission && tab === 'all' && (
              <EuiFlexItem grow={false}>
                <EuiBadge color="primary" iconType="cross" iconSide="right" iconOnClick={() => setParam('submission_id', '')}
                  iconOnClickAriaLabel={t('sian.filters.clear')} data-test-subj="sian-filter-submission">{t('sian.filters.submission', { id: submission })}</EuiBadge>
              </EuiFlexItem>
            )}
          </EuiFlexGroup>
          <EuiSpacer size="s" />
        </>
      )}

      {bulk.length > 0 && (
        <>
          <EuiFlexGroup gutterSize="s" alignItems="center" responsive={false} wrap>
            <EuiFlexItem grow={false}>
              <EuiText size="s" data-test-subj="sian-selected-count"><p>{t('sian.selected', { count: selected.length })}</p></EuiText>
            </EuiFlexItem>
            {bulk.includes('check') && (
              <EuiFlexItem grow={false}>
                <OnlineOnly showReason={false}>
                  <EuiButton size="s" iconType="check" css={target} isLoading={checking} isDisabled={checkable.length === 0 || checking} onClick={runCheck} data-test-subj="sian-check">
                    {t('sian.actions.check')}
                  </EuiButton>
                </OnlineOnly>
              </EuiFlexItem>
            )}
            {bulk.includes('confirm') && canConfirm && (
              <EuiFlexItem grow={false}>
                <OnlineOnly showReason={false}>
                  <EuiButton size="s" fill iconType="checkInCircleFilled" css={target} isDisabled={confirmable.length === 0} onClick={() => setConfirming(confirmable)} data-test-subj="sian-confirm">
                    {t('sian.actions.confirm_selected', { count: confirmable.length })}
                  </EuiButton>
                </OnlineOnly>
              </EuiFlexItem>
            )}
            {bulk.includes('export') && canConfirm && (
              <EuiFlexItem grow={false}>
                <OnlineOnly showReason={false}>
                  <EuiButton size="s" fill={tab === 'confirmed'} iconType="exportAction" css={target} isLoading={exporting} isDisabled={exportable.length === 0 || exporting} onClick={runExport} data-test-subj="sian-export">
                    {t('sian.actions.export_selected', { count: exportable.length })}
                  </EuiButton>
                </OnlineOnly>
              </EuiFlexItem>
            )}
            {!canConfirm && (
              <EuiFlexItem grow={false}>
                <EuiText size="xs" color="subdued" data-test-subj="sian-confirm-not-allowed"><p>{t('sian.confirm_not_allowed')}</p></EuiText>
              </EuiFlexItem>
            )}
          </EuiFlexGroup>
          <EuiSpacer size="s" />
        </>
      )}

      {exportProblem && (
        <>
          <EuiCallOut color="danger" iconType="error" title={exportProblem.message} data-test-subj="sian-export-failures">
            {exportProblem.failures.length > 0 && (
              <ul>
                {exportProblem.failures.map((failure) => (
                  <li key={failure.id}>#{failure.id}: {(failure.checks ?? []).filter((result) => !result.passed).map((result) => checkLabel(t, result.code)).join(', ')}</li>
                ))}
              </ul>
            )}
            {exportProblem.ids.length > 0 && <p>{exportProblem.ids.map((id) => `#${id}`).join(', ')}</p>}
          </EuiCallOut>
          <EuiSpacer size="s" />
        </>
      )}

      {error && (
        <>
          <EuiCallOut color="danger" iconType="error" title={error} data-test-subj="sian-load-error">
            <EuiButton size="s" color="danger" onClick={() => load()} data-test-subj="sian-retry">{t('sian.retry')}</EuiButton>
          </EuiCallOut>
          <EuiSpacer size="s" />
        </>
      )}

      <SianOperationsTable
        items={items}
        total={data?.count ?? 0}
        loading={loading}
        page={page}
        pageSize={pageSize}
        onPage={(index, size) => { setPage(index); setPageSize(size) }}
        sort={sort}
        onSort={(field, direction) => setSort({ field, direction })}
        selectable={selectable}
        selectedIds={selectable ? selectedIds : null}
        onSelect={selectable ? setSelectedIds : null}
        onOpen={(line) => onOpen(line.id)}
        showChecks={tab !== 'sent'}
        showOutcome={tab === 'sent' || tab === 'all'}
        noItemsMessage={error
          ? t('sian.load_failed')
          : loading && !data ? t('sian.loading') : (
            <EuiEmptyPrompt iconType="documents" titleSize="xs" title={<h3>{t(`sian.empty.${tab}`)}</h3>} data-test-subj="sian-empty" />
          )}
      />

      {confirming && (
        <SianConfirmModal
          lines={confirming}
          user={user}
          policy={policy}
          onClose={(counts) => {
            setConfirming(null)
            if (counts) {
              setSelectedIds(new Set())
              load()
            }
          }}
          onDone={(counts) => {
            setConfirming(null)
            setSelectedIds(new Set())
            addToast({ title: t('sian.confirm.done', { confirmed: counts.confirmed, awaiting: counts.awaiting_second }), color: 'success' })
            load()
          }}
        />
      )}
      {dialog}
    </>
  )
}
