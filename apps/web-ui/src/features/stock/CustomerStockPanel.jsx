import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Box, Button, Group, NativeSelect, Paper, Skeleton, Stack, Table, Text, Title } from '@mantine/core'
import { IconPackageExport, IconRefresh } from '@tabler/icons-react'
import { can } from '../../capabilities'
import { apiFetch, describeError, onDataChanged } from '../../lib/api'
import { formatDateTime } from '../../lib/format'
import { DataTable, ErrorAlert, StatusBadge } from '../../ui'
import StockOperationFlyout from './StockOperationFlyout'
import { kgText, litersText, signedText, tankLabel } from './stockFormat'
import StockBottlingAction from '../bottling/StockBottlingAction'

// The "Conto deposito" tab of the customer edit drawer: the campaign, the balance in total and
// per tank, the statement with the tank's running balance, its totals, and the withdrawal with
// the customer filled in.
//   customerStockTab({ user, customer }) -> { id, labelKey, 'data-test-subj' } | null
//     the staff (can(user, 'stock.read')), on a saved customer
//   <CustomerStockPanel customer user />: the content of the tab while it is selected.
export function customerStockTab({ user, customer } = {}) {
  if (!customer?.id || !can(user, 'stock.read')) return null
  return { id: 'stock', labelKey: 'stock.tab', 'data-test-subj': 'stock-tab' }
}

const TOTALS = ['opening_kg', 'loaded_kg', 'transfers_kg', 'molenda_kg', 'withdrawn_kg', 'bottled_kg', 'losses_kg', 'adjustments_kg']
const SIGNED_TOTALS = new Set(['transfers_kg', 'adjustments_kg'])
const NO_TANKS = Object.freeze([])

function Balance({ value, description, loading, strong = false, 'data-test-subj': testSubj }) {
  return (
    <Paper withBorder p="xs" miw={140} data-test-subj={testSubj} aria-busy={loading || undefined}>
      <Text fw={650} size={strong ? 'lg' : 'md'} opacity={loading ? 0.5 : 1}>{value}</Text>
      <Text size="xs" c="dimmed">{description}</Text>
    </Paper>
  )
}

export default function CustomerStockPanel({ customer, user }) {
  const { t } = useTranslation()
  const [campaigns, setCampaigns] = useState(null)
  const [campaignsError, setCampaignsError] = useState(null)
  const [campaignId, setCampaignId] = useState('') // '': the current campaign, the server's default
  const [statement, setStatement] = useState(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState(null)
  const [withdrawing, setWithdrawing] = useState(false)
  const controller = useRef(null)
  const customerId = customer?.id

  const load = useCallback(async () => {
    if (!customerId) return
    controller.current?.abort()
    const request = new AbortController()
    controller.current = request
    setLoading(true)
    try {
      const query = campaignId ? `?campaign=${encodeURIComponent(campaignId)}` : ''
      const data = await apiFetch(`/customers/${customerId}/stock-statement/${query}`, { signal: request.signal })
      setStatement(data)
      setError(null)
    } catch (failure) {
      if (failure?.name === 'AbortError' || request.signal.aborted) return
      // a failed load is an error, never an empty deposit: what was on screen stays
      setError(describeError(failure, t('stock.statement.load_failed')))
    } finally {
      if (!request.signal.aborted) setLoading(false)
    }
  }, [customerId, campaignId, t])

  useEffect(() => {
    load()
    const stop = onDataChanged(['stock.'], () => load())
    return () => {
      stop()
      controller.current?.abort()
    }
  }, [load])

  useEffect(() => {
    const request = new AbortController()
    apiFetch('/campaigns/', { signal: request.signal })
      .then((data) => setCampaigns(Array.isArray(data) ? data : data?.results || []))
      .catch((failure) => {
        if (failure?.name === 'AbortError') return
        setCampaignsError(describeError(failure, t('stock.statement.campaigns_failed')))
      })
    return () => request.abort()
  }, [t])

  const shownCampaign = campaignId || (statement?.campaign?.id != null ? String(statement.campaign.id) : '')
  const campaignOptions = useMemo(() => {
    const list = campaigns ?? (statement?.campaign ? [statement.campaign] : [])
    return list.map((campaign) => ({ value: String(campaign.id), label: campaign.label }))
  }, [campaigns, statement])

  const movements = useMemo(() => statement?.movements ?? [], [statement])
  const columns = [
    { field: 'moved_at', name: t('stock.statement.date'), render: (value) => formatDateTime(value, { dateStyle: 'short' }) },
    { field: 'storage_tank', name: t('stock.statement.tank'), render: (value) => tankLabel(value) || '—' },
    {
      field: 'kind',
      name: t('stock.statement.kind'),
      render: (kind, movement) => (
        <Group gap={4} wrap="wrap">
          <span>{t(`stock.kinds.${kind}`, { defaultValue: kind })}</span>
          {movement.reversed_by_id && <StatusBadge tone="warning" data-test-subj="stock-statement-reversed">{t('stock.reversed')}</StatusBadge>}
        </Group>
      ),
    },
    { field: 'signed_kg', name: t('stock.statement.kg'), align: 'right', render: (value) => signedText(value) },
    { field: 'running_kg', name: t('stock.statement.running'), align: 'right', render: (value) => kgText(value) },
    { field: 'document_ref', name: t('stock.statement.reference'), render: (value, movement) => value || movement.reason || '—' },
  ]

  const totals = statement?.totals ?? {}
  return (
    <Stack gap="md" data-test-subj="stock-panel">
      <Group gap="md" align="flex-end" wrap="wrap">
        <NativeSelect
          label={t('stock.statement.campaign')}
          miw={200}
          data={[...(shownCampaign ? [] : [{ value: '', label: '', disabled: true }]), ...campaignOptions]}
          value={shownCampaign}
          onChange={(event) => setCampaignId(event.currentTarget.value)}
          disabled={campaignOptions.length === 0}
          description={campaignsError ?? undefined}
          data-test-subj="stock-campaign"
        />
        {can(user, 'stock.move') && (
          <Button variant="default" leftSection={<IconPackageExport size={16} />} onClick={() => setWithdrawing(true)} disabled={!statement} data-test-subj="stock-statement-withdraw">
            {t('stock.statement.withdraw')}
          </Button>
        )}
        <StockBottlingAction customer={customer} user={user} balances={statement?.tanks ?? NO_TANKS} onChanged={load} />
      </Group>
      {error && (
        <ErrorAlert error={error} data-test-subj="stock-statement-error">
          <Button mt="xs" size="xs" variant="outline" color="red" leftSection={<IconRefresh size={14} />} onClick={load} data-test-subj="stock-statement-retry">
            {t('stock.retry')}
          </Button>
        </ErrorAlert>
      )}
      {!statement && loading && !error && <Skeleton height={120} />}
      {statement && (
        <>
          <Group gap="md" wrap="wrap" align="stretch">
            <Balance value={kgText(statement.balance_kg)} description={t('stock.statement.balance_total')} loading={loading} strong data-test-subj="stock-balance-total" />
            {(statement.tanks || []).map((tank) => (
              <Balance
                key={tank.tank_id}
                value={kgText(tank.balance_kg)}
                description={t('stock.statement.balance_tank', { tank: tankLabel(tank), liters: litersText(tank.balance_liters) })}
                loading={loading}
                data-test-subj={`stock-balance-${tank.code}`}
              />
            ))}
          </Group>
          <Box data-test-subj="stock-statement">
            <DataTable
              items={movements}
              columns={columns}
              searchable={false}
              stickyHeader={false}
              loading={loading}
              caption={t('stock.statement.caption', { campaign: statement.campaign?.label ?? '' })}
              rowProps={(movement) => ({ 'data-test-subj': `stock-statement-row-${movement.id}` })}
              noItemsMessage={t('stock.statement.empty')}
            />
          </Box>
          <Title order={4} size="h6">{t('stock.statement.totals')}</Title>
          <Table variant="vertical" layout="fixed" withTableBorder maw={480} data-test-subj="stock-statement-totals">
            <Table.Tbody>
              {TOTALS.map((key) => (
                <Table.Tr key={key}>
                  <Table.Th>{t(`stock.totals.${key}`)}</Table.Th>
                  <Table.Td ta="right">{SIGNED_TOTALS.has(key) ? signedText(totals[key]) : kgText(totals[key])}</Table.Td>
                </Table.Tr>
              ))}
              <Table.Tr>
                <Table.Th fw={700}>{t('stock.totals.balance_kg')}</Table.Th>
                <Table.Td ta="right" fw={700}>{kgText(totals.balance_kg ?? statement.balance_kg)}</Table.Td>
              </Table.Tr>
            </Table.Tbody>
          </Table>
        </>
      )}
      {withdrawing && (
        <StockOperationFlyout
          kind="withdrawal"
          customer={{ id: customer.id, customer_number: statement?.customer_number || customer.customer_number }}
          balances={statement?.tanks || []}
          onClose={() => setWithdrawing(false)}
          onSaved={() => load()}
        />
      )}
    </Stack>
  )
}
