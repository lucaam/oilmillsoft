// Delivery receipt with QR and PIN (docs/specs/fase-2-funzioni-competitor.md F4 and §5.5): the
// row action `receipt-open` and its modal in WeighingsPage; the PDF comes from apiFetchBlob and
// opens with lib/print.js. Owner: WP-RIC.
// Contract: ({ user, onChanged }) -> { actions, element, onWeighingCreated(weighing) }
//   actions            EuiTableAction[] appended to the weighing row actions (each decides its
//                      own availability)
//   element            the modal (and toast logic), rendered at the end of the page (or null)
//   onWeighingCreated  called with the weighing just created by hand ("print the receipt"),
//                      after the provenance one has finished (it may return a Promise)
// Behaviour:
// - INTAKE only (`receipt.print`), online only (the PDF and the PIN come from the server).
// - After a manual weighing: a toast with "Print receipt", or the modal straight away with the
//   `receipt-auto` switch on. A weighing created OFFLINE never gets onWeighingCreated (the
//   page's contract): its receipt is printed later from the row action `receipt-open`, once
//   the outbox has sent it and it has a customer.
// - Every customer copy (also a reprint) issues a new PIN on the server and the previous one
//   stops working (decision C-2); the mill copy keeps it. The PIN lives only in this modal's
//   state until it closes: never in localStorage, logs or the undo history (printing has no
//   undo: the number is kept and the PIN is already on paper).
// - Format and auto-open are remembered for the device (receiptPrefs.js).
import { useCallback, useMemo, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import {
  EuiButton,
  EuiButtonEmpty,
  EuiButtonGroup,
  EuiCallOut,
  EuiForm,
  EuiFormRow,
  EuiModal,
  EuiModalBody,
  EuiModalFooter,
  EuiModalHeader,
  EuiModalHeaderTitle,
  EuiRadioGroup,
  EuiSpacer,
  EuiSwitch,
  EuiText,
} from '@elastic/eui'
import { apiFetchBlob, describeError } from '../../lib/api'
import { formatKg } from '../../lib/format'
import { openPdf } from '../../lib/print'
import { can } from '../../capabilities'
import { useNotificationContext } from '../../notifications/NotificationProvider'
import OnlineOnly, { useOnlineOnly } from '../../offline/OnlineOnly'
import {
  RECEIPT_COPIES,
  RECEIPT_FORMATS,
  canPrintReceipt,
  readReceiptPrefs,
  receiptFilename,
  receiptFromHeaders,
  receiptLang,
  writeReceiptPrefs,
} from './receiptPrefs'

export default function useReceiptActions({ user, onChanged } = {}) {
  const { t } = useTranslation()
  const { addToast } = useNotificationContext()
  const { disabled: offline, reason: offlineReason } = useOnlineOnly()
  const allowed = can(user, 'receipt.print')

  const [target, setTarget] = useState(null) // the weighing whose modal is open
  const [prefs, setPrefs] = useState(() => readReceiptPrefs())
  const [copy, setCopy] = useState('customer')
  const [busy, setBusy] = useState(false)
  const [printed, setPrinted] = useState(null) // { number, campaign, pin, copy }
  const [error, setError] = useState('')
  const busyRef = useRef(false)
  // which opening of the modal an answer belongs to: an answer that arrives after the modal was
  // closed (or opened for another weighing) never shows its number and PIN there
  const sessionRef = useRef(0)
  const onChangedRef = useRef(onChanged)
  onChangedRef.current = onChanged

  const open = useCallback((weighing) => {
    sessionRef.current += 1
    setTarget(weighing)
    setCopy('customer')
    setPrinted(null)
    setError('')
  }, [])
  const close = () => {
    sessionRef.current += 1
    setTarget(null)
    setPrinted(null) // the PIN leaves the screen with the modal
    setError('')
  }

  const updatePrefs = (change) => setPrefs(writeReceiptPrefs({ ...prefs, ...change }))

  const print = async () => {
    if (!target || busyRef.current) return
    const session = sessionRef.current
    busyRef.current = true
    setBusy(true)
    setError('')
    try {
      const { blob, headers } = await apiFetchBlob(`/weighings/${target.id}/receipt/`, {
        method: 'POST',
        body: { format: prefs.format, copy, lang: receiptLang(target.customer) },
      })
      const receipt = receiptFromHeaders(headers)
      if (session === sessionRef.current) setPrinted({ ...receipt, copy })
      openPdf(blob, { filename: receiptFilename(receipt) }) // printed anyway: the paper has the PIN
      onChangedRef.current?.({ quiet: true }) // the row shows the receipt number
    } catch (err) {
      if (session === sessionRef.current) setError(describeError(err, t('receipts.print_failed')))
    } finally {
      busyRef.current = false
      setBusy(false)
    }
  }

  const actions = useMemo(() => {
    if (!allowed) return []
    const label = t('receipts.action')
    return [{
      name: offline ? `${label} (${offlineReason})` : label,
      description: t('receipts.action_description'),
      type: 'button',
      icon: 'document',
      'data-test-subj': 'receipt-open',
      available: (weighing) => canPrintReceipt(weighing),
      enabled: () => !offline,
      onClick: (weighing) => open(weighing),
    }]
  }, [allowed, offline, offlineReason, open, t])

  // after a manual weighing: the modal (auto-open) or a toast that opens it
  const prefsRef = useRef(prefs)
  prefsRef.current = prefs
  const onWeighingCreated = useCallback((weighing) => {
    if (!allowed || !canPrintReceipt(weighing)) return
    if (prefsRef.current.autoOpen) {
      open(weighing)
      return
    }
    addToast({
      title: t('receipts.toast_title'),
      color: 'primary',
      iconType: 'document',
      text: (
        <EuiButton size="s" iconType="document" onClick={() => open(weighing)} data-test-subj="receipt-toast-print">
          {t('receipts.toast_print')}
        </EuiButton>
      ),
    })
  }, [addToast, allowed, open, t])

  const formatOptions = RECEIPT_FORMATS.map((id) => ({ id, label: t(`receipts.format_${id}`), 'data-test-subj': `receipt-format-${id}` }))
  const copyOptions = RECEIPT_COPIES.map((id) => ({ id, label: t(`receipts.copy_${id}`), 'data-test-subj': `receipt-copy-${id}` }))

  const element = target ? (
    <EuiModal onClose={close} data-test-subj="receipt-modal" aria-labelledby="receipt-modal-title">
      <EuiModalHeader>
        <EuiModalHeaderTitle id="receipt-modal-title">{t('receipts.title')}</EuiModalHeaderTitle>
      </EuiModalHeader>
      <EuiModalBody>
        <EuiText size="s" color="subdued" data-test-subj="receipt-weighing">
          <p>{t('receipts.weighing', { customer: target.customer?.customer_number ?? '—', net: formatKg(target.net_kg, 3) })}</p>
        </EuiText>
        <EuiSpacer size="m" />
        <EuiForm component="div">
          <EuiFormRow label={t('receipts.format')} fullWidth>
            <EuiButtonGroup
              legend={t('receipts.format')}
              isFullWidth
              buttonSize="m"
              options={formatOptions}
              idSelected={prefs.format}
              onChange={(id) => updatePrefs({ format: id })}
              data-test-subj="receipt-format"
            />
          </EuiFormRow>
          <EuiFormRow label={t('receipts.copy')} fullWidth helpText={t(copy === 'customer' ? 'receipts.copy_customer_help' : 'receipts.copy_mill_help')}>
            <EuiRadioGroup
              name="receipt-copy"
              options={copyOptions}
              idSelected={copy}
              onChange={(id) => setCopy(id)}
              data-test-subj="receipt-copy"
            />
          </EuiFormRow>
          <EuiFormRow fullWidth>
            <EuiSwitch
              label={t('receipts.auto_open')}
              checked={prefs.autoOpen}
              onChange={(event) => updatePrefs({ autoOpen: event.target.checked })}
              data-test-subj="receipt-auto"
            />
          </EuiFormRow>
        </EuiForm>
        {printed && (
          <>
            <EuiSpacer size="m" />
            <EuiCallOut
              color={printed.pin ? 'success' : 'primary'}
              iconType="document"
              title={t('receipts.printed_title', { number: printed.number ?? '—', campaign: printed.campaign ?? '—' })}
              data-test-subj="receipt-pin"
            >
              <p data-test-subj="receipt-number" data-number={printed.number ?? ''}>
                {t('receipts.number_label', { number: printed.number ?? '—' })}
              </p>
              {printed.pin ? (
                <>
                  <EuiText size="m"><p>{t('receipts.pin_label')} <strong data-test-subj="receipt-pin-value">{printed.pin}</strong></p></EuiText>
                  <EuiText size="xs" color="subdued"><p>{t('receipts.pin_help')}</p></EuiText>
                </>
              ) : (
                <p>{t('receipts.pin_unchanged')}</p>
              )}
            </EuiCallOut>
          </>
        )}
        {error && (
          <>
            <EuiSpacer size="m" />
            <EuiCallOut color="danger" iconType="error" title={error} data-test-subj="receipt-error" />
          </>
        )}
      </EuiModalBody>
      <EuiModalFooter>
        <EuiButtonEmpty onClick={close} data-test-subj="receipt-close">{t('receipts.close')}</EuiButtonEmpty>
        <OnlineOnly>
          <EuiButton fill iconType="document" isLoading={busy} onClick={print} data-test-subj="receipt-print">
            {t(printed ? 'receipts.reprint' : 'receipts.print')}
          </EuiButton>
        </OnlineOnly>
      </EuiModalFooter>
    </EuiModal>
  ) : null

  // stable while the modal is closed: the page's table does not re-render for it
  const closed = useMemo(() => ({ actions, element: null, onWeighingCreated }), [actions, onWeighingCreated])
  return element ? { actions, element, onWeighingCreated } : closed
}
