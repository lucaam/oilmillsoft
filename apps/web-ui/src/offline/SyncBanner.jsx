import { useTranslation } from 'react-i18next'
import { Box, Button, Group, Stack, Text } from '@mantine/core'
import { IconAlertOctagon, IconAlertTriangle, IconServerOff, IconWifiOff } from '@tabler/icons-react'
import { formatTime } from '../lib/format'
import { ErrorAlert, Notice } from '../ui'
import { useConnectivity } from './ConnectivityProvider'

// Under the header: offline or server unreachable, session to verify, operations to resolve or
// failed, cached data on screen. Nothing when the device is online with nothing to say.
export default function SyncBanner() {
  const { t } = useTranslation()
  const { status, pending, conflicts, failed, paused, sessionUnverified, staleSince, items, openOutbox, resolveConflict } = useConnectivity()
  const disconnected = status === 'offline' || status === 'unreachable'
  const lines = []
  let title = null
  let color = 'yellow'
  let Icon = IconAlertTriangle

  if (disconnected) {
    title = t(`offline.banner.${status}_title`)
    Icon = status === 'offline' ? IconWifiOff : IconServerOff
    lines.push(t('offline.banner.offline_text'), t('offline.banner.page_open'))
  }
  if (sessionUnverified) lines.push(t('offline.banner.session_unverified'))
  if (paused && pending > 0) lines.push(t('offline.banner.paused', { count: pending }))
  if (conflicts > 0) {
    color = 'red'
    Icon = IconAlertOctagon
    const text = t('offline.banner.conflicts', { count: conflicts })
    if (title) lines.unshift(text)
    else title = text
  }
  if (failed > 0) lines.push(t('offline.banner.failed', { count: failed }))
  if (staleSince) lines.push(t('offline.banner.stale', { time: formatTime(staleSince) }))
  if (!title && lines.length === 0) return null
  if (!title) title = lines.shift()

  const waiting = pending + conflicts + failed
  const firstConflict = (items || []).find((item) => item.state === 'conflict')

  const body = (
    <Stack gap={4}>
      {lines.map((line) => <Text size="sm" key={line}>{line}</Text>)}
      {(waiting > 0 || firstConflict) && (
        <Group gap="xs" mt={4}>
          {firstConflict && (
            <Button size="xs" color="red" data-test-subj="sync-banner-resolve" onClick={() => resolveConflict(firstConflict.id)}>
              {t('offline.banner.resolve')}
            </Button>
          )}
          {waiting > 0 && (
            <Button size="xs" variant="light" color={color} data-test-subj="sync-banner-open-outbox" onClick={openOutbox}>
              {t('offline.banner.open_outbox', { count: waiting })}
            </Button>
          )}
        </Group>
      )}
    </Stack>
  )
  const banner = { icon: <Icon size={18} />, 'data-test-subj': 'sync-banner', 'data-status': status }

  return (
    <Box px={{ base: 'md', md: 'xl' }} pt="md" data-test-subj="sync-banner-section">
      {conflicts > 0
        ? <ErrorAlert error={title} {...banner}>{body}</ErrorAlert>
        : <Notice tone="warning" title={title} {...banner}>{body}</Notice>}
    </Box>
  )
}
