import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Button, Paper, Stack, Text, TextInput, Title } from '@mantine/core'
import { IconClock, IconLockOpen } from '@tabler/icons-react'
import { ErrorAlert, Notice } from '../../ui'
import { PIN_LENGTH, normalizePin } from './portalSession'

// The PIN of the receipt under the public page of the QR: 6 digits, numeric keypad on phones.
// `notice` says why it is asked again (the session ended); `error` is the last refusal.
export default function PortalPinForm({ onUnlock, unlocking = false, error = null, notice = null }) {
  const { t } = useTranslation()
  const [pin, setPin] = useState('')
  const complete = pin.length === PIN_LENGTH

  const submit = async (event) => {
    event.preventDefault()
    if (!complete || unlocking) return
    await onUnlock(pin)
  }

  return (
    <Paper withBorder p="md" data-test-subj="portal-pin-panel">
      <Stack gap="sm">
        <Title order={2} size="h4">{t('portal.title')}</Title>
        <Text size="sm" c="dimmed">{t('portal.pin_intro')}</Text>
        {notice && <Notice tone="warning" icon={<IconClock size={18} />} title={t(`portal.${notice}`)} data-test-subj="portal-session-ended" />}
        <form onSubmit={submit} noValidate data-test-subj="portal-pin-form">
          <Stack gap="sm" align="flex-start">
            <TextInput
              label={t('portal.pin_label')}
              description={t('portal.pin_help')}
              value={pin}
              onChange={(event) => setPin(normalizePin(event.currentTarget.value))}
              inputMode="numeric"
              pattern="[0-9]*"
              autoComplete="one-time-code"
              maxLength={PIN_LENGTH}
              error={Boolean(error)}
              data-test-subj="portal-pin"
            />
            <Button variant="filled" type="submit" leftSection={<IconLockOpen size={16} />} loading={unlocking} disabled={!complete} data-test-subj="portal-unlock">
              {t('portal.unlock')}
            </Button>
          </Stack>
        </form>
        {error && <ErrorAlert error={error.message} data-test-subj="portal-error" data-code={error.code || undefined} />}
      </Stack>
    </Paper>
  )
}
