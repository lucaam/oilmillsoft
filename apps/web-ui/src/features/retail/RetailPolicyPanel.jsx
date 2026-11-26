// The `retail` section of the administrative rules (docs/specs/parere-ondata-h.md §0 H0-7, §5.2):
// a sale without the document of the cash register (`retail_require_rt_document`, require), the
// S0 period (`retail_s0_period`, weekly), a returned unit back on sale (`retail_return_restock`,
// false: quarantine), the bulk sale to a consumer (`retail_bulk_sale`, confirm) and who voids a
// sale (`retail_void_roles`, admins: a policy role, so onSaved reloads the user)
// (`policy-retail-<field>`, `policy-retail-save`). The RT adapter stays in the e-invoicing section
// (`rt_adapter`, manual). Owner: WH-R.
// Contract: { user, onSaved }
//   it reads GET /admin-policy/retail/ (STAFF, retailApi.loadPolicy) and saves with PATCH
//   (can(user, 'retail.policy'), ADMINS, retailApi.savePolicy), with its own loading, error and
//   saved states (400 `invalid_policy` with the errors per field);
//   onSaved()  after a PATCH the server accepted.
// The content of the tab `admin-policies-tab-retail` of AdminPoliciesPage.
// Today (H0): renders nothing.
export default function RetailPolicyPanel() {
  return null
}
