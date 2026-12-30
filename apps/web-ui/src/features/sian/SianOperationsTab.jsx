import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { useNavigate } from 'react-router-dom'
import { Badge, Box, Button, CloseButton, Group, List, NativeSelect, Stack, Switch, Text } from '@mantine/core'
import { IconCheck, IconCircleCheckFilled, IconFileExport, IconFiles, IconListSearch } from '@tabler/icons-react'
import { can } from '../../capabilities'
import { ApiError, apiFetch, onDataChanged } from '../../lib/api'
import OnlineOnly from '../../offline/OnlineOnly'
import { ConfirmModal, CustomerPicker, EmptyState, ErrorAlert, notify } from '../../ui'
import { OpenQueueButton, QUEUE_PATH, checkDetail, checkLabel } from './SianChecks'
import SianConfirmModal from './SianConfirmModal'
import SianOperationsTable from './SianOperationsTable'
import {
  DUE_STATES, PAGE_SIZE, SIAN_EVENTS, STATUSES, failedChecks, lineName, operationsQuery, paths, sianErrorText, useIdempotentSend,
} from './sianApi'

// What each tab lists: the lines to review (drafts, waiting for the second confirmation,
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
const DUE_FILTERS = ['', ...DUE_STATES]

// The partita or the customer the address scopes every tab to (?ticket_id=, ?customer_id=: the
// reconciliation's links, a customer's lines), ids only.
export const SCOPE_KEYS = Object.freeze(['ticket_id', 'customer_id'])
export function scopeFilters(params) {
  return Object.fromEntries(SCOPE_KEYS.filter((key) => params.get(key)).map((key) => [key, params.get(key)]))
}

// The server filters of the "all" tab from the address (?status=&code=&campaign=&customer_id=
// &ticket_id=&submission_id=&due=&heads=): only ids, codes and states, never personal data. The
// deadline (?due=overdue|soon, the dashboard's links) is the server's ?due_state=, the same rule
// as the dashboard's counts and the line's badge (the lines still open or exported in a file not
// uploaded yet, due in the warning days or overdue).
export function allFilters(params) {
  const filters = {}
  for (const key of ['status', 'code', 'campaign', 'customer_id', 'ticket_id', 'submission_id']) {
    const value = params.get(key)
    if (value) filters[key] = value
  }
  if (params.get('heads') === 'true') filters.heads = 'true'
  const due = params.get('due')
  if (DUE_STATES.includes(due)) filters.due_state = due
  return filters
}

// A line the export refused (`sian-export-failure-<id>`): its name, "Apri" (`sian-export-open-line`)
// and each failed check (`sian-export-check-<code>`) with what the server and the check say;
// a pending oil correction with the way to the queue, where it is approved.
function ExportFailure({ failure, line, onOpen, onOpenQueue }) {
  const { t, i18n } = useTranslation()
  const italian = i18n.language?.startsWith('it')
  return (
    <div data-test-subj={`sian-export-failure-${failure.id}`}>
      <Group gap="xs" wrap="wrap">
        <Text size="sm" fw={600}>
          {line ? lineName(t, line) : `#${failure.id}`}
          {line?.ticket?.queue_number ? ` · ${t('sian.export.partita', { number: line.ticket.queue_number })}` : ''}
        </Text>
        <Button variant="subtle" size="xs" leftSection={<IconListSearch size={14} />} onClick={onOpen} data-test-subj="sian-export-open-line">{t('sian.open')}</Button>
      </Group>
      <List size="sm">
        {failedChecks(failure.checks).map((result) => {
          const detail = checkDetail(t, result)
          return (
            <List.Item key={result.code} data-test-subj={`sian-export-check-${result.code}`}>
              <Text size="sm" fw={600} span>{checkLabel(t, result.code)}</Text>
              {italian && result.message && <Text size="xs">{result.message}</Text>}
              {detail && <Text size="xs">{detail}</Text>}
              {result.code === 'pending_correction' && <OpenQueueButton onClick={onOpenQueue} />}
            </List.Item>
          )
        })}
      </List>
    </div>
  )
}

// A tab of lines of the registry: the table with its server page, order and filters; the
// selection with "Verifica" (`sian-check`, STAFF) and "Conferma" (`sian-confirm`,
// can(user, 'sian.confirm')) on "Da rivedere", "Genera file" (`sian-export`, the same policy) on
// "Confermate", all three on "Tutte" (each for the selected lines whose actions allow it).
// Reloaded on the SIAN, stock, queue and bottling events, on the same page; `refreshKey` changes
// after a change made on the page.
export default function SianOperationsTab({ tab, user, policy, codes, campaigns, params, setParam, onOpen, onExported, refreshKey = 0 }) {
  const { t } = useTranslation()
  const navigate = useNavigate()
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
  const [askExport, setAskExport] = useState(false)
  const sender = useIdempotentSend()
  const busyRef = useRef(false)
  const canConfirm = can(user, 'sian.confirm')

  const filters = useMemo(() => {
    const base = tab === 'all' ? allFilters(params) : { ...TAB_QUERIES[tab], ...scopeFilters(params) }
    base.ordering = `${sort.direction === 'desc' ? '-' : ''}${sort.field},${sort.field === 'due_date' ? 'operation_date' : 'due_date'}`
    return base
  }, [tab, params, sort])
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
      const title = t('sian.check_done', {
        ok: states.filter((state) => state === 'ok').length,
        warn: states.filter((state) => state === 'warn').length,
        block: states.filter((state) => state === 'block').length,
      })
      if (states.includes('block')) notify.warning(title)
      else notify.success(title)
      load()
    } catch (err) {
      notify.error(sianErrorText(err, 'sian.check_failed'))
    } finally {
      busyRef.current = false
      setChecking(false)
    }
  }

  const runExport = async () => {
    if (busyRef.current || exportable.length === 0) return
    busyRef.current = true
    setExporting(true)
    setExportProblem(null)
    const ids = exportable.map((line) => line.id).sort((a, b) => a - b)
    try {
      const submission = await sender.send(`export:${ids.join(',')}`, (idempotencyKey) => apiFetch(paths.submissions, {
        method: 'POST', body: { ids }, idempotencyKey,
      }))
      setSelectedIds(new Set())
      notify.success(t('sian.export.done', { id: submission?.id, count: submission?.line_count ?? ids.length }))
      onExported?.(submission)
    } catch (err) {
      if (err instanceof ApiError && (err.code === 'export_check_failed' || err.code === 'not_confirmed')) {
        setExportProblem({
          code: err.code, failures: err.data?.failures ?? [], ids: err.data?.operation_ids ?? [], lines: exportable, message: sianErrorText(err, 'sian.export.failed'),
        })
      } else {
        notify.error(sianErrorText(err, 'sian.export.failed'))
      }
      load()
    } finally {
      busyRef.current = false
      setExporting(false)
    }
  }

  const codeOptions = useMemo(() => [...new Set((codes ?? []).map((code) => code.code))].map((code) => ({ value: code, label: code })), [codes])
  const ticket = params.get('ticket_id')
  const customer = params.get('customer_id')
  const submission = params.get('submission_id')
  // the partita of the address by its number and campaign, as the list's answer names it (null: unknown)
  const scoped = ticket && data?.ticket && String(data.ticket.id) === ticket ? data.ticket : null

  const scopeBadge = (testSubj, label, key) => (
    <Badge size="lg" variant="light" data-test-subj={testSubj}
      rightSection={<CloseButton size="xs" aria-label={t('sian.filters.clear')} onClick={() => setParam(key, '')} />}>
      {label}
    </Badge>
  )

  return (
    <Stack gap="sm">
      {tab === 'all' && (
        <Group gap="sm" wrap="wrap" align="flex-end">
          <NativeSelect label={t('sian.filters.status')} value={params.get('status') ?? ''} onChange={(event) => setParam('status', event.currentTarget.value)}
            data={[{ value: '', label: t('sian.filters.all_statuses') }, ...STATUSES.map((value) => ({ value, label: t(`sian.statuses.${value}`) }))]}
            data-test-subj="sian-filter-status" />
          <NativeSelect label={t('sian.filters.code')} value={params.get('code') ?? ''} onChange={(event) => setParam('code', event.currentTarget.value)}
            data={[{ value: '', label: t('sian.filters.all_codes') }, ...codeOptions]} data-test-subj="sian-filter-code" />
          <NativeSelect label={t('sian.filters.campaign')} value={params.get('campaign') ?? ''} onChange={(event) => setParam('campaign', event.currentTarget.value)}
            data={[{ value: '', label: t('sian.filters.all_campaigns') }, ...(campaigns ?? []).map((item) => ({ value: String(item.id), label: item.label }))]}
            data-test-subj="sian-filter-campaign" />
          <NativeSelect label={t('sian.filters.due')} value={params.get('due') ?? ''} onChange={(event) => setParam('due', event.currentTarget.value)}
            data={DUE_FILTERS.map((value) => ({ value, label: t(`sian.filters.due_${value || 'any'}`) }))} data-test-subj="sian-filter-due" />
          <Box miw={220} flex={1}>
            <CustomerPicker label={t('sian.filters.customer')} value={params.get('customer_id') ?? ''}
              onChange={(value) => setParam('customer_id', value ? String(value) : '')} data-test-subj="sian-filter-customer" />
          </Box>
          <Switch label={t('sian.filters.heads')} checked={params.get('heads') === 'true'} mb={8}
            onChange={(event) => setParam('heads', event.currentTarget.checked ? 'true' : '')} data-test-subj="sian-filter-heads" />
        </Group>
      )}

      {(ticket || submission || (customer && tab !== 'all')) && (
        <Group gap="xs" wrap="wrap">
          {ticket && scopeBadge('sian-filter-ticket', scoped
            ? t('sian.filters.ticket_number', { number: scoped.queue_number, campaign: scoped.campaign })
            : t('sian.filters.ticket', { id: ticket }), 'ticket_id')}
          {customer && tab !== 'all' && scopeBadge('sian-filter-customer-badge', t('sian.filters.customer_id', { id: customer }), 'customer_id')}
          {submission && tab === 'all' && scopeBadge('sian-filter-submission', t('sian.filters.submission', { id: submission }), 'submission_id')}
        </Group>
      )}

      {bulk.length > 0 && (
        <Group gap="sm" wrap="wrap">
          <Text size="sm" data-test-subj="sian-selected-count">{t('sian.selected', { count: selected.length })}</Text>
          {bulk.includes('check') && (
            <OnlineOnly showReason={false}>
              <Button variant="default" leftSection={<IconCheck size={16} />} loading={checking} disabled={checkable.length === 0 || checking} onClick={runCheck} data-test-subj="sian-check">
                {t('sian.actions.check')}
              </Button>
            </OnlineOnly>
          )}
          {bulk.includes('confirm') && canConfirm && (
            <OnlineOnly showReason={false}>
              <Button variant="filled" leftSection={<IconCircleCheckFilled size={16} />} disabled={confirmable.length === 0} onClick={() => setConfirming(confirmable)} data-test-subj="sian-confirm">
                {t('sian.actions.confirm_selected', { count: confirmable.length })}
              </Button>
            </OnlineOnly>
          )}
          {bulk.includes('export') && canConfirm && (
            <OnlineOnly showReason={false}>
              <Button variant={tab === 'confirmed' ? 'filled' : 'default'} leftSection={<IconFileExport size={16} />} loading={exporting}
                disabled={exportable.length === 0 || exporting} onClick={() => setAskExport(true)} data-test-subj="sian-export">
                {t('sian.actions.export_selected', { count: exportable.length })}
              </Button>
            </OnlineOnly>
          )}
          {!canConfirm && <Text size="xs" c="dimmed" data-test-subj="sian-confirm-not-allowed">{t('sian.confirm_not_allowed')}</Text>}
        </Group>
      )}

      {exportProblem && (
        <ErrorAlert error={exportProblem.message} data-test-subj="sian-export-failures">
          {exportProblem.failures.length > 0 && (
            <Stack gap="xs" mt={4}>
              {exportProblem.failures.map((failure) => (
                <ExportFailure key={failure.id} failure={failure} line={exportProblem.lines.find((item) => item.id === failure.id)}
                  onOpen={() => onOpen(failure.id)} onOpenQueue={() => navigate(QUEUE_PATH)} />
              ))}
            </Stack>
          )}
          {exportProblem.ids.length > 0 && <Text size="sm">{exportProblem.ids.map((id) => `#${id}`).join(', ')}</Text>}
        </ErrorAlert>
      )}

      {error && (
        <ErrorAlert error={error} data-test-subj="sian-load-error">
          <Button size="xs" variant="outline" color="red" mt="xs" onClick={() => load()} data-test-subj="sian-retry">{t('sian.retry')}</Button>
        </ErrorAlert>
      )}

      <SianOperationsTable
        tableId={`sian-operations-${tab}`}
        items={items}
        total={data?.count ?? 0}
        loading={loading}
        page={page}
        pageSize={pageSize}
        onPage={(index, size) => { setPage(index); setPageSize(size) }}
        sort={sort}
        onSort={setSort}
        selectable={selectable}
        selectedIds={selectable ? selectedIds : null}
        onSelect={selectable ? setSelectedIds : null}
        onOpen={(line) => onOpen(line.id)}
        showChecks={tab !== 'sent'}
        showOutcome={tab === 'sent' || tab === 'all'}
        outcomeView={tab === 'sent'}
        noItemsMessage={error
          ? t('sian.load_failed')
          : <EmptyState compact icon={<IconFiles size={28} stroke={1.5} aria-hidden />} title={t(`sian.empty.${tab}`)} data-test-subj="sian-empty" />}
      />

      {askExport && (
        <ConfirmModal
          title={t('sian.export.confirm_title')}
          confirmLabel={t('sian.actions.export')}
          onClose={() => setAskExport(false)}
          onConfirm={() => {
            setAskExport(false)
            runExport()
          }}
        >
          {t('sian.export.confirm_text', { count: exportable.length })}
        </ConfirmModal>
      )}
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
            notify.success(t('sian.confirm.done', { confirmed: counts.confirmed, awaiting: counts.awaiting_second }))
            load()
          }}
        />
      )}
    </Stack>
  )
}
