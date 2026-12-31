import { useEffect, useMemo, useRef, useState } from 'react'
import { flushSync } from 'react-dom'
import { Button, Divider, Group, NativeSelect, Radio, Select, SimpleGrid, Skeleton, Stack, Text, TextInput, Textarea, Title, Tooltip } from '@mantine/core'
import { useTranslation } from 'react-i18next'
import { ApiError, apiFetch } from '../../lib/api'
import { formatDate, formatEuro, millToday } from '../../lib/format'
import OnlineOnly from '../../offline/OnlineOnly'
import { DateField, DecimalInput, ErrorAlert, FormDrawer, Notice, notify } from '../../ui'
import {
  PAYMENT_METHODS,
  REASON_MIN,
  documentLabel,
  errorText,
  loadAccount,
  loadPolicy,
  newIdempotencyKey,
  parseAmount,
  sumAmounts,
  useUsableDocuments,
  warningText,
} from './creditsApi'

// Record a payment: amount, method, date, reference, the allocation (automatic or per partita) and
// the fiscal document, which is required: a commercial document, an invoice, an existing one, or
// "to be issued" with the reason (a reconciliation item opens). Under the policy `warn` a payment
// may go without any. The cash limit and the confirmation of a suspected split come from the
// server (400 cash_limit, 409 confirmation_required). No undo: an administrator voids a payment.
// Never a payment in oil (that is the molenda at the delivery); the amounts are gross; when the
// partite paid have a molenda still to certify, the document section says so.
// Props: { customer: { id, customer_number, full_name }, presetCreditId?, presetTicketId?, onClose,
// onSaved(payment) } (the opener checks can(user, 'payments.write')). A preset credit (by id, or the
// credit of a partita) is allocated its residual, which is also the proposed amount.
const DOCUMENT_MODES = ['commercial', 'invoice', 'existing', 'pending']
const CASH_LIMIT_CODES = new Set(['cash_limit'])
const DOCUMENT_ERROR_CODES = new Set(['fiscal_document_required', 'document_reason_required', 'document_amount_required', 'invalid_document', 'document_not_found'])

export default function PaymentFlyout({ customer, presetCreditId = null, presetTicketId = null, onClose, onSaved }) {
  const { t } = useTranslation()
  const [account, setAccount] = useState(null)
  const [policy, setPolicy] = useState(null)
  const usable = useUsableDocuments(customer.id)
  const [loadError, setLoadError] = useState('')
  const [amount, setAmount] = useState('')
  const [method, setMethod] = useState('cash')
  const [receivedOn, setReceivedOn] = useState(millToday())
  const [reference, setReference] = useState('')
  const [notes, setNotes] = useState('')
  const [allocationMode, setAllocationMode] = useState(presetCreditId || presetTicketId ? 'manual' : 'auto')
  const [shares, setShares] = useState({})
  const [documentMode, setDocumentMode] = useState(null)
  const [documentNumber, setDocumentNumber] = useState('')
  const [documentDate, setDocumentDate] = useState(millToday())
  const [documentRt, setDocumentRt] = useState('')
  const [documentAmount, setDocumentAmount] = useState('')
  const [existing, setExisting] = useState(null)
  const [pendingReason, setPendingReason] = useState('')
  const [documentError, setDocumentError] = useState('')
  const [cashLimitError, setCashLimitError] = useState('')
  const [error, setError] = useState('')
  const [confirmation, setConfirmation] = useState(null)
  const [busy, setBusy] = useState(false)
  const keyRef = useRef(null)
  const documentFieldsRef = useRef(null)

  useEffect(() => {
    let cancelled = false
    // the policy only refines the form: without it a document is required, the stricter rule
    Promise.all([loadAccount(customer.id), loadPolicy().catch(() => null)])
      .then(([accountData, policyData]) => {
        if (cancelled) return
        setAccount(accountData)
        setPolicy(policyData)
        const open = (accountData?.credits || []).filter((credit) => credit.status === 'open' && Number(credit.residual) > 0)
        const preset = open.find((credit) => credit.id === presetCreditId || (presetTicketId && credit.ticket_id === presetTicketId))
        if (preset) {
          setShares({ [preset.id]: preset.residual })
          setAmount(preset.residual)
        } else {
          if (open.length) setAmount(accountData.totals.residual)
          setAllocationMode('auto')
        }
      })
      .catch((err) => !cancelled && setLoadError(errorText(err, 'credits.payment.load_failed')))
    return () => { cancelled = true }
  }, [customer.id, presetCreditId, presetTicketId])

  const openCredits = useMemo(
    () => (account?.credits || []).filter((credit) => credit.status === 'open' && Number(credit.residual) > 0),
    [account],
  )
  // the molenda's value of the partite this payment goes to, not certified yet: the receipt of the
  // delivery includes it (the server links it to the partita when the amount leaves room)
  const molendaToCertify = useMemo(() => {
    const targets = allocationMode === 'manual'
      ? openCredits.filter((credit) => String(shares[credit.id] ?? '').trim() !== '')
      : openCredits
    return sumAmounts(targets
      .filter((credit) => Number(credit.certification?.oil_value) > 0 && Number(credit.certification?.missing) > 0)
      .map((credit) => credit.certification.missing))
  }, [allocationMode, openCredits, shares])
  const documentPolicy = policy?.payment_document_policy ?? 'require'

  const documentOptions = useMemo(() => usable.documents.map((document) => ({
    label: `${documentLabel(t, document)} · ${formatEuro(document.amount)}`,
    value: String(document.id),
  })), [usable.documents, t])

  // the document part of the body, or a message when it is incomplete (nothing is sent)
  const documentBody = () => {
    if (!documentMode) return documentPolicy === 'warn' ? { body: {} } : { message: t('credits.payment.document_required') }
    if (documentMode === 'existing') {
      if (!existing) return { message: t('credits.payment.document_existing_required') }
      return { body: { fiscal_document_id: Number(existing) } }
    }
    if (documentMode === 'pending') {
      if (pendingReason.trim().length < REASON_MIN) return { message: t('credits.payment.pending_reason_short', { min: REASON_MIN }) }
      return { body: { document_pending_reason: pendingReason.trim() } }
    }
    if (!documentNumber.trim()) return { message: t('credits.payment.document_number_required') }
    const documentAmountValue = documentAmount.trim() ? parseAmount(documentAmount) : null
    if (documentAmount.trim() && !documentAmountValue) return { message: t('credits.payment.invalid_amount') }
    if (documentMode === 'invoice' && !documentAmountValue) return { message: t('credits.payment.invoice_amount_required') }
    return {
      body: {
        fiscal_document: {
          kind: documentMode,
          number: documentNumber.trim(),
          issued_on: documentDate,
          ...(documentRt.trim() ? { rt_serial: documentRt.trim() } : {}),
          ...(documentAmountValue ? { amount: documentAmountValue } : {}),
        },
      },
    }
  }

  const allocationBody = () => {
    if (allocationMode !== 'manual') return { body: { auto_allocate: true } }
    const allocations = Object.entries(shares)
      .filter(([, value]) => String(value ?? '').trim() !== '')
      .map(([creditId, value]) => ({ credit_id: Number(creditId), amount: parseAmount(value) }))
    if (allocations.some((entry) => !entry.amount)) return { message: t('credits.payment.invalid_allocation') }
    return { body: { allocations, auto_allocate: false } }
  }

  const submit = async (acknowledge = null) => {
    if (busy) return
    setError('')
    setCashLimitError('')
    setDocumentError('')
    const value = parseAmount(amount)
    if (!value) {
      setError(t('credits.payment.invalid_amount'))
      return
    }
    const document = documentBody()
    if (document.message) {
      setDocumentError(document.message)
      return
    }
    const allocations = allocationBody()
    if (allocations.message) {
      setError(allocations.message)
      return
    }
    if (acknowledge && !notes.trim()) {
      setError(t('credits.payment.note_required'))
      return
    }
    const body = {
      customer_id: customer.id,
      amount: value,
      method,
      received_on: receivedOn,
      ...(reference.trim() ? { reference: reference.trim() } : {}),
      ...(notes.trim() ? { notes: notes.trim() } : {}),
      ...allocations.body,
      ...document.body,
      ...(acknowledge ? { acknowledge } : {}),
    }
    keyRef.current = keyRef.current ?? newIdempotencyKey()
    setBusy(true)
    try {
      const payment = await apiFetch('/payments/', { method: 'POST', body, idempotencyKey: keyRef.current })
      keyRef.current = null
      const withoutDocument = (payment.warnings || []).some((warning) => warning.code === 'PAYMENT_WITHOUT_DOCUMENT')
      const title = t('credits.payment.saved', { amount: formatEuro(payment.amount) })
      if (withoutDocument) notify.warning(title, t('credits.payment.saved_without_document'))
      else notify.success(title)
      onSaved?.(payment)
      onClose?.()
    } catch (err) {
      if (err instanceof ApiError) keyRef.current = null // an answer: the next submission is a new one
      if (err instanceof ApiError && err.code === 'confirmation_required') {
        setConfirmation(err.data?.warnings || [])
      } else if (err instanceof ApiError && CASH_LIMIT_CODES.has(err.code)) {
        setCashLimitError(errorText(err, 'credits.payment.save_failed'))
      } else if (err instanceof ApiError && DOCUMENT_ERROR_CODES.has(err.code)) {
        setDocumentError(errorText(err, 'credits.payment.save_failed'))
      } else {
        setError(errorText(err, 'credits.payment.save_failed'))
      }
    } finally {
      setBusy(false)
    }
  }

  const allocatedManually = sumAmounts(Object.values(shares).map((value) => parseAmount(value) || '0'))

  // the fields of the kind open below the radios, often under the drawer's fold: rendered at once
  // so that they can be brought into view
  const chooseDocumentMode = (mode) => {
    flushSync(() => {
      setDocumentMode(mode)
      setDocumentError('')
    })
    documentFieldsRef.current?.scrollIntoView?.({ block: 'nearest' })
  }

  return (
    <FormDrawer
      title={t('credits.payment.title')}
      subtitle={`${customer.customer_number} · ${customer.full_name}`}
      onClose={onClose}
      busy={busy}
      footer={(
        <Group justify="space-between">
          <Button variant="default" onClick={onClose} disabled={busy} data-test-subj="payment-cancel">{t('credits.cancel')}</Button>
          {/* money is never recorded offline */}
          <OnlineOnly>
            <Button variant="filled" loading={busy} disabled={!account || Boolean(confirmation)} onClick={() => submit()} data-test-subj="payment-save">
              {t('credits.payment.save')}
            </Button>
          </OnlineOnly>
        </Group>
      )}
      data-test-subj="payment-flyout"
    >
      <ErrorAlert error={loadError} data-test-subj="payment-load-error" />
      {!account && !loadError && <Stack gap="xs">{[0, 1, 2, 3].map((line) => <Skeleton key={line} height={14} radius="sm" />)}</Stack>}
      {account && (
        <>
          <Stack gap={2}>
            <Text size="sm" data-test-subj="payment-residual">{t('credits.payment.customer_residual', { amount: formatEuro(account.totals.residual) })}</Text>
            <Text size="xs" c="dimmed" data-test-subj="payment-vat-note">{t('credits.amounts_vat_included')}</Text>
          </Stack>
          <Group grow align="flex-start">
            <NativeSelect
              label={t('credits.payment.method')}
              description={t('credits.payment.oil_disabled')}
              data={PAYMENT_METHODS.map((code) => ({ value: code, label: t(`credits.methods.${code}`) }))}
              value={method}
              onChange={(event) => setMethod(event.currentTarget.value)}
              data-test-subj="payment-method"
            />
            <DateField label={t('credits.payment.date')} value={receivedOn} max={millToday()} onChange={setReceivedOn} data-test-subj="payment-date" />
          </Group>
          <DecimalInput label={t('credits.payment.amount')} value={amount} unit="€" onChange={setAmount} data-test-subj="payment-amount" />
          <TextInput label={t('credits.payment.reference')} description={t('credits.payment.reference_help')} value={reference} maxLength={64}
            onChange={(event) => setReference(event.currentTarget.value)} data-test-subj="payment-reference" />

          <Divider />
          <Title order={3} size="h5">{t('credits.payment.allocation')}</Title>
          <Radio.Group value={allocationMode} onChange={setAllocationMode} name="payment-allocation-mode" data-test-subj="payment-allocation-mode">
            <Stack gap="xs">
              <Radio value="auto" label={t('credits.payment.allocation_auto')} wrapperProps={{ 'data-test-subj': 'payment-allocation-auto' }} />
              <Radio value="manual" label={t('credits.payment.allocation_manual')} disabled={!openCredits.length}
                wrapperProps={{ 'data-test-subj': 'payment-allocation-manual' }} />
            </Stack>
          </Radio.Group>
          {allocationMode === 'manual' && (
            <Stack gap="xs">
              {openCredits.map((credit) => (
                <DecimalInput
                  key={credit.id}
                  label={t('credits.payment.allocation_row', { number: credit.queue_number, residual: formatEuro(credit.residual) })}
                  value={shares[credit.id] ?? ''}
                  unit="€"
                  onChange={(value) => setShares((previous) => ({ ...previous, [credit.id]: value }))}
                  data-test-subj={`payment-allocation-${credit.id}`}
                />
              ))}
              <Text size="xs" c="dimmed">{t('credits.payment.allocated_total', { amount: formatEuro(allocatedManually) })}</Text>
            </Stack>
          )}

          <Divider />
          <Title order={3} size="h5">{t('credits.payment.document')}</Title>
          {Number(molendaToCertify) > 0 && (
            <Notice tone="info" data-test-subj="payment-document-molenda-hint"
              title={t('credits.payment.molenda_hint', { amount: formatEuro(molendaToCertify) })} />
          )}
          <Radio.Group
            value={documentMode ?? ''}
            onChange={chooseDocumentMode}
            name="payment-document-mode"
            data-test-subj="payment-document-mode"
          >
            <Stack gap="xs">
              {DOCUMENT_MODES.map((mode) => (
                <Radio key={mode} value={mode} label={t(`credits.payment.document_modes.${mode}`)} wrapperProps={{ 'data-test-subj': `payment-document-mode-${mode}` }} />
              ))}
            </Stack>
          </Radio.Group>
          {documentMode && (
            <Stack gap="md" ref={documentFieldsRef}>
              {(documentMode === 'commercial' || documentMode === 'invoice') && (
                <SimpleGrid cols={{ base: 1, xs: 2 }} spacing="sm">
                  <TextInput label={t('credits.payment.document_number')} value={documentNumber} maxLength={40}
                    onChange={(event) => setDocumentNumber(event.currentTarget.value)} data-test-subj="payment-document-number" />
                  <DateField label={t('credits.payment.document_date')} value={documentDate} max={millToday()} onChange={setDocumentDate}
                    data-test-subj="payment-document-date" />
                  {documentMode === 'commercial' && (
                    <TextInput label={t('credits.payment.document_rt')} value={documentRt} maxLength={20}
                      onChange={(event) => setDocumentRt(event.currentTarget.value)} data-test-subj="payment-document-rt" />
                  )}
                  <DecimalInput label={t('credits.payment.document_amount')} description={documentMode === 'commercial' ? t('credits.payment.document_amount_help') : undefined}
                    value={documentAmount} unit="€" onChange={setDocumentAmount} data-test-subj="payment-document-amount" />
                </SimpleGrid>
              )}
              {documentMode === 'existing' && (
                <>
                  <Select label={t('credits.payment.document_existing')} data={documentOptions} value={existing} onChange={setExisting} searchable
                    data-test-subj="payment-document-existing" />
                  <ErrorAlert error={usable.error} title={t('credits.link_existing.load_failed')} onRetry={usable.retry}
                    data-test-subj="payment-document-existing-error" />
                </>
              )}
              {documentMode === 'pending' && (
                <>
                  <Notice tone="warning" title={t('credits.payment.pending_callout')}
                    data-test-subj="payment-document-pending-callout" />
                  <Textarea label={t('credits.payment.pending_reason')} description={t('credits.no_personal_data')} autosize minRows={2} maxLength={200}
                    value={pendingReason} onChange={(event) => setPendingReason(event.currentTarget.value)} data-test-subj="payment-document-pending-reason" />
                </>
              )}
            </Stack>
          )}
          <ErrorAlert error={documentError} data-test-subj="payment-document-required-error" />

          <Divider />
          <Textarea label={t('credits.payment.notes')} description={t('credits.no_personal_data')} autosize minRows={2} value={notes}
            onChange={(event) => setNotes(event.currentTarget.value)} data-test-subj="payment-notes" />
          <ErrorAlert error={cashLimitError} data-test-subj="payment-cash-limit-error" />
          {confirmation && (
            <Notice tone="warning" title={t('credits.payment.confirm_title')} data-test-subj="payment-confirm-callout">
              <Stack gap="xs">
                {confirmation.map((warning) => {
                  const text = warningText(t, warning, {
                    total: formatEuro(warning.total), limit: formatEuro(warning.limit), from: formatDate(warning.window_from), to: formatDate(warning.window_to),
                  })
                  return text
                    ? <Text key={warning.code} size="sm">{text}</Text>
                    : <Tooltip key={warning.code} label={warning.code}><Text size="sm" tabIndex={0}>{t('credits.warning_other')}</Text></Tooltip>
                })}
                <Text size="sm">{t('credits.payment.confirm_note')}</Text>
                <Group>
                  <OnlineOnly>
                    <Button color="yellow" loading={busy} onClick={() => submit(confirmation.map((warning) => warning.code))} data-test-subj="payment-confirm">
                      {t('credits.payment.confirm')}
                    </Button>
                  </OnlineOnly>
                </Group>
              </Stack>
            </Notice>
          )}
          <ErrorAlert error={error} data-test-subj="payment-error" />
        </>
      )}
    </FormDrawer>
  )
}
