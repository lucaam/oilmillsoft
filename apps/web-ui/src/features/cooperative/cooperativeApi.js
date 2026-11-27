// API module of the cooperative (WH-C, docs/specs/parere-ondata-h.md §2): its paths and reads,
// always through lib/api.js (apiFetch checks res.ok, turns a DRF refusal into an ApiError with its
// `code`, takes the caller's AbortSignal; fetchAll follows `next` on a paginated list).
// - the policy section `cooperative` (GET STAFF, PATCH ADMINS: 400 `invalid_policy` with the errors
//   per field);
// - the overview (STAFF): the mode, the defaults, the campaigns;
// - the members' book, the shares, the commitments (cooperative.members, ADMINS also to read);
// - the contributions of a campaign (purchases.write, STAFF);
// - the settlement plans, the advances and balances with their payments, the ristorni, the
//   prevalence, the member's statement (cooperative.settlement, ADMINS); the invoice on the member's behalf
//   of a payment recorded without it (`payments/<id>/member-invoice/`).
// Every write needs cooperative_mode=on (409 `cooperative_mode_off`); a confirmation is 409
// `confirmation_required` with `warnings`, sent again with `acknowledge` (their codes) and a
// `reason`. No write is queued offline (lib/api refuses it).
import { apiFetch, fetchAll } from '../../lib/api'

export const POLICY_SECTION = 'cooperative'
export const POLICY_PATH = '/admin-policy/cooperative/'
const BASE = '/cooperative'

export const loadPolicy = (options) => apiFetch(POLICY_PATH, options)
// only the changed fields; a policy is never queued offline (lib/api refuses the write)
export const savePolicy = (changes, options = {}) => apiFetch(POLICY_PATH, { ...options, method: 'PATCH', body: changes })

const query = (params = {}) => {
  const search = new URLSearchParams()
  for (const [key, value] of Object.entries(params)) if (value !== undefined && value !== null && value !== '') search.set(key, value)
  const text = search.toString()
  return text ? `?${text}` : ''
}
const post = (path, body = {}, options = {}) => apiFetch(path, { ...options, method: 'POST', body })

export const loadOverview = (options) => apiFetch(`${BASE}/overview/`, options)

// members' book and shares
export const loadMembers = (params = {}, options = {}) => fetchAll(`${BASE}/members/${query(params)}`, options)
export const loadMember = (id, options) => apiFetch(`${BASE}/members/${id}/`, options)
export const admitMember = (body, options) => post(`${BASE}/members/`, body, options)
export const updateMember = (id, changes, options = {}) => apiFetch(`${BASE}/members/${id}/`, { ...options, method: 'PATCH', body: changes })
export const exitMember = (id, body, options) => post(`${BASE}/members/${id}/exit/`, body, options)
export const recordShares = (id, body, options) => post(`${BASE}/members/${id}/shares/`, body, options)
export const voidShareMovement = (id, body, options) => post(`${BASE}/share-movements/${id}/void/`, body, options)
export const uploadMemberDocument = (id, slot, file, options = {}) => {
  const form = new FormData()
  form.append('file', file)
  return apiFetch(`${BASE}/members/${id}/documents/${slot}/`, { ...options, method: 'POST', body: form })
}
export const memberDocumentPath = (id, slot) => `${BASE}/members/${id}/documents/${slot}/`
export const loadStatement = (id, campaignId, options) => apiFetch(`${BASE}/members/${id}/statement/${query({ campaign_id: campaignId })}`, options)
// the statement's PDF: saved with lib/download.js downloadApiFile (personal data, `no-store`)
export const statementPdfPath = (id, campaignId) => `${BASE}/members/${id}/statement/${query({ campaign_id: campaignId, output: 'pdf' })}`

// commitments, contributions, prevalence
export const loadCommitments = (campaignId, options) => apiFetch(`${BASE}/commitments/${query({ campaign_id: campaignId })}`, options)
export const saveCommitment = (body, options) => post(`${BASE}/commitments/`, body, options)
export const updateCommitment = (id, changes, options = {}) => apiFetch(`${BASE}/commitments/${id}/`, { ...options, method: 'PATCH', body: changes })
export const loadContributions = (campaignId, options = {}) => fetchAll(`${BASE}/contributions/${query({ campaign_id: campaignId })}`, options)
export const recordContribution = (weighingId, options) => post(`${BASE}/contributions/`, { weighing_id: weighingId }, options)
export const setWeighingDelivery = (weighingId, mode, options) => post(`${BASE}/weighings/${weighingId}/delivery/`, { mode }, options)
// the financial year of the campaign (social_year_start_month), or `year` (the year it starts in)
export const loadPrevalence = (campaignId, options, year) => apiFetch(`${BASE}/prevalence/${query({ campaign_id: campaignId, year })}`, options)

// settlement plans
export const loadPlans = (campaignId, options) => apiFetch(`${BASE}/plans/${query({ campaign_id: campaignId })}`, options)
export const createPlan = (body, options) => post(`${BASE}/plans/`, body, options)
export const updatePlan = (id, changes, options = {}) => apiFetch(`${BASE}/plans/${id}/`, { ...options, method: 'PATCH', body: changes })
export const deletePlan = (id, options = {}) => apiFetch(`${BASE}/plans/${id}/`, { ...options, method: 'DELETE' })
export const computePlan = (id, options) => post(`${BASE}/plans/${id}/compute/`, {}, options)
export const approvePlan = (id, body, options) => post(`${BASE}/plans/${id}/approve/`, body, options)
export const createAdjustment = (id, body, options) => post(`${BASE}/plans/${id}/adjustment/`, body, options)

// advances, balances, payments
export const createAdvance = (body, options) => post(`${BASE}/advances/`, body, options)
export const loadSettlements = (campaignId, params = {}, options = {}) => fetchAll(
  `${BASE}/settlements/${query({ campaign_id: campaignId, ...params })}`, options)
export const voidSettlement = (id, body, options) => post(`${BASE}/settlements/${id}/void/`, body, options)
export const paySettlement = (id, body, options) => post(`${BASE}/settlements/${id}/pay/`, body, options)
export const linkMemberInvoice = (id, documentId, options) => post(`${BASE}/settlements/${id}/member-invoice/`, { document_id: documentId }, options)
// the payment's invoice on the member's behalf made later (a payment recorded with member_invoice_not_created)
export const paymentInvoicePath = (paymentId) => `${BASE}/payments/${paymentId}/member-invoice/`
export const createPaymentInvoice = (paymentId, body, options) => post(paymentInvoicePath(paymentId), body, options)
export const settlementPayPath = (id) => `${BASE}/settlements/${id}/pay/`

// ristorni
export const loadRistorni = (campaignId, options) => apiFetch(`${BASE}/ristorni/${query({ campaign_id: campaignId })}`, options)
export const createRistorno = (body, options) => post(`${BASE}/ristorni/`, body, options)
export const deleteRistorno = (id, options = {}) => apiFetch(`${BASE}/ristorni/${id}/`, { ...options, method: 'DELETE' })
export const allocateRistorno = (id, body, options) => post(`${BASE}/ristorni/${id}/allocate/`, body, options)
export const approveRistorno = (id, body, options) => post(`${BASE}/ristorni/${id}/approve/`, body, options)

// the customers a member can be admitted from (STAFF: the customers' list)
export const searchCustomers = (text, options) => apiFetch(`/customers/${query({ search: text, page_size: 20 })}`, options)
