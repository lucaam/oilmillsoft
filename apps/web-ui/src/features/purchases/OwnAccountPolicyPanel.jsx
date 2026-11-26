// The `own_account` section of the administrative rules (docs/specs/parere-ondata-h.md §0 H0-7,
// §1.3 "Politiche"): the pooling of an own partita (`own_milling_pooling`, per_supplier), the codes
// of the own milling (`own_milling_codes`, b3), the A1 aggregation (`a1_aggregation`,
// per_weighing), a delivery without a contract (`purchase_contract_required`, confirm), the
// perishable olives (`perishable_olives`, true: 30 days), a bulk sale of unclassified oil
// (`bulk_sale_unclassified`, block), the invoice of a bulk sale (`bulk_sale_invoice_mode`, ask),
// the deferred self-invoice (`self_invoice_deferred`, off), ALI-COMP (`einvoice_ali_comp`, off),
// the warning days before a supplier payment is due (`supplier_payment_due_warning_days`, 5) and
// who voids a supplier payment (`supplier_payment_void_roles`, admins: a policy role, so onSaved
// reloads the user) (`policy-own-account-<field>`, `policy-own-account-save`). Owner: WH-P.
// Contract: { user, onSaved }
//   it reads GET /admin-policy/own-account/ (STAFF, purchasesApi.loadPolicy) and saves with PATCH
//   (can(user, 'own_account.policy'), ADMINS, purchasesApi.savePolicy), with its own loading,
//   error and saved states (400 `invalid_policy` with the errors per field);
//   onSaved()  after a PATCH the server accepted.
// The content of the tab `admin-policies-tab-own_account` of AdminPoliciesPage.
// Today (H0): renders nothing.
export default function OwnAccountPolicyPanel() {
  return null
}
