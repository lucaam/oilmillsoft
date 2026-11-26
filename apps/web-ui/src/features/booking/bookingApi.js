// API module of the online booking (WH-B, docs/specs/parere-ondata-h.md §3): its paths and calls,
// always through lib/api.js (apiFetch checks res.ok, turns a DRF refusal into an ApiError with its
// `code`, takes the caller's AbortSignal); the translated text of a refusal (`booking.errors.<code>`,
// else describeError); the closed lists of states, destinations and certifications; the slots of a
// day in the mill's time zone. Kilos stay decimal strings (never floats); formatting is lib/format.
//
// The office (STAFF writes, the tablet reads; the check-in for the STAFF and the tablet):
//   /booking/overview/, /booking/calendars/, /booking/closures/, /booking/privacy-notices/,
//   /booking/slots/, /booking/bookings/ (+ <id>/confirm|cancel|check-in|reissue-link/), /booking/stats/
// The public pages (anonymous, while the booking is on; a booking's own page by its token):
//   /public/booking/, /public/booking/availability/, /public/booking/<token>/ (+ verify|resend|cancel/)
import i18n from '../../i18n'
import { ApiError, apiFetch, describeError } from '../../lib/api'
import { MILL_TIME_ZONE } from '../../lib/format'

export const POLICY_SECTION = 'booking'
export const POLICY_PATH = '/admin-policy/booking/'
export const OVERVIEW_PATH = '/booking/overview/'
export const CALENDARS_PATH = '/booking/calendars/'
export const CLOSURES_PATH = '/booking/closures/'
export const NOTICES_PATH = '/booking/privacy-notices/'
export const SLOTS_PATH = '/booking/slots/'
export const BOOKINGS_PATH = '/booking/bookings/'
export const STATS_PATH = '/booking/stats/'
export const PUBLIC_PATH = '/public/booking/'
export const PUBLIC_AVAILABILITY_PATH = '/public/booking/availability/'

export const calendarPath = (id) => `${CALENDARS_PATH}${id}/`
export const closurePath = (id) => `${CLOSURES_PATH}${id}/`
export const bookingPath = (id) => `${BOOKINGS_PATH}${id}/`
export const publicBookingPath = (token) => `${PUBLIC_PATH}${encodeURIComponent(token)}/`

export const STATUSES = Object.freeze([
  'pending_verification', 'confirmed', 'checked_in', 'converted', 'no_show', 'cancelled_by_customer', 'cancelled_by_mill',
])
export const STATUS_COLORS = Object.freeze({
  pending_verification: 'warning',
  confirmed: 'primary',
  checked_in: 'accent',
  converted: 'success',
  no_show: 'danger',
  cancelled_by_customer: 'default',
  cancelled_by_mill: 'default',
})
// the bookings the tablet checks in during the day
export const ARRIVAL_STATUSES = Object.freeze(['confirmed', 'checked_in', 'no_show', 'converted'])
export const DESTINATIONS = Object.freeze(['', 'self_use', 'sale'])
export const CERTIFICATIONS = Object.freeze(['', 'dop', 'igp'])
export const AVAILABILITY_COLORS = Object.freeze({ available: 'success', limited: 'warning', full: 'danger' })
export const WEEKDAYS = Object.freeze(['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'])
export const POLICY_FIELDS = Object.freeze([
  'booking_enabled', 'booking_confirmation', 'booking_capacity_ratio', 'booking_window_days', 'booking_cutoff_hours',
  'booking_cancel_cutoff_hours', 'booking_no_show_limit', 'booking_queue_priority', 'booking_overbooking_ratio',
  'booking_retention_days',
])
export const CONFIRMATIONS = Object.freeze(['verify_contact', 'manual', 'auto'])
export const PRIORITIES = Object.freeze(['none', 'slot_order'])
export const REASON_MAX = 200

// --- policy (H0-7) ---------------------------------------------------------------------------
export const loadPolicy = (options) => apiFetch(POLICY_PATH, options)
// only the changed fields; a policy is never queued offline (lib/api refuses the write)
export const savePolicy = (changes, options = {}) => apiFetch(POLICY_PATH, { ...options, method: 'PATCH', body: changes })

// --- the office ------------------------------------------------------------------------------
export const loadOverview = (options) => apiFetch(OVERVIEW_PATH, options)
export const loadCalendars = (options) => apiFetch(CALENDARS_PATH, options)
export const createCalendar = (body) => apiFetch(CALENDARS_PATH, { method: 'POST', body })
export const updateCalendar = (id, body) => apiFetch(calendarPath(id), { method: 'PATCH', body })
export const loadClosures = (options) => apiFetch(CLOSURES_PATH, options)
export const createClosure = (body) => apiFetch(CLOSURES_PATH, { method: 'POST', body })
export const deleteClosure = (id) => apiFetch(closurePath(id), { method: 'DELETE' })
export const loadNotices = (options) => apiFetch(NOTICES_PATH, options)
export const publishNotice = (body) => apiFetch(NOTICES_PATH, { method: 'POST', body })
export const loadStats = (query = {}, options) => apiFetch(`${STATS_PATH}${queryString(query)}`, options)

export function queryString(query) {
  const params = new URLSearchParams()
  for (const [key, value] of Object.entries(query || {})) {
    if (value !== undefined && value !== null && value !== '') params.set(key, Array.isArray(value) ? value.join(',') : String(value))
  }
  const text = params.toString()
  return text ? `?${text}` : ''
}

export const loadSlots = (query, options) => apiFetch(`${SLOTS_PATH}${queryString(query)}`, options)
export const loadBookings = (query, options) => apiFetch(`${BOOKINGS_PATH}${queryString(query)}`, options)
export const loadBooking = (id, options) => apiFetch(bookingPath(id), options)
export const createBooking = (body) => apiFetch(BOOKINGS_PATH, { method: 'POST', body })
export const confirmBooking = (id, overbookReason = '') => apiFetch(`${bookingPath(id)}confirm/`, {
  method: 'POST', body: overbookReason ? { overbook_reason: overbookReason } : {},
})
export const cancelBooking = (id, reason) => apiFetch(`${bookingPath(id)}cancel/`, { method: 'POST', body: { reason } })
export const reissueLink = (id) => apiFetch(`${bookingPath(id)}reissue-link/`, { method: 'POST', body: {} })
// { customer_id } (an existing customer), {} (none yet), optional consent { consent_sms, consent_email }
export const checkInBooking = (id, body = {}) => apiFetch(`${bookingPath(id)}check-in/`, { method: 'POST', body })

// --- the public pages ------------------------------------------------------------------------
export const loadPublicInfo = (language, options) => apiFetch(`${PUBLIC_PATH}${queryString({ lang: language })}`, options)
export const loadAvailability = (query, options) => apiFetch(`${PUBLIC_AVAILABILITY_PATH}${queryString(query)}`, options)
export const requestBooking = (body) => apiFetch(PUBLIC_PATH, { method: 'POST', body })
export const loadPublicBooking = (token, options) => apiFetch(publicBookingPath(token), options)
export const verifyBooking = (token, code) => apiFetch(`${publicBookingPath(token)}verify/`, { method: 'POST', body: { code } })
export const resendCode = (token) => apiFetch(`${publicBookingPath(token)}resend/`, { method: 'POST', body: {} })
export const cancelPublicBooking = (token) => apiFetch(`${publicBookingPath(token)}cancel/`, { method: 'POST', body: {} })

// The text of a refusal: booking.errors.<code> (with the answer's numbers), else describeError.
export function errorText(error, fallbackKey) {
  if (error instanceof ApiError && error.code) {
    const key = `booking.errors.${error.code}`
    if (i18n.exists(key)) return i18n.t(key, { ...(error.data || {}) })
  }
  return describeError(error, i18n.t(fallbackKey))
}

// --- dates of the mill (Europe/Rome) ---------------------------------------------------------
const DATE_FORMAT = new Intl.DateTimeFormat('sv-SE', { timeZone: MILL_TIME_ZONE })
const TIME_FORMAT = new Intl.DateTimeFormat('it-IT', { timeZone: MILL_TIME_ZONE, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' })

// "2026-11-29" of an instant, in the mill's time zone
export const millDate = (value) => DATE_FORMAT.format(new Date(value))
// "09:00" of an instant, in the mill's time zone
export const millTime = (value) => TIME_FORMAT.format(new Date(value))
// "09:00-10:00"
export const slotLabel = (slot) => `${millTime(slot.starts_at)}-${millTime(slot.ends_at)}`

// "2026-11-29" plus `days`, as dates (no time zone involved)
export function addDays(day, days) {
  const [year, month, date] = day.split('-').map(Number)
  const next = new Date(Date.UTC(year, month - 1, date + days))
  return next.toISOString().slice(0, 10)
}

// "08:00-12:00, 14:00-18:00" <-> [["08:00","12:00"],["14:00","18:00"]] (the calendar's editor)
export function rangesToText(ranges) {
  return (ranges || []).map(([start, end]) => `${start}-${end}`).join(', ')
}

export function textToRanges(text) {
  const parts = String(text || '').split(',').map((part) => part.trim()).filter(Boolean)
  return parts.map((part) => part.split('-').map((piece) => piece.trim()))
}

// A decimal string typed with a comma or a point, as the API wants it ("300,5" -> "300.5"); ''
// stays '' (not given).
export const decimalInput = (value) => String(value ?? '').trim().replace(',', '.')
