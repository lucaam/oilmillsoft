import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Box, Button, Group, Progress, Stack, Text } from '@mantine/core'
import { IconEye, IconPlus } from '@tabler/icons-react'
import { can } from '../../capabilities'
import { fetchAll, onDataChanged } from '../../lib/api'
import { formatDateTime, toNumber } from '../../lib/format'
import OnlineOnly from '../../offline/OnlineOnly'
import { DataTable, EmptyState, StatusBadge, notify } from '../../ui'
import { bottlingErrorText, customerLabel, litersText } from './bottlingModel'
import OrderFlyout, { STATUS_TONES } from './OrderFlyout'
import OrderFormFlyout, { warningsText } from './OrderFormFlyout'

// The requests with the litres given back over the expected ones, the chips per status, a new
// request (can(user, 'bottling.write')) and the drawer of a request, open from the start for
// `focusOrderId` (onFocusClosed() once that one is closed). Reloads on the `bottling.` and
// `stock.` events.
export default function OrdersTab({ user, focusOrderId = null, onFocusClosed }) {
  const { t } = useTranslation()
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
    { field: 'requested_at', name: t('bottling.orders.requested_at'), dataType: 'date', render: (value) => formatDateTime(value, { dateStyle: 'short' }) },
    { field: 'status', name: t('bottling.orders.status'), render: (status) => <StatusBadge tone={STATUS_TONES[status]}>{t(`bottling.status.${status}`)}</StatusBadge> },
    { field: 'expected_number', name: t('bottling.orders.expected'), align: 'right', render: (_value, order) => litersText(order.expected_liters) },
    {
      field: 'returned_liters', name: t('bottling.orders.returned'), sortable: false,
      render: (value, order) => {
        const expected = toNumber(order.expected_liters) ?? 0
        const returned = toNumber(value) ?? 0
        return (
          <Stack gap={2} miw={96} data-test-subj={`bottling-order-progress-${order.id}`}>
            <Text size="xs">{litersText(value)}</Text>
            <Progress size="sm" color="green" value={expected > 0 ? Math.min(100, (returned / expected) * 100) : 0} aria-label={t('bottling.orders.returned')} />
          </Stack>
        )
      },
    },
    { field: 'lots_text', name: t('bottling.orders.lots') },
  ]

  return (
    <Stack gap="md">
      {can(user, 'bottling.write') && (
        <Group justify="flex-end">
          <OnlineOnly>
            <Button leftSection={<IconPlus size={16} />} onClick={() => setCreating(true)} data-test-subj="bottling-order-new">{t('bottling.orders.new')}</Button>
          </OnlineOnly>
        </Group>
      )}
      <Box data-test-subj="bottling-orders-table">
        <DataTable
          tableId="bottling-orders"
          loading={loading && orders.length === 0}
          error={error && orders.length === 0 ? error : undefined}
          onRetry={load}
          items={items}
          columns={columns}
          quickFilters={['open', 'closed', 'cancelled'].map((status) => ({ id: status, label: t(`bottling.status.${status}`), clause: `status:${status}` }))}
          primaryAction={(order) => ({ name: t('bottling.orders.open'), icon: IconEye, onClick: () => setOpenId(order.id), 'data-test-subj': 'bottling-order-open' })}
          rowHeader="customer_text"
          caption={t('bottling.orders.caption')}
          searchProps={{ placeholder: t('bottling.orders.search') }}
          initialSort={{ field: 'id', direction: 'desc' }}
          noItemsMessage={<EmptyState title={t('bottling.orders.empty')} description={t('bottling.orders.empty_hint')} compact />}
          rowProps={(order) => ({ 'data-test-subj': `bottling-order-row-${order.id}` })}
        />
      </Box>
      {openId && (
        <OrderFlyout orderId={openId} user={user} onChanged={load} onClose={() => {
          if (openId === focusOrderId) onFocusClosed?.()
          setOpenId(null)
        }} />
      )}
      {creating && (
        <OrderFormFlyout onClose={() => setCreating(false)} onSaved={(order, warnings) => {
          notify.success(t('bottling.form.saved', { id: order?.id ?? '' }), warningsText(t, warnings) || undefined)
          load()
          if (order?.id) setOpenId(order.id)
        }} />
      )}
    </Stack>
  )
}
