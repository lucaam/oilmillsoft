import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { EuiBadge, EuiButton, EuiEmptyPrompt, EuiFlexGroup, EuiFlexItem, EuiProgress, EuiSpacer } from '@elastic/eui'
import DataTable from '../../components/DataTable'
import { can } from '../../capabilities'
import useLayoutMode, { TOUCH_TARGET } from '../../hooks/useLayoutMode'
import { fetchAll, onDataChanged } from '../../lib/api'
import { formatDateTime, toNumber } from '../../lib/format'
import { useNotificationContext } from '../../notifications/NotificationProvider'
import OnlineOnly from '../../offline/OnlineOnly'
import { bottlingErrorText, customerLabel, litersText } from './bottlingModel'
import OrderFlyout, { STATUS_COLORS } from './OrderFlyout'
import OrderFormFlyout, { warningsText } from './OrderFormFlyout'

// "Richieste" (`bottling-tab-orders`, docs/specs/amministrazione-sian-pacchetti.md §8.5): the
// table of the requests (`bottling-orders-table`, rows `bottling-order-row-<id>`) with the litres
// given back over the expected ones (EuiProgress), the chips per status, "Nuova richiesta"
// (`bottling-order-new`, can(user, 'bottling.write')) and the flyout of a request
// (`bottling-order-open`). Reloads on the `bottling.` and `stock.` events.
export default function OrdersTab({ user, focusOrderId = null }) {
  const { t } = useTranslation()
  const { addToast } = useNotificationContext()
  const { touch } = useLayoutMode()
  const target = touch ? TOUCH_TARGET : undefined
  const [orders, setOrders] = useState([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState(null)
  const [openId, setOpenId] = useState(focusOrderId)
  const [creating, setCreating] = useState(false)
  const controller = useRef(null)

  const load = useCallback(async () => {
    controller.current?.abort()
    const request = new AbortController()
    controller.current = request
    setLoading(true)
    try {
      const list = await fetchAll('/bottling/orders/', { signal: request.signal })
      setOrders(list)
      setError(null)
    } catch (failure) {
      if (failure?.name === 'AbortError' || request.signal.aborted) return
      setError(bottlingErrorText(t, failure, 'bottling.orders.load_failed'))
    } finally {
      if (!request.signal.aborted) setLoading(false)
    }
  }, [t])

  useEffect(() => {
    load()
    const stop = onDataChanged(['bottling.', 'stock.'], () => load())
    return () => {
      stop()
      controller.current?.abort()
    }
  }, [load])

  const items = useMemo(() => orders.map((order) => ({
    ...order,
    customer_text: customerLabel(order.customer),
    lots_text: order.runs.filter((run) => !run.reversed_at).map((run) => run.lot_code).join(', '),
    expected_number: toNumber(order.expected_liters) ?? 0,
  })), [orders])

  const columns = [
    { field: 'id', name: '#', width: '4rem' },
    { field: 'customer_text', name: t('bottling.orders.customer') },
    { field: 'requested_at', name: t('bottling.orders.requested_at'), render: (value) => formatDateTime(value, { dateStyle: 'short' }) },
    { field: 'status', name: t('bottling.orders.status'), render: (status) => <EuiBadge color={STATUS_COLORS[status] ?? 'default'}>{t(`bottling.status.${status}`)}</EuiBadge> },
    { field: 'expected_number', name: t('bottling.orders.expected'), align: 'right', render: (_value, order) => litersText(order.expected_liters) },
    {
      field: 'returned_liters', name: t('bottling.orders.returned'), sortable: false,
      render: (value, order) => (
        <EuiProgress value={Math.min(toNumber(value) ?? 0, toNumber(order.expected_liters) || 0)} max={toNumber(order.expected_liters) || 1} size="s"
          color="success" valueText={litersText(value)} label="" data-test-subj={`bottling-order-progress-${order.id}`} />
      ),
    },
    { field: 'lots_text', name: t('bottling.orders.lots') },
  ]

  return (
    <>
      <EuiFlexGroup justifyContent="flexEnd" responsive={false}>
        {can(user, 'bottling.write') && (
          <EuiFlexItem grow={false}>
            <OnlineOnly>
              <EuiButton fill iconType="plus" onClick={() => setCreating(true)} css={target} data-test-subj="bottling-order-new">{t('bottling.orders.new')}</EuiButton>
            </OnlineOnly>
          </EuiFlexItem>
        )}
      </EuiFlexGroup>
      <EuiSpacer size="m" />
      <div data-test-subj="bottling-orders-table">
        <DataTable
          tableId="bottling-orders"
          loading={loading && orders.length === 0}
          error={error && orders.length === 0 ? error : undefined}
          onRetry={load}
          items={items}
          columns={columns}
          quickFilters={['open', 'closed', 'cancelled'].map((status) => ({ id: status, label: t(`bottling.status.${status}`), clause: `status:${status}` }))}
          primaryAction={(order) => ({ name: t('bottling.orders.open'), icon: 'inspect', onClick: () => setOpenId(order.id), 'data-test-subj': 'bottling-order-open' })}
          rowHeader="customer_text"
          caption={t('bottling.orders.caption')}
          searchProps={{ placeholder: t('bottling.orders.search') }}
          initialSort={{ field: 'id', direction: 'desc' }}
          noItemsMessage={<EuiEmptyPrompt iconType="package" title={<h2>{t('bottling.orders.empty')}</h2>} body={<p>{t('bottling.orders.empty_hint')}</p>} />}
          rowProps={(order) => ({ 'data-test-subj': `bottling-order-row-${order.id}` })}
        />
      </div>
      {openId && <OrderFlyout orderId={openId} user={user} onClose={() => setOpenId(null)} onChanged={load} />}
      {creating && (
        <OrderFormFlyout onClose={() => setCreating(false)} onSaved={(order, warnings) => {
          addToast({ title: t('bottling.form.saved', { id: order?.id ?? '' }), text: warningsText(t, warnings) || undefined, color: 'success' })
          load()
          if (order?.id) setOpenId(order.id)
        }} />
      )}
    </>
  )
}
