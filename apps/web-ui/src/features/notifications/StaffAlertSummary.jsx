import { useCallback, useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Group, Loader, Paper, Stack, Text, Title } from '@mantine/core'
import { apiFetch, onDataChanged } from '../../lib/api'
import { can } from '../../capabilities'
import { StatusBadge } from '../../ui'
import { SUMMARY_COUNTS } from './staffEvents'

// What the office has to look at now, at the top of the notification panel: the counts of GET
// /staff-alerts/summary/, each a badge that opens its page when it is above zero. STAFF only;
// read while the panel is open and again on the office's events. Contract: { user, onOpenLink(link) }.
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
      // the counts stay as they were; without any, the panel says they are unavailable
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
    <Paper withBorder p="sm" data-test-subj="staff-alert-summary" data-state={failed ? 'error' : counts ? 'ok' : 'loading'}>
      <Stack gap="xs">
        <Title order={3} size="h6">{t('notifications_panel.staff_summary_title')}</Title>
        {failed && !counts && <Text size="xs" c="dimmed">{t('staff_alerts.summary_failed')}</Text>}
        {!failed && !counts && <Loader size="sm" />}
        {counts && (
          <Group gap="xs">
            {SUMMARY_COUNTS.map(({ key, link }) => {
              const value = Number.isInteger(counts[key]) ? counts[key] : 0
              const label = t(`staff_alerts.summary.${key}`, { count: value })
              const opens = value > 0 && onOpenLink && link
              return (
                <StatusBadge
                  key={key}
                  tone={value > 0 ? 'warning' : 'neutral'}
                  variant={value > 0 ? 'light' : 'outline'}
                  data-test-subj={`staff-alert-count-${key}`}
                  data-count={value}
                  {...(opens
                    ? { component: 'button', type: 'button', onClick: () => onOpenLink(link), 'aria-label': t('staff_alerts.summary_open', { label }) }
                    : {})}
                >
                  {label}
                </StatusBadge>
              )
            })}
          </Group>
        )}
      </Stack>
    </Paper>
  )
}
