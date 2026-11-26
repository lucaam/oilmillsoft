// API module of the cooperative (WH-C, docs/specs/parere-ondata-h.md §2): its paths and reads,
// always through lib/api.js (apiFetch checks res.ok, turns a DRF refusal into an ApiError with its
// `code`, takes the caller's AbortSignal; fetchAll follows `next` on a paginated list). H0 holds
// only the policy section `cooperative` (H0-7: GET for the STAFF, PATCH for the ADMINS, 400
// `invalid_policy` with the errors per field); WH-C adds the paths of the members' register, the
// commitments, the settlement plans and the ristorni here.
import { apiFetch } from '../../lib/api'

export const POLICY_SECTION = 'cooperative'
export const POLICY_PATH = '/admin-policy/cooperative/'

export const loadPolicy = (options) => apiFetch(POLICY_PATH, options)
// only the changed fields; a policy is never queued offline (lib/api refuses the write)
export const savePolicy = (changes, options = {}) => apiFetch(POLICY_PATH, { ...options, method: 'PATCH', body: changes })
