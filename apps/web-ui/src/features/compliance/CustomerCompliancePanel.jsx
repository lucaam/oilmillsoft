// The "Conformità" tab of the customer edit flyout (docs/specs/fase-2-pagamenti-e-limiti.md
// §2.8): the campaign's oil against 350 and 700 kg, destination, fascicolo, VAT regime, oil
// milled elsewhere and the warnings with their source. Owner: WP-LIM.
//   customerComplianceTab({ user, customer }) -> { id, labelKey, 'data-test-subj' } | null
//     whether the flyout of this customer gets the tab, for this user (STAFF), e.g.
//     { id: 'compliance', labelKey: 'compliance.tab', 'data-test-subj': 'compliance-tab' }.
//     With no feature tab the flyout is the customer form alone, as before Phase 2.
//   <CustomerCompliancePanel customer user onChanged />: the content of the tab while it is
//     selected (the form's footer, save included, is hidden meanwhile).
// Today (WP0): no tab, no content.
export function customerComplianceTab() {
  return null
}

export default function CustomerCompliancePanel() {
  return null
}
