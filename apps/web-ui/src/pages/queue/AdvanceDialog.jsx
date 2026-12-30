import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Button, Group, List, Modal, Radio, Stack, Text } from '@mantine/core'
import { IconClock, IconPlayerPlay } from '@tabler/icons-react'
import { ErrorAlert, Notice } from '../../ui'
import { errorCodeMessage } from '../../lib/api'
import { warningText } from '../../features/stock/stockFormat'
import OilQuantityField from '../../features/oil/OilQuantityField'
import { yieldWarningText } from '../../features/oil/oilYield'
import { readOilUnit } from '../../features/oil/oilSettings'
import MillingDestinationField from '../../features/stock/MillingDestinationField'
import { partitaOwnerText } from '../../features/purchases/purchasesModel'
import { decimalText, isDecimalText, lineLabel } from './queueModel'

const NO_REFUSED_LINES = new Set()

const NO_DESTINATION = Object.freeze({ destination: null, tank_id: null })
// "#11 (C0004)", "#12 (Conto proprio)" for an own partita
const whoOf = (t) => (ticket) => `#${ticket.queue_number} (${partitaOwnerText(t, ticket)})`
const MODAL = (subj) => ({ content: { 'data-test-subj': subj } })

// "Avanza…", online only: what it will do, as the server's state said when it opened
// ("Completa #11 (C0004) e avvia #12 (C0003)"), with the oil and the destination of the partita it
// completes. The request names the partita it expects to complete, so a device that advanced
// meanwhile gets a 409 and nothing else completes. Without the capacity it says the queued
// partite start "up to the capacity", never only one. With `result` (partite the compliance guard
// left queued) it shows what was done and why, with only "Chiudi". With more than one active
// line it asks the line, where it decides one: the server keeps a booked partita on its booking's
// line, puts the first other one on the line the completed milling frees (unless a booked one took
// it), the chosen one on the rest and on a completed milling without a line.
//   onConfirm(oil | null, destination, line id | null)
export default function AdvanceDialog({
  preview,
  lines = [],
  user = null,
  operationsWaiting = false,
  busy = false,
  error = null,
  destinationError = null,
  lineError = null,
  refusedLines = NO_REFUSED_LINES,
  onLineChange,
  result = null,
  onConfirm,
  onClose,
}) {
  const { t, i18n } = useTranslation()
  const who = whoOf(t)
  const [oil, setOil] = useState({ value: '', unit: readOilUnit() })
  const [invalid, setInvalid] = useState(null)
  const [destination, setDestination] = useState(NO_DESTINATION)
  const [line, setLine] = useState('')
  const { completed, started, startsUnknown = false } = preview
  const nothing = !completed && started.length === 0 && !startsUnknown
  const freed = completed?.batch?.line ?? null
  // a booked partita keeps its booking's line while that line is active (one switched off since mills
  // as without a booking); without the line or the active lines it is taken as kept. The freed line
  // goes to the first without a booking line, unless a booked one before it is on that line
  const activeLines = new Set(lines.map((item) => item.id))
  const keepsBookingLine = (ticket) => Boolean(ticket.booking)
    && (ticket.booking.line_id == null || lines.length === 0 || activeLines.has(ticket.booking.line_id))
  const unbooked = started.filter((ticket) => !keepsBookingLine(ticket))
  const takesFreed = freed && unbooked.length > 0 && !keepsBookingLine(started[0]) ? 1 : 0
  // with a line freed and a booked partita among those starting, the server may skip one the
  // preview counts (a compliance guard) and a later partita would take the chosen line: ask
  const bookedWithFreed = Boolean(freed) && started.some(keepsBookingLine)
  const asksLine = lines.length > 1 && ((completed && !freed) || startsUnknown || unbooked.length > takesFreed || bookedWithFreed)
  let lineHelp
  if (freed) lineHelp = t('queue.board.advance_line_freed', { line: freed.code })
  else if (completed && !startsUnknown && unbooked.length === 0) lineHelp = t('queue.board.advance_line_completed')
  // a line the server refused stays in sight, disabled: the choice goes with it
  const chosen = line === 'default' || lines.some((item) => String(item.id) === line && !refusedLines.has(item.id)) ? line : ''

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
    if (asksLine && !chosen) return
    onConfirm?.(completed && value !== '' ? { value, unit: oil.unit } : null, completed ? destination : NO_DESTINATION,
      asksLine && chosen !== 'default' ? Number(chosen) : null)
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
      <Modal opened onClose={onClose} title={t('queue.board.advance_title')} size="lg" attributes={MODAL('queue-advance-dialog')}>
        <Stack gap="md">
          <Text size="sm" data-test-subj="queue-advance-result">{done}</Text>
          {(result.skipped || []).length > 0 && (
            <Notice tone="warning" title={t('stock.advance.skipped_title')} data-test-subj="queue-advance-skipped">
              <List size="sm">
                {result.skipped.map((item) => (
                  <List.Item key={item.ticket_id} data-test-subj={`queue-advance-skipped-${item.ticket_id}`}>
                    {t('stock.advance.skipped_row', { ticket: label(item.ticket_id), reason: reason(item.code) })}
                  </List.Item>
                ))}
              </List>
            </Notice>
          )}
          {(result.warnings || []).length > 0 && (
            <Notice tone="info" title={t('stock.advance.warnings_title')} data-test-subj="queue-advance-warnings">
              <List size="sm">
                {result.warnings.map((item, index) => (
                  <List.Item key={`${item.ticket_id}-${item.code}-${index}`} data-test-subj={`queue-advance-warning-${item.ticket_id}-${item.code}`}>
                    {t('stock.advance.skipped_row', { ticket: label(item.ticket_id), reason: yieldWarningText(t, item) ?? warningText(t, item) })}
                  </List.Item>
                ))}
              </List>
            </Notice>
          )}
          <Group justify="flex-end">
            <Button onClick={onClose} data-test-subj="queue-advance-close">{t('stock.advance.close')}</Button>
          </Group>
        </Stack>
      </Modal>
    )
  }

  return (
    <Modal opened onClose={onClose} title={t('queue.board.advance_title')} size="lg" attributes={MODAL('queue-advance-dialog')}>
      <Stack gap="md">
        <Text size="sm" data-test-subj="queue-advance-preview">{summary}</Text>
        {operationsWaiting && (
          <Notice tone="warning" icon={<IconClock size={18} />} title={t('queue.board.advance_operations_waiting')} data-test-subj="queue-advance-waiting" />
        )}
        {completed && (
          <>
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
        {asksLine && (
          <Radio.Group
            label={t('queue.board.line_label')}
            description={lineHelp}
            name="advance-line"
            value={chosen}
            onChange={(value) => {
              setLine(value)
              onLineChange?.()
            }}
            error={lineError}
            data-test-subj="queue-advance-line"
          >
            <Stack gap="sm" mt="xs">
              {lines.map((item) => (
                <Radio key={item.id} value={String(item.id)} label={lineLabel(item)} disabled={refusedLines.has(item.id)} wrapperProps={{ 'data-test-subj': `queue-advance-line-option-${item.id}` }} />
              ))}
              <Radio value="default" label={t('queue.board.advance_line_default')} wrapperProps={{ 'data-test-subj': 'queue-advance-line-option-default' }} />
            </Stack>
          </Radio.Group>
        )}
        <ErrorAlert error={error} data-test-subj="queue-advance-error" />
        <Group justify="flex-end" gap="sm">
          <Button variant="default" data-test-subj="queue-advance-cancel" onClick={onClose} disabled={busy}>{t('common.cancel')}</Button>
          <Button variant="filled" leftSection={<IconPlayerPlay size={18} />} data-test-subj="queue-advance-confirm" loading={busy} disabled={nothing || (asksLine && !chosen)} onClick={confirm}>
            {t('queue.board.advance_confirm')}
          </Button>
        </Group>
      </Stack>
    </Modal>
  )
}
