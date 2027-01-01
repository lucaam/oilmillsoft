import { useEffect, useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Box, Button, Container, Group, Image, Paper, SimpleGrid, Skeleton, Stack, Text, Title } from '@mantine/core'
import { IconExternalLink } from '@tabler/icons-react'
import { ApiError, apiFetch, describeError } from '../lib/api'
import { formatDateTime, formatKg, formatTime } from '../lib/format'
import CustomerPortal from '../features/portal/CustomerPortal'
import { DetailList, ErrorAlert, StatTile } from '../ui'

const QUEUE_STATUSES = ['queued', 'milling', 'completed', 'collected']
// a link of no weighing (404) or expired or revoked (410) stays so: no retry brings it back
const isFinal = (error) => error instanceof ApiError && [404, 410].includes(error.status)

// The page of the QR on a receipt or the public TV: this weighing's figures (the partita's are
// the portal's) without personal data, then the customer portal behind the receipt's PIN. A read
// that fails on the way offers a retry.
export default function PublicWeighingPage() {
  const { t } = useTranslation()
  const params = useMemo(() => new URLSearchParams(window.location.search), [])
  // the unguessable token of the QR (?t=...): sequential ids are not accepted
  const token = params.get('t')
  const [data, setData] = useState(null)
  const [error, setError] = useState('')
  const [final, setFinal] = useState(false)
  const [loading, setLoading] = useState(true)
  const [attempt, setAttempt] = useState(0)

  useEffect(() => {
    const controller = new AbortController()
    const load = async () => {
      if (!token) {
        setError(t('public_unlock.missing_token'))
        setFinal(true)
        setLoading(false)
        return
      }
      try {
        setData(await apiFetch(`/public/links/${encodeURIComponent(token)}/`, { signal: controller.signal }))
        setError('')
      } catch (loadError) {
        if (loadError?.name === 'AbortError') return
        // the backend explains expired or revoked links; anything else gets the page's message
        setError(describeError(loadError, t('public_weighing.load_failed')))
        setFinal(isFinal(loadError))
      } finally {
        if (!controller.signal.aborted) setLoading(false)
      }
    }
    load()
    return () => controller.abort()
  }, [token, t, attempt])

  const retry = () => {
    setError('')
    setLoading(true)
    setAttempt((value) => value + 1)
  }

  if (error) {
    return (
      <Container size={760} py="xl">
        <ErrorAlert error={error} onRetry={final ? undefined : retry} data-test-subj="public-weighing-error" />
      </Container>
    )
  }

  const branding = data?.branding || {}
  const weighing = data?.weighing || {}
  const prediction = data?.prediction || null
  // in milling the prediction's start is the real one, already past
  const milling = weighing.queue_status === 'milling'
  let status = weighing.is_validated ? t('public_weighing.validated') : t('public_weighing.to_validate')
  if (weighing.queue_status) {
    status = QUEUE_STATUSES.includes(weighing.queue_status) ? t(`public_weighing.status_${weighing.queue_status}`) : weighing.queue_status
  }

  const details = [
    { title: t('public_weighing.occurred_at'), description: formatDateTime(weighing.occurred_at) },
    { title: t('public_queue.customer_code'), description: weighing.customer_number || '—' },
    ...(prediction?.estimated_start_at ? [milling
      ? { title: t('public_queue.status_milling'), description: t('public_queue.milling_since', { time: formatTime(prediction.estimated_start_at) }) }
      : { title: t('public_queue.estimated_start'), description: formatDateTime(prediction.estimated_start_at) }] : []),
    // an end already past (the page stays open): "a momenti", never a time gone by
    ...(prediction?.estimated_end_at ? [{ title: t('public_queue.expected_end'), description: new Date(prediction.estimated_end_at) <= new Date()
      ? t('public_queue.ending_soon') : formatDateTime(prediction.estimated_end_at) }] : []),
  ]

  return (
    <Container size={960} py="lg">
      <Stack gap="lg">
        <Group gap="md" wrap="nowrap">
          {branding.mill_logo_url && <Image src={branding.mill_logo_url} alt="" h={48} w="auto" fit="contain" />}
          <Box>
            <Title order={1} size="h2">{branding.mill_name || t('brand')}</Title>
            <Text size="sm" c="dimmed">{t('public_weighing.subtitle')}</Text>
          </Box>
        </Group>

        <SimpleGrid cols={{ base: 2, sm: 3 }} spacing="md">
          <StatTile titlePosition="bottom" title={t('public_weighing.status')} value={status} loading={loading} />
          <StatTile titlePosition="bottom" title={t('public_weighing.queue_number')} value={weighing.queue_number ? `#${weighing.queue_number}` : '—'} loading={loading} />
          <StatTile titlePosition="bottom" title={t('public_weighing.net')} value={formatKg(weighing.net_kg, 3)} loading={loading} />
          <StatTile titlePosition="bottom" title={t('public_weighing.tare')} value={formatKg(weighing.tare_kg, 3)} loading={loading} />
          <StatTile titlePosition="bottom" title={t('public_queue.customer')} value={weighing.customer_masked || weighing.customer_number || t('public_weighing.no_customer')}
            loading={loading} />
        </SimpleGrid>

        <Paper withBorder p="md">
          <Stack gap="md">
            <Title order={2} size="h4">{t('public_weighing.details')}</Title>
            {loading ? <Skeleton height={60} /> : (
              <DetailList items={details} cols={{ base: 1, sm: 2 }} />
            )}
            {weighing.public_unlock_url && (
              <Group>
                <Button component="a" href={weighing.public_unlock_url} target="_blank" variant="light" leftSection={<IconExternalLink size={16} />} data-test-subj="public-weighing-unlock">
                  {t('public_weighing.open_unlock')}
                </Button>
              </Group>
            )}
          </Stack>
        </Paper>

        {data && <CustomerPortal token={token} />}
      </Stack>
    </Container>
  )
}
