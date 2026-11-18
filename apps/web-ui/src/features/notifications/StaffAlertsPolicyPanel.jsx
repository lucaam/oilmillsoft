// The `notifications` section of the administrative rules (docs/specs/amministrazione-sian-
// pacchetti.md §1.3, §7.2, §7.5): minimum interval between reminders, consent required, push of
// the staff events, daily digest (`policy-notify-interval`, `policy-notify-consent`,
// `policy-notify-push`, `policy-notify-digest`, `policy-notify-save`). Owner: WP-NOT.
// Contract: { user, onSaved }
//   it reads GET /admin-policy/notifications/ (STAFF) and saves with PATCH (ADMINS), through
//   lib/api.js, with its own loading, error and saved states;
//   onSaved()  after a PATCH the server accepted.
// The content of the tab `admin-policies-tab-notifications` of AdminPoliciesPage.
// Today (E0): renders nothing.
export default function StaffAlertsPolicyPanel() {
  return null
}
