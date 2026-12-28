import { useTranslation } from 'react-i18next'
import DdtTab from '../features/bottling/DdtTab'
import FormatsTab from '../features/bottling/FormatsTab'
import OrdersTab from '../features/bottling/OrdersTab'
import { Page, useTabParam } from '../ui'

const TABS = Object.freeze(['orders', 'ddt', 'formats'])

// The bottling on request (route /bottling, can(user, 'bottling.read')): the requests with their
// lots, the DDT, the formats. Reversing a TL follows can(user, 'stock.adjust').
export default function BottlingPage({ user }) {
  const { t } = useTranslation()
  const [tab, setTab] = useTabParam(TABS)
  return (
    <Page
      title={t('nav.bottling')}
      description={t('bottling.page.description')}
      tabs={TABS.map((id) => ({ value: id, label: t(`bottling.page.tab_${id}`), 'data-test-subj': `bottling-tab-${id}` }))}
      tab={tab}
      onTabChange={setTab}
      help="bottling"
      data-test-subj="bottling-page"
    >
      {tab === 'orders' && <OrdersTab user={user} />}
      {tab === 'ddt' && <DdtTab user={user} />}
      {tab === 'formats' && <FormatsTab user={user} />}
    </Page>
  )
}
