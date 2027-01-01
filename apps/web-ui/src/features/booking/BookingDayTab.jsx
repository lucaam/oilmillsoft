import { useCallback, useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { ActionIcon, Box, Button, Center, Group, Loader, NativeSelect, Paper, Progress, SimpleGrid, Stack, Text, Title, Tooltip } from '@mantine/core'
import { IconAlertTriangle, IconArrowLeft, IconArrowRight, IconCirclePlus } from '@tabler/icons-react'
import { can } from '../../capabilities'
import useLayoutMode from '../../hooks/useLayoutMode'
import { onDataChanged } from '../../lib/api'
import { addDays, formatKg, millToday } from '../../lib/format'
import OnlineOnly from '../../offline/OnlineOnly'
import { DateField, EmptyState, ErrorAlert, StatusBadge, notify } from '../../ui'
import BookingFlyout from './BookingFlyout'
import CheckInModal from './CheckInModal'
import NewBookingFlyout from './NewBookingFlyout'
import { AVAILABILITY_TONES, STATUS_TONES, errorText, loadBookings, loadSlots, slotLabel } from './bookingApi'

const REFRESH_MS = 60_000
const PROGRESS_COLORS = { available: 'green', limited: 'yellow', full: 'red' }

// a line's name with its last two words on one line: «Linea» and «2» never wrap apart
const keepPair = (name) => String(name ?? '').replace(/ (\S+)$/, '\u00a0$1')

// The day of the bookings: for the chosen day and line, the slots with their capacity, the kilos
// confirmed and those waiting, and the bookings of the day in slot order, each with its state,
// warnings and the check-in (the office and the tablet). The office opens a booking and types a
// new one, also from a free slot. Reloads on the `booking.` and `queue.` events and every minute
// (the tablet has no staff socket).
export default function BookingDayTab({ user, overview, onOverviewChanged }) {
  const { t } = useTranslation()
  const { touch } = useLayoutMode()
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
    notify.success(booking.queue_ticket
      ? t('booking.checkin.done_queued', { code: booking.code, number: booking.queue_ticket.queue_number })
      : t('booking.checkin.done_waiting', { code: booking.code }))
    load()
  }

  const lineName = (id) => keepPair(lines.find((line) => line.id === id)?.name)

  return (
    <Stack gap="md" data-test-subj="bookings-day">
      <Group gap="sm" align="flex-end" wrap="wrap">
        <ActionIcon variant="default" aria-label={t('booking.day.previous')} onClick={() => setDay((value) => addDays(value, -1))} data-test-subj="bookings-day-previous">
          <IconArrowLeft size={18} />
        </ActionIcon>
        <DateField label={t('booking.fields.day')} value={day} onChange={(value) => value && setDay(value)} data-test-subj="bookings-day-date" />
        <ActionIcon variant="default" aria-label={t('booking.day.next')} onClick={() => setDay((value) => addDays(value, 1))} data-test-subj="bookings-day-next">
          <IconArrowRight size={18} />
        </ActionIcon>
        <Button variant="default" onClick={() => setDay(millToday())} data-test-subj="bookings-day-today">{t('booking.day.today')}</Button>
        <NativeSelect
          label={t('booking.fields.line')}
          value={lineId}
          onChange={(event) => setLineId(event.currentTarget.value)}
          data={[{ value: '', label: t('booking.day.all_lines') }, ...lines.map((line) => ({ value: String(line.id), label: `${line.code} - ${line.name}` }))]}
          data-test-subj="bookings-day-line"
        />
        {manage && (
          <OnlineOnly>
            <Button variant="filled" leftSection={<IconCirclePlus size={18} />} onClick={() => setCreating({ day, line_id: lineId || undefined })} data-test-subj="bookings-new">
              {t('booking.new.open')}
            </Button>
          </OnlineOnly>
        )}
      </Group>
      <ErrorAlert error={error} data-test-subj="bookings-day-error" />

      <Stack gap="xs">
        <Title order={3} size="h5">{t('booking.day.slots')}</Title>
        {slots.length === 0 ? (
          <Text size="sm" c="dimmed" data-test-subj="bookings-day-no-slots">{t('booking.day.no_slots')}</Text>
        ) : (
          <SimpleGrid cols={touch ? 2 : 4} spacing="xs" data-test-subj="bookings-day-slots">
            {slots.map((slot) => {
              const limit = Number(slot.limit_kg) || 0
              const label = slotLabel(slot)
              const open = manage && !slot.closed && !slot.past
                ? () => setCreating({ day, line_id: slot.line_id, starts_at: slot.starts_at })
                : undefined
              return (
                <Paper
                  key={`${slot.line_id}-${slot.starts_at}`}
                  withBorder
                  p="xs"
                  data-test-subj={`bookings-slot-${label.slice(0, 5)}`}
                  data-line={slot.line_id}
                  onClick={open}
                  onKeyDown={open ? (event) => { if (event.key === 'Enter') open() } : undefined}
                  role={open ? 'button' : undefined}
                  tabIndex={open ? 0 : undefined}
                  style={open ? { cursor: 'pointer' } : undefined}
                >
                  <Stack gap={4}>
                    {/* the slot and its line read whole («06:00-08:00 · Linea 2»), the state on its own line in every
                        card: beside them it wrapped only where the line name is wider */}
                    <Text size="sm"><strong>{label}</strong>{!lineId && lines.length > 1 ? `\u00a0·\u00a0${keepPair(lineName(slot.line_id))}` : ''}</Text>
                    <Box>
                      {slot.closed
                        ? <StatusBadge>{t('booking.day.closed')}</StatusBadge>
                        : <StatusBadge tone={AVAILABILITY_TONES[slot.availability]}>{t(`booking.availability.${slot.availability}`)}</StatusBadge>}
                    </Box>
                    <Progress size="sm" value={limit ? (Math.min(Number(slot.confirmed_kg) || 0, limit) / limit) * 100 : 0} color={PROGRESS_COLORS[slot.availability]} />
                    <Text size="xs" c="dimmed">
                      {t('booking.day.kilos', { confirmed: formatKg(slot.confirmed_kg, 0), limit: formatKg(slot.limit_kg, 0) })}
                      {Number(slot.pending_kg) > 0 ? ` · ${t('booking.day.pending', { kg: formatKg(slot.pending_kg, 0) })}` : ''}
                    </Text>
                  </Stack>
                </Paper>
              )
            })}
          </SimpleGrid>
        )}
      </Stack>

      <Stack gap="xs">
        <Title order={3} size="h5">{t('booking.day.bookings')}</Title>
        {bookings === null && <Center py="md"><Loader /></Center>}
        {bookings !== null && bookings.length === 0 && (
          <EmptyState compact title={t('booking.day.empty')} data-test-subj="bookings-day-empty" />
        )}
        {bookings?.map((booking) => (
          <Paper key={booking.id} withBorder p="sm" data-test-subj={`bookings-day-row-${booking.code}`} data-status={booking.status}>
            <Group gap="md" align="center" wrap="wrap">
              <Text fw={700}>{slotLabel(booking.slot)}</Text>
              <Text size="sm" fw={700}>{booking.code}</Text>
              <Box flex={1} miw={0}>
                <Text size="sm">
                  {booking.customer ? `${booking.customer.customer_number} - ${booking.customer.full_name}` : (booking.contact_name || '—')}
                  {' · '}{formatKg(booking.estimated_kg, 0)}{' · '}{keepPair(booking.slot.line_name)}
                  {booking.queue_ticket ? ` · ${t('booking.day.partita', { number: booking.queue_ticket.queue_number })}` : ''}
                </Text>
              </Box>
              {(booking.warnings || []).map((warning) => {
                const text = t(`booking.warnings.${warning.code}`, { count: warning.count ?? 0 })
                return (
                  <Tooltip key={warning.code} label={text}>
                    <Box component="span" tabIndex={0} aria-label={text} c="var(--app-text-warning)" style={{ display: 'inline-flex' }} data-test-subj={`bookings-day-warning-${booking.code}-${warning.code}`}>
                      <IconAlertTriangle size={18} />
                    </Box>
                  </Tooltip>
                )
              })}
              <StatusBadge tone={STATUS_TONES[booking.status] || 'neutral'} data-test-subj={`bookings-day-status-${booking.code}`}>
                {t(`booking.status.${booking.status}`)}
              </StatusBadge>
              {booking.allowed_actions.includes('check_in') && can(user, 'booking.checkin') && (
                <OnlineOnly>
                  <Button variant="light" onClick={() => setCheckingIn(booking)} data-test-subj={`bookings-checkin-${booking.code}`}>
                    {t('booking.actions.check_in')}
                  </Button>
                </OnlineOnly>
              )}
              <Button variant="default" onClick={() => setOpened(booking.id)} data-test-subj={`bookings-open-${booking.code}`}>
                {t('booking.actions.open')}
              </Button>
            </Group>
          </Paper>
        ))}
      </Stack>

      {opened && <BookingFlyout bookingId={opened} user={user} onClose={() => setOpened(null)} onChanged={load} />}
      {checkingIn && <CheckInModal booking={checkingIn} user={user} onClose={() => setCheckingIn(null)} onDone={checkedIn} />}
      {creating && (
        <NewBookingFlyout lines={lines} initial={creating} onClose={() => setCreating(null)}
          onCreated={() => { load(); onOverviewChanged?.() }} />
      )}
    </Stack>
  )
}
