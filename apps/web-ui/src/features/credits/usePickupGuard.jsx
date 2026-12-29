import { useCallback, useMemo, useRef, useState } from 'react'
import { Alert, Stack, Text } from '@mantine/core'
import { IconInfoCircle } from '@tabler/icons-react'
import { useTranslation } from 'react-i18next'
import { can } from '../../capabilities'
import { apiFetch } from '../../lib/api'
import { formatEuro } from '../../lib/format'
import { ConfirmModal } from '../../ui'

// The pickup of a partita with an open balance; the queue asks it around every transition to
// "collected". ({ user }) -> { beforePickup(ticket), afterPickup(ticket, response), element }
//   beforePickup  -> Promise<{ proceed }>: the STAFF read what the pickup leaves open
//                 (GET /credits/pickup-check/{id}/) and, with a residual, confirm it with the amount
//                 (`pickup-open-balance-modal`). An open balance never blocks the pickup (owner's
//                 decision): proceed is false only when the operator cancels; a failed read lets it go.
//   afterPickup   with the set-status response, whose `warnings` carry `open_balance`: the others
//                 (the tablet) read "Saldo da regolare in ufficio" without any amount
//                 (`pickup-open-balance-callout`). Under `block_tablet` the server refuses the
//                 tablet's pickup (409 open_balance) and the card shows it.
//   element       the modal or the notice, rendered by the page (or null)
// The returned object is stable while nothing is shown.
export default function usePickupGuard({ user } = {}) {
  const { t } = useTranslation()
  const staff = can(user, 'credits.read')
  const [modal, setModal] = useState(null) // { ticket, check }
  const [callout, setCallout] = useState(null) // { number }
  const resolveRef = useRef(null)

  const beforePickup = useCallback(async (ticket) => {
    // an own partita has no customer and no credit (the check answers own_partita_not_supported)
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
        <ConfirmModal
          title={t('credits.pickup.title', { number: ticket.queue_number ?? ticket.id })}
          confirmLabel={t('credits.pickup.confirm')}
          cancelLabel={t('credits.cancel')}
          onConfirm={() => answer(true)}
          onClose={() => answer(false)}
          data-test-subj="pickup-open-balance-modal"
        >
          <Stack gap="xs">
            <Text size="sm" data-test-subj="pickup-open-balance-amount">{t('credits.pickup.residual', { amount: formatEuro(check.residual) })}</Text>
            {Number(check.partita_amount) > 0 && (
              <Text size="sm">
                {t(check.partita_estimated ? 'credits.pickup.partita_estimated' : 'credits.pickup.partita', { amount: formatEuro(check.partita_amount) })}
              </Text>
            )}
            {Number(check.other_residual) > 0 && <Text size="sm">{t('credits.pickup.other', { amount: formatEuro(check.other_residual) })}</Text>}
            {Number(check.advances) > 0 && <Text size="sm">{t('credits.pickup.advances', { amount: formatEuro(check.advances) })}</Text>}
            <Text size="sm" c="dimmed">{t('credits.pickup.never_blocks')}</Text>
          </Stack>
        </ConfirmModal>
      )
    }
    if (callout) {
      return (
        <Alert color="yellow" variant="light" icon={<IconInfoCircle size={18} />} withCloseButton closeButtonLabel={t('ui.close')} onClose={() => setCallout(null)}
          title={t('credits.pickup.tablet_callout', { number: callout.number })} data-test-subj="pickup-open-balance-callout" />
      )
    }
    return null
  }, [modal, callout, answer, t])

  return useMemo(() => ({ beforePickup, afterPickup, element }), [beforePickup, afterPickup, element])
}
