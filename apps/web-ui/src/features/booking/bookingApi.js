// API module of the online booking (WH-B, docs/specs/parere-ondata-h.md §3): its paths and reads,
// always through lib/api.js (apiFetch checks res.ok, turns a DRF refusal into an ApiError with its
// `code`, takes the caller's AbortSignal; fetchAll follows `next` on a paginated list). H0 holds
// only the policy section `booking` (H0-7: GET for the STAFF, PATCH for the ADMINS, 400
// `invalid_policy` with the errors per field); WH-B adds the paths of the calendars, slots and
// bookings here (the STAFF's, which the tablet reads), and those of the public pages.
import { apiFetch } from '../../lib/api'

export const POLICY_SECTION = 'booking'
export const POLICY_PATH = '/admin-policy/booking/'

export const loadPolicy = (options) => apiFetch(POLICY_PATH, options)
// only the changed fields; a policy is never queued offline (lib/api refuses the write)
export const savePolicy = (changes, options = {}) => apiFetch(POLICY_PATH, { ...options, method: 'PATCH', body: changes })
