import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Button, Group, Modal, Stack, Text, Textarea } from '@mantine/core'
import OnlineOnly from '../../offline/OnlineOnly'
import { ErrorAlert } from '../../ui'
import { REASON_MAX, REASON_MIN, reasonState } from './sianApi'

// An action with its reason, as the quality's tabs still use it (the registry uses ReasonModal of
// src/ui): 10 to 300 characters, never personal data (the reason is in the audit). The
// extra fields of an action come as `children`; `valid` false keeps the button disabled.
// `onConfirm({ reason })` returns a Promise: its error (a message) shows here and the modal stays
// open; on success the caller closes it. A `danger` action starts with the focus on "Annulla".
export default function SianReasonModal({
  title, description, confirmText, danger = false, testSubj, onConfirm, onCancel, children, valid = true, reasonRequired = true,
}) {
  const { t } = useTranslation()
  const [reason, setReason] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const state = reasonState(reason)
  const reasonOk = reasonRequired ? state === 'ok' : (reason.trim() === '' || state === 'ok')
  const confirm = async () => {
    if (busy) return
    if (!reasonOk) {
      setError(t('sian.reason_invalid', { min: REASON_MIN, max: REASON_MAX }))
      return
    }
    setBusy(true)
    setError('')
    try {
      await onConfirm({ reason: reason.trim() })
    } catch (err) {
      setError(err?.message || String(err))
    } finally {
      setBusy(false)
    }
  }
  return (
    <Modal opened onClose={onCancel} title={title} attributes={{ content: { 'data-test-subj': `${testSubj}-modal` } }}>
      <Stack gap="sm">
        {description && <Text size="sm">{description}</Text>}
        {children}
        <Textarea
          label={t('sian.reason')}
          description={`${t('sian.reason_help', { min: REASON_MIN, max: REASON_MAX })} ${t('sian.no_personal_data')}`}
          autosize
          minRows={3}
          maxLength={REASON_MAX}
          value={reason}
          onChange={(event) => setReason(event.currentTarget.value)}
          error={Boolean(error) && !reasonOk}
          data-test-subj={`${testSubj}-reason`}
        />
        <ErrorAlert error={error} data-test-subj={`${testSubj}-error`} />
        <Group justify="flex-end" gap="sm">
          <Button variant="default" onClick={onCancel} data-autofocus={danger || undefined} data-test-subj={`${testSubj}-cancel`}>{t('sian.cancel')}</Button>
          <OnlineOnly>
            <Button color={danger ? 'red' : undefined} loading={busy} disabled={!valid || busy} onClick={confirm} data-test-subj={`${testSubj}-confirm`}>
              {confirmText}
            </Button>
          </OnlineOnly>
        </Group>
      </Stack>
    </Modal>
  )
}
