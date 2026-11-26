// The slots of the cooperative package (WH-C, docs/specs/parere-ondata-h.md §2), with their mount
// points. Owner: WH-C, after WH-P (it uses the olive intakes, the `own` partite, B3 and the
// supplier payments); the page is pages/CooperativePage.jsx (route /cooperative, STAFF,
// `cooperative-placeholder` until WH-C, then `cooperative-off` while cooperative_mode is off), the
// translations the `cooperative` block (_owner WH-C).
// - CooperativePolicyPanel  { user, onSaved }: the tab `admin-policies-tab-cooperative` of
//   AdminPoliciesPage (the `cooperative` section, H0-7).
// Capabilities (src/capabilities.js, H0-8): cooperative.members and cooperative.settlement
// (ADMINS: the members' register holds personal and economic data, also to read);
// cooperative.policy (ADMINS). A contribution is an OliveIntake of WH-P (purchases.write).
// WH-C adds here the slots it mounts in the shared pages, each with its contract (for instance the
// `service` or `contribution` mode of a member's weighing).
export { default as CooperativePolicyPanel } from './CooperativePolicyPanel'
export { POLICY_PATH, POLICY_SECTION, loadPolicy, savePolicy } from './cooperativeApi'
