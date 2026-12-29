import { useEffect, useMemo, useRef, useState } from 'react'
import { Button, Group, Radio, Select, Stack, TextInput } from '@mantine/core'
import { useTranslation } from 'react-i18next'
import { ApiError, apiFetch } from '../../lib/api'
import { formatDate, formatEuro, millToday } from '../../lib/format'
import OnlineOnly from '../../offline/OnlineOnly'
import { DateField, DecimalInput, ErrorAlert, FormDrawer, notify } from '../../ui'
import { documentLabel, errorText, loadUsableDocuments, newIdempotencyKey, parseAmount } from './creditsApi'

const MODES = ['commercial', 'invoice', 'existing']

// The fiscal document of a payment issued after it: a new commercial document or invoice, or one
// already recorded (of the customer, or of nobody). POST /payments/{id}/fiscal-document/; the
// reconciliation item "incasso senza documento" resolves.
// Props: { payment: { id, customer_id, amount, received_on, method }, customerLabel?, onClose, onLinked(payment) }
export default function LinkDocumentFlyout({ payment, customerLabel, onClose, onLinked }) {
  const { t } = useTranslation()
  const [mode, setMode] = useState('commercial')
  const [number, setNumber] = useState('')
  const [issuedOn, setIssuedOn] = useState(millToday())
  const [rtSerial, setRtSerial] = useState('')
  const [amount, setAmount] = useState('')
  const [documents, setDocuments] = useState([])
  const [selected, setSelected] = useState(null)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const keyRef = useRef(null)

  useEffect(() => {
    let cancelled = false
    if (payment.customer_id) {
      // without the list the other two modes still work: an empty choice is the only loss
      loadUsableDocuments(payment.customer_id).then((list) => !cancelled && setDocuments(list)).catch(() => {})
    }
    return () => { cancelled = true }
  }, [payment.customer_id])

  const options = useMemo(() => documents.map((document) => ({
    label: `${documentLabel(t, document)} · ${formatEuro(document.amount)}`, value: String(document.id),
  })), [documents, t])

  const body = () => {
    if (mode === 'existing') return selected ? { fiscal_document_id: Number(selected) } : null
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
    if (busy) return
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
      notify.success(t('credits.link.saved'))
      onLinked?.(linked)
      onClose?.()
    } catch (err) {
      if (err instanceof ApiError) keyRef.current = null
      setError(errorText(err, 'credits.link.failed'))
    } finally {
      setBusy(false)
    }
  }

  const subtitle = `${t('credits.link.payment', { amount: formatEuro(payment.amount), date: formatDate(payment.received_on), method: t(`credits.methods.${payment.method}`) })}${customerLabel ? ` · ${customerLabel}` : ''}`
  return (
    <FormDrawer
      title={t('credits.link.title')}
      subtitle={subtitle}
      size="sm"
      onClose={onClose}
      busy={busy}
      footer={(
        <Group justify="space-between">
          <Button variant="default" onClick={onClose} data-test-subj="recon-link-cancel">{t('credits.cancel')}</Button>
          <OnlineOnly>
            <Button variant="filled" loading={busy} onClick={save} data-test-subj="recon-link-save">{t('credits.link.save')}</Button>
          </OnlineOnly>
        </Group>
      )}
      data-test-subj="recon-link-document-flyout"
    >
      <Radio.Group value={mode} onChange={setMode} name="recon-link-mode" data-test-subj="recon-link-mode">
        <Stack gap="xs">
          {MODES.map((value) => (
            <Radio key={value} value={value} label={t(`credits.payment.document_modes.${value}`)} wrapperProps={{ 'data-test-subj': `recon-link-mode-${value}` }} />
          ))}
        </Stack>
      </Radio.Group>
      {mode === 'existing' ? (
        <Select label={t('credits.payment.document_existing')} data={options} value={selected} onChange={setSelected} searchable
          data-test-subj="recon-link-existing" />
      ) : (
        <>
          <TextInput label={t('credits.payment.document_number')} value={number} maxLength={40}
            onChange={(event) => setNumber(event.currentTarget.value)} data-test-subj="recon-link-number" />
          <DateField label={t('credits.payment.document_date')} value={issuedOn} max={millToday()} onChange={setIssuedOn} data-test-subj="recon-link-date" />
          {mode === 'commercial' && (
            <TextInput label={t('credits.payment.document_rt')} value={rtSerial} maxLength={20}
              onChange={(event) => setRtSerial(event.currentTarget.value)} data-test-subj="recon-link-rt" />
          )}
          <DecimalInput label={t('credits.payment.document_amount')} description={mode === 'commercial' ? t('credits.payment.document_amount_help') : undefined}
            value={amount} unit="€" onChange={setAmount} data-test-subj="recon-link-amount" />
        </>
      )}
      <ErrorAlert error={error} data-test-subj="recon-link-error" />
    </FormDrawer>
  )
}
