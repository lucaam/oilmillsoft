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
  EuiRadioGroup,
  EuiSpacer,
  EuiText,
  EuiTitle,
} from '@elastic/eui'
import { ApiError, apiFetch } from '../../lib/api'
import { formatEuro, millToday } from '../../lib/format'
import { useNotificationContext } from '../../notifications/NotificationProvider'
import OnlineOnly from '../../offline/OnlineOnly'
import { documentLabel, errorText, loadUsableDocuments, newIdempotencyKey, parseAmount } from './creditsApi'

// The fiscal document of a payment issued after it (docs/specs/amministrazione-sian-pacchetti.md
// §5.3 "collegare dopo", §5.5 `recon-link-document-flyout`): a new commercial document or
// invoice, or one already recorded (of the customer, or of nobody). POST
// /payments/{id}/fiscal-document/; the reconciliation item "incasso senza documento" resolves.
// Props: { payment: { id, customer_id, amount, received_on, method }, customerLabel?, onClose, onLinked(payment) }
const MODES = ['commercial', 'invoice', 'existing']

export default function LinkDocumentFlyout({ payment, customerLabel, onClose, onLinked }) {
  const { t } = useTranslation()
  const { addToast } = useNotificationContext()
  const [mode, setMode] = useState('commercial')
  const [number, setNumber] = useState('')
  const [issuedOn, setIssuedOn] = useState(millToday())
  const [rtSerial, setRtSerial] = useState('')
  const [amount, setAmount] = useState('')
  const [documents, setDocuments] = useState([])
  const [selected, setSelected] = useState([])
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const keyRef = useRef(null)

  useEffect(() => {
    let cancelled = false
    if (payment.customer_id) {
      loadUsableDocuments(payment.customer_id).then((list) => !cancelled && setDocuments(list)).catch(() => {})
    }
    return () => { cancelled = true }
  }, [payment.customer_id])

  const options = useMemo(() => documents.map((document) => ({
    label: `${documentLabel(t, document)} · ${formatEuro(document.amount)}`, value: document.id,
  })), [documents, t])

  const body = () => {
    if (mode === 'existing') {
      return selected.length ? { fiscal_document_id: selected[0].value } : null
    }
    if (!number.trim()) return null
    const value = amount.trim() ? parseAmount(amount) : null
    if ((amount.trim() && !value) || (mode === 'invoice' && !value)) return null
    return {
      fiscal_document: {
        kind: mode, number: number.trim(), issued_on: issuedOn,
        ...(rtSerial.trim() ? { rt_serial: rtSerial.trim() } : {}),
        ...(value ? { amount: value } : {}),
      },
    }
  }

  const save = async () => {
    const request = body()
    if (!request) {
      setError(t('credits.link.incomplete'))
      return
    }
    setBusy(true)
    setError('')
    keyRef.current = keyRef.current ?? newIdempotencyKey()
    try {
      const linked = await apiFetch(`/payments/${payment.id}/fiscal-document/`, { method: 'POST', body: request, idempotencyKey: keyRef.current })
      keyRef.current = null
      addToast({ title: t('credits.link.saved'), color: 'success' })
      onLinked?.(linked)
      onClose?.()
    } catch (err) {
      if (err instanceof ApiError) keyRef.current = null
      setError(errorText(err, 'credits.link.failed'))
    } finally {
      setBusy(false)
    }
  }

  const modeOptions = MODES.map((value) => ({
    id: `recon-link-mode-${value}`, label: t(`credits.payment.document_modes.${value}`), 'data-test-subj': `recon-link-mode-${value}`,
  }))

  return (
    <EuiFlyout onClose={onClose} size="s" ownFocus aria-labelledby="recon-link-title" data-test-subj="recon-link-document-flyout">
      <EuiFlyoutHeader hasBorder>
        <EuiTitle size="s"><h2 id="recon-link-title">{t('credits.link.title')}</h2></EuiTitle>
        <EuiText size="s" color="subdued">
          <p>
            {t('credits.link.payment', { amount: formatEuro(payment.amount), date: payment.received_on, method: t(`credits.methods.${payment.method}`) })}
            {customerLabel ? ` · ${customerLabel}` : ''}
          </p>
        </EuiText>
      </EuiFlyoutHeader>
      <EuiFlyoutBody>
        <EuiRadioGroup
          options={modeOptions}
          idSelected={`recon-link-mode-${mode}`}
          onChange={(id) => setMode(id.replace('recon-link-mode-', ''))}
          name="recon-link-mode"
          data-test-subj="recon-link-mode"
        />
        <EuiSpacer size="m" />
        {mode === 'existing' ? (
          <EuiFormRow label={t('credits.payment.document_existing')}>
            <EuiComboBox singleSelection={{ asPlainText: true }} options={options} selectedOptions={selected} onChange={setSelected} data-test-subj="recon-link-existing" />
          </EuiFormRow>
        ) : (
          <>
            <EuiFormRow label={t('credits.payment.document_number')}>
              <EuiFieldText value={number} maxLength={40} onChange={(event) => setNumber(event.target.value)} data-test-subj="recon-link-number" />
            </EuiFormRow>
            <EuiFormRow label={t('credits.payment.document_date')}>
              <EuiFieldText type="date" value={issuedOn} max={millToday()} onChange={(event) => setIssuedOn(event.target.value)} data-test-subj="recon-link-date" />
            </EuiFormRow>
            {mode === 'commercial' && (
              <EuiFormRow label={t('credits.payment.document_rt')}>
                <EuiFieldText value={rtSerial} maxLength={20} onChange={(event) => setRtSerial(event.target.value)} data-test-subj="recon-link-rt" />
              </EuiFormRow>
            )}
            <EuiFormRow label={t('credits.payment.document_amount')} helpText={mode === 'commercial' ? t('credits.payment.document_amount_help') : undefined}>
              <EuiFieldText value={amount} inputMode="decimal" onChange={(event) => setAmount(event.target.value)} data-test-subj="recon-link-amount" />
            </EuiFormRow>
          </>
        )}
        {error && <EuiCallOut color="danger" size="s" title={error} data-test-subj="recon-link-error" />}
      </EuiFlyoutBody>
      <EuiFlyoutFooter>
        <EuiFlexGroup justifyContent="spaceBetween">
          <EuiFlexItem grow={false}><EuiButtonEmpty onClick={onClose} data-test-subj="recon-link-cancel">{t('credits.cancel')}</EuiButtonEmpty></EuiFlexItem>
          <EuiFlexItem grow={false}>
            <OnlineOnly>
              <EuiButton fill isLoading={busy} onClick={save} data-test-subj="recon-link-save">{t('credits.link.save')}</EuiButton>
            </OnlineOnly>
          </EuiFlexItem>
        </EuiFlexGroup>
      </EuiFlyoutFooter>
    </EuiFlyout>
  )
}
