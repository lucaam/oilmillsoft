// The `quality` section of the administrative rules (docs/specs/parere-ondata-g.md §0 G0-3, §1.3
// "Politiche"): the analysis a classification requires (`classification_analysis_required`:
// block for EVO and virgin, confirm with a reason for lampante), a sample taken after the last
// load (`analysis_sample_after_last_load`), the maximum age of an analysis
// (`analysis_max_age_days`), the checks of the laboratory's accreditation and of the panel's
// recognition, the cold-extraction suggestion (`cold_flag_mode`) and the retention years of the
// documents (`policy-quality-<field>`, `policy-quality-save`). Owner: WG-Q.
// Contract: { user, onSaved }
//   it reads GET /admin-policy/quality/ (STAFF) and saves with PATCH (can(user,
//   'quality.policy'), ADMINS), through lib/api.js, with its own loading, error and saved states
//   (400 `invalid_policy` with the errors per field);
//   onSaved()  after a PATCH the server accepted.
// The content of the tab `admin-policies-tab-quality` of AdminPoliciesPage.
// Today (G0): renders nothing.
export default function QualityPolicyPanel() {
  return null
}
