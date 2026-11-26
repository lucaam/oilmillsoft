// The slots of the counter package (WH-R, docs/specs/parere-ondata-h.md §5), with their mount points.
// Owner: WH-R, after WH-E (it sells the articles, lots and stock of the finished product); the page is
// pages/RetailPage.jsx (route /retail, STAFF), the translations the `retail` block (_owner WH-R).
// - SaleTab           { user }: the quick sale (`retail-tab-sale`): the articles of the mill's lots and
//                     the by-products, the cart, the payment split, the draft and the document of the
//                     cash register;
// - SalesTab          { user }: the sales of a day (`retail-tab-sales`) with the document recorded later,
//                     the invoice, the return and the void;
// - CloseTab          { user }: the daily close, the S0 lines and the quarantine (`retail-tab-close`);
// - RetailPolicyPanel { user, onSaved }: the tab `admin-policies-tab-retail` of AdminPoliciesPage (the
//                     `retail` section, H0-7).
// Capabilities (src/capabilities.js, H0-8): retail.sell (STAFF); retail.void (policy
// retail_void_roles); retail.policy (ADMINS).
export { default as CloseTab } from './CloseTab'
export { default as RetailPolicyPanel } from './RetailPolicyPanel'
export { default as SalesTab } from './SalesTab'
export { default as SaleTab } from './SaleTab'
export { POLICY_PATH, POLICY_SECTION, loadPolicy, savePolicy } from './retailApi'
