// API module of the finished product and its labels (WH-E, docs/specs/parere-ondata-h.md §4): its
// paths and reads, always through lib/api.js (apiFetch checks res.ok, turns a DRF refusal into an
// ApiError with its `code`, takes the caller's AbortSignal; fetchAll follows `next` on a paginated
// list). H0 holds only the policy section `labels` (H0-7: GET for the STAFF, PATCH for the ADMINS,
// 400 `invalid_policy` with the errors per field); WH-E adds the paths of the articles
// (ProductArticle, H0-10), the label texts and templates, the prints and the finished-goods
// stock (FinishedGoodsMovement, H0-11) here.
import { apiFetch } from '../../lib/api'

export const POLICY_SECTION = 'labels'
export const POLICY_PATH = '/admin-policy/labels/'

export const loadPolicy = (options) => apiFetch(POLICY_PATH, options)
// only the changed fields; a policy is never queued offline (lib/api refuses the write)
export const savePolicy = (changes, options = {}) => apiFetch(POLICY_PATH, { ...options, method: 'PATCH', body: changes })
