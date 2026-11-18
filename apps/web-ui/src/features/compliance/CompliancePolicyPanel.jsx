// The `compliance` section of the administrative rules (docs/specs/amministrazione-sian-
// pacchetti.md §1.3, §3.2, §3.5): self-use cap and pre-warning, the milling start policy (warn,
// confirm, block), the prudent yield, the roles and the four-eyes threshold of the oil
// correction, the oil lock. Owner: ADM-1.
// Contract: { user, onSaved }
//   it reads GET /admin-policy/compliance/ (STAFF) and saves with PATCH (ADMINS: can(user,
//   'compliance.policy')), through lib/api.js; loading, error and saved states are its own
//   (`policy-compliance-*`, `policy-selfuse-*`, `policy-forecast-*`, `policy-oilcorr-*`,
//   `policy-oil-lock`).
//   onSaved()  after a PATCH the server accepted: the page reloads the user, whose
//              `policy_roles` (oil_correction_roles) may have changed.
// The content of the tab `admin-policies-tab-compliance` of AdminPoliciesPage, before the
// ThresholdsPanel. Today (E0): renders nothing.
export default function CompliancePolicyPanel() {
  return null
}
