import { useCallback, useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import {
  EuiBadge,
  EuiButton,
  EuiButtonIcon,
  EuiCallOut,
  EuiEmptyPrompt,
  EuiFieldText,
  EuiFlexGrid,
  EuiFlexGroup,
  EuiFlexItem,
  EuiFormRow,
  EuiIcon,
  EuiLoadingSpinner,
  EuiPanel,
  EuiProgress,
  EuiSelect,
  EuiSpacer,
  EuiText,
  EuiTitle,
  EuiToolTip,
} from '@elastic/eui'
import { can } from '../../capabilities'
import useLayoutMode, { TOUCH_TARGET } from '../../hooks/useLayoutMode'
import { onDataChanged } from '../../lib/api'
import { formatKg, millToday } from '../../lib/format'
import { useNotificationContext } from '../../notifications/NotificationProvider'
import OnlineOnly from '../../offline/OnlineOnly'
import BookingFlyout from './BookingFlyout'
import CheckInModal from './CheckInModal'
import NewBookingFlyout from './NewBookingFlyout'
import { AVAILABILITY_COLORS, STATUS_COLORS, addDays, errorText, loadBookings, loadSlots, slotLabel } from './bookingApi'

const REFRESH_MS = 60_000

// The day of the bookings (WH-B §3.2): for the chosen day and line, the slots with their capacity,
// the kilos confirmed and those waiting (`bookings-slot-<HH:MM>`), and the bookings of the day in
// slot order (`bookings-day-row-<code>`), each with its state, warnings and the check-in
// (`bookings-checkin-<code>`, can(user, 'booking.checkin'): the office and the tablet, 48 px targets
// on a touch device). The office opens a booking (BookingFlyout) and types a new one
// (`bookings-new`, NewBookingFlyout, booking.manage). Reloads on the staff's `booking.` events, the
// queue's and every minute (the tablet has no staff socket).
export default function BookingDayTab({ user, overview, onOverviewChanged }) {
  const { t } = useTranslation()
  const { touch } = useLayoutMode()
  const { addToast } = useNotificationContext()
  const [day, setDay] = useState(millToday())
  const [lineId, setLineId] = useState('')
  const [slots, setSlots] = useState([])
  const [bookings, setBookings] = useState(null)
  const [error, setError] = useState('')
  const [opened, setOpened] = useState(null)
  const [checkingIn, setCheckingIn] = useState(null)
  const [creating, setCreating] = useState(null)
  const mounted = useRef(true)
  const manage = can(user, 'booking.manage')
  const target = touch ? TOUCH_TARGET : undefined
  const lines = overview?.lines || []

  const load = useCallback(async () => {
    setError('')
    try {
      const query = { from: day, to: day, ...(lineId ? { line: lineId } : {}) }
      const [slotData, bookingData] = await Promise.all([
        loadSlots(query),
        loadBookings({ date: day, page_size: 200, ...(lineId ? { line: lineId } : {}) }),
      ])
      if (!mounted.current) return
      setSlots(slotData?.results || [])
      setBookings((bookingData?.results || []).filter((item) => !item.status.startsWith('cancelled')))
    } catch (failure) {
      if (mounted.current) setError(errorText(failure, 'booking.day.load_failed'))
    }
  }, [day, lineId])

  useEffect(() => {
    mounted.current = true
    load()
    const timer = window.setInterval(load, REFRESH_MS)
    const stop = onDataChanged(['booking', 'queue.'], load)
    return () => {
      mounted.current = false
      window.clearInterval(timer)
      stop()
    }
  }, [load])

  const checkedIn = (booking) => {
    setCheckingIn(null)
    addToast({
      color: 'success',
      title: booking.queue_ticket
        ? t('booking.checkin.done_queued', { code: booking.code, number: booking.queue_ticket.queue_number })
        : t('booking.checkin.done_waiting', { code: booking.code }),
    })
    load()
  }

  const lineName = (id) => lines.find((line) => line.id === id)?.name || ''

  return (
    <div data-test-subj="bookings-day">
      <EuiFlexGroup gutterSize="m" alignItems="flexEnd" wrap responsive={false}>
        <EuiFlexItem grow={false}>
          <EuiButtonIcon iconType="arrowLeft" display="base" size="m" css={target} aria-label={t('booking.day.previous')}
            onClick={() => setDay((value) => addDays(value, -1))} data-test-subj="bookings-day-previous" />
        </EuiFlexItem>
        <EuiFlexItem grow={false}>
          <EuiFormRow label={t('booking.fields.day')}>
            <EuiFieldText type="date" value={day} onChange={(event) => event.target.value && setDay(event.target.value)} css={target}
              data-test-subj="bookings-day-date" />
          </EuiFormRow>
        </EuiFlexItem>
        <EuiFlexItem grow={false}>
          <EuiButtonIcon iconType="arrowRight" display="base" size="m" css={target} aria-label={t('booking.day.next')}
            onClick={() => setDay((value) => addDays(value, 1))} data-test-subj="bookings-day-next" />
        </EuiFlexItem>
        <EuiFlexItem grow={false}>
          <EuiButton size="m" css={target} onClick={() => setDay(millToday())} data-test-subj="bookings-day-today">{t('booking.day.today')}</EuiButton>
        </EuiFlexItem>
        <EuiFlexItem grow={false}>
          <EuiFormRow label={t('booking.fields.line')}>
            <EuiSelect value={lineId} onChange={(event) => setLineId(event.target.value)} css={target} data-test-subj="bookings-day-line"
              options={[{ value: '', text: t('booking.day.all_lines') }, ...lines.map((line) => ({ value: String(line.id), text: `${line.code} - ${line.name}` }))]} />
          </EuiFormRow>
        </EuiFlexItem>
        {manage && (
          <EuiFlexItem grow={false}>
            <OnlineOnly>
              <EuiButton fill iconType="plusInCircle" css={target} onClick={() => setCreating({ day, line_id: lineId || undefined })}
                data-test-subj="bookings-new">{t('booking.new.open')}</EuiButton>
            </OnlineOnly>
          </EuiFlexItem>
        )}
      </EuiFlexGroup>
      <EuiSpacer size="m" />
      {error && <><EuiCallOut color="danger" iconType="error" title={error} data-test-subj="bookings-day-error" /><EuiSpacer size="m" /></>}

      <EuiTitle size="xs"><h3>{t('booking.day.slots')}</h3></EuiTitle>
      <EuiSpacer size="s" />
      {slots.length === 0 ? (
        <EuiText size="s" color="subdued" data-test-subj="bookings-day-no-slots"><p>{t('booking.day.no_slots')}</p></EuiText>
      ) : (
        <EuiFlexGrid columns={touch ? 2 : 4} gutterSize="s" data-test-subj="bookings-day-slots">
          {slots.map((slot) => {
            const limit = Number(slot.limit_kg) || 0
            const label = slotLabel(slot)
            return (
              <EuiFlexItem key={`${slot.line_id}-${slot.starts_at}`}>
                <EuiPanel hasBorder paddingSize="s" data-test-subj={`bookings-slot-${label.slice(0, 5)}`} data-line={slot.line_id}
                  onClick={manage && !slot.closed && !slot.past ? () => setCreating({ day, line_id: slot.line_id, starts_at: slot.starts_at }) : undefined}>
                  <EuiFlexGroup gutterSize="xs" alignItems="center" responsive={false}>
                    <EuiFlexItem><EuiText size="s"><strong>{label}</strong>{!lineId && lines.length > 1 ? ` · ${lineName(slot.line_id)}` : ''}</EuiText></EuiFlexItem>
                    <EuiFlexItem grow={false}>
                      {slot.closed
                        ? <EuiBadge color="default">{t('booking.day.closed')}</EuiBadge>
                        : <EuiBadge color={AVAILABILITY_COLORS[slot.availability]}>{t(`booking.availability.${slot.availability}`)}</EuiBadge>}
                    </EuiFlexItem>
                  </EuiFlexGroup>
                  <EuiSpacer size="xs" />
                  <EuiProgress value={Math.min(Number(slot.confirmed_kg) || 0, limit)} max={limit || 1} size="s"
                    color={AVAILABILITY_COLORS[slot.availability] || 'primary'} />
                  <EuiText size="xs" color="subdued">
                    <p>
                      {t('booking.day.kilos', { confirmed: formatKg(slot.confirmed_kg, 0), limit: formatKg(slot.limit_kg, 0) })}
                      {Number(slot.pending_kg) > 0 ? ` · ${t('booking.day.pending', { kg: formatKg(slot.pending_kg, 0) })}` : ''}
                    </p>
                  </EuiText>
                </EuiPanel>
              </EuiFlexItem>
            )
          })}
        </EuiFlexGrid>
      )}

      <EuiSpacer size="l" />
      <EuiTitle size="xs"><h3>{t('booking.day.bookings')}</h3></EuiTitle>
      <EuiSpacer size="s" />
      {bookings === null && <EuiLoadingSpinner size="l" />}
      {bookings !== null && bookings.length === 0 && (
        <EuiEmptyPrompt iconType="calendar" titleSize="xs" title={<h4>{t('booking.day.empty')}</h4>} data-test-subj="bookings-day-empty" />
      )}
      {bookings?.map((booking) => (
        <div key={booking.id}>
          <EuiPanel hasBorder paddingSize="m" data-test-subj={`bookings-day-row-${booking.code}`} data-status={booking.status}>
            <EuiFlexGroup gutterSize="m" alignItems="center" wrap responsive={false}>
              <EuiFlexItem grow={false}><EuiText size="m"><strong>{slotLabel(booking.slot)}</strong></EuiText></EuiFlexItem>
              <EuiFlexItem grow={false}><EuiText size="s"><strong>{booking.code}</strong></EuiText></EuiFlexItem>
              <EuiFlexItem>
                <EuiText size="s">
                  <p>
                    {booking.customer ? `${booking.customer.customer_number} - ${booking.customer.full_name}` : (booking.contact_name || '—')}
                    {' · '}{formatKg(booking.estimated_kg, 0)}{' · '}{booking.slot.line_name}
                    {booking.queue_ticket ? ` · ${t('booking.day.partita', { number: booking.queue_ticket.queue_number })}` : ''}
                  </p>
                </EuiText>
              </EuiFlexItem>
              {(booking.warnings || []).map((warning) => (
                <EuiFlexItem grow={false} key={warning.code}>
                  <EuiToolTip content={t(`booking.warnings.${warning.code}`, { count: warning.count ?? 0 })}>
                    <EuiIcon type="warning" color="warning" tabIndex={0} aria-label={t(`booking.warnings.${warning.code}`, { count: warning.count ?? 0 })}
                      data-test-subj={`bookings-day-warning-${booking.code}-${warning.code}`} />
                  </EuiToolTip>
                </EuiFlexItem>
              ))}
              <EuiFlexItem grow={false}>
                <EuiBadge color={STATUS_COLORS[booking.status] || 'default'} data-test-subj={`bookings-day-status-${booking.code}`}>
                  {t(`booking.status.${booking.status}`)}
                </EuiBadge>
              </EuiFlexItem>
              {booking.allowed_actions.includes('check_in') && can(user, 'booking.checkin') && (
                <EuiFlexItem grow={false}>
                  <OnlineOnly>
                    <EuiButton fill size="m" css={TOUCH_TARGET} onClick={() => setCheckingIn(booking)} data-test-subj={`bookings-checkin-${booking.code}`}>
                      {t('booking.actions.check_in')}
                    </EuiButton>
                  </OnlineOnly>
                </EuiFlexItem>
              )}
              <EuiFlexItem grow={false}>
                <EuiButton size="m" css={target} onClick={() => setOpened(booking.id)} data-test-subj={`bookings-open-${booking.code}`}>
                  {t('booking.actions.open')}
                </EuiButton>
              </EuiFlexItem>
            </EuiFlexGroup>
          </EuiPanel>
          <EuiSpacer size="s" />
        </div>
      ))}

      {opened && <BookingFlyout bookingId={opened} user={user} onClose={() => setOpened(null)} onChanged={load} />}
      {checkingIn && <CheckInModal booking={checkingIn} user={user} onClose={() => setCheckingIn(null)} onDone={checkedIn} />}
      {creating && (
        <NewBookingFlyout lines={lines} initial={creating} onClose={() => setCreating(null)}
          onCreated={() => { load(); onOverviewChanged?.() }} />
      )}
    </div>
  )
}
