import { useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import {
  EuiButton,
  EuiButtonEmpty,
  EuiCallOut,
  EuiFieldText,
  EuiFilePicker,
  EuiFlexGroup,
  EuiFlexItem,
  EuiFlyout,
  EuiFlyoutBody,
  EuiFlyoutFooter,
  EuiFlyoutHeader,
  EuiForm,
  EuiFormRow,
  EuiSelect,
  EuiSpacer,
  EuiText,
  EuiTitle,
} from '@elastic/eui'
import CustomerComboBox from '../../components/CustomerComboBox'
import { ApiError, apiFetch } from '../../lib/api'
import { millToday } from '../../lib/format'
import OnlineOnly from '../../offline/OnlineOnly'
import { newIdempotencyKey } from '../credits/creditsApi'
import { COUNTERPARTY_DESTINATIONS, DESTINATIONS, DESTINATION_CODES, POMACE, errorText, parseKg, writeBody } from './pomaceApi'

// A pomace exit (docs/specs/parere-ondata-g.md §2.2): the destination (`pomace-exit-destination`)
// gives the code of the mill's pomace (G3, G4, G5, G9; a waste has none: the administrator chooses
// it, Q-ICQRF-8), the kg (`pomace-exit-kg`), the counterparty for G3/G4 (`pomace-exit-counterparty`,
// a company with VAT number and SIAN subject code: 400 `counterparty_required`), the day, the
// carrier; a waste needs the EER code, the FIR number and the FIR file (`pomace-exit-eer`,
// `pomace-exit-fir-number`, `pomace-exit-fir-file`: 400 `fir_required`), sent as multipart. The
// answer may warn `pomace_theoretical_negative` (the register's check blocks the G3 until a G7).
// The SIAN draft is born on the server, never sent from here.
// Props: { summary, onClose, onSaved(movement) }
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
  const missing = !amount || (needsCounterparty && !counterparty) || (waste && (!/^\d{6}\*?$/.test(eer.trim()) || !firNumber.trim() || !firFile))
  const code = DESTINATION_CODES[destination]

  const changed = (setter) => (value) => {
    setter(value)
    keyRef.current = null
  }

  const save = async (event) => {
    event?.preventDefault?.()
    if (missing) return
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
    <EuiFlyout onClose={onClose} size="s" ownFocus data-test-subj="pomace-exit-flyout">
      <EuiFlyoutHeader hasBorder>
        <EuiTitle size="s"><h2>{t('pomace.exit.title')}</h2></EuiTitle>
      </EuiFlyoutHeader>
      <EuiFlyoutBody>
        <EuiForm component="form" id="pomace-exit-form" onSubmit={save}>
          <EuiFormRow label={t('pomace.exit.destination')} helpText={code ? t('pomace.exit.code', { code }) : t('pomace.exit.code_to_choose')} fullWidth>
            <EuiSelect fullWidth options={DESTINATIONS.map((value) => ({ value, text: t(`pomace.destinations.${value}`) }))} value={destination}
              onChange={(event) => changed(setDestination)(event.target.value)} data-test-subj="pomace-exit-destination" />
          </EuiFormRow>
          <EuiFormRow label={t('pomace.exit.kg')} isInvalid={kg !== '' && !amount} fullWidth>
            <EuiFieldText fullWidth inputMode="decimal" append="kg" value={kg} isInvalid={kg !== '' && !amount}
              onChange={(event) => changed(setKg)(event.target.value)} data-test-subj="pomace-exit-kg" />
          </EuiFormRow>
          <EuiFormRow label={t('pomace.exit.counterparty')} helpText={needsCounterparty ? t('pomace.exit.counterparty_required') : t('pomace.optional')} fullWidth>
            <CustomerComboBox value={counterparty} onChange={(value) => changed(setCounterparty)(value ? String(value) : '')}
              data-test-subj="pomace-exit-counterparty" />
          </EuiFormRow>
          <EuiFormRow label={t('pomace.exit.date')} fullWidth>
            <EuiFieldText type="date" value={day} max={millToday()} onChange={(event) => changed(setDay)(event.target.value)} data-test-subj="pomace-exit-date" />
          </EuiFormRow>
          <EuiFormRow label={t('pomace.exit.carrier')} helpText={t('pomace.optional')} fullWidth>
            <EuiFieldText fullWidth maxLength={200} value={carrier} onChange={(event) => changed(setCarrier)(event.target.value)} data-test-subj="pomace-exit-carrier" />
          </EuiFormRow>
          {waste && (
            <>
              <EuiSpacer size="s" />
              <EuiCallOut size="s" color="warning" iconType="warning" title={t('pomace.exit.waste_title')}>
                <p>{t('pomace.exit.waste_help')}</p>
              </EuiCallOut>
              <EuiSpacer size="s" />
              <EuiFlexGroup gutterSize="s">
                <EuiFlexItem>
                  <EuiFormRow label={t('pomace.exit.eer')} isInvalid={eer !== '' && !/^\d{6}\*?$/.test(eer.trim())}>
                    <EuiFieldText value={eer} maxLength={7} onChange={(event) => changed(setEer)(event.target.value)} data-test-subj="pomace-exit-eer" />
                  </EuiFormRow>
                </EuiFlexItem>
                <EuiFlexItem>
                  <EuiFormRow label={t('pomace.exit.fir_number')}>
                    <EuiFieldText value={firNumber} maxLength={40} onChange={(event) => changed(setFirNumber)(event.target.value)} data-test-subj="pomace-exit-fir-number" />
                  </EuiFormRow>
                </EuiFlexItem>
              </EuiFlexGroup>
              <EuiFormRow label={t('pomace.exit.fir_file')} fullWidth>
                <EuiFilePicker fullWidth accept="application/pdf,image/png,image/jpeg,application/xml" initialPromptText={t('pomace.choose_file')}
                  onChange={(files) => changed(setFirFile)(files?.[0] ?? null)} data-test-subj="pomace-exit-fir-file" />
              </EuiFormRow>
            </>
          )}
          <EuiFormRow label={t('pomace.exit.reason')} helpText={`${t('pomace.optional')} ${t('credits.no_personal_data')}`} fullWidth>
            <EuiFieldText fullWidth maxLength={200} value={reason} onChange={(event) => changed(setReason)(event.target.value)} data-test-subj="pomace-exit-reason" />
          </EuiFormRow>
          <EuiText size="xs" color="subdued"><p>{t('pomace.exit.sian_note')}</p></EuiText>
          {error && (
            <>
              <EuiSpacer size="s" />
              <EuiCallOut color="danger" size="s" title={error} data-test-subj="pomace-exit-error" />
            </>
          )}
        </EuiForm>
      </EuiFlyoutBody>
      <EuiFlyoutFooter>
        <EuiFlexGroup justifyContent="spaceBetween">
          <EuiFlexItem grow={false}>
            <EuiButtonEmpty onClick={onClose} data-test-subj="pomace-exit-cancel">{t('pomace.cancel')}</EuiButtonEmpty>
          </EuiFlexItem>
          <EuiFlexItem grow={false}>
            <OnlineOnly>
              <EuiButton fill type="submit" form="pomace-exit-form" isLoading={busy} isDisabled={missing} data-test-subj="pomace-exit-save">
                {t('pomace.exit.save')}
              </EuiButton>
            </OnlineOnly>
          </EuiFlexItem>
        </EuiFlexGroup>
      </EuiFlyoutFooter>
    </EuiFlyout>
  )
}
