import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Button } from '@mantine/core'
import { IconPackage } from '@tabler/icons-react'
import { can } from '../../capabilities'
import OnlineOnly from '../../offline/OnlineOnly'
import { notify } from '../../ui'
import OrderFormFlyout, { warningsText } from './OrderFormFlyout'

// "Confeziona" in the customer's deposit: the new bottling request of this customer, with the
// preferred tank among the deposit's tanks. Nothing without can(user, 'bottling.write').
//   customer   the customer of the deposit ({ id, customer_number })
//   balances   the deposit's tanks with their balance, as the statement gives them (empty while it loads)
//   onChanged  after a request the server accepted (a request moves no oil)
export default function StockBottlingAction({ customer, user, balances, onChanged }) {
  const { t } = useTranslation()
  const [open, setOpen] = useState(false)
  if (!customer?.id || !can(user, 'bottling.write')) return null
  return (
    <>
      <OnlineOnly>
        <Button variant="default" leftSection={<IconPackage size={16} />} onClick={() => setOpen(true)} data-test-subj="bottling-request-from-stock">
          {t('bottling.action')}
        </Button>
      </OnlineOnly>
      {open && (
        <OrderFormFlyout
          customer={customer}
          balances={balances}
          onClose={() => setOpen(false)}
          onSaved={(order, warnings) => {
            notify.success(t('bottling.form.saved', { id: order?.id ?? '' }), warningsText(t, warnings) || undefined)
            onChanged?.()
          }}
        />
      )}
    </>
  )
}
