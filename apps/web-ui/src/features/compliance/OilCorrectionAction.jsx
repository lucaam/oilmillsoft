import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { EuiBadge, EuiButtonEmpty, EuiFlexItem } from '@elastic/eui'
import { can } from '../../capabilities'
import useLayoutMode, { TOUCH_TARGET } from '../../hooks/useLayoutMode'
import { useOnlineOnly } from '../../offline/OnlineOnly'
import OilCorrectionFlyout from './OilCorrectionFlyout'
import usePendingCorrection from './pendingCorrections'

// Correction of the measured oil of a milling, with the four-eyes approval (docs/specs/
// amministrazione-sian-pacchetti.md §3.3, §3.5): `oilcorr-open` and its flyout `oilcorr-flyout`,
// or `oilcorr-badge-pending` while a correction waits for the second approval. Owner: ADM-1.
// Contract: { ticket, user, onChanged }
//   ticket     the partita of a queue card, mounted only on `completed` and `collected` cards
//              (ticket.batch: the milling and its oil)
//   onChanged  after a correction applied, a request, an approval, a rejection or a cancellation
//              the server accepted: the board reloads
// It is a cell of the card's actions EuiFlexGroup, like ChargesButton: an EuiFlexItem, or null.
// Visibility: STAFF (compliance.read) to see a pending correction, can(user, 'oil.correct') to
// request one (the approval is offered by the server: `can_approve`). The pending corrections
// come from one shared request for the whole board (pendingCorrections.js). No undo.
export default function OilCorrectionAction({ ticket, user, onChanged }) {
  const { t } = useTranslation()
  const { touch } = useLayoutMode()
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
    <EuiFlexItem grow={false}>
      {pending ? (
        <EuiBadge
          color="warning"
          iconType="clock"
          onClick={() => setOpen(true)}
          onClickAriaLabel={t('compliance.correction.open_pending')}
          isDisabled={offline}
          title={offline ? offlineReason : undefined}
          data-test-subj="oilcorr-badge-pending"
        >
          {t('compliance.correction.badge_pending')}
        </EuiBadge>
      ) : (
        <EuiButtonEmpty
          size="s"
          iconType="pencil"
          onClick={() => setOpen(true)}
          isDisabled={offline}
          title={offline ? offlineReason : undefined}
          css={touch ? TOUCH_TARGET : undefined}
          data-test-subj="oilcorr-open"
        >
          {t('compliance.correction.open')}
        </EuiButtonEmpty>
      )}
      {open && <OilCorrectionFlyout ticket={ticket} user={user} onClose={close} />}
    </EuiFlexItem>
  )
}
