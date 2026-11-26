import { useTranslation } from 'react-i18next'
import { EuiPageTemplate } from '@elastic/eui'

// Placeholder of the online booking (docs/specs/parere-ondata-h.md §3, decisions at the top: off by
// default), route /bookings for the STAFF and the tablet: WH-B builds it here, with its own tabs
// (`bookings-tab-<id>`, `?tab=`), for instance:
// - the day's slots per line (BookingSlot: capacity, confirmed kg) and the bookings (Booking, by
//   state; the short code PR-xxxx, never the management token);
// - the check-in, which links the customer and opens the partita (can(user, 'booking.checkin'):
//   STAFF and tablet; on the tablet 48 px targets and no autoFocus that opens the keyboard);
// - the calendars, the closures and the privacy notices, confirming and cancelling a booking
//   (can(user, 'booking.manage'), STAFF); the tablet reads only (can(user, 'booking.read')).
// While the booking is off (the default) the page shows its "off" state (`bookings-off`). The
// booking policy is in "Regole amministrative" (features/booking BookingPolicyPanel,
// booking.policy). The public pages of the booking (availability, verification, management) are
// WH-B's too, outside this route. Until then it calls no API.
export default function BookingsPage() {
  const { t } = useTranslation()
  return (
    <EuiPageTemplate.EmptyPrompt
      iconType="calendar"
      title={<h2>{t('nav.bookings')}</h2>}
      body={<p>{t('common.no_data_available')}</p>}
      data-test-subj="bookings-placeholder"
    />
  )
}
