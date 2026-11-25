import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { EuiPageTemplate } from '@elastic/eui'
import useLayoutMode, { TOUCH_TARGET } from '../hooks/useLayoutMode'
import DdtTab from '../features/bottling/DdtTab'
import FormatsTab from '../features/bottling/FormatsTab'
import OrdersTab from '../features/bottling/OrdersTab'

const TABS = Object.freeze(['orders', 'ddt', 'formats'])

// The bottling on request (docs/specs/amministrazione-sian-pacchetti.md §8.3, §8.5, with the
// domain opinion amministrazione-parere-ondata-f.md §1), route /bottling for the STAFF
// (can(user, 'bottling.read')), one tab each:
//   "Richieste" (`bottling-tab-orders`): the requests, their flyout with the TL and its lot, the
//               lots with their balance per format, closing and cancelling (bottling.write);
//   "DDT" (`bottling-tab-ddt`): issuing (ddt.issue), printing (lib/print.js), voiding (ddt.void);
//   "Formati" (`bottling-tab-formats`): the catalogue, editable with formats.write.
// Reversing a TL follows can(user, 'stock.adjust'). No undo on TL and DDT (they are reversed or
// voided); the tabs reload on the `bottling.` (and `stock.`) events.
export default function BottlingPage({ user }) {
  const { t } = useTranslation()
  const { touch } = useLayoutMode()
  const [tab, setTab] = useState(TABS[0])
  return (
    <div data-test-subj="bottling-page">
      <EuiPageTemplate.Header
        pageTitle={t('nav.bottling')}
        description={t('bottling.page.description')}
        tabs={TABS.map((id) => ({
          label: t(`bottling.page.tab_${id}`),
          isSelected: id === tab,
          onClick: () => setTab(id),
          'data-test-subj': `bottling-tab-${id}`,
          css: touch ? TOUCH_TARGET : undefined,
        }))}
      />
      <EuiPageTemplate.Section>
        {tab === 'orders' && <OrdersTab user={user} />}
        {tab === 'ddt' && <DdtTab user={user} />}
        {tab === 'formats' && <FormatsTab user={user} />}
      </EuiPageTemplate.Section>
    </div>
  )
}
