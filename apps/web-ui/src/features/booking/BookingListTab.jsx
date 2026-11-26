import { useCallback, useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { useSearchParams } from 'react-router-dom'
import {
  EuiBadge,
  EuiBasicTable,
  EuiCallOut,
  EuiFieldSearch,
  EuiFieldText,
  EuiFlexGroup,
  EuiFlexItem,
  EuiFormRow,
  EuiIcon,
  EuiSelect,
  EuiSpacer,
  EuiToolTip,
} from '@elastic/eui'
import useLayoutMode, { TOUCH_TARGET } from '../../hooks/useLayoutMode'
import { onDataChanged } from '../../lib/api'
import { formatKg } from '../../lib/format'
import BookingFlyout from './BookingFlyout'
import { STATUSES, STATUS_COLORS, errorText, loadBookings, millDate, slotLabel } from './bookingApi'

const PAGE_SIZE = 25

// The bookings with their filters (WH-B §3.2): state (`?status=`, the staff's notification of a
// booking to confirm opens it on `pending_verification`), dates, line and a search on the code, the
// name and the customer (the STAFF and the tablet; never public). A row (`booking-row-<code>`)
// opens BookingFlyout. Server pagination (25 per page).
export default function BookingListTab({ user, overview }) {
  const { t } = useTranslation()
  const { touch } = useLayoutMode()
  const [params] = useSearchParams()
  const [status, setStatus] = useState(STATUSES.includes(params.get('status')) ? params.get('status') : '')
  const [from, setFrom] = useState('')
  const [to, setTo] = useState('')
  const [lineId, setLineId] = useState('')
  const [search, setSearch] = useState('')
  const [page, setPage] = useState(0)
  const [data, setData] = useState({ count: 0, results: [] })
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')
  const [opened, setOpened] = useState(null)
  const mounted = useRef(true)
  const target = touch ? TOUCH_TARGET : undefined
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

  const columns = [
    { field: 'code', name: t('booking.fields.code'), render: (code) => <strong>{code}</strong> },
    { name: t('booking.fields.slot'), render: (row) => `${millDate(row.slot.starts_at)} ${slotLabel(row.slot)}` },
    { name: t('booking.fields.line'), render: (row) => row.slot.line_name },
    { name: t('booking.fields.who'), render: (row) => (row.customer ? `${row.customer.customer_number} - ${row.customer.full_name}` : row.contact_name || '—') },
    { field: 'estimated_kg', name: t('booking.fields.estimated_kg'), render: (value) => formatKg(value, 0) },
    {
      field: 'status',
      name: t('booking.fields.status'),
      render: (value, row) => (
        <EuiFlexGroup gutterSize="xs" alignItems="center" responsive={false}>
          <EuiFlexItem grow={false}><EuiBadge color={STATUS_COLORS[value] || 'default'}>{t(`booking.status.${value}`)}</EuiBadge></EuiFlexItem>
          {(row.warnings || []).map((warning) => (
            <EuiFlexItem grow={false} key={warning.code}>
              <EuiToolTip content={t(`booking.warnings.${warning.code}`, { count: warning.count ?? 0 })}>
                <EuiIcon type="warning" color="warning" tabIndex={0} aria-label={t(`booking.warnings.${warning.code}`, { count: warning.count ?? 0 })} />
              </EuiToolTip>
            </EuiFlexItem>
          ))}
        </EuiFlexGroup>
      ),
    },
  ]

  const reset = (setter) => (event) => {
    setter(event.target.value)
    setPage(0)
  }

  return (
    <div data-test-subj="bookings-list">
      <EuiFlexGroup gutterSize="m" alignItems="flexEnd" wrap>
        <EuiFlexItem grow={false}>
          <EuiFormRow label={t('booking.fields.status')}>
            <EuiSelect value={status} onChange={reset(setStatus)} css={target} data-test-subj="bookings-list-status"
              options={[{ value: '', text: t('booking.list.all_statuses') }, ...STATUSES.map((value) => ({ value, text: t(`booking.status.${value}`) }))]} />
          </EuiFormRow>
        </EuiFlexItem>
        <EuiFlexItem grow={false}>
          <EuiFormRow label={t('booking.list.from')}>
            <EuiFieldText type="date" value={from} onChange={reset(setFrom)} css={target} data-test-subj="bookings-list-from" />
          </EuiFormRow>
        </EuiFlexItem>
        <EuiFlexItem grow={false}>
          <EuiFormRow label={t('booking.list.to')}>
            <EuiFieldText type="date" value={to} onChange={reset(setTo)} css={target} data-test-subj="bookings-list-to" />
          </EuiFormRow>
        </EuiFlexItem>
        <EuiFlexItem grow={false}>
          <EuiFormRow label={t('booking.fields.line')}>
            <EuiSelect value={lineId} onChange={reset(setLineId)} css={target} data-test-subj="bookings-list-line"
              options={[{ value: '', text: t('booking.day.all_lines') }, ...lines.map((line) => ({ value: String(line.id), text: `${line.code} - ${line.name}` }))]} />
          </EuiFormRow>
        </EuiFlexItem>
        <EuiFlexItem>
          <EuiFormRow label={t('booking.list.search')}>
            <EuiFieldSearch fullWidth incremental={false} placeholder={t('booking.list.search_placeholder')} css={target}
              onSearch={(value) => { setSearch(value); setPage(0) }} data-test-subj="bookings-list-search" />
          </EuiFormRow>
        </EuiFlexItem>
      </EuiFlexGroup>
      <EuiSpacer size="m" />
      {error && <><EuiCallOut color="danger" iconType="error" title={error} data-test-subj="bookings-list-error" /><EuiSpacer size="m" /></>}
      <EuiBasicTable
        items={data.results}
        columns={columns}
        loading={loading}
        noItemsMessage={t('booking.list.empty')}
        rowProps={(row) => ({
          'data-test-subj': `booking-row-${row.code}`,
          onClick: () => setOpened(row.id),
          style: { cursor: 'pointer', ...(touch ? { minHeight: 48 } : {}) },
        })}
        pagination={{ pageIndex: page, pageSize: PAGE_SIZE, totalItemCount: data.count, showPerPageOptions: false }}
        onChange={({ page: next }) => next && setPage(next.index)}
        data-test-subj="bookings-list-table"
      />
      {opened && <BookingFlyout bookingId={opened} user={user} onClose={() => setOpened(null)} onChanged={load} />}
    </div>
  )
}
