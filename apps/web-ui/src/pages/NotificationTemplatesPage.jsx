import { useTranslation } from 'react-i18next'
import { EuiPageTemplate } from '@elastic/eui'

// Placeholder of the "oil ready" message templates (docs/specs/fase-2-funzioni-competitor.md
// F8): WP-AVV builds the page here. Until then it calls no API.
export default function NotificationTemplatesPage() {
  const { t } = useTranslation()
  return (
    <EuiPageTemplate.EmptyPrompt
      iconType="mail"
      title={<h2>{t('nav.notification_templates')}</h2>}
      body={<p>{t('common.no_data_available')}</p>}
      data-test-subj="notice-templates-placeholder"
    />
  )
}
