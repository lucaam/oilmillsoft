import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { EuiButton, EuiFlexItem } from '@elastic/eui'
import { can } from '../../capabilities'
import ChargesFlyout from './ChargesFlyout'
import { CHARGEABLE_STATUSES } from './pricingFormat'

// Charges of a partita (docs/specs/fase-2-funzioni-competitor.md F3 and §5.5): `charges-open`
// and its flyout, on the queue card. Owner: WP-LIST.
// Contract: { ticket, user, onChanged }; it decides its own visibility (STAFF, partita in
// milling, completed or collected, or with charges). It is a cell of the card's actions
// EuiFlexGrid: return an EuiFlexItem, or null. The tablet, forklift and viewer never see prices.
export default function ChargesButton({ ticket, user, onChanged }) {
  const { t } = useTranslation()
  const [open, setOpen] = useState(false)
  const closed = Boolean(ticket?.charges_closed_at)
  // back in the queue from a milling without oil: still reachable while it has charges, so its
  // lines can be deleted (a partita with lines is never removed from the queue). The queue
  // serializer's `has_charges` (any line, manual or automatic) tells it; without the field (an
  // older backend, a cached ticket) only closed charges do, and the statuses above still apply.
  const withCharges = closed || ticket?.has_charges === true
  if (!ticket?.id || !can(user, 'charges.edit') || !(CHARGEABLE_STATUSES.includes(ticket.status) || withCharges)) return null
  const number = ticket.queue_number ?? ticket.id
  return (
    <EuiFlexItem grow={false}>
      <EuiButton
        size="s"
        iconType={closed ? 'lock' : 'tag'}
        color={closed ? 'text' : 'primary'}
        onClick={() => setOpen(true)}
        aria-label={t('price_list.charges.open_aria', { number })}
        data-test-subj="charges-open"
      >
        {closed ? t('price_list.charges.open_closed') : t('price_list.charges.open')}
      </EuiButton>
      {open && (
        <ChargesFlyout ticket={ticket} user={user} onClose={() => setOpen(false)} onChanged={onChanged} />
      )}
    </EuiFlexItem>
  )
}
