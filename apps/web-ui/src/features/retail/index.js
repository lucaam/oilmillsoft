// The tabs of the counter (pages/RetailPage.jsx) and the panel of its rules in "Regole
// amministrative" (AdminPoliciesPage, tab `admin-policies-tab-retail`).
// Capabilities: retail.sell (STAFF); retail.void (the policy retail_void_roles); retail.policy (ADMINS).
export { default as CloseTab } from './CloseTab'
export { default as RetailPolicyPanel } from './RetailPolicyPanel'
export { default as SalesTab } from './SalesTab'
export { default as SaleTab } from './SaleTab'
export { POLICY_PATH, POLICY_SECTION, loadPolicy, savePolicy } from './retailApi'
