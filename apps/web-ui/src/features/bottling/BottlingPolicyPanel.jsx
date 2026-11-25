// The `bottling` section of the administrative rules (docs/specs/amministrazione-sian-pacchetti.md
// §1.3, §8.2, §8.5): the lot format with the preview of the next lot, the packaged limits
// (normal and catering), the density range of a TL and the automatic close of a request
// (`policy-bottling-lot-format`, `policy-bottling-max-liters`, `policy-bottling-max-catering`,
// `policy-bottling-density-min`, `policy-bottling-density-max`, `policy-bottling-autoclose`,
// `policy-bottling-save`). Owner: ADM-3.
// Contract: { user, onSaved }
//   it reads GET /admin-policy/bottling/ (STAFF) and saves with PATCH (can(user,
//   'bottling.policy'), ADMINS), through lib/api.js, with its own loading, error and saved
//   states (400 `invalid_lot_format` on its field);
//   onSaved()  after a PATCH the server accepted.
// The content of the tab `admin-policies-tab-bottling` of AdminPoliciesPage.
// Today (F0): renders nothing.
export default function BottlingPolicyPanel() {
  return null
}
