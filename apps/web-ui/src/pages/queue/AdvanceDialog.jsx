import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import {
  EuiButton,
  EuiButtonEmpty,
  EuiCallOut,
  EuiModal,
  EuiModalBody,
  EuiModalFooter,
  EuiModalHeader,
  EuiModalHeaderTitle,
  EuiSpacer,
  EuiText,
} from '@elastic/eui'
import useLayoutMode, { TOUCH_TARGET } from '../../hooks/useLayoutMode'
import OilQuantityField from '../../features/oil/OilQuantityField'
import { readOilUnit } from '../../features/oil/oilSettings'
import { decimalText, isDecimalText } from './queueModel'

const who = (ticket) => `#${ticket.queue_number} (${ticket.customer?.customer_number || '—'})`

// "Avanza…" (`queue-advance-dialog`), online only: what it will do, read when it opened
// ("Completa #11 (C0004) e avvia #12 (C0003)"), with the oil of the partita it completes
// (optional). The preview is the server's state (operations of this device still waiting are
// not in it, `operationsWaiting` says so). The request always carries `expected_completed_id`
// (null when nothing should complete): if another device advanced meanwhile the server
// answers 409 and completes nothing else. Without the capacity (insights unavailable) the
// dialog says that queued partite start "up to the capacity", never only one.
export default function AdvanceDialog({ preview, operationsWaiting = false, busy = false, error = null, onConfirm, onClose }) {
  const { t } = useTranslation()
  const { touch } = useLayoutMode()
  const [oil, setOil] = useState({ value: '', unit: readOilUnit() })
  const [invalid, setInvalid] = useState(null)
  const target = touch ? TOUCH_TARGET : undefined
  const { completed, started, startsUnknown = false } = preview
  const nothing = !completed && started.length === 0 && !startsUnknown

  let summary
  if (nothing) summary = t('queue.board.advance_nothing')
  else if (startsUnknown && completed) summary = t('queue.board.advance_complete_capacity_unknown', { completed: who(completed) })
  else if (startsUnknown) summary = t('queue.board.advance_start_capacity_unknown')
  else if (completed && started.length > 0) summary = t('queue.board.advance_both', { completed: who(completed), started: started.map(who).join(', ') })
  else if (completed) summary = t('queue.board.advance_complete_only', { completed: who(completed) })
  else summary = t('queue.board.advance_start_only', { started: started.map(who).join(', ') })

  const confirm = () => {
    if (busy || nothing) return
    const value = decimalText(oil.value)
    if (completed && value !== '' && !isDecimalText(value)) {
      setInvalid(t('queue.board.oil_invalid'))
      return
    }
    onConfirm?.(completed && value !== '' ? { value, unit: oil.unit } : null)
  }

  return (
    <EuiModal onClose={onClose} data-test-subj="queue-advance-dialog" css={{ maxWidth: 560 }}>
      <EuiModalHeader>
        <EuiModalHeaderTitle>{t('queue.board.advance_title')}</EuiModalHeaderTitle>
      </EuiModalHeader>
      <EuiModalBody>
        <EuiText size="s"><p data-test-subj="queue-advance-preview">{summary}</p></EuiText>
        {operationsWaiting && (
          <>
            <EuiSpacer size="s" />
            <EuiCallOut size="s" color="warning" iconType="clock" title={t('queue.board.advance_operations_waiting')} data-test-subj="queue-advance-waiting" />
          </>
        )}
        {completed && (
          <>
            <EuiSpacer size="s" />
            <OilQuantityField
              ticket={completed}
              batch={completed.batch}
              value={oil.value}
              unit={oil.unit}
              onChange={(next) => {
                setOil(next)
                setInvalid(null)
              }}
              isInvalid={Boolean(invalid)}
              error={invalid}
            />
          </>
        )}
        {error && (
          <>
            <EuiSpacer size="s" />
            <EuiCallOut size="s" color="danger" iconType="error" title={error} data-test-subj="queue-advance-error" />
          </>
        )}
      </EuiModalBody>
      <EuiModalFooter>
        <EuiButtonEmpty data-test-subj="queue-advance-cancel" onClick={onClose} isDisabled={busy} css={target}>{t('common.cancel')}</EuiButtonEmpty>
        <EuiButton fill iconType="play" data-test-subj="queue-advance-confirm" isLoading={busy} isDisabled={nothing} onClick={confirm} css={target}>
          {t('queue.board.advance_confirm')}
        </EuiButton>
      </EuiModalFooter>
    </EuiModal>
  )
}
