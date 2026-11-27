// The slots of the cooperative package (WH-C, docs/specs/parere-ondata-h.md §2), with their mount
// points. Owner: WH-C (it uses WH-P's olive intakes, `own` partite, B3 and supplier payments); the page is
// pages/CooperativePage.jsx (route /cooperative, STAFF, `cooperative-page`, `cooperative-off` while
// cooperative_mode is off), the translations the `cooperative` block (_owner WH-C).
// - CooperativePolicyPanel  { user, onSaved }: the tab `admin-policies-tab-cooperative` of
//   AdminPoliciesPage (the `cooperative` section, H0-7).
// - the page's tabs: MembersTab, SharesTab (cooperative.members), ContributionsTab (purchases.write),
//   SettlementsTab, RistorniTab (cooperative.settlement).
// Capabilities (src/capabilities.js, H0-8): cooperative.members and cooperative.settlement
// (ADMINS: the members' register holds personal and economic data, also to read);
// cooperative.policy (ADMINS). A contribution is an OliveIntake of WH-P (purchases.write).
// The choice contribution/service on a member's weighing stays API only (cooperativeApi.setWeighingDelivery;
// without it the member's default applies at the validation): WH-P's WeighingAccountPanel shows, read only, what
// the validation will make of it (the checks' `member_delivery`, the domain review's condition).
export { default as CooperativePolicyPanel } from './CooperativePolicyPanel'
export { default as ContributionsTab } from './ContributionsTab'
export { default as MembersTab } from './MembersTab'
export { default as RistorniTab } from './RistorniTab'
export { default as SettlementsTab } from './SettlementsTab'
export { default as SharesTab } from './SharesTab'
export { POLICY_PATH, POLICY_SECTION, loadPolicy, savePolicy } from './cooperativeApi'
