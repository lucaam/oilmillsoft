// The customer's open or overdue credit (docs/specs/fase-2-pagamenti-e-limiti.md §2.8): "Aperto"
// (warning) or "Scaduto da N gg" (danger), with the residual in a tooltip. Owner: WP-PAG.
// Contract: { credit, customer, user, context }
//   credit   `customer_credit` { state, residual, overdue_days } of the weighing or partita
//            serializer (STAFF only: the server omits it for the other roles)
//   customer the customer, in the edit flyout, where no `customer_credit` summary comes along
//   context  'weighing' (customer cell of a weighing row: `weighing-credit-badge`), 'queue'
//            (customer of a queue card) or 'customer' (title of the customer flyout)
// Inline: it renders an EuiBadge or null, and decides its own visibility (can(user, 'credits.read')).
// Today (WP0): renders nothing.
export default function CreditBadge() {
  return null
}
