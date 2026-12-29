import { useState } from 'react'
import { Button, Group, Modal, Stack, Text, Textarea } from '@mantine/core'
import { useTranslation } from 'react-i18next'
import OnlineOnly from '../../offline/OnlineOnly'
import { DateField, ErrorAlert } from '../../ui'

// A confirmation with a free reason of at least `minLength` characters, and with `withDate` a date
// too, for the pages that still call it with this contract (by-products, pomace, e-invoices,
// reconciliation); new code uses ReasonModal of src/ui. `onConfirm({ reason, date })` returns a
// Promise: its error (a message) shows in the modal, which stays open; on success the caller
// closes it. Every use is a write: the confirmation is online only.
// Props: { title, description?, label, minLength, confirmText, danger?, withDate?, dateLabel?,
//          initialDate?, testSubj, onConfirm, onCancel }
export default function ReasonModal({
  title, description, label, minLength, confirmText, danger = false, withDate = false, dateLabel, initialDate = '',
  testSubj, onConfirm, onCancel,
}) {
  const { t } = useTranslation()
  const [reason, setReason] = useState('')
  const [date, setDate] = useState(initialDate)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const confirm = async () => {
    if (busy) return
    if (reason.trim().length < minLength || (withDate && !date)) {
      setError(t('credits.reason_short', { min: minLength }))
      return
    }
    setBusy(true)
    setError('')
    try {
      await onConfirm({ reason: reason.trim(), date })
    } catch (err) {
      setError(err?.message || String(err))
    } finally {
      setBusy(false)
    }
  }
  return (
    <Modal opened onClose={busy ? () => {} : onCancel} title={title} attributes={{ content: { 'data-test-subj': `${testSubj}-modal` } }}>
      <Stack gap="md">
        {description && <Text size="sm">{description}</Text>}
        {withDate && <DateField label={dateLabel} value={date} onChange={setDate} data-test-subj={`${testSubj}-date`} />}
        <Textarea
          label={label}
          description={`${t('credits.reason_min', { min: minLength })} ${t('credits.no_personal_data')}`}
          autosize
          minRows={3}
          maxLength={200}
          value={reason}
          onChange={(event) => setReason(event.currentTarget.value)}
          data-autofocus
          data-test-subj={`${testSubj}-reason`}
        />
        <ErrorAlert error={error} data-test-subj={`${testSubj}-error`} />
        <Group justify="flex-end" gap="sm">
          <Button variant="default" onClick={onCancel} disabled={busy} data-test-subj={`${testSubj}-cancel`}>{t('credits.cancel')}</Button>
          <OnlineOnly>
            <Button color={danger ? 'red' : undefined} loading={busy} onClick={confirm} data-test-subj={`${testSubj}-confirm`}>
              {confirmText}
            </Button>
          </OnlineOnly>
        </Group>
      </Stack>
    </Modal>
  )
}
