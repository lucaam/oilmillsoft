// The office's events of the `staff` websocket (docs/specs/amministrazione-sian-pacchetti.md
// §7.3, §7.5): the toast of each type and where its link leads. Pure helpers of the
// NotificationProvider and the NotificationPanel. Owner: WP-NOT.
//
// An event carries ids, states and counts only (realtime.slim_event): the texts are generic
// ("Crediti scaduti: 3", "Correzione olio da confermare"), never a name or an amount, and what
// the notification history keeps (localStorage) is narrower still: `storedStaffPayload`.

// The SIAN registry is ADM-4's page (wave F: route `sian_registry`, path /sian_registry, spec
// §2 F0 and §7.5), created by the wave F foundations: the SIAN deadlines lead there. A literal
// path, since routes.jsx imports the pages and this module is under them;
// staffAlerts.test.jsx ties it to the route.
const SIAN_REGISTRY_LINK = Object.freeze({ path: '/sian_registry' })

// The HACCP documents (WG-H): the documents tab of the HACCP page, where their expiry shows
const HACCP_DOCUMENTS_LINK = Object.freeze({ path: '/haccp?tab=documents' })

// WH-B: the bookings waiting for the office, in the list of the bookings page
const BOOKINGS_PENDING_LINK = Object.freeze({ path: '/bookings?tab=list&status=pending_verification' })

// type -> { kind, link(payload) } (a link may be null: nothing to open); the texts are
// notification_events.staff.<type with "_">.*
const TOASTS = Object.freeze({
  'credit.overdue': { kind: 'warning', link: () => ({ path: '/credits?status=overdue' }) },
  'payment.recorded': { kind: 'success', link: () => ({ path: '/credits' }) },
  'pickup.open_balance': { kind: 'warning', link: (payload) => queueLink(payload) },
  'oil_correction.requested': { kind: 'warning', link: (payload) => queueLink(payload) },
  'oil_correction.decided': { kind: 'info', link: (payload) => queueLink(payload) },
  'oil_correction.reminder': { kind: 'warning', link: () => ({ path: '/queue' }) },
  'oil_correction.threshold_crossed': { kind: 'warning', link: (payload) => queueLink(payload) },
  'compliance.override': { kind: 'warning', link: (payload) => queueLink(payload) },
  'reconciliation.digest': { kind: 'warning', link: () => ({ path: '/reconciliation?tab=items' }) },
  'sian.due': { kind: 'warning', link: () => SIAN_REGISTRY_LINK },
  // F5: the portal of a receipt locked by wrong PINs or birth dates; the office reissues the link
  // from the weighing (WeighingsPage highlights it)
  'portal.locked': { kind: 'warning', link: (payload) => weighingLink(payload) },
  // WG-H: compliance documents expired or expiring (the payload names ids only, never a person)
  'haccp.document_expired': { kind: 'warning', link: () => HACCP_DOCUMENTS_LINK },
  'haccp.document_expiring': { kind: 'info', link: () => HACCP_DOCUMENTS_LINK },
  // WH-B: a booking waiting for the office's confirmation (ids only, never who booked)
  'booking.requested': { kind: 'info', link: () => BOOKINGS_PENDING_LINK },
})

const DECISIONS = Object.freeze(['applied', 'rejected', 'cancelled'])
const LOCKOUTS = Object.freeze(['locked', 'disabled'])
const STORED_KEYS = Object.freeze(['ticket_id', 'weighing_id', 'count', 'status'])

const isId = (value) => Number.isInteger(value) && value > 0
const isCount = (value) => Number.isInteger(value) && value >= 0

// The partita on the queue board (the board highlights it when it reads the focus target).
function queueLink(payload) {
  const ticketId = payload?.ticket_id
  return isId(ticketId)
    ? { path: '/queue', focus: { type: 'queue', page: 'queue', id: ticketId } }
    : { path: '/queue' }
}

// The weighing on the weighings page (highlighted when the page reads the focus target).
function weighingLink(payload) {
  const weighingId = payload?.weighing_id
  return isId(weighingId)
    ? { path: '/weighings', focus: { type: 'weighing', page: 'weighings', id: weighingId } }
    : { path: '/weighings' }
}

export function isStaffToastType(type) {
  return typeof type === 'string' && Object.prototype.hasOwnProperty.call(TOASTS, type)
}

// What the history keeps of a staff event: the partita or the weighing, the count and the state,
// so the link still works after a reload; never the customer, the payment or anything else.
export function storedStaffPayload(payload) {
  const stored = { event: payload?.event }
  for (const key of STORED_KEYS) {
    const value = payload?.[key]
    if ((key === 'status' && typeof value === 'string') || (key !== 'status' && Number.isInteger(value))) stored[key] = value
  }
  return stored
}

// { kind, title, message, link } of a staff event, translated with `t`; null for any other.
export function staffToast(payload, t) {
  const type = payload?.event
  if (!isStaffToastType(type)) return null
  const { kind, link } = TOASTS[type]
  const key = `notification_events.staff.${type.replace('.', '_')}`
  const count = isCount(payload.count) ? payload.count : null
  let messageKey = `${key}.message`
  let toastKind = kind
  if (type === 'oil_correction.decided') {
    const status = DECISIONS.includes(payload.status) ? payload.status : 'other'
    messageKey = `${key}.message_${status}`
    if (status === 'applied') toastKind = 'success'
  }
  if (type === 'portal.locked') {
    messageKey = `${key}.message_${LOCKOUTS.includes(payload.status) ? payload.status : 'locked'}`
    if (payload.status === 'disabled') toastKind = 'error'
  }
  return {
    kind: toastKind,
    title: t(`${key}.title`, { count: count ?? '' }),
    message: t(messageKey, { count: count ?? '' }),
    link: link(payload),
  }
}

// Where the link of a stored staff notification leads (the history after a reload).
export function staffLink(payload) {
  const type = payload?.event
  return isStaffToastType(type) ? TOASTS[type].link(payload) : null
}

// The counts of GET /staff-alerts/summary/, in the panel's order, with their links (null: the
// count opens nothing). locked_links: the receipt links locked by wrong attempts (F5), reissued
// from the weighings.
export const SUMMARY_COUNTS = Object.freeze([
  { key: 'overdue_credits', link: { path: '/credits?status=overdue' } },
  { key: 'pending_corrections', link: { path: '/queue' } },
  { key: 'open_items', link: { path: '/reconciliation?tab=items' } },
  { key: 'sian_due', link: SIAN_REGISTRY_LINK },
  { key: 'locked_links', link: { path: '/weighings' } },
  { key: 'haccp_documents', link: HACCP_DOCUMENTS_LINK },
].map(Object.freeze))
