import { useCallback, useEffect, useEffectEvent, useMemo, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { useNavigate } from 'react-router-dom'
import { Group, NativeSelect, Stack, Text, TextInput } from '@mantine/core'
import { useDebouncedValue } from '@mantine/hooks'
import { IconChecklist, IconExternalLink, IconFilePlus, IconPencil, IconSearch } from '@tabler/icons-react'
import { can } from '../../capabilities'
import useLayoutMode from '../../hooks/useLayoutMode'
import { ApiError, apiFetch, onDataChanged } from '../../lib/api'
import { formatDate } from '../../lib/format'
import { useOnlineOnly } from '../../offline/OnlineOnly'
import { DataTable, DateField, EmptyState, ErrorAlert, StatusBadge, notify } from '../../ui'
import SianManualModal from './SianManualModal'
import {
  FACT_KINDS, FACT_REASONS, FACT_REASON_TONES, FACT_SEARCH_MAX, PAGE_SIZE, SIAN_EVENTS, errorField, factCode, factMayRevise, factQuantity, factSubject,
  factText, factsQuery, manualDoneText, paths, placeLabel, sianErrorText, sourcePath,
} from './sianApi'

const SEARCH_DELAY_MS = 300
const FILTERS = Object.freeze(['q', 'since', 'until', 'kind', 'reason'])
const NO_FILTERS = Object.freeze({ q: '', since: '', until: '', kind: '', reason: '' })

// «Fatti senza riga»: the facts of the system the register has no line to record from (never a
// line, the last one discarded or rejected, or sent as a cancellation), of the current campaign
// unless a period says otherwise, by their day, paged on the server and searched by code, subject,
// tank, lot and partita. Each fact in words, as the «Sorgente» of the line it would make, with
// «Apri» towards it. «Registrata a mano» (can(user, 'sian.confirm')) opens the manual entry locked
// to the fact; «Crea la bozza» (can(user, 'sian.rebuild'), only where the server offers it) makes
// the draft of that fact alone. A refused filter is said under its field. Reloaded on the SIAN,
// stock, queue and bottling events and when `refreshKey` changes; onChanged() after a write.
export default function SianFactsTab({ user, policy, refreshKey = 0, onChanged }) {
  const { t } = useTranslation()
  const navigate = useNavigate()
  const { cards, touch } = useLayoutMode()
  const offline = useOnlineOnly()
  const [filters, setFilters] = useState(NO_FILTERS)
  const [search] = useDebouncedValue(filters.q.trim(), SEARCH_DELAY_MS)
  const [page, setPage] = useState(0)
  const [pageSize, setPageSize] = useState(PAGE_SIZE)
  const [data, setData] = useState(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState(null) // { text, field }: field one of FILTERS, or null
  const [recording, setRecording] = useState(null)
  const [drafting, setDrafting] = useState(null)
  const [draftError, setDraftError] = useState(null) // { fact, text }
  const busy = useRef(false)
  // the last read asked: an answer to an earlier one (an event's reload) never replaces it
  const latest = useRef(0)
  const canRecord = can(user, 'sian.confirm')
  const canDraft = can(user, 'sian.rebuild')

  const queryString = factsQuery({ ...filters, q: search }, { page, pageSize }).toString()
  const load = useCallback(async (signal) => {
    const mine = latest.current + 1
    latest.current = mine
    setLoading(true)
    try {
      const answer = await apiFetch(`${paths.facts}?${queryString}`, { signal })
      if (mine !== latest.current) return
      setData(answer)
      setError(null)
    } catch (err) {
      if (err?.name === 'AbortError' || mine !== latest.current) return
      // the last page emptied (its facts got a line): the server has no such page any more
      if (err instanceof ApiError && err.status === 404 && page > 0) {
        setPage(page - 1)
        return
      }
      const field = errorField(err)
      const onFilter = FILTERS.includes(field)
      setError({ text: sianErrorText(err, 'sian.facts.load_failed'), field: onFilter ? field : null })
      // the facts shown were of other filters; a failed read keeps them
      if (onFilter) setData(null)
    } finally {
      if (mine === latest.current && !signal?.aborted) setLoading(false)
    }
  }, [queryString, page])

  useEffect(() => {
    const controller = new AbortController()
    load(controller.signal)
    return () => controller.abort()
  }, [load])
  useEffect(() => onDataChanged(SIAN_EVENTS, () => load()), [load])
  const reload = useEffectEvent(() => load())
  useEffect(() => {
    if (refreshKey > 0) reload()
  }, [refreshKey])

  const items = useMemo(() => data?.results ?? [], [data])
  const change = (name) => (value) => {
    setFilters((previous) => ({ ...previous, [name]: value }))
    setPage(0)
    setDraftError(null)
  }
  const fieldError = (name) => (error?.field === name ? error.text : undefined)

  const draft = async (fact) => {
    if (busy.current) return
    busy.current = true
    setDrafting(fact.source_key)
    setDraftError(null)
    try {
      const counts = await apiFetch(paths.rebuild, { method: 'POST', body: { source_key: fact.source_key } })
      if ((counts?.created ?? 0) > 0) notify.success(t('sian.facts.rebuild_done', { fact: factText(t, fact) }))
      else if ((counts?.existing ?? 0) > 0) notify.info(t('sian.facts.rebuild_existing', { fact: factText(t, fact) }))
      else notify.warning(t('sian.facts.rebuild_skipped', { fact: factText(t, fact) }))
      onChanged?.()
    } catch (err) {
      setDraftError({ fact, text: sianErrorText(err, 'sian.facts.rebuild_failed') })
    } finally {
      busy.current = false
      setDrafting(null)
    }
  }

  const columns = [
    {
      field: 'source', name: t('sian.facts.columns.fact'), width: '15rem', hideable: false, mobileOptions: { enlarge: true },
      render: (_source, fact) => <span data-test-subj={`sian-facts-text-${fact.source_key}`}>{factText(t, fact)}</span>,
    },
    { field: 'occurred_at', name: t('sian.columns.date'), width: '6rem', render: (day) => formatDate(day) },
    {
      field: 'code', name: t('sian.columns.code'), width: '5rem',
      render: (_code, fact) => <Text component="strong" fw={700} size="sm" data-test-subj={`sian-facts-code-${fact.source_key}`}>{factCode(fact)}</Text>,
    },
    { field: 'customer', name: t('sian.columns.subject'), width: '7rem', render: (_customer, fact) => factSubject(t, fact) },
    { field: 'tank', name: t('sian.columns.place'), width: '8rem', render: (_tank, fact) => placeLabel(fact) },
    { field: 'oil_kg', name: t('sian.facts.columns.quantity'), align: 'right', render: (_kg, fact) => factQuantity(t, fact) },
    {
      field: 'reason', name: t('sian.facts.columns.reason'), width: '8rem', hideable: false, mobileOptions: { header: false },
      render: (reason, fact) => (
        <StatusBadge tone={FACT_REASON_TONES[reason] ?? 'neutral'} data-reason={reason} data-test-subj={`sian-facts-reason-${fact.source_key}`}>
          {t(`sian.facts.reasons.${reason}`, { defaultValue: reason })}
        </StatusBadge>
      ),
    },
  ]

  // the entry by hand, the action of the list: a full-width button on a card
  const recordAction = (fact) => (canRecord && fact.actions?.includes('manual') ? {
    name: t('sian.actions.manual'), icon: IconPencil, isDisabled: offline.disabled, onClick: () => setRecording(fact),
    'data-test-subj': 'sian-facts-manual',
  } : null)
  const actions = [
    {
      // in the row on a desk; in its ⋯ on a touch screen, where the row keeps room for the fact
      name: t('sian.facts.actions.rebuild'), icon: IconFilePlus, type: 'button', isPrimary: !cards && !touch,
      available: (fact) => canDraft && Boolean(fact.actions?.includes('rebuild')),
      enabled: () => !offline.disabled && drafting === null,
      disabledReason: offline.reason ?? undefined,
      onClick: draft,
      'data-test-subj': 'sian-facts-rebuild',
    },
    {
      name: t('sian.facts.actions.open'), icon: IconExternalLink, isPrimary: true,
      available: (fact) => Boolean(sourcePath(fact.source, fact.code)),
      onClick: (fact) => navigate(sourcePath(fact.source, fact.code)),
      'data-test-subj': 'sian-facts-open',
    },
  ]

  let noItems = <EmptyState compact icon={<IconChecklist size={28} stroke={1.5} aria-hidden />} title={t('sian.facts.empty')} data-test-subj="sian-facts-empty" />
  if (error?.field) noItems = t('sian.facts.fix_filters')
  else if (error) noItems = t('sian.facts.load_failed')

  return (
    <Stack gap="sm">
      <Group gap="sm" wrap="wrap" align="flex-end">
        <TextInput label={t('sian.facts.filters.search')} placeholder={t('sian.facts.filters.search_placeholder')} leftSection={<IconSearch size={16} aria-hidden />}
          maxLength={FACT_SEARCH_MAX} value={filters.q} onChange={(event) => change('q')(event.currentTarget.value)} error={fieldError('q')}
          miw={240} flex={1} data-test-subj="sian-facts-search" />
        <DateField label={t('sian.facts.filters.since')} description={t('sian.facts.filters.since_help')} value={filters.since} onChange={change('since')}
          error={fieldError('since')} data-test-subj="sian-facts-since" />
        <DateField label={t('sian.facts.filters.until')} value={filters.until} onChange={change('until')} error={fieldError('until')} data-test-subj="sian-facts-until" />
        <NativeSelect label={t('sian.facts.filters.kind')} value={filters.kind} onChange={(event) => change('kind')(event.currentTarget.value)} error={fieldError('kind')}
          data={[{ value: '', label: t('sian.facts.filters.all_kinds') }, ...FACT_KINDS.map((kind) => ({ value: kind, label: t(`sian.source_kinds.${kind}`) }))]}
          data-test-subj="sian-facts-kind" />
        <NativeSelect label={t('sian.facts.filters.reason')} value={filters.reason} onChange={(event) => change('reason')(event.currentTarget.value)}
          error={fieldError('reason')}
          data={[{ value: '', label: t('sian.facts.filters.all_reasons') }, ...FACT_REASONS.map((reason) => ({ value: reason, label: t(`sian.facts.reasons.${reason}`) }))]}
          data-test-subj="sian-facts-reason" />
      </Group>

      {offline.disabled && (canRecord || canDraft) && <Text size="xs" c="dimmed" data-test-subj="sian-facts-offline">{offline.reason}</Text>}
      <ErrorAlert error={error && !error.field ? error.text : null} onRetry={() => load()} retryTestSubj="sian-facts-retry" data-test-subj="sian-facts-error" />
      <ErrorAlert error={draftError?.text} title={draftError ? t('sian.facts.rebuild_failed_for', { fact: factText(t, draftError.fact) }) : undefined}
        data-test-subj="sian-facts-rebuild-error" />

      <DataTable
        tableId="sian-facts"
        caption={t('sian.facts.caption')}
        items={items}
        itemId="source_key"
        columns={columns}
        loading={loading}
        searchable={false}
        pagination={{
          total: data?.count ?? 0, pageIndex: page, pageSize, testSubj: 'sian-facts-page',
          onChange: (next) => { setPage(next.pageIndex); setPageSize(next.pageSize) },
        }}
        cards={cards}
        primaryAction={recordAction}
        actions={actions}
        rowProps={(fact) => ({ 'data-test-subj': `sian-facts-row-${fact.source_key}` })}
        noItemsMessage={noItems}
        data-test-subj="sian-facts-table"
      />

      {recording && (
        <SianManualModal
          sourceKey={recording.source_key}
          sourceLabel={factText(t, recording)}
          operationDate={recording.occurred_at}
          sentBefore={factMayRevise(recording)}
          policy={policy}
          onCancel={() => setRecording(null)}
          onDone={(line) => {
            setRecording(null)
            notify.success(manualDoneText(t, line))
            onChanged?.()
          }}
        />
      )}
    </Stack>
  )
}
