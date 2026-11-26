// The slots of the finished-product package (WH-E, docs/specs/parere-ondata-h.md §4), with their
// mount points. Owner: WH-E; the page is pages/ProductsPage.jsx (route /products, STAFF,
// `products-placeholder` until WH-E), the translations the `labels` block (_owner WH-E). WH-R
// reuses its articles, lots and stock at the counter.
// - LabelsPolicyPanel  { user, onSaved }: the tab `admin-policies-tab-labels` of
//   AdminPoliciesPage (the `labels` section, H0-7).
// Capabilities (src/capabilities.js, H0-8): labels.write and labels.print (STAFF), labels.policy
// (ADMINS).
// WH-E adds here the slots it mounts in the shared pages, each with its contract (for instance the
// "a freddo" fields and the labels of a lot in the bottling page, the mill's own lots with no
// owner, H0-11).
export { default as LabelsPolicyPanel } from './LabelsPolicyPanel'
export { POLICY_PATH, POLICY_SECTION, loadPolicy, savePolicy } from './labelsApi'
