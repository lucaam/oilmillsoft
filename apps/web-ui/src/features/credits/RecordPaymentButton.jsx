import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { EuiButton, EuiFlexItem } from '@elastic/eui'
import { can } from '../../capabilities'
import OnlineOnly from '../../offline/OnlineOnly'
import PaymentFlyout from './PaymentFlyout'

// Record a payment for a partita (docs/specs/fase-2-pagamenti-e-limiti.md §2.8):
// `credits-record-payment` on collected partite with a residual, opening the payment flyout
// with the allocation preset on this partita's credit. Owner: WP-PAG.
// Contract: { ticket, user, onChanged }; it decides its own visibility
// (can(user, 'payments.write'), partita collected with a residual). It is a cell of the queue
// card's actions EuiFlexGrid, like ChargesButton: return an EuiFlexItem, or null.
export default function RecordPaymentButton({ ticket, user, onChanged }) {
  const { t } = useTranslation()
  const [open, setOpen] = useState(false)
  const residual = Number(ticket?.customer_credit?.residual)
  if (!ticket?.id || !ticket.customer?.id || !can(user, 'payments.write') || ticket.status !== 'collected' || !(residual > 0)) return null
  return (
    <EuiFlexItem grow={false}>
      <OnlineOnly>
        <EuiButton size="s" iconType="money" onClick={() => setOpen(true)} data-test-subj="credits-record-payment">
          {t('credits.record_payment')}
        </EuiButton>
      </OnlineOnly>
      {open && (
        <PaymentFlyout
          customer={ticket.customer}
          presetTicketId={ticket.id}
          onClose={() => setOpen(false)}
          onSaved={() => onChanged?.()}
        />
      )}
    </EuiFlexItem>
  )
}
