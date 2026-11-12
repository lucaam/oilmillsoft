// Starting the milling of a partita whose customer needs a fascicolo (docs/specs/fase-2-
// pagamenti-e-limiti.md §1.2 R1, decision D4 = fase-2-piano.md P-4: a confirmation with a
// reason, recorded in the audit). Owner: WP-LIM. The queue asks it before every transition to
// "milling" from the card (advance-queue chooses the partite on the server, which applies the
// rule there).
// Contract: ({ user }) -> { beforeStart(ticket), element }
//   beforeStart  -> Promise<{ proceed, body }>: proceed false when the operator cancels; `body`,
//                the extra fields of the set-status request (e.g. the override reason).
//   element      the confirmation modal, rendered by the page (or null).
// Today (WP0): no confirmation, the milling starts as before. Rename the file to .jsx if it
// needs JSX: the page imports it without the extension.
const NO_START_CONFIRMATION = Object.freeze({
  beforeStart: async () => ({ proceed: true }),
  element: null,
})

export default function useMillingStartGuard() {
  return NO_START_CONFIRMATION
}
