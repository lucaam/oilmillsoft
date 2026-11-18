// A reminder of open credits to the customer (docs/specs/amministrazione-sian-pacchetti.md §7.3,
// §7.5): `reminder-open` (one credit) or `reminder-bulk` (the selected ones), the EuiModal
// `reminder-modal` with the channels (`reminder-channels`), the preview with the last payment
// (`reminder-preview`, POST /credits/remind/preview/), `reminder-send` (POST /credits/remind/)
// and the outcomes by reason (`reminder-results`). Owner: WP-NOT.
// Contract: { credits, user, onSent }
//   credits  the credits to remind: [{ id, customer_id, residual, ... }] of the credits API
//            (one for the row action, several for the bulk action)
//   onSent   after the server answered: the page reloads the credits
// Mounted by WP-PAG+ADM-5 in CreditsPage (row and bulk) and in CustomerAccountPanel, which
// import it and never modify it. A button (and its modal), or null: it decides its own
// visibility (can(user, 'credits.remind')). Online only; no undo (a message cannot be unsent).
// Today (E0): renders nothing.
export default function PaymentReminderAction() {
  return null
}
