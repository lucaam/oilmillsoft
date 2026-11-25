import { useTranslation } from 'react-i18next'
import { EuiPageTemplate } from '@elastic/eui'

// Placeholder of the bottling on request (docs/specs/amministrazione-sian-pacchetti.md §8.3,
// §8.5), route /bottling for the STAFF (can(user, 'bottling.read')): ADM-3 builds it here, with
// the tabs "Richieste" (`bottling-tab-orders`: the requests and their flyout, the TL with its
// lot, the lots with their balance per format, closing and cancelling, with bottling.write),
// "DDT" (`bottling-tab-ddt`: issuing with ddt.issue, printing through lib/print.js, voiding with
// ddt.void) and "Formati" (`bottling-tab-formats`, editable with formats.write). Reversing a TL
// follows can(user, 'stock.adjust'). No undo on TL and DDT (they are reversed or voided);
// `onDataChanged(['bottling.', 'stock.'])`. Until then it calls no API.
export default function BottlingPage() {
  const { t } = useTranslation()
  return (
    <EuiPageTemplate.EmptyPrompt
      iconType="package"
      title={<h2>{t('nav.bottling')}</h2>}
      body={<p>{t('common.no_data_available')}</p>}
      data-test-subj="bottling-placeholder"
    />
  )
}
