import { useTranslation } from 'react-i18next'
import { EuiPageTemplate } from '@elastic/eui'

// Placeholder of the open credits (docs/specs/fase-2-pagamenti-e-limiti.md §2.8): WP-PAG-FE1
// builds the page here. Until then it calls no API.
export default function CreditsPage() {
  const { t } = useTranslation()
  return (
    <EuiPageTemplate.EmptyPrompt
      iconType="money"
      title={<h2>{t('nav.credits')}</h2>}
      body={<p>{t('common.no_data_available')}</p>}
      data-test-subj="credits-placeholder"
    />
  )
}
