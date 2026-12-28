// What the online booking gives the other pages: the policy panel of "Regole amministrative" and
// the public pages (outside the shell, no login), with the policy's API.
export { default as BookingPolicyPanel } from './BookingPolicyPanel'
export { default as PublicBookingPage } from './PublicBookingPage'
export { default as PublicBookingManagePage } from './PublicBookingManagePage'
export { POLICY_PATH, POLICY_SECTION, loadPolicy, savePolicy } from './bookingApi'
