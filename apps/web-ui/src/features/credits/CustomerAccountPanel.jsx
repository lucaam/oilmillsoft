// The "Contabilità" tab of the customer edit flyout (docs/specs/fase-2-pagamenti-e-limiti.md
// §2.8): campaign selector, totals, credits and payments, and their actions. Owner: WP-PAG.
//   customerAccountTab({ user, customer }) -> { id, labelKey, 'data-test-subj' } | null
//     whether the flyout of this customer gets the tab, for this user (can(user, 'credits.read')),
//     e.g. { id: 'account', labelKey: 'credits.account_tab', 'data-test-subj': 'credits-account-tab' }.
//     With no feature tab the flyout is the customer form alone, as before Phase 2.
//   <CustomerAccountPanel customer user onChanged />: the content of the tab while it is selected
//     (the form's footer, save included, is hidden meanwhile).
// Today (WP0): no tab, no content.
export function customerAccountTab() {
  return null
}

export default function CustomerAccountPanel() {
  return null
}
