import { useRef } from 'react'
import { useTranslation } from 'react-i18next'
import { apiFetch } from '../../lib/api'
import { formatDateTime } from '../../lib/format'
import { ReasonModal } from '../../ui'
import { REASON_MAX, REASON_MIN, attemptKeys, ownerLabel, signedText, stockErrorText, tankLabel, warningText } from './stockFormat'

// The reversal of a wrong movement: the movement stays and one of the opposite direction is
// added. No undo: a reversal is not reversed (409 not_reversible).
// onDone(answer, warningsText) after the server accepted it. Subjects (built by ReasonModal):
// 'tanks-reverse-modal', 'tanks-reverse-summary', 'tanks-reverse-reason', 'tanks-reverse-confirm',
// 'tanks-reverse-error'.
export default function ReverseMovementModal({ movement, onCancel, onDone }) {
  const { t } = useTranslation()
  const keys = useRef(attemptKeys())

  const reverse = async (reason) => {
    const body = { reason }
    try {
      const answer = await apiFetch(`/tank-movements/${movement.id}/reverse/`, { method: 'POST', body, idempotencyKey: keys.current.keyFor(body) })
      keys.current.settle()
      onDone?.(answer, (answer?.warnings || []).map((warning) => warningText(t, warning)).join(' · '))
    } catch (failure) {
      keys.current.settle(failure)
      throw stockErrorText(t, failure, 'tanks.reverse_failed')
    }
  }

  const summary = t('tanks.reverse_summary', {
    kind: t(`stock.kinds.${movement.kind}`, { defaultValue: movement.kind }),
    kg: signedText(movement.signed_kg),
    tank: tankLabel(movement.storage_tank),
    owner: ownerLabel(movement.owner, t),
    date: formatDateTime(movement.moved_at, { dateStyle: 'short' }),
  })

  return (
    <ReasonModal
      title={t('tanks.reverse_title')}
      description={<span data-test-subj="tanks-reverse-summary">{summary}</span>}
      label={t('tanks.reverse_reason')}
      confirmLabel={t('tanks.reverse_confirm')}
      minLength={REASON_MIN}
      maxLength={REASON_MAX}
      testSubj="tanks-reverse"
      modalTestSubj="tanks-reverse-modal"
      onConfirm={reverse}
      onClose={onCancel}
    />
  )
}
