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
  EuiText,
  EuiTextArea,
} from '@elastic/eui'
import OnlineOnly from '../../offline/OnlineOnly'
import { REASON_MAX, REASON_MIN, reasonState } from './sianApi'

// A SIAN action with its reason (withdraw a confirmation, discard a draft, a revision, the
// rebuild): 10 to 300 characters, never personal data (§1.4: the reason is in the audit). The
// extra fields of an action come as `children`; `valid` false keeps the button disabled.
// `onConfirm({ reason })` returns a Promise: its error (a message) shows here and the modal stays
// open; on success the caller closes it. A `danger` action starts with the focus on "Annulla".
// Props: { title, description?, confirmText, danger?, testSubj, onConfirm, onCancel, children?,
//          valid?, reasonRequired? (default true) }
export default function SianReasonModal({
  title, description, confirmText, danger = false, testSubj, onConfirm, onCancel, children, valid = true, reasonRequired = true,
}) {
  const { t } = useTranslation()
  const [reason, setReason] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const state = reasonState(reason)
  const reasonOk = reasonRequired ? state === 'ok' : (reason.trim() === '' || state === 'ok')
  const confirm = async () => {
    if (busy) return
    if (!reasonOk) {
      setError(t('sian.reason_invalid', { min: REASON_MIN, max: REASON_MAX }))
      return
    }
    setBusy(true)
    setError('')
    try {
      await onConfirm({ reason: reason.trim() })
    } catch (err) {
      setError(err?.message || String(err))
    } finally {
      setBusy(false)
    }
  }
  return (
    <EuiModal onClose={onCancel} initialFocus={danger ? `[data-test-subj="${testSubj}-cancel"]` : undefined} data-test-subj={`${testSubj}-modal`}>
      <EuiModalHeader><EuiModalHeaderTitle>{title}</EuiModalHeaderTitle></EuiModalHeader>
      <EuiModalBody>
        {description && <EuiText size="s"><p>{description}</p></EuiText>}
        {children && (
          <>
            <EuiSpacer size="s" />
            {children}
          </>
        )}
        <EuiSpacer size="s" />
        <EuiFormRow
          fullWidth
          label={t('sian.reason')}
          helpText={`${t('sian.reason_help', { min: REASON_MIN, max: REASON_MAX })} ${t('sian.no_personal_data')}`}
          isInvalid={Boolean(error) && !reasonOk}
        >
          <EuiTextArea fullWidth rows={3} maxLength={REASON_MAX} value={reason} onChange={(event) => setReason(event.target.value)}
            isInvalid={Boolean(error) && !reasonOk} data-test-subj={`${testSubj}-reason`} />
        </EuiFormRow>
        {error && <EuiCallOut color="danger" size="s" iconType="error" title={error} data-test-subj={`${testSubj}-error`} />}
      </EuiModalBody>
      <EuiModalFooter>
        <EuiButtonEmpty onClick={onCancel} data-test-subj={`${testSubj}-cancel`}>{t('sian.cancel')}</EuiButtonEmpty>
        <OnlineOnly>
          <EuiButton fill color={danger ? 'danger' : 'primary'} isLoading={busy} isDisabled={!valid || busy} onClick={confirm} data-test-subj={`${testSubj}-confirm`}>
            {confirmText}
          </EuiButton>
        </OnlineOnly>
      </EuiModalFooter>
    </EuiModal>
  )
}
