import { useState } from 'react'
import { Button, Group, Modal, Stack, Text, Textarea } from '@mantine/core'
import { useTranslation } from 'react-i18next'
import useLayoutMode from '../hooks/useLayoutMode'
import OnlineOnly from '../offline/OnlineOnly'
import ErrorAlert from './ErrorAlert'
import useReturnFocus from './useReturnFocus'

// A confirmation that needs a written reason (voids, cancellations, reversals). The reason is
// trimmed and between `minLength` and `maxLength` characters. Extra fields (a date) go in
// `children`, above the reason; `canConfirm` adds their own validity. `children` may be a
// function of { submitted }, so an extra field shows its own error after a confirm attempt.
// `onConfirm(reason)` returns a promise: a refusal shows in the modal, which stays open.
// With a mouse the reason takes the focus; on a touch screen the title does, or the keyboard
// would open over the buttons.
// Subjects: <testSubj>-modal, -reason, -confirm, -cancel, -error.
export default function ReasonModal({
  opened = true,
  title,
  description,
  label,
  confirmLabel,
  danger = true,
  minLength = 10,
  maxLength = 200,
  canConfirm = true,
  children,
  onConfirm,
  onClose,
  testSubj,
  modalTestSubj = `${testSubj}-modal`,
}) {
  const { t } = useTranslation()
  const { touch } = useLayoutMode()
  const [reason, setReason] = useState('')
  const [submitted, setSubmitted] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState(null)
  const panel = useReturnFocus(opened)
  const trimmed = reason.trim()
  const valid = trimmed.length >= minLength && trimmed.length <= maxLength

  const submit = async (event) => {
    event.preventDefault()
    setSubmitted(true)
    if (!valid || !canConfirm || busy) return
    setBusy(true)
    setError(null)
    try {
      await onConfirm(trimmed)
    } catch (failure) {
      setError(failure)
    } finally {
      setBusy(false)
    }
  }

  return (
    <Modal
      ref={panel}
      opened={opened}
      onClose={busy ? () => {} : onClose}
      title={title}
      attributes={{ content: { 'data-test-subj': modalTestSubj }, ...(touch ? { title: { tabIndex: -1, 'data-autofocus': true } } : {}) }}
    >
      <form onSubmit={submit} noValidate>
        <Stack gap="md">
          {description && <Text size="sm">{description}</Text>}
          {typeof children === 'function' ? children({ submitted }) : children}
          <Textarea
            label={label ?? t('ui.reason')}
            description={t('ui.reason_help', { min: minLength, max: maxLength })}
            autosize
            minRows={2}
            maxLength={maxLength}
            value={reason}
            onChange={(event) => setReason(event.currentTarget.value)}
            error={submitted && !valid ? t('ui.reason_length', { min: minLength, max: maxLength }) : null}
            disabled={busy}
            data-autofocus={touch ? undefined : true}
            data-test-subj={`${testSubj}-reason`}
          />
          <ErrorAlert error={error} data-test-subj={`${testSubj}-error`} />
          <Group justify="flex-end" gap="sm">
            <Button variant="default" onClick={onClose} disabled={busy} data-test-subj={`${testSubj}-cancel`}>{t('common.cancel')}</Button>
            <OnlineOnly>
              <Button variant="filled" type="submit" color={danger ? 'red' : undefined} loading={busy} data-test-subj={`${testSubj}-confirm`}>
                {confirmLabel ?? t('common.confirm')}
              </Button>
            </OnlineOnly>
          </Group>
        </Stack>
      </form>
    </Modal>
  )
}
