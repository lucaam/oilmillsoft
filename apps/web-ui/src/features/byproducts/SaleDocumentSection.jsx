import { useEffect, useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'
import {
  EuiCallOut,
  EuiComboBox,
  EuiFieldText,
  EuiFlexGroup,
  EuiFlexItem,
  EuiFormRow,
  EuiRadioGroup,
  EuiSpacer,
  EuiText,
  EuiTextArea,
} from '@elastic/eui'
import { formatEuro, millToday } from '../../lib/format'
import { documentLabel, fetchCounted, parseAmount } from '../credits/creditsApi'
import { REASON_MIN } from './byproductsApi'

// The fiscal document of a by-product sale (docs/specs/amministrazione-sian-pacchetti.md §10.3,
// §10.5): the same section as the payments' one (`payment-document-*`, features/credits/
// PaymentFlyout), shared here by the new sale and the document linked later. A commercial
// document of the cash register, an invoice (only with a customer: 400
// customer_required_for_invoice, domain opinion of wave F §3), an existing document of the
// customer (or of nobody for a passer-by), or "to be issued" with the reason (a reconciliation
// item SALE_WITHOUT_DOCUMENT opens). Under the policy `warn` a sale may go without any.
// Controlled: { value, onChange(next), customerId|null, allowPending?, error? }; the body comes
// from documentBody(value, { policy, t }).
export const DOCUMENT_MODES = Object.freeze(['commercial', 'invoice', 'existing', 'pending'])

export const emptyDocument = () => ({
  mode: null, number: '', date: millToday(), rt: '', amount: '', existing: [], pendingReason: '',
})

// The document part of a request body, or a message when it is incomplete (nothing is sent).
// `policy`: payment_document_policy (`require` or `warn`); `allowPending`: false when linking a
// document to a sale that already waits for one.
export function documentBody(value, { policy = 'require', t, allowPending = true, customerId = null }) {
  if (!value.mode) return policy === 'warn' && allowPending ? { body: {} } : { message: t('credits.payment.document_required') }
  if (value.mode === 'existing') {
    if (!value.existing.length) return { message: t('credits.payment.document_existing_required') }
    return { body: { fiscal_document_id: value.existing[0].value } }
  }
  if (value.mode === 'pending') {
    if (!allowPending) return { message: t('credits.payment.document_required') }
    if (value.pendingReason.trim().length < REASON_MIN) return { message: t('credits.payment.pending_reason_short', { min: REASON_MIN }) }
    return { body: { document_pending_reason: value.pendingReason.trim() } }
  }
  if (value.mode === 'invoice' && !customerId) return { message: t('byproducts.errors.customer_required_for_invoice') }
  if (!value.number.trim()) return { message: t('credits.payment.document_number_required') }
  const amount = value.amount.trim() ? parseAmount(value.amount) : null
  if (value.amount.trim() && !amount) return { message: t('credits.payment.invalid_amount') }
  return {
    body: {
      fiscal_document: {
        kind: value.mode,
        number: value.number.trim(),
        issued_on: value.date,
        ...(value.mode === 'commercial' && value.rt.trim() ? { rt_serial: value.rt.trim() } : {}),
        ...(amount ? { amount } : {}),
      },
    },
  }
}

// the documents a sale may use: the customer's own and nobody's; for a passer-by, nobody's
// documents not used yet; never one that certifies nothing (wave G: `linkable` false, refused
// with document_not_linkable)
async function usableDocuments(customerId) {
  const rows = customerId
    ? await fetchCounted(`/fiscal-documents/?for_customer=${customerId}&include_voided=false`)
    : (await fetchCounted('/fiscal-documents/?include_voided=false&unlinked=true')).filter((document) => document.customer_id === null)
  return rows.filter((document) => document.linkable !== false)
}

export default function SaleDocumentSection({ value, onChange, customerId = null, allowPending = true, error = '' }) {
  const { t } = useTranslation()
  const [documents, setDocuments] = useState([])
  const [loadError, setLoadError] = useState(false)
  const set = (key, next) => onChange({ ...value, [key]: next })

  useEffect(() => {
    if (value.mode !== 'existing') return undefined
    let cancelled = false
    setLoadError(false)
    usableDocuments(customerId)
      .then((rows) => { if (!cancelled) setDocuments(rows) })
      .catch(() => { if (!cancelled) { setDocuments([]); setLoadError(true) } })
    return () => { cancelled = true }
  }, [customerId, value.mode])

  const options = useMemo(() => documents.map((document) => ({
    label: `${documentLabel(t, document)} · ${formatEuro(document.amount)}`,
    value: document.id,
  })), [documents, t])

  const modes = DOCUMENT_MODES.filter((mode) => allowPending || mode !== 'pending').map((mode) => ({
    id: `payment-document-mode-${mode}`,
    label: t(`credits.payment.document_modes.${mode}`),
    'data-test-subj': `payment-document-mode-${mode}`,
    disabled: mode === 'invoice' && !customerId,
  }))

  return (
    <>
      <EuiRadioGroup
        options={modes}
        idSelected={value.mode ? `payment-document-mode-${value.mode}` : undefined}
        onChange={(id) => onChange({ ...value, mode: id.replace('payment-document-mode-', '') })}
        name="byprod-document-mode"
        data-test-subj="payment-document-mode"
      />
      {!customerId && (
        <EuiText size="xs" color="subdued" data-test-subj="byprod-document-invoice-help">
          <p>{t('byproducts.document.invoice_needs_customer')}</p>
        </EuiText>
      )}
      <EuiSpacer size="s" />
      {(value.mode === 'commercial' || value.mode === 'invoice') && (
        <EuiFlexGroup gutterSize="m" wrap>
          <EuiFlexItem>
            <EuiFormRow label={t('credits.payment.document_number')}>
              <EuiFieldText value={value.number} maxLength={40} onChange={(event) => set('number', event.target.value)} data-test-subj="payment-document-number" />
            </EuiFormRow>
          </EuiFlexItem>
          <EuiFlexItem>
            <EuiFormRow label={t('credits.payment.document_date')}>
              <EuiFieldText type="date" value={value.date} max={millToday()} onChange={(event) => set('date', event.target.value)} data-test-subj="payment-document-date" />
            </EuiFormRow>
          </EuiFlexItem>
          {value.mode === 'commercial' && (
            <EuiFlexItem>
              <EuiFormRow label={t('credits.payment.document_rt')}>
                <EuiFieldText value={value.rt} maxLength={20} onChange={(event) => set('rt', event.target.value)} data-test-subj="payment-document-rt" />
              </EuiFormRow>
            </EuiFlexItem>
          )}
          <EuiFlexItem>
            <EuiFormRow label={t('credits.payment.document_amount')} helpText={t('byproducts.document.amount_help')}>
              <EuiFieldText value={value.amount} inputMode="decimal" onChange={(event) => set('amount', event.target.value)} data-test-subj="payment-document-amount" />
            </EuiFormRow>
          </EuiFlexItem>
        </EuiFlexGroup>
      )}
      {value.mode === 'existing' && (
        <EuiFormRow label={t('credits.payment.document_existing')} isInvalid={loadError} error={loadError ? t('byproducts.document.load_failed') : undefined}>
          <EuiComboBox
            singleSelection={{ asPlainText: true }}
            options={options}
            selectedOptions={value.existing}
            onChange={(next) => set('existing', next)}
            data-test-subj="payment-document-existing"
          />
        </EuiFormRow>
      )}
      {value.mode === 'pending' && (
        <>
          <EuiCallOut color="warning" iconType="warning" size="s" title={t('byproducts.document.pending_callout')} data-test-subj="payment-document-pending-callout" />
          <EuiSpacer size="s" />
          <EuiFormRow label={t('credits.payment.pending_reason')} helpText={t('credits.no_personal_data')}>
            <EuiTextArea rows={2} maxLength={200} value={value.pendingReason} onChange={(event) => set('pendingReason', event.target.value)} data-test-subj="payment-document-pending-reason" />
          </EuiFormRow>
        </>
      )}
      {error && (
        <>
          <EuiSpacer size="s" />
          <EuiCallOut color="danger" size="s" title={error} data-test-subj="payment-document-required-error" />
        </>
      )}
    </>
  )
}
