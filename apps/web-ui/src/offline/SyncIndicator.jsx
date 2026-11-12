import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import {
  EuiButton,
  EuiButtonEmpty,
  EuiFlexGroup,
  EuiFlexItem,
  EuiHeaderSectionItem,
  EuiHeaderSectionItemButton,
  EuiHealth,
  EuiHorizontalRule,
  EuiLoadingSpinner,
  EuiPopover,
  EuiSpacer,
  EuiText,
  EuiTitle,
  useIsWithinBreakpoints,
} from '@elastic/eui'
import { formatTime } from '../lib/format'
import { useConnectivity } from './ConnectivityProvider'

const HEALTH = { online: 'success', syncing: 'primary', offline: 'warning', unreachable: 'danger' }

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

// Connection state in the header (docs/specs/fase-2-ux-offline.md §3.7), mounted by AppShell
// and FullscreenLayout inside their right EuiHeaderSection; on small screens only the dot.
export default function SyncIndicator() {
  const { t } = useTranslation()
  const connectivity = useConnectivity()
  const compact = useIsWithinBreakpoints(['xs', 's'])
  const [open, setOpen] = useState(false)
  const { status, pending, conflicts, failed, otherUsers, realtime, sessionUnverified, lastSuccessAt, online } = connectivity
  const text = connectivityText(t, connectivity)
  const waiting = pending + conflicts + failed

  const button = (
    <EuiHeaderSectionItemButton
      data-test-subj="sync-indicator"
      data-status={status}
      aria-label={t('offline.indicator.aria', { status: text })}
      aria-expanded={open}
      onClick={() => setOpen((value) => !value)}
      notification={conflicts > 0 ? conflicts : undefined}
      notificationColor="danger"
    >
      <EuiFlexGroup gutterSize="xs" alignItems="center" responsive={false} wrap={false}>
        {status === 'syncing' && <EuiFlexItem grow={false}><EuiLoadingSpinner size="s" /></EuiFlexItem>}
        <EuiFlexItem grow={false}>
          <EuiHealth color={HEALTH[status] || 'subdued'} textSize="s">{compact ? null : text}</EuiHealth>
        </EuiFlexItem>
      </EuiFlexGroup>
    </EuiHeaderSectionItemButton>
  )

  return (
    <EuiHeaderSectionItem>
      <EuiPopover button={button} isOpen={open} closePopover={() => setOpen(false)} anchorPosition="downRight" panelPaddingSize="m">
        <div data-test-subj="sync-indicator-panel" css={{ maxWidth: 320 }}>
          <EuiTitle size="xxs"><h3>{text}</h3></EuiTitle>
          <EuiSpacer size="s" />
          <EuiText size="s">
            {sessionUnverified && <p>{t('offline.indicator.session_unverified')}</p>}
            {online && realtime === 'polling' && <p data-test-subj="sync-indicator-realtime-off">{t('offline.indicator.realtime_off')}</p>}
            {online && realtime === 'live' && <p>{t('offline.indicator.realtime_on')}</p>}
            <p>{lastSuccessAt ? t('offline.indicator.last_contact', { time: formatTime(lastSuccessAt) }) : t('offline.indicator.no_contact')}</p>
            {waiting > 0 && <p>{t('offline.indicator.waiting', { count: waiting })}</p>}
            {otherUsers > 0 && <p data-test-subj="sync-indicator-other-users">{t('offline.indicator.other_users', { count: otherUsers })}</p>}
            {!online && <p>{t('offline.banner.page_open')}</p>}
          </EuiText>
          <EuiHorizontalRule margin="s" />
          <EuiFlexGroup gutterSize="s" responsive={false} wrap>
            <EuiFlexItem grow={false}>
              <EuiButton
                size="s"
                iconType="list"
                data-test-subj="sync-indicator-open-outbox"
                onClick={() => {
                  setOpen(false)
                  connectivity.openOutbox()
                }}
              >
                {t('offline.indicator.open_outbox', { count: waiting })}
              </EuiButton>
            </EuiFlexItem>
            {status !== 'online' && status !== 'syncing' && (
              <EuiFlexItem grow={false}>
                <EuiButtonEmpty size="s" iconType="refresh" data-test-subj="sync-indicator-probe" onClick={() => connectivity.probeNow()}>
                  {t('offline.indicator.probe')}
                </EuiButtonEmpty>
              </EuiFlexItem>
            )}
          </EuiFlexGroup>
        </div>
      </EuiPopover>
    </EuiHeaderSectionItem>
  )
}
