// The `stock` section of the administrative rules (docs/specs/amministrazione-sian-pacchetti.md
// §1.3, §4.2, §4.5): default milling destination, tanks with several owners (warn or block),
// the roles of the stock adjustments, molenda only into a tank (`policy-stock-default-
// destination`, `policy-stock-multi-owner`, `policy-stock-adjust-roles`,
// `policy-stock-molenda-tank`, `policy-stock-save`). Owner: F6+ADM-2.
// Contract: { user, onSaved }
//   it reads GET /admin-policy/stock/ (STAFF) and saves with PATCH (ADMINS), through
//   lib/api.js, with its own loading, error and saved states;
//   onSaved()  after a PATCH the server accepted: the page reloads the user, whose
//              `policy_roles` (stock_adjustment_roles) may have changed.
// The content of the tab `admin-policies-tab-stock` of AdminPoliciesPage.
// Today (E0): renders nothing.
export default function StockPolicyPanel() {
  return null
}
