// The `sian` section of the administrative rules (docs/specs/amministrazione-sian-pacchetti.md
// §1.3, §9.2, §9.5): who confirms the registrations (`sian_confirm_roles`), the four eyes, the
// warning days before a deadline, the policy of each check, the export adapter, the
// establishment code, the operator's CUAA and the start date of the registry
// (`policy-sian-roles`, `policy-sian-four-eyes`, `policy-sian-due-days`,
// `policy-sian-check-<code>`, `policy-sian-adapter`, `policy-sian-establishment`,
// `policy-sian-operator-cuaa`, `policy-sian-start-date`, `policy-sian-save`). Owner: ADM-4.
// Contract: { user, onSaved }
//   it reads GET /admin-policy/sian/ (STAFF) and saves with PATCH (can(user, 'sian.policy'),
//   ADMINS), through lib/api.js, with its own loading, error and saved states (400
//   `invalid_policy` with the errors per field);
//   onSaved()  after a PATCH the server accepted: the page reloads the user, whose
//              `policy_roles` (sian_confirm_roles) may have changed.
// The content of the tab `admin-policies-tab-sian` of AdminPoliciesPage.
// Today (F0): renders nothing.
export default function SianPolicyPanel() {
  return null
}
