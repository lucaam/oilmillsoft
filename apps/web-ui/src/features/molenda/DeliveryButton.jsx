import { useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { EuiBadge, EuiButton, EuiFlexGroup, EuiFlexItem } from '@elastic/eui'
import { can } from '../../capabilities'
import useDialog from '../../hooks/useDialog'
import useLayoutMode, { TOUCH_TARGET } from '../../hooks/useLayoutMode'
import { apiFetch } from '../../lib/api'
import { formatEuro } from '../../lib/format'
import { useNotificationContext } from '../../notifications/NotificationProvider'
import { useOnlineOnly } from '../../offline/OnlineOnly'
import EInvoiceLink from '../einvoicing/EInvoiceLink'
import { codeText, invoicedCharges } from '../einvoicing/einvoicingApi'
import { kgText } from '../stock/stockFormat'
import DeliveryModal, { deliveryErrorText } from './DeliveryModal'

// Delivery of the oil and molenda (docs/specs/fase-2-funzioni-competitor.md F6,
// amministrazione-sian-pacchetti.md §4.5): `delivery-open` and its modal, or `delivery-badge`
// and `delivery-undo`, on the queue card. Owner: F6+ADM-2.
// Contract: { ticket, user, onChanged }; it decides its own visibility: the staff
// (can(user, 'delivery.record')) on a `completed` partita, or a `collected` one without a
// delivery; a `collected` one with its delivery shows the badge and "Annulla consegna" (a
// confirmation first, focus on "Annulla"). No undo is registered for a delivery, nor for its
// cancellation: they reverse the tank movements, never delete them (§4.5). It is a cell of the
// card's actions EuiFlexGrid: an EuiFlexItem, or null. Tablet, forklift and viewer: nothing.
// The undo reopens the charges: refused while an e-invoice bills them (409 charges_invoiced, wave
// G), the toast names the invoice's state and links to it (`delivery-undo-einvoice`).
export default function DeliveryButton({ ticket, user, onChanged }) {
  const { t } = useTranslation()
  const { addToast } = useNotificationContext()
  const { confirm, dialog } = useDialog()
  const { touch } = useLayoutMode()
  const offline = useOnlineOnly()
  const [open, setOpen] = useState(false)
  const [undoing, setUndoing] = useState(false)
  const undoingRef = useRef(false)
  if (!ticket?.id || !can(user, 'delivery.record') || !['completed', 'collected'].includes(ticket.status)) return null
  const number = ticket.queue_number ?? ticket.id
  const target = touch ? TOUCH_TARGET : undefined
  const settlement = ticket.status === 'collected' ? ticket.settlement : null

  const undo = async () => {
    if (undoingRef.current) return
    const ok = await confirm(t('molenda.undo_confirm', { number }), {
      title: t('molenda.undo_title', { number }),
      confirmText: t('molenda.undo'),
      cancelText: t('molenda.cancel'),
      danger: true,
    })
    if (!ok) return
    undoingRef.current = true
    setUndoing(true)
    try {
      const answer = await apiFetch(`/queue-tickets/${ticket.id}/delivery/undo/`, { method: 'POST' })
      // a partita collected before its delivery stays collected (no queue.delivery_undone)
      const key = answer?.status === 'collected' ? 'molenda.undone_collected' : 'molenda.undone'
      addToast({ title: t(key, { number }), color: 'success' })
      onChanged?.()
    } catch (failure) {
      // an e-invoice bills the partita's charges (409 charges_invoiced, wave G): its state, and
      // the link to it (delete the draft or reverse the invoice with a credit note first)
      const billed = invoicedCharges(failure)
      addToast(billed ? {
        title: codeText('charges_invoiced', { einvoice_status: billed.status }),
        text: billed.einvoiceId ? <EInvoiceLink id={billed.einvoiceId} data-test-subj="delivery-undo-einvoice">{t('einvoicing.link.open')}</EInvoiceLink> : undefined,
        color: 'danger',
      } : { title: deliveryErrorText(t, failure, 'molenda.undo_failed'), color: 'danger' })
    } finally {
      undoingRef.current = false
      setUndoing(false)
    }
  }

  if (settlement) {
    const paidInOil = settlement.payment_mode === 'oil'
    return (
      <EuiFlexItem grow={false}>
        {dialog}
        <EuiFlexGroup gutterSize="s" alignItems="center" responsive={false} wrap>
          <EuiFlexItem grow={false}>
            <EuiBadge
              color={paidInOil ? 'accent' : 'success'}
              iconType="check"
              data-test-subj="delivery-badge"
              title={t('molenda.badge_title', { returned: kgText(settlement.oil_returned_kg), cash: formatEuro(settlement.amount_due_cash) })}
            >
              {paidInOil ? t('molenda.badge_oil', { kg: kgText(settlement.molenda_kg) }) : t('molenda.badge_cash')}
            </EuiBadge>
          </EuiFlexItem>
          <EuiFlexItem grow={false}>
            <EuiButton
              size="s"
              color="warning"
              iconType="editorUndo"
              onClick={undo}
              isLoading={undoing}
              isDisabled={offline.disabled}
              title={offline.reason ?? undefined}
              css={target}
              aria-label={t('molenda.undo_aria', { number })}
              data-test-subj="delivery-undo"
            >
              {t('molenda.undo')}
            </EuiButton>
          </EuiFlexItem>
        </EuiFlexGroup>
      </EuiFlexItem>
    )
  }

  return (
    <EuiFlexItem grow={false}>
      <EuiButton
        size="s"
        iconType="exportAction"
        onClick={() => setOpen(true)}
        isDisabled={offline.disabled}
        title={offline.reason ?? undefined}
        css={target}
        aria-label={t('molenda.open_aria', { number })}
        data-test-subj="delivery-open"
      >
        {t('molenda.open')}
      </EuiButton>
      {open && <DeliveryModal ticket={ticket} onClose={() => setOpen(false)} onDelivered={() => onChanged?.()} />}
    </EuiFlexItem>
  )
}
