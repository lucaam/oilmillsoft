import { useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { FileInput, NativeSelect, Stack, Text, TextInput } from '@mantine/core'
import { ApiError, apiFetch, fetchAll } from '../../lib/api'
import { formatKg, millToday } from '../../lib/format'
import { DateField, DecimalInput, ErrorAlert, Notice } from '../../ui'
import FormPanel from '../byproducts/FormPanel'
import { newIdempotencyKey } from '../credits/creditsApi'
import { OWN_SITE_DESTINATIONS, POMACE, REASON_MIN, TRANSPORTS, errorText, movementPath, parseKg, subtractKg, writeBody } from './pomaceApi'

// The small forms of the pomace tab: the inventory (the book stock of the day, the physical kg, the
// difference that becomes a G6 or a G7, the report in the protected archive), the pomace a
// customer takes away, the opening balance (stock.adjust) and the DDT of an exit (the oil's yearly
// numbering). Each submits once (an Idempotency-Key kept for a retry of the same body) and closes
// only after the server answered.

function useSubmit(path, onSaved) {
  const keyRef = useRef(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const reset = () => { keyRef.current = null }
  const submit = async (body, fallbackKey) => {
    if (busy) return
    keyRef.current = keyRef.current ?? newIdempotencyKey()
    setBusy(true)
    setError('')
    try {
      const data = await apiFetch(path, { method: 'POST', body, idempotencyKey: keyRef.current })
      keyRef.current = null
      onSaved?.(data)
    } catch (err) {
      if (err instanceof ApiError) keyRef.current = null
      setError(errorText(err, fallbackKey))
    } finally {
      setBusy(false)
    }
  }
  return { busy, error, submit, reset }
}

export function InventoryModal({ onClose, onSaved }) {
  const { t } = useTranslation()
  const [day, setDay] = useState(millToday())
  const [physical, setPhysical] = useState('')
  const [notes, setNotes] = useState('')
  const [file, setFile] = useState(null)
  const [book, setBook] = useState(null)
  const [bookFailed, setBookFailed] = useState(false)
  const { busy, error, submit, reset } = useSubmit(POMACE.inventories, onSaved)
  const amount = parseKg(physical, { allowZero: true })

  useEffect(() => {
    let active = true
    setBook(null)
    setBookFailed(false)
    // unread, the count is still recorded: the server computes the difference anyway
    apiFetch(`${POMACE.preview}?counted_on=${day}`)
      .then((data) => { if (active) setBook(data.theoretical_kg) })
      .catch(() => { if (active) setBookFailed(true) })
    return () => { active = false }
  }, [day])

  const difference = amount !== null && book !== null ? subtractKg(amount, book) : null
  const code = difference === null || Number(difference) === 0 ? null : (difference.startsWith('-') ? 'G6' : 'G7')
  const save = () => submit(writeBody({ counted_on: day, physical_kg: amount, notes: notes.trim() }, { report_file: file }), 'pomace.inventory.save_failed')
  return (
    <FormPanel title={t('pomace.inventory.title')} testSubj="pomace-inventory" busy={busy} error={error} disabled={amount === null}
      saveLabel={t('pomace.inventory.save')} onSave={save} onClose={onClose}>
      <Stack gap="sm">
        <DateField label={t('pomace.inventory.date')} value={day} max={millToday()} onChange={(value) => { reset(); setDay(value) }} data-test-subj="pomace-inventory-date" />
        <Text size="sm" data-test-subj="pomace-inventory-book">
          {bookFailed ? t('pomace.inventory.book_failed') : t('pomace.inventory.book', { kg: book === null ? '…' : formatKg(book) })}
        </Text>
        <DecimalInput label={t('pomace.inventory.physical')} required unit="kg" value={physical} error={physical !== '' && amount === null}
          onChange={(value) => { reset(); setPhysical(value) }} data-test-subj="pomace-inventory-physical" />
        {difference !== null && (
          <Text size="sm" data-test-subj="pomace-inventory-preview">
            {code ? t('pomace.inventory.preview', { kg: formatKg(difference.replace('-', '')), code }) : t('pomace.inventory.no_difference')}
          </Text>
        )}
        <FileInput label={t('pomace.inventory.report')} description={t('pomace.optional')} placeholder={t('pomace.choose_file')} accept="application/pdf,image/png,image/jpeg"
          clearable value={file} onChange={(next) => { reset(); setFile(next ?? null) }} fileInputProps={{ 'data-test-subj': 'pomace-inventory-report' }} />
        <TextInput label={t('pomace.inventory.notes')} description={`${t('pomace.optional')} ${t('credits.no_personal_data')}`} maxLength={1000} value={notes}
          onChange={(event) => { reset(); setNotes(event.currentTarget.value) }} data-test-subj="pomace-inventory-notes" />
      </Stack>
    </FormPanel>
  )
}

export function ReturnModal({ onClose, onSaved }) {
  const { t } = useTranslation()
  const [partite, setPartite] = useState(null)
  const [loadError, setLoadError] = useState('')
  const [ticketId, setTicketId] = useState('')
  const [kg, setKg] = useState('')
  const { busy, error, submit, reset } = useSubmit(POMACE.returns, onSaved)
  const amount = parseKg(kg)

  useEffect(() => {
    const request = new AbortController()
    fetchAll(`${POMACE.partite}?customer_keeps=true`, { signal: request.signal }).then((rows) => {
      setPartite(rows)
      if (rows[0]) setTicketId(String(rows[0].ticket_id))
    }).catch((err) => { if (err?.name !== 'AbortError') setLoadError(errorText(err, 'pomace.return.load_failed')) })
    return () => request.abort()
  }, [])

  const selected = (partite || []).find((row) => String(row.ticket_id) === ticketId)
  return (
    <FormPanel title={t('pomace.return.title')} testSubj="pomace-return" busy={busy} error={error} disabled={!amount || !ticketId}
      saveLabel={t('pomace.return.save')} onSave={() => submit({ ticket_id: Number(ticketId), kg: amount }, 'pomace.return.save_failed')} onClose={onClose}>
      <Stack gap="sm">
        <ErrorAlert error={loadError || null} data-test-subj="pomace-return-load-error" />
        {partite && !partite.length ? (
          <Notice tone="info" title={t('pomace.return.none')} data-test-subj="pomace-return-none" />
        ) : (
          <NativeSelect label={t('pomace.return.partita')} value={ticketId} onChange={(event) => { reset(); setTicketId(event.currentTarget.value) }}
            description={selected ? t('pomace.return.produced', { kg: formatKg(selected.production_kg), returned: formatKg(selected.returned_kg) }) : undefined}
            data={(partite || []).map((row) => ({ value: String(row.ticket_id),
              label: `${t('pomace.partita', { number: row.queue_number })} · ${row.customer?.customer_number} ${row.customer?.full_name || ''}` }))}
            data-test-subj="pomace-return-partita" />
        )}
        <DecimalInput label={t('pomace.return.kg')} required unit="kg" value={kg} error={kg !== '' && !amount}
          onChange={(value) => { reset(); setKg(value) }} data-test-subj="pomace-return-kg" />
        <Text size="xs" c="dimmed">{t('pomace.return.sian_note')}</Text>
      </Stack>
    </FormPanel>
  )
}

export function OpeningModal({ onClose, onSaved }) {
  const { t } = useTranslation()
  const [kg, setKg] = useState('')
  const [day, setDay] = useState(millToday())
  const [reason, setReason] = useState('')
  const { busy, error, submit, reset } = useSubmit(POMACE.opening, onSaved)
  const amount = parseKg(kg)
  const short = reason.trim().length < REASON_MIN
  return (
    <FormPanel title={t('pomace.opening.title')} testSubj="pomace-opening" busy={busy} error={error} disabled={!amount || short}
      saveLabel={t('pomace.opening.save')} onClose={onClose}
      onSave={() => submit({ kg: amount, reason: reason.trim(), ...(day !== millToday() ? { occurred_at: day } : {}) }, 'pomace.opening.save_failed')}>
      <Stack gap="sm">
        <DecimalInput label={t('pomace.opening.kg')} required unit="kg" value={kg} onChange={(value) => { reset(); setKg(value) }} data-test-subj="pomace-opening-kg" />
        <DateField label={t('pomace.opening.date')} value={day} max={millToday()} onChange={(value) => { reset(); setDay(value) }} data-test-subj="pomace-opening-date" />
        <TextInput label={t('pomace.reason')} required description={`${t('pomace.reason_min', { min: REASON_MIN })} ${t('credits.no_personal_data')}`} maxLength={200}
          value={reason} onChange={(event) => { reset(); setReason(event.currentTarget.value) }} data-test-subj="pomace-opening-reason" />
      </Stack>
    </FormPanel>
  )
}

export function DdtModal({ movement, onClose, onSaved }) {
  const { t } = useTranslation()
  const [day, setDay] = useState(millToday())
  const [backdate, setBackdate] = useState('')
  const [transport, setTransport] = useState('recipient')
  const [carrier, setCarrier] = useState('')
  const [packages, setPackages] = useState('')
  const [notes, setNotes] = useState('')
  const { busy, error, submit, reset } = useSubmit(`${movementPath(movement.id)}ddt/`, onSaved)
  const past = day !== millToday()
  const invalid = (past && backdate.trim().length < REASON_MIN) || (transport === 'carrier' && !carrier.trim())
  // a G5 or G9 exit without a counterparty goes to the mill's own site (its data are the recipient)
  const toOwnSite = !movement.counterparty && movement.kind === 'exit' && OWN_SITE_DESTINATIONS.includes(movement.destination)
  const save = () => submit({
    ...(past ? { issued_on: day, backdate_reason: backdate.trim() } : {}), transport_by: transport,
    ...(transport === 'carrier' ? { carrier_name: carrier.trim() } : {}), ...(packages ? { packages_count: Number(packages) } : {}),
    ...(notes.trim() ? { notes: notes.trim() } : {}),
  }, 'pomace.ddt.save_failed')
  return (
    <FormPanel title={t('pomace.ddt.title', { kg: formatKg(movement.kg) })} testSubj="pomace-ddt-form" busy={busy} error={error} disabled={invalid}
      saveLabel={t('pomace.ddt.save')} onSave={save} onClose={onClose}>
      <Stack gap="sm">
        <Text size="sm" data-test-subj="pomace-ddt-form-to">
          {toOwnSite ? t('pomace.ddt.to_own_site') : t('pomace.ddt.to', { name: movement.counterparty?.full_name || movement.owner?.full_name || '—' })}
        </Text>
        <DateField label={t('pomace.ddt.date')} value={day} max={millToday()} onChange={(value) => { reset(); setDay(value) }} data-test-subj="pomace-ddt-form-date" />
        {past && (
          <TextInput label={t('pomace.ddt.backdate')} required description={t('pomace.reason_min', { min: REASON_MIN })} maxLength={200} value={backdate}
            onChange={(event) => { reset(); setBackdate(event.currentTarget.value) }} data-test-subj="pomace-ddt-form-backdate" />
        )}
        <NativeSelect label={t('pomace.ddt.transport')} value={transport} onChange={(event) => { reset(); setTransport(event.currentTarget.value) }}
          data={TRANSPORTS.map((value) => ({ value, label: t(`pomace.ddt.transports.${value}`) }))} data-test-subj="pomace-ddt-form-transport" />
        {transport === 'carrier' && (
          <TextInput label={t('pomace.ddt.carrier')} required maxLength={120} value={carrier}
            onChange={(event) => { reset(); setCarrier(event.currentTarget.value) }} data-test-subj="pomace-ddt-form-carrier" />
        )}
        <TextInput type="number" min={1} step={1} label={t('pomace.ddt.packages')} description={t('pomace.optional')} value={packages}
          onChange={(event) => { reset(); setPackages(event.currentTarget.value) }} data-test-subj="pomace-ddt-form-packages" />
        <TextInput label={t('pomace.ddt.notes')} description={t('pomace.optional')} maxLength={1000} value={notes}
          onChange={(event) => { reset(); setNotes(event.currentTarget.value) }} data-test-subj="pomace-ddt-form-notes" />
        <Text size="xs" c="dimmed">{t('pomace.ddt.series_note')}</Text>
      </Stack>
    </FormPanel>
  )
}
