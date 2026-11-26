import * as index from '..'
import * as api from '../purchasesApi'
import OwnAccountPolicyPanel from '../OwnAccountPolicyPanel'
import { describePolicySectionSlot } from '../../../test/policySectionSlot'

// H0 placeholder (parere-ondata-h.md §0 H0-7, §1.3): the own-account section of the administrative
// rules stays empty until WH-P, for every role that reaches it; its API module reads and saves the
// section through lib/api.js.
describePolicySectionSlot({
  label: 'own-account',
  section: 'own_account',
  path: '/admin-policy/own-account/',
  index,
  Panel: OwnAccountPolicyPanel,
  panelName: 'OwnAccountPolicyPanel',
  api,
})
