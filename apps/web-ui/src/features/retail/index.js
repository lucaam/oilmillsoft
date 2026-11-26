// The slots of the counter package (WH-R, docs/specs/parere-ondata-h.md §5), with their mount
// points. Owner: WH-R, after WH-E (it sells the articles, lots and stock of the finished product);
// the page is pages/RetailPage.jsx (route /retail, STAFF, `retail-placeholder` until WH-R), the
// translations the `retail` block (_owner WH-R).
// - RetailPolicyPanel  { user, onSaved }: the tab `admin-policies-tab-retail` of
//   AdminPoliciesPage (the `retail` section, H0-7).
// Capabilities (src/capabilities.js, H0-8): retail.sell (STAFF); retail.void (policy
// retail_void_roles); retail.policy (ADMINS).
// WH-R adds here the slots it mounts in the shared pages, each with its contract (for instance the
// counter sale behind a commercial document of the e-invoices, ByProductSale.retail_sale).
export { default as RetailPolicyPanel } from './RetailPolicyPanel'
export { POLICY_PATH, POLICY_SECTION, loadPolicy, savePolicy } from './retailApi'
