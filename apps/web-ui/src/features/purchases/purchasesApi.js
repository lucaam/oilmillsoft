// API module of the own account (WH-P, docs/specs/parere-ondata-h.md §1): its paths and reads,
// always through lib/api.js (apiFetch checks res.ok, turns a DRF refusal into an ApiError with its
// `code`, takes the caller's AbortSignal; fetchAll follows `next` on a paginated list). H0 holds
// only the policy section `own_account` (H0-7: GET for the STAFF, PATCH for the ADMINS, 400
// `invalid_policy` with the errors per field); WH-P adds the paths of its contracts, intakes,
// purchases, sales, documents and supplier payments here.
import { apiFetch } from '../../lib/api'

export const POLICY_SECTION = 'own_account'
// the section's path, with a hyphen as every path of the API (`fiscal-documents`,
// `regulatory-thresholds`): to be matched with the backend of H0 at the integration
export const POLICY_PATH = '/admin-policy/own-account/'

export const loadPolicy = (options) => apiFetch(POLICY_PATH, options)
// only the changed fields; a policy is never queued offline (lib/api refuses the write)
export const savePolicy = (changes, options = {}) => apiFetch(POLICY_PATH, { ...options, method: 'PATCH', body: changes })
