import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Button, Group, Modal, Radio, Stack } from '@mantine/core'
import { keepsBookingLine, lineLabel } from './queueModel'

// The line of a milling that starts, with more than one active line. "default" names none: the
// server then takes the line of the partita's booking slot while it is active, or leaves it empty.
// A partita booked on a line switched off since is asked as one without a booking, with nothing chosen.
//   onConfirm(<line id> | null)
export default function LineDialog({ ticket, lines, onConfirm, onClose }) {
  const { t } = useTranslation()
  const booked = keepsBookingLine(ticket, lines)
  const bookingOff = Boolean(ticket.booking) && !booked
  const [choice, setChoice] = useState(booked ? 'default' : '')

  return (
    <Modal
      opened
      onClose={onClose}
      title={t('queue.board.line_title', { number: ticket.queue_number })}
      attributes={{ content: { 'data-test-subj': 'queue-line-dialog' } }}
    >
      <Stack gap="md">
        <Radio.Group
          label={t('queue.board.line_label')}
          description={bookingOff ? t('queue.board.line_booking_off') : undefined}
          descriptionProps={{ 'data-test-subj': 'queue-line-booking-off' }}
          name={`milling-line-${ticket.id}`}
          value={choice}
          onChange={setChoice}
        >
          <Stack gap="sm" mt="xs">
            {lines.map((line) => (
              <Radio
                key={line.id}
                value={String(line.id)}
                label={lineLabel(line)}
                wrapperProps={{ 'data-test-subj': `queue-line-option-${line.id}` }}
              />
            ))}
            <Radio
              value="default"
              label={t(booked ? 'queue.board.line_booking' : 'queue.board.line_none')}
              wrapperProps={{ 'data-test-subj': 'queue-line-option-default' }}
            />
          </Stack>
        </Radio.Group>
        <Group justify="flex-end" gap="sm">
          <Button variant="default" onClick={onClose} data-autofocus data-test-subj="queue-line-cancel">{t('common.cancel')}</Button>
          <Button
            variant="filled"
            disabled={!choice}
            onClick={() => onConfirm(choice === 'default' ? null : Number(choice))}
            data-test-subj="queue-line-confirm"
          >
            {t('queue.board.start')}
          </Button>
        </Group>
      </Stack>
    </Modal>
  )
}
