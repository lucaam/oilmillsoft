// The delivery receipt with QR and PIN: the row action `receipt-open`, its modal, and the offer
// after a manual weighing (a toast, or the modal straight away with `receipt-auto` on).
//   ({ user, onChanged }) -> { actions, element, onWeighingCreated(weighing), onCustomerChanged(weighing) }
// - intake roles only (`receipt.print`), online only: the PDF and the PIN come from the server;
// - a weighing created offline gets no onWeighingCreated: its receipt comes from the row action
//   once the outbox has sent it and it has a customer;
// - after a change of customer the copy already printed has a link that no longer works: a toast,
//   until closed, offers the new customer's copy;
// - every customer copy, a reprint too, issues a new PIN and the previous one stops working; the
//   mill copy keeps it. The PIN lives in this modal's state until it closes: never in
//   localStorage, logs or the undo history (printing has no undo);
// - format and auto-open are remembered for the device (receiptPrefs.js).
import { useCallback, useMemo, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Button, Checkbox, Group, Input, Modal, Paper, Radio, Stack, Text } from '@mantine/core'
import { IconFileText, IconPrinter } from '@tabler/icons-react'
import { apiFetchBlob, describeError } from '../../lib/api'
import { formatKg } from '../../lib/format'
import { openPdf } from '../../lib/print'
import { can } from '../../capabilities'
import OnlineOnly, { useOnlineOnly } from '../../offline/OnlineOnly'
import { ErrorAlert, notify } from '../../ui'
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

const TOAST_MS = 10_000

export default function useReceiptActions({ user, onChanged } = {}) {
  const { t } = useTranslation()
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
      icon: IconFileText,
      'data-test-subj': 'receipt-open',
      available: (weighing) => canPrintReceipt(weighing),
      enabled: () => !offline,
      onClick: (weighing) => open(weighing),
    }]
  }, [allowed, offline, offlineReason, open, t])

  const prefsRef = useRef(prefs)
  prefsRef.current = prefs
  const offer = useCallback((weighing, { title, label, testSubj, autoClose }) => {
    const id = notify.info(
      title,
      (
        <Button
          mt={4}
          size="xs"
          leftSection={<IconPrinter size={14} />}
          onClick={() => {
            notify.hide(id)
            open(weighing)
          }}
          data-test-subj={testSubj}
        >
          {label}
        </Button>
      ),
      { autoClose },
    )
  }, [open])
  // after a manual weighing: the modal (auto-open) or a toast that opens it
  const onWeighingCreated = useCallback((weighing) => {
    if (!allowed || !canPrintReceipt(weighing)) return
    if (prefsRef.current.autoOpen) open(weighing)
    else offer(weighing, { title: t('receipts.toast_title'), label: t('receipts.toast_print'), testSubj: 'receipt-toast-print', autoClose: TOAST_MS })
  }, [allowed, offer, open, t])
  const onCustomerChanged = useCallback((weighing) => {
    if (!allowed || !canPrintReceipt(weighing)) return
    offer(weighing, { title: t('receipts.reprint_title'), label: t('receipts.reprint_customer'), testSubj: 'receipt-reprint', autoClose: false })
  }, [allowed, offer, t])

  const element = target ? (
    <Modal opened onClose={close} title={t('receipts.title')} attributes={{ content: { 'data-test-subj': 'receipt-modal' } }}>
      <Stack gap="md">
        <Text size="sm" c="dimmed" data-test-subj="receipt-weighing">
          {t('receipts.weighing', { customer: target.customer?.customer_number ?? '—', net: formatKg(target.net_kg, 3) })}
        </Text>
        <Input.Wrapper label={t('receipts.format')}>
          {/* each choice as wide as its name, on a new line when they do not fit: never cut */}
          <Group role="group" aria-label={t('receipts.format')} gap="xs" data-test-subj="receipt-format">
            {RECEIPT_FORMATS.map((id) => (
              <Button
                key={id}
                variant={prefs.format === id ? 'filled' : 'default'}
                aria-pressed={prefs.format === id}
                onClick={() => updatePrefs({ format: id })}
                data-test-subj={`receipt-format-${id}`}
              >
                {t(`receipts.format_${id}`)}
              </Button>
            ))}
          </Group>
        </Input.Wrapper>
        <Radio.Group
          label={t('receipts.copy')}
          description={t(copy === 'customer' ? 'receipts.copy_customer_help' : 'receipts.copy_mill_help')}
          value={copy}
          onChange={setCopy}
          name="receipt-copy"
          data-test-subj="receipt-copy"
        >
          <Stack gap="xs" mt="xs">
            {RECEIPT_COPIES.map((id) => (
              <Radio key={id} value={id} label={t(`receipts.copy_${id}`)} wrapperProps={{ 'data-test-subj': `receipt-copy-${id}` }} />
            ))}
          </Stack>
        </Radio.Group>
        <Checkbox
          label={t('receipts.auto_open')}
          checked={prefs.autoOpen}
          onChange={(event) => updatePrefs({ autoOpen: event.currentTarget.checked })}
          aria-checked={prefs.autoOpen}
          data-test-subj="receipt-auto"
        />
        {printed && (
          <Paper withBorder p="md" data-test-subj="receipt-pin">
            <Text fw={600}>{t('receipts.printed_title', { number: printed.number ?? '—', campaign: printed.campaign ?? '—' })}</Text>
            <Text size="sm" data-test-subj="receipt-number" data-number={printed.number ?? ''}>
              {t('receipts.number_label', { number: printed.number ?? '—' })}
            </Text>
            {printed.pin ? (
              <>
                <Text size="lg" mt="xs">
                  {t('receipts.pin_label')}{' '}
                  <Text span inherit fw={700} ff="monospace" data-test-subj="receipt-pin-value">{printed.pin}</Text>
                </Text>
                <Text size="xs" c="dimmed">{t('receipts.pin_help')}</Text>
              </>
            ) : (
              <Text size="sm" mt="xs">{t('receipts.pin_unchanged')}</Text>
            )}
          </Paper>
        )}
        <ErrorAlert error={error} data-test-subj="receipt-error" />
        <Group justify="flex-end" gap="sm">
          <Button variant="default" onClick={close} data-test-subj="receipt-close">{t('receipts.close')}</Button>
          <OnlineOnly>
            <Button leftSection={<IconPrinter size={16} />} loading={busy} onClick={print} data-test-subj="receipt-print">
              {t(printed ? 'receipts.reprint' : 'receipts.print')}
            </Button>
          </OnlineOnly>
        </Group>
      </Stack>
    </Modal>
  ) : null

  // stable while the modal is closed: the page's table does not re-render for it
  const closed = useMemo(() => ({ actions, element: null, onWeighingCreated, onCustomerChanged }), [actions, onWeighingCreated, onCustomerChanged])
  return element ? { actions, element, onWeighingCreated, onCustomerChanged } : closed
}
