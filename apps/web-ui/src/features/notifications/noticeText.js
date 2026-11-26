// Pure helpers of the "oil ready" notices (docs/specs/fase-2-funzioni-competitor.md F8).

// The placeholders of the "oil ready" notices (services.notices.PLACEHOLDERS_BY_EVENT
// ["oil_ready"]), in the badge order.
export const PLACEHOLDERS = Object.freeze([
  'mill_name', 'customer_number', 'first_name', 'queue_number', 'campaign',
  'oil_kg', 'oil_liters', 'yield_percent', 'completed_at', 'portal_url',
])
// The placeholders each event fills in (services.notices.PLACEHOLDERS_BY_EVENT): the payment
// reminders (WP-NOT) have the partita's residual and due date and the customer's open total,
// and the ways to pay (review D1: without cash when the open total reaches the cash limit).
// The booking's service messages (WH-B, services.booking_notices) have the booking's code, slot,
// line and kilos, and the verification code for its own message: never a name or a link.
const BOOKING_PLACEHOLDERS = Object.freeze(['mill_name', 'booking_code', 'slot_date', 'slot_time', 'line_name', 'estimated_kg'])
export const PLACEHOLDERS_BY_EVENT = Object.freeze({
  oil_ready: PLACEHOLDERS,
  payment_reminder: Object.freeze([
    'mill_name', 'customer_number', 'first_name', 'queue_number', 'campaign',
    'amount_due', 'due_date', 'open_total', 'partita_count', 'payment_methods',
  ]),
  booking_verification: Object.freeze([...BOOKING_PLACEHOLDERS, 'verification_code', 'verification_minutes']),
  booking_confirmed: BOOKING_PLACEHOLDERS,
  booking_reminder: BOOKING_PLACEHOLDERS,
  booking_cancelled: BOOKING_PLACEHOLDERS,
})

// The badges of a template of `event` (the "oil ready" ones for an event this list lacks).
export function placeholdersFor(event) {
  return Object.prototype.hasOwnProperty.call(PLACEHOLDERS_BY_EVENT, event) ? PLACEHOLDERS_BY_EVENT[event] : PLACEHOLDERS
}
export const CHANNELS = Object.freeze(['email', 'sms'])
export const LANGUAGES = Object.freeze(['it', 'en'])
export const SMS_WARNING_LENGTH = 480

// Window event after a send from this tab that may change several cards (the bulk send):
// every NotifyActions reloads its outcome.
export const NOTICES_CHANGED_EVENT = 'oilmill:notices-changed'

// `text` with `{name}` inserted at the selection [start, end): { text, cursor } (the cursor
// right after the placeholder, for the next insertion).
export function insertPlaceholder(text, name, start = text.length, end = start) {
  const value = text ?? ''
  const from = Math.max(0, Math.min(start ?? value.length, value.length))
  const to = Math.max(from, Math.min(end ?? from, value.length))
  const token = `{${name}}`
  return { text: value.slice(0, from) + token + value.slice(to), cursor: from + token.length }
}

// The latest notice of each channel ({ email, sms }), from a list sorted newest first.
export function latestByChannel(notifications) {
  const latest = {}
  for (const item of notifications || []) {
    if (!latest[item.channel]) latest[item.channel] = item
  }
  return latest
}

// The most recent notice of all, or null.
export function latestNotice(notifications) {
  return (notifications || [])[0] ?? null
}

// EuiBadge color of a notice status.
export function statusColor(status) {
  return { queued: 'primary', sent: 'success', failed: 'danger', skipped: 'warning' }[status] ?? 'hollow'
}

// The i18n key of a reason or error code (`notices.reason.<code>`), with the generic one when
// it has no text of its own (sms_http_502...).
export function reasonKey(code, exists) {
  if (!code) return null
  const key = `notices.reason.${code}`
  if (exists?.(key)) return key
  if (/^sms_http_\d+$/.test(code)) return 'notices.reason.sms_http'
  return 'notices.reason.unknown'
}

// "by_reason" of the bulk send as a list sorted by count: [{ code, count }].
export function reasonsList(byReason) {
  return Object.entries(byReason || {})
    .map(([code, count]) => ({ code, count }))
    .sort((a, b) => b.count - a.count || a.code.localeCompare(b.code))
}
