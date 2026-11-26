// The `cooperative` section of the administrative rules (docs/specs/parere-ondata-h.md §0 H0-7,
// §2.2): the cooperative mode (`cooperative_mode`, off: the page /cooperative shows its "off"
// state), the default of a member's delivery (`member_delivery_default`, contribution), the
// statute's nominal value of a share with its minimum and maximum (no legal value seeded: outside
// them the warning `share_value_out_of_statute`), the ratio of an advance to the estimated value
// (`advance_max_ratio`, 0.80), who issues the member's invoice (`member_invoice_mode`,
// cooperative_issues), the withholding on the ristorni (`ristorno_withholding`, off) and the
// prevalence warning (`prevalence_warning_ratio`, 0.50) (`policy-cooperative-<field>`,
// `policy-cooperative-save`). Owner: WH-C.
// Contract: { user, onSaved }
//   it reads GET /admin-policy/cooperative/ (STAFF, cooperativeApi.loadPolicy) and saves with PATCH
//   (can(user, 'cooperative.policy'), ADMINS, cooperativeApi.savePolicy), with its own loading,
//   error and saved states (400 `invalid_policy` with the errors per field);
//   onSaved()  after a PATCH the server accepted.
// The content of the tab `admin-policies-tab-cooperative` of AdminPoliciesPage.
// Today (H0): renders nothing.
export default function CooperativePolicyPanel() {
  return null
}
