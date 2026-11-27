import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import {
  EuiButton,
  EuiButtonEmpty,
  EuiCallOut,
  EuiFormRow,
  EuiModal,
  EuiModalBody,
  EuiModalFooter,
  EuiModalHeader,
  EuiModalHeaderTitle,
  EuiSpacer,
  EuiTextArea,
} from '@elastic/eui'
import OnlineOnly from '../../offline/OnlineOnly'
import { REASON_MAX, cooperativeErrorText, reasonValid } from './cooperativeModel'

const VOID_REASON_MIN = 3

// A void with its reason (3-200 characters): a share movement, an unpaid advance, a draft. The
// request is the caller's (`onConfirm(reason)`, a promise); a refusal stays in the modal.
// Contract: { title, testSubj, onConfirm, onClose }.
export default function ReasonModal({ title, testSubj, onConfirm, onClose }) {
  const { t } = useTranslation()
  const [reason, setReason] = useState('')
  const [error, setError] = useState('')
  const [saving, setSaving] = useState(false)
  const valid = reasonValid(reason, VOID_REASON_MIN)

  const confirm = async () => {
    if (!valid) return
    setSaving(true)
    setError('')
    try {
      await onConfirm(reason.trim())
    } catch (failure) {
      setError(cooperativeErrorText(t, failure, 'cooperative.request_failed'))
      setSaving(false)
    }
  }

  return (
    <EuiModal onClose={onClose} data-test-subj={testSubj}>
      <EuiModalHeader><EuiModalHeaderTitle>{title}</EuiModalHeaderTitle></EuiModalHeader>
      <EuiModalBody>
        <EuiFormRow label={t('cooperative.confirm.reason')} helpText={t('cooperative.confirm.reason_help', { min: VOID_REASON_MIN, max: REASON_MAX })}>
          <EuiTextArea rows={2} value={reason} onChange={(event) => setReason(event.target.value)} data-test-subj={`${testSubj}-reason`} />
        </EuiFormRow>
        {error && <><EuiSpacer size="m" /><EuiCallOut color="danger" iconType="error" title={error} data-test-subj={`${testSubj}-error`} /></>}
      </EuiModalBody>
      <EuiModalFooter>
        <EuiButtonEmpty onClick={onClose} data-test-subj={`${testSubj}-cancel`}>{t('cooperative.cancel')}</EuiButtonEmpty>
        <OnlineOnly>
          <EuiButton fill color="danger" onClick={confirm} isLoading={saving} isDisabled={!valid} data-test-subj={`${testSubj}-confirm`}>
            {t('cooperative.void')}
          </EuiButton>
        </OnlineOnly>
      </EuiModalFooter>
    </EuiModal>
  )
}
