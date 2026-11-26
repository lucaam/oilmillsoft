import { useCallback, useMemo, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { EuiCallOut, EuiConfirmModal, EuiText } from '@elastic/eui'
import { can } from '../../capabilities'
import { apiFetch } from '../../lib/api'
import { formatEuro } from '../../lib/format'

// The pickup of a partita with an open balance (docs/specs/fase-2-pagamenti-e-limiti.md §2.8,
// §2.9). Owner: WP-PAG. The queue asks it around every transition to "collected".
// Contract: ({ user }) -> { beforePickup(ticket), afterPickup(ticket, response), element }
//   beforePickup  -> Promise<{ proceed }>, before the request. The STAFF read what the pickup
//                 leaves open (GET /credits/pickup-check/{id}/) and, with a residual, confirm an
//                 EuiConfirmModal with the amount (`pickup-open-balance-modal`). The owner
//                 decided that an open balance never blocks the pickup (fase-2-piano.md, P-3):
//                 proceed is false only when the operator cancels that warning; a failed read
//                 lets the pickup go ahead.
//   afterPickup   with the set-status response, whose `warnings` carry `open_balance`: for the
//                 others (the tablet) an EuiCallOut "Saldo da regolare in ufficio" without any
//                 amount (`pickup-open-balance-callout`). Under the policy `block_tablet` the
//                 server refuses the tablet's pickup (409 open_balance): the card shows it.
//   element       the modal or callout, rendered by the page (or null).
// The returned object is stable while nothing is shown.
export default function usePickupGuard({ user } = {}) {
  const { t } = useTranslation()
  const staff = can(user, 'credits.read')
  const [modal, setModal] = useState(null) // { ticket, check, resolve }
  const [callout, setCallout] = useState(null) // { number }
  const resolveRef = useRef(null)

  const beforePickup = useCallback(async (ticket) => {
    // WH-P: an own partita has no customer and no credit (the check answers own_partita_not_supported)
    if (!staff || !ticket?.id || ticket.account === 'own') return { proceed: true }
    let check
    try {
      check = await apiFetch(`/credits/pickup-check/${ticket.id}/`)
    } catch (error) {
      console.error(error)
      return { proceed: true }
    }
    if (!(Number(check?.residual) > 0)) return { proceed: true }
    return new Promise((resolve) => {
      resolveRef.current = resolve
      setModal({ ticket, check })
    })
  }, [staff])

  const afterPickup = useCallback((ticket, response) => {
    if (staff) return
    const warned = (response?.warnings || []).some((warning) => warning?.code === 'open_balance')
    if (warned) setCallout({ number: ticket?.queue_number ?? ticket?.id })
  }, [staff])

  const answer = useCallback((proceed) => {
    resolveRef.current?.({ proceed })
    resolveRef.current = null
    setModal(null)
  }, [])

  const element = useMemo(() => {
    if (modal) {
      const { ticket, check } = modal
      return (
        <EuiConfirmModal
          title={t('credits.pickup.title', { number: ticket.queue_number ?? ticket.id })}
          onCancel={() => answer(false)}
          onConfirm={() => answer(true)}
          cancelButtonText={t('credits.cancel')}
          confirmButtonText={t('credits.pickup.confirm')}
          buttonColor="warning"
          data-test-subj="pickup-open-balance-modal"
        >
          <EuiText size="s">
            <p data-test-subj="pickup-open-balance-amount">{t('credits.pickup.residual', { amount: formatEuro(check.residual) })}</p>
            {Number(check.partita_amount) > 0 && (
              <p>
                {t(check.partita_estimated ? 'credits.pickup.partita_estimated' : 'credits.pickup.partita', { amount: formatEuro(check.partita_amount) })}
              </p>
            )}
            {Number(check.other_residual) > 0 && <p>{t('credits.pickup.other', { amount: formatEuro(check.other_residual) })}</p>}
            {Number(check.advances) > 0 && <p>{t('credits.pickup.advances', { amount: formatEuro(check.advances) })}</p>}
            <p>{t('credits.pickup.never_blocks')}</p>
          </EuiText>
        </EuiConfirmModal>
      )
    }
    if (callout) {
      return (
        <EuiCallOut
          color="warning"
          iconType="iInCircle"
          title={t('credits.pickup.tablet_callout', { number: callout.number })}
          onDismiss={() => setCallout(null)}
          data-test-subj="pickup-open-balance-callout"
        />
      )
    }
    return null
  }, [modal, callout, answer, t])

  return useMemo(() => ({ beforePickup, afterPickup, element }), [beforePickup, afterPickup, element])
}
