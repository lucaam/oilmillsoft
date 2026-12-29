import { useTranslation } from 'react-i18next'
import { ArticlesTab, PrintsTab, StockTab, TextsTab } from '../features/labels'
import { Page, useTabParam } from '../ui'

const TABS = Object.freeze(['articles', 'texts', 'stock', 'prints'])

// The finished product (route /products, STAFF): the articles of packaged oil, the texts and
// templates of the labels, the stock of the mill's own lots, the prints. The labels policy is in
// "Regole amministrative"; the bottling page keeps the requests, the customers' lots and their DDT.
export default function ProductsPage({ user }) {
  const { t } = useTranslation()
  const [tab, setTab] = useTabParam(TABS)
  return (
    <Page
      title={t('nav.products')}
      description={t('labels.page.description')}
      tabs={TABS.map((id) => ({ value: id, label: t(`labels.page.tab_${id}`), 'data-test-subj': `products-tab-${id}` }))}
      tab={tab}
      onTabChange={setTab}
      help="products"
      data-test-subj="products-page"
    >
      {tab === 'articles' && <ArticlesTab user={user} />}
      {tab === 'texts' && <TextsTab user={user} />}
      {tab === 'stock' && <StockTab user={user} />}
      {tab === 'prints' && <PrintsTab user={user} />}
    </Page>
  )
}
