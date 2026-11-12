import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { EuiButtonIcon, EuiFlexGroup, EuiFlexItem, EuiToolTip } from '@elastic/eui'
import { apiFetch, describeError } from '../../lib/api'
import useDialog from '../../hooks/useDialog'
import { useNotificationContext } from '../../notifications/NotificationProvider'
import { can } from '../../capabilities'

// "Oil ready" email and SMS to the customer of a completed or collected partita, on the queue
// card (docs/specs/fase-2-funzioni-competitor.md F8 and §5.5). Owner: WP-AVV.
// Contract: { ticket, user }; it decides its own visibility. WP-AVV adds templates, consent
// and the last outcome, keeping `queue-notify-email` and `queue-notify-sms`.
// Today (WP0): the QueuePage buttons as they were, moved here unchanged. Manual only: someone
// presses the button; the backend reports a channel that is not configured.
export default function NotifyActions({ ticket, user }) {
  const { t } = useTranslation()
  const { confirm, dialog } = useDialog()
  const { addToast } = useNotificationContext()
  const [busy, setBusy] = useState(false)

  // the office's (the backend refuses the tablet)
  if (!can(user, 'queue.notify_customer') || !['completed', 'collected'].includes(ticket?.status)) return null

  const notifyCustomer = async (channel) => {
    const name = ticket.customer?.full_name || ticket.customer?.customer_number || ''
    if (!(await confirm(t(`queue.notify_confirm_${channel}`, { name }), { title: t('queue.notify_title'), confirmText: t('queue.notify_send') }))) return
    setBusy(true)
    try {
      const data = await apiFetch('/notifications/customer/', { method: 'POST', body: { ticket_id: ticket.id, channels: [channel] } })
      const outcome = data?.results?.[channel]
      if (outcome?.ok) addToast({ title: t(`queue.notify_sent_${channel}`, { name }), color: 'success' })
      else addToast({ title: t('queue.notify_failed'), text: outcome?.detail || '', color: 'danger' })
    } catch (err) {
      addToast({ title: describeError(err, t('queue.notify_failed')), color: 'danger' })
    } finally {
      setBusy(false)
    }
  }

  const hasEmail = Boolean(ticket.customer?.email)
  const hasMobile = Boolean(ticket.customer?.mobile)
  return (
    <>
      {dialog}
      <EuiFlexGroup gutterSize="s" responsive={false}>
        <EuiFlexItem grow={false}>
          <EuiToolTip content={hasEmail ? t('queue.notify_email') : t('queue.notify_no_email')}>
            <EuiButtonIcon display="base" size="s" iconType="email" aria-label={t('queue.notify_email')} isDisabled={!hasEmail || busy} isLoading={busy} onClick={() => notifyCustomer('email')} data-test-subj="queue-notify-email" />
          </EuiToolTip>
        </EuiFlexItem>
        <EuiFlexItem grow={false}>
          <EuiToolTip content={hasMobile ? t('queue.notify_sms') : t('queue.notify_no_mobile')}>
            <EuiButtonIcon display="base" size="s" iconType="mobile" aria-label={t('queue.notify_sms')} isDisabled={!hasMobile || busy} isLoading={busy} onClick={() => notifyCustomer('sms')} data-test-subj="queue-notify-sms" />
          </EuiToolTip>
        </EuiFlexItem>
      </EuiFlexGroup>
    </>
  )
}
