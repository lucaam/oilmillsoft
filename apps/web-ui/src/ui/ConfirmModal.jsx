import { useState } from 'react'
import { Button, Group, Modal, Stack, Text } from '@mantine/core'
import { useTranslation } from 'react-i18next'
import OnlineOnly from '../offline/OnlineOnly'
import ErrorAlert from './ErrorAlert'
import useReturnFocus from './useReturnFocus'

// "Are you sure?" before an action that is hard to undo. `onConfirm` may return a promise: the
// modal waits for it, and on a refusal shows the error and stays open. A dangerous action opens
// with the focus on Cancel, the safe choice.
export default function ConfirmModal({
  opened = true,
  title,
  children,
  confirmLabel,
  cancelLabel,
  danger = false,
  onlineOnly = false,
  onConfirm,
  onClose,
  'data-test-subj': testSubj = 'confirm-modal',
}) {
  const { t } = useTranslation()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState(null)
  const panel = useReturnFocus(opened)

  const confirm = async () => {
    setBusy(true)
    setError(null)
    try {
      await onConfirm()
    } catch (failure) {
      setError(failure)
    } finally {
      setBusy(false)
    }
  }

  const confirmButton = (
    <Button variant="filled" color={danger ? 'red' : undefined} loading={busy} onClick={confirm} data-test-subj="confirmModalConfirmButton">
      {confirmLabel ?? t('common.confirm')}
    </Button>
  )

  return (
    <Modal ref={panel} opened={opened} onClose={busy ? () => {} : onClose} title={title} attributes={{ content: { 'data-test-subj': testSubj } }}>
      <Stack gap="md">
        {typeof children === 'string' ? <Text size="sm">{children}</Text> : children}
        <ErrorAlert error={error} data-test-subj={`${testSubj}-error`} />
        <Group justify="flex-end" gap="sm">
          <Button variant="default" onClick={onClose} disabled={busy} data-autofocus={danger || undefined} data-test-subj="confirmModalCancelButton">
            {cancelLabel ?? t('common.cancel')}
          </Button>
          {onlineOnly ? <OnlineOnly>{confirmButton}</OnlineOnly> : confirmButton}
        </Group>
      </Stack>
    </Modal>
  )
}
