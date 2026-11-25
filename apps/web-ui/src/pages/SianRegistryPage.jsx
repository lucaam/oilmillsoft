import { useTranslation } from 'react-i18next'
import { EuiPageTemplate } from '@elastic/eui'

// Placeholder of the SIAN registry (docs/specs/amministrazione-sian-pacchetti.md §9.3, §9.5),
// route /sian_registry for the STAFF (can(user, 'sian.read')), the target of the `sian.due`
// notifications and of the deadlines on the dashboard: ADM-4 builds it here, with the tabs "Da
// rivedere" (`sian-tab-drafts`), "Confermate" (`sian-tab-confirmed`), "Invii"
// (`sian-tab-submissions`), "Tutte" (`sian-tab-all`) and "Codici" (`sian-tab-codes`, editable
// with sian.codes); the row flyout `sian-op-flyout` (document and notes with sian.edit; confirm,
// unconfirm, discard, rettifica, manual and the submissions with can(user, 'sian.confirm'), the
// `sian_confirm_roles` policy); the rebuild with sian.rebuild; the filter per partita of the
// reconciliation links; `onDataChanged(['sian.', 'stock.', 'queue.', 'bottling.'])`. No undo: a
// confirmation is withdrawn or rectified. Until then it calls no API.
export default function SianRegistryPage() {
  const { t } = useTranslation()
  return (
    <EuiPageTemplate.EmptyPrompt
      iconType="documents"
      title={<h2>{t('nav.sian_registry')}</h2>}
      body={<p>{t('common.no_data_available')}</p>}
      data-test-subj="sian-placeholder"
    />
  )
}
