import { useCallback, useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { EuiBadge, EuiButtonIcon, EuiFlexGroup, EuiFlexItem, EuiToolTip } from '@elastic/eui'
import { NetworkError, apiFetch, describeError, onDataChanged } from '../../lib/api'
import { uuidv4 } from '../../offline/ids'
import useDialog from '../../hooks/useDialog'
import { useNotificationContext } from '../../notifications/NotificationProvider'
import { can } from '../../capabilities'
import { CHANNELS, NOTICES_CHANGED_EVENT, latestByChannel, latestNotice, reasonKey, statusColor } from './noticeText'

const READY = ['completed', 'collected']
const POLL_MS = 3000 // while a notice is still queued (the websocket event may be missed)
const POLL_LIMIT_MS = 120_000 // then the websocket and the resync only (the server expires it)
const ICONS = { email: 'email', sms: 'mobile' }

// "Oil ready" email and SMS to the customer of a completed or collected partita, on the queue
// card (docs/specs/fase-2-funzioni-competitor.md F8 and §5.5). Owner: WP-AVV.
// Contract: { ticket, user }; it decides its own visibility (STAFF, completed or collected).
// The text comes from the templates; the server checks template, consent, contact and channel
// (GET /customer-notifications/?ticket_id= gives the reason a channel cannot be used, shown in
// the tooltip of the disabled button) and queues the send: the badge `notice-status` shows the
// latest outcome, "sending" until the worker reports it. The POST carries an Idempotency-Key, so
// a retry never sends twice.
export default function NotifyActions({ ticket, user }) {
  const visible = can(user, 'queue.notify_customer') && READY.includes(ticket?.status) && Boolean(ticket?.id)
  return visible ? <NoticeButtons ticket={ticket} /> : null
}

function NoticeButtons({ ticket }) {
  const { t, i18n } = useTranslation()
  const { confirm, dialog } = useDialog()
  const { addToast } = useNotificationContext()
  const [state, setState] = useState(null) // { results, availability }
  const [busy, setBusy] = useState(null) // the channel being sent
  const mounted = useRef(true)
  // the Idempotency-Key of a press, per channel, kept until a definitive answer: pressing again
  // after an uncertain outcome (timeout, network) replays it instead of sending twice
  const keys = useRef({})
  const ticketId = ticket.id
  const customerId = ticket.customer?.id

  const load = useCallback(async () => {
    try {
      const data = await apiFetch(`/customer-notifications/?ticket_id=${ticketId}`)
      // the "oil ready" notices only: a payment reminder of the partita (WP-NOT) is no oil news
      const results = (data?.results ?? []).filter((item) => (item?.event ?? 'oil_ready') === 'oil_ready')
      if (mounted.current) setState({ ...data, results })
    } catch {
      if (mounted.current) setState((previous) => previous ?? { results: [], availability: null })
    }
  }, [ticketId])

  useEffect(() => {
    mounted.current = true
    load()
    return () => { mounted.current = false }
  }, [load, ticket.status, ticket.customer?.version])

  const latest = latestNotice(state?.results)
  const pending = latest?.status === 'queued'

  const pendingRef = useRef(false)
  pendingRef.current = pending

  // outcomes (while one is queued) and consent changes from the websocket; a gap (resync); a
  // bulk send from this tab
  useEffect(() => {
    const stop = onDataChanged(['customer_notification.', 'customer.'], (detail) => {
      const event = detail?.event || ''
      if (event === 'resync') load()
      else if (event.startsWith('customer_notification.')) { if (pendingRef.current) load() }
      else if (detail?.id === customerId) load()
    })
    window.addEventListener(NOTICES_CHANGED_EVENT, load)
    return () => {
      stop()
      window.removeEventListener(NOTICES_CHANGED_EVENT, load)
    }
  }, [load, customerId])

  useEffect(() => {
    if (!pending) return undefined
    const startedAt = Date.now()
    const timer = setInterval(() => {
      if (Date.now() - startedAt > POLL_LIMIT_MS) clearInterval(timer)
      else load()
    }, POLL_MS)
    return () => clearInterval(timer)
  }, [pending, load])

  const reasonText = (code) => {
    const key = reasonKey(code, (candidate) => i18n.exists(candidate))
    return key ? t(key, { code }) : ''
  }

  const send = async (channel) => {
    const name = ticket.customer?.full_name || ticket.customer?.customer_number || ''
    if (!(await confirm(t(`notices.confirm_${channel}`, { name }), { title: t('notices.confirm_title'), confirmText: t('notices.send') }))) return
    setBusy(channel)
    keys.current[channel] = keys.current[channel] || uuidv4()
    try {
      const data = await apiFetch('/notifications/customer/', {
        method: 'POST',
        body: { ticket_id: ticket.id, channels: [channel] },
        idempotencyKey: keys.current[channel],
      })
      delete keys.current[channel]
      const outcome = data?.results?.[channel]
      if (outcome?.ok) addToast({ title: t(`notices.queued_${channel}`, { name }), color: 'primary' })
      else addToast({ title: t('notices.not_sent'), text: reasonText(outcome?.code), color: 'warning' })
    } catch (err) {
      if (err instanceof NetworkError) {
        // it may have been accepted: the state below tells; the key stays for another press
        addToast({ title: t('notices.uncertain'), text: describeError(err, t('notices.not_sent')), color: 'warning' })
      } else {
        delete keys.current[channel]
        addToast({ title: describeError(err, t('notices.not_sent')), color: 'danger' })
      }
    } finally {
      if (mounted.current) setBusy(null)
      load()
    }
  }

  const loading = state === null
  const lastOf = latestByChannel(state?.results)
  return (
    <>
      {dialog}
      <EuiFlexGroup gutterSize="s" responsive={false} alignItems="center" wrap>
        {CHANNELS.map((channel) => {
          const available = state?.availability?.[channel]
          const sending = lastOf[channel]?.status === 'queued' // one at a time per channel
          // without the availability (a failed read) the server still decides on send
          const disabled = loading || busy !== null || sending || (available ? !available.ok : false)
          const tip = available && !available.ok ? reasonText(available.reason) : sending ? t('notices.sending_now') : t(`notices.notify_${channel}`)
          return (
            <EuiFlexItem grow={false} key={channel}>
              <EuiToolTip content={tip} data-test-subj={`notice-tooltip-${channel}`}>
                <EuiButtonIcon
                  display="base"
                  size="s"
                  iconType={ICONS[channel]}
                  aria-label={available && !available.ok ? `${t(`notices.notify_${channel}`)}: ${tip}` : t(`notices.notify_${channel}`)}
                  isDisabled={disabled}
                  isLoading={busy === channel}
                  onClick={() => send(channel)}
                  data-test-subj={`queue-notify-${channel}`}
                  data-reason={available && !available.ok ? available.reason : undefined}
                />
              </EuiToolTip>
            </EuiFlexItem>
          )
        })}
        {latest && (
          <EuiFlexItem grow={false}>
            <EuiToolTip content={latest.error_code ? reasonText(latest.error_code) : t(`notices.status.${latest.status}`)}>
              <EuiBadge
                color={statusColor(latest.status)}
                iconType={pending ? 'clock' : undefined}
                data-test-subj="notice-status"
                data-status={latest.status}
                data-channel={latest.channel}
              >
                {t(`notices.channel.${latest.channel}`)}: {t(`notices.status.${latest.status}`)}
              </EuiBadge>
            </EuiToolTip>
          </EuiFlexItem>
        )}
      </EuiFlexGroup>
    </>
  )
}
