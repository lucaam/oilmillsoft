import * as index from '..'
import * as api from '../bookingApi'
import BookingPolicyPanel from '../BookingPolicyPanel'
import { describePolicySectionSlot } from '../../../test/policySectionSlot'

// H0 placeholder (parere-ondata-h.md §0 H0-7, §3.2): the booking section of the administrative
// rules stays empty until WH-B, for every role that reaches it; its API module reads and saves the
// section through lib/api.js.
describePolicySectionSlot({
  label: 'booking',
  section: 'booking',
  path: '/admin-policy/booking/',
  index,
  Panel: BookingPolicyPanel,
  panelName: 'BookingPolicyPanel',
  api,
})
