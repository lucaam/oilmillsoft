// Correction of the measured oil of a milling, with the four-eyes approval (docs/specs/
// amministrazione-sian-pacchetti.md §3.3, §3.5): `oilcorr-open` and its flyout `oilcorr-flyout`,
// or `oilcorr-badge-pending` while a correction waits for the second approval. Owner: ADM-1.
// Contract: { ticket, user, onChanged }
//   ticket     the partita of a queue card, mounted only on `completed` and `collected` cards
//              (ticket.batch: the milling and its oil)
//   onChanged  after a request, an approval, a rejection or a cancellation the server
//              accepted: the board reloads
// It is a cell of the card's actions EuiFlexGroup, like ChargesButton: return an EuiFlexItem,
// or null. It decides its own visibility (can(user, 'oil.correct') for the request and the
// approval, STAFF to see a pending correction). No undo: a correction is corrected by another.
// Today (E0): renders nothing.
export default function OilCorrectionAction() {
  return null
}
