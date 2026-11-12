// The pickup of a partita with an open balance (docs/specs/fase-2-pagamenti-e-limiti.md §2.8,
// §2.9). Owner: WP-PAG. The queue asks it around every transition to "collected".
// Contract: ({ user }) -> { beforePickup(ticket), afterPickup(ticket, response), element }
//   beforePickup  -> Promise<{ proceed }>, before the request. It may warn (STAFF: an
//                 EuiConfirmModal with the residual, `pickup-open-balance-modal`). The owner
//                 decided that an open balance never blocks the pickup (fase-2-piano.md, P-3):
//                 proceed is false only when the operator cancels that warning.
//   afterPickup   with the set-status response, whose `warnings` carry `open_balance` (the
//                 tablet's EuiCallOut without the amount, `pickup-open-balance-callout`).
//   element       the modal or callout, rendered by the page (or null).
// Today (WP0): no warning, the pickup goes ahead as before. Rename the file to .jsx if it
// needs JSX: the page imports it without the extension.
const NO_PICKUP_WARNING = Object.freeze({
  beforePickup: async () => ({ proceed: true }),
  afterPickup: () => {},
  element: null,
})

export default function usePickupGuard() {
  return NO_PICKUP_WARNING
}
