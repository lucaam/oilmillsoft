import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { EuiButton, EuiFlexItem } from '@elastic/eui'
import { can } from '../../capabilities'
import useLayoutMode, { TOUCH_TARGET } from '../../hooks/useLayoutMode'
import { useNotificationContext } from '../../notifications/NotificationProvider'
import OnlineOnly from '../../offline/OnlineOnly'
import OrderFormFlyout, { warningsText } from './OrderFormFlyout'

// "Confeziona" from the customer's deposit (docs/specs/amministrazione-sian-pacchetti.md §8.3
// "Richiesta", §8.5): the button `bottling-request-from-stock` that opens the new bottling
// request of this customer (formats x quantities, the expected litres, the preferred tank among
// the deposit's tanks). Owner: ADM-3.
// Contract: { customer, user, balances, onChanged }
//   customer   the customer of the "Conto deposito" tab ({ id, customer_number })
//   balances   the deposit's tanks with their balance, as the statement gives them
//              ([{ tank_id, code, sian_code, balance_kg, balance_liters }], empty while it loads)
//   onChanged  after a request the server accepted (the statement does not change: a request
//              moves no oil)
// It is a cell of the actions EuiFlexGroup of CustomerStockPanel: an EuiFlexItem, or null
// without can(user, 'bottling.write').
export default function StockBottlingAction({ customer, user, balances, onChanged }) {
  const { t } = useTranslation()
  const { addToast } = useNotificationContext()
  const { touch } = useLayoutMode()
  const [open, setOpen] = useState(false)
  if (!customer?.id || !can(user, 'bottling.write')) return null
  return (
    <EuiFlexItem grow={false}>
      <OnlineOnly>
        <EuiButton iconType="package" onClick={() => setOpen(true)} css={touch ? TOUCH_TARGET : undefined} data-test-subj="bottling-request-from-stock">
          {t('bottling.action')}
        </EuiButton>
      </OnlineOnly>
      {open && (
        <OrderFormFlyout
          customer={customer}
          balances={balances}
          onClose={() => setOpen(false)}
          onSaved={(order, warnings) => {
            addToast({ title: t('bottling.form.saved', { id: order?.id ?? '' }), text: warningsText(t, warnings) || undefined, color: 'success' })
            onChanged?.()
          }}
        />
      )}
    </EuiFlexItem>
  )
}
