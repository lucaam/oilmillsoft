import { useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Button, Group } from '@mantine/core'
import { IconArrowBackUp, IconCheck, IconPackageExport } from '@tabler/icons-react'
import { can } from '../../capabilities'
import { apiFetch } from '../../lib/api'
import { formatDate, formatEuro } from '../../lib/format'
import { useNotificationContext } from '../../notifications/NotificationProvider'
import { useOnlineOnly } from '../../offline/OnlineOnly'
import { ConfirmModal, StatusBadge } from '../../ui'
import EInvoiceLink from '../einvoicing/EInvoiceLink'
import { codeText, invoicedCharges } from '../einvoicing/einvoicingApi'
import { kgText } from '../stock/stockFormat'
import DeliveryModal, { deliveryErrorText } from './DeliveryModal'

// What the undo does with the charges, as the server decides it: it reopens those the delivery
// closed (charges_closed_by_delivery) while they are still closed (charges_closed_at); without the
// field the text promises nothing. A partita picked up before its delivery stays collected
// (status_after_undo), else it is "pronta" again.
function undoConfirmKey(ticket, settlement) {
  const closedHere = settlement.charges_closed_by_delivery
  let key = 'molenda.undo_confirm'
  if (typeof closedHere === 'boolean') {
    if (!ticket.charges_closed_at) key = 'molenda.undo_confirm_open'
    else key = closedHere ? 'molenda.undo_confirm_reopen' : 'molenda.undo_confirm_keep'
  }
  return settlement.status_after_undo === 'collected' ? `${key}_collected` : key
}

// The charges after the undo, from its answer (charges_reopened): reopened, or still closed when
// they were closed before the delivery. Closed by the delivery and not reopened, they were already
// open (reopened since, on a ticket older than the server's): nothing to say. Where the answer says
// whether they are closed now (charges_closed), that wins over this device's ticket.
function undoneChargesKey(ticket, settlement, answer) {
  if (answer?.charges_reopened === true) return 'molenda.undone_charges_reopened'
  if (answer?.charges_reopened !== false) return null
  const closedNow = typeof answer.charges_closed === 'boolean' ? answer.charges_closed : Boolean(ticket.charges_closed_at)
  return settlement?.charges_closed_by_delivery === false && closedNow ? 'molenda.undone_charges_kept' : null
}

// What refuses an undo, named: the payments allocated to the delivery's credit (an advance is
// allocated at the delivery), the DDT that carries the withdrawal (its number read from the DDT),
// else the refusal's own text.
async function undoRefusalText(t, failure) {
  if (failure?.code === 'credit_has_payments') {
    return t('molenda.undo_refused.credit_has_payments', { amount: formatEuro(failure.data?.allocated) })
  }
  if (failure?.code === 'movement_in_ddt' && failure.data?.note_id) {
    try {
      const note = await apiFetch(`/delivery-notes/${failure.data.note_id}/`)
      return t('molenda.undo_refused.movement_in_ddt', { ddt: note.label, date: formatDate(note.issued_on) })
    } catch {
      // without the DDT's number the refusal still says to void the DDT first
    }
  }
  return deliveryErrorText(t, failure, 'molenda.undo_failed')
}

// The delivery of the oil and the molenda on a queue card, for the staff: "Consegna" on a
// completed partita (or a collected one without a delivery); on a collected one with its
// delivery, its badge and "Annulla consegna" (a confirmation first). No undo is registered: the
// delivery and its cancellation reverse the tank movements, never delete them. The cancellation
// reopens the charges: refused while an e-invoice bills them (409 charges_invoiced), and the
// toast links to that invoice.
export default function DeliveryButton({ ticket, user, onChanged }) {
  const { t } = useTranslation()
  const { addToast } = useNotificationContext()
  const offline = useOnlineOnly()
  const [open, setOpen] = useState(false)
  const [confirming, setConfirming] = useState(false)
  const [undoing, setUndoing] = useState(false)
  const undoingRef = useRef(false)
  if (!ticket?.id || !can(user, 'delivery.record') || !['completed', 'collected'].includes(ticket.status)) return null
  const number = ticket.queue_number ?? ticket.id
  const settlement = ticket.status === 'collected' ? ticket.settlement : null

  const undo = async () => {
    if (undoingRef.current) return
    undoingRef.current = true
    setUndoing(true)
    try {
      const answer = await apiFetch(`/queue-tickets/${ticket.id}/delivery/undo/`, { method: 'POST' })
      // a partita collected before its delivery stays collected
      const key = answer?.status === 'collected' ? 'molenda.undone_collected' : 'molenda.undone'
      const charges = undoneChargesKey(ticket, settlement, answer)
      addToast({ title: t(key, { number }), text: charges ? t(charges) : undefined, color: 'success' })
      onChanged?.()
    } catch (failure) {
      // an e-invoice bills the partita's charges: its state, and the link to it (delete the draft
      // or reverse the invoice with a credit note first)
      const billed = invoicedCharges(failure)
      addToast(billed ? {
        title: codeText('charges_invoiced', { einvoice_status: billed.status }),
        text: billed.einvoiceId ? <EInvoiceLink id={billed.einvoiceId} data-test-subj="delivery-undo-einvoice">{t('einvoicing.link.open')}</EInvoiceLink> : undefined,
        color: 'danger',
      } : { title: await undoRefusalText(t, failure), color: 'danger' })
    } finally {
      undoingRef.current = false
      setUndoing(false)
    }
  }

  if (settlement) {
    const paidInOil = settlement.payment_mode === 'oil'
    return (
      <Group gap="xs" align="center" wrap="wrap">
        <StatusBadge
          tone={paidInOil ? 'secondary' : 'success'}
          leftSection={<IconCheck size={12} />}
          title={t('molenda.badge_title', { returned: kgText(settlement.oil_returned_kg), cash: formatEuro(settlement.amount_due_cash) })}
          data-test-subj="delivery-badge"
        >
          {paidInOil ? t('molenda.badge_oil', { kg: kgText(settlement.molenda_kg) }) : t('molenda.badge_cash')}
        </StatusBadge>
        <Button
          variant="light"
          color="yellow"
          leftSection={<IconArrowBackUp size={16} />}
          onClick={() => setConfirming(true)}
          loading={undoing}
          disabled={offline.disabled}
          title={offline.reason ?? undefined}
          aria-label={t('molenda.undo_aria', { number })}
          data-test-subj="delivery-undo"
        >
          {t('molenda.undo')}
        </Button>
        {confirming && (
          <ConfirmModal
            title={t('molenda.undo_title', { number })}
            confirmLabel={t('molenda.undo')}
            cancelLabel={t('molenda.cancel')}
            danger
            onConfirm={() => {
              setConfirming(false)
              undo()
            }}
            onClose={() => setConfirming(false)}
          >
            {t(undoConfirmKey(ticket, settlement), { number })}
          </ConfirmModal>
        )}
      </Group>
    )
  }

  return (
    <>
      <Button
        variant="default"
        leftSection={<IconPackageExport size={16} />}
        onClick={() => setOpen(true)}
        disabled={offline.disabled}
        title={offline.reason ?? undefined}
        aria-label={t('molenda.open_aria', { number })}
        data-test-subj="delivery-open"
      >
        {t('molenda.open')}
      </Button>
      {open && <DeliveryModal ticket={ticket} onClose={() => setOpen(false)} onDelivered={() => onChanged?.()} />}
    </>
  )
}
