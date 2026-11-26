import { useTranslation } from 'react-i18next'
import { useSearchParams } from 'react-router-dom'
import { EuiPageTemplate } from '@elastic/eui'
import { can } from '../capabilities'
import useLayoutMode, { TOUCH_TARGET } from '../hooks/useLayoutMode'
import BulkSalesTab from '../features/purchases/BulkSalesTab'
import ContractsTab from '../features/purchases/ContractsTab'
import DocumentsTab from '../features/purchases/DocumentsTab'
import IntakesTab from '../features/purchases/IntakesTab'
import OilPurchasesTab from '../features/purchases/OilPurchasesTab'
import OwnPartiteTab from '../features/purchases/OwnPartiteTab'
import PaymentsTab from '../features/purchases/PaymentsTab'

// [tab id, the capability that shows it]
const TABS = Object.freeze([
  ['intakes', 'purchases.write'],
  ['partite', 'purchases.write'],
  ['contracts', 'purchases.write'],
  ['oil', 'purchases.write'],
  ['sales', 'purchases.write'],
  ['documents', 'purchases.write'],
  ['payments', 'supplier_payments.write'],
])

// The own account (docs/specs/parere-ondata-h.md §1, decisions at the top: a page of its own),
// route /purchases for the STAFF (`purchases-page`), one tab each (`purchases-tab-<id>`, `?tab=`):
//   "Assunzioni" (intakes): the olives of the own weighings, their contract, confirmations,
//     valuation and its approval (can(user, 'purchases.prices'), ADMINS);
//   "Partite conto proprio" (partite): the own partite of the queue (no customer) and the intakes
//     still free, which become a partita;
//   "Contratti" (contracts): the purchase contracts with their prices by date and the signed copy
//     (written by the ADMINS, read by the office);
//   "Acquisti di olio" (oil) and "Vendite di sfuso" (sales): the bulk oil bought (C0/C1/C2) and
//     sold (S1/S2/S3, S4, S5) with its DDT and the e-invoice it suggests;
//   "Documenti" (documents): the suppliers' invoices and the deliveries still without one;
//   "Pagamenti" (payments): the payables with their due states and the payments to the suppliers
//     (supplier_payments.write; the void by supplier_payment_void_roles).
// The writes are gated by their capability in each tab; the policy is in "Regole amministrative"
// (OwnAccountPolicyPanel, own_account.policy). Every list reloads on `purchases.updated` (ids only).
export default function PurchasesPage({ user }) {
  const { t } = useTranslation()
  const { touch } = useLayoutMode()
  const [params, setParams] = useSearchParams()
  const tabs = TABS.filter(([, capability]) => can(user, capability)).map(([id]) => id)
  const tab = tabs.includes(params.get('tab')) ? params.get('tab') : tabs[0]

  const selectTab = (next) => setParams((previous) => {
    const updated = new URLSearchParams(previous)
    updated.set('tab', next)
    return updated
  }, { replace: true })

  return (
    <div data-test-subj="purchases-page">
      <EuiPageTemplate.Header
        pageTitle={t('nav.purchases')}
        description={t('purchases.page.description')}
        tabs={tabs.map((id) => ({
          label: t(`purchases.page.tab_${id}`),
          isSelected: id === tab,
          onClick: () => selectTab(id),
          'data-test-subj': `purchases-tab-${id}`,
          css: touch ? TOUCH_TARGET : undefined,
        }))}
      />
      <EuiPageTemplate.Section>
        {tab === 'intakes' && <IntakesTab user={user} />}
        {tab === 'partite' && <OwnPartiteTab user={user} />}
        {tab === 'contracts' && <ContractsTab user={user} />}
        {tab === 'oil' && <OilPurchasesTab user={user} />}
        {tab === 'sales' && <BulkSalesTab user={user} />}
        {tab === 'documents' && <DocumentsTab user={user} />}
        {tab === 'payments' && <PaymentsTab user={user} />}
      </EuiPageTemplate.Section>
    </div>
  )
}
