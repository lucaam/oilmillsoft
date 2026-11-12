import { useTranslation } from 'react-i18next'
import { EuiButton, EuiCallOut, EuiFlexGroup, EuiFlexItem, EuiPageTemplate, EuiSpacer, EuiText } from '@elastic/eui'
import { formatTime } from '../lib/format'
import { useConnectivity } from './ConnectivityProvider'

// Banner under the header (docs/specs/fase-2-ux-offline.md §3.7), mounted by AppShell and
// FullscreenLayout as the first element of the page content: offline or server unreachable,
// session to verify, operations to resolve or failed, cached data on screen. Nothing at all
// when the device is online with nothing to say.
export default function SyncBanner() {
  const { t } = useTranslation()
  const { status, pending, conflicts, failed, paused, sessionUnverified, staleSince, items, openOutbox, resolveConflict } = useConnectivity()
  const disconnected = status === 'offline' || status === 'unreachable'
  const lines = []
  let title = null
  let color = 'warning'
  let iconType = 'warning'

  if (disconnected) {
    title = t(`offline.banner.${status}_title`)
    iconType = status === 'offline' ? 'offline' : 'alert'
    lines.push(t('offline.banner.offline_text'), t('offline.banner.page_open'))
  }
  if (sessionUnverified) lines.push(t('offline.banner.session_unverified'))
  if (paused && pending > 0) lines.push(t('offline.banner.paused', { count: pending }))
  if (conflicts > 0) {
    color = 'danger'
    iconType = 'error'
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

  return (
    <EuiPageTemplate.Section paddingSize="s" data-test-subj="sync-banner-section">
      <EuiCallOut data-test-subj="sync-banner" data-status={status} color={color} iconType={iconType} title={title} size="s">
        {lines.map((line) => <EuiText size="s" key={line}><p>{line}</p></EuiText>)}
        {(waiting > 0 || firstConflict) && (
          <>
            <EuiSpacer size="s" />
            <EuiFlexGroup gutterSize="s" responsive={false} wrap>
              {firstConflict && (
                <EuiFlexItem grow={false}>
                  <EuiButton size="s" color="danger" fill data-test-subj="sync-banner-resolve" onClick={() => resolveConflict(firstConflict.id)}>
                    {t('offline.banner.resolve')}
                  </EuiButton>
                </EuiFlexItem>
              )}
              {waiting > 0 && (
                <EuiFlexItem grow={false}>
                  <EuiButton size="s" color={color === 'danger' ? 'danger' : 'warning'} data-test-subj="sync-banner-open-outbox" onClick={openOutbox}>
                    {t('offline.banner.open_outbox', { count: waiting })}
                  </EuiButton>
                </EuiFlexItem>
              )}
            </EuiFlexGroup>
          </>
        )}
      </EuiCallOut>
    </EuiPageTemplate.Section>
  )
}
