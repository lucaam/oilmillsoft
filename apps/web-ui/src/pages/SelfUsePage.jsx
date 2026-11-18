import { useTranslation } from 'react-i18next'
import { EuiPageTemplate } from '@elastic/eui'

// Placeholder of the "Autoconsumo" view (docs/specs/amministrazione-sian-pacchetti.md §3.5),
// route /self_use for the STAFF: ADM-1 builds it here, one row per customer of the campaign
// (GET /compliance/self-use/) with loaded, elsewhere, forecast, total, threshold and status,
// the filters on the DataTable list model, the CSV export, `onDataChanged(['queue.',
// 'compliance.'])`. Until then it calls no API.
export default function SelfUsePage() {
  const { t } = useTranslation()
  return (
    <EuiPageTemplate.EmptyPrompt
      iconType="visGauge"
      title={<h2>{t('nav.self_use')}</h2>}
      body={<p>{t('common.no_data_available')}</p>}
      data-test-subj="selfuse-placeholder"
    />
  )
}
