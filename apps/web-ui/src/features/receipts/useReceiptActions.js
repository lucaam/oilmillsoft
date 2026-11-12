// Delivery receipt with QR and PIN (docs/specs/fase-2-funzioni-competitor.md F4 and §5.5): the
// row action `receipt-open` and its modal in WeighingsPage; the PDF comes from apiFetchBlob and
// opens with lib/print.js. Owner: WP-RIC.
// Contract: ({ user, onChanged }) -> { actions, element, onWeighingCreated(weighing) }
//   actions            EuiTableAction[] appended to the weighing row actions (each decides its
//                      own availability)
//   element            the modal (and toast logic), rendered at the end of the page (or null)
//   onWeighingCreated  called with the weighing just created by hand ("print the receipt"),
//                      after the provenance one has finished (it may return a Promise)
// Today (WP0): no actions, nothing rendered, nothing done. Rename the file to .jsx if it needs
// JSX: the page imports it without the extension.
const NO_RECEIPT_ACTIONS = Object.freeze({
  actions: Object.freeze([]),
  element: null,
  onWeighingCreated: () => {},
})

export default function useReceiptActions() {
  return NO_RECEIPT_ACTIONS
}
