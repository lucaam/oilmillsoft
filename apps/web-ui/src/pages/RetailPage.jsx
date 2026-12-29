import { useTranslation } from 'react-i18next'
import { Page, useTabParam } from '../ui'
import { CloseTab, SalesTab, SaleTab } from '../features/retail'

const TABS = Object.freeze(['sale', 'sales', 'close'])

// The counter of the STAFF, one tab each (`?tab=`): the quick sale in two phases (the draft books
// the stock, the document the till printed confirms it), the sales of a day (the document
// recorded later, the invoice on request, the return and the void), the daily close with the S0
// lines and the quarantine of the returns. An anonymous sale stores no personal data; a customer
// only for an invoice. The rules of the counter are in "Regole amministrative".
export default function RetailPage({ user }) {
  const { t } = useTranslation()
  const [tab, setTab] = useTabParam(TABS)
  return (
    <Page
      title={t('nav.retail')}
      description={t('retail.page.description')}
      help="retail"
      tabs={TABS.map((id) => ({ value: id, label: t(`retail.page.tab_${id}`), 'data-test-subj': `retail-tab-${id}` }))}
      tab={tab}
      onTabChange={setTab}
      data-test-subj="retail-page"
    >
      {tab === 'sale' && <SaleTab user={user} />}
      {tab === 'sales' && <SalesTab user={user} />}
      {tab === 'close' && <CloseTab user={user} />}
    </Page>
  )
}
