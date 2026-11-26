import { useTranslation } from 'react-i18next'
import { useSearchParams } from 'react-router-dom'
import { EuiPageTemplate } from '@elastic/eui'
import useLayoutMode, { TOUCH_TARGET } from '../hooks/useLayoutMode'
import { ArticlesTab, PrintsTab, StockTab, TextsTab } from '../features/labels'

const TABS = Object.freeze(['articles', 'texts', 'stock', 'prints'])

// The finished product (docs/specs/parere-ondata-h.md §4, WH-E), route /products for the STAFF,
// one tab each (`products-tab-<id>`, `?tab=`):
//   "Articoli" (`products-tab-articles`): the articles of packaged oil with the data of their label,
//              their warnings and their prices (labels.write);
//   "Testi e modelli" (`products-tab-texts`): the category and origin texts (none seeded:
//              unverified until an administrator confirms them) and the templates (versioned);
//   "Magazzino" (`products-tab-stock`): the lots of the mill's own oil (L/L1) with their stock per
//              format, the movements (gift, shop, emptying, breakage, return), the sale with a DDT;
//   "Stampe" (`products-tab-prints`): the prints from a lot, preview and print, the reprints
//              identical to the first (labels.print).
// The labels policy is in "Regole amministrative" (features/labels LabelsPolicyPanel). The bottling
// page keeps the requests, the lots of the customers and their DDT.
export default function ProductsPage({ user }) {
  const { t } = useTranslation()
  const { touch } = useLayoutMode()
  const [params, setParams] = useSearchParams()
  const tab = TABS.includes(params.get('tab')) ? params.get('tab') : TABS[0]
  return (
    <div data-test-subj="products-page">
      <EuiPageTemplate.Header
        pageTitle={t('nav.products')}
        description={t('labels.page.description')}
        tabs={TABS.map((id) => ({
          label: t(`labels.page.tab_${id}`),
          isSelected: id === tab,
          onClick: () => setParams({ tab: id }, { replace: true }),
          'data-test-subj': `products-tab-${id}`,
          css: touch ? TOUCH_TARGET : undefined,
        }))}
      />
      <EuiPageTemplate.Section>
        {tab === 'articles' && <ArticlesTab user={user} />}
        {tab === 'texts' && <TextsTab user={user} />}
        {tab === 'stock' && <StockTab user={user} />}
        {tab === 'prints' && <PrintsTab user={user} />}
      </EuiPageTemplate.Section>
    </div>
  )
}
