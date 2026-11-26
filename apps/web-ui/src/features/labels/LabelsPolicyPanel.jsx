// The `labels` section of the administrative rules (docs/specs/parere-ondata-h.md §0 H0-7, §4.2):
// the proposed best-before date (`tmc_default_months`, 18: a practice, never a legal limit), its
// warning (`tmc_warning_months`, 24, the warning `tmc_long`) and the label of a third party's lot
// (`third_party_label_mode`, lot_only) (`policy-labels-<field>`, `policy-labels-save`). No legal
// text is seeded: the mandatory wordings are the owner's, `verified=False` until confirmed.
// Owner: WH-E.
// Contract: { user, onSaved }
//   it reads GET /admin-policy/labels/ (STAFF, labelsApi.loadPolicy) and saves with PATCH
//   (can(user, 'labels.policy'), ADMINS, labelsApi.savePolicy), with its own loading, error and
//   saved states (400 `invalid_policy` with the errors per field);
//   onSaved()  after a PATCH the server accepted.
// The content of the tab `admin-policies-tab-labels` of AdminPoliciesPage.
// Today (H0): renders nothing.
export default function LabelsPolicyPanel() {
  return null
}
