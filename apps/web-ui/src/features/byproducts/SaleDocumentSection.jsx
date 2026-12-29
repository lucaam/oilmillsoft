import { useEffect, useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Radio, Select, SimpleGrid, Stack, Text, TextInput, Textarea } from '@mantine/core'
import { fetchAll } from '../../lib/api'
import { formatEuro, millToday } from '../../lib/format'
import { DateField, DecimalInput, ErrorAlert, Notice } from '../../ui'
import { documentLabel, parseAmount } from '../credits/creditsApi'
import { REASON_MIN } from './byproductsApi'

// The fiscal document of a by-product sale, shared by the new sale and the document linked later:
// a commercial document, an invoice (only with a customer), an existing document of the customer
// (or of nobody for a passer-by), or "to be issued" with the reason. Under the policy `warn` a
// sale may go without any. Controlled: { value, onChange(next), customerId|null, allowPending?,
// error? }; the body comes from documentBody(value, { policy, t }).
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

// the documents a sale may use: the customer's own and nobody's; for a passer-by, nobody's not
// used yet; never one that certifies nothing (`linkable` false)
async function usableDocuments(customerId) {
  const rows = customerId
    ? await fetchAll(`/fiscal-documents/?for_customer=${customerId}&include_voided=false`)
    : (await fetchAll('/fiscal-documents/?include_voided=false&unlinked=true')).filter((document) => document.customer_id === null)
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
      .catch(() => {
        if (cancelled) return
        setDocuments([])
        setLoadError(true)
      })
    return () => { cancelled = true }
  }, [customerId, value.mode])

  const options = useMemo(() => documents.map((document) => ({
    label: `${documentLabel(t, document)} · ${formatEuro(document.amount)}`,
    value: document.id,
  })), [documents, t])
  const chosen = value.existing[0] ?? null
  const selectable = chosen && !options.some((option) => option.value === chosen.value) ? [chosen, ...options] : options

  const modes = DOCUMENT_MODES.filter((mode) => allowPending || mode !== 'pending')

  return (
    <Stack gap="sm">
      <Radio.Group value={value.mode ?? ''} onChange={(mode) => onChange({ ...value, mode })} name="byprod-document-mode" data-test-subj="payment-document-mode">
        <Stack gap="xs">
          {modes.map((mode) => (
            <Radio key={mode} value={mode} label={t(`credits.payment.document_modes.${mode}`)} disabled={mode === 'invoice' && !customerId}
              wrapperProps={{ 'data-test-subj': `payment-document-mode-${mode}` }} />
          ))}
        </Stack>
      </Radio.Group>
      {!customerId && <Text size="xs" c="dimmed" data-test-subj="byprod-document-invoice-help">{t('byproducts.document.invoice_needs_customer')}</Text>}
      {(value.mode === 'commercial' || value.mode === 'invoice') && (
        <SimpleGrid cols={{ base: 1, xs: 2 }} spacing="sm">
          <TextInput label={t('credits.payment.document_number')} required maxLength={40} value={value.number}
            onChange={(event) => set('number', event.currentTarget.value)} data-test-subj="payment-document-number" />
          <DateField label={t('credits.payment.document_date')} value={value.date} max={millToday()} onChange={(next) => set('date', next)} data-test-subj="payment-document-date" />
          {value.mode === 'commercial' && (
            <TextInput label={t('credits.payment.document_rt')} maxLength={20} value={value.rt} onChange={(event) => set('rt', event.currentTarget.value)}
              data-test-subj="payment-document-rt" />
          )}
          <DecimalInput label={t('credits.payment.document_amount')} description={t('byproducts.document.amount_help')} unit="€" value={value.amount}
            onChange={(next) => set('amount', next)} data-test-subj="payment-document-amount" />
        </SimpleGrid>
      )}
      {value.mode === 'existing' && (
        <Select
          label={t('credits.payment.document_existing')}
          role="combobox"
          searchable
          data={selectable.map((option) => ({ value: String(option.value), label: option.label }))}
          value={chosen ? String(chosen.value) : null}
          onChange={(key) => set('existing', key ? selectable.filter((option) => String(option.value) === key) : [])}
          error={loadError ? t('byproducts.document.load_failed') : undefined}
          wrapperProps={{ 'data-test-subj': 'payment-document-existing' }}
        />
      )}
      {value.mode === 'pending' && (
        <>
          <Notice title={t('byproducts.document.pending_callout')} data-test-subj="payment-document-pending-callout" />
          <Textarea label={t('credits.payment.pending_reason')} description={t('credits.no_personal_data')} required autosize minRows={2} maxLength={200}
            value={value.pendingReason} onChange={(event) => set('pendingReason', event.currentTarget.value)} data-test-subj="payment-document-pending-reason" />
        </>
      )}
      <ErrorAlert error={error || null} data-test-subj="payment-document-required-error" />
    </Stack>
  )
}
