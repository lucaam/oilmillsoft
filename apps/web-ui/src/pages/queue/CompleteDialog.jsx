import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Box, Button, Group, Modal, Stack, Text } from '@mantine/core'
import useLayoutMode from '../../hooks/useLayoutMode'
import { ErrorAlert } from '../../ui'
import { formatKg } from '../../lib/format'
import OilQuantityField from '../../features/oil/OilQuantityField'
import { readOilUnit } from '../../features/oil/oilSettings'
import MillingDestinationField from '../../features/stock/MillingDestinationField'
import { partitaOwnerText } from '../../features/purchases/purchasesModel'
import { decimalText, isDecimalText } from './queueModel'

const NO_DESTINATION = Object.freeze({ destination: null, tank_id: null })

// The recorded quantity in the unit it was measured in (a correction starts from it).
function recorded(batch) {
  if (batch?.oil_measured_unit === 'kg' && batch.oil_kg != null) return { value: String(batch.oil_kg), unit: 'kg' }
  if (batch?.oil_liters != null && Number(batch.oil_liters) > 0) return { value: String(batch.oil_liters), unit: 'l' }
  return { value: '', unit: readOilUnit() }
}

// "Completa": the partita, its oil and its destination in ONE set-status (one operation, one
// undo). `mode="edit"` ("Modifica litri") corrects the oil of a recorded batch. With a mouse the
// oil field takes the focus (the operator opened the dialog to type it); on a touch screen the
// title does, or the keyboard would open over the buttons. onSubmit(oil | null, destination);
// a refusal about the destination (`destinationError`) shows on that field.
export default function CompleteDialog({ mode = 'complete', ticket, user = null, busy = false, error = null, destinationError = null, onSubmit, onClose }) {
  const { t } = useTranslation()
  const { touch } = useLayoutMode()
  // a correction starts from the oil still waiting on this device, else from the recorded one
  const [oil, setOil] = useState(() => {
    if (mode !== 'edit') return { value: '', unit: readOilUnit() }
    if (ticket.pendingOil) return { value: String(ticket.pendingOil.value), unit: ticket.pendingOil.unit }
    return recorded(ticket.batch)
  })
  const [invalid, setInvalid] = useState(null)
  const [destination, setDestination] = useState(NO_DESTINATION)
  const edit = mode === 'edit'
  const number = ticket.queue_number != null ? ticket.queue_number : '—'

  const submit = (withOil = true) => {
    if (busy) return
    if (!withOil) {
      onSubmit?.(null, destination)
      return
    }
    const value = decimalText(oil.value)
    if (value === '') {
      setInvalid(t(oil.unit === 'kg' ? 'queue.board.oil_required_kg' : 'queue.board.oil_required'))
      return
    }
    if (!isDecimalText(value)) {
      setInvalid(t('queue.board.oil_invalid'))
      return
    }
    setInvalid(null)
    onSubmit?.({ value, unit: oil.unit }, destination)
  }

  return (
    <Modal
      opened
      onClose={onClose}
      title={t(edit ? 'queue.board.edit_oil_title' : 'queue.board.complete_title', { number })}
      size="lg"
      attributes={{
        content: { 'data-test-subj': edit ? 'queue-edit-oil-dialog' : 'queue-complete-dialog' },
        ...(touch ? { title: { tabIndex: -1, 'data-autofocus': true } } : {}),
      }}
    >
      <Stack gap="md">
        <Text size="sm" c="dimmed">{t('queue.board.complete_subtitle', { customer: partitaOwnerText(t, ticket), kg: formatKg(ticket.olives_kg) })}</Text>
        {/* the modal's focus trap starts on [data-autofocus]: the oil field (another area's) has no prop for it */}
        <Box ref={touch ? undefined : (node) => node?.querySelector('input')?.setAttribute('data-autofocus', 'true')}>
          <OilQuantityField
            ticket={ticket}
            batch={ticket.batch}
            value={oil.value}
            unit={oil.unit}
            onChange={(next) => {
              setOil(next)
              setInvalid(null)
            }}
            isInvalid={Boolean(invalid)}
            error={invalid}
            onSubmit={() => submit(true)}
          />
        </Box>
        {!edit && (
          <MillingDestinationField
            ticket={ticket}
            value={destination}
            onChange={(next) => setDestination({ ...NO_DESTINATION, ...next })}
            user={user}
            isInvalid={Boolean(destinationError)}
            error={destinationError}
          />
        )}
        <ErrorAlert error={error} data-test-subj="queue-dialog-error" />
        <Group justify="flex-end" gap="sm">
          {edit ? (
            <>
              <Button variant="default" data-test-subj="queue-batch-cancel" onClick={onClose} disabled={busy}>{t('common.cancel')}</Button>
              <Button variant="filled" data-test-subj="queue-batch-save" loading={busy} onClick={() => submit(true)}>{t('queue.board.save_oil')}</Button>
            </>
          ) : (
            <>
              <Button variant="default" data-test-subj="queue-complete-cancel" onClick={onClose} disabled={busy}>{t('common.cancel')}</Button>
              <Button variant="light" data-test-subj="queue-complete-skip" disabled={busy} onClick={() => submit(false)}>{t('queue.board.complete_skip')}</Button>
              <Button variant="filled" data-test-subj="queue-complete-submit" loading={busy} onClick={() => submit(true)}>{t('queue.board.complete_submit')}</Button>
            </>
          )}
        </Group>
      </Stack>
    </Modal>
  )
}
