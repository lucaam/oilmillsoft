import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Button, Group, Loader, Paper, Stack, Text } from '@mantine/core'
import { ErrorAlert, notify } from '../../ui'
import usePushDevice, { usePushErrorText } from './usePushDevice'

// "Notifiche su questo dispositivo": the state of this browser's subscription and its actions.
export default function PushDeviceCard() {
  const { t } = useTranslation()
  const errorText = usePushErrorText()
  const push = usePushDevice()
  const [busy, setBusy] = useState(null)
  const [error, setError] = useState(null)

  const run = (action, work) => async () => {
    setBusy(action)
    setError(null)
    try {
      await work()
    } catch (failure) {
      setError(failure)
    } finally {
      setBusy(null)
    }
  }

  const enable = run('enable', async () => {
    const { permission, subscription } = await push.enable()
    if (subscription) notify.success(t('pwa.push.enabled'))
    // 'denied' shows in the status line
    else if (permission === 'default') setError(t('pwa.push.permission_not_granted'))
  })
  const disable = run('disable', async () => {
    await push.disable()
    notify.success(t('pwa.push.disabled'))
  })
  const test = async () => {
    setBusy('test')
    try {
      const { sent = 0 } = (await push.test()) ?? {}
      if (sent > 0) notify.success(t('pwa.push.test_sent'))
      else notify.warning(t('pwa.push.test_not_sent'))
    } catch (failure) {
      notify.error(errorText(failure), t('pwa.push.errors.failed'))
    } finally {
      setBusy(null)
    }
  }

  let state = 'loading'
  let status = t('pwa.push.loading')
  if (push.status === 'ready') {
    state = push.support.supported ? (push.subscription ? 'on' : 'off') : push.support.reason
    status = t(`pwa.push.status.${state}`)
  }

  return (
    <Paper withBorder p="sm" data-test-subj="pwa-push-card">
      <Stack gap="xs">
        <Text fw={600} size="sm">{t('pwa.push.title')}</Text>
        {push.status === 'error' ? (
          <ErrorAlert error={push.error} fallback={t('pwa.push.errors.failed')} onRetry={push.reload} data-test-subj="pwa-push-load-error" />
        ) : (
          <Group gap="xs" wrap="nowrap">
            {state === 'loading' && <Loader size="xs" />}
            <Text size="sm" c="dimmed" data-test-subj="pwa-push-status" data-state={state}>{status}</Text>
          </Group>
        )}
        <ErrorAlert error={error && errorText(error)} fallback={t('pwa.push.errors.failed')} data-test-subj="pwa-push-error" />
        {state === 'off' && (
          <Group gap="xs">
            <Button variant="light" size="xs" onClick={enable} loading={busy === 'enable'} data-test-subj="pwa-push-enable">{t('pwa.push.enable')}</Button>
          </Group>
        )}
        {state === 'on' && (
          <Group gap="xs">
            <Button size="xs" variant="light" onClick={test} loading={busy === 'test'} disabled={busy === 'disable'} data-test-subj="pwa-push-test">{t('pwa.push.test')}</Button>
            <Button size="xs" variant="subtle" color="gray" onClick={disable} loading={busy === 'disable'} disabled={busy === 'test'} data-test-subj="pwa-push-disable">{t('pwa.push.disable')}</Button>
          </Group>
        )}
      </Stack>
    </Paper>
  )
}
