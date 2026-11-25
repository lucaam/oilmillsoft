import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import {
  EuiButton,
  EuiButtonEmpty,
  EuiCallOut,
  EuiFieldText,
  EuiFormRow,
  EuiModal,
  EuiModalBody,
  EuiModalFooter,
  EuiModalHeader,
  EuiModalHeaderTitle,
  EuiSpacer,
  EuiText,
  EuiTextArea,
} from '@elastic/eui'
import { apiFetch } from '../../lib/api'
import { millToday } from '../../lib/format'
import OnlineOnly from '../../offline/OnlineOnly'
import { REASON_MAX, REASON_MIN, errorField, paths, reasonState, sianErrorText, useIdempotentSend } from './sianApi'

// "Registrata a mano" (§9.3 "Inserimento manuale"; the reconciliation's record_manual_sian): a
// registration already entered by hand on the SIAN portal, recorded on the same source key with
// its SIAN operation number, its date (not in the future) and a reason. The line becomes
// `accepted` with `manual_entry`. POST /sian/operations/manual/ (policy sian_confirm_roles,
// Idempotency-Key): 400 invalid_source_key, source_unknown, sian_number_required, invalid_date;
// 409 already_sent. `onDone(line)` after the 201.
// Props: { sourceKey, operationDate?, editableKey? (the key typed by hand), onDone, onCancel }
export default function SianManualModal({ sourceKey = '', operationDate = '', editableKey = false, onDone, onCancel }) {
  const { t } = useTranslation()
  const today = millToday()
  const [key, setKey] = useState(sourceKey)
  const [number, setNumber] = useState('')
  const [date, setDate] = useState(operationDate && operationDate <= today ? operationDate : today)
  const [reason, setReason] = useState('')
  const [error, setError] = useState('')
  const [field, setField] = useState(null)
  const [busy, setBusy] = useState(false)
  const sender = useIdempotentSend()
  const valid = key.trim() && number.trim() && number.trim().length <= 40 && date && date <= today && reasonState(reason) === 'ok'

  const save = async () => {
    if (busy || !valid) {
      if (!valid) setError(t('sian.manual.invalid', { min: REASON_MIN, max: REASON_MAX }))
      return
    }
    setBusy(true)
    setError('')
    setField(null)
    const body = { source_key: key.trim(), sian_operation_number: number.trim(), operation_date: date, reason: reason.trim() }
    try {
      const line = await sender.send(`manual:${body.source_key}:${body.sian_operation_number}:${date}`, (idempotencyKey) => apiFetch(paths.manual, {
        method: 'POST', body, idempotencyKey,
      }))
      onDone?.(line)
    } catch (err) {
      setField(errorField(err))
      setError(sianErrorText(err, 'sian.manual.failed'))
    } finally {
      setBusy(false)
    }
  }

  return (
    <EuiModal onClose={onCancel} data-test-subj="sian-manual-modal">
      <EuiModalHeader><EuiModalHeaderTitle>{t('sian.manual.title')}</EuiModalHeaderTitle></EuiModalHeader>
      <EuiModalBody>
        <EuiText size="s"><p>{t('sian.manual.description')}</p></EuiText>
        <EuiSpacer size="m" />
        <EuiFormRow fullWidth label={t('sian.manual.source_key')} helpText={t('sian.manual.source_key_help')} isInvalid={field === 'source_key'}>
          <EuiFieldText fullWidth value={key} readOnly={!editableKey} onChange={(event) => setKey(event.target.value)} data-test-subj="sian-manual-source-key" />
        </EuiFormRow>
        <EuiFormRow fullWidth label={t('sian.manual.number')} helpText={t('sian.manual.number_help')} isInvalid={field === 'sian_operation_number'}>
          <EuiFieldText fullWidth maxLength={40} value={number} onChange={(event) => setNumber(event.target.value)} data-test-subj="sian-manual-number" />
        </EuiFormRow>
        <EuiFormRow fullWidth label={t('sian.manual.date')} isInvalid={field === 'operation_date'}>
          <EuiFieldText fullWidth type="date" max={today} value={date} onChange={(event) => setDate(event.target.value)} data-test-subj="sian-manual-date" />
        </EuiFormRow>
        <EuiFormRow fullWidth label={t('sian.reason')} helpText={`${t('sian.reason_help', { min: REASON_MIN, max: REASON_MAX })} ${t('sian.no_personal_data')}`}>
          <EuiTextArea fullWidth rows={2} maxLength={REASON_MAX} value={reason} onChange={(event) => setReason(event.target.value)} data-test-subj="sian-manual-reason" />
        </EuiFormRow>
        {error && <EuiCallOut color="danger" size="s" iconType="error" title={error} data-test-subj="sian-manual-error" />}
      </EuiModalBody>
      <EuiModalFooter>
        <EuiButtonEmpty onClick={onCancel} data-test-subj="sian-manual-cancel">{t('sian.cancel')}</EuiButtonEmpty>
        <OnlineOnly>
          <EuiButton fill isLoading={busy} isDisabled={busy || !valid} onClick={save} data-test-subj="sian-manual-save">{t('sian.manual.save')}</EuiButton>
        </OnlineOnly>
      </EuiModalFooter>
    </EuiModal>
  )
}
