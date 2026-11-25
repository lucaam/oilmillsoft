import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import {
  EuiBadge,
  EuiBasicTable,
  EuiButton,
  EuiButtonEmpty,
  EuiCallOut,
  EuiEmptyPrompt,
  EuiFlexGroup,
  EuiFlexItem,
  EuiFormRow,
  EuiSelect,
  EuiSpacer,
  EuiText,
  EuiToolTip,
} from '@elastic/eui'
import { can } from '../../capabilities'
import CustomerComboBox from '../../components/CustomerComboBox'
import useLayoutMode, { TOUCH_TARGET } from '../../hooks/useLayoutMode'
import { apiFetch, onDataChanged } from '../../lib/api'
import { formatDateTime } from '../../lib/format'
import { useNotificationContext } from '../../notifications/NotificationProvider'
import OnlineOnly from '../../offline/OnlineOnly'
import useStockTanks from '../stock/useStockTanks'
import SianClassifyFlyout from './SianClassifyFlyout'
import SianReasonModal from './SianReasonModal'
import { PAGE_SIZE, STATUS_COLORS, categoryText, classificationsQuery, kgText, paths, sianErrorText, tankText, useIdempotentSend } from './sianApi'

const PAGE_SIZES = [25, 50, 100]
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

// The tab "Classificazioni" of the registry (`sian-tab-classifications`; fix round A1, guida v6
// §8.11.4, §8.13.8): the classifications of the oil, newest first (`sian-classifications`, rows
// `sian-classification-row-<id>`), filtered by tank (`sian-classifications-tank`, the tank view's
// ?tank_id=), owner (`sian-classifications-owner`, `sian-classifications-customer`) and state
// (`sian-classifications-active`); each with its SIAN line (`sian-classification-line-<id>`, opens
// its flyout). "Classifica olio" (`sian-classify-open`, can(user, 'sian.edit')) opens the
// SianClassifyFlyout; "Storna" (`sian-classification-reverse-<id>`, can(user,
// 'sian.classify_reverse'), ADMINS) reverses one with a reason (its draft is cancelled, a line
// already sent gets a cancellation; 409 already_reversed). A failed read is an error, never "no
// classification". Reloaded on the SIAN and stock events, on the same page.
// Props: { user, policy, params, setParams(changes: {key: value | null}), onOpenOperation(id), refreshKey }
export default function SianClassificationsTab({ user, policy, params, setParams, onOpenOperation, refreshKey = 0 }) {
  const { t } = useTranslation()
  const { addToast } = useNotificationContext()
  const { touch } = useLayoutMode()
  const target = touch ? TOUCH_TARGET : undefined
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

  const reverse = async ({ reason }) => {
    const item = reversing
    try {
      await sender.send(`reverse-classification:${item.id}`, (idempotencyKey) => apiFetch(paths.classificationReverse(item.id), {
        method: 'POST', body: { reason }, idempotencyKey,
      }))
    } catch (err) {
      throw new Error(sianErrorText(err, 'sian.classifications.reverse_failed'))
    }
    setReversing(null)
    addToast({ title: t('sian.classifications.reverse_done', { id: item.id }), color: 'success' })
    load()
  }

  const columns = [
    { field: 'classified_on', name: t('sian.classifications.columns.date'), width: '110px' },
    { field: 'tank', name: t('sian.fields.tank'), render: (tank) => tankText(tank) || '—' },
    { field: 'owner', name: t('sian.fields.subject'), render: (_owner, item) => <span data-test-subj={`sian-classification-owner-${item.id}`}>{ownerText(t, item)}</span> },
    {
      field: 'category_to',
      name: t('sian.classifications.columns.category'),
      render: (_value, item) => (
        <EuiFlexGroup gutterSize="xs" responsive={false} wrap alignItems="center">
          <EuiFlexItem grow={false}>
            <span data-test-subj={`sian-classification-categories-${item.id}`}>
              {`${categoryText(item.category_from, policy, t)} → ${categoryText(item.category_to, policy, t)}`}
            </span>
          </EuiFlexItem>
          <EuiFlexItem grow={false}>
            <EuiBadge color={item.kind === 'classification' ? 'hollow' : 'warning'} data-test-subj={`sian-classification-kind-${item.id}`}>
              {t(`sian.classifications.kinds.${item.kind}`, { defaultValue: item.kind })}
            </EuiBadge>
          </EuiFlexItem>
        </EuiFlexGroup>
      ),
    },
    { field: 'kg', name: t('sian.fields.oil_kg'), align: 'right', render: (kg, item) => <span data-test-subj={`sian-classification-kg-${item.id}`}>{kgText(kg)}</span> },
    { field: 'analysis_ref', name: t('sian.classifications.analysis_ref'), render: (value) => value || '—' },
    {
      field: 'operation',
      name: t('sian.classifications.columns.line'),
      render: (operation, item) => (operation ? (
        <EuiButtonEmpty size="xs" flush="left" css={target} onClick={() => onOpenOperation?.(operation.id)} data-test-subj={`sian-classification-line-${item.id}`}>
          <EuiFlexGroup gutterSize="xs" responsive={false} alignItems="center" component="span">
            <EuiFlexItem grow={false} component="span"><strong>{operation.code ?? '?'}</strong></EuiFlexItem>
            <EuiFlexItem grow={false} component="span">
              <EuiBadge color={STATUS_COLORS[operation.status] ?? 'default'} data-status={operation.status}>{t(`sian.statuses.${operation.status}`, { defaultValue: operation.status })}</EuiBadge>
            </EuiFlexItem>
          </EuiFlexGroup>
        </EuiButtonEmpty>
      ) : '—'),
    },
    {
      field: 'reversed',
      name: t('sian.classifications.columns.state'),
      render: (reversed, item) => (reversed ? (
        <EuiToolTip content={[item.reversed_by, formatDateTime(item.reversed_at), item.reverse_reason].filter(Boolean).join(' · ')}>
          <EuiBadge tabIndex={0} color="default" data-test-subj={`sian-classification-reversed-${item.id}`}>{t('sian.classifications.reversed')}</EuiBadge>
        </EuiToolTip>
      ) : (
        <EuiText size="xs" color="subdued"><span>{[item.created_by, formatDateTime(item.created_at)].filter(Boolean).join(' · ')}</span></EuiText>
      )),
    },
    ...(canReverse ? [{
      name: t('sian.classifications.columns.actions'),
      width: '120px',
      render: (item) => (item.reversed ? null : (
        <OnlineOnly showReason={false}>
          <EuiButtonEmpty size="xs" color="danger" iconType="editorUndo" css={target} onClick={() => setReversing(item)} data-test-subj={`sian-classification-reverse-${item.id}`}>
            {t('sian.classifications.reverse')}
          </EuiButtonEmpty>
        </OnlineOnly>
      )),
    }] : []),
  ]

  const tankOptions = [{ value: '', text: t('sian.classifications.all_tanks') }, ...tanks.map((tank) => ({ value: String(tank.id), text: tankText(tank) }))]
  const owner = params.get('owner') === 'mill' ? 'mill' : ''
  return (
    <>
      <EuiText size="s" color="subdued"><p>{t('sian.classifications.description')}</p></EuiText>
      <EuiSpacer size="s" />
      <EuiFlexGroup gutterSize="s" wrap alignItems="flexEnd" responsive={false}>
        <EuiFlexItem grow={false}>
          <EuiFormRow label={t('sian.fields.tank')} display="rowCompressed">
            <EuiSelect compressed value={params.get('tank_id') ?? ''} onChange={(event) => setParams({ tank_id: event.target.value })} options={tankOptions}
              data-test-subj="sian-classifications-tank" />
          </EuiFormRow>
        </EuiFlexItem>
        <EuiFlexItem grow={false}>
          <EuiFormRow label={t('sian.classifications.owner')} display="rowCompressed">
            <EuiSelect compressed value={owner}
              // the mill's oil only, or anyone's (a customer chosen beside)
              onChange={(event) => setParams(event.target.value === 'mill' ? { owner: 'mill', customer_id: null } : { owner: null })}
              options={[
                { value: '', text: t('sian.classifications.any_owner') },
                { value: 'mill', text: t('sian.mill_subject') },
              ]}
              data-test-subj="sian-classifications-owner" />
          </EuiFormRow>
        </EuiFlexItem>
        {owner !== 'mill' && (
          <EuiFlexItem css={{ minWidth: 220 }}>
            <EuiFormRow label={t('sian.filters.customer')} display="rowCompressed" fullWidth>
              <CustomerComboBox compressed value={params.get('customer_id') ?? ''} onChange={(value) => setParams({ customer_id: value ? String(value) : null })}
                data-test-subj="sian-classifications-customer" />
            </EuiFormRow>
          </EuiFlexItem>
        )}
        <EuiFlexItem grow={false}>
          <EuiFormRow label={t('sian.classifications.state')} display="rowCompressed">
            <EuiSelect compressed value={params.get('active') ?? ''} onChange={(event) => setParams({ active: event.target.value })}
              options={ACTIVE_FILTERS.map((value) => ({ value, text: t(`sian.classifications.active_${value || 'any'}`) }))}
              data-test-subj="sian-classifications-active" />
          </EuiFormRow>
        </EuiFlexItem>
        {canClassify && (
          <EuiFlexItem grow={false}>
            <OnlineOnly showReason={false}>
              <EuiButton size="s" fill iconType="tag" css={target} onClick={() => setClassifying(true)} data-test-subj="sian-classify-open">
                {t('sian.classifications.open')}
              </EuiButton>
            </OnlineOnly>
          </EuiFlexItem>
        )}
      </EuiFlexGroup>
      <EuiSpacer size="m" />

      {error && (
        <>
          <EuiCallOut color="danger" iconType="error" title={error} data-test-subj="sian-classifications-error">
            <EuiButton size="s" color="danger" onClick={() => load()} data-test-subj="sian-classifications-retry">{t('sian.retry')}</EuiButton>
          </EuiCallOut>
          <EuiSpacer size="s" />
        </>
      )}

      <EuiBasicTable
        tableCaption={t('sian.classifications.caption')}
        items={items}
        itemId="id"
        columns={columns}
        loading={loading}
        rowProps={(item) => ({ 'data-test-subj': `sian-classification-row-${item.id}` })}
        pagination={{ pageIndex: page, pageSize, totalItemCount: data?.count ?? 0, pageSizeOptions: PAGE_SIZES }}
        onChange={({ page: next }) => {
          if (!next) return
          setPage(next.index)
          setPageSize(next.size)
        }}
        noItemsMessage={error
          ? t('sian.classifications.load_failed')
          : loading && !data ? t('sian.loading') : (
            <EuiEmptyPrompt iconType="tag" titleSize="xs" title={<h3>{t('sian.classifications.empty')}</h3>} data-test-subj="sian-classifications-empty" />
          )}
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
            addToast({
              title: t('sian.classifications.done', { code: item?.operation?.code ?? '—', kg: kgText(item?.kg) }),
              color: 'success',
            })
            load()
          }}
        />
      )}
      {reversing && (
        <SianReasonModal
          title={t('sian.classifications.reverse_title', { id: reversing.id })}
          description={t('sian.classifications.reverse_help')}
          confirmText={t('sian.classifications.reverse')}
          danger
          testSubj="sian-classification-reverse"
          onConfirm={reverse}
          onCancel={() => setReversing(null)}
        />
      )}
    </>
  )
}
