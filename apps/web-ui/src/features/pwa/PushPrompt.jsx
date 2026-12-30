import { useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Button, Dialog, Group, Stack, Text } from '@mantine/core'
import { can } from '../../capabilities'
import { ErrorAlert, notify } from '../../ui'
import usePushDevice, { usePushErrorText } from './usePushDevice'

// Once per device, whoever signs in: a mark without personal data.
export const PUSH_PROMPT_STORAGE_KEY = 'oilmill-push-prompt'
export const PUSH_PROMPT_DELAY_MS = 2000

function wasAnswered() {
  try {
    return window.localStorage.getItem(PUSH_PROMPT_STORAGE_KEY) === 'answered'
  } catch {
    return true // no storage: never ask at every start
  }
}

function markAnswered() {
  try {
    window.localStorage.setItem(PUSH_PROMPT_STORAGE_KEY, 'answered')
  } catch {
    // not remembered: the settings still have the card
  }
}

// Shortly after the login, while this device can receive pushes and has never been asked.
export default function PushPrompt({ user }) {
  const { t } = useTranslation()
  const errorText = usePushErrorText()
  const [eligible] = useState(() => !wasAnswered())
  const candidate = eligible && can(user, 'notifications.push') && !user?.session_unverified
  const [due, setDue] = useState(false)
  const [answered, setAnswered] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState(null)
  const push = usePushDevice({ active: candidate })

  useEffect(() => {
    if (!candidate) return undefined
    const timer = setTimeout(() => setDue(true), PUSH_PROMPT_DELAY_MS)
    return () => clearTimeout(timer)
  }, [candidate])

  const askable = push.status === 'ready' && push.support.supported && push.permission === 'default' && !push.subscription
  const opened = candidate && due && !answered && (askable || busy || Boolean(error))

  const finish = () => {
    markAnswered()
    setAnswered(true)
  }

  const enable = async () => {
    setBusy(true)
    setError(null)
    try {
      const { subscription } = await push.enable()
      if (subscription) notify.success(t('pwa.push.enabled'))
      finish()
    } catch (failure) {
      markAnswered()
      setError(failure)
    } finally {
      setBusy(false)
    }
  }

  return (
    <Dialog opened={opened} withCloseButton={false} position={{ bottom: 20, right: 20 }} data-test-subj="pwa-push-prompt">
      <Stack gap="xs">
        <Text fw={600} size="sm">{t('pwa.prompt.title')}</Text>
        <Text size="sm" c="dimmed">{t('pwa.prompt.text')}</Text>
        <ErrorAlert error={error && errorText(error)} fallback={t('pwa.push.errors.failed')} data-test-subj="pwa-push-prompt-error" />
        <Group gap="xs" justify="flex-end">
          <Button size="xs" variant="subtle" color="gray" onClick={finish} disabled={busy} data-test-subj="pwa-push-prompt-dismiss">{t('pwa.prompt.dismiss')}</Button>
          {!error && <Button variant="filled" size="xs" onClick={enable} loading={busy} data-test-subj="pwa-push-prompt-enable">{t('pwa.prompt.enable')}</Button>}
        </Group>
      </Stack>
    </Dialog>
  )
}
