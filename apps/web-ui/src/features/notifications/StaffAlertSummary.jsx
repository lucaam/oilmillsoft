import { useCallback, useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { EuiBadge, EuiFlexGroup, EuiFlexItem, EuiLoadingSpinner, EuiPanel, EuiText, EuiTitle } from '@elastic/eui'
import { apiFetch, onDataChanged } from '../../lib/api'
import { can } from '../../capabilities'
import { SUMMARY_COUNTS } from './staffEvents'

// What the office has to look at now, at the top of the notification panel (docs/specs/
// amministrazione-sian-pacchetti.md §7.5): the counts of GET /staff-alerts/summary/ (overdue
// credits, corrections to confirm, open reconciliation items, SIAN deadlines) as badges
// `staff-alert-count-<key>` inside `staff-alert-summary`; a badge above zero opens its page,
// when it has one (the SIAN registry arrives with wave F).
// Owner: WP-NOT. Contract: { user, onOpenLink(link) }; STAFF only (staff_alerts.read), counts
// only, read while the panel is open and again on the office's events. Nothing is stored.
const REFRESH_ON = Object.freeze(['credit.', 'payment.', 'reconciliation.', 'oil_correction.', 'compliance.', 'sian.', 'haccp.'])

export default function StaffAlertSummary({ user, onOpenLink }) {
  if (!can(user, 'staff_alerts.read')) return null
  return <Summary onOpenLink={onOpenLink} />
}

function Summary({ onOpenLink }) {
  const { t } = useTranslation()
  const [counts, setCounts] = useState(null)
  const [failed, setFailed] = useState(false)
  const mounted = useRef(true)

  const load = useCallback(async () => {
    try {
      const data = await apiFetch('/staff-alerts/summary/')
      if (!mounted.current) return
      setCounts(data)
      setFailed(false)
    } catch {
      if (mounted.current) setFailed(true)
    }
  }, [])

  useEffect(() => {
    mounted.current = true
    load()
    const stop = onDataChanged(REFRESH_ON, () => load())
    return () => {
      mounted.current = false
      stop()
    }
  }, [load])

  return (
    <EuiPanel hasBorder paddingSize="s" data-test-subj="staff-alert-summary" data-state={failed ? 'error' : counts ? 'ok' : 'loading'}>
      <EuiTitle size="xxs"><h3>{t('notifications_panel.staff_summary_title')}</h3></EuiTitle>
      {failed && !counts && (
        <EuiText size="xs" color="subdued"><p>{t('staff_alerts.summary_failed')}</p></EuiText>
      )}
      {!failed && !counts && <EuiLoadingSpinner size="s" />}
      {counts && (
        <EuiFlexGroup gutterSize="s" wrap responsive={false}>
          {SUMMARY_COUNTS.map(({ key, link }) => {
            const value = Number.isInteger(counts[key]) ? counts[key] : 0
            const label = t(`staff_alerts.summary.${key}`, { count: value })
            return (
              <EuiFlexItem grow={false} key={key}>
                <EuiBadge
                  color={value > 0 ? 'warning' : 'hollow'}
                  data-test-subj={`staff-alert-count-${key}`}
                  data-count={value}
                  {...(value > 0 && onOpenLink && link
                    ? { onClick: () => onOpenLink(link), onClickAriaLabel: t('staff_alerts.summary_open', { label }) }
                    : {})}
                >
                  {label}
                </EuiBadge>
              </EuiFlexItem>
            )
          })}
        </EuiFlexGroup>
      )}
    </EuiPanel>
  )
}
