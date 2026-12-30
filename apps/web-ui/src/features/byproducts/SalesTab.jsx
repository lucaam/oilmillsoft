import { useCallback, useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Box, Button, Checkbox, Group, Pagination, Stack, Text } from '@mantine/core'
import { IconPlus, IconRefresh } from '@tabler/icons-react'
import { can } from '../../capabilities'
import { apiFetch, fetchPage, onDataChanged } from '../../lib/api'
import { formatDate, formatEuro, formatKg } from '../../lib/format'
import OnlineOnly from '../../offline/OnlineOnly'
import { DataTable, ErrorAlert, ReasonModal, StatusBadge, notify } from '../../ui'
import { documentLabel, useSubmissionKeys } from '../credits/creditsApi'
import { PAGE_SIZE, SALES_PATH, VOID_REASON_MIN, errorText, salePath } from './byproductsApi'
import SaleDocumentFlyout from './SaleDocumentFlyout'
import SaleFlyout from './SaleFlyout'

// The sales with their gross amount and fiscal document (or "to be issued"): a new sale and the
// document issued later with byproducts.write, the void with byproducts.void and a reason. No undo.
// onChanged() reloads the articles of the page: the stock changed.
export default function SalesTab({ user, products, onChanged }) {
  const { t } = useTranslation()
  const submissions = useSubmissionKeys()
  const [sales, setSales] = useState(null)
  const [count, setCount] = useState(0)
  const [page, setPage] = useState(0)
  const [withoutDocument, setWithoutDocument] = useState(false)
  const [loadError, setLoadError] = useState('')
  const [creating, setCreating] = useState(false)
  const [linking, setLinking] = useState(null)
  const [voiding, setVoiding] = useState(null)
  const canWrite = can(user, 'byproducts.write')
  const canVoid = can(user, 'byproducts.void')

  const load = useCallback(async () => {
    setLoadError('')
    try {
      const data = await fetchPage(`${SALES_PATH}${withoutDocument ? '?without_document=true' : ''}`, { page: page + 1, pageSize: PAGE_SIZE })
      setSales(data.results)
      setCount(data.count)
      if (data.page !== page + 1) setPage(data.page - 1) // the page asked is gone: the first came
    } catch (err) {
      setSales(null)
      setLoadError(errorText(err, 'byproducts.sales.load_failed'))
    }
  }, [page, withoutDocument])

  useEffect(() => { load() }, [load])
  useEffect(() => onDataChanged(['byproducts.'], load), [load])

  const changed = () => {
    load()
    onChanged?.()
  }

  const voidSale = async (reason) => {
    try {
      await submissions.send(`void:${voiding.id}`, (idempotencyKey) => apiFetch(`${salePath(voiding.id)}void/`, {
        method: 'POST', body: { reason }, idempotencyKey,
      }))
    } catch (err) {
      throw errorText(err, 'byproducts.sales.void_failed')
    }
    setVoiding(null)
    notify.success(t('byproducts.sales.voided'))
    changed()
  }

  const customerText = (sale) => (sale.customer ? `${sale.customer.customer_number} · ${sale.customer.full_name}` : t('byproducts.sale.passer_by'))
  const documentCell = (sale) => {
    if (sale.has_document) {
      return (
        <Group gap={6} wrap="wrap" data-test-subj="byprod-sale-document">
          <span>{documentLabel(t, sale.fiscal_document)}</span>
          {!sale.document_certifies && <StatusBadge tone="warning">{t('byproducts.sales.document_unconfirmed')}</StatusBadge>}
        </Group>
      )
    }
    return <StatusBadge tone="warning" data-test-subj="byprod-sale-document-pending">{t('byproducts.sales.document_pending')}</StatusBadge>
  }

  const columns = [
    { field: 'sold_on', name: t('byproducts.columns.date'), render: (day) => formatDate(day) },
    { name: t('byproducts.columns.customer'), render: (sale) => customerText(sale) },
    {
      name: t('byproducts.columns.lines'),
      render: (sale) => sale.lines.map((line) => t('byproducts.sales.line', { code: line.product_code, units: line.units })).join(', '),
    },
    { field: 'kg', name: t('byproducts.columns.kg'), align: 'right', render: (value) => formatKg(value) },
    { field: 'method', name: t('byproducts.columns.method'), render: (method) => t(`credits.methods.${method}`) },
    {
      field: 'amount',
      name: t('byproducts.columns.amount'),
      align: 'right',
      render: (value, sale) => (
        <Group gap={6} justify="flex-end" wrap="nowrap" data-test-subj="byprod-sale-amount">
          <span>{formatEuro(value)}</span>
          {sale.voided_at && <StatusBadge data-test-subj="byprod-sale-voided">{t('byproducts.sales.voided_badge')}</StatusBadge>}
        </Group>
      ),
    },
    { name: t('byproducts.columns.document'), render: (sale) => documentCell(sale) },
  ]
  const actions = [
    {
      name: t('byproducts.sales.link_document'),
      available: (sale) => canWrite && !sale.voided_at && !sale.has_document,
      render: (sale) => (
        <OnlineOnly showReason={false}>
          <Button size="xs" variant="subtle" onClick={() => setLinking(sale)} data-test-subj="byprod-sale-link-document">{t('byproducts.sales.link_document')}</Button>
        </OnlineOnly>
      ),
    },
    {
      name: t('byproducts.sales.void'),
      available: (sale) => canVoid && !sale.voided_at,
      render: (sale) => (
        <OnlineOnly showReason={false}>
          <Button size="xs" variant="subtle" color="red" onClick={() => setVoiding(sale)} data-test-subj="byprod-sale-void">{t('byproducts.sales.void')}</Button>
        </OnlineOnly>
      ),
    },
  ]
  const pages = Math.ceil(count / PAGE_SIZE)

  return (
    <Stack gap="sm">
      <Group justify="space-between" align="center" wrap="wrap">
        <Checkbox label={t('byproducts.sales.only_without_document')} checked={withoutDocument}
          onChange={(event) => { setWithoutDocument(event.currentTarget.checked); setPage(0) }} data-test-subj="byprod-sales-without-document" />
        {canWrite && (
          <OnlineOnly>
            <Button variant="filled" leftSection={<IconPlus size={16} />} onClick={() => setCreating(true)} data-test-subj="byprod-sale-add">{t('byproducts.sales.new')}</Button>
          </OnlineOnly>
        )}
      </Group>
      <Text size="xs" c="dimmed" data-test-subj="byprod-sales-vat-note">{t('byproducts.sales.vat_note')}</Text>
      {loadError ? (
        <ErrorAlert error={loadError} data-test-subj="byprod-sales-error">
          <Button mt="xs" size="xs" variant="outline" color="red" leftSection={<IconRefresh size={14} />} onClick={load} data-test-subj="byprod-sales-retry">
            {t('byproducts.retry')}
          </Button>
        </ErrorAlert>
      ) : (
        <Box data-test-subj="byprod-sales-table">
          <DataTable
            items={sales ?? []}
            columns={columns}
            actions={actions}
            loading={sales === null}
            searchable={false}
            stickyHeader={false}
            caption={t('byproducts.tabs.sales')}
            noItemsMessage={t('byproducts.sales.empty')}
            rowProps={(sale) => ({ 'data-test-subj': `byprod-sale-row-${sale.id}` })}
          />
        </Box>
      )}
      {!loadError && pages > 1 && (
        <Group justify="flex-end">
          <Pagination total={pages} value={page + 1} onChange={(next) => setPage(next - 1)} data-test-subj="byprod-sales-pages" />
        </Group>
      )}
      {creating && <SaleFlyout products={products} onClose={() => setCreating(false)} onSaved={changed} />}
      {linking && (
        <SaleDocumentFlyout sale={linking} customerLabel={linking.customer?.customer_number} onClose={() => setLinking(null)} onLinked={changed} />
      )}
      {voiding && (
        <ReasonModal
          title={t('byproducts.sales.void_title')}
          description={t('byproducts.sales.void_text', { date: formatDate(voiding.sold_on), amount: formatEuro(voiding.amount) })}
          label={t('byproducts.sales.void_reason')}
          minLength={VOID_REASON_MIN}
          confirmLabel={t('byproducts.sales.void')}
          testSubj="byprod-void"
          onConfirm={voidSale}
          onClose={() => setVoiding(null)}
        />
      )}
    </Stack>
  )
}
