// The slots of the online booking package (WH-B, docs/specs/parere-ondata-h.md §3), with their
// mount points. Owner: WH-B; the page is pages/BookingsPage.jsx (route /bookings, STAFF and
// tablet, `bookings-placeholder` until WH-B, then `bookings-off` while the booking is off), the
// translations the `booking` block (_owner WH-B).
// - BookingPolicyPanel  { user, onSaved }: the tab `admin-policies-tab-booking` of
//   AdminPoliciesPage (the `booking` section, H0-7).
// Capabilities (src/capabilities.js, H0-8): booking.read (STAFF and tablet: the read the server
// grants with booking.manage), booking.manage (STAFF), booking.checkin (STAFF and tablet),
// booking.policy (ADMINS).
// WH-B adds here the slots it mounts in the shared pages, each with its contract (for instance the
// day's bookings next to the queue, where the tablet checks a booking in: 48 px targets, no
// autoFocus), and its public pages (outside the shell, as the portal).
export { default as BookingPolicyPanel } from './BookingPolicyPanel'
export { POLICY_PATH, POLICY_SECTION, loadPolicy, savePolicy } from './bookingApi'
