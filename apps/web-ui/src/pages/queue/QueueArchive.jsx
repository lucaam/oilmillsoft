import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { EuiBadge, EuiText } from '@elastic/eui'
import DataTable from '../../components/DataTable'
import { describeError, fetchAll } from '../../lib/api'
import { formatDateTime, formatKg } from '../../lib/format'
// F1 slot: OilSummary { ticket, batch }: kilos, litres and yield of the batch.
import OilSummary from '../../features/oil/OilSummary'

// The server's archive (`queue-tab-archive`): the partite completed or collected more than two
// days ago (scope=archived, as many as the settings say), in the standard list with the chips
// "Completate · Ritirate". It replaces the per-device "Archivia" (localStorage), which is gone.
export default function QueueArchive() {
  const { t } = useTranslation()
  const [tickets, setTickets] = useState(null)
  const [error, setError] = useState(null)
  const [loading, setLoading] = useState(true)
  const controller = useRef(null)

  const load = useCallback(async () => {
    controller.current?.abort()
    const request = new AbortController()
    controller.current = request
    setLoading(true)
    try {
      const data = await fetchAll('/queue-tickets/?scope=archived', { signal: request.signal })
      setTickets(data)
      setError(null)
    } catch (err) {
      if (err?.name === 'AbortError') return
      setError(describeError(err, t('queue.board.archive_failed')))
    } finally {
      if (controller.current === request) setLoading(false)
    }
  }, [t])

  useEffect(() => {
    load()
    return () => controller.current?.abort()
  }, [load])

  // search on number, code and name: flat fields of the row
  const items = useMemo(() => (tickets || []).map((ticket) => ({
    ...ticket,
    number_text: `#${ticket.queue_number}`,
    // an own partita (WH-P) has no customer: the mill's "Conto proprio"
    customer_number: ticket.account === 'own' ? t('purchases.account.own') : (ticket.customer?.customer_number ?? ''),
    customer_name: ticket.customer?.full_name ?? '',
  })), [tickets, t])

  const columns = useMemo(() => [
    { field: 'queue_number', name: '#', width: '5rem', render: (value) => `#${value}`, mobileOptions: { header: false, enlarge: true } },
    { field: 'customer_number', name: t('queue.board.archive_customer'), render: (value, row) => (row.customer_name ? `${value} · ${row.customer_name}` : value) },
    {
      field: 'status',
      name: t('queue.status_column'),
      render: (value) => <EuiBadge color={value === 'collected' ? 'hollow' : 'success'}>{t(`queue.board.lane.${value}`)}</EuiBadge>,
    },
    { field: 'olives_kg', name: t('queue.olives'), align: 'right', dataType: 'number', render: (value) => formatKg(value) },
    { id: 'oil', name: t('queue.board.archive_oil'), sortable: false, render: (row) => <OilSummary ticket={row} batch={row.batch} /> },
    { field: 'updated_at', name: t('queue.board.archive_updated'), dataType: 'date', render: (value) => formatDateTime(value) },
  ], [t])

  const quickFilters = useMemo(() => [
    { id: 'completed', label: t('queue.board.lane.completed'), clause: 'status:completed' },
    { id: 'collected', label: t('queue.board.lane.collected'), clause: 'status:collected' },
  ], [t])

  return (
    <div data-test-subj="queue-archive-list">
      <EuiText size="s" color="subdued"><p>{t('queue.archive_hint')}</p></EuiText>
      <DataTable
        tableId="queue-archive"
        items={items}
        columns={columns}
        quickFilters={quickFilters}
        loading={loading && tickets === null}
        error={error}
        onRetry={load}
        caption={t('queue.archive_section')}
        searchProps={{ placeholder: t('queue.board.archive_search'), 'data-test-subj': 'queue-archive-search' }}
        noItemsMessage={t('queue.board.archive_empty')}
        initialSort={{ field: 'updated_at', direction: 'desc' }}
        rowProps={(row) => ({ 'data-test-subj': 'queue-archive-row', 'data-ticket-id': row.id })}
      />
    </div>
  )
}
