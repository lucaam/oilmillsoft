import * as index from '..'
import * as api from '../cooperativeApi'
import CooperativePolicyPanel from '../CooperativePolicyPanel'
import { describePolicySectionSlot } from '../../../test/policySectionSlot'

// H0 placeholder (parere-ondata-h.md §0 H0-7, §2.2): the cooperative section of the administrative
// rules stays empty until WH-C, for every role that reaches it; its API module reads and saves the
// section through lib/api.js.
describePolicySectionSlot({
  label: 'cooperative',
  section: 'cooperative',
  path: '/admin-policy/cooperative/',
  index,
  Panel: CooperativePolicyPanel,
  panelName: 'CooperativePolicyPanel',
  api,
})
