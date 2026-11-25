import { useCallback, useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import {
  EuiBasicTable,
  EuiButton,
  EuiButtonEmpty,
  EuiCallOut,
  EuiEmptyPrompt,
  EuiFlexGrid,
  EuiFlexGroup,
  EuiFlexItem,
  EuiFormRow,
  EuiPanel,
  EuiSelect,
  EuiSpacer,
  EuiStat,
  EuiText,
  EuiTitle,
} from '@elastic/eui'
import { can } from '../../capabilities'
import { apiFetch, onDataChanged } from '../../lib/api'
import { formatDateTime, formatKg } from '../../lib/format'
import { useNotificationContext } from '../../notifications/NotificationProvider'
import OnlineOnly from '../../offline/OnlineOnly'
import ReasonModal from '../credits/ReasonModal'
import { useSubmissionKeys } from '../credits/creditsApi'
import { PAGE_SIZE, REASON_MIN, errorText, movementsPath, reversePath, signedUnits } from './byproductsApi'
import MovementModal from './MovementModal'

// The tab "Giacenza" of the by-products (docs/specs/amministrazione-sian-pacchetti.md §10.5): the
// bags and kg of each active article (`byprod-stock-<code>`), the production (`byprod-production`,
// byproducts.write) and the adjustments (`byprod-adjust`, stock.adjust), the movements of an
// article (`byprod-movements`, rows `byprod-movement-row-<id>`) with the reversal of those recorded
// by hand (`byprod-reverse`, stock.adjust, with a reason). Movements are immutable: no undo.
// Props: { user, products, onChanged() } (the page reloads the articles).
export default function StockTab({ user, products, onChanged }) {
  const { t } = useTranslation()
  const { addToast } = useNotificationContext()
  const submissions = useSubmissionKeys()
  const active = products.filter((product) => product.is_active)
  const first = active[0] ?? products[0] // the movements of an active article first
  const [productId, setProductId] = useState(first ? String(first.id) : '')
  const [movements, setMovements] = useState(null)
  const [count, setCount] = useState(0)
  const [page, setPage] = useState(0)
  const [loadError, setLoadError] = useState('')
  const [modal, setModal] = useState(null) // { product, kind }
  const [reversing, setReversing] = useState(null)
  const canWrite = can(user, 'byproducts.write')
  const canAdjust = can(user, 'stock.adjust')
  const selected = products.find((product) => String(product.id) === productId) ?? null

  useEffect(() => {
    if (!productId && first) setProductId(String(first.id))
  }, [first, productId])

  const load = useCallback(async () => {
    if (!productId) return
    setLoadError('')
    try {
      const data = await apiFetch(`${movementsPath(productId)}?page=${page + 1}&page_size=${PAGE_SIZE}`)
      setMovements(data.results)
      setCount(data.count)
    } catch (err) {
      setMovements(null)
      setLoadError(errorText(err, 'byproducts.stock.load_failed'))
    }
  }, [productId, page])

  useEffect(() => { load() }, [load])
  useEffect(() => onDataChanged(['byproducts.'], load), [load])

  const saved = () => {
    setModal(null)
    addToast({ title: t('byproducts.movement.saved'), color: 'success' })
    load()
    onChanged?.()
  }

  const reverse = async ({ reason }) => {
    try {
      await submissions.send(`reverse:${reversing.id}`, (idempotencyKey) => apiFetch(reversePath(reversing.id), {
        method: 'POST', body: { reason }, idempotencyKey,
      }))
    } catch (err) {
      throw new Error(errorText(err, 'byproducts.movement.reverse_failed'))
    }
    setReversing(null)
    addToast({ title: t('byproducts.movement.reversed'), color: 'success' })
    load()
    onChanged?.()
  }

  const columns = [
    { field: 'occurred_at', name: t('byproducts.columns.date'), render: (value) => formatDateTime(value) },
    { field: 'kind', name: t('byproducts.columns.kind'), render: (kind) => t(`byproducts.movement_kinds.${kind}`) },
    { name: t('byproducts.columns.units'), render: (movement) => <span data-test-subj="byprod-movement-units">{signedUnits(movement)}</span> },
    { field: 'kg', name: t('byproducts.columns.kg'), render: (value) => formatKg(value) },
    { field: 'reason', name: t('byproducts.columns.reason'), render: (value, movement) => value || (movement.sale_id ? t('byproducts.stock.sale_ref', { id: movement.sale_id }) : '—') },
    { field: 'created_by', name: t('byproducts.columns.user'), render: (value) => value || '—' },
    {
      name: t('byproducts.columns.actions'),
      render: (movement) => (movement.reversible && canAdjust ? (
        <OnlineOnly showReason={false}>
          <EuiButtonEmpty size="xs" color="danger" onClick={() => setReversing(movement)} data-test-subj="byprod-reverse">
            {t('byproducts.movement.reverse')}
          </EuiButtonEmpty>
        </OnlineOnly>
      ) : (movement.reversed_by_id ? <EuiText size="xs" color="subdued">{t('byproducts.movement.reversed_label')}</EuiText> : null)),
    },
  ]

  if (!products.length) {
    return <EuiEmptyPrompt iconType="layers" title={<h3>{t('byproducts.stock.no_products')}</h3>} body={<p>{t('byproducts.stock.no_products_help')}</p>} data-test-subj="byprod-stock-empty" />
  }

  return (
    <>
      <EuiFlexGrid columns={3} gutterSize="m">
        {active.map((product) => (
          <EuiFlexItem key={product.id}>
            <EuiPanel hasBorder paddingSize="m" data-test-subj={`byprod-stock-card-${product.code}`}>
              <EuiStat
                title={t('byproducts.stock.units', { count: product.stock_units })}
                description={`${product.code} · ${product.name}`}
                titleSize="m"
                data-test-subj={`byprod-stock-${product.code}`}
              >
                <EuiText size="s" color="subdued"><p data-test-subj={`byprod-stock-kg-${product.code}`}>{formatKg(product.stock_kg)}</p></EuiText>
              </EuiStat>
              <EuiSpacer size="s" />
              <EuiFlexGroup gutterSize="s" responsive={false} wrap>
                {canWrite && (
                  <EuiFlexItem grow={false}>
                    <OnlineOnly showReason={false}>
                      <EuiButton size="s" iconType="plusInCircle" onClick={() => setModal({ product, kind: 'production' })} data-test-subj="byprod-production">
                        {t('byproducts.stock.production')}
                      </EuiButton>
                    </OnlineOnly>
                  </EuiFlexItem>
                )}
                {canAdjust && (
                  <EuiFlexItem grow={false}>
                    <OnlineOnly showReason={false}>
                      <EuiButtonEmpty size="s" onClick={() => setModal({ product, kind: 'adjustment_out' })} data-test-subj="byprod-adjust">
                        {t('byproducts.stock.adjust')}
                      </EuiButtonEmpty>
                    </OnlineOnly>
                  </EuiFlexItem>
                )}
              </EuiFlexGroup>
            </EuiPanel>
          </EuiFlexItem>
        ))}
      </EuiFlexGrid>
      <EuiSpacer size="l" />
      <EuiFlexGroup alignItems="flexEnd" justifyContent="spaceBetween" wrap>
        <EuiFlexItem grow={false}><EuiTitle size="xs"><h3>{t('byproducts.stock.movements')}</h3></EuiTitle></EuiFlexItem>
        <EuiFlexItem grow={false}>
          <EuiFormRow label={t('byproducts.stock.product')} display="columnCompressed">
            <EuiSelect compressed options={products.map((product) => ({ value: String(product.id), text: `${product.code} · ${product.name}` }))}
              value={productId} onChange={(event) => { setProductId(event.target.value); setPage(0) }} data-test-subj="byprod-movements-product" />
          </EuiFormRow>
        </EuiFlexItem>
      </EuiFlexGroup>
      <EuiSpacer size="s" />
      {loadError ? (
        <EuiCallOut color="danger" iconType="error" title={loadError} data-test-subj="byprod-movements-error">
          <EuiButton size="s" onClick={load} data-test-subj="byprod-movements-retry">{t('byproducts.retry')}</EuiButton>
        </EuiCallOut>
      ) : (
        <EuiBasicTable
          items={movements ?? []}
          columns={columns}
          loading={movements === null}
          noItemsMessage={t('byproducts.stock.no_movements')}
          rowProps={(movement) => ({ 'data-test-subj': `byprod-movement-row-${movement.id}` })}
          pagination={{ pageIndex: page, pageSize: PAGE_SIZE, totalItemCount: count, showPerPageOptions: false }}
          onChange={({ page: next }) => next && setPage(next.index)}
          data-test-subj="byprod-movements"
        />
      )}
      {modal && (
        <MovementModal product={modal.product} kind={modal.kind} canAdjust={canAdjust} onClose={() => setModal(null)} onSaved={saved} />
      )}
      {reversing && (
        <ReasonModal
          title={t('byproducts.movement.reverse_title')}
          description={t('byproducts.movement.reverse_text', {
            kind: t(`byproducts.movement_kinds.${reversing.kind}`), units: reversing.units, code: selected?.code ?? '',
          })}
          label={t('byproducts.movement.reason')}
          minLength={REASON_MIN}
          confirmText={t('byproducts.movement.reverse')}
          danger
          testSubj="byprod-reverse"
          onConfirm={reverse}
          onCancel={() => setReversing(null)}
        />
      )}
    </>
  )
}
