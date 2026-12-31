import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { ActionIcon, Button, Group, Input, NativeSelect, Paper, SimpleGrid, Stack, Switch, Text, TextInput, Title } from '@mantine/core'
import { IconPencil, IconTrash } from '@tabler/icons-react'
import { apiDecimal, formatDateTime, formatKg } from '../../lib/format'
import OnlineOnly from '../../offline/OnlineOnly'
import { DataTable, DateField, DecimalInput, ErrorAlert, FormDrawer, Notice, StatusBadge } from '../../ui'
import {
  WEEKDAYS,
  createCalendar,
  createClosure,
  deleteClosure,
  errorText,
  loadCalendars,
  loadClosures,
  rangesToText,
  textToRanges,
  updateCalendar,
} from './bookingApi'

const CALENDAR_FORM = 'bookings-calendar-form'

// The calendars of the lines and the closures: a calendar per line with its weekly hours, the
// slot length, the kilos a booking may ask for and the dates it is open, active or not (the
// server computes a slot's capacity from the line's capacity and the policy's share). A closure
// (of a line, or of all) makes its slots unbookable; one over active bookings says how many.
export default function CalendarsTab({ overview, onChanged }) {
  const { t } = useTranslation()
  const [calendars, setCalendars] = useState([])
  const [closures, setClosures] = useState([])
  const [error, setError] = useState('')
  const [editing, setEditing] = useState(null)
  // the lines come with the overview, their calendars after: until then a line would offer to
  // create the calendar it already has
  const [loaded, setLoaded] = useState(false)
  const mounted = useRef(true)
  const lines = overview?.lines

  const load = useCallback(async () => {
    setError('')
    try {
      const [calendarData, closureData] = await Promise.all([loadCalendars(), loadClosures()])
      if (!mounted.current) return
      setCalendars(calendarData || [])
      setClosures(closureData || [])
      setLoaded(true)
    } catch (failure) {
      if (mounted.current) setError(errorText(failure, 'booking.calendars.load_failed'))
    }
  }, [])

  useEffect(() => {
    mounted.current = true
    load()
    return () => { mounted.current = false }
  }, [load])

  const saved = () => {
    setEditing(null)
    load()
    onChanged?.()
  }

  const rows = useMemo(() => {
    const byLine = Object.fromEntries(calendars.map((calendar) => [calendar.line_id, calendar]))
    return (lines || []).map((line) => ({ id: line.id, line, calendar: byLine[line.id] || null }))
  }, [calendars, lines])
  const columns = [
    { id: 'line', name: t('booking.fields.line'), render: ({ line }) => `${line.code} - ${line.name}` },
    { id: 'capacity', name: t('booking.calendars.capacity'), render: ({ line }) => (line.capacity_t_per_8h ? t('booking.calendars.capacity_value', { value: line.capacity_t_per_8h }) : t('booking.calendars.no_capacity')) },
    { id: 'slot', name: t('booking.calendars.slot'), render: ({ calendar }) => (calendar ? t('booking.calendars.slot_value', { minutes: calendar.slot_minutes, kg: formatKg(calendar.slot_capacity_kg, 0) }) : '—') },
    { id: 'hours', name: t('booking.calendars.hours'), render: ({ calendar }) => (calendar ? WEEKDAYS.filter((day) => calendar.weekly_hours[day]?.length).map((day) => t(`booking.weekdays.${day}`)).join(', ') || '—' : '—') },
    {
      id: 'state',
      name: t('booking.calendars.state'),
      render: ({ calendar }) => (calendar
        ? <StatusBadge tone={calendar.is_active ? 'success' : 'neutral'}>{calendar.is_active ? t('booking.calendars.active') : t('booking.calendars.inactive')}</StatusBadge>
        : <StatusBadge variant="outline">{t('booking.calendars.none')}</StatusBadge>),
    },
    {
      id: 'edit',
      name: '',
      render: ({ line, calendar }) => (
        <OnlineOnly showReason={false}>
          <Button variant="subtle" leftSection={<IconPencil size={16} />} onClick={() => setEditing({ line, calendar })} data-test-subj={`bookings-calendar-edit-${line.code}`}>
            {calendar ? t('booking.calendars.edit') : t('booking.calendars.create')}
          </Button>
        </OnlineOnly>
      ),
    },
  ]

  return (
    <Stack gap="lg" data-test-subj="bookings-calendars">
      <ErrorAlert error={error} data-test-subj="bookings-calendars-error" />
      <Stack gap="xs">
        <Title order={3} size="h5">{t('booking.calendars.title')}</Title>
        <Text size="sm" c="dimmed">{t('booking.calendars.description')}</Text>
        <DataTable items={loaded ? rows : []} loading={!loaded && !error} columns={columns} searchable={false} rowProps={({ line }) => ({ 'data-test-subj': `bookings-calendar-row-${line.code}` })} />
      </Stack>
      <Closures calendars={calendars} closures={closures} onChanged={load} />
      {editing && <CalendarFlyout line={editing.line} calendar={editing.calendar} onClose={() => setEditing(null)} onSaved={saved} />}
    </Stack>
  )
}

function CalendarFlyout({ line, calendar, onClose, onSaved }) {
  const { t } = useTranslation()
  const [active, setActive] = useState(calendar ? calendar.is_active : true)
  const [minutes, setMinutes] = useState(String(calendar?.slot_minutes ?? 60))
  const [hours, setHours] = useState(Object.fromEntries(WEEKDAYS.map((day) => [day, rangesToText(calendar?.weekly_hours?.[day])])))
  const [minKg, setMinKg] = useState(calendar?.min_kg ?? '')
  const [maxKg, setMaxKg] = useState(calendar?.max_kg ?? '')
  const [validFrom, setValidFrom] = useState(calendar?.valid_from ?? '')
  const [validTo, setValidTo] = useState(calendar?.valid_to ?? '')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [fieldErrors, setFieldErrors] = useState({})

  const submit = async (event) => {
    event?.preventDefault?.()
    if (busy) return
    setBusy(true)
    setError('')
    setFieldErrors({})
    const weekly = Object.fromEntries(WEEKDAYS.map((day) => [day, textToRanges(hours[day])]).filter(([, ranges]) => ranges.length))
    const body = {
      is_active: active, slot_minutes: Number(minutes), weekly_hours: weekly,
      min_kg: apiDecimal(minKg) || null, max_kg: apiDecimal(maxKg) || null, valid_from: validFrom || null, valid_to: validTo || null,
    }
    try {
      if (calendar) await updateCalendar(calendar.id, body)
      else await createCalendar({ ...body, line_id: line.id })
      onSaved()
    } catch (failure) {
      setFieldErrors(failure?.data?.errors || {})
      setError(errorText(failure, 'booking.calendars.save_failed'))
      setBusy(false)
    }
  }

  const footer = (
    <Group justify="flex-end" gap="sm">
      <Button variant="default" onClick={onClose} data-test-subj="bookings-calendar-close">{t('booking.close')}</Button>
      <OnlineOnly>
        <Button variant="filled" type="submit" form={CALENDAR_FORM} loading={busy} data-test-subj="bookings-calendar-save">{t('booking.calendars.save')}</Button>
      </OnlineOnly>
    </Group>
  )

  return (
    <FormDrawer title={t('booking.calendars.flyout_title', { line: `${line.code} - ${line.name}` })} onClose={onClose} footer={footer} data-test-subj="bookings-calendar-flyout">
      <form id={CALENDAR_FORM} onSubmit={submit} noValidate>
        <Stack gap="md">
          {!line.capacity_t_per_8h && (
            <Notice tone="warning" title={t('booking.errors.line_capacity_missing')} data-test-subj="bookings-calendar-no-capacity" />
          )}
          <Switch label={t('booking.calendars.active')} checked={active} onChange={(event) => setActive(event.currentTarget.checked)} data-test-subj="bookings-calendar-active" />
          <TextInput
            label={t('booking.calendars.slot_minutes')}
            inputMode="numeric"
            value={minutes}
            onChange={(event) => setMinutes(event.currentTarget.value)}
            error={fieldErrors.slot_minutes}
            data-test-subj="bookings-calendar-slot_minutes"
          />
          <Input.Wrapper label={t('booking.calendars.hours')} description={t('booking.calendars.hours_help')} error={fieldErrors.weekly_hours}>
            <Paper bg="var(--app-page)" p="xs" mt={4}>
              <Stack gap={6}>
                {WEEKDAYS.map((day) => (
                  <Group key={day} gap="sm" wrap="nowrap">
                    <Text size="sm" w="7rem">{t(`booking.weekdays.${day}`)}</Text>
                    <TextInput
                      flex={1}
                      aria-label={t(`booking.weekdays.${day}`)}
                      placeholder="08:00-12:00, 14:00-18:00"
                      value={hours[day]}
                      onChange={(event) => {
                        const value = event.currentTarget.value
                        setHours((previous) => ({ ...previous, [day]: value }))
                      }}
                      data-test-subj={`bookings-calendar-hours-${day}`}
                    />
                  </Group>
                ))}
              </Stack>
            </Paper>
          </Input.Wrapper>
          <SimpleGrid cols={{ base: 1, xs: 2 }} spacing="md">
            <DecimalInput label={t('booking.calendars.min_kg')} unit="kg" value={minKg} onChange={setMinKg} error={fieldErrors.min_kg} data-test-subj="bookings-calendar-min_kg" />
            <DecimalInput label={t('booking.calendars.max_kg')} unit="kg" value={maxKg} onChange={setMaxKg} error={fieldErrors.max_kg} data-test-subj="bookings-calendar-max_kg" />
            <DateField label={t('booking.calendars.valid_from')} value={validFrom} onChange={setValidFrom} error={fieldErrors.valid_from} data-test-subj="bookings-calendar-valid_from" />
            <DateField label={t('booking.calendars.valid_to')} value={validTo} onChange={setValidTo} error={fieldErrors.valid_to} data-test-subj="bookings-calendar-valid_to" />
          </SimpleGrid>
          <ErrorAlert error={error} data-test-subj="bookings-calendar-error" />
        </Stack>
      </form>
    </FormDrawer>
  )
}

// a <input type="datetime-local"> value ("2026-11-29T08:00") as a time of the mill (the server
// reads a naive time as the mill's)
const localInput = (value) => (value ? `${value}:00` : '')

function Closures({ calendars, closures, onChanged }) {
  const { t } = useTranslation()
  const [calendarId, setCalendarId] = useState('')
  const [startsAt, setStartsAt] = useState('')
  const [endsAt, setEndsAt] = useState('')
  const [reason, setReason] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [warning, setWarning] = useState(null)

  const add = async (event) => {
    event?.preventDefault?.()
    if (busy || !startsAt || !endsAt) return
    setBusy(true)
    setError('')
    setWarning(null)
    try {
      const created = await createClosure({ calendar_id: calendarId ? Number(calendarId) : null, starts_at: localInput(startsAt), ends_at: localInput(endsAt), reason })
      setWarning((created.warnings || []).find((item) => item.code === 'closure_has_bookings') || null)
      setStartsAt('')
      setEndsAt('')
      setReason('')
      onChanged()
    } catch (failure) {
      setError(errorText(failure, 'booking.closures.save_failed'))
    } finally {
      setBusy(false)
    }
  }

  const remove = async (closure) => {
    setError('')
    try {
      await deleteClosure(closure.id)
      onChanged()
    } catch (failure) {
      setError(errorText(failure, 'booking.closures.delete_failed'))
    }
  }

  const lineOf = (id) => calendars.find((calendar) => calendar.id === id)
  const columns = [
    { id: 'line', name: t('booking.fields.line'), render: (row) => (row.calendar_id ? `${lineOf(row.calendar_id)?.line_code ?? ''}` : t('booking.closures.all_lines')) },
    { field: 'starts_at', name: t('booking.closures.starts_at'), render: (value) => formatDateTime(value) },
    { field: 'ends_at', name: t('booking.closures.ends_at'), render: (value) => formatDateTime(value) },
    { field: 'reason', name: t('booking.closures.reason'), render: (value) => value || '—' },
    {
      id: 'delete',
      name: '',
      render: (row) => (
        <OnlineOnly showReason={false}>
          <ActionIcon variant="subtle" color="red" aria-label={t('booking.closures.delete')} onClick={() => remove(row)} data-test-subj={`bookings-closure-delete-${row.id}`}>
            <IconTrash size={18} />
          </ActionIcon>
        </OnlineOnly>
      ),
    },
  ]

  return (
    <Stack gap="xs" data-test-subj="bookings-closures">
      <Title order={3} size="h5">{t('booking.closures.title')}</Title>
      <form onSubmit={add} noValidate>
        <Group gap="sm" align="flex-end" wrap="wrap">
          <NativeSelect
            label={t('booking.fields.line')}
            value={calendarId}
            onChange={(event) => setCalendarId(event.currentTarget.value)}
            data={[{ value: '', label: t('booking.closures.all_lines') }, ...calendars.map((calendar) => ({ value: String(calendar.id), label: `${calendar.line_code} - ${calendar.line_name}` }))]}
            data-test-subj="bookings-closure-calendar"
          />
          <DateField withTime label={t('booking.closures.starts_at')} value={startsAt} onChange={setStartsAt} data-test-subj="bookings-closure-starts" />
          <DateField withTime label={t('booking.closures.ends_at')} value={endsAt} onChange={setEndsAt} data-test-subj="bookings-closure-ends" />
          <TextInput flex="1 1 12rem" label={t('booking.closures.reason')} maxLength={200} value={reason} onChange={(event) => setReason(event.currentTarget.value)} data-test-subj="bookings-closure-reason" />
          <OnlineOnly>
            <Button type="submit" variant="default" loading={busy} disabled={!startsAt || !endsAt} data-test-subj="bookings-closure-add">{t('booking.closures.add')}</Button>
          </OnlineOnly>
        </Group>
      </form>
      {warning && <Notice tone="warning" title={t('booking.warnings.closure_has_bookings', { count: warning.count })} data-test-subj="bookings-closure-warning" />}
      <ErrorAlert error={error} data-test-subj="bookings-closure-error" />
      <DataTable items={closures} columns={columns} searchable={false} noItemsMessage={t('booking.closures.empty')} rowProps={(row) => ({ 'data-test-subj': `bookings-closure-row-${row.id}` })} />
    </Stack>
  )
}
