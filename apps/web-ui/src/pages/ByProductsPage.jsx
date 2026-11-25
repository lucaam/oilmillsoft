import { useTranslation } from 'react-i18next'
import { EuiPageTemplate } from '@elastic/eui'

// Placeholder of the by-products (docs/specs/amministrazione-sian-pacchetti.md §10.3, §10.5),
// route /byproducts for the STAFF (can(user, 'byproducts.read')): ADM-6 builds it here, with the
// tabs "Giacenza" (`byprod-tab-stock`: the stock per article and its movements, the production
// with byproducts.write, adjustments and reversals with can(user, 'stock.adjust')), "Vendite"
// (`byprod-tab-sales`: the sale with its fiscal document with byproducts.write, voiding with
// byproducts.void) and "Articoli" (`byprod-tab-products`, with byproducts.classify);
// `onDataChanged(['byproducts.'])`. Until then it calls no API.
export default function ByProductsPage() {
  const { t } = useTranslation()
  return (
    <EuiPageTemplate.EmptyPrompt
      iconType="layers"
      title={<h2>{t('nav.byproducts')}</h2>}
      body={<p>{t('common.no_data_available')}</p>}
      data-test-subj="byprod-placeholder"
    />
  )
}
