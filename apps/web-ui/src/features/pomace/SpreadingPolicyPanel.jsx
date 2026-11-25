// The `spreading` section of the administrative rules (docs/specs/parere-ondata-g.md §0 G0-3,
// §2.3 points 3-4): the region whose rule set applies (`spreading_region`, no default: without a
// region the spreading is off, `region_not_configured`), the warning days of the stored
// vegetation water (`av_storage_warning_days`, 25) and the versioned rule sets with their limits,
// lead days and year (`policy-spreading-<field>`, `policy-spreading-save`). Owner: WG-S.
// Contract: { user, onSaved }
//   it reads GET /admin-policy/spreading/ (STAFF) and saves with PATCH (can(user,
//   'spreading.policy'), ADMINS), through lib/api.js, with its own loading, error and saved
//   states (400 `invalid_policy` with the errors per field);
//   onSaved()  after a PATCH the server accepted.
// The content of the tab `admin-policies-tab-spreading` of AdminPoliciesPage.
// Today (G0): renders nothing.
export default function SpreadingPolicyPanel() {
  return null
}
