import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { useSearchParams } from 'react-router-dom'
import { Box, Group, NativeSelect, Pagination, Stack, TextInput, Tooltip } from '@mantine/core'
import { IconAlertTriangle, IconSearch } from '@tabler/icons-react'
import { onDataChanged } from '../../lib/api'
import { formatKg } from '../../lib/format'
import { DataTable, DateField, ErrorAlert, StatusBadge } from '../../ui'
import BookingFlyout from './BookingFlyout'
import { STATUSES, STATUS_TONES, errorText, loadBookings, millDate, slotLabel } from './bookingApi'

// a server page that fits the list without a second pager of its own
const PAGE_SIZE = 10

// The bookings with their filters: state (`?status=`: the staff's notification of a booking to
// confirm opens it on `pending_verification`), dates, line and a search on the code, the name and
// the customer. A row opens its booking. Server pagination.
export default function BookingListTab({ user, overview }) {
  const { t } = useTranslation()
  const [params] = useSearchParams()
  const [status, setStatus] = useState(STATUSES.includes(params.get('status')) ? params.get('status') : '')
  const [from, setFrom] = useState('')
  const [to, setTo] = useState('')
  const [lineId, setLineId] = useState('')
  const [text, setText] = useState('')
  const [search, setSearch] = useState('')
  const [page, setPage] = useState(0)
  const [data, setData] = useState({ count: 0, results: [] })
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')
  const [opened, setOpened] = useState(null)
  const mounted = useRef(true)
  const lines = overview?.lines || []

  const load = useCallback(async () => {
    setLoading(true)
    setError('')
    try {
      const result = await loadBookings({ status, from, to, line: lineId, search, page: page + 1, page_size: PAGE_SIZE })
      if (mounted.current) setData({ count: result?.count ?? 0, results: result?.results ?? [] })
    } catch (failure) {
      if (mounted.current) setError(errorText(failure, 'booking.list.load_failed'))
    } finally {
      if (mounted.current) setLoading(false)
    }
  }, [status, from, to, lineId, search, page])

  useEffect(() => {
    mounted.current = true
    load()
    const stop = onDataChanged(['booking'], load)
    return () => {
      mounted.current = false
      stop()
    }
  }, [load])

  const columns = useMemo(() => [
    { field: 'code', name: t('booking.fields.code'), sortable: false, render: (code) => <strong>{code}</strong> },
    { id: 'slot', name: t('booking.fields.slot'), render: (row) => `${millDate(row.slot.starts_at)} ${slotLabel(row.slot)}` },
    { id: 'line', name: t('booking.fields.line'), render: (row) => row.slot.line_name },
    { id: 'who', name: t('booking.fields.who'), render: (row) => (row.customer ? `${row.customer.customer_number} - ${row.customer.full_name}` : row.contact_name || '—') },
    { field: 'estimated_kg', name: t('booking.fields.estimated_kg'), align: 'right', sortable: false, render: (value) => formatKg(value, 0) },
    {
      field: 'status',
      name: t('booking.fields.status'),
      sortable: false,
      render: (value, row) => (
        <Group gap={4} align="center" wrap="nowrap">
          <StatusBadge tone={STATUS_TONES[value] || 'neutral'}>{t(`booking.status.${value}`)}</StatusBadge>
          {(row.warnings || []).map((warning) => {
            const label = t(`booking.warnings.${warning.code}`, { count: warning.count ?? 0 })
            return (
              <Tooltip key={warning.code} label={label}>
                <Box component="span" tabIndex={0} aria-label={label} c="var(--app-text-warning)" style={{ display: 'inline-flex' }}><IconAlertTriangle size={16} /></Box>
              </Tooltip>
            )
          })}
        </Group>
      ),
    },
  ], [t])

  const reset = (setter) => (value) => {
    setter(value)
    setPage(0)
  }
  const runSearch = (value) => {
    setSearch(value)
    setPage(0)
  }
  const pages = Math.ceil(data.count / PAGE_SIZE)

  return (
    <Stack gap="md" data-test-subj="bookings-list">
      <Group gap="sm" align="flex-end" wrap="wrap">
        <NativeSelect
          label={t('booking.fields.status')}
          value={status}
          onChange={(event) => reset(setStatus)(event.currentTarget.value)}
          data={[{ value: '', label: t('booking.list.all_statuses') }, ...STATUSES.map((value) => ({ value, label: t(`booking.status.${value}`) }))]}
          data-test-subj="bookings-list-status"
        />
        <DateField label={t('booking.list.from')} value={from} onChange={reset(setFrom)} data-test-subj="bookings-list-from" />
        <DateField label={t('booking.list.to')} value={to} onChange={reset(setTo)} data-test-subj="bookings-list-to" />
        <NativeSelect
          label={t('booking.fields.line')}
          value={lineId}
          onChange={(event) => reset(setLineId)(event.currentTarget.value)}
          data={[{ value: '', label: t('booking.day.all_lines') }, ...lines.map((line) => ({ value: String(line.id), label: `${line.code} - ${line.name}` }))]}
          data-test-subj="bookings-list-line"
        />
        <TextInput
          flex="1 1 14rem"
          label={t('booking.list.search')}
          placeholder={t('booking.list.search_placeholder')}
          leftSection={<IconSearch size={16} />}
          inputMode="search"
          enterKeyHint="search"
          autoComplete="off"
          value={text}
          onChange={(event) => {
            const value = event.currentTarget.value
            setText(value)
            if (value === '' && search !== '') runSearch('')
          }}
          onKeyDown={(event) => { if (event.key === 'Enter') runSearch(text.trim()) }}
          data-test-subj="bookings-list-search"
        />
      </Group>
      <ErrorAlert error={error} data-test-subj="bookings-list-error" />
      <Box data-test-subj="bookings-list-table">
        <DataTable
          items={data.results}
          columns={columns}
          loading={loading}
          searchable={false}
          noItemsMessage={t('booking.list.empty')}
          rowProps={(row) => ({
            'data-test-subj': `booking-row-${row.code}`,
            onClick: () => setOpened(row.id),
            style: { cursor: 'pointer' },
          })}
        />
      </Box>
      {pages > 1 && (
        <Group justify="flex-end">
          <Pagination total={pages} value={page + 1} onChange={(value) => setPage(value - 1)} data-test-subj="bookings-list-pagination" />
        </Group>
      )}
      {opened && <BookingFlyout bookingId={opened} user={user} onClose={() => setOpened(null)} onChanged={load} />}
    </Stack>
  )
}
