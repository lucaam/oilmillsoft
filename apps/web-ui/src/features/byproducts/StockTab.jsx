import { useCallback, useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Box, Button, Group, NativeSelect, Pagination, Paper, SimpleGrid, Stack, Text, Title } from '@mantine/core'
import { IconPlus, IconRefresh } from '@tabler/icons-react'
import { can } from '../../capabilities'
import { apiFetch, fetchPage, onDataChanged } from '../../lib/api'
import { formatDateTime, formatKg } from '../../lib/format'
import OnlineOnly from '../../offline/OnlineOnly'
import { DataTable, EmptyState, ErrorAlert, ReasonModal, notify } from '../../ui'
import { useSubmissionKeys } from '../credits/creditsApi'
import { PAGE_SIZE, REASON_MIN, errorText, movementsPath, reversePath, signedUnits } from './byproductsApi'
import MovementModal from './MovementModal'

// The bags and kg of each active article, the production (byproducts.write) and the adjustments
// (stock.adjust), the movements of an article with the reversal of those recorded by hand.
// Movements are immutable: no undo. onChanged() reloads the articles of the page.
export default function StockTab({ user, products, onChanged }) {
  const { t } = useTranslation()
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
  // an article arrived after the first render (the page reloaded its articles)
  const shownId = productId || (first ? String(first.id) : '')
  const selected = products.find((product) => String(product.id) === shownId) ?? null

  const load = useCallback(async () => {
    if (!shownId) return
    setLoadError('')
    try {
      const data = await fetchPage(movementsPath(shownId), { page: page + 1, pageSize: PAGE_SIZE })
      setMovements(data.results)
      setCount(data.count)
      if (data.page !== page + 1) setPage(data.page - 1) // the page asked is gone: the first came
    } catch (err) {
      setMovements(null)
      setLoadError(errorText(err, 'byproducts.stock.load_failed'))
    }
  }, [shownId, page])

  useEffect(() => { load() }, [load])
  useEffect(() => onDataChanged(['byproducts.'], load), [load])

  const saved = () => {
    setModal(null)
    notify.success(t('byproducts.movement.saved'))
    load()
    onChanged?.()
  }

  const reverse = async (reason) => {
    try {
      await submissions.send(`reverse:${reversing.id}`, (idempotencyKey) => apiFetch(reversePath(reversing.id), {
        method: 'POST', body: { reason }, idempotencyKey,
      }))
    } catch (err) {
      throw errorText(err, 'byproducts.movement.reverse_failed')
    }
    setReversing(null)
    notify.success(t('byproducts.movement.reversed'))
    load()
    onChanged?.()
  }

  if (!products.length) {
    return <EmptyState title={t('byproducts.stock.no_products')} description={t('byproducts.stock.no_products_help')} data-test-subj="byprod-stock-empty" />
  }

  const columns = [
    { field: 'occurred_at', name: t('byproducts.columns.date'), render: (value) => formatDateTime(value) },
    { field: 'kind', name: t('byproducts.columns.kind'), render: (kind) => t(`byproducts.movement_kinds.${kind}`) },
    { name: t('byproducts.columns.units'), align: 'right', render: (movement) => <span data-test-subj="byprod-movement-units">{signedUnits(movement)}</span> },
    { field: 'kg', name: t('byproducts.columns.kg'), align: 'right', render: (value) => formatKg(value) },
    { field: 'reason', name: t('byproducts.columns.reason'), render: (value, movement) => value || (movement.sale_id ? t('byproducts.stock.sale_ref', { id: movement.sale_id }) : '—') },
    { field: 'created_by', name: t('byproducts.columns.user'), render: (value) => value || '—' },
  ]
  const actions = [
    {
      name: t('byproducts.movement.reverse'),
      available: (movement) => movement.reversible && canAdjust,
      render: (movement) => (
        <OnlineOnly showReason={false}>
          <Button size="xs" variant="subtle" color="red" onClick={() => setReversing(movement)} data-test-subj="byprod-reverse">
            {t('byproducts.movement.reverse')}
          </Button>
        </OnlineOnly>
      ),
    },
    {
      name: t('byproducts.movement.reversed_label'),
      available: (movement) => Boolean(movement.reversed_by_id),
      render: () => <Text size="xs" c="dimmed">{t('byproducts.movement.reversed_label')}</Text>,
    },
  ]
  const pages = Math.ceil(count / PAGE_SIZE)

  return (
    <Stack gap="lg">
      <SimpleGrid cols={{ base: 1, sm: 2, lg: 3 }} spacing="md">
        {active.map((product) => (
          <Paper key={product.id} withBorder p="md" data-test-subj={`byprod-stock-card-${product.code}`}>
            <Box data-test-subj={`byprod-stock-${product.code}`}>
              <Text size="sm" c="dimmed">{`${product.code} · ${product.name}`}</Text>
              <Text fz="xl" fw={700}>{t('byproducts.stock.units', { count: product.stock_units })}</Text>
              <Text size="sm" c="dimmed" data-test-subj={`byprod-stock-kg-${product.code}`}>{formatKg(product.stock_kg)}</Text>
            </Box>
            <Group gap="sm" mt="sm">
              {canWrite && (
                <OnlineOnly showReason={false}>
                  <Button variant="light" size="sm" leftSection={<IconPlus size={16} />} onClick={() => setModal({ product, kind: 'production' })} data-test-subj="byprod-production">
                    {t('byproducts.stock.production')}
                  </Button>
                </OnlineOnly>
              )}
              {canAdjust && (
                <OnlineOnly showReason={false}>
                  <Button size="sm" variant="subtle" onClick={() => setModal({ product, kind: 'adjustment_out' })} data-test-subj="byprod-adjust">
                    {t('byproducts.stock.adjust')}
                  </Button>
                </OnlineOnly>
              )}
            </Group>
          </Paper>
        ))}
      </SimpleGrid>
      <Stack gap="sm">
        <Group justify="space-between" align="flex-end" wrap="wrap">
          <Title order={3} size="h4">{t('byproducts.stock.movements')}</Title>
          <NativeSelect label={t('byproducts.stock.product')} value={shownId} onChange={(event) => { setProductId(event.currentTarget.value); setPage(0) }}
            data={products.map((product) => ({ value: String(product.id), label: `${product.code} · ${product.name}` }))} data-test-subj="byprod-movements-product" />
        </Group>
        {loadError ? (
          <ErrorAlert error={loadError} data-test-subj="byprod-movements-error">
            <Button mt="xs" size="xs" variant="outline" color="red" leftSection={<IconRefresh size={14} />} onClick={load} data-test-subj="byprod-movements-retry">
              {t('byproducts.retry')}
            </Button>
          </ErrorAlert>
        ) : (
          <Box data-test-subj="byprod-movements">
            <DataTable
              items={movements ?? []}
              columns={columns}
              actions={actions}
              loading={movements === null}
              searchable={false}
              stickyHeader={false}
              caption={t('byproducts.stock.movements')}
              noItemsMessage={t('byproducts.stock.no_movements')}
              rowProps={(movement) => ({ 'data-test-subj': `byprod-movement-row-${movement.id}` })}
            />
          </Box>
        )}
        {!loadError && pages > 1 && (
          <Group justify="flex-end">
            <Pagination total={pages} value={page + 1} onChange={(next) => setPage(next - 1)} data-test-subj="byprod-movements-pages" />
          </Group>
        )}
      </Stack>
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
          confirmLabel={t('byproducts.movement.reverse')}
          testSubj="byprod-reverse"
          onConfirm={reverse}
          onClose={() => setReversing(null)}
        />
      )}
    </Stack>
  )
}
