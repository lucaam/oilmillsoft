// API module of the counter (WH-R, docs/specs/parere-ondata-h.md §5): its paths and reads, always
// through lib/api.js (apiFetch checks res.ok, turns a DRF refusal into an ApiError with its
// `code`, takes the caller's AbortSignal; fetchAll follows `next` on a paginated list). H0 holds
// only the policy section `retail` (H0-7: GET for the STAFF, PATCH for the ADMINS, 400
// `invalid_policy` with the errors per field); WH-R adds the paths of the sales, their
// confirmation with the document of the cash register, the voids and returns and the daily
// closes here.
import { apiFetch } from '../../lib/api'

export const POLICY_SECTION = 'retail'
export const POLICY_PATH = '/admin-policy/retail/'

export const loadPolicy = (options) => apiFetch(POLICY_PATH, options)
// only the changed fields; a policy is never queued offline (lib/api refuses the write)
export const savePolicy = (changes, options = {}) => apiFetch(POLICY_PATH, { ...options, method: 'PATCH', body: changes })
