import { useCallback, useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import {
  EuiBadge,
  EuiBasicTable,
  EuiButton,
  EuiButtonEmpty,
  EuiCallOut,
  EuiFlexGroup,
  EuiFlexItem,
  EuiSpacer,
  EuiSwitch,
  EuiText,
} from '@elastic/eui'
import { can } from '../../capabilities'
import { apiFetch, onDataChanged } from '../../lib/api'
import { formatEuro, formatKg } from '../../lib/format'
import { useNotificationContext } from '../../notifications/NotificationProvider'
import OnlineOnly from '../../offline/OnlineOnly'
import ReasonModal from '../credits/ReasonModal'
import { documentLabel, useSubmissionKeys } from '../credits/creditsApi'
import { PAGE_SIZE, SALES_PATH, VOID_REASON_MIN, errorText, salePath } from './byproductsApi'
import SaleDocumentFlyout from './SaleDocumentFlyout'
import SaleFlyout from './SaleFlyout'

// The tab "Vendite" of the by-products (docs/specs/amministrazione-sian-pacchetti.md §10.5): the
// sales (`byprod-sales-table`, rows `byprod-sale-row-<id>`) with their gross amount, the fiscal
// document or the badge "to be issued", the new sale (`byprod-sale-add` opens `byprod-sale-new`,
// byproducts.write), the document issued later (`byprod-sale-link-document`) and the void
// (`byprod-sale-void`, byproducts.void, with a reason). No undo: a sale is voided.
// Props: { user, products, onChanged() } (the page reloads the articles: the stock changed).
export default function SalesTab({ user, products, onChanged }) {
  const { t } = useTranslation()
  const { addToast } = useNotificationContext()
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
      const filter = withoutDocument ? '&without_document=true' : ''
      const data = await apiFetch(`${SALES_PATH}?page=${page + 1}&page_size=${PAGE_SIZE}${filter}`)
      setSales(data.results)
      setCount(data.count)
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

  const voidSale = async ({ reason }) => {
    try {
      await submissions.send(`void:${voiding.id}`, (idempotencyKey) => apiFetch(`${salePath(voiding.id)}void/`, {
        method: 'POST', body: { reason }, idempotencyKey,
      }))
    } catch (err) {
      throw new Error(errorText(err, 'byproducts.sales.void_failed'))
    }
    setVoiding(null)
    addToast({ title: t('byproducts.sales.voided'), color: 'success' })
    changed()
  }

  const customerText = (sale) => (sale.customer ? `${sale.customer.customer_number} · ${sale.customer.full_name}` : t('byproducts.sale.passer_by'))
  const documentCell = (sale) => {
    if (sale.has_document) {
      return (
        <span data-test-subj="byprod-sale-document">
          {documentLabel(t, sale.fiscal_document)}
          {!sale.document_certifies && <> <EuiBadge color="warning">{t('byproducts.sales.document_unconfirmed')}</EuiBadge></>}
        </span>
      )
    }
    return <EuiBadge color="warning" data-test-subj="byprod-sale-document-pending">{t('byproducts.sales.document_pending')}</EuiBadge>
  }

  const columns = [
    { field: 'sold_on', name: t('byproducts.columns.date') },
    { name: t('byproducts.columns.customer'), render: (sale) => customerText(sale) },
    {
      name: t('byproducts.columns.lines'),
      render: (sale) => sale.lines.map((line) => t('byproducts.sales.line', { code: line.product_code, units: line.units })).join(', '),
    },
    { field: 'kg', name: t('byproducts.columns.kg'), render: (value) => formatKg(value) },
    { field: 'method', name: t('byproducts.columns.method'), render: (method) => t(`credits.methods.${method}`) },
    {
      field: 'amount',
      name: t('byproducts.columns.amount'),
      render: (value, sale) => (
        <span data-test-subj="byprod-sale-amount">
          {formatEuro(value)}
          {sale.voided_at && <> <EuiBadge color="hollow" data-test-subj="byprod-sale-voided">{t('byproducts.sales.voided_badge')}</EuiBadge></>}
        </span>
      ),
    },
    { name: t('byproducts.columns.document'), render: (sale) => documentCell(sale) },
    {
      name: t('byproducts.columns.actions'),
      render: (sale) => (sale.voided_at ? null : (
        <EuiFlexGroup gutterSize="xs" responsive={false} wrap>
          {canWrite && !sale.has_document && (
            <EuiFlexItem grow={false}>
              <OnlineOnly showReason={false}>
                <EuiButtonEmpty size="xs" onClick={() => setLinking(sale)} data-test-subj="byprod-sale-link-document">
                  {t('byproducts.sales.link_document')}
                </EuiButtonEmpty>
              </OnlineOnly>
            </EuiFlexItem>
          )}
          {canVoid && (
            <EuiFlexItem grow={false}>
              <OnlineOnly showReason={false}>
                <EuiButtonEmpty size="xs" color="danger" onClick={() => setVoiding(sale)} data-test-subj="byprod-sale-void">
                  {t('byproducts.sales.void')}
                </EuiButtonEmpty>
              </OnlineOnly>
            </EuiFlexItem>
          )}
        </EuiFlexGroup>
      )),
    },
  ]

  return (
    <>
      <EuiFlexGroup justifyContent="spaceBetween" alignItems="center" wrap>
        <EuiFlexItem grow={false}>
          <EuiSwitch label={t('byproducts.sales.only_without_document')} checked={withoutDocument}
            onChange={(event) => { setWithoutDocument(event.target.checked); setPage(0) }} data-test-subj="byprod-sales-without-document" />
        </EuiFlexItem>
        {canWrite && (
          <EuiFlexItem grow={false}>
            <OnlineOnly>
              <EuiButton fill iconType="plusInCircle" onClick={() => setCreating(true)} data-test-subj="byprod-sale-add">
                {t('byproducts.sales.new')}
              </EuiButton>
            </OnlineOnly>
          </EuiFlexItem>
        )}
      </EuiFlexGroup>
      <EuiSpacer size="s" />
      <EuiText size="xs" color="subdued" data-test-subj="byprod-sales-vat-note"><p>{t('byproducts.sales.vat_note')}</p></EuiText>
      <EuiSpacer size="s" />
      {loadError ? (
        <EuiCallOut color="danger" iconType="error" title={loadError} data-test-subj="byprod-sales-error">
          <EuiButton size="s" onClick={load} data-test-subj="byprod-sales-retry">{t('byproducts.retry')}</EuiButton>
        </EuiCallOut>
      ) : (
        <EuiBasicTable
          items={sales ?? []}
          columns={columns}
          loading={sales === null}
          noItemsMessage={t('byproducts.sales.empty')}
          rowProps={(sale) => ({ 'data-test-subj': `byprod-sale-row-${sale.id}` })}
          pagination={{ pageIndex: page, pageSize: PAGE_SIZE, totalItemCount: count, showPerPageOptions: false }}
          onChange={({ page: next }) => next && setPage(next.index)}
          data-test-subj="byprod-sales-table"
        />
      )}
      {creating && <SaleFlyout products={products} onClose={() => setCreating(false)} onSaved={changed} />}
      {linking && (
        <SaleDocumentFlyout sale={linking} customerLabel={linking.customer?.customer_number} onClose={() => setLinking(null)} onLinked={changed} />
      )}
      {voiding && (
        <ReasonModal
          title={t('byproducts.sales.void_title')}
          description={t('byproducts.sales.void_text', { date: voiding.sold_on, amount: formatEuro(voiding.amount) })}
          label={t('byproducts.sales.void_reason')}
          minLength={VOID_REASON_MIN}
          confirmText={t('byproducts.sales.void')}
          danger
          testSubj="byprod-void"
          onConfirm={voidSale}
          onCancel={() => setVoiding(null)}
        />
      )}
    </>
  )
}
