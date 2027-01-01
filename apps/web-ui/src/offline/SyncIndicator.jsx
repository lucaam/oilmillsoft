import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Box, Button, ColorSwatch, Divider, Group, Indicator, Loader, Popover, Stack, Text, UnstyledButton } from '@mantine/core'
import { IconList, IconRefresh, IconServerOff, IconWifi, IconWifiOff } from '@tabler/icons-react'
import useLayoutMode from '../hooks/useLayoutMode'
import { formatTime } from '../lib/format'
import { useConnectivity } from './ConnectivityProvider'

const DOT = { online: 'green', syncing: 'blue', offline: 'yellow', unreachable: 'red' }
const TONE = { online: 'success', offline: 'warning', unreachable: 'danger' }
// on a phone the state has no text beside it: a shape per state, not only a colour (WCAG 1.4.1)
const ICON = { online: IconWifi, offline: IconWifiOff, unreachable: IconServerOff }

// "Online" · "Offline · 3 in attesa" · "Server non raggiungibile" · "Invio 2/5", plus
// "2 da risolvere".
export function connectivityText(t, connectivity) {
  const { status, pending, conflicts, progress } = connectivity
  const parts = [status === 'syncing' && progress
    ? t('offline.status.syncing', { done: Math.min(progress.done + 1, progress.total), total: progress.total })
    : t(`offline.status.${status}`)]
  if (status !== 'syncing' && pending > 0) parts.push(t('offline.status.pending', { count: pending }))
  if (conflicts > 0) parts.push(t('offline.status.conflicts', { count: conflicts }))
  return parts.join(' · ')
}

// The connection state in the header; on a phone only its icon.
export default function SyncIndicator() {
  const { t } = useTranslation()
  const connectivity = useConnectivity()
  const { layout } = useLayoutMode()
  const [open, setOpen] = useState(false)
  const { status, pending, conflicts, failed, otherUsers, realtime, sessionUnverified, lastSuccessAt, online } = connectivity
  const text = connectivityText(t, connectivity)
  const waiting = pending + conflicts + failed
  const compact = layout === 'phone'
  const StateIcon = compact ? ICON[status] : null

  return (
    <Popover opened={open} onChange={setOpen} position="bottom-end" width={320} shadow="md">
      <Popover.Target>
        <UnstyledButton
          data-test-subj="sync-indicator"
          data-status={status}
          aria-label={t('offline.indicator.aria', { status: text })}
          aria-expanded={open}
          onClick={() => setOpen((value) => !value)}
          px="xs"
          mih="var(--app-control-height)"
          miw="var(--app-control-height)"
          style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', borderRadius: 'var(--mantine-radius-md)' }}
        >
          <Indicator disabled={conflicts === 0} label={conflicts} color="red" size={16} offset={-2}>
            <Group gap={6} wrap="nowrap">
              {status === 'syncing' ? <Loader size={compact ? 16 : 10} /> : StateIcon ? (
                <Box component="span" c={`var(--app-text-${TONE[status]})`} style={{ display: 'flex' }} data-test-subj="sync-indicator-icon">
                  <StateIcon size={18} aria-hidden />
                </Box>
              ) : <ColorSwatch color={`var(--mantine-color-${DOT[status] || 'gray'}-6)`} size={10} withShadow={false} />}
              {!compact && <Text size="sm" fw={500}>{text}</Text>}
            </Group>
          </Indicator>
        </UnstyledButton>
      </Popover.Target>
      <Popover.Dropdown data-test-subj="sync-indicator-panel">
        <Stack gap="xs">
          <Text fw={600}>{text}</Text>
          {sessionUnverified && <Text size="sm">{t('offline.indicator.session_unverified')}</Text>}
          {online && realtime === 'polling' && <Text size="sm" data-test-subj="sync-indicator-realtime-off">{t('offline.indicator.realtime_off')}</Text>}
          {online && realtime === 'live' && <Text size="sm">{t('offline.indicator.realtime_on')}</Text>}
          <Text size="sm">{lastSuccessAt ? t('offline.indicator.last_contact', { time: formatTime(lastSuccessAt) }) : t('offline.indicator.no_contact')}</Text>
          {waiting > 0 && <Text size="sm">{t('offline.indicator.waiting', { count: waiting })}</Text>}
          {otherUsers > 0 && <Text size="sm" data-test-subj="sync-indicator-other-users">{t('offline.indicator.other_users', { count: otherUsers })}</Text>}
          {!online && <Text size="sm">{t('offline.banner.page_open')}</Text>}
          <Divider />
          <Box>
            <Group gap="xs">
              <Button
                size="xs"
                variant="light"
                leftSection={<IconList size={14} />}
                data-test-subj="sync-indicator-open-outbox"
                onClick={() => {
                  setOpen(false)
                  connectivity.openOutbox()
                }}
              >
                {t('offline.indicator.open_outbox', { count: waiting })}
              </Button>
              {status !== 'online' && status !== 'syncing' && (
                <Button size="xs" variant="subtle" leftSection={<IconRefresh size={14} />} data-test-subj="sync-indicator-probe" onClick={() => connectivity.probeNow()}>
                  {t('offline.indicator.probe')}
                </Button>
              )}
            </Group>
          </Box>
        </Stack>
      </Popover.Dropdown>
    </Popover>
  )
}
