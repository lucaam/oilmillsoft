import { useCallback, useEffect, useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Box, Container, Group, Image, Paper, SimpleGrid, Skeleton, Stack, Text, Title } from '@mantine/core'
import { ApiError, apiFetch } from '../lib/api'
import { formatDateTime, formatKg, formatMinutes } from '../lib/format'
import { EmptyState, ErrorAlert, StatusBadge } from '../ui'

const REFRESH_MS = 30000
const TONES = { queued: 'info', milling: 'warning', completed: 'success' }

function Stat({ label, value, loading, 'data-test-subj': testSubj }) {
  return (
    <Paper withBorder p="md">
      {loading ? <Skeleton height={28} width="60%" /> : <Text size="xl" fw={700} lh={1.2} data-test-subj={testSubj}>{value}</Text>}
      <Text size="xs" c="dimmed" mt={4}>{label}</Text>
    </Paper>
  )
}

// The page of the QR on the public TV: the partita as the TV shows it (number, state, kilos, the
// expected times, the customer number and masked name). Never a receipt's details or its PIN.
export default function PublicPartitaPage() {
  const { t } = useTranslation()
  const token = useMemo(() => new URLSearchParams(window.location.search).get('t'), [])
  const [data, setData] = useState(null)
  const [state, setState] = useState(token ? 'loading' : 'missing')
  const [error, setError] = useState(null)

  const load = useCallback(async (signal) => {
    try {
      setData(await apiFetch(`/public/partite/${encodeURIComponent(token)}/`, { signal }))
      setState('ready')
      setError(null)
    } catch (loadError) {
      if (loadError?.name === 'AbortError') return
      if (loadError instanceof ApiError && loadError.status === 410) setState('gone')
      else if (loadError instanceof ApiError && loadError.status === 404) setState('missing')
      else {
        setError(loadError)
        setState((current) => (current === 'ready' ? 'ready' : 'error'))
      }
    }
  }, [token])

  useEffect(() => {
    if (!token) return undefined
    const controller = new AbortController()
    load(controller.signal)
    const timer = window.setInterval(() => load(controller.signal), REFRESH_MS)
    return () => {
      controller.abort()
      window.clearInterval(timer)
    }
  }, [token, load])

  if (state === 'missing' || state === 'gone') {
    return (
      <Container size={640} py="xl">
        <EmptyState
          title={t(state === 'gone' ? 'public_partita.gone_title' : 'public_partita.missing_title')}
          description={t(state === 'gone' ? 'public_partita.gone_text' : 'public_partita.missing_text')}
          data-test-subj={`public-partita-${state}`}
        />
      </Container>
    )
  }

  const loading = state === 'loading'
  const branding = data?.branding || {}
  const partita = data?.partita || {}
  const eta = partita.eta || {}
  const customer = data?.customer
  const status = partita.status ? t(`public_partita.statuses.${partita.status}`, { defaultValue: partita.status }) : '—'

  return (
    <Container size={760} py="lg" data-test-subj="public-partita">
      <Stack gap="lg">
        <Group gap="md" wrap="nowrap">
          {branding.mill_logo_url && <Image src={branding.mill_logo_url} alt="" h={48} w="auto" fit="contain" />}
          <Box>
            <Title order={1} size="h2">{branding.mill_name || t('brand')}</Title>
            <Text size="sm" c="dimmed">{t('public_partita.subtitle')}</Text>
          </Box>
        </Group>

        {state === 'error' && <ErrorAlert error={error} fallback={t('public_partita.load_failed')} onRetry={() => load()} data-test-subj="public-partita-error" />}

        {state !== 'error' && (
          <>
            <Paper withBorder p="lg">
              <Group justify="space-between" align="center" wrap="wrap" gap="md">
                <Box>
                  <Text size="sm" c="dimmed">{t('public_partita.number', { campaign: partita.campaign || '' })}</Text>
                  {loading ? <Skeleton height={44} width={120} mt={4} /> : (
                    <Text fz={44} fw={800} lh={1.1} data-test-subj="public-partita-number">#{partita.queue_number}</Text>
                  )}
                </Box>
                {!loading && (
                  <StatusBadge tone={TONES[partita.status] ?? 'neutral'} variant="filled" size="xl" data-test-subj="public-partita-status" data-status={partita.status}>
                    {status}
                  </StatusBadge>
                )}
              </Group>
            </Paper>

            <SimpleGrid cols={{ base: 1, sm: 3 }} spacing="md">
              <Stat label={t('public_partita.olives')} value={formatKg(partita.olives_kg, 2)} loading={loading} />
              <Stat
                label={t('public_partita.customer')}
                value={customer ? [customer.customer_number, customer.masked].filter(Boolean).join(' · ') : '—'}
                loading={loading}
              />
              {eta.estimated_wait_minutes != null && (
                <Stat label={t('public_partita.wait')} value={formatMinutes(eta.estimated_wait_minutes, 0)} loading={loading} data-test-subj="public-partita-wait" />
              )}
            </SimpleGrid>

            {(eta.estimated_start_at || eta.estimated_end_at) && (
              <Paper withBorder p="md">
                <SimpleGrid component="dl" cols={{ base: 1, sm: 2 }} spacing="xs" m={0}>
                  {eta.estimated_start_at && (
                    <Box>
                      <Text component="dt" size="xs" c="dimmed">{t('public_partita.estimated_start')}</Text>
                      <Text component="dd" size="md" fw={600} m={0}>{formatDateTime(eta.estimated_start_at)}</Text>
                    </Box>
                  )}
                  {eta.estimated_end_at && (
                    <Box>
                      <Text component="dt" size="xs" c="dimmed">{t('public_partita.estimated_end')}</Text>
                      <Text component="dd" size="md" fw={600} m={0}>{formatDateTime(eta.estimated_end_at)}</Text>
                    </Box>
                  )}
                </SimpleGrid>
              </Paper>
            )}

            <Text size="xs" c="dimmed">{t('public_partita.refresh', { seconds: REFRESH_MS / 1000 })}</Text>
          </>
        )}
      </Stack>
    </Container>
  )
}
