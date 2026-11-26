import { useRef, useState } from 'react'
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
import useLayoutMode, { TOUCH_TARGET } from '../../hooks/useLayoutMode'
import OnlineOnly from '../../offline/OnlineOnly'
import { REASON_MAX, REASON_MIN, warningText } from './purchasesApi'

// The shared pieces of the own account's tabs: the modal of an action with a reason (voids,
// revocations, confirmations: `<testSubj>-modal`, `-reason`, `-confirm`, `-cancel`; a destructive
// one opens with the focus on "Annulla", so Enter or a stray tap keeps the data; no autoFocus on
// the text, so no keyboard opens on a tablet), the list of the warnings of an answer, and the
// confirmation of the warnings a 409 confirmation_required asks (with its reason).

// onConfirm(reason) returns a Promise: its error (a message) shows in the modal, which stays
// open; on success the caller closes it. `children`: more fields above the reason.
export function ReasonModal({
  title, description, minLength = REASON_MIN, confirmText, danger = false, testSubj, onConfirm, onCancel, children, extraValid = true,
}) {
  const { t } = useTranslation()
  const { touch } = useLayoutMode()
  const target = touch ? TOUCH_TARGET : undefined
  const [reason, setReason] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const busyRef = useRef(false)
  const length = reason.trim().length
  const short = length < minLength || length > REASON_MAX

  const confirm = async () => {
    if (busyRef.current) return
    if (short || !extraValid) {
      setError(t('purchases.common.reason_short', { min: minLength, max: REASON_MAX }))
      return
    }
    busyRef.current = true
    setBusy(true)
    setError('')
    try {
      await onConfirm(reason.trim())
    } catch (failure) {
      setError(failure?.message || String(failure))
    } finally {
      busyRef.current = false
      setBusy(false)
    }
  }

  return (
    <EuiModal onClose={onCancel} data-test-subj={`${testSubj}-modal`} initialFocus={danger ? `[data-test-subj="${testSubj}-cancel"]` : undefined}>
      <EuiModalHeader><EuiModalHeaderTitle>{title}</EuiModalHeaderTitle></EuiModalHeader>
      <EuiModalBody>
        {description && <EuiText size="s"><p>{description}</p></EuiText>}
        {children}
        <EuiSpacer size="s" />
        <EuiFormRow fullWidth label={t('purchases.common.reason')}
          helpText={t('purchases.common.reason_help', { min: minLength, max: REASON_MAX })}>
          <EuiTextArea fullWidth rows={3} maxLength={REASON_MAX} value={reason} onChange={(event) => setReason(event.target.value)}
            data-test-subj={`${testSubj}-reason`} />
        </EuiFormRow>
        {error && <EuiCallOut color="danger" size="s" iconType="error" title={error} data-test-subj={`${testSubj}-error`} />}
      </EuiModalBody>
      <EuiModalFooter>
        <EuiButtonEmpty onClick={onCancel} isDisabled={busy} css={target} data-test-subj={`${testSubj}-cancel`}>{t('purchases.common.cancel')}</EuiButtonEmpty>
        <OnlineOnly>
          <EuiButton fill color={danger ? 'danger' : 'primary'} isLoading={busy} onClick={confirm} css={target} data-test-subj={`${testSubj}-confirm`}>
            {confirmText}
          </EuiButton>
        </OnlineOnly>
      </EuiModalFooter>
    </EuiModal>
  )
}

// The warnings of an answer (`<testSubj>`, a row `<testSubj>-<code>` each): a warning callout when
// one of them is not only informative.
export function WarningsCallout({ warnings, title, testSubj }) {
  const { t } = useTranslation()
  const list = (warnings || []).filter((warning) => warning?.code)
  if (list.length === 0) return null
  const serious = list.some((warning) => warning.severity && warning.severity !== 'info')
  return (
    <EuiCallOut size="s" color={serious ? 'warning' : 'primary'} iconType={serious ? 'warning' : 'iInCircle'}
      title={title ?? t('purchases.common.warnings')} data-test-subj={testSubj}>
      <ul>
        {list.map((warning, index) => (
          <li key={`${warning.code}-${index}`} data-test-subj={`${testSubj}-${warning.code}`}>{warningText(warning)}</li>
        ))}
      </ul>
    </EuiCallOut>
  )
}

// The warnings a write asks to confirm (409 confirmation_required {warnings}) and the reason of the
// confirmation (`<testSubj>`, `<testSubj>-reason`): the form sends them again with `acknowledge`.
export function ConfirmWarnings({ warnings, reason, onReason, testSubj, disabled = false }) {
  const { t } = useTranslation()
  if (!warnings?.length) return null
  return (
    <>
      <EuiSpacer size="s" />
      <EuiCallOut size="s" color="warning" iconType="warning" title={t('purchases.common.confirm_title')} data-test-subj={testSubj}>
        <ul>
          {warnings.map((warning, index) => (
            <li key={`${warning.code}-${index}`} data-test-subj={`${testSubj}-${warning.code}`}>{warningText(warning)}</li>
          ))}
        </ul>
        <EuiFormRow fullWidth label={t('purchases.common.confirm_reason')} helpText={t('purchases.common.reason_help', { min: REASON_MIN, max: REASON_MAX })}>
          <EuiTextArea fullWidth rows={2} maxLength={REASON_MAX} value={reason} disabled={disabled} onChange={(event) => onReason(event.target.value)}
            data-test-subj={`${testSubj}-reason`} />
        </EuiFormRow>
      </EuiCallOut>
    </>
  )
}

export const reasonOk = (reason, min = REASON_MIN) => {
  const length = String(reason ?? '').trim().length
  return length >= min && length <= REASON_MAX
}
