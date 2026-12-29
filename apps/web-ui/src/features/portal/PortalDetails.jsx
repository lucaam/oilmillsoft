import { useTranslation } from 'react-i18next'
import { Box, Button, Group, Paper, SimpleGrid, Skeleton, Stack, Table, Text, ThemeIcon, Title, VisuallyHidden } from '@mantine/core'
import { IconCheck, IconDownload, IconLogout } from '@tabler/icons-react'
import { formatDateTime, formatEuro, formatKg, formatLiters, formatNumber, formatPercent, formatTime } from '../../lib/format'
import { ErrorAlert, StatusBadge } from '../../ui'

// The steps of a partita as the customer sees them: delivered, in the queue, milling, ready,
// collected (QueueTicket statuses; registered and accepted count as "in the queue").
export const PORTAL_STEPS = ['weighed', 'queued', 'milling', 'completed', 'collected']
const STEP_OF_STATUS = { registered: 1, accepted: 1, queued: 1, milling: 2, completed: 3, collected: 4 }

// 'complete' | 'current' | 'incomplete' for each step: the delivery is always done; the step of
// the status is the current one, except "collected", which ends the partita.
export function stepStatuses(status) {
  const reached = STEP_OF_STATUS[status] ?? 0
  return PORTAL_STEPS.map((_, index) => {
    if (index < reached || (index === reached && (index === 0 || status === 'collected'))) return 'complete'
    return index === reached ? 'current' : 'incomplete'
  })
}

const dateOnly = (value) => formatDateTime(value, { dateStyle: 'short' })

// label/value pairs
function Details({ items, testSubj }) {
  return (
    <SimpleGrid component="dl" cols={{ base: 1, sm: 2 }} spacing="xs" verticalSpacing={4} m={0} data-test-subj={testSubj}>
      {items.map((item) => (
        <Box key={item.title}>
          <Text component="dt" size="xs" c="dimmed">{item.title}</Text>
          <Text component="dd" size="sm" m={0}>{item.description}</Text>
        </Box>
      ))}
    </SimpleGrid>
  )
}

function Stat({ title, value, testSubj }) {
  return (
    <Box data-test-subj={testSubj}>
      <Text size="xl" fw={700} lh={1.2}>{value}</Text>
      <Text size="xs" c="dimmed">{title}</Text>
    </Box>
  )
}

function Section({ title, children, testSubj }) {
  return (
    <Stack gap="xs">
      <Title order={3} size="h5">{title}</Title>
      <Box data-test-subj={testSubj}>{children}</Box>
    </Stack>
  )
}

function Steps({ status }) {
  const { t } = useTranslation()
  const statuses = stepStatuses(status)
  return (
    <Group role="list" gap="md" wrap="wrap" data-test-subj="portal-steps" data-status={status ?? 'weighed'}>
      {PORTAL_STEPS.map((step, index) => {
        const state = statuses[index]
        return (
          <Group role="listitem" key={step} gap={6} wrap="nowrap" data-test-subj={`portal-step-${step}`} data-step-status={state} aria-current={state === 'current' ? 'step' : undefined}>
            <ThemeIcon size="sm" radius="xl" variant={state === 'incomplete' ? 'default' : 'filled'} color={state === 'current' ? 'brand' : 'secondary'}>
              {state === 'complete' ? <IconCheck size={12} /> : <Text span size="xs">{index + 1}</Text>}
            </ThemeIcon>
            <Text size="sm" fw={state === 'current' ? 700 : 400} c={state === 'incomplete' ? 'dimmed' : undefined}>{t(`portal.steps.${step}`)}</Text>
          </Group>
        )
      })}
    </Group>
  )
}

function Provenance({ weighing }) {
  const { t } = useTranslation()
  const parts = []
  if (weighing.cultivar) parts.push(<StatusBadge key="cultivar" tone="neutral" variant="outline">{weighing.cultivar}</StatusBadge>)
  if (weighing.is_organic) parts.push(<StatusBadge key="organic" tone="success">{t('portal.organic')}</StatusBadge>)
  if (weighing.certification) {
    const name = weighing.certification_name ? ` ${weighing.certification_name}` : ''
    parts.push(<StatusBadge key="certification" tone="secondary">{`${weighing.certification.toUpperCase()}${name}`}</StatusBadge>)
  }
  if (weighing.harvest_date) {
    parts.push(<Text key="harvest" size="xs" c="dimmed">{t('portal.harvested', { date: dateOnly(weighing.harvest_date) })}</Text>)
  }
  return parts.length ? <Group gap={4} wrap="wrap">{parts}</Group> : '—'
}

function Weighings({ weighings }) {
  const { t } = useTranslation()
  return (
    <Table.ScrollContainer minWidth={640}>
      <Table data-test-subj="portal-weighings">
        <caption><VisuallyHidden>{t('portal.weighings_title')}</VisuallyHidden></caption>
        <Table.Thead>
          <Table.Tr>
            <Table.Th>{t('portal.col.date')}</Table.Th>
            <Table.Th ta="right">{t('portal.col.gross')}</Table.Th>
            <Table.Th ta="right">{t('portal.col.boxes')}</Table.Th>
            <Table.Th ta="right">{t('portal.col.tare')}</Table.Th>
            <Table.Th ta="right">{t('portal.col.net')}</Table.Th>
            <Table.Th>{t('portal.col.provenance')}</Table.Th>
            <Table.Th>{t('portal.col.status')}</Table.Th>
          </Table.Tr>
        </Table.Thead>
        <Table.Tbody>
          {weighings.map((weighing, index) => (
            <Table.Tr key={`${weighing.occurred_at}-${index}`} data-test-subj="portal-weighing-row">
              <Table.Td>{formatDateTime(weighing.occurred_at)}</Table.Td>
              <Table.Td ta="right">{weighing.gross_kg == null ? '—' : formatKg(weighing.gross_kg, 3)}</Table.Td>
              <Table.Td ta="right">{weighing.box_count ?? '—'}</Table.Td>
              <Table.Td ta="right">{formatKg(weighing.tare_kg, 3)}</Table.Td>
              <Table.Td ta="right"><Text span inherit fw={700}>{formatKg(weighing.net_kg, 3)}</Text></Table.Td>
              <Table.Td><Provenance weighing={weighing} /></Table.Td>
              <Table.Td>
                <StatusBadge tone={weighing.is_validated ? 'success' : 'warning'}>{weighing.is_validated ? t('portal.validated') : t('portal.to_validate')}</StatusBadge>
              </Table.Td>
            </Table.Tr>
          ))}
        </Table.Tbody>
      </Table>
    </Table.ScrollContainer>
  )
}

function Charges({ charges }) {
  const { t } = useTranslation()
  return (
    <Stack gap="xs">
      <Table.ScrollContainer minWidth={520}>
        <Table data-test-subj="portal-charges-table">
          <caption><VisuallyHidden>{t('portal.charges_title')}</VisuallyHidden></caption>
          <Table.Thead>
            <Table.Tr>
              <Table.Th>{t('portal.charges_col.description')}</Table.Th>
              <Table.Th ta="right">{t('portal.charges_col.quantity')}</Table.Th>
              {/* the unit prices read as the price list says, with or without VAT */}
              <Table.Th ta="right">{charges.prices_include_vat === false ? t('portal.charges_col.unit_price_net') : t('portal.charges_col.unit_price')}</Table.Th>
              <Table.Th ta="right">{t('portal.charges_col.amount_gross')}</Table.Th>
            </Table.Tr>
          </Table.Thead>
          <Table.Tbody>
            {charges.lines.map((line, index) => (
              <Table.Tr key={`${line.description}-${index}`}>
                <Table.Td>
                  {line.description}
                  {line.settled_in_oil && <> <StatusBadge tone="info">{t('portal.paid_in_oil')}</StatusBadge></>}
                </Table.Td>
                <Table.Td ta="right">{`${formatNumber(line.quantity, { maximumFractionDigits: 3 })} ${t(`portal.units.${line.unit}`, { defaultValue: line.unit })}`}</Table.Td>
                <Table.Td ta="right">{formatEuro(line.unit_price, { maximumFractionDigits: 4 })}</Table.Td>
                <Table.Td ta="right">{formatEuro(line.amount_gross ?? line.amount)}</Table.Td>
              </Table.Tr>
            ))}
          </Table.Tbody>
        </Table>
      </Table.ScrollContainer>
      <Group gap="sm" justify="flex-end" wrap="wrap">
        <StatusBadge tone={charges.closed ? 'success' : 'warning'} data-test-subj="portal-charges-state">
          {charges.closed ? t('portal.charges_closed') : t('portal.charges_open')}
        </StatusBadge>
        <Text size="sm" fw={700} data-test-subj="portal-charges-total">{t('portal.charges_total_gross', { amount: formatEuro(charges.total) })}</Text>
      </Group>
      <Text size="xs" c="dimmed" ta="right" data-test-subj="portal-vat-note">
        {charges.vat_amount != null ? `${t('portal.vat_amount', { amount: formatEuro(charges.vat_amount) })} · ` : ''}
        {charges.prices_include_vat === false ? t('portal.prices_exclude_vat') : t('portal.prices_include_vat')}
      </Text>
    </Stack>
  )
}

function Delivery({ delivery }) {
  const { t } = useTranslation()
  const deposit = delivery.destination === 'deposit'
  const items = [
    { title: t('portal.delivered_at'), description: formatDateTime(delivery.delivered_at) },
    { title: t('portal.molenda_kg'), description: formatKg(delivery.molenda_kg) },
    { title: t('portal.oil_returned_kg'), description: delivery.oil_returned_kg == null ? '—' : formatKg(delivery.oil_returned_kg) },
    { title: t('portal.amount_due_cash_gross'), description: delivery.amount_due_cash == null ? '—' : formatEuro(delivery.amount_due_cash) },
  ]
  return (
    <Paper withBorder p="md">
      <Stack gap="sm">
        <Group>
          <StatusBadge tone={deposit ? 'secondary' : 'success'} data-test-subj="portal-destination" data-destination={delivery.destination}>
            {t(`portal.destination.${deposit ? 'deposit' : 'immediate'}`)}
          </StatusBadge>
        </Group>
        <Group gap="xl" align="flex-start" wrap="wrap">
          <Box flex={1} miw={240}><Details items={items} testSubj="portal-delivery-details" /></Box>
          {deposit && <Stat title={t('portal.kept_kg')} value={formatKg(delivery.oil_kept_in_stock_kg)} testSubj="portal-kept-kg" />}
        </Group>
      </Stack>
    </Paper>
  )
}

function Oil({ oil }) {
  const { t } = useTranslation()
  if (!oil) return <Text size="sm" c="dimmed" data-test-subj="portal-no-oil">{t('portal.no_oil')}</Text>
  return (
    <Stack gap="xs">
      <Group gap="xl" wrap="wrap">
        <Stat title={t('portal.oil_kg')} value={oil.oil_kg == null ? '—' : formatKg(oil.oil_kg)} testSubj="portal-oil-kg" />
        <Stat title={t('portal.oil_liters')} value={formatLiters(oil.oil_liters)} testSubj="portal-oil-liters" />
        <Stat title={t('portal.yield')} value={oil.yield_percent == null ? '—' : formatPercent(oil.yield_percent, 2)} testSubj="portal-oil-yield" />
      </Group>
      {oil.completed_at && <Text size="xs" c="dimmed">{t('portal.completed_at', { date: formatDateTime(oil.completed_at) })}</Text>}
    </Stack>
  )
}

// The portal of the partita once the PIN is accepted: state, oil, weighings, charges, delivery,
// the receipt and "Exit". Only what the backend's allow-list sends (public_payloads.portal_*):
// masked name, no personal data, no credit or tank data.
export default function PortalDetails({ data, loading = false, error = null, downloading = false, onLogout, onReceipt }) {
  const { t } = useTranslation()
  const partita = data?.partita ?? null
  const eta = partita?.eta
  // in milling the start is the real one, already past
  const etaItems = [
    ...(eta?.estimated_start_at ? [partita.status === 'milling'
      ? { title: t('portal.steps.milling'), description: t('portal.milling_since', { time: formatTime(eta.estimated_start_at) }) }
      : { title: t('portal.eta_start'), description: formatDateTime(eta.estimated_start_at) }] : []),
    // an end already past (the page stays open): "a momenti", never a time gone by
    ...(eta?.estimated_end_at ? [{ title: t('portal.eta_end'), description: new Date(eta.estimated_end_at) <= new Date()
      ? t('public_queue.ending_soon') : formatDateTime(eta.estimated_end_at) }] : []),
  ]

  return (
    <Paper withBorder p="md" data-test-subj="portal-view">
      <Stack gap="lg">
        <Group justify="space-between" align="flex-start" gap="md" wrap="wrap">
          <Box>
            <Title order={2} size="h4" data-test-subj="portal-title">
              {partita ? t('portal.partita_title', { number: partita.queue_number, campaign: partita.campaign }) : t('portal.title')}
            </Title>
            {data?.customer && (
              <Text size="sm" c="dimmed" data-test-subj="portal-customer">{`${data.customer.customer_number} – ${data.customer.masked}`}</Text>
            )}
            {data?.receipt && (
              <Text size="xs" c="dimmed">{t('portal.receipt_label', { number: data.receipt.number, campaign: data.receipt.campaign })}</Text>
            )}
          </Box>
          <Group gap="sm">
            <Button variant="default" leftSection={<IconLogout size={16} />} onClick={onLogout} data-test-subj="portal-logout">{t('portal.logout')}</Button>
            <Button leftSection={<IconDownload size={16} />} onClick={onReceipt} loading={downloading} disabled={!data} data-test-subj="portal-receipt">
              {t('portal.receipt')}
            </Button>
          </Group>
        </Group>

        {error && <ErrorAlert error={error.message} data-test-subj="portal-error" data-code={error.code || undefined} />}

        {loading && !data && <Skeleton height={120} />}
        {data && (
          <>
            <Steps status={partita?.status} />
            {!partita && <Text size="sm" c="dimmed">{t('portal.no_partita')}</Text>}
            {etaItems.length > 0 && <Details items={etaItems} testSubj="portal-eta" />}
            {partita && (
              <Section title={t('portal.oil_title')} testSubj="portal-oil">
                <Oil oil={data.oil} />
              </Section>
            )}
            <Section title={t('portal.weighings_title')} testSubj="portal-weighings-section">
              <Weighings weighings={data.weighings || []} />
            </Section>
            {data.charges && (
              <Section title={t('portal.charges_title')} testSubj="portal-charges">
                <Charges charges={data.charges} />
              </Section>
            )}
            {data.delivery && (
              <Section title={t('portal.delivery_title')} testSubj="portal-delivery">
                <Delivery delivery={data.delivery} />
              </Section>
            )}
          </>
        )}
      </Stack>
    </Paper>
  )
}
