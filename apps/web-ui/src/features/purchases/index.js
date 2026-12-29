// The own account's pieces mounted in other pages:
// - OwnAccountPolicyPanel { user, onSaved }: the `own_account` section of AdminPoliciesPage;
// - WeighingAccountPanel { weighing, user, onChanged }: in the weighing's detail;
// - OwnDestinationField: handed an own partita by stock MillingDestinationField;
// - isOwnPartita, partitaOwnerText: the own partita (account `own`, no customer) where pages name a partita's customer.
export { default as OwnAccountPolicyPanel } from './OwnAccountPolicyPanel'
export { default as WeighingAccountPanel } from './WeighingAccountPanel'
export { default as OwnDestinationField } from './OwnDestinationField'
export { isOwnPartita, partitaOwnerText } from './purchasesModel'
export { POLICY_PATH, POLICY_SECTION, loadPolicy, savePolicy } from './purchasesApi'
