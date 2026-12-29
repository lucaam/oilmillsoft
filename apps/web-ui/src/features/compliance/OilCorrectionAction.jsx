import { useState } from 'react'
import { Button } from '@mantine/core'
import { IconClock, IconPencil } from '@tabler/icons-react'
import { useTranslation } from 'react-i18next'
import { can } from '../../capabilities'
import { useOnlineOnly } from '../../offline/OnlineOnly'
import OilCorrectionFlyout from './OilCorrectionFlyout'
import usePendingCorrection from './pendingCorrections'

// The correction of the measured oil of a milled partita, with the four-eyes approval:
// `oilcorr-open` and its flyout, or `oilcorr-badge-pending` while a correction waits for the
// second approval. A cell of the card's actions: the button, or null.
//   ticket     a `completed` or `collected` partita (ticket.batch: the milling and its oil)
//   onChanged  after a correction the server accepted: the board reloads
// STAFF see a pending correction, can(user, 'oil.correct') may request one; the server says who
// approves (`can_approve`). One request for the whole board (pendingCorrections.js). No undo.
export default function OilCorrectionAction({ ticket, user, onChanged }) {
  const { t } = useTranslation()
  const { disabled: offline, reason: offlineReason } = useOnlineOnly()
  const [open, setOpen] = useState(false)
  const staff = can(user, 'compliance.read')
  const batch = ticket?.batch
  const milled = ['completed', 'collected'].includes(ticket?.status) && batch?.id != null && !ticket?.provisional
  const pending = usePendingCorrection(batch?.id, staff && milled)
  const canCorrect = can(user, 'oil.correct')
  const hasOil = Number(batch?.oil_liters) > 0 || Number(batch?.oil_kg) > 0
  if (!staff || !milled || (!pending && (!canCorrect || !hasOil))) return null

  const close = (changed) => {
    setOpen(false)
    if (changed) onChanged?.()
  }

  return (
    <>
      {pending ? (
        <Button
          variant="light"
          color="yellow"
          leftSection={<IconClock size={16} />}
          onClick={() => setOpen(true)}
          disabled={offline}
          title={offline ? offlineReason : t('compliance.correction.open_pending')}
          data-test-subj="oilcorr-badge-pending"
        >
          {t('compliance.correction.badge_pending')}
        </Button>
      ) : (
        <Button
          variant="subtle"
          leftSection={<IconPencil size={16} />}
          onClick={() => setOpen(true)}
          disabled={offline}
          title={offline ? offlineReason : undefined}
          data-test-subj="oilcorr-open"
        >
          {t('compliance.correction.open')}
        </Button>
      )}
      {open && <OilCorrectionFlyout ticket={ticket} user={user} onClose={close} />}
    </>
  )
}
