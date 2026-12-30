import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Box, Button, Group, NativeSelect, Stack, Text, Tooltip } from '@mantine/core'
import { IconArrowBackUp, IconTag } from '@tabler/icons-react'
import { can } from '../../capabilities'
import { apiFetch, onDataChanged } from '../../lib/api'
import { formatDate, formatDateTime } from '../../lib/format'
import OnlineOnly from '../../offline/OnlineOnly'
import { CustomerPicker, DataTable, EmptyState, ErrorAlert, ReasonModal, StatusBadge, notify } from '../../ui'
import useStockTanks from '../stock/useStockTanks'
import SianClassifyFlyout from './SianClassifyFlyout'
import { PAGE_SIZE, REASON_MAX, REASON_MIN, STATUS_TONES, categoryText, classificationsQuery, kgText, lotCodesText, paths, pendingLotsLeft, sianErrorText, tankText, useIdempotentSend } from './sianApi'

// the filters of the tab in the address (?tank_id= is the tank view's link)
export const CLASSIFICATION_KEYS = Object.freeze(['tank_id', 'owner', 'active'])
const ACTIVE_FILTERS = ['', 'true', 'false']

// The filters of the list from the address: the tank, the owner (a customer, or the mill), active
// or reversed; ids and flags only.
export function classificationFilters(params) {
  const filters = {}
  const tank = params.get('tank_id')
  if (tank && /^\d+$/.test(tank)) filters.tank_id = tank
  if (params.get('owner') === 'mill') filters.owner = 'mill'
  else if (params.get('customer_id') && /^\d+$/.test(params.get('customer_id'))) filters.customer_id = params.get('customer_id')
  if (['true', 'false'].includes(params.get('active'))) filters.active = params.get('active')
  return filters
}

const ownerText = (t, item) => (item.is_mill || !item.owner ? t('sian.mill_subject') : [item.owner.customer_number, item.owner.name].filter(Boolean).join(' · '))

// The tab "Classificazioni" of the registry (`sian-tab-classifications`): the classifications of
// the oil, newest first (`sian-classifications`, rows `sian-classification-row-<id>`), filtered by
// tank (the tank view's ?tank_id=), owner and state; each with its SIAN line (opens its flyout).
// "Classifica olio" (`sian-classify-open`, can(user, 'sian.edit')); "Storna"
// (`sian-classification-reverse-<id>`, can(user, 'sian.classify_reverse'), ADMINS) reverses one
// with a reason. A failed read is an error, never "no classification". Reloaded on the SIAN and
// stock events, on the same page.
export default function SianClassificationsTab({ user, policy, params, setParams, onOpenOperation, refreshKey = 0 }) {
  const { t } = useTranslation()
  const { tanks } = useStockTanks()
  const [page, setPage] = useState(0)
  const [pageSize, setPageSize] = useState(PAGE_SIZE)
  const [data, setData] = useState(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [classifying, setClassifying] = useState(false)
  const [reversing, setReversing] = useState(null)
  const sender = useIdempotentSend()
  const canClassify = can(user, 'sian.edit')
  const canReverse = can(user, 'sian.classify_reverse')

  const filters = useMemo(() => classificationFilters(params), [params])
  const filterKey = JSON.stringify(filters)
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
      const answer = await apiFetch(`${paths.classifications}?${classificationsQuery(JSON.parse(filterKey), { page, pageSize })}`, { signal })
      setData(answer)
      setError('')
    } catch (err) {
      if (err?.name === 'AbortError') return
      // a failed read is an error, never "no classification": what was shown stays
      setError(sianErrorText(err, 'sian.classifications.load_failed'))
    } finally {
      setLoading(false)
    }
  }, [filterKey, page, pageSize])

  useEffect(() => {
    const controller = new AbortController()
    load(controller.signal)
    return () => controller.abort()
  }, [load])
  useEffect(() => onDataChanged(['sian.', 'stock.'], () => load()), [load])
  const loadRef = useRef(load)
  loadRef.current = load
  useEffect(() => {
    if (refreshKey > 0) loadRef.current()
  }, [refreshKey])

  const items = useMemo(() => data?.results ?? [], [data])

  const reverse = async (reason) => {
    const item = reversing
    let answer
    try {
      answer = await sender.send(`reverse-classification:${item.id}`, (idempotencyKey) => apiFetch(paths.classificationReverse(item.id), {
        method: 'POST', body: { reason }, idempotencyKey,
      }))
    } catch (err) {
      throw sianErrorText(err, 'sian.classifications.reverse_failed')
    }
    setReversing(null)
    const done = t('sian.classifications.reverse_done', { id: item.id })
    // the lots reclassified with no link to it stay in its category: the administrator reviews them
    const left = (answer?.warnings ?? []).find((warning) => warning?.code === 'lots_not_restored')?.lots ?? []
    if (left.length > 0) notify.warning(done, t('sian.classifications.lots_not_restored', { count: left.length, lots: lotCodesText(t, left) }))
    else notify.success(done)
    load()
  }

  const columns = [
    { field: 'classified_on', name: t('sian.classifications.columns.date'), width: '110px', render: (day) => formatDate(day) },
    { field: 'tank', name: t('sian.fields.tank'), render: (tank) => tankText(tank) || '—' },
    { field: 'owner', name: t('sian.fields.subject'), render: (_owner, item) => <span data-test-subj={`sian-classification-owner-${item.id}`}>{ownerText(t, item)}</span> },
    {
      field: 'category_to',
      name: t('sian.classifications.columns.category'),
      render: (_value, item) => (
        <Group gap="xs" wrap="wrap">
          <span data-test-subj={`sian-classification-categories-${item.id}`}>
            {`${categoryText(item.category_from, policy, t)} → ${categoryText(item.category_to, policy, t)}`}
          </span>
          <StatusBadge tone={item.kind === 'classification' ? 'neutral' : 'warning'} variant={item.kind === 'classification' ? 'outline' : 'light'}
            data-test-subj={`sian-classification-kind-${item.id}`}>
            {t(`sian.classifications.kinds.${item.kind}`, { defaultValue: item.kind })}
          </StatusBadge>
        </Group>
      ),
    },
    { field: 'kg', name: t('sian.fields.oil_kg'), align: 'right', render: (kg, item) => <span data-test-subj={`sian-classification-kg-${item.id}`}>{kgText(kg)}</span> },
    { field: 'analysis_ref', name: t('sian.classifications.analysis_ref'), render: (value) => value || '—' },
    {
      field: 'operation',
      name: t('sian.classifications.columns.line'),
      render: (operation, item) => (operation ? (
        <Button variant="subtle" size="xs" px={4} onClick={() => onOpenOperation?.(operation.id)} data-test-subj={`sian-classification-line-${item.id}`}>
          <Group gap="xs" component="span" wrap="nowrap">
            <strong>{operation.code ?? '?'}</strong>
            <StatusBadge tone={STATUS_TONES[operation.status] ?? 'neutral'} data-status={operation.status}>{t(`sian.statuses.${operation.status}`, { defaultValue: operation.status })}</StatusBadge>
          </Group>
        </Button>
      ) : '—'),
    },
    {
      field: 'reversed',
      name: t('sian.classifications.columns.state'),
      render: (reversed, item) => (reversed ? (
        <Tooltip label={[item.reversed_by, formatDateTime(item.reversed_at), item.reverse_reason].filter(Boolean).join(' · ')} multiline maw={320}>
          <span tabIndex={0}><StatusBadge data-test-subj={`sian-classification-reversed-${item.id}`}>{t('sian.classifications.reversed')}</StatusBadge></span>
        </Tooltip>
      ) : (
        <Text size="xs" c="dimmed">{[item.created_by, formatDateTime(item.created_at)].filter(Boolean).join(' · ')}</Text>
      )),
    },
    ...(canReverse ? [{
      name: t('sian.classifications.columns.actions'),
      width: '120px',
      render: (item) => (item.reversed ? null : (
        <OnlineOnly showReason={false}>
          <Button variant="subtle" color="red" size="xs" leftSection={<IconArrowBackUp size={14} />} onClick={() => setReversing(item)} data-test-subj={`sian-classification-reverse-${item.id}`}>
            {t('sian.classifications.reverse')}
          </Button>
        </OnlineOnly>
      )),
    }] : []),
  ]

  const tankOptions = [{ value: '', label: t('sian.classifications.all_tanks') }, ...tanks.map((tank) => ({ value: String(tank.id), label: tankText(tank) }))]
  const owner = params.get('owner') === 'mill' ? 'mill' : ''
  return (
    <Stack gap="sm">
      <Group gap="sm" wrap="wrap" align="flex-end">
        <NativeSelect label={t('sian.fields.tank')} value={params.get('tank_id') ?? ''} onChange={(event) => setParams({ tank_id: event.currentTarget.value })} data={tankOptions}
          data-test-subj="sian-classifications-tank" />
        <NativeSelect label={t('sian.classifications.owner')} value={owner}
          // the mill's oil only, or anyone's (a customer chosen beside)
          onChange={(event) => setParams(event.currentTarget.value === 'mill' ? { owner: 'mill', customer_id: null } : { owner: null })}
          data={[
            { value: '', label: t('sian.classifications.any_owner') },
            { value: 'mill', label: t('sian.mill_subject') },
          ]}
          data-test-subj="sian-classifications-owner" />
        {owner !== 'mill' && (
          <Box miw={220} flex={1}>
            <CustomerPicker label={t('sian.filters.customer')} value={params.get('customer_id') ?? ''}
              onChange={(value) => setParams({ customer_id: value ? String(value) : null })} data-test-subj="sian-classifications-customer" />
          </Box>
        )}
        <NativeSelect label={t('sian.classifications.state')} value={params.get('active') ?? ''} onChange={(event) => setParams({ active: event.currentTarget.value })}
          data={ACTIVE_FILTERS.map((value) => ({ value, label: t(`sian.classifications.active_${value || 'any'}`) }))}
          data-test-subj="sian-classifications-active" />
        {canClassify && (
          <OnlineOnly showReason={false}>
            <Button variant="filled" leftSection={<IconTag size={16} />} onClick={() => setClassifying(true)} data-test-subj="sian-classify-open">
              {t('sian.classifications.open')}
            </Button>
          </OnlineOnly>
        )}
      </Group>

      {error && (
        <ErrorAlert error={error} data-test-subj="sian-classifications-error">
          <Button size="xs" variant="outline" color="red" mt="xs" onClick={() => load()} data-test-subj="sian-classifications-retry">{t('sian.retry')}</Button>
        </ErrorAlert>
      )}

      <DataTable
        caption={t('sian.classifications.caption')}
        items={items}
        columns={columns}
        loading={loading}
        searchable={false}
        pagination={{ total: data?.count ?? 0, pageIndex: page, pageSize, onChange: (next) => { setPage(next.pageIndex); setPageSize(next.pageSize) } }}
        rowProps={(item) => ({ 'data-test-subj': `sian-classification-row-${item.id}` })}
        noItemsMessage={error
          ? t('sian.classifications.load_failed')
          : <EmptyState compact icon={<IconTag size={28} stroke={1.5} aria-hidden />} title={t('sian.classifications.empty')} data-test-subj="sian-classifications-empty" />}
        data-test-subj="sian-classifications"
      />

      {classifying && (
        <SianClassifyFlyout
          policy={policy}
          initialTankId={filters.tank_id ?? ''}
          initialCustomerId={filters.customer_id ?? ''}
          onClose={() => setClassifying(false)}
          onDone={(item) => {
            setClassifying(false)
            const done = t('sian.classifications.done', { code: item?.operation?.code ?? '—', kg: kgText(item?.kg) })
            const left = pendingLotsLeft(t, (item?.warnings ?? []).find((warning) => warning?.code === 'pending_lots_not_reclassified')?.run_ids)
            if (left) notify.warning(done, left)
            else notify.success(done)
            load()
          }}
        />
      )}
      {reversing && (
        <ReasonModal
          title={t('sian.classifications.reverse_title', { id: reversing.id })}
          description={t('sian.classifications.reverse_help')}
          confirmLabel={t('sian.classifications.reverse')}
          minLength={REASON_MIN}
          maxLength={REASON_MAX}
          testSubj="sian-classification-reverse"
          onConfirm={reverse}
          onClose={() => setReversing(null)}
        />
      )}
    </Stack>
  )
}
