// The `haccp` section of the administrative rules (docs/specs/parere-ondata-g.md §0 G0-3, §4.3):
// the retention years (`haccp_retention_years`, 5), the expected frequency of each active
// register (no default: no "register without entries" warning until it is set) and the reminder
// days before a document expires (`policy-haccp-<field>`, `policy-haccp-save`). Owner: WG-H.
// Contract: { user, onSaved }
//   it reads GET /admin-policy/haccp/ (STAFF) and saves with PATCH (can(user, 'haccp.policy'),
//   ADMINS), through lib/api.js, with its own loading, error and saved states (400
//   `invalid_policy` with the errors per field);
//   onSaved()  after a PATCH the server accepted.
// The content of the tab `admin-policies-tab-haccp` of AdminPoliciesPage.
// Today (G0): renders nothing.
export default function HaccpPolicyPanel() {
  return null
}
