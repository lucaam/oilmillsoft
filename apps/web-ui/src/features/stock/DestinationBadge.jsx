// The destination of a completed milling on its queue card (docs/specs/amministrazione-sian-
// pacchetti.md §4.5): EuiBadge `stock-destination-badge`, "T0A" or "T0B · S1". For the queue
// operators (can(user, 'milling.destination')), on a `completed` partita without a delivery, a
// click opens `stock-destination-modal` (PUT /milling-batches/{id}/destination/, with the undo
// of the opposite change after an `ok` answer). Owner: F6+ADM-2.
// Contract: { ticket, user, onChanged }
//   ticket     the partita of a queue card, mounted only on `completed` and `collected` cards
//              (ticket.batch.sian_mode, ticket.batch.storage_tank)
//   onChanged  after a change the server accepted: the board reloads
// It sits among the card's badges (an EuiFlexGroup next to the BIO and DOP/IGP ones): return
// an EuiFlexItem, or null. The tablet never sees the owners of a tank.
// Today (E0): renders nothing.
export default function DestinationBadge() {
  return null
}
