import { useCallback, useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { useNavigate } from 'react-router-dom'
import { Button, Group, Paper, Skeleton, Stack, Text, Title } from '@mantine/core'
import { IconFiles } from '@tabler/icons-react'
import { apiFetch, onDataChanged } from '../../lib/api'
import { formatNumber } from '../../lib/format'
import { ErrorAlert } from '../../ui'
import { paths, sianErrorText } from './sianApi'

// The registry's route (`sian_registry`): a literal path, as in features/notifications/
// staffEvents.js, since importing routes.jsx from a feature is a cycle.
const REGISTRY = '/sian_registry'
// the lines each count names (the list's ?due_state=, the same rule as /sian/deadlines/)
export const DUE_SOON_LINK = `${REGISTRY}?tab=all&due=soon`
export const OVERDUE_LINK = `${REGISTRY}?tab=all&due=overdue`

// A count of the panel with its link to the registry's lines.
function Count({ value, label, color, testSubj, onShow, showSubj }) {
  const { t } = useTranslation()
  return (
    <Stack gap={0} align="flex-start">
      <div data-test-subj={testSubj}>
        <Text fz={28} fw={700} lh={1.2} c={value > 0 ? color : undefined}>{formatNumber(value ?? 0)}</Text>
        <Text size="sm" c="dimmed">{label}</Text>
      </div>
      <Button variant="subtle" size="xs" px={0} onClick={onShow} data-test-subj={showSubj}>{t('sian.deadlines.show')}</Button>
    </Stack>
  )
}

// The SIAN deadlines on the dashboard (mounted by Dashboard.jsx for can(user, 'sian.read')):
// GET /sian/deadlines/ -> { due_soon, overdue, due_warning_days, day }, each count with its link
// to the registry. Its own loading and error states (a failed read is never "no deadline"),
// reloaded on the SIAN events; it does not follow the dashboard's period.
export default function SianDeadlinesPanel() {
  const { t } = useTranslation()
  const navigate = useNavigate()
  const [data, setData] = useState(null)
  const [error, setError] = useState('')

  const load = useCallback(async (signal) => {
    try {
      setData(await apiFetch(paths.deadlines, { signal }))
      setError('')
    } catch (err) {
      if (err?.name === 'AbortError') return
      setError(sianErrorText(err, 'sian.deadlines.load_failed'))
    }
  }, [])

  useEffect(() => {
    const controller = new AbortController()
    load(controller.signal)
    return () => controller.abort()
  }, [load])
  useEffect(() => onDataChanged(['sian.'], () => load()), [load])

  return (
    <Paper withBorder p="md" mt="md" data-test-subj="sian-deadlines">
      <Group justify="space-between" gap="sm">
        <Title order={3} size="h5">{t('sian.deadlines.title')}</Title>
        <Button variant="subtle" size="xs" leftSection={<IconFiles size={14} />} onClick={() => navigate(REGISTRY)} data-test-subj="sian-deadlines-open">{t('sian.deadlines.open')}</Button>
      </Group>
      {error && (
        <ErrorAlert error={error} mt="sm" data-test-subj="sian-deadlines-error">
          <Button size="xs" variant="outline" color="red" mt="xs" onClick={() => load()} data-test-subj="sian-deadlines-retry">{t('sian.retry')}</Button>
        </ErrorAlert>
      )}
      {!data && !error && (
        <Stack gap="xs" mt="sm" data-test-subj="sian-deadlines-loading">
          <Skeleton height={12} radius="sm" />
          <Skeleton height={12} radius="sm" />
        </Stack>
      )}
      {data && (
        <>
          <Group gap="xl" mt="sm">
            <Count value={data.due_soon} label={t('sian.deadlines.due_soon', { days: data.due_warning_days ?? 0 })} color="yellow.8"
              testSubj="sian-deadlines-due-soon" onShow={() => navigate(DUE_SOON_LINK)} showSubj="sian-deadlines-open-due-soon" />
            <Count value={data.overdue} label={t('sian.deadlines.overdue')} color="red"
              testSubj="sian-deadlines-overdue" onShow={() => navigate(OVERDUE_LINK)} showSubj="sian-deadlines-open-overdue" />
          </Group>
          <Text size="xs" c="dimmed" mt="xs">{t('sian.deadlines.help')}</Text>
        </>
      )}
    </Paper>
  )
}
