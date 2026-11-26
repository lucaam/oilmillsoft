import * as index from '..'
import * as api from '../labelsApi'
import LabelsPolicyPanel from '../LabelsPolicyPanel'
import { describePolicySectionSlot } from '../../../test/policySectionSlot'

// H0 placeholder (parere-ondata-h.md §0 H0-7, §4.2): the labels section of the administrative
// rules stays empty until WH-E, for every role that reaches it; its API module reads and saves the
// section through lib/api.js.
describePolicySectionSlot({
  label: 'labels',
  section: 'labels',
  path: '/admin-policy/labels/',
  index,
  Panel: LabelsPolicyPanel,
  panelName: 'LabelsPolicyPanel',
  api,
})
