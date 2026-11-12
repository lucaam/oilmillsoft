// Provenance of a weighing (docs/specs/fase-2-funzioni-competitor.md F2 and §5.5): the row
// action `prov-open` and its flyout in WeighingsPage. Owner: WP-PROV.
// Contract: ({ user, onChanged }) -> { actions, element, onWeighingCreated(weighing) }
//   actions            EuiTableAction[] appended to the weighing row actions (each decides its
//                      own availability)
//   element            the flyout, rendered at the end of the page (or null)
//   onWeighingCreated  called with the weighing just created by hand (opens the flyout); it may
//                      return a Promise settled when the flyout closes: the receipt waits for it
//                      (the receipt prints the provenance)
// Today (WP0): no actions, nothing rendered, nothing done. Rename the file to .jsx if it needs
// JSX: the page imports it without the extension.
const NO_PROVENANCE_ACTIONS = Object.freeze({
  actions: Object.freeze([]),
  element: null,
  onWeighingCreated: () => {},
})

export default function useProvenanceActions() {
  return NO_PROVENANCE_ACTIONS
}
