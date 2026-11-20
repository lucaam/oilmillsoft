import { useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { EuiCallOut, EuiConfirmModal, EuiFormRow, EuiSpacer, EuiText, EuiTextArea } from '@elastic/eui'
import { apiFetch } from '../../lib/api'
import { formatDateTime } from '../../lib/format'
import { REASON_MAX, REASON_MIN, attemptKeys, ownerLabel, reasonValid, signedText, stockErrorText, tankLabel, warningText } from './stockFormat'

// The reversal of a wrong movement (§4.3 "Storno"): a confirmation with the reason (10 to 200
// characters, `tanks-reverse-reason`), the focus on "Annulla". POST
// /tank-movements/{id}/reverse/ with an Idempotency-Key; the movement stays, a `reversal` with
// the opposite direction is added. No undo: a reversal is not reversed (409 not_reversible).
// onDone(answer) after the server accepted it.
export default function ReverseMovementModal({ movement, onCancel, onDone }) {
  const { t } = useTranslation()
  const [reason, setReason] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState(null)
  const [touched, setTouched] = useState(false)
  const busyRef = useRef(false)
  const keys = useRef(attemptKeys())
  const valid = reasonValid(reason)

  const reverse = async () => {
    setTouched(true)
    if (busyRef.current || !valid) return
    busyRef.current = true
    setBusy(true)
    setError(null)
    const body = { reason: reason.trim() }
    try {
      const answer = await apiFetch(`/tank-movements/${movement.id}/reverse/`, { method: 'POST', body, idempotencyKey: keys.current.keyFor(body) })
      keys.current.settle()
      onDone?.(answer, (answer?.warnings || []).map((warning) => warningText(t, warning)).join(' · '))
    } catch (failure) {
      keys.current.settle(failure)
      setError({ code: failure?.code || 'request', message: stockErrorText(t, failure, 'tanks.reverse_failed') })
    } finally {
      busyRef.current = false
      setBusy(false)
    }
  }

  return (
    <EuiConfirmModal
      title={t('tanks.reverse_title')}
      onCancel={onCancel}
      onConfirm={reverse}
      cancelButtonText={t('stock.cancel')}
      confirmButtonText={t('tanks.reverse')}
      buttonColor="danger"
      defaultFocusedButton="cancel"
      isLoading={busy}
      confirmButtonDisabled={busy}
      data-test-subj="tanks-reverse-modal"
    >
      <EuiText size="s">
        <p data-test-subj="tanks-reverse-summary">
          {t('tanks.reverse_summary', {
            kind: t(`stock.kinds.${movement.kind}`, { defaultValue: movement.kind }),
            kg: signedText(movement.signed_kg),
            tank: tankLabel(movement.storage_tank),
            owner: ownerLabel(movement.owner, t),
            date: formatDateTime(movement.moved_at, { dateStyle: 'short' }),
          })}
        </p>
      </EuiText>
      <EuiSpacer size="s" />
      <EuiFormRow
        label={t('tanks.reverse_reason')}
        fullWidth
        isInvalid={touched && !valid}
        error={touched && !valid ? t('stock.form.reason_length', { min: REASON_MIN, max: REASON_MAX }) : undefined}
        helpText={t('stock.no_personal_data')}
      >
        <EuiTextArea
          fullWidth
          rows={3}
          maxLength={REASON_MAX}
          value={reason}
          isInvalid={touched && !valid}
          onChange={(event) => {
            setReason(event.target.value)
            setError(null)
          }}
          disabled={busy}
          data-test-subj="tanks-reverse-reason"
        />
      </EuiFormRow>
      {error && (
        <>
          <EuiSpacer size="s" />
          <EuiCallOut size="s" color="danger" iconType="error" title={error.message} data-test-subj="tanks-reverse-error" data-code={error.code} />
        </>
      )}
    </EuiConfirmModal>
  )
}
