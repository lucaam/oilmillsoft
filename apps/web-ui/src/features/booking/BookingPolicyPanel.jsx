// The `booking` section of the administrative rules (docs/specs/parere-ondata-h.md §0 H0-7, §3.2):
// the booking switched on or off (off by default: the public endpoints answer 404
// `booking_disabled`, the page /bookings shows its "off" state), the confirmation
// (`booking_confirmation`: verify_contact with an SMS or email channel, else manual; auto only by
// the owner's choice), the share of a slot left to bookings (`booking_capacity_ratio`, 0.80), the
// window (`booking_window_days`, 14), the notice (`booking_cutoff_hours`, 12), the customer's
// cancellation (`booking_cancel_cutoff_hours`, 6), the no-shows before a manual confirmation
// (`booking_no_show_limit`, 2), the queue priority (`booking_queue_priority`, none), the
// overbooking (`booking_overbooking_ratio`, 1.00) and the retention (`booking_retention_days`, 90)
// (`policy-booking-<field>`, `policy-booking-save`). Owner: WH-B.
// Contract: { user, onSaved }
//   it reads GET /admin-policy/booking/ (STAFF, bookingApi.loadPolicy) and saves with PATCH
//   (can(user, 'booking.policy'), ADMINS, bookingApi.savePolicy), with its own loading, error and
//   saved states (400 `invalid_policy` with the errors per field);
//   onSaved()  after a PATCH the server accepted.
// The content of the tab `admin-policies-tab-booking` of AdminPoliciesPage.
// Today (H0): renders nothing.
export default function BookingPolicyPanel() {
  return null
}
