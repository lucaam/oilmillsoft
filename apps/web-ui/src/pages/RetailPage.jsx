import { useTranslation } from 'react-i18next'
import { useSearchParams } from 'react-router-dom'
import { EuiPageTemplate } from '@elastic/eui'
import useLayoutMode, { TOUCH_TARGET } from '../hooks/useLayoutMode'
import { CloseTab, SalesTab, SaleTab } from '../features/retail'

const TABS = Object.freeze(['sale', 'sales', 'close'])

// The counter (docs/specs/parere-ondata-h.md §5, WH-R; the orchestrator's defaults: the existing
// `manual` RT adapter, a weekly S0 per lot), route /retail for the STAFF, one tab each
// (`retail-tab-<id>`, `?tab=`):
//   "Vendita" (`retail-tab-sale`): the quick sale in two phases (the draft books the stock, the
//              document the till printed confirms it; can(user, 'retail.sell'));
//   "Vendite" (`retail-tab-sales`): the sales of a day, the document recorded later, the invoice on
//              request, the return and the void (can(user, 'retail.void'): the policy retail_void_roles);
//   "Chiusura" (`retail-tab-close`): the daily close ("Z" totals entered by hand), the S0 lines, the
//              quarantine of the returns.
// An anonymous sale stores no personal data; a customer only for an invoice. The retail policy is in
// "Regole amministrative" (features/retail RetailPolicyPanel, retail.policy). Usable on a tablet: the
// tabs and buttons are 48 px targets in touch mode.
export default function RetailPage({ user }) {
  const { t } = useTranslation()
  const { touch } = useLayoutMode()
  const [params, setParams] = useSearchParams()
  const tab = TABS.includes(params.get('tab')) ? params.get('tab') : TABS[0]
  return (
    <div data-test-subj="retail-page">
      <EuiPageTemplate.Header
        pageTitle={t('nav.retail')}
        description={t('retail.page.description')}
        tabs={TABS.map((id) => ({
          label: t(`retail.page.tab_${id}`),
          isSelected: id === tab,
          onClick: () => setParams({ tab: id }, { replace: true }),
          'data-test-subj': `retail-tab-${id}`,
          css: touch ? TOUCH_TARGET : undefined,
        }))}
      />
      <EuiPageTemplate.Section>
        {tab === 'sale' && <SaleTab user={user} />}
        {tab === 'sales' && <SalesTab user={user} />}
        {tab === 'close' && <CloseTab user={user} />}
      </EuiPageTemplate.Section>
    </div>
  )
}
