// Where the oil of a milling goes when it is completed (docs/specs/amministrazione-sian-
// pacchetti.md §4.3 "Destinazione della molitura", §4.5): T0A, returned at once, or T0B, kept in
// a tank (`stock-destination`, `stock-destination-tank` with code, name and free litres); the
// default comes from the policy (GET /admin-policy/stock/). Owner: F6+ADM-2.
// Contract: { ticket, value, onChange(value), user, isInvalid, error }
//   value      { destination: 't0a' | 't0b' | null, tank_id: number | null }; null fields are
//              not sent, and the server applies `default_milling_destination`
//   onChange   with the whole new value
//   isInvalid, error  a refusal of the server about the destination (400 `tank_required`;
//              409 `tank_retired`, `tank_capacity_exceeded`, `stock_negative`), shown on the
//              field instead of the dialog's callout
// Mounted in the board's "Completa" dialog (`queue-complete-dialog`), after OilQuantityField:
// the dialog sends `destination` and `tank_id` in the same set-status body as the oil, also
// with "Completa senza olio". A form row, or null. It decides its own visibility
// (can(user, 'milling.destination')). No autoFocus: the oil field has the focus.
// Today (E0): renders nothing, the value stays empty and the request is as before.
export default function MillingDestinationField() {
  return null
}
