import { useTranslation } from 'react-i18next'
import { EuiPageTemplate } from '@elastic/eui'

// Placeholder of the reconciliation (docs/specs/amministrazione-sian-pacchetti.md §5.3, §5.5),
// route /reconciliation for the STAFF: WP-PAG+ADM-5 builds it here, with the tabs "Per partita"
// (`recon-tab-partite`) and "Punti aperti" (`recon-tab-items`, also `?tab=items`, the link of
// the staff notifications), closing an item for can(user, 'reconciliation.close'), the export
// and `onDataChanged(['payment.', 'credit.', 'reconciliation.', 'queue.'])`. Until then it
// calls no API.
export default function ReconciliationPage() {
  const { t } = useTranslation()
  return (
    <EuiPageTemplate.EmptyPrompt
      iconType="merge"
      title={<h2>{t('nav.reconciliation')}</h2>}
      body={<p>{t('common.no_data_available')}</p>}
      data-test-subj="recon-placeholder"
    />
  )
}
