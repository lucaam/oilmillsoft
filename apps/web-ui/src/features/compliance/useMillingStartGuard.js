// Starting the milling of a partita whose customer needs a fascicolo (docs/specs/amministrazione-
// sian-pacchetti.md §3.3 "Guardia all'avvio della molitura", §3.5; the contract changed by E0,
// §2 and §12). Owner: ADM-1. The server decides: with the policy `warn` the milling starts with
// `warnings`, with `confirm` it answers 409 `fascicolo_required` until a reason comes along,
// with `block` it answers 409 with `overridable: false`. The queue asks the guard around every
// transition to "milling" from a card ("Avanza…" chooses the partite on the server, which
// leaves a refused one in the queue and lists it in `skipped`).
// Contract: ({ user }) -> { beforeStart(ticket), onStartRefused(ticket, response), element }
//   beforeStart     -> Promise<{ proceed, body }>, before the request: proceed false when the
//                   operator cancels; `body`, extra fields of the set-status request.
//   onStartRefused  -> Promise<{ retry, body }>, when the set-status answered 409
//                   `fascicolo_required`; `response` is that answer's body ({ detail, code,
//                   reason_required, overridable, total_kg, forecast_kg, threshold_kg,
//                   policy }). It opens `compliance-override-modal` (the reason, or the block
//                   with "Chiudi" only). With `retry` the page sends the request again with
//                   `body` (e.g. { override_reason }); without it the partita stays in queue.
//                   The page asks again on a new refusal (a reason the server refused).
//   element         the modal, rendered by the page (or null).
// The set-status goes through the outbox: a refusal of the guard is never a conflict
// (offline/outbox.js REFUSAL_CODES); one sent later from the outbox fails on its card and the
// operator starts it again. Rename the file to .jsx if it needs JSX: the page imports it
// without the extension.
// Today (E0): no confirmation and no retry, the milling starts as before.
const NO_START_CONFIRMATION = Object.freeze({
  beforeStart: async () => ({ proceed: true }),
  onStartRefused: async () => ({ retry: false }),
  element: null,
})

export default function useMillingStartGuard() {
  return NO_START_CONFIRMATION
}
