import { useCallback, useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import {
  EuiBadge,
  EuiBasicTable,
  EuiButton,
  EuiButtonEmpty,
  EuiButtonIcon,
  EuiCallOut,
  EuiFieldNumber,
  EuiFieldText,
  EuiFlexGroup,
  EuiFlexItem,
  EuiFlyout,
  EuiFlyoutBody,
  EuiFlyoutFooter,
  EuiFlyoutHeader,
  EuiForm,
  EuiFormRow,
  EuiPanel,
  EuiSelect,
  EuiSpacer,
  EuiSwitch,
  EuiText,
  EuiTitle,
} from '@elastic/eui'
import { formatDateTime, formatKg } from '../../lib/format'
import OnlineOnly from '../../offline/OnlineOnly'
import {
  WEEKDAYS,
  createCalendar,
  createClosure,
  decimalInput,
  deleteClosure,
  errorText,
  loadCalendars,
  loadClosures,
  rangesToText,
  textToRanges,
  updateCalendar,
} from './bookingApi'

// The calendars of the lines and the closures (WH-B §3.2 point 1; booking.manage, the office): a
// calendar per line with its weekly hours ("08:00-12:00, 14:00-18:00" per day), the slot length,
// the kilos a booking may ask for and the dates it is open, active or not; its slot's capacity is
// computed by the server from the line's t/8 h and the policy's share (a line without capacity is
// refused, `line_capacity_missing`). A closure (of a line, or of all) makes its slots unbookable; one
// over active bookings warns with them (`closure_has_bookings`): the office cancels them with its
// reason. Subjects `bookings-calendar-*`, `bookings-closure-*`.
export default function CalendarsTab({ overview, onChanged }) {
  const { t } = useTranslation()
  const [calendars, setCalendars] = useState([])
  const [closures, setClosures] = useState([])
  const [error, setError] = useState('')
  const [editing, setEditing] = useState(null)
  const mounted = useRef(true)
  const lines = overview?.lines || []

  const load = useCallback(async () => {
    setError('')
    try {
      const [calendarData, closureData] = await Promise.all([loadCalendars(), loadClosures()])
      if (!mounted.current) return
      setCalendars(calendarData || [])
      setClosures(closureData || [])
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

  const byLine = Object.fromEntries(calendars.map((calendar) => [calendar.line_id, calendar]))
  const rows = lines.map((line) => ({ line, calendar: byLine[line.id] || null }))
  const columns = [
    { name: t('booking.fields.line'), render: ({ line }) => `${line.code} - ${line.name}` },
    { name: t('booking.calendars.capacity'), render: ({ line }) => (line.capacity_t_per_8h ? t('booking.calendars.capacity_value', { value: line.capacity_t_per_8h }) : t('booking.calendars.no_capacity')) },
    { name: t('booking.calendars.slot'), render: ({ calendar }) => (calendar ? t('booking.calendars.slot_value', { minutes: calendar.slot_minutes, kg: formatKg(calendar.slot_capacity_kg, 0) }) : '—') },
    { name: t('booking.calendars.hours'), render: ({ calendar }) => (calendar ? WEEKDAYS.filter((day) => calendar.weekly_hours[day]?.length).map((day) => t(`booking.weekdays.${day}`)).join(', ') || '—' : '—') },
    { name: t('booking.calendars.state'), render: ({ calendar }) => (calendar
      ? <EuiBadge color={calendar.is_active ? 'success' : 'default'}>{calendar.is_active ? t('booking.calendars.active') : t('booking.calendars.inactive')}</EuiBadge>
      : <EuiBadge color="hollow">{t('booking.calendars.none')}</EuiBadge>) },
    {
      name: '',
      render: ({ line, calendar }) => (
        <OnlineOnly showReason={false}>
          <EuiButtonEmpty size="s" iconType="pencil" onClick={() => setEditing({ line, calendar })} data-test-subj={`bookings-calendar-edit-${line.code}`}>
            {calendar ? t('booking.calendars.edit') : t('booking.calendars.create')}
          </EuiButtonEmpty>
        </OnlineOnly>
      ),
    },
  ]

  return (
    <div data-test-subj="bookings-calendars">
      {error && <><EuiCallOut color="danger" iconType="error" title={error} data-test-subj="bookings-calendars-error" /><EuiSpacer size="m" /></>}
      <EuiTitle size="xs"><h3>{t('booking.calendars.title')}</h3></EuiTitle>
      <EuiText size="s" color="subdued"><p>{t('booking.calendars.description')}</p></EuiText>
      <EuiSpacer size="s" />
      <EuiBasicTable items={rows} columns={columns} rowProps={({ line }) => ({ 'data-test-subj': `bookings-calendar-row-${line.code}` })} />
      <EuiSpacer size="l" />
      <Closures calendars={calendars} closures={closures} onChanged={load} />
      {editing && <CalendarFlyout line={editing.line} calendar={editing.calendar} onClose={() => setEditing(null)} onSaved={saved} />}
    </div>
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
      min_kg: decimalInput(minKg) || null, max_kg: decimalInput(maxKg) || null, valid_from: validFrom || null, valid_to: validTo || null,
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

  return (
    <EuiFlyout onClose={onClose} size="m" ownFocus aria-labelledby="bookings-calendar-title" data-test-subj="bookings-calendar-flyout">
      <EuiFlyoutHeader hasBorder>
        <EuiTitle size="m"><h2 id="bookings-calendar-title">{t('booking.calendars.flyout_title', { line: `${line.code} - ${line.name}` })}</h2></EuiTitle>
      </EuiFlyoutHeader>
      <EuiFlyoutBody>
        {!line.capacity_t_per_8h && (
          <><EuiCallOut size="s" color="warning" iconType="warning" title={t('booking.errors.line_capacity_missing')} data-test-subj="bookings-calendar-no-capacity" /><EuiSpacer size="m" /></>
        )}
        <EuiForm component="form" id="bookings-calendar-form" onSubmit={submit}>
          <EuiFormRow>
            <EuiSwitch label={t('booking.calendars.active')} checked={active} onChange={(event) => setActive(event.target.checked)} data-test-subj="bookings-calendar-active" />
          </EuiFormRow>
          <EuiFormRow label={t('booking.calendars.slot_minutes')} isInvalid={Boolean(fieldErrors.slot_minutes)} error={fieldErrors.slot_minutes}>
            <EuiFieldNumber min={15} max={480} step={15} value={minutes} onChange={(event) => setMinutes(event.target.value)} data-test-subj="bookings-calendar-slot_minutes" />
          </EuiFormRow>
          <EuiFormRow label={t('booking.calendars.hours')} helpText={t('booking.calendars.hours_help')} fullWidth
            isInvalid={Boolean(fieldErrors.weekly_hours)} error={fieldErrors.weekly_hours}>
            <EuiPanel paddingSize="s" color="subdued">
              {WEEKDAYS.map((day) => (
                <EuiFormRow key={day} label={t(`booking.weekdays.${day}`)} display="columnCompressed" fullWidth>
                  <EuiFieldText compressed fullWidth placeholder="08:00-12:00, 14:00-18:00" value={hours[day]}
                    onChange={(event) => setHours((previous) => ({ ...previous, [day]: event.target.value }))} data-test-subj={`bookings-calendar-hours-${day}`} />
                </EuiFormRow>
              ))}
            </EuiPanel>
          </EuiFormRow>
          <EuiFlexGroup gutterSize="m">
            <EuiFlexItem>
              <EuiFormRow label={t('booking.calendars.min_kg')} isInvalid={Boolean(fieldErrors.min_kg)} error={fieldErrors.min_kg}>
                <EuiFieldNumber min={0} value={minKg} onChange={(event) => setMinKg(event.target.value)} data-test-subj="bookings-calendar-min_kg" />
              </EuiFormRow>
            </EuiFlexItem>
            <EuiFlexItem>
              <EuiFormRow label={t('booking.calendars.max_kg')} isInvalid={Boolean(fieldErrors.max_kg)} error={fieldErrors.max_kg}>
                <EuiFieldNumber min={0} value={maxKg} onChange={(event) => setMaxKg(event.target.value)} data-test-subj="bookings-calendar-max_kg" />
              </EuiFormRow>
            </EuiFlexItem>
          </EuiFlexGroup>
          <EuiFlexGroup gutterSize="m">
            <EuiFlexItem>
              <EuiFormRow label={t('booking.calendars.valid_from')} isInvalid={Boolean(fieldErrors.valid_from)} error={fieldErrors.valid_from}>
                <EuiFieldText type="date" value={validFrom} onChange={(event) => setValidFrom(event.target.value)} data-test-subj="bookings-calendar-valid_from" />
              </EuiFormRow>
            </EuiFlexItem>
            <EuiFlexItem>
              <EuiFormRow label={t('booking.calendars.valid_to')} isInvalid={Boolean(fieldErrors.valid_to)} error={fieldErrors.valid_to}>
                <EuiFieldText type="date" value={validTo} onChange={(event) => setValidTo(event.target.value)} data-test-subj="bookings-calendar-valid_to" />
              </EuiFormRow>
            </EuiFlexItem>
          </EuiFlexGroup>
        </EuiForm>
        {error && <><EuiSpacer size="m" /><EuiCallOut size="s" color="danger" iconType="error" title={error} data-test-subj="bookings-calendar-error" /></>}
      </EuiFlyoutBody>
      <EuiFlyoutFooter>
        <EuiFlexGroup justifyContent="flexEnd" gutterSize="s" responsive={false}>
          <EuiFlexItem grow={false}><EuiButtonEmpty onClick={onClose} data-test-subj="bookings-calendar-close">{t('booking.close')}</EuiButtonEmpty></EuiFlexItem>
          <EuiFlexItem grow={false}>
            <OnlineOnly>
              <EuiButton type="submit" form="bookings-calendar-form" fill isLoading={busy} data-test-subj="bookings-calendar-save">{t('booking.calendars.save')}</EuiButton>
            </OnlineOnly>
          </EuiFlexItem>
        </EuiFlexGroup>
      </EuiFlyoutFooter>
    </EuiFlyout>
  )
}

// a <input type="datetime-local"> value ("2026-11-29T08:00") as an ISO instant of the mill (the
// server reads a naive time as the mill's)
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
    { name: t('booking.fields.line'), render: (row) => (row.calendar_id ? `${lineOf(row.calendar_id)?.line_code ?? ''}` : t('booking.closures.all_lines')) },
    { field: 'starts_at', name: t('booking.closures.starts_at'), render: (value) => formatDateTime(value) },
    { field: 'ends_at', name: t('booking.closures.ends_at'), render: (value) => formatDateTime(value) },
    { field: 'reason', name: t('booking.closures.reason'), render: (value) => value || '—' },
    {
      name: '',
      render: (row) => (
        <OnlineOnly showReason={false}>
          <EuiButtonIcon iconType="trash" color="danger" aria-label={t('booking.closures.delete')} onClick={() => remove(row)} data-test-subj={`bookings-closure-delete-${row.id}`} />
        </OnlineOnly>
      ),
    },
  ]

  return (
    <div data-test-subj="bookings-closures">
      <EuiTitle size="xs"><h3>{t('booking.closures.title')}</h3></EuiTitle>
      <EuiSpacer size="s" />
      <EuiForm component="form" onSubmit={add}>
        <EuiFlexGroup gutterSize="m" alignItems="flexEnd" wrap>
          <EuiFlexItem grow={false}>
            <EuiFormRow label={t('booking.fields.line')}>
              <EuiSelect value={calendarId} onChange={(event) => setCalendarId(event.target.value)} data-test-subj="bookings-closure-calendar"
                options={[{ value: '', text: t('booking.closures.all_lines') }, ...calendars.map((calendar) => ({ value: String(calendar.id), text: `${calendar.line_code} - ${calendar.line_name}` }))]} />
            </EuiFormRow>
          </EuiFlexItem>
          <EuiFlexItem grow={false}>
            <EuiFormRow label={t('booking.closures.starts_at')}>
              <EuiFieldText type="datetime-local" value={startsAt} onChange={(event) => setStartsAt(event.target.value)} data-test-subj="bookings-closure-starts" />
            </EuiFormRow>
          </EuiFlexItem>
          <EuiFlexItem grow={false}>
            <EuiFormRow label={t('booking.closures.ends_at')}>
              <EuiFieldText type="datetime-local" value={endsAt} onChange={(event) => setEndsAt(event.target.value)} data-test-subj="bookings-closure-ends" />
            </EuiFormRow>
          </EuiFlexItem>
          <EuiFlexItem>
            <EuiFormRow label={t('booking.closures.reason')}>
              <EuiFieldText maxLength={200} value={reason} onChange={(event) => setReason(event.target.value)} data-test-subj="bookings-closure-reason" />
            </EuiFormRow>
          </EuiFlexItem>
          <EuiFlexItem grow={false}>
            <OnlineOnly>
              <EuiButton type="submit" isLoading={busy} isDisabled={!startsAt || !endsAt} data-test-subj="bookings-closure-add">{t('booking.closures.add')}</EuiButton>
            </OnlineOnly>
          </EuiFlexItem>
        </EuiFlexGroup>
      </EuiForm>
      {warning && <><EuiSpacer size="s" /><EuiCallOut size="s" color="warning" iconType="warning" title={t('booking.warnings.closure_has_bookings', { count: warning.count })} data-test-subj="bookings-closure-warning" /></>}
      {error && <><EuiSpacer size="s" /><EuiCallOut size="s" color="danger" iconType="error" title={error} data-test-subj="bookings-closure-error" /></>}
      <EuiSpacer size="s" />
      <EuiBasicTable items={closures} columns={columns} noItemsMessage={t('booking.closures.empty')} rowProps={(row) => ({ 'data-test-subj': `bookings-closure-row-${row.id}` })} />
    </div>
  )
}
