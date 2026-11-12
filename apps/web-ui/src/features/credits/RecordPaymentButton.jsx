// Record a payment for a partita (docs/specs/fase-2-pagamenti-e-limiti.md §2.8):
// `credits-record-payment` on collected partite with a residual, opening the payment flyout.
// Owner: WP-PAG.
// Contract: { ticket, user, onChanged }; it decides its own visibility
// (can(user, 'payments.write'), partita collected with a residual). It is a cell of the queue
// card's actions EuiFlexGrid, like ChargesButton: return an EuiFlexItem, or null.
// Today (WP0): renders nothing.
export default function RecordPaymentButton() {
  return null
}
