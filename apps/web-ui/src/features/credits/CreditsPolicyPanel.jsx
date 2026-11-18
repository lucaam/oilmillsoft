// The `credits` section of the administrative rules (docs/specs/amministrazione-sian-pacchetti.md
// §1.3, §5.2, §5.5): payment terms and due rules, the pickup with an open balance, the cash
// split window, the fiscal document policy, the roles that close a reconciliation item, the
// policy of each item code and the reminder and grace days (`policy-credits-*`,
// `policy-credits-document`, `policy-recon-close-roles`, `policy-recon-item-<CODE>`,
// `policy-recon-reminder-days`, `policy-recon-grace-days`, `policy-credits-save`).
// Owner: WP-PAG+ADM-5.
// Contract: { user, onSaved }
//   it reads GET /admin-policy/credits/ (STAFF) and saves with PATCH (ADMINS), through
//   lib/api.js, with its own loading, error and saved states;
//   onSaved()  after a PATCH the server accepted: the page reloads the user, whose
//              `policy_roles` (reconciliation_close_roles) may have changed.
// The content of the tab `admin-policies-tab-credits` of AdminPoliciesPage.
// Today (E0): renders nothing.
export default function CreditsPolicyPanel() {
  return null
}
