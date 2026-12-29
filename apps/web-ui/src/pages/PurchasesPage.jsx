import { useTranslation } from 'react-i18next'
import { can } from '../capabilities'
import BulkSalesTab from '../features/purchases/BulkSalesTab'
import ContractsTab from '../features/purchases/ContractsTab'
import DocumentsTab from '../features/purchases/DocumentsTab'
import IntakesTab from '../features/purchases/IntakesTab'
import OilPurchasesTab from '../features/purchases/OilPurchasesTab'
import OwnPartiteTab from '../features/purchases/OwnPartiteTab'
import PaymentsTab from '../features/purchases/PaymentsTab'
import { Page, useTabParam } from '../ui'

// [tab id, the capability that shows it, its content]
const TABS = Object.freeze([
  ['intakes', 'purchases.write', IntakesTab],
  ['partite', 'purchases.write', OwnPartiteTab],
  ['contracts', 'purchases.write', ContractsTab],
  ['oil', 'purchases.write', OilPurchasesTab],
  ['sales', 'purchases.write', BulkSalesTab],
  ['documents', 'purchases.write', DocumentsTab],
  ['payments', 'supplier_payments.write', PaymentsTab],
])

// The own account for the STAFF, one tab each (`?tab=`): the intakes of the own weighings and their
// valuation, the own partite, the purchase contracts, the bulk oil bought and sold, the suppliers'
// documents, the payables and the payments. Each tab gates its writes by capability; the policy is
// in "Regole amministrative". Every list reloads on the package's realtime events.
export default function PurchasesPage({ user }) {
  const { t } = useTranslation()
  const tabs = TABS.filter(([, capability]) => can(user, capability))
  const [tab, setTab] = useTabParam(tabs.map(([id]) => id))
  const Content = tabs.find(([id]) => id === tab)?.[2] ?? null

  return (
    <Page
      title={t('nav.purchases')}
      description={t('purchases.page.description')}
      tabs={tabs.map(([id]) => ({ value: id, label: t(`purchases.page.tab_${id}`), 'data-test-subj': `purchases-tab-${id}` }))}
      tab={tab}
      onTabChange={setTab}
      help="purchases"
      data-test-subj="purchases-page"
    >
      {Content && <Content user={user} />}
    </Page>
  )
}
