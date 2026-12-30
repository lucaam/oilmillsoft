import { useEffect, useMemo, useRef, useState } from 'react'
import { Button, Group, NativeSelect, Radio, Select, Stack, TextInput } from '@mantine/core'
import { useTranslation } from 'react-i18next'
import { ApiError, apiFetch } from '../../lib/api'
import { formatEuro, millToday } from '../../lib/format'
import OnlineOnly from '../../offline/OnlineOnly'
import { DateField, DecimalInput, ErrorAlert, FormDrawer, notify } from '../../ui'
import OtherDocumentFields, { otherDocumentError } from './OtherDocumentFields'
import { DOCUMENT_KINDS, creditLinkable, documentLabel, errorText, loadUsableDocuments, newIdempotencyKey, parseAmount } from './creditsApi'

const MODES = ['new', 'existing']

// The fiscal document of a delivered partita: the amount to certify is the delivery's total, cash
// plus the molenda's value, so a partita paid with the molenda has a document even when it owes
// nothing in cash. A new document linked to the partita (POST /fiscal-documents/ with
// `credits: [{ticket_id, amount}]`) or an existing one (POST /fiscal-documents/{id}/credits/).
// The amount to link starts at what is missing.
// Props: { ticket: { id, queue_number }, customer: { id, customer_number, full_name },
//          details: { amount_to_certify, oil_value, certified, missing }, onClose, onLinked() }
export default function PartitaDocumentFlyout({ ticket, customer, details = {}, onClose, onLinked }) {
  const { t } = useTranslation()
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
  const [selected, setSelected] = useState(null)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const keyRef = useRef(null)

  useEffect(() => {
    let cancelled = false
    // never an e-invoice of the SdI: its partite are those it bills (einvoice_links_immutable);
    // without the list the new document still works
    if (customer?.id) loadUsableDocuments(customer.id).then((list) => !cancelled && setDocuments(list.filter(creditLinkable))).catch(() => {})
    return () => { cancelled = true }
  }, [customer?.id])

  const options = useMemo(() => documents.map((document) => ({
    label: `${documentLabel(t, document)} · ${formatEuro(document.amount)}`, value: String(document.id),
  })), [documents, t])

  const request = () => {
    const link = parseAmount(linkAmount)
    if (!link) return { message: t('credits.partita_document.link_amount_required') }
    if (mode === 'existing') {
      if (!selected) return { message: t('credits.payment.document_existing_required') }
      return { path: `/fiscal-documents/${selected}/credits/`, body: { ticket_id: ticket.id, amount: link } }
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
    if (busy) return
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
      notify.success(t('credits.partita_document.saved'))
      onLinked?.()
      onClose?.()
    } catch (err) {
      if (err instanceof ApiError) keyRef.current = null
      setError(errorText(err, 'credits.partita_document.failed'))
    } finally {
      setBusy(false)
    }
  }

  const summary = `${t('credits.partita_document.summary', {
    total: formatEuro(details.amount_to_certify), oil: formatEuro(details.oil_value), certified: formatEuro(details.certified),
  })}${customer ? ` · ${customer.customer_number}` : ''}`
  return (
    <FormDrawer
      title={t('credits.partita_document.title', { number: ticket.queue_number })}
      subtitle={<span data-test-subj="recon-partita-summary">{summary}</span>}
      size="sm"
      onClose={onClose}
      busy={busy}
      footer={(
        <Group justify="space-between">
          <Button variant="default" onClick={onClose} data-test-subj="recon-partita-cancel">{t('credits.cancel')}</Button>
          <OnlineOnly>
            <Button variant="filled" loading={busy} onClick={save} data-test-subj="recon-partita-save">{t('credits.partita_document.save')}</Button>
          </OnlineOnly>
        </Group>
      )}
      data-test-subj="recon-partita-document-flyout"
    >
      <Radio.Group value={mode} onChange={setMode} name="recon-partita-mode" data-test-subj="recon-partita-mode">
        <Stack gap="xs">
          {MODES.map((value) => (
            <Radio key={value} value={value} label={t(`credits.partita_document.modes.${value}`)} wrapperProps={{ 'data-test-subj': `recon-partita-mode-${value}` }} />
          ))}
        </Stack>
      </Radio.Group>
      {mode === 'existing' ? (
        <Select label={t('credits.payment.document_existing')} data={options} value={selected} onChange={setSelected} searchable
          data-test-subj="recon-partita-existing" />
      ) : (
        <>
          <NativeSelect label={t('credits.fiscal.kind')} data={DOCUMENT_KINDS.map((value) => ({ value, label: t(`credits.document_kinds.${value}`) }))}
            value={kind} onChange={(event) => setKind(event.currentTarget.value)} data-test-subj="recon-partita-kind" />
          {kind === 'other' && (
            <OtherDocumentFields otherKind={otherKind} notes={notes} testSubj="recon-partita"
              onChange={(change) => { if ('otherKind' in change) setOtherKind(change.otherKind); if ('notes' in change) setNotes(change.notes) }} />
          )}
          <Group grow align="flex-start">
            <TextInput label={t('credits.payment.document_number')} value={number} maxLength={40}
              onChange={(event) => setNumber(event.currentTarget.value)} data-test-subj="recon-partita-number" />
            <DateField label={t('credits.payment.document_date')} value={issuedOn} max={millToday()} onChange={setIssuedOn} data-test-subj="recon-partita-date" />
          </Group>
          {kind === 'commercial' && (
            <TextInput label={t('credits.payment.document_rt')} value={rtSerial} maxLength={20}
              onChange={(event) => setRtSerial(event.currentTarget.value)} data-test-subj="recon-partita-rt" />
          )}
          <DecimalInput label={t('credits.payment.document_amount')} description={t('credits.vat_included_hint')} value={amount} unit="€"
            onChange={setAmount} data-test-subj="recon-partita-amount" />
        </>
      )}
      <DecimalInput label={t('credits.partita_document.link_amount')} description={t('credits.partita_document.link_amount_help', { missing: formatEuro(details.missing) })}
        value={linkAmount} unit="€" onChange={setLinkAmount} data-test-subj="recon-partita-link-amount" />
      <ErrorAlert error={error} data-test-subj="recon-partita-error" />
    </FormDrawer>
  )
}
