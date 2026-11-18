// The "Conto deposito" tab of the customer edit flyout (docs/specs/amministrazione-sian-
// pacchetti.md §4.3 "Estratto del conto deposito", §4.5): campaign selector, the balance in total
// and per tank, the statement `stock-statement` (rows `stock-statement-row-<id>`) and
// `stock-statement-withdraw`. Owner: F6+ADM-2.
//   customerStockTab({ user, customer }) -> { id, labelKey, 'data-test-subj' } | null
//     whether the flyout of this customer gets the tab, for this user (can(user, 'stock.read')),
//     e.g. { id: 'stock', labelKey: 'stock.tab', 'data-test-subj': 'stock-tab' }. It comes
//     after the "Contabilità" and "Conformità" tabs. With no feature tab the flyout is the
//     customer form alone, as before Phase 2.
//   <CustomerStockPanel customer user onChanged />: the content of the tab while it is selected
//     (the form's footer, save included, is hidden meanwhile).
// Today (E0): no tab, no content.
export function customerStockTab() {
  return null
}

export default function CustomerStockPanel() {
  return null
}
