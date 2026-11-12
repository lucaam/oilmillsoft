import { useTranslation } from 'react-i18next'
import { EuiPageTemplate } from '@elastic/eui'

// Placeholder of the services price list (docs/specs/fase-2-funzioni-competitor.md F3): WP-LIST
// builds the page here. Until then it calls no API.
export default function PriceListPage() {
  const { t } = useTranslation()
  return (
    <EuiPageTemplate.EmptyPrompt
      iconType="tag"
      title={<h2>{t('nav.price_list')}</h2>}
      body={<p>{t('common.no_data_available')}</p>}
      data-test-subj="price-list-placeholder"
    />
  )
}
