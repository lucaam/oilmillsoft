import { act, fireEvent, screen, waitFor, within } from '@testing-library/react'
import { Route, Routes, useLocation } from 'react-router-dom'
import { afterEach, describe, expect, it, vi } from 'vitest'

vi.mock('../../../notifications/NotificationProvider', async () => {
  const { addToast } = await import('../../../test/toasts')
  return { useNotificationContext: () => ({ addToast }) }
})
// The customer picker reads the customers from the API: a button that picks customer 22 (and
// shows the value it has) stands for it.
vi.mock('../../../ui/CustomerPicker', () => ({
  default: ({ value, onChange, error, 'data-test-subj': subj }) => <><button type="button" data-test-subj={subj} data-value={value ?? ''} onClick={() => onChange(22)}>pick</button>{error}</>,
}))

import BookingsPage from '../../../pages/BookingsPage'
import { writeTouchMode } from '../../../hooks/useLayoutMode'
import { addDays, millToday } from '../../../lib/format'
import { ApiError } from '../../../lib/api'
import { staffLink, staffToast } from '../../notifications/staffEvents'
import i18n from '../../../i18n'
import * as index from '..'
import * as api from '../bookingApi'
import { clearToasts, findToast } from '../../../test/toasts'
import { renderUi } from '../../../test/renderUi'
import BookingFlyout from '../BookingFlyout'
import BookingPolicyPanel from '../BookingPolicyPanel'
import PublicBookingManagePage from '../PublicBookingManagePage'
import PublicBookingPage from '../PublicBookingPage'

// WH-B (parere-ondata-h.md §3): the bookings page (the day with its slots and the check-in, the
// list, the calendars and the privacy notice for the office), the tablet's check-in with its 48 px
// targets, the booking's flyout (confirm beyond the capacity with a reason, cancel), the policy panel
// of the `booking` section, the public request page and a booking's own page with the contact's code.
const office = { id: 3, role: 'office' }
const admin = { id: 1, role: 'admin' }
const tablet = { id: 5, role: 'tablet' }
const response = (body, status = 200) => ({ ok: status < 400, status, headers: new Headers(), json: async () => body })
const page = (results) => ({ count: results.length, next: null, previous: null, results })
const wrap = (node, path = '/bookings') => renderUi(node, { route: path })
const TODAY = millToday()

const LINES = [{ id: 4, code: 'L1', name: 'Linea 1', capacity_t_per_8h: '8.00', calendar_id: 9, calendar_active: true }]
const overview = (fields = {}) => ({
  enabled: false, confirmation: 'verify_contact', effective_confirmation: 'manual', queue_priority: 'none',
  channels: { sms: false, email: false }, privacy_notice: null, lines: LINES, pending_count: 0, ...fields,
})
const slot = (hour, fields = {}) => ({
  line_id: 4, calendar_id: 9, slot_id: null, starts_at: `${TODAY}T${String(hour).padStart(2, '0')}:00:00+01:00`,
  ends_at: `${TODAY}T${String(hour + 1).padStart(2, '0')}:00:00+01:00`, capacity_kg: '800.000', limit_kg: '800.000',
  confirmed_kg: '500.000', pending_kg: '0.000', remaining_kg: '300.000', bookings_count: 1, closed: false, past: false,
  availability: 'available', ...fields,
})
const booking = (fields = {}) => ({
  id: 7, code: 'PR-7K3Q', status: 'confirmed', source: 'public', confirmation_mode: 'manual',
  slot: { id: 2, line_id: 4, line_code: 'L1', line_name: 'Linea 1', starts_at: `${TODAY}T09:00:00+01:00`, ends_at: `${TODAY}T10:00:00+01:00` },
  estimated_kg: '300.000', is_organic: false, certification: '', oil_destination: 'sale', language: 'it', contact_name: 'Mario Rossi',
  customer: null, queue_ticket: null, privacy_notice_version: 1, confirmed_at: null, overbooked_reason: '', cancelled_at: null,
  cancel_reason: '', checked_in_at: null, converted_at: null, no_show_at: null, anonymized_at: null, created_at: `${TODAY}T08:00:00+01:00`,
  warnings: [{ code: 'fascicolo_may_be_required' }], allowed_actions: ['check_in', 'cancel'], ...fields,
})

// a fetch answering by "METHOD path" (regex) or path prefix; `writes` collects the writes
function server(routes) {
  const writes = []
  const fetchMock = vi.fn(async (url, init = {}) => {
    const full = String(url).replace(/^.*\/api\/v1/, '')
    const path = full.split('?')[0]
    const method = init.method || 'GET'
    if (method !== 'GET') writes.push({ method, path, body: init.body ? JSON.parse(init.body) : null })
    for (const [pattern, answer] of routes) {
      if (typeof pattern === 'string' ? path.startsWith(pattern) : pattern.test(`${method} ${full}`)) {
        const value = typeof answer === 'function' ? answer({ method, path, full, init }) : answer
        return Array.isArray(value) && typeof value[1] === 'number' ? response(value[0], value[1]) : response(value)
      }
    }
    return response({ detail: 'not mocked' }, 404)
  })
  vi.stubGlobal('fetch', fetchMock)
  const reads = () => fetchMock.mock.calls.filter(([, init = {}]) => !init.method || init.method === 'GET').map(([url]) => String(url).replace(/^.*\/api\/v1/, ''))
  return { fetchMock, writes, reads }
}

afterEach(() => {
  clearToasts()
  act(() => writeTouchMode('auto'))
  vi.unstubAllGlobals()
  window.history.replaceState({}, '', '/')
})

describe('booking API and helpers', () => {
  it('the slot index lists the policy panel, the public pages and the API of the section', () => {
    expect(index.BookingPolicyPanel).toBe(BookingPolicyPanel)
    expect(index.PublicBookingPage).toBe(PublicBookingPage)
    expect(index.PublicBookingManagePage).toBe(PublicBookingManagePage)
    expect(index.POLICY_SECTION).toBe('booking')
    expect(index.POLICY_PATH).toBe('/admin-policy/booking/')
    expect(index.loadPolicy).toBe(api.loadPolicy)
  })

  it('calls the paths of the office and of the public pages through lib/api.js', async () => {
    const { writes, reads } = server([[/.*/, {}]])
    await api.savePolicy({ booking_window_days: 21 })
    await api.checkInBooking(7, { customer_id: 2 })
    await api.confirmBooking(7, 'Cliente storico')
    await api.requestBooking({ line_id: 4 })
    await api.verifyBooking('a b', '123456')
    await api.loadAvailability({ line: 4, from: '2026-11-29', to: '' })
    expect(writes).toEqual([
      { method: 'PATCH', path: '/admin-policy/booking/', body: { booking_window_days: 21 } },
      { method: 'POST', path: '/booking/bookings/7/check-in/', body: { customer_id: 2 } },
      { method: 'POST', path: '/booking/bookings/7/confirm/', body: { overbook_reason: 'Cliente storico' } },
      { method: 'POST', path: '/public/booking/', body: { line_id: 4 } },
      { method: 'POST', path: '/public/booking/a%20b/verify/', body: { code: '123456' } },
    ])
    expect(reads()).toEqual(['/public/booking/availability/?line=4&from=2026-11-29'])
  })

  it('translates a refusal by its code, with its numbers', () => {
    const error = new ApiError('x', 400, { code: 'booking_cutoff', cutoff_hours: 12, detail: 'x' })
    expect(api.errorText(error, 'booking.new.failed')).toBe('La fascia oraria è troppo vicina: serve un preavviso di almeno 12 ore.')
    // a throttled request says how long to wait (Retry-After: the public requests are counted per hour)
    const throttled = new ApiError('x', 429, { detail: 'Troppe richieste: riprova tra 1800 secondi.', code: 'throttled' }, new Headers({ 'Retry-After': '1800' }))
    expect(api.errorText(throttled, 'booking.new.failed')).toBe('Troppe richieste: riprova tra 30 minuti.')
    expect(api.textToRanges('08:00-12:00, 14:00 - 18:00')).toEqual([['08:00', '12:00'], ['14:00', '18:00']])
    expect(api.rangesToText([['08:00', '12:00']])).toBe('08:00-12:00')
    expect(api.slotLabel({ starts_at: '2026-11-29T09:00:00+01:00', ends_at: '2026-11-29T10:00:00+01:00' })).toBe('09:00-10:00')
  })

  it('the office is told of a booking to confirm, with a link to the pending list and no personal data', () => {
    const toast = staffToast({ event: 'booking.requested', booking_id: 7, status: 'pending_verification' }, i18n.t.bind(i18n))
    expect(toast.title).toBe('Prenotazione da confermare')
    expect(staffLink({ event: 'booking.requested' })).toEqual({ path: '/bookings?tab=list&status=pending_verification' })
  })
})

describe('BookingPolicyPanel', () => {
  const POLICY = {
    booking_enabled: false, booking_confirmation: 'verify_contact', booking_capacity_ratio: '0.80', booking_window_days: 14,
    booking_cutoff_hours: 12, booking_cancel_cutoff_hours: 6, booking_no_show_limit: 2, booking_queue_priority: 'none',
    booking_overbooking_ratio: '1.00', booking_retention_days: 90, updated_at: null, updated_by_username: null,
  }

  it('the administrator saves only the changed fields, and sees the field errors of a refusal', async () => {
    const { writes } = server([
      [/^GET \/admin-policy\/booking\//, POLICY],
      [/^PATCH \/admin-policy\/booking\//, ({ init }) => (JSON.parse(init.body).booking_enabled
        ? [{ code: 'invalid_policy', detail: 'Regole della prenotazione non valide.', errors: { booking_enabled: "Pubblica prima l'informativa sulla privacy della prenotazione." } }, 400]
        : { ...POLICY, booking_window_days: 21, updated_by_username: 'admin', updated_at: '2026-11-26T10:00:00+01:00' })],
    ])
    const onSaved = vi.fn()
    wrap(<BookingPolicyPanel user={admin} onSaved={onSaved} />)
    for (const field of api.POLICY_FIELDS) expect(await screen.findByTestId(`policy-booking-${field}`)).toBeInTheDocument()
    expect(screen.getByTestId('policy-booking-save')).toBeDisabled()
    fireEvent.change(screen.getByTestId('policy-booking-booking_window_days'), { target: { value: '21' } })
    fireEvent.click(screen.getByTestId('policy-booking-save'))
    await screen.findByTestId('policy-booking-saved')
    expect(writes.at(-1)).toEqual({ method: 'PATCH', path: '/admin-policy/booking/', body: { booking_window_days: 21 } })
    expect(onSaved).toHaveBeenCalledTimes(1)
    fireEvent.click(within(screen.getByTestId('policy-booking-booking_enabled')).getByRole('checkbox'))
    fireEvent.click(screen.getByTestId('policy-booking-save'))
    expect(await screen.findByText("Pubblica prima l'informativa sulla privacy della prenotazione.")).toBeInTheDocument()
    expect(writes.at(-1).body).toEqual({ booking_enabled: true })
    fireEvent.change(screen.getByTestId('policy-booking-booking_capacity_ratio'), { target: { value: '1.5' } })
    expect(screen.getByTestId('policy-booking-save')).toBeDisabled()
  })

  it('keeps the numbers of the rules as wide as their values', async () => {
    server([[/^GET \/admin-policy\/booking\//, POLICY]])
    wrap(<BookingPolicyPanel user={admin} onSaved={vi.fn()} />)
    const width = (field) => screen.getByTestId(`policy-booking-${field}`).closest('.mantine-InputWrapper-root').style.maxWidth
    await screen.findByTestId('policy-booking-booking_window_days')
    expect(width('booking_window_days')).toContain('20rem')
    expect(width('booking_capacity_ratio')).toContain('20rem')
  })

  it('says a failed read of the rules with its retry, which reads them again', async () => {
    let down = true
    const { reads } = server([[/^GET \/admin-policy\/booking\//, () => (down ? [{ detail: 'Servizio non disponibile.' }, 503] : POLICY)]])
    wrap(<BookingPolicyPanel user={admin} onSaved={vi.fn()} />)
    const error = await screen.findByTestId('policy-booking-error')
    expect(error).toHaveTextContent('Servizio non disponibile.')
    expect(screen.queryByTestId('policy-booking-save')).toBeNull()
    down = false
    fireEvent.click(within(error).getByRole('button', { name: 'Riprova' }))
    expect(await screen.findByTestId('policy-booking-save')).toBeInTheDocument()
    expect(screen.queryByTestId('policy-booking-error')).toBeNull()
    expect(reads()).toEqual(['/admin-policy/booking/', '/admin-policy/booking/'])
  })

  it('the office reads the rules without saving them; the tablet does not see them', async () => {
    server([[/^GET \/admin-policy\/booking\//, POLICY]])
    const { unmount } = wrap(<BookingPolicyPanel user={office} onSaved={vi.fn()} />)
    expect(await screen.findByTestId('policy-booking-read-only')).toBeInTheDocument()
    expect(screen.queryByTestId('policy-booking-save')).toBeNull()
    expect(screen.getByTestId('policy-booking-booking_window_days')).toBeDisabled()
    unmount()
    const fetchMock = vi.fn()
    vi.stubGlobal('fetch', fetchMock)
    const { container } = wrap(<BookingPolicyPanel user={tablet} onSaved={vi.fn()} />)
    expect(container.querySelector('[data-test-subj^="policy-booking"]')).toBeNull()
    expect(fetchMock).not.toHaveBeenCalled()
  })
})

describe('BookingsPage', () => {
  const routes = (extra = []) => [
    ...extra,
    ['/booking/overview/', overview()],
    ['/booking/slots/', { from: TODAY, to: TODAY, results: [slot(9), slot(10, { availability: 'full', confirmed_kg: '800.000', remaining_kg: '0.000' })] }],
    [/^GET \/booking\/bookings\/\?/, page([booking()])],
    [/^GET \/booking\/bookings\/7\//, { ...booking(), notifications: [], no_show_count: 0 }],
    ['/booking/calendars/', [{ id: 9, line_id: 4, line_code: 'L1', line_name: 'Linea 1', is_active: true, slot_minutes: 60, slot_capacity_kg: '800.000',
      weekly_hours: { mon: [['08:00', '12:00']] }, min_kg: null, max_kg: null, valid_from: null, valid_to: null }]],
    ['/booking/closures/', []],
    ['/booking/privacy-notices/', []],
  ]

  it('the office sees the off state, its four tabs and the day with the slots and the bookings', async () => {
    server(routes())
    wrap(<BookingsPage user={office} />)
    expect(await screen.findByTestId('bookings-off')).toHaveTextContent('Prenotazione online spenta')
    expect(['day', 'list', 'calendars', 'privacy'].map((id) => screen.getByTestId(`bookings-tab-${id}`).textContent))
      .toEqual(['Giorno', 'Elenco', 'Calendari', 'Informativa'])
    const row = await screen.findByTestId('bookings-day-row-PR-7K3Q')
    expect(row).toHaveTextContent('Mario Rossi')
    expect(row).toHaveTextContent('Confermata')
    expect(screen.getByTestId('bookings-day-warning-PR-7K3Q-fascicolo_may_be_required')).toBeInTheDocument()
    expect(screen.getByTestId('bookings-slot-09:00')).toHaveTextContent('Disponibile')
    expect(screen.getByTestId('bookings-slot-10:00')).toHaveTextContent('Completo')
    expect(screen.getByTestId('bookings-new')).toBeInTheDocument()
    fireEvent.click(screen.getByTestId('bookings-tab-calendars'))
    expect(await screen.findByTestId('bookings-calendar-row-L1')).toHaveTextContent('60 min')
    fireEvent.click(screen.getByTestId('bookings-tab-privacy'))
    expect(await screen.findByTestId('bookings-privacy-none')).toBeInTheDocument()
  })

  it('says a failed read of the booking with its retry, which reads it again', async () => {
    let down = true
    const { reads } = server(routes([['/booking/overview/', () => (down ? [{ detail: 'Servizio non disponibile.' }, 503] : overview())]]))
    wrap(<BookingsPage user={office} />)
    const error = await screen.findByTestId('bookings-error')
    expect(error).toHaveTextContent('Servizio non disponibile.')
    expect(screen.queryByTestId('bookings-loading')).toBeNull()
    down = false
    fireEvent.click(within(error).getByRole('button', { name: 'Riprova' }))
    expect(await screen.findByTestId('bookings-off')).toBeInTheDocument()
    expect(screen.queryByTestId('bookings-error')).toBeNull()
    expect(reads().filter((url) => url === '/booking/overview/')).toHaveLength(2)
  })

  it('lists the privacy notice versions, the newest open', async () => {
    const notices = [
      { id: 2, version: 2, title: 'Informativa 2027', body_it: 'Testo nuovo', body_en: '', published_at: '2026-12-01T10:00:00+01:00' },
      { id: 1, version: 1, title: 'Informativa', body_it: 'Testo vecchio', body_en: '', published_at: '2026-11-26T10:00:00+01:00' },
    ]
    server(routes([['/booking/privacy-notices/', notices]]))
    wrap(<BookingsPage user={office} />, '/bookings?tab=privacy')
    const newest = await screen.findByTestId('bookings-privacy-version-2')
    expect(within(newest).getByRole('button', { name: /Informativa 2027/ })).toHaveAttribute('aria-expanded', 'true')
    const older = within(screen.getByTestId('bookings-privacy-version-1')).getByRole('button', { name: /Informativa/ })
    expect(older).toHaveAttribute('aria-expanded', 'false')
    fireEvent.click(older)
    expect(older).toHaveAttribute('aria-expanded', 'true')
  })

  it('names the toggle of each privacy version', async () => {
    server(routes([['/booking/privacy-notices/', [{ id: 1, version: 1, title: 'Informativa', body_it: 'Testo', body_en: '', published_at: '2026-11-26T10:00:00+01:00' }]]]))
    wrap(<BookingsPage user={office} />, '/bookings?tab=privacy')
    const toggle = await screen.findByTestId('bookings-privacy-version-1-toggle')
    expect(toggle).toBe(within(screen.getByTestId('bookings-privacy-version-1')).getByRole('button', { name: /Informativa/ }))
    expect(toggle).toHaveAttribute('aria-expanded', 'true')
  })

  it('puts the state of a time slot on its own line in every card, never beside the time where it wraps in some only', async () => {
    const two = [...LINES, { ...LINES[0], id: 5, code: 'L2', name: 'Linea 2', calendar_id: 10 }]
    server(routes([['/booking/overview/', overview({ lines: two })]]))
    wrap(<BookingsPage user={office} />)
    const card = await screen.findByTestId('bookings-slot-09:00')
    const state = within(card).getByText('Disponibile')
    const time = within(card).getByText('09:00-10:00').parentElement
    // no wrapping row holds the two: the state is a line of the card's column of its own
    expect(time.contains(state)).toBe(false)
    expect(state.closest('.mantine-Group-root')).toBeNull()
    expect(time.parentElement.contains(state)).toBe(true)
  })

  it('keeps «Linea» and its number together in the day\'s slots and bookings', async () => {
    const two = [...LINES, { ...LINES[0], id: 5, code: 'L2', name: 'Linea 2', calendar_id: 10 }]
    server(routes([['/booking/overview/', overview({ lines: two })]]))
    wrap(<BookingsPage user={office} />)
    const row = await screen.findByTestId('bookings-day-row-PR-7K3Q')
    expect(row.textContent).toContain('Linea\u00a01')
    // the slot and its line never break at the separator: «06:00-08:00 ·» alone on a line
    expect(screen.getByTestId('bookings-slot-09:00').textContent).toContain('09:00-10:00\u00a0·\u00a0Linea\u00a01')
  })

  it('says next to the title that the online booking is on, and how many requests wait', async () => {
    server(routes().map(([path, answer]) => (path === '/booking/overview/' ? [path, overview({ enabled: true, pending_count: 3 })] : [path, answer])))
    wrap(<BookingsPage user={office} />)
    expect(await screen.findByTestId('bookings-on')).toHaveTextContent("Prenotazione online attiva · conferma dell'ufficio")
    expect(screen.getByTestId('bookings-pending')).toHaveTextContent('3 da confermare')
    expect(screen.queryByTestId('bookings-off')).toBeNull()
  })

  it('the office publishes a privacy notice version', async () => {
    const { writes } = server(routes([[/^POST \/booking\/privacy-notices\//, [{ id: 1, version: 1, title: 'Informativa', body_it: 'Testo', body_en: '', published_at: '2026-11-26T10:00:00+01:00' }, 201]]]))
    wrap(<BookingsPage user={office} />, '/bookings?tab=privacy')
    fireEvent.change(await screen.findByTestId('bookings-privacy-title'), { target: { value: 'Informativa' } })
    fireEvent.change(screen.getByTestId('bookings-privacy-body-it'), { target: { value: 'Testo' } })
    fireEvent.click(screen.getByTestId('bookings-privacy-publish'))
    expect(await screen.findByTestId('bookings-privacy-published')).toHaveTextContent('Versione 1 pubblicata.')
    expect(writes.at(-1)).toEqual({ method: 'POST', path: '/booking/privacy-notices/', body: { title: 'Informativa', body_it: 'Testo', body_en: '' } })
  })

  it('the office saves a calendar with its weekly hours', async () => {
    const { writes } = server(routes([[/^PATCH \/booking\/calendars\/9\//, { id: 9 }]]))
    wrap(<BookingsPage user={office} />, '/bookings?tab=calendars')
    fireEvent.click(await screen.findByTestId('bookings-calendar-edit-L1'))
    expect(screen.getByTestId('bookings-calendar-hours-mon')).toHaveValue('08:00-12:00')
    fireEvent.change(screen.getByTestId('bookings-calendar-hours-tue'), { target: { value: '14:00-18:00' } })
    fireEvent.click(screen.getByTestId('bookings-calendar-save'))
    await waitFor(() => expect(writes).toHaveLength(1))
    expect(writes[0].body).toMatchObject({ is_active: true, slot_minutes: 60, weekly_hours: { mon: [['08:00', '12:00']], tue: [['14:00', '18:00']] } })
  })

  // the lines come with the overview, their calendars after: no «Crea calendario» on a line that
  // has one, before it is read
  it('offers to edit a line\'s calendar only once the calendars are read', async () => {
    let release
    const held = new Promise((resolve) => { release = resolve })
    const { reads } = server(routes([[/^GET \/booking\/calendars\//, () => held]]))
    wrap(<BookingsPage user={office} />, '/bookings?tab=calendars')
    await waitFor(() => expect(reads().some((path) => path.startsWith('/booking/calendars/'))).toBe(true))
    expect(screen.queryByTestId('bookings-calendar-edit-L1')).toBeNull()
    release([{ id: 9, line_id: 4, line_code: 'L1', line_name: 'Linea 1', is_active: true, slot_minutes: 60, slot_capacity_kg: '800.000',
      weekly_hours: { mon: [['08:00', '12:00']] }, min_kg: null, max_kg: null, valid_from: null, valid_to: null }])
    expect(await screen.findByTestId('bookings-calendar-edit-L1')).toHaveTextContent('Modifica')
  })

  it('the tablet has the day and the list only, and checks a booking in with 48 px targets', async () => {
    act(() => writeTouchMode('on'))
    const { writes } = server(routes([
      [/^POST \/booking\/bookings\/7\/check-in\//, booking({ status: 'converted', queue_ticket: { id: 31, queue_number: 12, status: 'queued' }, allowed_actions: [] })],
    ]))
    wrap(<BookingsPage user={tablet} />)
    const checkIn = await screen.findByTestId('bookings-checkin-PR-7K3Q')
    expect(screen.queryByTestId('bookings-tab-calendars')).toBeNull()
    expect(screen.queryByTestId('bookings-tab-privacy')).toBeNull()
    expect(screen.queryByTestId('bookings-new')).toBeNull()
    // the touch variant of the theme: buttons of 48 px
    expect(checkIn.style.getPropertyValue('--button-height')).toBe('calc(3rem * var(--mantine-scale))')
    fireEvent.click(checkIn)
    const modal = await screen.findByTestId('booking-checkin-modal')
    expect(within(modal).getByTestId('booking-checkin-unmatched')).toBeInTheDocument()
    expect(within(modal).queryByTestId('booking-checkin-consent-sms')).toBeNull() // the consent is the office's
    expect(within(modal).getByTestId('booking-checkin-confirm').style.getPropertyValue('--button-height')).toBe('calc(3rem * var(--mantine-scale))')
    expect(document.activeElement?.tagName).not.toBe('INPUT') // no keyboard opened by itself
    fireEvent.click(within(modal).getByTestId('booking-checkin-confirm'))
    await waitFor(() => expect(writes).toEqual([{ method: 'POST', path: '/booking/bookings/7/check-in/', body: {} }]))
    expect(await findToast('PR-7K3Q: arrivata, in coda come partita n. 12.')).toHaveAttribute('data-toast-color', 'green')
  })

  it('the list filters by state from the link of the staff notification', async () => {
    const { reads } = server(routes())
    wrap(<BookingsPage user={office} />, '/bookings?tab=list&status=pending_verification')
    expect(await screen.findByTestId('booking-row-PR-7K3Q')).toBeInTheDocument()
    expect(reads().some((url) => url.startsWith('/booking/bookings/?status=pending_verification'))).toBe(true)
    expect(screen.getByTestId('bookings-list-status')).toHaveValue('pending_verification')
  })
})

describe('BookingFlyout', () => {
  it('a confirmation beyond the capacity asks for the reason and sends it', async () => {
    let confirmations = 0
    const { writes } = server([
      [/^GET \/booking\/bookings\/7\//, { ...booking({ status: 'pending_verification', allowed_actions: ['confirm', 'cancel'], contact_phone: '+393331234512', contact_email: '' }), notifications: [] }],
      [/^POST \/booking\/bookings\/7\/confirm\//, () => {
        confirmations += 1
        return confirmations === 1
          ? [{ code: 'slot_full', detail: 'La fascia oraria non ha più posto per questa quantità.', overbookable: true, capacity_kg: '800.000', confirmed_kg: '600.000' }, 409]
          : booking({ status: 'confirmed', overbooked_reason: 'Cliente storico' })
      }],
    ])
    const onChanged = vi.fn()
    wrap(<BookingFlyout bookingId={7} user={office} onClose={vi.fn()} onChanged={onChanged} />)
    expect(await screen.findByTestId('booking-flyout-details')).toHaveTextContent('+393331234512')
    fireEvent.click(screen.getByTestId('booking-flyout-confirm'))
    const callout = await screen.findByTestId('booking-flyout-overbook')
    expect(callout).toHaveTextContent('Fascia oraria piena: 600 kg confermati su 800 kg.')
    expect(screen.getByTestId('booking-flyout-overbook-confirm')).toBeDisabled()
    fireEvent.change(screen.getByTestId('booking-flyout-overbook-reason'), { target: { value: 'Cliente storico' } })
    fireEvent.click(screen.getByTestId('booking-flyout-overbook-confirm'))
    await waitFor(() => expect(writes).toHaveLength(2))
    expect(writes.map((item) => item.body)).toEqual([{}, { overbook_reason: 'Cliente storico' }])
    await waitFor(() => expect(onChanged).toHaveBeenCalled())
  })

  it('the office cancels with a reason; the tablet sees neither the contact nor the office actions', async () => {
    const { writes } = server([
      [/^GET \/booking\/bookings\/7\//, { ...booking(), notifications: [{ id: 1, event: 'booking_confirmed', channel: 'sms', status: 'sent', error_code: '', created_at: `${TODAY}T08:00:00+01:00`, sent_at: null }] }],
      [/^POST \/booking\/bookings\/7\/cancel\//, booking({ status: 'cancelled_by_mill' })],
    ])
    const { unmount } = wrap(<BookingFlyout bookingId={7} user={office} onClose={vi.fn()} />)
    expect(await screen.findByTestId('booking-notification-booking_confirmed')).toHaveTextContent('Prenotazione confermata')
    fireEvent.click(screen.getByTestId('booking-flyout-cancel'))
    // without a reason nothing is sent
    fireEvent.click(await screen.findByTestId('booking-cancel-confirm'))
    await new Promise((resolve) => { setTimeout(resolve, 50) })
    expect(writes).toEqual([])
    fireEvent.change(screen.getByTestId('booking-cancel-reason'), { target: { value: 'Linea ferma' } })
    fireEvent.click(screen.getByTestId('booking-cancel-confirm'))
    await waitFor(() => expect(writes).toEqual([{ method: 'POST', path: '/booking/bookings/7/cancel/', body: { reason: 'Linea ferma' } }]))
    unmount()
    server([[/^GET \/booking\/bookings\/7\//, { ...booking({ allowed_actions: ['check_in'] }), notifications: [] }]])
    wrap(<BookingFlyout bookingId={7} user={tablet} onClose={vi.fn()} />)
    expect(await screen.findByTestId('booking-flyout-checkin')).toBeInTheDocument()
    expect(screen.queryByTestId('booking-flyout-cancel')).toBeNull()
    expect(screen.queryByTestId('booking-flyout-reissue')).toBeNull()
    expect(screen.getByTestId('booking-flyout-details')).not.toHaveTextContent('Telefono')
  })
})

describe('public booking pages', () => {
  const INFO = {
    branding: { mill_name: 'Frantoio Prova', mill_logo_url: '' }, lines: [{ id: 4, code: 'L1', name: 'Linea 1', slot_minutes: 60, min_kg: null, max_kg: null }],
    window_days: 14, cutoff_hours: 12, cancel_cutoff_hours: 6, privacy_notice: { version: 3, title: 'Informativa', body: 'Il testo.' },
    channels: { sms: true, email: false },
  }

  function Location() {
    const location = useLocation()
    return <div data-test-subj="location">{`${location.pathname}${location.search}`}</div>
  }

  it('says the booking is off while the server answers booking_disabled', async () => {
    server([['/public/booking/', [{ code: 'booking_disabled', detail: 'La prenotazione online non è attiva.' }, 404]]])
    wrap(<PublicBookingPage />, '/public/booking')
    expect(await screen.findByTestId('public-booking-disabled')).toHaveTextContent('La prenotazione online non è attiva')
  })

  it('says the kilos a line takes as people write them, never the API\'s decimals, with one limit or both', async () => {
    for (const [limits, text] of [
      [{ min_kg: '100.000', max_kg: '5000.000' }, 'Da 100 a 5000 kg.'],
      [{ min_kg: null, max_kg: '5000.000' }, 'Fino a 5000 kg.'],
      [{ min_kg: '100.500', max_kg: null }, 'Almeno 100,5 kg.'],
    ]) {
      server([[/^GET \/public\/booking\/\?/, { ...INFO, lines: [{ ...INFO.lines[0], ...limits }] }]])
      const { unmount } = wrap(<PublicBookingPage />, '/public/booking')
      expect(await screen.findByText(text)).toBeInTheDocument()
      expect(screen.queryByText(/—/)).toBeNull()
      unmount()
      vi.unstubAllGlobals()
    }
  })

  it('says no limit of kilos for a line without any', async () => {
    server([[/^GET \/public\/booking\/\?/, INFO]])
    wrap(<PublicBookingPage />, '/public/booking')
    expect(await screen.findByTestId('public-booking-kg')).toBeInTheDocument()
    expect(screen.queryByText(/^(Da|Fino a|Almeno) /)).toBeNull()
  })

  it('sends a request with the slot, the contact and the version of the information read, then opens the booking', async () => {
    const day = addDays(TODAY, 3)
    const { writes } = server([
      [/^GET \/public\/booking\/availability\//, { line_id: 4, slots: [
        { starts_at: `${day}T09:00:00+01:00`, ends_at: `${day}T10:00:00+01:00`, availability: 'limited' },
        { starts_at: `${day}T10:00:00+01:00`, ends_at: `${day}T11:00:00+01:00`, availability: 'full' },
      ] }],
      [/^GET \/public\/booking\/\?/, INFO],
      [/^POST \/public\/booking\//, [{ code: 'PR-7K3Q', token: 'tok-1', manage_url: 'http://x/public/booking/manage?t=tok-1', status: 'pending_verification',
        contact_masked: '+39 *** *** 12', awaiting: 'code', verification: { channel: 'sms' }, notices: [] }, 201]],
    ])
    wrap(
      <Routes>
        <Route path="/public/booking" element={<PublicBookingPage />} />
        <Route path="/public/booking/manage" element={<Location />} />
      </Routes>,
      '/public/booking',
    )
    expect(await screen.findByTestId('public-booking-notice')).toHaveTextContent('Il testo.')
    fireEvent.change(screen.getByTestId('public-booking-day'), { target: { value: day } })
    expect(await screen.findByTestId('public-booking-slot-10:00')).toBeDisabled()
    fireEvent.click(screen.getByTestId('public-booking-slot-09:00'))
    fireEvent.change(screen.getByTestId('public-booking-kg'), { target: { value: '300' } })
    fireEvent.change(screen.getByTestId('public-booking-name'), { target: { value: 'Mario Rossi' } })
    fireEvent.change(screen.getByTestId('public-booking-phone'), { target: { value: '333 1234512' } })
    // the information is not read yet: the page says so under it and sends nothing
    fireEvent.click(screen.getByTestId('public-booking-submit'))
    expect(await screen.findByTestId('public-booking-privacy-error')).toHaveTextContent("Conferma di aver letto l'informativa.")
    expect(within(screen.getByTestId('public-booking-privacy')).getByRole('checkbox')).toHaveFocus()
    expect(writes).toEqual([])
    fireEvent.click(within(screen.getByTestId('public-booking-privacy')).getByRole('checkbox'))
    expect(screen.queryByTestId('public-booking-privacy-error')).toBeNull()
    fireEvent.click(screen.getByTestId('public-booking-submit'))
    expect(await screen.findByTestId('location')).toHaveTextContent('/public/booking/manage?t=tok-1')
    expect(writes).toEqual([{ method: 'POST', path: '/public/booking/', body: {
      line_id: 4, starts_at: `${day}T09:00:00+01:00`, estimated_kg: '300', is_organic: false, certification: '', oil_destination: '',
      contact_name: 'Mario Rossi', contact_phone: '333 1234512', contact_email: '', language: 'it', privacy_notice_version: 3, privacy_acknowledged: true,
    } }])
  })

  it('keeps «Prenota la molitura» active, says under each field what is missing and focuses the first', async () => {
    const { writes } = server([[/^GET \/public\/booking\/\?/, INFO]])
    wrap(<PublicBookingPage />, '/public/booking')
    const submit = await screen.findByTestId('public-booking-submit')
    expect(submit).toBeEnabled()
    expect(submit).toHaveTextContent('Prenota la molitura')
    // nothing is said before a first try
    expect(screen.queryByTestId('public-booking-day-error')).toBeNull()
    fireEvent.click(submit)
    expect(await screen.findByTestId('public-booking-day-error')).toHaveTextContent('Scegli il giorno.')
    expect(screen.getByTestId('public-booking-kg-error')).toHaveTextContent('Indica i kg di olive.')
    expect(screen.getByTestId('public-booking-name-error')).toHaveTextContent('Indica il nome.')
    expect(screen.getByTestId('public-booking-contact-error')).toHaveTextContent("Indica un telefono o un'email.")
    expect(screen.getByTestId('public-booking-privacy-error')).toHaveTextContent("Conferma di aver letto l'informativa.")
    expect(screen.getByTestId('public-booking-day')).toHaveFocus()
    expect(screen.getByTestId('public-booking-name')).toHaveAttribute('aria-invalid', 'true')
    expect(screen.getByTestId('public-booking-email')).toHaveAttribute('aria-invalid', 'true')
    // the errors follow the fields once shown
    fireEvent.change(screen.getByTestId('public-booking-name'), { target: { value: 'Mario Rossi' } })
    expect(screen.queryByTestId('public-booking-name-error')).toBeNull()
    fireEvent.change(screen.getByTestId('public-booking-email'), { target: { value: 'mario@example.org' } })
    expect(screen.queryByTestId('public-booking-contact-error')).toBeNull()
    expect(writes).toEqual([])
  })

  it('marks the required fields, the contact as one group of two', async () => {
    server([[/^GET \/public\/booking\/\?/, INFO]])
    wrap(<PublicBookingPage />, '/public/booking')
    expect(await screen.findByTestId('public-booking-name')).toBeRequired()
    expect(screen.getByTestId('public-booking-day')).toBeRequired()
    expect(screen.getByTestId('public-booking-kg')).toBeRequired()
    expect(within(screen.getByTestId('public-booking-privacy')).getByRole('checkbox')).toBeRequired()
    // telephone or email: the group is required, neither field alone
    const contact = screen.getByRole('group', { name: /Telefono o email/ })
    expect(contact).toHaveTextContent('*')
    expect(screen.getByTestId('public-booking-phone')).not.toBeRequired()
    expect(screen.getByTestId('public-booking-email')).not.toBeRequired()
    // the theme's asterisk, as on the fields
    expect(screen.getByTestId('public-booking-privacy').querySelector('.mantine-Checkbox-label').className).toMatch(/required/)
  })

  it('asks for a time slot of the day chosen and focuses the first free one', async () => {
    const day = addDays(TODAY, 3)
    server([
      [/^GET \/public\/booking\/availability\//, { line_id: 4, slots: [
        { starts_at: `${day}T09:00:00+01:00`, ends_at: `${day}T10:00:00+01:00`, availability: 'full' },
        { starts_at: `${day}T10:00:00+01:00`, ends_at: `${day}T11:00:00+01:00`, availability: 'available' },
      ] }],
      [/^GET \/public\/booking\/\?/, INFO],
    ])
    wrap(<PublicBookingPage />, '/public/booking')
    fireEvent.change(await screen.findByTestId('public-booking-day'), { target: { value: day } })
    await screen.findByTestId('public-booking-slot-10:00')
    expect(screen.getByRole('group', { name: /Fascia oraria/ })).toBeInTheDocument()
    fireEvent.click(screen.getByTestId('public-booking-submit'))
    expect(await screen.findByTestId('public-booking-slot-error')).toHaveTextContent('Scegli una fascia oraria.')
    expect(screen.queryByTestId('public-booking-day-error')).toBeNull()
    expect(screen.getByTestId('public-booking-slot-10:00')).toHaveFocus()
    fireEvent.click(screen.getByTestId('public-booking-slot-10:00'))
    expect(screen.queryByTestId('public-booking-slot-error')).toBeNull()
  })

  it('offers a retry when the page cannot be read', async () => {
    let down = true
    server([[/^GET \/public\/booking\/\?/, () => (down ? [{ detail: 'Servizio non disponibile.' }, 503] : INFO)]])
    wrap(<PublicBookingPage />, '/public/booking')
    const failure = await screen.findByTestId('public-booking-error')
    down = false
    fireEvent.click(within(failure).getByTestId('public-booking-error-retry'))
    expect(await screen.findByTestId('public-booking-notice')).toHaveTextContent('Il testo.')
    expect(screen.queryByTestId('public-booking-error')).toBeNull()
  })

  it('says a failed read of the time slots with its retry, never that the day has none', async () => {
    const day = addDays(TODAY, 3)
    let down = true
    server([
      [/^GET \/public\/booking\/availability\//, () => (down ? [{ detail: 'Errore interno.' }, 500]
        : { line_id: 4, slots: [{ starts_at: `${day}T09:00:00+01:00`, ends_at: `${day}T10:00:00+01:00`, availability: 'available' }] })],
      [/^GET \/public\/booking\/\?/, INFO],
    ])
    wrap(<PublicBookingPage />, '/public/booking')
    fireEvent.change(await screen.findByTestId('public-booking-day'), { target: { value: day } })
    const failure = await screen.findByTestId('public-booking-slots-error')
    expect(screen.queryByTestId('public-booking-no-slots')).toBeNull()
    down = false
    fireEvent.click(within(failure).getByTestId('public-booking-slots-error-retry'))
    expect(await screen.findByTestId('public-booking-slot-09:00')).toBeInTheDocument()
    expect(screen.queryByTestId('public-booking-slots-error')).toBeNull()
  })

  describe('what the request misses and what the server refuses, said where it applies', () => {
    const day = addDays(TODAY, 3)
    const slotAt = (hour, availability = 'available') => ({
      starts_at: `${day}T${String(hour).padStart(2, '0')}:00:00+01:00`, ends_at: `${day}T${String(hour + 1).padStart(2, '0')}:00:00+01:00`, availability,
    })
    const chooseDay = async () => fireEvent.change(await screen.findByTestId('public-booking-day'), { target: { value: day } })
    const fillTheRest = () => {
      fireEvent.change(screen.getByTestId('public-booking-kg'), { target: { value: '300' } })
      fireEvent.change(screen.getByTestId('public-booking-name'), { target: { value: 'Mario Rossi' } })
      fireEvent.change(screen.getByTestId('public-booking-phone'), { target: { value: '333 1234512' } })
      fireEvent.click(within(screen.getByTestId('public-booking-privacy')).getByRole('checkbox'))
    }

    it('names the missing contact on the group and on both its fields, and the missing slot on each slot', async () => {
      server([[/^GET \/public\/booking\/availability\//, { line_id: 4, slots: [slotAt(9), slotAt(10)] }], [/^GET \/public\/booking\/\?/, INFO]])
      wrap(<PublicBookingPage />, '/public/booking')
      await chooseDay()
      await screen.findByTestId('public-booking-slot-09:00')
      fireEvent.click(screen.getByTestId('public-booking-submit'))
      const contact = "Indica un telefono o un'email."
      expect(await screen.findByTestId('public-booking-contact-error')).toHaveTextContent(contact)
      expect(screen.getByTestId('public-booking-phone')).toHaveAccessibleDescription(contact)
      expect(screen.getByTestId('public-booking-email')).toHaveAccessibleDescription(contact)
      expect(screen.getByRole('group', { name: /Telefono o email/ })).toHaveAccessibleDescription(contact)
      expect(screen.getByTestId('public-booking-slot-09:00')).toHaveAccessibleDescription('Scegli una fascia oraria.')
      expect(screen.getByRole('group', { name: /Fascia oraria/ })).toHaveAccessibleDescription('Scegli una fascia oraria.')
      // once filled, nothing describes them any more
      fireEvent.change(screen.getByTestId('public-booking-phone'), { target: { value: '333 1234512' } })
      fireEvent.click(screen.getByTestId('public-booking-slot-09:00'))
      expect(screen.getByTestId('public-booking-email')).not.toHaveAccessibleDescription(contact)
      expect(screen.getByTestId('public-booking-slot-09:00')).not.toHaveAccessibleDescription('Scegli una fascia oraria.')
    })

    it('leaves a failed read of the slots to its alert and focuses its retry', async () => {
      const { writes } = server([[/^GET \/public\/booking\/availability\//, [{ detail: 'Errore interno.' }, 500]], [/^GET \/public\/booking\/\?/, INFO]])
      wrap(<PublicBookingPage />, '/public/booking')
      await chooseDay()
      await screen.findByTestId('public-booking-slots-error')
      fillTheRest()
      fireEvent.click(screen.getByTestId('public-booking-submit'))
      await waitFor(() => expect(screen.getByTestId('public-booking-slots-error-retry')).toHaveFocus())
      // the box of the alert is a hook for the focus, no field: it says nothing to assistive technology
      expect(screen.getByTestId('public-booking-slots-error').parentElement).not.toHaveAttribute('aria-invalid')
      expect(screen.queryByTestId('public-booking-day-error')).toBeNull()
      expect(screen.queryByTestId('public-booking-slot-error')).toBeNull()
      expect(writes).toEqual([])
    })

    it('takes a day with every slot full for a day without a free one', async () => {
      const { writes } = server([[/^GET \/public\/booking\/availability\//, { line_id: 4, slots: [slotAt(9, 'full'), slotAt(10, 'full')] }], [/^GET \/public\/booking\/\?/, INFO]])
      wrap(<PublicBookingPage />, '/public/booking')
      await chooseDay()
      await screen.findByTestId('public-booking-slot-09:00')
      fillTheRest()
      fireEvent.click(screen.getByTestId('public-booking-submit'))
      expect(await screen.findByTestId('public-booking-day-error')).toHaveTextContent('Scegli un giorno con fasce orarie libere.')
      expect(screen.queryByTestId('public-booking-slot-error')).toBeNull()
      expect(screen.getByTestId('public-booking-day')).toHaveFocus()
      expect(writes).toEqual([])
    })

    it('says the slots are on their way to a request sent before them, then asks for one', async () => {
      const { fetchMock, writes } = server([[/^GET \/public\/booking\/availability\//, { line_id: 4, slots: [slotAt(9)] }], [/^GET \/public\/booking\/\?/, INFO]])
      let release
      const gate = new Promise((resolve) => { release = resolve })
      vi.stubGlobal('fetch', vi.fn(async (url, init) => {
        if (String(url).includes('/public/booking/availability/')) await gate
        return fetchMock(url, init)
      }))
      wrap(<PublicBookingPage />, '/public/booking')
      await chooseDay()
      fillTheRest()
      fireEvent.click(screen.getByTestId('public-booking-submit'))
      expect(await screen.findByTestId('public-booking-slots-loading')).toHaveTextContent('Le fasce orarie del giorno si stanno caricando.')
      expect(writes).toEqual([])
      await act(async () => release())
      expect(await screen.findByTestId('public-booking-slot-error')).toHaveTextContent('Scegli una fascia oraria.')
      expect(screen.queryByTestId('public-booking-slots-loading')).toBeNull()
    })

    it('puts the server\'s refusal of a field under it, focuses it and clears it once the field changes', async () => {
      let answer = [{ code: 'invalid_contact', detail: 'Recapito non valido.', fields: ['contact_phone'] }, 400]
      server([
        [/^GET \/public\/booking\/availability\//, { line_id: 4, slots: [slotAt(9)] }],
        [/^GET \/public\/booking\/\?/, INFO],
        [/^POST \/public\/booking\//, () => answer],
      ])
      wrap(<PublicBookingPage />, '/public/booking')
      await chooseDay()
      fireEvent.click(await screen.findByTestId('public-booking-slot-09:00'))
      fillTheRest()
      fireEvent.click(screen.getByTestId('public-booking-submit'))
      const phone = screen.getByTestId('public-booking-phone')
      await waitFor(() => expect(phone).toHaveAccessibleDescription('Telefono o email non validi.'))
      expect(phone).toHaveFocus()
      expect(screen.queryByTestId('public-booking-submit-error')).toBeNull()
      fireEvent.change(phone, { target: { value: '333 7654321' } })
      expect(phone).not.toHaveAccessibleDescription('Telefono o email non validi.')

      answer = [{ code: 'kg_out_of_range', detail: 'Quantità fuori dai limiti.', min_kg: '100.000', max_kg: '5000.000' }, 400]
      fireEvent.click(screen.getByTestId('public-booking-submit'))
      expect(await screen.findByTestId('public-booking-kg-error')).toHaveTextContent('Quantità di olive fuori dai limiti della linea.')
      expect(screen.getByTestId('public-booking-kg')).toHaveFocus()

      // a refusal of no field stays by the button
      answer = [{ code: 'contact_throttled', detail: 'Troppe prenotazioni attive per questo recapito.' }, 429]
      fireEvent.change(screen.getByTestId('public-booking-kg'), { target: { value: '400' } })
      fireEvent.click(screen.getByTestId('public-booking-submit'))
      expect(await screen.findByTestId('public-booking-submit-error')).toBeInTheDocument()
    })
  })

  it("a booking's own page offers a retry after a failed read, none for a booking that does not exist", async () => {
    window.history.replaceState({}, '', '/public/booking/manage?t=tok-1')
    let answer = [{ detail: 'Servizio non disponibile.' }, 503]
    server([[/^GET \/public\/booking\/tok-1\//, () => answer]])
    const { unmount } = wrap(<PublicBookingManagePage />, '/public/booking/manage?t=tok-1')
    const failure = await screen.findByTestId('public-manage-error')
    answer = { code: 'PR-7K3Q', status: 'confirmed', slot: { starts_at: `${TODAY}T09:00:00+01:00`, ends_at: `${TODAY}T10:00:00+01:00`, line_name: 'Linea 1' },
      estimated_kg: '300.000', is_organic: false, certification: null, oil_destination: null, name_masked: 'M*** R***', contact_masked: '+39 *** *** 12',
      awaiting: null, cancellable: false, cancel_until: null, notices: [], partita: null }
    fireEvent.click(within(failure).getByTestId('public-manage-error-retry'))
    expect(await screen.findByTestId('public-manage-code')).toHaveTextContent('PR-7K3Q')
    expect(screen.queryByTestId('public-manage-error')).toBeNull()
    unmount()
    vi.unstubAllGlobals()

    server([[/^GET \/public\/booking\/tok-1\//, [{ detail: 'Prenotazione non trovata.' }, 404]]])
    wrap(<PublicBookingManagePage />, '/public/booking/manage?t=tok-1')
    expect(await screen.findByTestId('public-manage-error')).toHaveTextContent('Prenotazione non trovata.')
    expect(screen.queryByTestId('public-manage-error-retry')).toBeNull()
  })

  it("a booking's own page says a read failed on the way, never that the booking does not exist", async () => {
    window.history.replaceState({}, '', '/public/booking/manage?t=tok-1')
    vi.stubGlobal('fetch', vi.fn(async () => { throw new TypeError('Failed to fetch') }))
    wrap(<PublicBookingManagePage />, '/public/booking/manage?t=tok-1')
    const failure = await screen.findByTestId('public-manage-error')
    expect(failure).toHaveTextContent('Impossibile caricare la prenotazione.')
    expect(failure).not.toHaveTextContent('non trovata')
    expect(within(failure).getByTestId('public-manage-error-retry')).toBeInTheDocument()
  })

  it("a booking's own page stops its reloads at a booking that does not exist, and keeps them after a failure on the way", async () => {
    window.history.replaceState({}, '', '/public/booking/manage?t=tok-1')
    vi.useFakeTimers({ shouldAdvanceTime: true })
    try {
      const { fetchMock } = server([[/^GET \/public\/booking\/tok-1\//, [{ detail: 'Prenotazione non trovata.' }, 404]]])
      const { unmount } = wrap(<PublicBookingManagePage />, '/public/booking/manage?t=tok-1')
      await screen.findByTestId('public-manage-error')
      await act(async () => { vi.advanceTimersByTime(3 * 60_000) })
      expect(fetchMock).toHaveBeenCalledTimes(1)
      unmount()
      vi.unstubAllGlobals()

      const down = server([[/^GET \/public\/booking\/tok-1\//, [{ detail: 'Servizio non disponibile.' }, 503]]])
      wrap(<PublicBookingManagePage />, '/public/booking/manage?t=tok-1')
      await screen.findByTestId('public-manage-error')
      await act(async () => { vi.advanceTimersByTime(60_000) })
      await waitFor(() => expect(down.fetchMock).toHaveBeenCalledTimes(2))
    } finally {
      vi.useRealTimers()
    }
  })

  it("a booking's own page takes the contact's code, says a wrong one and cancels in time", async () => {
    window.history.replaceState({}, '', '/public/booking/manage?t=tok-1')
    const own = (fields = {}) => ({
      code: 'PR-7K3Q', status: 'pending_verification', slot: { starts_at: `${TODAY}T09:00:00+01:00`, ends_at: `${TODAY}T10:00:00+01:00`, line_name: 'Linea 1' },
      estimated_kg: '300.000', is_organic: false, certification: null, oil_destination: null, name_masked: 'M*** R***', contact_masked: '+39 *** *** 12',
      awaiting: 'code', cancellable: true, cancel_until: `${TODAY}T03:00:00+01:00`, notices: [], partita: null, ...fields,
    })
    let attempts = 0
    const { writes } = server([
      [/^GET \/public\/booking\/tok-1\//, own()],
      [/^POST \/public\/booking\/tok-1\/verify\//, () => {
        attempts += 1
        return attempts === 1 ? [{ code: 'verification_failed', detail: 'Codice non corretto.', attempts_left: 4 }, 400]
          : own({ status: 'confirmed', awaiting: null })
      }],
      [/^POST \/public\/booking\/tok-1\/cancel\//, own({ status: 'cancelled_by_customer', awaiting: null, cancellable: false })],
    ])
    wrap(<PublicBookingManagePage />, '/public/booking/manage?t=tok-1')
    expect(await screen.findByTestId('public-manage-code')).toHaveTextContent('PR-7K3Q')
    expect(screen.getByTestId('public-manage-details')).toHaveTextContent('M*** R***')
    fireEvent.change(screen.getByTestId('public-booking-code'), { target: { value: '12a3456' } })
    expect(screen.getByTestId('public-booking-code')).toHaveValue('123456')
    fireEvent.click(screen.getByTestId('public-booking-verify'))
    expect(await screen.findByTestId('public-manage-action-error')).toHaveTextContent('Codice non corretto o scaduto.')
    fireEvent.click(screen.getByTestId('public-booking-verify'))
    await waitFor(() => expect(screen.getByTestId('public-manage-status')).toHaveAttribute('data-status', 'confirmed'))
    expect(screen.queryByTestId('public-manage-verify')).toBeNull()
    fireEvent.click(screen.getByTestId('public-booking-cancel'))
    fireEvent.click(await screen.findByTestId('confirmModalConfirmButton'))
    await waitFor(() => expect(screen.getByTestId('public-manage-status')).toHaveAttribute('data-status', 'cancelled_by_customer'))
    expect(writes.map((item) => item.path)).toEqual(['/public/booking/tok-1/verify/', '/public/booking/tok-1/verify/', '/public/booking/tok-1/cancel/'])
    expect(screen.queryByTestId('public-booking-cancel')).toBeNull()
  })

  it('a new code beyond the last one allowed says to contact the mill, not to retry later', async () => {
    window.history.replaceState({}, '', '/public/booking/manage?t=tok-1')
    const { writes } = server([
      [/^GET \/public\/booking\/tok-1\//, {
        code: 'PR-7K3Q', status: 'pending_verification', slot: { starts_at: `${TODAY}T09:00:00+01:00`, ends_at: `${TODAY}T10:00:00+01:00`, line_name: 'Linea 1' },
        estimated_kg: '300.000', is_organic: false, certification: null, oil_destination: null, name_masked: 'M*** R***', contact_masked: '+39 *** *** 12',
        awaiting: 'code', cancellable: true, cancel_until: `${TODAY}T03:00:00+01:00`, notices: [], partita: null,
      }],
      [/^POST \/public\/booking\/tok-1\/resend\//, [{ code: 'booking_code_limit', detail: 'Limite dei codici raggiunto.' }, 429]],
    ])
    wrap(<PublicBookingManagePage />, '/public/booking/manage?t=tok-1')
    fireEvent.click(await screen.findByTestId('public-booking-resend'))
    const refusal = await screen.findByTestId('public-manage-action-error')
    expect(refusal).toHaveTextContent('Hai già chiesto il numero massimo di codici per questa prenotazione: contatta il frantoio.')
    expect(refusal).not.toHaveTextContent('riprova')
    expect(writes.map((item) => item.path)).toEqual(['/public/booking/tok-1/resend/'])
    expect(screen.getByTestId('public-manage-verify')).toBeInTheDocument()
  })
})

describe('the office types a booking, closes a line and checks a customer in', () => {
  const base = (extra = []) => [
    ...extra,
    ['/booking/overview/', overview({ enabled: true })],
    ['/booking/slots/', { from: TODAY, to: TODAY, results: [slot(9), slot(10, { past: true })] }],
    [/^GET \/booking\/bookings\/\?/, page([booking({ customer: { id: 22, customer_number: 'C0022', full_name: 'Cliente C0022' } })])],
    ['/booking/calendars/', [{ id: 9, line_id: 4, line_code: 'L1', line_name: 'Linea 1', is_active: true, slot_minutes: 60, slot_capacity_kg: '800.000',
      weekly_hours: { mon: [['08:00', '12:00']] }, min_kg: null, max_kg: null, valid_from: null, valid_to: null }]],
  ]

  it('types a booking on a slot of the day, beyond the capacity only with a reason, and shows its link once', async () => {
    let attempts = 0
    const { writes } = server(base([[/^POST \/booking\/bookings\/$/, () => {
      attempts += 1
      return attempts === 1
        ? [{ code: 'slot_full', detail: 'La fascia oraria non ha più posto per questa quantità.', overbookable: true, capacity_kg: '800.000', confirmed_kg: '600.000' }, 409]
        : [booking({ code: 'PR-9ZZZ', manage_url: 'http://x/public/booking/manage?t=tok-9' }), 201]
    }]]))
    wrap(<BookingsPage user={office} />)
    fireEvent.click(await screen.findByTestId('bookings-new'))
    const flyout = await screen.findByTestId('booking-new-flyout')
    const slotSelect = within(flyout).getByTestId('booking-new-slot')
    await waitFor(() => expect(within(slotSelect).getAllByRole('option')).toHaveLength(2)) // "Scegli la fascia oraria" and 09:00 (10:00 is past)
    expect(slotSelect).toHaveTextContent('09:00-10:00 · liberi 300 kg')
    fireEvent.change(slotSelect, { target: { value: `${TODAY}T09:00:00+01:00` } })
    fireEvent.change(within(flyout).getByTestId('booking-new-kg'), { target: { value: '300' } })
    fireEvent.change(within(flyout).getByTestId('booking-new-name'), { target: { value: 'Mario Rossi' } })
    fireEvent.change(within(flyout).getByTestId('booking-new-phone'), { target: { value: '333 1234512' } })
    fireEvent.click(within(flyout).getByTestId('booking-new-save'))
    expect(await within(flyout).findByTestId('booking-new-overbook')).toHaveTextContent('Fascia oraria piena: 600 kg confermati su 800 kg.')
    // the reason first
    fireEvent.click(within(flyout).getByTestId('booking-new-save'))
    await new Promise((resolve) => { setTimeout(resolve, 50) })
    expect(writes).toHaveLength(1)
    fireEvent.change(within(flyout).getByTestId('booking-new-overbook-reason'), { target: { value: 'Cliente storico' } })
    fireEvent.click(within(flyout).getByTestId('booking-new-save'))
    expect(await within(flyout).findByTestId('booking-new-created')).toHaveTextContent('Prenotazione PR-9ZZZ registrata.')
    expect(within(flyout).getByTestId('booking-new-link')).toHaveTextContent('http://x/public/booking/manage?t=tok-9')
    const sent = {
      line_id: 4, starts_at: `${TODAY}T09:00:00+01:00`, estimated_kg: '300', is_organic: false, certification: '', oil_destination: '',
      contact_name: 'Mario Rossi', contact_phone: '333 1234512', contact_email: '', language: 'it', confirm: true,
    }
    expect(writes.map((item) => item.body)).toEqual([sent, { ...sent, overbook_reason: 'Cliente storico' }])
    expect(within(flyout).queryByTestId('booking-new-save')).toBeNull()
  })

  it('opens a new booking on the slot tapped in the day', async () => {
    server(base())
    wrap(<BookingsPage user={office} />)
    fireEvent.click(await screen.findByTestId('bookings-slot-09:00'))
    const flyout = await screen.findByTestId('booking-new-flyout')
    await waitFor(() => expect(within(flyout).getByTestId('booking-new-slot')).toHaveValue(`${TODAY}T09:00:00+01:00`))
  })

  it('moves the day back and forth, and back to today', async () => {
    const { reads } = server(base())
    wrap(<BookingsPage user={office} />)
    await screen.findByTestId('bookings-day-row-PR-7K3Q')
    const tomorrow = addDays(TODAY, 1)
    fireEvent.click(screen.getByTestId('bookings-day-next'))
    await waitFor(() => expect(screen.getByTestId('bookings-day-date')).toHaveValue(tomorrow))
    await waitFor(() => expect(reads().some((url) => url.startsWith(`/booking/slots/?from=${tomorrow}&to=${tomorrow}`))).toBe(true))
    fireEvent.click(screen.getByTestId('bookings-day-previous'))
    fireEvent.click(screen.getByTestId('bookings-day-previous'))
    await waitFor(() => expect(screen.getByTestId('bookings-day-date')).toHaveValue(addDays(TODAY, -1)))
    fireEvent.click(screen.getByTestId('bookings-day-today'))
    await waitFor(() => expect(screen.getByTestId('bookings-day-date')).toHaveValue(TODAY))
  })

  it('adds a closure of every line, says the bookings it covers, and deletes it', async () => {
    let closures = []
    const { writes } = server(base([
      [/^POST \/booking\/closures\//, () => {
        closures = [{ id: 5, calendar_id: null, starts_at: '2026-12-01T08:00:00+01:00', ends_at: '2026-12-01T12:00:00+01:00', reason: 'Manutenzione' }]
        return [{ ...closures[0], warnings: [{ code: 'closure_has_bookings', count: 2 }] }, 201]
      }],
      [/^DELETE \/booking\/closures\/5\//, () => { closures = []; return [null, 204] }],
      [/^GET \/booking\/closures\//, () => closures],
    ]))
    wrap(<BookingsPage user={office} />, '/bookings?tab=calendars')
    expect(await screen.findByTestId('bookings-calendar-row-L1')).toBeInTheDocument()
    fireEvent.change(screen.getByTestId('bookings-closure-starts'), { target: { value: '2026-12-01T08:00' } })
    fireEvent.change(screen.getByTestId('bookings-closure-ends'), { target: { value: '2026-12-01T12:00' } })
    fireEvent.change(screen.getByTestId('bookings-closure-reason'), { target: { value: 'Manutenzione' } })
    fireEvent.click(screen.getByTestId('bookings-closure-add'))
    expect(await screen.findByTestId('bookings-closure-warning')).toHaveTextContent('2')
    expect(writes[0]).toEqual({ method: 'POST', path: '/booking/closures/', body: { calendar_id: null, starts_at: '2026-12-01T08:00:00', ends_at: '2026-12-01T12:00:00', reason: 'Manutenzione' } })
    const row = await screen.findByTestId('bookings-closure-row-5')
    expect(row).toHaveTextContent('Tutte le linee')
    expect(row).toHaveTextContent('Manutenzione')
    fireEvent.click(within(row).getByTestId('bookings-closure-delete-5'))
    await waitFor(() => expect(writes.at(-1)).toEqual({ method: 'DELETE', path: '/booking/closures/5/', body: null }))
    await waitFor(() => expect(screen.queryByTestId('bookings-closure-row-5')).toBeNull())
  })

  it("checks in the booking's customer with the consent the office records", async () => {
    const { writes } = server(base([
      [/^POST \/booking\/bookings\/7\/check-in\//, booking({ status: 'checked_in', queue_ticket: null, allowed_actions: [] })],
    ]))
    wrap(<BookingsPage user={office} />)
    fireEvent.click(await screen.findByTestId('bookings-checkin-PR-7K3Q'))
    const modal = await screen.findByTestId('booking-checkin-modal')
    expect(modal).toHaveTextContent('Arrivo della prenotazione PR-7K3Q')
    expect(within(modal).getByTestId('booking-checkin-customer')).toHaveAttribute('data-value', '22')
    expect(within(modal).queryByTestId('booking-checkin-unmatched')).toBeNull()
    fireEvent.click(within(modal).getByTestId('booking-checkin-consent-sms'))
    fireEvent.click(within(modal).getByTestId('booking-checkin-confirm'))
    await waitFor(() => expect(writes).toEqual([{ method: 'POST', path: '/booking/bookings/7/check-in/', body: { customer_id: 22, consent: { consent_sms: true, consent_email: false } } }]))
    expect(await findToast('PR-7K3Q: arrivata. La partita nascerà con la prima pesata del cliente.')).toBeInTheDocument()
  })

  it('searches the list by code and opens the booking of a row', async () => {
    const { reads } = server(base([[/^GET \/booking\/bookings\/7\//, { ...booking(), notifications: [] }]]))
    wrap(<BookingsPage user={office} />, '/bookings?tab=list')
    await screen.findByTestId('booking-row-PR-7K3Q')
    const search = screen.getByTestId('bookings-list-search')
    fireEvent.change(search, { target: { value: 'PR-7K3Q' } })
    fireEvent.keyDown(search, { key: 'Enter', code: 'Enter', keyCode: 13 })
    fireEvent.keyUp(search, { key: 'Enter', code: 'Enter', keyCode: 13 })
    await waitFor(() => expect(reads().some((url) => url.includes('search=PR-7K3Q'))).toBe(true))
    fireEvent.click(await screen.findByTestId('booking-row-PR-7K3Q'))
    expect(await screen.findByTestId('booking-flyout-details')).toHaveTextContent('Mario Rossi')
  })
})

