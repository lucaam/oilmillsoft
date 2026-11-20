import { useEffect, useMemo, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import {
  EuiButton,
  EuiButtonEmpty,
  EuiCallOut,
  EuiComboBox,
  EuiFieldText,
  EuiFlexGroup,
  EuiFlexItem,
  EuiFlyout,
  EuiFlyoutBody,
  EuiFlyoutFooter,
  EuiFlyoutHeader,
  EuiFormRow,
  EuiHorizontalRule,
  EuiRadioGroup,
  EuiSelect,
  EuiSkeletonText,
  EuiSpacer,
  EuiText,
  EuiTextArea,
  EuiTitle,
} from '@elastic/eui'
import { ApiError, apiFetch } from '../../lib/api'
import { formatEuro, millToday } from '../../lib/format'
import { useNotificationContext } from '../../notifications/NotificationProvider'
import OnlineOnly from '../../offline/OnlineOnly'
import {
  PAYMENT_METHODS,
  REASON_MIN,
  documentLabel,
  errorText,
  loadAccount,
  loadPolicy,
  loadUsableDocuments,
  newIdempotencyKey,
  parseAmount,
  sumAmounts,
} from './creditsApi'

// Record a payment (docs/specs/amministrazione-sian-pacchetti.md §5.3, §5.5; fase-2-pagamenti-e-
// limiti.md §2.8): amount, method, date, reference, the allocation (automatic or per partita) and
// the fiscal document, which is required: a commercial document, an invoice, an existing one, or
// "to be issued" with the reason (a reconciliation item opens). Under the policy `warn` a
// payment may go without any. The cash limit and the confirmation of a suspected split come
// from the server (400 cash_limit, 409 confirmation_required). Payments have no undo: they are
// voided by an administrator.
// Props: { customer: { id, customer_number, full_name }, presetCreditId?, presetTicketId?, onClose,
// onSaved(payment) } (the opener checks can(user, 'payments.write')). A preset credit (by id, or
// the credit of a partita) is allocated its residual, which is also the proposed amount.
// Review of wave E (amministrazione-revisione-ondata-e.md): never a payment in oil (B2: it is the
// molenda at the delivery); the amounts are gross (C2); when the partite paid have a molenda still
// to certify the document section says so, and the receipt of the delivery certifies it too (C1).
const DOCUMENT_MODES = ['commercial', 'invoice', 'existing', 'pending']
const CASH_LIMIT_CODES = new Set(['cash_limit'])
const DOCUMENT_ERROR_CODES = new Set(['fiscal_document_required', 'document_reason_required', 'document_amount_required', 'invalid_document', 'document_not_found'])

export default function PaymentFlyout({ customer, presetCreditId = null, presetTicketId = null, onClose, onSaved }) {
  const { t } = useTranslation()
  const { addToast } = useNotificationContext()
  const [account, setAccount] = useState(null)
  const [policy, setPolicy] = useState(null)
  const [documents, setDocuments] = useState([])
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
  const [existing, setExisting] = useState([])
  const [pendingReason, setPendingReason] = useState('')
  const [documentError, setDocumentError] = useState('')
  const [cashLimitError, setCashLimitError] = useState('')
  const [error, setError] = useState('')
  const [confirmation, setConfirmation] = useState(null)
  const [busy, setBusy] = useState(false)
  const keyRef = useRef(null)

  useEffect(() => {
    let cancelled = false
    Promise.all([loadAccount(customer.id), loadPolicy().catch(() => null), loadUsableDocuments(customer.id).catch(() => [])])
      .then(([accountData, policyData, documentList]) => {
        if (cancelled) return
        setAccount(accountData)
        setPolicy(policyData)
        setDocuments(documentList)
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
  const effectiveAmount = amount
  // C1: the molenda's value of the partite this payment goes to, not certified yet: the receipt
  // of the delivery includes it (the server links it to the partita when the amount leaves room)
  const molendaToCertify = useMemo(() => {
    const targets = allocationMode === 'manual'
      ? openCredits.filter((credit) => String(shares[credit.id] ?? '').trim() !== '')
      : openCredits
    return sumAmounts(targets
      .filter((credit) => Number(credit.certification?.oil_value) > 0 && Number(credit.certification?.missing) > 0)
      .map((credit) => credit.certification.missing))
  }, [allocationMode, openCredits, shares])
  const documentPolicy = policy?.payment_document_policy ?? 'require'

  const documentOptions = useMemo(() => documents.map((document) => ({
    label: `${documentLabel(t, document)} · ${formatEuro(document.amount)}`,
    value: document.id,
  })), [documents, t])

  // the document part of the body, or a message when it is incomplete (nothing is sent)
  const documentBody = () => {
    if (!documentMode) return documentPolicy === 'warn' ? { body: {} } : { message: t('credits.payment.document_required') }
    if (documentMode === 'existing') {
      if (!existing.length) return { message: t('credits.payment.document_existing_required') }
      return { body: { fiscal_document_id: existing[0].value } }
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
    setError('')
    setCashLimitError('')
    setDocumentError('')
    const value = parseAmount(effectiveAmount)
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
      addToast({
        title: t('credits.payment.saved', { amount: formatEuro(payment.amount) }),
        text: withoutDocument ? t('credits.payment.saved_without_document') : undefined,
        color: withoutDocument ? 'warning' : 'success',
      })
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

  const methodOptions = PAYMENT_METHODS.map((code) => ({ value: code, text: t(`credits.methods.${code}`) }))
  const documentModeOptions = DOCUMENT_MODES.map((mode) => ({
    id: `payment-document-mode-${mode}`,
    label: t(`credits.payment.document_modes.${mode}`),
    'data-test-subj': `payment-document-mode-${mode}`,
  }))
  const allocationOptions = [
    { id: 'payment-allocation-auto', label: t('credits.payment.allocation_auto'), 'data-test-subj': 'payment-allocation-auto' },
    { id: 'payment-allocation-manual', label: t('credits.payment.allocation_manual'), 'data-test-subj': 'payment-allocation-manual', disabled: !openCredits.length },
  ]
  const allocatedManually = sumAmounts(Object.values(shares).map((value) => parseAmount(value) || '0'))

  return (
    <EuiFlyout onClose={onClose} size="m" ownFocus aria-labelledby="payment-flyout-title" data-test-subj="payment-flyout">
      <EuiFlyoutHeader hasBorder>
        <EuiTitle size="s"><h2 id="payment-flyout-title">{t('credits.payment.title')}</h2></EuiTitle>
        <EuiText size="s" color="subdued"><p>{customer.customer_number} · {customer.full_name}</p></EuiText>
      </EuiFlyoutHeader>
      <EuiFlyoutBody>
        {loadError && <EuiCallOut color="danger" title={loadError} data-test-subj="payment-load-error" />}
        {!account && !loadError && <EuiSkeletonText lines={6} />}
        {account && (
          <>
            <EuiText size="s" data-test-subj="payment-residual">
              <p>{t('credits.payment.customer_residual', { amount: formatEuro(account.totals.residual) })}</p>
            </EuiText>
            <EuiText size="xs" color="subdued" data-test-subj="payment-vat-note"><p>{t('credits.amounts_vat_included')}</p></EuiText>
            <EuiSpacer size="m" />
            <EuiFlexGroup gutterSize="m" wrap>
              <EuiFlexItem>
                <EuiFormRow label={t('credits.payment.method')} helpText={t('credits.payment.oil_disabled')}>
                  <EuiSelect options={methodOptions} value={method} onChange={(event) => setMethod(event.target.value)} data-test-subj="payment-method" />
                </EuiFormRow>
              </EuiFlexItem>
              <EuiFlexItem>
                <EuiFormRow label={t('credits.payment.date')}>
                  <EuiFieldText type="date" value={receivedOn} max={millToday()} onChange={(event) => setReceivedOn(event.target.value)} data-test-subj="payment-date" />
                </EuiFormRow>
              </EuiFlexItem>
            </EuiFlexGroup>
            <EuiFormRow label={t('credits.payment.amount')}>
              <EuiFieldText value={amount} inputMode="decimal" onChange={(event) => setAmount(event.target.value)} append="€" data-test-subj="payment-amount" />
            </EuiFormRow>
            <EuiFormRow label={t('credits.payment.reference')} helpText={t('credits.payment.reference_help')}>
              <EuiFieldText value={reference} maxLength={64} onChange={(event) => setReference(event.target.value)} data-test-subj="payment-reference" />
            </EuiFormRow>

            <EuiHorizontalRule margin="m" />
            <EuiTitle size="xxs"><h3>{t('credits.payment.allocation')}</h3></EuiTitle>
            <EuiSpacer size="s" />
            <EuiRadioGroup
              options={allocationOptions}
              idSelected={`payment-allocation-${allocationMode}`}
              onChange={(id) => setAllocationMode(id.replace('payment-allocation-', ''))}
              name="payment-allocation-mode"
              data-test-subj="payment-allocation-mode"
            />
            {allocationMode === 'manual' && (
              <>
                <EuiSpacer size="s" />
                {openCredits.map((credit) => (
                  <EuiFormRow
                    key={credit.id}
                    label={t('credits.payment.allocation_row', { number: credit.queue_number, residual: formatEuro(credit.residual) })}
                    display="columnCompressed"
                  >
                    <EuiFieldText
                      compressed
                      value={shares[credit.id] ?? ''}
                      inputMode="decimal"
                      onChange={(event) => setShares((previous) => ({ ...previous, [credit.id]: event.target.value }))}
                      data-test-subj={`payment-allocation-${credit.id}`}
                    />
                  </EuiFormRow>
                ))}
                <EuiText size="xs" color="subdued"><p>{t('credits.payment.allocated_total', { amount: formatEuro(allocatedManually) })}</p></EuiText>
              </>
            )}

            <EuiHorizontalRule margin="m" />
            <EuiTitle size="xxs"><h3>{t('credits.payment.document')}</h3></EuiTitle>
            <EuiSpacer size="s" />
            {Number(molendaToCertify) > 0 && (
              <>
                <EuiCallOut color="primary" iconType="iInCircle" size="s" data-test-subj="payment-document-molenda-hint"
                  title={t('credits.payment.molenda_hint', { amount: formatEuro(molendaToCertify) })} />
                <EuiSpacer size="s" />
              </>
            )}
            <EuiRadioGroup
              options={documentModeOptions}
              idSelected={documentMode ? `payment-document-mode-${documentMode}` : undefined}
              onChange={(id) => { setDocumentMode(id.replace('payment-document-mode-', '')); setDocumentError('') }}
              name="payment-document-mode"
              data-test-subj="payment-document-mode"
            />
            <EuiSpacer size="s" />
            {(documentMode === 'commercial' || documentMode === 'invoice') && (
              <EuiFlexGroup gutterSize="m" wrap>
                <EuiFlexItem>
                  <EuiFormRow label={t('credits.payment.document_number')}>
                    <EuiFieldText value={documentNumber} maxLength={40} onChange={(event) => setDocumentNumber(event.target.value)} data-test-subj="payment-document-number" />
                  </EuiFormRow>
                </EuiFlexItem>
                <EuiFlexItem>
                  <EuiFormRow label={t('credits.payment.document_date')}>
                    <EuiFieldText type="date" value={documentDate} max={millToday()} onChange={(event) => setDocumentDate(event.target.value)} data-test-subj="payment-document-date" />
                  </EuiFormRow>
                </EuiFlexItem>
                {documentMode === 'commercial' && (
                  <EuiFlexItem>
                    <EuiFormRow label={t('credits.payment.document_rt')}>
                      <EuiFieldText value={documentRt} maxLength={20} onChange={(event) => setDocumentRt(event.target.value)} data-test-subj="payment-document-rt" />
                    </EuiFormRow>
                  </EuiFlexItem>
                )}
                <EuiFlexItem>
                  <EuiFormRow label={t('credits.payment.document_amount')} helpText={documentMode === 'commercial' ? t('credits.payment.document_amount_help') : undefined}>
                    <EuiFieldText value={documentAmount} inputMode="decimal" onChange={(event) => setDocumentAmount(event.target.value)} data-test-subj="payment-document-amount" />
                  </EuiFormRow>
                </EuiFlexItem>
              </EuiFlexGroup>
            )}
            {documentMode === 'existing' && (
              <EuiFormRow label={t('credits.payment.document_existing')}>
                <EuiComboBox
                  singleSelection={{ asPlainText: true }}
                  options={documentOptions}
                  selectedOptions={existing}
                  onChange={setExisting}
                  data-test-subj="payment-document-existing"
                />
              </EuiFormRow>
            )}
            {documentMode === 'pending' && (
              <>
                <EuiCallOut color="warning" iconType="warning" size="s" title={t('credits.payment.pending_callout')} data-test-subj="payment-document-pending-callout" />
                <EuiSpacer size="s" />
                <EuiFormRow label={t('credits.payment.pending_reason')} helpText={t('credits.no_personal_data')}>
                  <EuiTextArea rows={2} maxLength={200} value={pendingReason} onChange={(event) => setPendingReason(event.target.value)} data-test-subj="payment-document-pending-reason" />
                </EuiFormRow>
              </>
            )}
            {documentError && (
              <>
                <EuiSpacer size="s" />
                <EuiCallOut color="danger" size="s" title={documentError} data-test-subj="payment-document-required-error" />
              </>
            )}

            <EuiHorizontalRule margin="m" />
            <EuiFormRow label={t('credits.payment.notes')} helpText={t('credits.no_personal_data')}>
              <EuiTextArea rows={2} value={notes} onChange={(event) => setNotes(event.target.value)} data-test-subj="payment-notes" />
            </EuiFormRow>
            {cashLimitError && <EuiCallOut color="danger" title={cashLimitError} data-test-subj="payment-cash-limit-error" />}
            {confirmation && (
              <EuiCallOut color="warning" title={t('credits.payment.confirm_title')} data-test-subj="payment-confirm-callout">
                {confirmation.map((warning) => (
                  <p key={warning.code}>
                    {t(`credits.warnings.${warning.code}`, {
                      total: formatEuro(warning.total), limit: formatEuro(warning.limit), days: warning.window_days,
                      defaultValue: warning.code,
                    })}
                  </p>
                ))}
                <p>{t('credits.payment.confirm_note')}</p>
                <OnlineOnly>
                  <EuiButton
                    size="s"
                    color="warning"
                    isLoading={busy}
                    onClick={() => submit(confirmation.map((warning) => warning.code))}
                    data-test-subj="payment-confirm"
                  >
                    {t('credits.payment.confirm')}
                  </EuiButton>
                </OnlineOnly>
              </EuiCallOut>
            )}
            {error && <EuiCallOut color="danger" title={error} data-test-subj="payment-error" />}
          </>
        )}
      </EuiFlyoutBody>
      <EuiFlyoutFooter>
        <EuiFlexGroup justifyContent="spaceBetween">
          <EuiFlexItem grow={false}>
            <EuiButtonEmpty onClick={onClose} data-test-subj="payment-cancel">{t('credits.cancel')}</EuiButtonEmpty>
          </EuiFlexItem>
          <EuiFlexItem grow={false}>
            {/* money is never recorded offline (fase-2-ux-offline.md §3.1) */}
            <OnlineOnly>
              <EuiButton fill isLoading={busy} isDisabled={!account || Boolean(confirmation)} onClick={() => submit()} data-test-subj="payment-save">
                {t('credits.payment.save')}
              </EuiButton>
            </OnlineOnly>
          </EuiFlexItem>
        </EuiFlexGroup>
      </EuiFlyoutFooter>
    </EuiFlyout>
  )
}

