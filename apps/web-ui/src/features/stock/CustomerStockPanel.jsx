import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import {
  EuiBadge,
  EuiBasicTable,
  EuiButton,
  EuiCallOut,
  EuiDescriptionList,
  EuiFlexGroup,
  EuiFlexItem,
  EuiFormRow,
  EuiPanel,
  EuiSelect,
  EuiSkeletonText,
  EuiSpacer,
  EuiStat,
  EuiText,
} from '@elastic/eui'
import { can } from '../../capabilities'
import useLayoutMode, { TOUCH_TARGET } from '../../hooks/useLayoutMode'
import { apiFetch, describeError, onDataChanged } from '../../lib/api'
import { formatDateTime } from '../../lib/format'
import StockOperationFlyout from './StockOperationFlyout'
import { kgText, litersText, signedText, tankLabel } from './stockFormat'
// wave F (amministrazione-sian-pacchetti.md §2 F0, §8.5): the bottling request from the deposit
import StockBottlingAction from '../bottling/StockBottlingAction'

// The "Conto deposito" tab of the customer edit flyout (docs/specs/amministrazione-sian-
// pacchetti.md §4.3 "Estratto del conto deposito", §4.5): campaign selector (`stock-campaign`),
// the balance in total (`stock-balance-total`) and per tank (`stock-balance-<tankCode>`), the
// statement `stock-statement` (rows `stock-statement-row-<movementId>`, ascending, with the
// tank's running balance), its totals, and `stock-statement-withdraw` (the withdrawal flyout
// with the customer filled in). Owner: F6+ADM-2.
//   customerStockTab({ user, customer }) -> { id, labelKey, 'data-test-subj' } | null
//     the staff (can(user, 'stock.read')), on a saved customer. It comes after the
//     "Contabilità" and "Conformità" tabs.
//   <CustomerStockPanel customer user onChanged />: the content of the tab while it is selected.
export function customerStockTab({ user, customer } = {}) {
  if (!customer?.id || !can(user, 'stock.read')) return null
  return { id: 'stock', labelKey: 'stock.tab', 'data-test-subj': 'stock-tab' }
}

const TOTALS = ['opening_kg', 'loaded_kg', 'transfers_kg', 'molenda_kg', 'withdrawn_kg', 'bottled_kg', 'losses_kg', 'adjustments_kg']
const SIGNED_TOTALS = new Set(['transfers_kg', 'adjustments_kg'])
const NO_TANKS = Object.freeze([])

export default function CustomerStockPanel({ customer, user }) {
  const { t } = useTranslation()
  const { touch } = useLayoutMode()
  const [campaigns, setCampaigns] = useState(null)
  const [campaignsError, setCampaignsError] = useState(null)
  const [campaignId, setCampaignId] = useState('') // '': the current campaign, the server's default
  const [statement, setStatement] = useState(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState(null)
  const [withdrawing, setWithdrawing] = useState(false)
  const controller = useRef(null)
  const target = touch ? TOUCH_TARGET : undefined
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
    return list.map((campaign) => ({ value: String(campaign.id), text: campaign.label }))
  }, [campaigns, statement])

  const movements = useMemo(() => statement?.movements ?? [], [statement])
  const columns = [
    { field: 'moved_at', name: t('stock.statement.date'), render: (value) => formatDateTime(value, { dateStyle: 'short' }) },
    { field: 'storage_tank', name: t('stock.statement.tank'), render: (value) => tankLabel(value) || '—' },
    {
      field: 'kind',
      name: t('stock.statement.kind'),
      render: (kind, movement) => (
        <EuiFlexGroup gutterSize="xs" alignItems="center" wrap responsive={false}>
          <EuiFlexItem grow={false}>{t(`stock.kinds.${kind}`, { defaultValue: kind })}</EuiFlexItem>
          {movement.reversed_by_id && (
            <EuiFlexItem grow={false}><EuiBadge color="warning" data-test-subj="stock-statement-reversed">{t('stock.reversed')}</EuiBadge></EuiFlexItem>
          )}
        </EuiFlexGroup>
      ),
    },
    { field: 'signed_kg', name: t('stock.statement.kg'), align: 'right', render: (value) => signedText(value) },
    { field: 'running_kg', name: t('stock.statement.running'), align: 'right', render: (value) => kgText(value) },
    { field: 'document_ref', name: t('stock.statement.reference'), render: (value, movement) => value || movement.reason || '—' },
  ]

  const totals = statement?.totals ?? {}
  return (
    <div data-test-subj="stock-panel">
      <EuiFlexGroup gutterSize="m" alignItems="flexEnd" wrap responsive={false}>
        <EuiFlexItem css={{ minWidth: 200 }}>
          <EuiFormRow label={t('stock.statement.campaign')} fullWidth helpText={campaignsError ?? undefined}>
            <EuiSelect
              fullWidth
              options={campaignOptions}
              value={shownCampaign}
              hasNoInitialSelection={!shownCampaign}
              onChange={(event) => setCampaignId(event.target.value)}
              disabled={campaignOptions.length === 0}
              data-test-subj="stock-campaign"
            />
          </EuiFormRow>
        </EuiFlexItem>
        {can(user, 'stock.move') && (
          <EuiFlexItem grow={false}>
            <EuiButton iconType="exportAction" onClick={() => setWithdrawing(true)} css={target} isDisabled={!statement} data-test-subj="stock-statement-withdraw">
              {t('stock.statement.withdraw')}
            </EuiButton>
          </EuiFlexItem>
        )}
        <StockBottlingAction customer={customer} user={user} balances={statement?.tanks ?? NO_TANKS} onChanged={load} />
      </EuiFlexGroup>
      <EuiSpacer size="m" />
      {error && (
        <>
          <EuiCallOut color="danger" iconType="error" size="s" title={error} data-test-subj="stock-statement-error">
            <EuiButton size="s" color="danger" iconType="refresh" onClick={load} css={target} data-test-subj="stock-statement-retry">{t('stock.retry')}</EuiButton>
          </EuiCallOut>
          <EuiSpacer size="m" />
        </>
      )}
      {!statement && loading && !error && <EuiSkeletonText lines={5} />}
      {statement && (
        <>
          <EuiFlexGroup gutterSize="m" wrap responsive={false}>
            <EuiFlexItem grow={false} css={{ minWidth: 160 }}>
              <EuiPanel hasBorder paddingSize="s">
                <EuiStat title={kgText(statement.balance_kg)} description={t('stock.statement.balance_total')} titleSize="s" isLoading={loading} data-test-subj="stock-balance-total" />
              </EuiPanel>
            </EuiFlexItem>
            {(statement.tanks || []).map((tank) => (
              <EuiFlexItem grow={false} key={tank.tank_id} css={{ minWidth: 140 }}>
                <EuiPanel hasBorder paddingSize="s">
                  <EuiStat
                    title={kgText(tank.balance_kg)}
                    description={t('stock.statement.balance_tank', { tank: tankLabel(tank), liters: litersText(tank.balance_liters) })}
                    titleSize="xs"
                    isLoading={loading}
                    data-test-subj={`stock-balance-${tank.code}`}
                  />
                </EuiPanel>
              </EuiFlexItem>
            ))}
          </EuiFlexGroup>
          <EuiSpacer size="m" />
          <EuiBasicTable
            tableCaption={t('stock.statement.caption', { campaign: statement.campaign?.label ?? '' })}
            items={movements}
            columns={columns}
            itemId="id"
            rowProps={(movement) => ({ 'data-test-subj': `stock-statement-row-${movement.id}` })}
            noItemsMessage={t('stock.statement.empty')}
            loading={loading}
            responsiveBreakpoint="s"
            data-test-subj="stock-statement"
          />
          <EuiSpacer size="m" />
          <EuiText size="s"><h4>{t('stock.statement.totals')}</h4></EuiText>
          <EuiSpacer size="xs" />
          <EuiDescriptionList
            type="column"
            compressed
            data-test-subj="stock-statement-totals"
            listItems={[
              ...TOTALS.map((key) => ({ title: t(`stock.totals.${key}`), description: SIGNED_TOTALS.has(key) ? signedText(totals[key]) : kgText(totals[key]) })),
              { title: <strong>{t('stock.totals.balance_kg')}</strong>, description: <strong>{kgText(totals.balance_kg ?? statement.balance_kg)}</strong> },
            ]}
          />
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
    </div>
  )
}
