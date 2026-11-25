// The `einvoicing` section of the administrative rules (docs/specs/parere-ondata-g.md §0 G0-3,
// §3.3-§3.7): the adapter (`einvoice_adapter`, `manual_xml_v1`), the series, the stamp duty
// charged to the customer (`bollo_charged_to_customer`, false) and the retention years
// (`einvoice_retention_years`, 10) (`policy-einvoicing-<field>`, `policy-einvoicing-save`). The
// mill's own fiscal data (regime, REA, IBAN, its recipient code and PEC: G0-6) stay in the
// settings of AppConfiguration. Owner: WG-F.
// Contract: { user, onSaved }
//   it reads GET /admin-policy/einvoicing/ (STAFF) and saves with PATCH (can(user,
//   'einvoicing.policy'), ADMINS), through lib/api.js, with its own loading, error and saved
//   states (400 `invalid_policy` with the errors per field);
//   onSaved()  after a PATCH the server accepted.
// The content of the tab `admin-policies-tab-einvoicing` of AdminPoliciesPage.
// Today (G0): renders nothing.
export default function EInvoicingPolicyPanel() {
  return null
}
