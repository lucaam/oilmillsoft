import { useCallback, useEffect, useEffectEvent, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { ActionIcon, Box, Group, Text, Tooltip } from '@mantine/core'
import { IconClock, IconDeviceMobile, IconMail } from '@tabler/icons-react'
import { NetworkError, apiFetch, describeError, onDataChanged } from '../../lib/api'
import { uuidv4 } from '../../offline/ids'
import { can } from '../../capabilities'
import { ConfirmModal, StatusBadge, notify } from '../../ui'
import { CHANNELS, NOTICES_CHANGED_EVENT, latestByChannel, latestNotice, reasonKey, statusColor } from './noticeText'

const READY = ['completed', 'collected']
const POLL_MS = 3000 // while a notice is still queued (the websocket event may be missed)
const POLL_LIMIT_MS = 120_000 // then the websocket and the resync only (the server expires it)
const ICONS = { email: IconMail, sms: IconDeviceMobile }

// "Oil ready" email and SMS to the customer of a completed or collected partita, on the queue
// card. Contract: { ticket, user }; it decides its own visibility (STAFF, completed or collected).
// The server checks template, consent, contact and channel (GET /customer-notifications/?ticket_id=
// gives the reason a channel cannot be used, shown in the tooltip of the disabled button) and
// queues the send: `notice-status` shows the latest outcome, "sending" until the worker reports
// it. The POST carries an Idempotency-Key, so a retry never sends twice.
export default function NotifyActions({ ticket, user }) {
  const visible = can(user, 'queue.notify_customer') && READY.includes(ticket?.status) && Boolean(ticket?.id)
  return visible ? <NoticeButtons ticket={ticket} /> : null
}

function NoticeButtons({ ticket }) {
  const { t, i18n } = useTranslation()
  const [state, setState] = useState(null) // { results, availability }
  const [busy, setBusy] = useState(null) // the channel being sent
  const [confirming, setConfirming] = useState(null) // the channel asked for
  const mounted = useRef(true)
  // the Idempotency-Key of a press, per channel, kept until a definitive answer: pressing again
  // after an uncertain outcome (timeout, network) replays it instead of sending twice
  const keys = useRef({})
  const ticketId = ticket.id
  const customerId = ticket.customer?.id
  const name = ticket.customer?.full_name || ticket.customer?.customer_number || ''

  const load = useCallback(async () => {
    try {
      const data = await apiFetch(`/customer-notifications/?ticket_id=${ticketId}`)
      // the "oil ready" notices only: a payment reminder of the partita is no oil news
      const results = (data?.results ?? []).filter((item) => (item?.event ?? 'oil_ready') === 'oil_ready')
      if (mounted.current) setState({ ...data, results })
    } catch {
      // without the availability the buttons stay usable: the server decides on send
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

  // an outcome matters while a notice is queued (the latest state, not the subscription's)
  const loadIfPending = useEffectEvent(() => {
    if (pending) load()
  })

  // outcomes (while one is queued) and consent changes from the websocket; a gap (resync); a
  // bulk send from this tab
  useEffect(() => {
    const stop = onDataChanged(['customer_notification.', 'customer.'], (detail) => {
      const event = detail?.event || ''
      if (event === 'resync') load()
      else if (event.startsWith('customer_notification.')) loadIfPending()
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
    setConfirming(null)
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
      if (outcome?.ok) notify.info(t(`notices.queued_${channel}`, { name }))
      else notify.warning(t('notices.not_sent'), reasonText(outcome?.code))
    } catch (err) {
      if (err instanceof NetworkError) {
        // it may have been accepted: the state below tells; the key stays for another press
        notify.warning(t('notices.uncertain'), describeError(err, t('notices.not_sent')))
      } else {
        delete keys.current[channel]
        notify.error(err, t('notices.not_sent'))
      }
    } finally {
      if (mounted.current) setBusy(null)
      load()
    }
  }

  const loading = state === null
  const lastOf = latestByChannel(state?.results)
  // why a notice did not go: on screen, not only in the tooltip (touch and keyboard have no hover)
  const reason = latest && ['failed', 'skipped'].includes(latest.status) && latest.error_code ? reasonText(latest.error_code) : ''
  return (
    <>
      <Group gap="xs" wrap="wrap">
        {CHANNELS.map((channel) => {
          const available = state?.availability?.[channel]
          const sending = lastOf[channel]?.status === 'queued' // one at a time per channel
          const disabled = loading || busy !== null || sending || (available ? !available.ok : false)
          const tip = available && !available.ok ? reasonText(available.reason) : sending ? t('notices.sending_now') : t(`notices.notify_${channel}`)
          const Icon = ICONS[channel]
          return (
            <Tooltip key={channel} label={tip} data-test-subj={`notice-tooltip-${channel}`}>
              {/* a span takes the hover: a disabled button gets none, and its reason is the point */}
              <span>
                <ActionIcon
                  variant="default"
                  aria-label={available && !available.ok ? `${t(`notices.notify_${channel}`)}: ${tip}` : t(`notices.notify_${channel}`)}
                  disabled={disabled}
                  loading={busy === channel}
                  onClick={() => setConfirming(channel)}
                  data-test-subj={`queue-notify-${channel}`}
                  data-reason={available && !available.ok ? available.reason : undefined}
                >
                  <Icon size={18} />
                </ActionIcon>
              </span>
            </Tooltip>
          )
        })}
        {latest && (
          <Tooltip label={latest.error_code ? reasonText(latest.error_code) : t(`notices.status.${latest.status}`)}>
            {/* one subject per partita: a list of ready partite has a notice-status each; focusable,
                so the keyboard opens the tooltip too */}
            <Box component="span" tabIndex={0} data-test-subj={`notice-status-${ticketId}`}>
              <StatusBadge
                tone={statusColor(latest.status)}
                leftSection={pending ? <IconClock size={12} /> : null}
                data-test-subj="notice-status"
                data-status={latest.status}
                data-channel={latest.channel}
              >
                {t(`notices.channel.${latest.channel}`)}: {t(`notices.status.${latest.status}`)}
              </StatusBadge>
            </Box>
          </Tooltip>
        )}
        {reason && <Text size="xs" c="dimmed" data-test-subj={`notice-reason-${ticketId}`}>{reason}</Text>}
      </Group>
      {confirming && (
        <ConfirmModal
          title={t('notices.confirm_title')}
          confirmLabel={t('notices.send')}
          onConfirm={() => send(confirming)}
          onClose={() => setConfirming(null)}
        >
          {t(`notices.confirm_${confirming}`, { name })}
        </ConfirmModal>
      )}
    </>
  )
}
