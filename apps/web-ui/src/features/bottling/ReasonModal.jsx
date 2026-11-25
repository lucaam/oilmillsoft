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
import useLayoutMode, { TOUCH_TARGET } from '../../hooks/useLayoutMode'
import OnlineOnly from '../../offline/OnlineOnly'
import { REASON_MAX, REASON_MIN, reasonValid } from './bottlingModel'

// A confirmation with a reason (10 to 200 characters, never personal data): cancelling a
// request, reversing a TL, voiding a DDT. `onConfirm(reason)` returns a promise; its rejection
// is shown here (`error`: the text the caller gives back) and the modal stays open.
// Subjects `<subject>-modal`, `<subject>-reason`, `<subject>-confirm`, `<subject>-cancel`.
export default function ReasonModal({ subject, title, message, confirmText, danger = true, onConfirm, onClose }) {
  const { t } = useTranslation()
  const { touch } = useLayoutMode()
  const target = touch ? TOUCH_TARGET : undefined
  const [reason, setReason] = useState('')
  const [submitted, setSubmitted] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState(null)
  const valid = reasonValid(reason)

  const confirm = async (event) => {
    event?.preventDefault?.()
    setSubmitted(true)
    if (!valid || busy) return
    setBusy(true)
    setError(null)
    try {
      await onConfirm(reason.trim())
    } catch (failure) {
      setError(typeof failure === 'string' ? failure : failure?.message || t('bottling.request_failed'))
      setBusy(false)
    }
  }

  return (
    <EuiModal onClose={onClose} aria-labelledby={`${subject}-title`} data-test-subj={`${subject}-modal`}>
      <EuiModalHeader>
        <EuiModalHeaderTitle id={`${subject}-title`}>{title}</EuiModalHeaderTitle>
      </EuiModalHeader>
      <EuiModalBody>
        {message && (
          <>
            <EuiText size="s"><p>{message}</p></EuiText>
            <EuiSpacer size="m" />
          </>
        )}
        <EuiForm component="form" id={`${subject}-form`} onSubmit={confirm} noValidate>
          <EuiFormRow
            label={t('bottling.reason.label')}
            fullWidth
            isInvalid={submitted && !valid}
            error={submitted && !valid ? t('bottling.reason.length', { min: REASON_MIN, max: REASON_MAX }) : undefined}
            helpText={t('bottling.reason.help')}
          >
            <EuiTextArea fullWidth rows={3} maxLength={REASON_MAX} value={reason} isInvalid={submitted && !valid}
              onChange={(event) => setReason(event.target.value)} disabled={busy} data-test-subj={`${subject}-reason`} />
          </EuiFormRow>
        </EuiForm>
        {error && (
          <>
            <EuiSpacer size="s" />
            <EuiCallOut size="s" color="danger" iconType="error" title={error} data-test-subj={`${subject}-error`} />
          </>
        )}
      </EuiModalBody>
      <EuiModalFooter>
        <EuiButtonEmpty onClick={onClose} isDisabled={busy} css={target} data-test-subj={`${subject}-cancel`}>{t('bottling.close')}</EuiButtonEmpty>
        <OnlineOnly>
          <EuiButton type="submit" form={`${subject}-form`} fill color={danger ? 'danger' : 'primary'} isLoading={busy} css={target}
            data-test-subj={`${subject}-confirm`}>
            {confirmText}
          </EuiButton>
        </OnlineOnly>
      </EuiModalFooter>
    </EuiModal>
  )
}
