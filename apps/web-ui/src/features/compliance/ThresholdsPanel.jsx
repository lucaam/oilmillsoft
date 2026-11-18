// The legal thresholds (RegulatoryThreshold: docs/specs/amministrazione-sian-pacchetti.md §1.3,
// §3.4, §3.5): `thresholds-table` with rows `thresholds-row-<code>`, value, unit, validity and
// source; "New version" (`thresholds-new`, an EuiFlyout) for the superuser only
// (can(user, 'thresholds.write')). Owner: ADM-1.
// Contract: { user, onSaved }
//   it reads GET /regulatory-thresholds/ (ADMINS) through lib/api.js, with its own loading,
//   empty and error states;
//   onSaved()  after a new version or an edit the server accepted.
// The content of the tab `admin-policies-tab-compliance` of AdminPoliciesPage, after the
// CompliancePolicyPanel. Today (E0): renders nothing.
export default function ThresholdsPanel() {
  return null
}
