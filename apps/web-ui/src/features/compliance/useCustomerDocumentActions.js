// The customer's transport document (DDT) on a weighing (docs/specs/amministrazione-sian-
// pacchetti.md §3.3 R12, §3.5): the row action `custdoc-open` and its EuiModal (`custdoc-number`,
// `custdoc-date`, `custdoc-save`) in WeighingsPage, as useProvenanceActions. Owner: ADM-1.
// Contract: ({ user, onChanged }) -> { actions, element, onWeighingCreated(weighing) }
//   actions            EuiTableAction[] appended to the weighing row actions (⋯) and shown in
//                      the detail flyout as labelled buttons; each decides its own
//                      availability (can(user, 'customer_document.edit'); the server narrows
//                      it by the weighing's state, as the F2 provenance). Only for weighings
//                      the server knows (not the ones still in the outbox).
//   element            the modal, rendered at the end of the page (or null)
//   onWeighingCreated  called after a manual weighing the server accepted, after the
//                      provenance and before the receipt (it may return a Promise; the page
//                      ignores its failures)
// PUT /weighings/{id}/customer-document/ through lib/api.js; the undo (the PUT with the previous
// values) only after an `ok` answer. Online only. Rename the file to .jsx if it needs JSX: the
// page imports it without the extension.
// Today (E0): no action, no element.
const NO_ACTIONS = Object.freeze({
  actions: Object.freeze([]),
  element: null,
  onWeighingCreated: async () => {},
})

export default function useCustomerDocumentActions() {
  return NO_ACTIONS
}
