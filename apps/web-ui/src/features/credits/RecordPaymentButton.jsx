import { useState } from 'react'
import { Button } from '@mantine/core'
import { IconCash } from '@tabler/icons-react'
import { useTranslation } from 'react-i18next'
import { can } from '../../capabilities'
import OnlineOnly from '../../offline/OnlineOnly'
import PaymentFlyout from './PaymentFlyout'

// Record a payment for a picked-up partita with a residual (`credits-record-payment`): the payment
// flyout with the allocation preset on this partita's credit. A cell of the queue card's actions:
// the button, or null (can(user, 'payments.write'), partita collected with a residual).
export default function RecordPaymentButton({ ticket, user, onChanged }) {
  const { t } = useTranslation()
  const [open, setOpen] = useState(false)
  const residual = Number(ticket?.customer_credit?.residual)
  if (!ticket?.id || !ticket.customer?.id || !can(user, 'payments.write') || ticket.status !== 'collected' || !(residual > 0)) return null
  return (
    <>
      <OnlineOnly>
        <Button variant="light" leftSection={<IconCash size={16} />} onClick={() => setOpen(true)} data-test-subj="credits-record-payment">
          {t('credits.record_payment')}
        </Button>
      </OnlineOnly>
      {open && (
        <PaymentFlyout
          customer={ticket.customer}
          presetTicketId={ticket.id}
          onClose={() => setOpen(false)}
          onSaved={() => onChanged?.()}
        />
      )}
    </>
  )
}
