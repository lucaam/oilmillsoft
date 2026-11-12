// Delivery of the oil and molenda (docs/specs/fase-2-funzioni-competitor.md F6 and §5.5):
// `delivery-open` and its modal, or `delivery-badge` and `delivery-undo`, on the queue card.
// Owner: WP-MOL.
// Contract: { ticket, user, onChanged }; it decides its own visibility (STAFF, partita
// completed, or collected without a delivery). It is a cell of the card's actions EuiFlexGrid:
// return an EuiFlexItem, or null.
// Today (WP0): renders nothing.
export default function DeliveryButton() {
  return null
}
