import { useTranslation } from 'react-i18next'
import { EuiPageTemplate } from '@elastic/eui'

// Placeholder of the counter (docs/specs/parere-ondata-h.md §5, decisions at the top: the existing
// `manual` RT adapter, a weekly S0 per lot), route /retail for the STAFF: WH-R builds it here,
// with its own tabs (`retail-tab-<id>`, `?tab=`), for instance:
// - the sale (RetailSale in two phases: the draft books the stock, the confirmation records the
//   document of the cash register; can(user, 'retail.sell'), a busy state against double clicks);
// - the day's sales and the void or return of a sale (can(user, 'retail.void'), the policy field
//   retail_void_roles; a confirmation with the focus on "Annulla");
// - the daily close (RtDailyClose, the "Z" totals entered by hand).
// An anonymous sale stores no personal data; a customer only for an invoice. The retail policy is
// in "Regole amministrative" (features/retail RetailPolicyPanel, retail.policy). Until then it
// calls no API.
export default function RetailPage() {
  const { t } = useTranslation()
  return (
    <EuiPageTemplate.EmptyPrompt
      iconType="payment"
      title={<h2>{t('nav.retail')}</h2>}
      body={<p>{t('common.no_data_available')}</p>}
      data-test-subj="retail-placeholder"
    />
  )
}
