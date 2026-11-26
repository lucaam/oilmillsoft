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
import { errorCodeMessage } from '../../lib/api'
import { warningText } from '../../features/stock/stockFormat'
import OilQuantityField from '../../features/oil/OilQuantityField'
import { readOilUnit } from '../../features/oil/oilSettings'
// ADM-2 slot (amministrazione-sian-pacchetti.md §4.5): the destination of the partita this
// advance completes, sent in the same advance-queue body as its oil (null fields left out)
import MillingDestinationField from '../../features/stock/MillingDestinationField'
import { partitaOwnerText } from '../../features/purchases/purchasesModel'
import { decimalText, isDecimalText } from './queueModel'

const NO_DESTINATION = Object.freeze({ destination: null, tank_id: null })
// "#11 (C0004)", "#12 (Conto proprio)" for an own partita (WH-P: no customer)
const whoOf = (t) => (ticket) => `#${ticket.queue_number} (${partitaOwnerText(t, ticket)})`

// "Avanza…" (`queue-advance-dialog`), online only: what it will do, read when it opened
// ("Completa #11 (C0004) e avvia #12 (C0003)"), with the oil and the destination of the partita
// it completes (optional). The preview is the server's state (operations of this device still
// waiting are not in it, `operationsWaiting` says so). The request always carries
// `expected_completed_id` (null when nothing should complete): if another device advanced
// meanwhile the server answers 409 and completes nothing else. Without the capacity (insights
// unavailable) the dialog says that queued partite start "up to the capacity", never only one.
// onConfirm(oil | null, destination): `destinationError` is a refusal about the destination,
// shown on its field. With `result` (an answer whose `skipped` is not empty: partite the
// compliance guard left queued) the dialog shows what was done and why those did not start
// (`queue-advance-skipped`), the warnings of the answer (`queue-advance-warnings`: the stock's
// on the completed milling, the guard's on a start), with only "Chiudi".
export default function AdvanceDialog({
  preview,
  user = null,
  operationsWaiting = false,
  busy = false,
  error = null,
  destinationError = null,
  result = null,
  onConfirm,
  onClose,
}) {
  const { t, i18n } = useTranslation()
  const { touch } = useLayoutMode()
  const who = whoOf(t)
  const [oil, setOil] = useState({ value: '', unit: readOilUnit() })
  const [invalid, setInvalid] = useState(null)
  const [destination, setDestination] = useState(NO_DESTINATION)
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
    onConfirm?.(completed && value !== '' ? { value, unit: oil.unit } : null, completed ? destination : NO_DESTINATION)
  }

  if (result) {
    const known = [completed, ...started].filter(Boolean)
    const label = (ticketId) => {
      const ticket = known.find((item) => item.id === ticketId)
      return ticket ? who(ticket) : t('stock.advance.unknown_ticket', { id: ticketId })
    }
    const reason = (code) => {
      if (code && i18n.exists(`compliance.errors.${code}`)) return t(`compliance.errors.${code}`)
      return errorCodeMessage(code) ?? code ?? '—'
    }
    const startedNumbers = (result.started_queue_numbers || []).map((value) => `#${value}`).join(', ')
    let done
    if (result.completed_id && startedNumbers) done = t('stock.advance.done_both', { completed: `#${result.completed_queue_number}`, started: startedNumbers })
    else if (result.completed_id) done = t('stock.advance.done_completed', { completed: `#${result.completed_queue_number}` })
    else if (startedNumbers) done = t('stock.advance.done_started', { started: startedNumbers })
    else done = t('stock.advance.done_none')
    return (
      <EuiModal onClose={onClose} data-test-subj="queue-advance-dialog" css={{ maxWidth: 560 }}>
        <EuiModalHeader>
          <EuiModalHeaderTitle>{t('queue.board.advance_title')}</EuiModalHeaderTitle>
        </EuiModalHeader>
        <EuiModalBody>
          <EuiText size="s"><p data-test-subj="queue-advance-result">{done}</p></EuiText>
          {(result.skipped || []).length > 0 && (
            <>
              <EuiSpacer size="s" />
              <EuiCallOut size="s" color="warning" iconType="warning" title={t('stock.advance.skipped_title')} data-test-subj="queue-advance-skipped">
                <ul>
                  {result.skipped.map((item) => (
                    <li key={item.ticket_id} data-test-subj={`queue-advance-skipped-${item.ticket_id}`}>
                      {t('stock.advance.skipped_row', { ticket: label(item.ticket_id), reason: reason(item.code) })}
                    </li>
                  ))}
                </ul>
              </EuiCallOut>
            </>
          )}
          {(result.warnings || []).length > 0 && (
            <>
              <EuiSpacer size="s" />
              <EuiCallOut size="s" color="primary" iconType="iInCircle" title={t('stock.advance.warnings_title')} data-test-subj="queue-advance-warnings">
                <ul>
                  {result.warnings.map((item, index) => (
                    <li key={`${item.ticket_id}-${item.code}-${index}`} data-test-subj={`queue-advance-warning-${item.ticket_id}-${item.code}`}>
                      {t('stock.advance.skipped_row', { ticket: label(item.ticket_id), reason: warningText(t, item) })}
                    </li>
                  ))}
                </ul>
              </EuiCallOut>
            </>
          )}
        </EuiModalBody>
        <EuiModalFooter>
          <EuiButton fill onClick={onClose} css={target} data-test-subj="queue-advance-close">{t('stock.advance.close')}</EuiButton>
        </EuiModalFooter>
      </EuiModal>
    )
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
            <MillingDestinationField
              ticket={completed}
              value={destination}
              onChange={(next) => setDestination({ ...NO_DESTINATION, ...next })}
              user={user}
              isInvalid={Boolean(destinationError)}
              error={destinationError}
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
