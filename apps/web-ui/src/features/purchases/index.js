// The slots of the own-account package (WH-P, docs/specs/parere-ondata-h.md §1), with their
// mount points. Owner: WH-P; the page is pages/PurchasesPage.jsx (route /purchases, STAFF,
// `purchases-placeholder` until WH-P), the translations the `purchases` block (_owner WH-P).
// - OwnAccountPolicyPanel  { user, onSaved }: the tab `admin-policies-tab-own_account` of
//   AdminPoliciesPage (the `own_account` section, H0-7).
// Capabilities (src/capabilities.js, H0-8): purchases.write, supplier_payments.write (STAFF);
// purchases.prices (ADMINS); supplier_payments.void (policy supplier_payment_void_roles);
// own_account.policy (ADMINS).
// WH-P adds here the slots it mounts in the shared pages, each with its contract (for instance the
// account of a weighing, `third_party` or `own`, and the own partita of the queue, which has no
// customer: delivery, molenda, charges, credits and the portal answer 409
// `own_partita_not_supported`, H0-1).
export { default as OwnAccountPolicyPanel } from './OwnAccountPolicyPanel'
export { POLICY_PATH, POLICY_SECTION, loadPolicy, savePolicy } from './purchasesApi'
