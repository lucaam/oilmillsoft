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
  EuiSelect,
  EuiSpacer,
  EuiText,
  EuiTitle,
} from '@elastic/eui'
import { ApiError, apiFetch } from '../../lib/api'
import { formatEuro, millToday } from '../../lib/format'
import { useNotificationContext } from '../../notifications/NotificationProvider'
import OnlineOnly from '../../offline/OnlineOnly'
import OtherDocumentFields, { otherDocumentError } from './OtherDocumentFields'
import { DOCUMENT_KINDS, creditLinkable, documentLabel, errorText, loadUsableDocuments, newIdempotencyKey, parseAmount } from './creditsApi'

// The fiscal document of a delivered partita (review C1, docs/specs/
// amministrazione-revisione-ondata-e.md): the amount to certify is the delivery's total, cash
// plus the molenda's value, and a partita paid with the molenda has a document even when it owes
// nothing in cash. From the reconciliation item MILLING_NOT_CERTIFIED (action
// `link_partita_document`): a new document linked to the partita (POST /fiscal-documents/ with
// `credits: [{ticket_id, amount}]`) or an existing one (POST /fiscal-documents/{id}/credits/
// `{ticket_id, amount}`). The amount to link starts at what is missing.
// Props: { ticket: { id, queue_number }, customer: { id, customer_number, full_name },
//          details: { amount_to_certify, oil_value, certified, missing }, onClose, onLinked() }
const MODES = ['new', 'existing']

export default function PartitaDocumentFlyout({ ticket, customer, details = {}, onClose, onLinked }) {
  const { t } = useTranslation()
  const { addToast } = useNotificationContext()
  const [mode, setMode] = useState('new')
  const [kind, setKind] = useState('commercial')
  const [otherKind, setOtherKind] = useState('')
  const [notes, setNotes] = useState('')
  const [number, setNumber] = useState('')
  const [rtSerial, setRtSerial] = useState('')
  const [issuedOn, setIssuedOn] = useState(millToday())
  const [amount, setAmount] = useState(details.missing || '')
  const [linkAmount, setLinkAmount] = useState(details.missing || '')
  const [documents, setDocuments] = useState([])
  const [selected, setSelected] = useState([])
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const keyRef = useRef(null)

  useEffect(() => {
    let cancelled = false
    // never an e-invoice of the SdI: its partite are those it bills (einvoice_links_immutable)
    if (customer?.id) loadUsableDocuments(customer.id).then((list) => !cancelled && setDocuments(list.filter(creditLinkable))).catch(() => {})
    return () => { cancelled = true }
  }, [customer?.id])

  const options = useMemo(() => documents.map((document) => ({
    label: `${documentLabel(t, document)} · ${formatEuro(document.amount)}`, value: document.id,
  })), [documents, t])

  const request = () => {
    const link = parseAmount(linkAmount)
    if (!link) return { message: t('credits.partita_document.link_amount_required') }
    if (mode === 'existing') {
      if (!selected.length) return { message: t('credits.payment.document_existing_required') }
      return { path: `/fiscal-documents/${selected[0].value}/credits/`, body: { ticket_id: ticket.id, amount: link } }
    }
    const value = parseAmount(amount)
    if (!number.trim() || !value) return { message: t('credits.fiscal.incomplete') }
    if (kind === 'other') {
      const message = otherDocumentError(t, otherKind, notes)
      if (message) return { message }
    }
    return {
      path: '/fiscal-documents/',
      body: {
        kind, number: number.trim(), issued_on: issuedOn, amount: value, customer_id: customer.id,
        ...(rtSerial.trim() ? { rt_serial: rtSerial.trim() } : {}),
        ...(kind === 'other' ? { other_kind: otherKind, notes: notes.trim() } : {}),
        credits: [{ ticket_id: ticket.id, amount: link }],
      },
    }
  }

  const save = async () => {
    const next = request()
    if (next.message) {
      setError(next.message)
      return
    }
    setBusy(true)
    setError('')
    keyRef.current = keyRef.current ?? newIdempotencyKey()
    try {
      await apiFetch(next.path, { method: 'POST', body: next.body, idempotencyKey: keyRef.current })
      keyRef.current = null
      addToast({ title: t('credits.partita_document.saved'), color: 'success' })
      onLinked?.()
      onClose?.()
    } catch (err) {
      if (err instanceof ApiError) keyRef.current = null
      setError(errorText(err, 'credits.partita_document.failed'))
    } finally {
      setBusy(false)
    }
  }

  const modeOptions = MODES.map((value) => ({
    id: `recon-partita-mode-${value}`, label: t(`credits.partita_document.modes.${value}`), 'data-test-subj': `recon-partita-mode-${value}`,
  }))

  return (
    <EuiFlyout onClose={onClose} size="s" ownFocus aria-labelledby="recon-partita-title" data-test-subj="recon-partita-document-flyout">
      <EuiFlyoutHeader hasBorder>
        <EuiTitle size="s"><h2 id="recon-partita-title">{t('credits.partita_document.title', { number: ticket.queue_number })}</h2></EuiTitle>
        <EuiText size="s" color="subdued">
          <p data-test-subj="recon-partita-summary">
            {t('credits.partita_document.summary', {
              total: formatEuro(details.amount_to_certify), oil: formatEuro(details.oil_value), certified: formatEuro(details.certified),
            })}
            {customer ? ` · ${customer.customer_number}` : ''}
          </p>
        </EuiText>
      </EuiFlyoutHeader>
      <EuiFlyoutBody>
        <EuiRadioGroup
          options={modeOptions}
          idSelected={`recon-partita-mode-${mode}`}
          onChange={(id) => setMode(id.replace('recon-partita-mode-', ''))}
          name="recon-partita-mode"
          data-test-subj="recon-partita-mode"
        />
        <EuiSpacer size="m" />
        {mode === 'existing' ? (
          <EuiFormRow label={t('credits.payment.document_existing')}>
            <EuiComboBox singleSelection={{ asPlainText: true }} options={options} selectedOptions={selected} onChange={setSelected}
              data-test-subj="recon-partita-existing" />
          </EuiFormRow>
        ) : (
          <>
            <EuiFormRow label={t('credits.fiscal.kind')}>
              <EuiSelect options={DOCUMENT_KINDS.map((value) => ({ value, text: t(`credits.document_kinds.${value}`) }))} value={kind}
                onChange={(event) => setKind(event.target.value)} data-test-subj="recon-partita-kind" />
            </EuiFormRow>
            {kind === 'other' && (
              <OtherDocumentFields otherKind={otherKind} notes={notes} testSubj="recon-partita"
                onChange={(change) => { if ('otherKind' in change) setOtherKind(change.otherKind); if ('notes' in change) setNotes(change.notes) }} />
            )}
            <EuiFlexGroup gutterSize="m" wrap>
              <EuiFlexItem>
                <EuiFormRow label={t('credits.payment.document_number')}>
                  <EuiFieldText value={number} maxLength={40} onChange={(event) => setNumber(event.target.value)} data-test-subj="recon-partita-number" />
                </EuiFormRow>
              </EuiFlexItem>
              <EuiFlexItem>
                <EuiFormRow label={t('credits.payment.document_date')}>
                  <EuiFieldText type="date" value={issuedOn} max={millToday()} onChange={(event) => setIssuedOn(event.target.value)}
                    data-test-subj="recon-partita-date" />
                </EuiFormRow>
              </EuiFlexItem>
            </EuiFlexGroup>
            {kind === 'commercial' && (
              <EuiFormRow label={t('credits.payment.document_rt')}>
                <EuiFieldText value={rtSerial} maxLength={20} onChange={(event) => setRtSerial(event.target.value)} data-test-subj="recon-partita-rt" />
              </EuiFormRow>
            )}
            <EuiFormRow label={t('credits.payment.document_amount')} helpText={t('credits.vat_included_hint')}>
              <EuiFieldText value={amount} inputMode="decimal" append="€" onChange={(event) => setAmount(event.target.value)}
                data-test-subj="recon-partita-amount" />
            </EuiFormRow>
          </>
        )}
        <EuiFormRow label={t('credits.partita_document.link_amount')} helpText={t('credits.partita_document.link_amount_help', { missing: formatEuro(details.missing) })}>
          <EuiFieldText value={linkAmount} inputMode="decimal" append="€" onChange={(event) => setLinkAmount(event.target.value)}
            data-test-subj="recon-partita-link-amount" />
        </EuiFormRow>
        {error && <EuiCallOut color="danger" size="s" title={error} data-test-subj="recon-partita-error" />}
      </EuiFlyoutBody>
      <EuiFlyoutFooter>
        <EuiFlexGroup justifyContent="spaceBetween">
          <EuiFlexItem grow={false}><EuiButtonEmpty onClick={onClose} data-test-subj="recon-partita-cancel">{t('credits.cancel')}</EuiButtonEmpty></EuiFlexItem>
          <EuiFlexItem grow={false}>
            <OnlineOnly>
              <EuiButton fill isLoading={busy} onClick={save} data-test-subj="recon-partita-save">{t('credits.partita_document.save')}</EuiButton>
            </OnlineOnly>
          </EuiFlexItem>
        </EuiFlexGroup>
      </EuiFlyoutFooter>
    </EuiFlyout>
  )
}
