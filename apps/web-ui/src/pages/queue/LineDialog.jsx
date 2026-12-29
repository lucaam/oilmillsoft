import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Button, Group, Modal, Radio, Stack } from '@mantine/core'

// The line of a milling that starts, with more than one active line. "default" names none: the
// server then takes the line of the partita's booking slot, or leaves it empty.
//   onConfirm(<line id> | null)
export default function LineDialog({ ticket, lines, onConfirm, onClose }) {
  const { t } = useTranslation()
  const booked = Boolean(ticket.booking)
  const [choice, setChoice] = useState(booked ? 'default' : '')

  return (
    <Modal
      opened
      onClose={onClose}
      title={t('queue.board.line_title', { number: ticket.queue_number })}
      attributes={{ content: { 'data-test-subj': 'queue-line-dialog' } }}
    >
      <Stack gap="md">
        <Radio.Group label={t('queue.board.line_label')} name={`milling-line-${ticket.id}`} value={choice} onChange={setChoice}>
          <Stack gap="sm" mt="xs">
            {lines.map((line) => (
              <Radio
                key={line.id}
                value={String(line.id)}
                label={line.name && line.name !== line.code ? `${line.code} · ${line.name}` : line.code}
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
