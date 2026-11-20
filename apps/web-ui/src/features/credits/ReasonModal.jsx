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
import OnlineOnly from '../../offline/OnlineOnly'

// A confirmation with a free reason (voids, closing a reconciliation item, an agreed due date):
// the reason has at least `minLength` characters and never personal data. With `withDate` it
// asks a date too. `onConfirm({ reason, date })` returns a Promise: its error (a message) shows
// in the modal, which stays open; on success the caller closes it.
// Props: { title, description?, label, minLength, confirmText, danger?, withDate?, dateLabel?,
//          initialDate?, testSubj, onConfirm, onCancel }
export default function ReasonModal({
  title, description, label, minLength, confirmText, danger = false, withDate = false, dateLabel, initialDate = '',
  testSubj, onConfirm, onCancel,
}) {
  const { t } = useTranslation()
  const [reason, setReason] = useState('')
  const [date, setDate] = useState(initialDate)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const short = reason.trim().length < minLength
  const confirm = async () => {
    if (short || (withDate && !date)) {
      setError(t('credits.reason_short', { min: minLength }))
      return
    }
    setBusy(true)
    setError('')
    try {
      await onConfirm({ reason: reason.trim(), date })
    } catch (err) {
      setError(err?.message || String(err))
    } finally {
      setBusy(false)
    }
  }
  return (
    <EuiModal onClose={onCancel} data-test-subj={`${testSubj}-modal`}>
      <EuiModalHeader><EuiModalHeaderTitle>{title}</EuiModalHeaderTitle></EuiModalHeader>
      <EuiModalBody>
        {description && <EuiText size="s"><p>{description}</p></EuiText>}
        <EuiSpacer size="s" />
        {withDate && (
          <EuiFormRow label={dateLabel}>
            <EuiFieldText type="date" value={date} onChange={(event) => setDate(event.target.value)} data-test-subj={`${testSubj}-date`} />
          </EuiFormRow>
        )}
        <EuiFormRow label={label} helpText={`${t('credits.reason_min', { min: minLength })} ${t('credits.no_personal_data')}`}>
          <EuiTextArea rows={3} maxLength={200} value={reason} onChange={(event) => setReason(event.target.value)} data-test-subj={`${testSubj}-reason`} />
        </EuiFormRow>
        {error && <EuiCallOut color="danger" size="s" title={error} data-test-subj={`${testSubj}-error`} />}
      </EuiModalBody>
      <EuiModalFooter>
        <EuiButtonEmpty onClick={onCancel} data-test-subj={`${testSubj}-cancel`}>{t('credits.cancel')}</EuiButtonEmpty>
        {/* every use is a write (voids, agreed due dates, closings): online only */}
        <OnlineOnly>
          <EuiButton fill color={danger ? 'danger' : 'primary'} isLoading={busy} onClick={confirm} data-test-subj={`${testSubj}-confirm`}>
            {confirmText}
          </EuiButton>
        </OnlineOnly>
      </EuiModalFooter>
    </EuiModal>
  )
}
