import { useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import {
  EuiButton,
  EuiButtonEmpty,
  EuiCallOut,
  EuiFieldNumber,
  EuiFieldText,
  EuiFilePicker,
  EuiFormRow,
  EuiModal,
  EuiModalBody,
  EuiModalFooter,
  EuiModalHeader,
  EuiModalHeaderTitle,
  EuiSelect,
  EuiSpacer,
  EuiText,
} from '@elastic/eui'
import { ApiError, apiFetch } from '../../lib/api'
import { formatKg, millToday } from '../../lib/format'
import OnlineOnly from '../../offline/OnlineOnly'
import { newIdempotencyKey } from '../credits/creditsApi'
import { OWN_SITE_DESTINATIONS, POMACE, REASON_MIN, TRANSPORTS, errorText, movementPath, parseKg, subtractKg, writeBody } from './pomaceApi'

// The small forms of the pomace tab (docs/specs/parere-ondata-g.md §2.2): the inventory
// (`pomace-inventory-*`: the book stock of the day from the server, the physical kg, the
// difference that becomes a G6 or a G7, the report in the protected archive), the pomace a
// customer takes away (`pomace-return-*`: a partita whose customer keeps the pomace), the opening
// balance (`pomace-opening-*`, stock.adjust) and the DDT of an exit (`pomace-ddt-form-*`: the same
// numbering of the year as the oil's; a G5 or G9 exit without a counterparty goes to the mill's own
// site, `pomace-ddt-form-to`). Each submits once (an Idempotency-Key kept for a retry of the same
// body) and closes only after the server answered `ok`.

function useSubmit(path, onSaved) {
  const keyRef = useRef(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const reset = () => { keyRef.current = null }
  const submit = async (body, fallbackKey) => {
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

function FormModal({ title, testSubj, busy, error, disabled, saveText, onSave, onClose, children }) {
  const { t } = useTranslation()
  return (
    <EuiModal onClose={onClose} data-test-subj={`${testSubj}-modal`}>
      <EuiModalHeader><EuiModalHeaderTitle>{title}</EuiModalHeaderTitle></EuiModalHeader>
      <EuiModalBody>
        {children}
        {error && (
          <>
            <EuiSpacer size="s" />
            <EuiCallOut color="danger" size="s" title={error} data-test-subj={`${testSubj}-error`} />
          </>
        )}
      </EuiModalBody>
      <EuiModalFooter>
        <EuiButtonEmpty onClick={onClose} data-test-subj={`${testSubj}-cancel`}>{t('pomace.cancel')}</EuiButtonEmpty>
        <OnlineOnly>
          <EuiButton fill isLoading={busy} isDisabled={disabled} onClick={onSave} data-test-subj={`${testSubj}-save`}>{saveText}</EuiButton>
        </OnlineOnly>
      </EuiModalFooter>
    </EuiModal>
  )
}

export function InventoryModal({ onClose, onSaved }) {
  const { t } = useTranslation()
  const [day, setDay] = useState(millToday())
  const [physical, setPhysical] = useState('')
  const [notes, setNotes] = useState('')
  const [file, setFile] = useState(null)
  const [book, setBook] = useState(null)
  const { busy, error, submit, reset } = useSubmit(POMACE.inventories, onSaved)
  const amount = parseKg(physical, { allowZero: true })

  useEffect(() => {
    let active = true
    setBook(null)
    apiFetch(`${POMACE.preview}?counted_on=${day}`).then((data) => { if (active) setBook(data.theoretical_kg) }).catch(() => {})
    return () => { active = false }
  }, [day])

  const difference = amount !== null && book !== null ? subtractKg(amount, book) : null
  const code = difference === null || Number(difference) === 0 ? null : (difference.startsWith('-') ? 'G6' : 'G7')
  const save = () => submit(writeBody({ counted_on: day, physical_kg: amount, notes: notes.trim() }, { report_file: file }), 'pomace.inventory.save_failed')
  return (
    <FormModal title={t('pomace.inventory.title')} testSubj="pomace-inventory" busy={busy} error={error} disabled={amount === null}
      saveText={t('pomace.inventory.save')} onSave={save} onClose={onClose}>
      <EuiFormRow label={t('pomace.inventory.date')}>
        <EuiFieldText type="date" value={day} max={millToday()} onChange={(event) => { reset(); setDay(event.target.value) }} data-test-subj="pomace-inventory-date" />
      </EuiFormRow>
      <EuiText size="s"><p data-test-subj="pomace-inventory-book">{t('pomace.inventory.book', { kg: book === null ? '…' : formatKg(book) })}</p></EuiText>
      <EuiFormRow label={t('pomace.inventory.physical')} isInvalid={physical !== '' && amount === null}>
        <EuiFieldText inputMode="decimal" append="kg" value={physical} onChange={(event) => { reset(); setPhysical(event.target.value) }}
          data-test-subj="pomace-inventory-physical" />
      </EuiFormRow>
      {difference !== null && (
        <EuiText size="s"><p data-test-subj="pomace-inventory-preview">
          {code ? t('pomace.inventory.preview', { kg: formatKg(difference.replace('-', '')), code }) : t('pomace.inventory.no_difference')}
        </p></EuiText>
      )}
      <EuiFormRow label={t('pomace.inventory.report')} helpText={t('pomace.optional')}>
        <EuiFilePicker accept="application/pdf,image/png,image/jpeg" initialPromptText={t('pomace.choose_file')}
          onChange={(files) => { reset(); setFile(files?.[0] ?? null) }} data-test-subj="pomace-inventory-report" />
      </EuiFormRow>
      <EuiFormRow label={t('pomace.inventory.notes')} helpText={`${t('pomace.optional')} ${t('credits.no_personal_data')}`}>
        <EuiFieldText maxLength={1000} value={notes} onChange={(event) => { reset(); setNotes(event.target.value) }} data-test-subj="pomace-inventory-notes" />
      </EuiFormRow>
    </FormModal>
  )
}

export function ReturnModal({ onClose, onSaved }) {
  const { t } = useTranslation()
  const [partite, setPartite] = useState(null)
  const [ticketId, setTicketId] = useState('')
  const [kg, setKg] = useState('')
  const { busy, error, submit, reset } = useSubmit(POMACE.returns, onSaved)
  const amount = parseKg(kg)

  useEffect(() => {
    apiFetch(`${POMACE.partite}?customer_keeps=true&page_size=100`).then((data) => {
      setPartite(data.results)
      if (data.results[0]) setTicketId(String(data.results[0].ticket_id))
    }).catch(() => setPartite([]))
  }, [])

  const selected = (partite || []).find((row) => String(row.ticket_id) === ticketId)
  return (
    <FormModal title={t('pomace.return.title')} testSubj="pomace-return" busy={busy} error={error} disabled={!amount || !ticketId}
      saveText={t('pomace.return.save')} onSave={() => submit({ ticket_id: Number(ticketId), kg: amount }, 'pomace.return.save_failed')} onClose={onClose}>
      {partite && !partite.length ? (
        <EuiCallOut size="s" title={t('pomace.return.none')} data-test-subj="pomace-return-none" />
      ) : (
        <EuiFormRow label={t('pomace.return.partita')} helpText={selected ? t('pomace.return.produced', { kg: formatKg(selected.production_kg), returned: formatKg(selected.returned_kg) }) : ''}>
          <EuiSelect options={(partite || []).map((row) => ({ value: String(row.ticket_id),
            text: `${t('pomace.partita', { number: row.queue_number })} · ${row.customer?.customer_number} ${row.customer?.full_name || ''}` }))}
          value={ticketId} onChange={(event) => { reset(); setTicketId(event.target.value) }} data-test-subj="pomace-return-partita" />
        </EuiFormRow>
      )}
      <EuiFormRow label={t('pomace.return.kg')} isInvalid={kg !== '' && !amount}>
        <EuiFieldText inputMode="decimal" append="kg" value={kg} onChange={(event) => { reset(); setKg(event.target.value) }} data-test-subj="pomace-return-kg" />
      </EuiFormRow>
      <EuiText size="xs" color="subdued"><p>{t('pomace.return.sian_note')}</p></EuiText>
    </FormModal>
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
    <FormModal title={t('pomace.opening.title')} testSubj="pomace-opening" busy={busy} error={error} disabled={!amount || short}
      saveText={t('pomace.opening.save')} onClose={onClose}
      onSave={() => submit({ kg: amount, reason: reason.trim(), ...(day !== millToday() ? { occurred_at: day } : {}) }, 'pomace.opening.save_failed')}>
      <EuiFormRow label={t('pomace.opening.kg')}>
        <EuiFieldText inputMode="decimal" append="kg" value={kg} onChange={(event) => { reset(); setKg(event.target.value) }} data-test-subj="pomace-opening-kg" />
      </EuiFormRow>
      <EuiFormRow label={t('pomace.opening.date')}>
        <EuiFieldText type="date" value={day} max={millToday()} onChange={(event) => { reset(); setDay(event.target.value) }} data-test-subj="pomace-opening-date" />
      </EuiFormRow>
      <EuiFormRow label={t('pomace.reason')} helpText={`${t('pomace.reason_min', { min: REASON_MIN })} ${t('credits.no_personal_data')}`}>
        <EuiFieldText maxLength={200} value={reason} onChange={(event) => { reset(); setReason(event.target.value) }} data-test-subj="pomace-opening-reason" />
      </EuiFormRow>
    </FormModal>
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
  const save = () => submit({
    ...(past ? { issued_on: day, backdate_reason: backdate.trim() } : {}), transport_by: transport,
    ...(transport === 'carrier' ? { carrier_name: carrier.trim() } : {}), ...(packages ? { packages_count: Number(packages) } : {}),
    ...(notes.trim() ? { notes: notes.trim() } : {}),
  }, 'pomace.ddt.save_failed')
  return (
    <FormModal title={t('pomace.ddt.title', { kg: formatKg(movement.kg) })} testSubj="pomace-ddt-form" busy={busy} error={error} disabled={invalid}
      saveText={t('pomace.ddt.save')} onSave={save} onClose={onClose}>
      {/* a G5 or G9 exit without a counterparty goes to the mill's own site (its data are the recipient) */}
      <EuiText size="s"><p data-test-subj="pomace-ddt-form-to">{!movement.counterparty && movement.kind === 'exit' && OWN_SITE_DESTINATIONS.includes(movement.destination)
        ? t('pomace.ddt.to_own_site')
        : t('pomace.ddt.to', { name: movement.counterparty?.full_name || movement.owner?.full_name || '—' })}</p></EuiText>
      <EuiFormRow label={t('pomace.ddt.date')}>
        <EuiFieldText type="date" value={day} max={millToday()} onChange={(event) => { reset(); setDay(event.target.value) }} data-test-subj="pomace-ddt-form-date" />
      </EuiFormRow>
      {past && (
        <EuiFormRow label={t('pomace.ddt.backdate')} helpText={t('pomace.reason_min', { min: REASON_MIN })}>
          <EuiFieldText value={backdate} maxLength={200} onChange={(event) => { reset(); setBackdate(event.target.value) }} data-test-subj="pomace-ddt-form-backdate" />
        </EuiFormRow>
      )}
      <EuiFormRow label={t('pomace.ddt.transport')}>
        <EuiSelect options={TRANSPORTS.map((value) => ({ value, text: t(`pomace.ddt.transports.${value}`) }))} value={transport}
          onChange={(event) => { reset(); setTransport(event.target.value) }} data-test-subj="pomace-ddt-form-transport" />
      </EuiFormRow>
      {transport === 'carrier' && (
        <EuiFormRow label={t('pomace.ddt.carrier')}>
          <EuiFieldText value={carrier} maxLength={120} onChange={(event) => { reset(); setCarrier(event.target.value) }} data-test-subj="pomace-ddt-form-carrier" />
        </EuiFormRow>
      )}
      <EuiFormRow label={t('pomace.ddt.packages')} helpText={t('pomace.optional')}>
        <EuiFieldNumber min={1} value={packages} onChange={(event) => { reset(); setPackages(event.target.value) }} data-test-subj="pomace-ddt-form-packages" />
      </EuiFormRow>
      <EuiFormRow label={t('pomace.ddt.notes')} helpText={t('pomace.optional')}>
        <EuiFieldText value={notes} maxLength={1000} onChange={(event) => { reset(); setNotes(event.target.value) }} data-test-subj="pomace-ddt-form-notes" />
      </EuiFormRow>
      <EuiText size="xs" color="subdued"><p>{t('pomace.ddt.series_note')}</p></EuiText>
    </FormModal>
  )
}
