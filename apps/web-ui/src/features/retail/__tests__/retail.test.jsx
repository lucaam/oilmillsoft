import * as index from '..'
import * as api from '../retailApi'
import RetailPolicyPanel from '../RetailPolicyPanel'
import { describePolicySectionSlot } from '../../../test/policySectionSlot'

// H0 placeholder (parere-ondata-h.md §0 H0-7, §5.2): the retail section of the administrative
// rules stays empty until WH-R, for every role that reaches it; its API module reads and saves the
// section through lib/api.js.
describePolicySectionSlot({
  label: 'retail',
  section: 'retail',
  path: '/admin-policy/retail/',
  index,
  Panel: RetailPolicyPanel,
  panelName: 'RetailPolicyPanel',
  api,
})
