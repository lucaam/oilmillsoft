// The slots of the own-account package (WH-P, docs/specs/parere-ondata-h.md §1), with their
// mount points. Owner: WH-P; the page is pages/PurchasesPage.jsx (route /purchases, STAFF,
// `purchases-page` with its tabs), the translations the `purchases` block (_owner WH-P).
// - OwnAccountPolicyPanel  { user, onSaved }: the tab `admin-policies-tab-own_account` of
//   AdminPoliciesPage (the `own_account` section, H0-7).
// - WeighingAccountPanel  { weighing, user, onChanged }: in the weighing's detail flyout
//   (WeighingsPage): the account own or third party before the validation, the trader's time and
//   the checks of the delivery (purchases.write).
// - OwnDestinationField  { ticket, value, onChange, user, isInvalid, error }: handed an own partita
//   by stock MillingDestinationField ("Completa", "Avanza…"): the tank of the mill (destination own).
// - isOwnPartita(ticket), partitaOwnerText(t, ticket): the own partita of the queue (account `own`,
//   customer null) where the pages name a partita's customer (board, dialogs, TV, archive).
// Capabilities (src/capabilities.js, H0-8): purchases.write, supplier_payments.write (STAFF);
// purchases.prices (ADMINS); supplier_payments.void (policy supplier_payment_void_roles);
// own_account.policy (ADMINS). The own partita refuses the customer's actions (delivery, molenda,
// charges, credits, notices, destination, portal: 409 `own_partita_not_supported`, H0-1): the queue
// card hides them, offline.codes translates the code for any that remains.
export { default as OwnAccountPolicyPanel } from './OwnAccountPolicyPanel'
export { default as WeighingAccountPanel } from './WeighingAccountPanel'
export { default as OwnDestinationField } from './OwnDestinationField'
export { isOwnPartita, partitaOwnerText } from './purchasesModel'
export { POLICY_PATH, POLICY_SECTION, loadPolicy, savePolicy } from './purchasesApi'
