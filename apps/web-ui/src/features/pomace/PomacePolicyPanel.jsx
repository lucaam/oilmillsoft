// The pomace fields of the `byproducts` section of the administrative rules
// (docs/specs/parere-ondata-g.md §0 G0-3 "byproducts si estende con la sansa", §2.2, §2.4): the
// pomace percentage declared to SIAN (`sian_pomace_percent`, no default: copied from the SIAN
// registry; without it an exit is refused, `pomace_percent_missing`), who owns the pomace of the
// third-party milling (`pomace_ownership_default`, `mill`) and its value per tonne
// (`pomace_value_per_tonne`, for the 5 % warning) (`policy-pomace-<field>`,
// `policy-pomace-save`). Owner: WG-S.
// Contract: { user, onSaved }
//   it reads GET /admin-policy/byproducts/ (STAFF) and saves its own fields only with PATCH
//   (ADMINS: the section's capability, can(user, 'byproducts.classify'), as ByProductsPolicyPanel),
//   through lib/api.js, with its own loading, error and saved states (400
//   `invalid_policy` with the errors per field); the pit's field stays ByProductsPolicyPanel's;
//   onSaved()  after a PATCH the server accepted.
// The second panel of the tab `admin-policies-tab-byproducts` of AdminPoliciesPage, after
// ByProductsPolicyPanel (the page puts a spacer between them).
// Today (G0): renders nothing.
export default function PomacePolicyPanel() {
  return null
}
