import { useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { FileInput, Group, NativeSelect, Stack, Text, TextInput } from '@mantine/core'
import { ApiError, apiFetch } from '../../lib/api'
import { millToday } from '../../lib/format'
import { CustomerPicker, DateField, DecimalInput, Notice } from '../../ui'
import FormPanel from '../byproducts/FormPanel'
import { newIdempotencyKey } from '../credits/creditsApi'
import { COUNTERPARTY_DESTINATIONS, DESTINATIONS, DESTINATION_CODES, POMACE, errorText, parseKg, writeBody } from './pomaceApi'

const EER = /^\d{6}\*?$/

// A pomace exit: the destination gives the SIAN code of the mill's pomace (a waste has none: the
// administrator chooses it), the kg, the counterparty where the code needs one, the day, the
// carrier; a waste needs the EER code, the FIR number and the FIR file, sent as multipart. The
// SIAN draft is born on the server, never sent from here.
export default function PomaceExitFlyout({ onClose, onSaved }) {
  const { t } = useTranslation()
  const [destination, setDestination] = useState('pomace_plant')
  const [kg, setKg] = useState('')
  const [counterparty, setCounterparty] = useState('')
  const [day, setDay] = useState(millToday())
  const [carrier, setCarrier] = useState('')
  const [reason, setReason] = useState('')
  const [eer, setEer] = useState('')
  const [firNumber, setFirNumber] = useState('')
  const [firFile, setFirFile] = useState(null)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const keyRef = useRef(null)
  const amount = parseKg(kg)
  const waste = destination === 'waste'
  const needsCounterparty = COUNTERPARTY_DESTINATIONS.includes(destination)
  const missing = !amount || (needsCounterparty && !counterparty) || (waste && (!EER.test(eer.trim()) || !firNumber.trim() || !firFile))
  const code = DESTINATION_CODES[destination]

  const changed = (setter) => (value) => {
    setter(value)
    keyRef.current = null
  }

  const save = async () => {
    if (missing || busy) return
    const fields = {
      destination, kg: amount, ...(counterparty ? { counterparty_id: Number(counterparty) } : {}),
      ...(day !== millToday() ? { occurred_at: day } : {}), ...(carrier.trim() ? { carrier_text: carrier.trim() } : {}),
      ...(reason.trim() ? { reason: reason.trim() } : {}),
      ...(waste ? { eer_code: eer.trim(), fir_number: firNumber.trim() } : {}),
    }
    keyRef.current = keyRef.current ?? newIdempotencyKey()
    setBusy(true)
    setError('')
    try {
      const movement = await apiFetch(POMACE.exits, { method: 'POST', body: writeBody(fields, waste ? { fir_file: firFile } : {}), idempotencyKey: keyRef.current })
      keyRef.current = null
      onSaved?.(movement)
    } catch (err) {
      if (err instanceof ApiError) keyRef.current = null
      setError(errorText(err, 'pomace.exit.save_failed'))
    } finally {
      setBusy(false)
    }
  }

  return (
    <FormPanel title={t('pomace.exit.title')} testSubj="pomace-exit" panelTestSubj="pomace-exit-flyout" busy={busy} disabled={missing} error={error}
      saveLabel={t('pomace.exit.save')} onSave={save} onClose={onClose}>
      <Stack gap="sm">
        <NativeSelect label={t('pomace.exit.destination')} description={code ? t('pomace.exit.code', { code }) : t('pomace.exit.code_to_choose')}
          value={destination} onChange={(event) => changed(setDestination)(event.currentTarget.value)}
          data={DESTINATIONS.map((value) => ({ value, label: t(`pomace.destinations.${value}`) }))} data-test-subj="pomace-exit-destination" />
        <DecimalInput label={t('pomace.exit.kg')} required unit="kg" value={kg} error={kg !== '' && !amount} onChange={changed(setKg)} data-test-subj="pomace-exit-kg" />
        <CustomerPicker label={t('pomace.exit.counterparty')} required={needsCounterparty}
          description={needsCounterparty ? t('pomace.exit.counterparty_required') : t('pomace.optional')} value={counterparty}
          onChange={(value) => changed(setCounterparty)(value ? String(value) : '')} wrapperProps={{ 'data-test-subj': 'pomace-exit-counterparty' }} />
        <DateField label={t('pomace.exit.date')} value={day} max={millToday()} onChange={changed(setDay)} data-test-subj="pomace-exit-date" />
        <TextInput label={t('pomace.exit.carrier')} description={t('pomace.optional')} maxLength={200} value={carrier}
          onChange={(event) => changed(setCarrier)(event.currentTarget.value)} data-test-subj="pomace-exit-carrier" />
        {waste && (
          <>
            <Notice title={t('pomace.exit.waste_title')}>{t('pomace.exit.waste_help')}</Notice>
            <Group grow align="flex-start" gap="sm">
              <TextInput label={t('pomace.exit.eer')} required maxLength={7} value={eer} error={eer !== '' && !EER.test(eer.trim())}
                onChange={(event) => changed(setEer)(event.currentTarget.value)} data-test-subj="pomace-exit-eer" />
              <TextInput label={t('pomace.exit.fir_number')} required maxLength={40} value={firNumber}
                onChange={(event) => changed(setFirNumber)(event.currentTarget.value)} data-test-subj="pomace-exit-fir-number" />
            </Group>
            <FileInput label={t('pomace.exit.fir_file')} required placeholder={t('pomace.choose_file')} accept="application/pdf,image/png,image/jpeg,application/xml"
              clearable value={firFile} onChange={(file) => changed(setFirFile)(file ?? null)} fileInputProps={{ 'data-test-subj': 'pomace-exit-fir-file' }} />
          </>
        )}
        <TextInput label={t('pomace.exit.reason')} description={`${t('pomace.optional')} ${t('credits.no_personal_data')}`} maxLength={200} value={reason}
          onChange={(event) => changed(setReason)(event.currentTarget.value)} data-test-subj="pomace-exit-reason" />
        <Text size="xs" c="dimmed">{t('pomace.exit.sian_note')}</Text>
      </Stack>
    </FormPanel>
  )
}
