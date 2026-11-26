// The slots of the online booking package (WH-B, docs/specs/parere-ondata-h.md §3), with their
// mount points. Owner: WH-B; the page is pages/BookingsPage.jsx (route /bookings, STAFF and tablet,
// `bookings-page`, `bookings-off` while the online booking is off), the translations the `booking`
// block.
// - BookingPolicyPanel  { user, onSaved }: the tab `admin-policies-tab-booking` of
//   AdminPoliciesPage (the `booking` section, H0-7).
// - PublicBookingPage: route /public/booking (main.jsx, outside the shell, no login): the request.
// - PublicBookingManagePage: route /public/booking/manage?t=<token> (main.jsx): a booking's own page,
//   the contact's code, the cancellation.
// - the tabs of BookingsPage: BookingDayTab (slots and check-in, 48 px targets on the tablet),
//   BookingListTab, CalendarsTab (calendars and closures), PrivacyNoticesTab; BookingFlyout,
//   NewBookingFlyout and CheckInModal inside them.
// Capabilities (src/capabilities.js, H0-8): booking.read (STAFF and tablet: the read the server
// grants with booking.manage), booking.manage (STAFF), booking.checkin (STAFF and tablet),
// booking.policy (ADMINS).
export { default as BookingPolicyPanel } from './BookingPolicyPanel'
export { default as PublicBookingPage } from './PublicBookingPage'
export { default as PublicBookingManagePage } from './PublicBookingManagePage'
export { POLICY_PATH, POLICY_SECTION, loadPolicy, savePolicy } from './bookingApi'
