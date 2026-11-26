import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import {
  EuiButton,
  EuiButtonEmpty,
  EuiCallOut,
  EuiForm,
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
import { REASON_MAX, VOID_REASON_MIN, errorText } from './haccpApi'

// The void of an entry or a document with its reason (3 to 300 characters; the reason stays on the
// row, never in the audit). `onConfirm(reason)` returns a promise: its rejection is shown here and
// the modal stays open. Subjects `haccp-void-modal`, `haccp-void-reason`, `haccp-void-confirm`,
// `haccp-void-cancel`, `haccp-void-error`.
export default function VoidModal({ title, message, onConfirm, onClose }) {
  const { t } = useTranslation()
  const [reason, setReason] = useState('')
  const [submitted, setSubmitted] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const valid = reason.trim().length >= VOID_REASON_MIN && reason.trim().length <= REASON_MAX

  const confirm = async (event) => {
    event?.preventDefault?.()
    setSubmitted(true)
    if (!valid || busy) return
    setBusy(true)
    setError('')
    try {
      await onConfirm(reason.trim())
    } catch (failure) {
      setError(errorText(failure, 'haccp.void.failed'))
      setBusy(false)
    }
  }

  return (
    <EuiModal onClose={onClose} aria-labelledby="haccp-void-title" data-test-subj="haccp-void-modal">
      <EuiModalHeader>
        <EuiModalHeaderTitle id="haccp-void-title">{title}</EuiModalHeaderTitle>
      </EuiModalHeader>
      <EuiModalBody>
        {message && (
          <>
            <EuiText size="s"><p>{message}</p></EuiText>
            <EuiSpacer size="m" />
          </>
        )}
        <EuiForm component="form" id="haccp-void-form" onSubmit={confirm} noValidate>
          <EuiFormRow label={t('haccp.void.reason')} fullWidth isInvalid={submitted && !valid}
            error={submitted && !valid ? t('haccp.void.reason_length', { min: VOID_REASON_MIN, max: REASON_MAX }) : undefined}>
            <EuiTextArea fullWidth rows={3} maxLength={REASON_MAX} value={reason} isInvalid={submitted && !valid}
              onChange={(event) => setReason(event.target.value)} disabled={busy} data-test-subj="haccp-void-reason" />
          </EuiFormRow>
        </EuiForm>
        {error && (
          <>
            <EuiSpacer size="s" />
            <EuiCallOut size="s" color="danger" iconType="error" title={error} data-test-subj="haccp-void-error" />
          </>
        )}
      </EuiModalBody>
      <EuiModalFooter>
        <EuiButtonEmpty onClick={onClose} isDisabled={busy} data-test-subj="haccp-void-cancel">{t('haccp.cancel')}</EuiButtonEmpty>
        <OnlineOnly>
          <EuiButton type="submit" form="haccp-void-form" fill color="danger" isLoading={busy} data-test-subj="haccp-void-confirm">
            {t('haccp.void.confirm')}
          </EuiButton>
        </OnlineOnly>
      </EuiModalFooter>
    </EuiModal>
  )
}
