import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Button } from '@mantine/core'
import { IconLock, IconTag } from '@tabler/icons-react'
import { can } from '../../capabilities'
import ChargesFlyout from './ChargesFlyout'
import { CHARGEABLE_STATUSES } from './pricingFormat'

// The charges of a partita on its queue card: the button and its drawer, for the STAFF, on a
// partita in milling, completed or collected, or with charges. The tablet, forklift and viewer
// never see prices. Props: { ticket, user, onChanged }; it renders nothing when not shown.
export default function ChargesButton({ ticket, user, onChanged }) {
  const { t } = useTranslation()
  const [open, setOpen] = useState(false)
  const closed = Boolean(ticket?.charges_closed_at)
  // back in the queue from a milling without oil: still reachable while it has charges, so its
  // lines can be deleted (a partita with lines is never removed from the queue). Without the
  // serializer's `has_charges` (an older backend, a cached ticket) only closed charges tell it.
  const withCharges = closed || ticket?.has_charges === true
  if (!ticket?.id || !can(user, 'charges.edit') || !(CHARGEABLE_STATUSES.includes(ticket.status) || withCharges)) return null
  const number = ticket.queue_number ?? ticket.id
  return (
    <>
      <Button
        variant={closed ? 'default' : 'light'}
        leftSection={closed ? <IconLock size={16} /> : <IconTag size={16} />}
        onClick={() => setOpen(true)}
        aria-label={t('price_list.charges.open_aria', { number })}
        data-test-subj="charges-open"
      >
        {closed ? t('price_list.charges.open_closed') : t('price_list.charges.open')}
      </Button>
      {open && <ChargesFlyout ticket={ticket} user={user} onClose={() => setOpen(false)} onChanged={onChanged} />}
    </>
  )
}
