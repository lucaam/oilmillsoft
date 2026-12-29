import { useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { ApiError, apiFetch } from '../../lib/api'
import { formatDate, formatEuro } from '../../lib/format'
import { notify } from '../../ui'
import { newIdempotencyKey } from '../credits/creditsApi'
import { errorText, salePath } from './byproductsApi'
import FormPanel from './FormPanel'
import SaleDocumentSection, { documentBody, emptyDocument } from './SaleDocumentSection'

// The fiscal document issued after a by-product sale (a new one or an existing one): the
// reconciliation item SALE_WITHOUT_DOCUMENT resolves. Opened from the sales and from the
// reconciliation. Props: { sale: { id, sold_on, amount, customer_id? }, customerLabel?, onClose, onLinked(sale) }
export default function SaleDocumentFlyout({ sale, customerLabel = '', onClose, onLinked }) {
  const { t } = useTranslation()
  const [documentState, setDocumentState] = useState(emptyDocument)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const keyRef = useRef(null)
  const customerId = sale.customer_id ?? sale.customer?.id ?? null

  const submit = async () => {
    if (busy) return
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
      notify.success(t('byproducts.document.linked'))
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
    <FormPanel
      title={t('byproducts.document.title')}
      subtitle={`${t('byproducts.document.sale', { date: formatDate(sale.sold_on), amount: formatEuro(sale.amount) })}${customerLabel ? ` · ${customerLabel}` : ''}`}
      testSubj="byprod-sale-document"
      panelTestSubj="byprod-sale-document-flyout"
      busy={busy}
      error={error}
      saveLabel={t('byproducts.document.save')}
      onSave={submit}
      onClose={onClose}
    >
      <SaleDocumentSection value={documentState} onChange={(next) => { setDocumentState(next); setError('') }} customerId={customerId} allowPending={false} />
    </FormPanel>
  )
}
