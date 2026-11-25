import { useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import {
  EuiButton,
  EuiButtonEmpty,
  EuiCallOut,
  EuiFlexGroup,
  EuiFlexItem,
  EuiFlyout,
  EuiFlyoutBody,
  EuiFlyoutFooter,
  EuiFlyoutHeader,
  EuiText,
  EuiTitle,
} from '@elastic/eui'
import { ApiError, apiFetch } from '../../lib/api'
import { formatEuro } from '../../lib/format'
import { useNotificationContext } from '../../notifications/NotificationProvider'
import OnlineOnly from '../../offline/OnlineOnly'
import { newIdempotencyKey } from '../credits/creditsApi'
import { errorText, salePath } from './byproductsApi'
import SaleDocumentSection, { documentBody, emptyDocument } from './SaleDocumentSection'

// The fiscal document issued after a by-product sale (POST /byproducts/sales/{id}/fiscal-document/,
// docs/specs/amministrazione-sian-pacchetti.md §10.4): a new commercial document or invoice, or
// an existing one; the reconciliation item SALE_WITHOUT_DOCUMENT resolves. Opened from the sales
// of ByProductsPage and from the reconciliation's "Collega documento" of a sale.
// Props: { sale: { id, sold_on, amount, customer_id? }, customerLabel?, onClose, onLinked(sale) }
// (the opener checks can(user, 'byproducts.write')).
export default function SaleDocumentFlyout({ sale, customerLabel = '', onClose, onLinked }) {
  const { t } = useTranslation()
  const { addToast } = useNotificationContext()
  const [documentState, setDocumentState] = useState(emptyDocument)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const keyRef = useRef(null)
  const customerId = sale.customer_id ?? sale.customer?.id ?? null

  const submit = async () => {
    setError('')
    const document = documentBody(documentState, { t, allowPending: false, customerId })
    if (document.message) {
      setError(document.message)
      return
    }
    keyRef.current = keyRef.current ?? newIdempotencyKey()
    setBusy(true)
    try {
      const updated = await apiFetch(`${salePath(sale.id)}fiscal-document/`, { method: 'POST', body: document.body, idempotencyKey: keyRef.current })
      keyRef.current = null
      addToast({ title: t('byproducts.document.linked'), color: 'success' })
      onLinked?.(updated)
      onClose?.()
    } catch (err) {
      if (err instanceof ApiError) keyRef.current = null
      setError(errorText(err, 'byproducts.document.link_failed'))
    } finally {
      setBusy(false)
    }
  }

  return (
    <EuiFlyout onClose={onClose} size="s" ownFocus aria-labelledby="byprod-sale-document-title" data-test-subj="byprod-sale-document-flyout">
      <EuiFlyoutHeader hasBorder>
        <EuiTitle size="s"><h2 id="byprod-sale-document-title">{t('byproducts.document.title')}</h2></EuiTitle>
        <EuiText size="s" color="subdued">
          <p>{t('byproducts.document.sale', { date: sale.sold_on, amount: formatEuro(sale.amount) })}{customerLabel ? ` · ${customerLabel}` : ''}</p>
        </EuiText>
      </EuiFlyoutHeader>
      <EuiFlyoutBody>
        <SaleDocumentSection value={documentState} onChange={(next) => { setDocumentState(next); setError('') }}
          customerId={customerId} allowPending={false} />
        {error && <EuiCallOut color="danger" size="s" title={error} data-test-subj="byprod-sale-document-error" />}
      </EuiFlyoutBody>
      <EuiFlyoutFooter>
        <EuiFlexGroup justifyContent="spaceBetween">
          <EuiFlexItem grow={false}>
            <EuiButtonEmpty onClick={onClose} data-test-subj="byprod-sale-document-cancel">{t('byproducts.cancel')}</EuiButtonEmpty>
          </EuiFlexItem>
          <EuiFlexItem grow={false}>
            <OnlineOnly>
              <EuiButton fill isLoading={busy} onClick={submit} data-test-subj="byprod-sale-document-save">{t('byproducts.document.save')}</EuiButton>
            </OnlineOnly>
          </EuiFlexItem>
        </EuiFlexGroup>
      </EuiFlyoutFooter>
    </EuiFlyout>
  )
}
