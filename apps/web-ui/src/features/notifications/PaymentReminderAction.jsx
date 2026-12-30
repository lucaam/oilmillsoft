import { useCallback, useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Button, Checkbox, Group, List, Loader, Modal, NativeSelect, Paper, Stack, Text, Title } from '@mantine/core'
import { IconMail } from '@tabler/icons-react'
import { ApiError, NetworkError, apiFetch, describeError } from '../../lib/api'
import { formatDateTime, formatEuro } from '../../lib/format'
import { uuidv4 } from '../../offline/ids'
import OnlineOnly from '../../offline/OnlineOnly'
import { can } from '../../capabilities'
import { ErrorAlert, Notice } from '../../ui'
import { CHANNELS, reasonKey, reasonsList } from './noticeText'

// the 409 of POST /credits/remind/: every credit refused for this same reason (the customer's
// objection to the reminders, or advances that already cover the debt, among them)
const REFUSALS = Object.freeze(['no_open_credit', 'reminder_too_soon', 'recent_payment', 'reminders_opt_out', 'advances_cover_the_debt'])

// A reminder of open credits to the customer: `reminder-open` (one credit) or `reminder-bulk`
// (the selected ones), the modal with the channels, the preview with the last payment (POST
// /credits/remind/preview/), the send (POST /credits/remind/) and the outcomes by reason.
// Contract: { credits, user, onSent, bulk? }
//   credits  the credits to remind: [{ id, customer_id, residual, ... }] of the credits API
//   onSent   after the server answered (202, or 409 when every credit was refused)
//   bulk     true for the toolbar of the selected credits (disabled with no selection); without
//            it, credits of more than one customer mean bulk: the open credits of one customer (its
//            row, its account) are one summary
// A button (and its modal), or null: it decides its own visibility (can(user, 'credits.remind')).
// Online only; no undo: a message cannot be unsent. The server sends one message per customer,
// about the most overdue credit, to the customer's own contact, with a neutral subject; it
// refuses a credit reminded in the last days or with a payment of the last 24 hours.
export default function PaymentReminderAction({ credits, user, onSent, bulk }) {
  if (!can(user, 'credits.remind')) return null
  const list = (Array.isArray(credits) ? credits : []).filter((credit) => Number.isInteger(credit?.id))
  const customers = new Set(list.map((credit) => credit.customer_id ?? `credit-${credit.id}`))
  const isBulk = typeof bulk === 'boolean' ? bulk : customers.size > 1
  if (!isBulk && list.length === 0) return null
  return <Reminder credits={list} bulk={isBulk} onSent={onSent} />
}

function Reminder({ credits, bulk, onSent }) {
  const { t } = useTranslation()
  const [open, setOpen] = useState(false)
  const label = bulk ? t('notices.reminder_bulk', { count: credits.length }) : t('notices.reminder_open')
  return (
    <>
      {bulk ? (
        <OnlineOnly>
          <Button variant="default" leftSection={<IconMail size={16} />} onClick={() => setOpen(true)} disabled={credits.length === 0} data-test-subj="reminder-bulk">
            {label}
          </Button>
        </OnlineOnly>
      ) : (
        <OnlineOnly showReason={false}>
          <Button variant="subtle" size="compact-sm" leftSection={<IconMail size={14} />} onClick={() => setOpen(true)} data-test-subj="reminder-open">
            {label}
          </Button>
        </OnlineOnly>
      )}
      {open && <ReminderModal credits={credits} bulk={bulk} onClose={() => setOpen(false)} onSent={onSent} />}
    </>
  )
}

function ReminderModal({ credits, bulk, onClose, onSent }) {
  const { t, i18n } = useTranslation()
  const [channels, setChannels] = useState({ email: true, sms: false })
  const [previewChannel, setPreviewChannel] = useState('email')
  const [preview, setPreview] = useState({ state: 'idle' }) // { state: idle|loading|ok|error, data, error }
  const [sending, setSending] = useState(false)
  const [outcome, setOutcome] = useState(null) // { summary, code? } of the answer
  const [failure, setFailure] = useState('')
  const mounted = useRef(true)
  // kept until a definitive answer: pressing again after an uncertain outcome replays it
  const key = useRef(null)

  const selected = CHANNELS.filter((channel) => channels[channel])
  const shownChannel = selected.includes(previewChannel) ? previewChannel : selected[0]
  const first = credits[0]

  useEffect(() => {
    mounted.current = true
    return () => { mounted.current = false }
  }, [])

  const loadPreview = useCallback(async (creditId, channel) => {
    setPreview({ state: 'loading' })
    try {
      const data = await apiFetch('/credits/remind/preview/', { method: 'POST', body: { credit_id: creditId, channel } })
      if (mounted.current) setPreview({ state: 'ok', data })
    } catch (err) {
      if (mounted.current) setPreview({ state: 'error', code: err?.code ?? null, error: describeError(err, t('notices.reminder_preview_failed')) })
    }
  }, [t])

  useEffect(() => {
    if (!first?.id || !shownChannel) {
      setPreview({ state: 'idle' })
      return
    }
    loadPreview(first.id, shownChannel)
  }, [first?.id, shownChannel, loadPreview])

  const reasonText = (code) => {
    const found = reasonKey(code, (candidate) => i18n.exists(candidate))
    return found ? t(found, { code }) : code
  }

  const send = async () => {
    setSending(true)
    setFailure('')
    key.current = key.current || uuidv4()
    try {
      const data = await apiFetch('/credits/remind/', {
        method: 'POST',
        body: { credit_ids: credits.map((credit) => credit.id), channels: selected },
        idempotencyKey: key.current,
      })
      key.current = null
      if (mounted.current) setOutcome({ summary: data?.summary ?? null })
      onSent?.()
    } catch (err) {
      if (err instanceof ApiError && err.status === 409 && REFUSALS.includes(err.code)) {
        // every credit refused for the same reason: the outcome, not an error of the request.
        // Rebuilt from the code: a replayed answer (Idempotency-Key) keeps only detail and code.
        key.current = null
        const summary = { credits: credits.length, reminded: 0, refused: credits.length, queued: 0, skipped: 0, by_reason: { [err.code]: credits.length } }
        if (mounted.current) setOutcome({ summary, code: err.code })
        onSent?.()
      } else if (err instanceof NetworkError) {
        // it may have been accepted: the key stays, a second press replays it
        if (mounted.current) setFailure(describeError(err, t('notices.reminder_uncertain')))
      } else {
        key.current = null
        if (mounted.current) setFailure(describeError(err, t('notices.reminder_failed')))
      }
    } finally {
      if (mounted.current) setSending(false)
    }
  }

  const summary = outcome?.summary
  const queued = summary?.queued ?? 0
  const notSent = (summary?.refused ?? 0) + (summary?.skipped ?? 0)
  const resultState = !summary ? null : queued === 0 ? 'none' : notSent > 0 ? 'partial' : 'sent'
  const reasons = reasonsList(summary?.by_reason)
  const reasonItems = reasons.length > 0 && (
    <List size="sm">
      {reasons.map(({ code, count }) => (
        <List.Item key={code} data-test-subj={`reminder-result-${code}`}>{reasonText(code)}: {count}</List.Item>
      ))}
    </List>
  )

  return (
    <Modal
      opened
      onClose={onClose}
      size="lg"
      title={bulk ? t('notices.reminder_bulk_title', { count: credits.length }) : t('notices.reminder_title')}
      attributes={{ content: { 'data-test-subj': 'reminder-modal' } }}
    >
      <Stack gap="md">
        <Text size="sm" c="dimmed">{bulk ? t('notices.reminder_bulk_intro') : t('notices.reminder_intro')}</Text>
        <Checkbox.Group
          label={t('notices.reminder_channels')}
          value={selected}
          onChange={(values) => setChannels(Object.fromEntries(CHANNELS.map((channel) => [channel, values.includes(channel)])))}
          error={selected.length === 0 ? t('notices.reminder_no_channel') : null}
          data-test-subj="reminder-channels"
        >
          <Group gap="lg" mt="xs">
            {CHANNELS.map((channel) => (
              <Checkbox
                key={channel}
                value={channel}
                label={t(`notices.channel.${channel}`)}
                disabled={Boolean(summary) || sending}
                data-test-subj={`reminder-channel-${channel}`}
              />
            ))}
          </Group>
        </Checkbox.Group>
        {selected.length > 1 && (
          <NativeSelect
            label={t('notices.reminder_preview_channel')}
            data={selected.map((channel) => ({ value: channel, label: t(`notices.channel.${channel}`) }))}
            value={shownChannel}
            onChange={(event) => setPreviewChannel(event.currentTarget.value)}
            data-test-subj="reminder-preview-channel"
          />
        )}
        <Preview preview={preview} channel={shownChannel} reasonText={reasonText} />
        <ErrorAlert error={failure} data-test-subj="reminder-error" />
        {resultState === 'none' && (
          <ErrorAlert error={t('notices.reminder_results_none')} data-test-subj="reminder-results" data-state={resultState}>
            {reasonItems}
          </ErrorAlert>
        )}
        {(resultState === 'partial' || resultState === 'sent') && (
          <Notice
            tone={resultState === 'sent' ? 'success' : 'warning'}
            title={t('notices.reminder_results_sent', { queued, count: summary.credits })}
            data-test-subj="reminder-results"
            data-state={resultState}
          >
            {reasonItems}
          </Notice>
        )}
        <Group justify="flex-end" gap="sm">
          <Button variant="default" onClick={onClose} data-test-subj="reminder-cancel">
            {summary ? t('notices.reminder_close') : t('notices.reminder_cancel')}
          </Button>
          {!summary && (
            <OnlineOnly>
              <Button
                variant="filled"
                leftSection={<IconMail size={16} />}
                onClick={send}
                loading={sending}
                disabled={selected.length === 0 || credits.length === 0}
                data-test-subj="reminder-send"
              >
                {t('notices.reminder_send')}
              </Button>
            </OnlineOnly>
          )}
        </Group>
      </Stack>
    </Modal>
  )
}

// The text that would leave now, the last payment recorded (exactness: payments are recorded by
// hand, often late) and what would stop or skip the send.
function Preview({ preview, channel, reasonText }) {
  const { t } = useTranslation()
  if (!channel || preview.state === 'idle') return null
  if (preview.state === 'loading') {
    return (
      <Paper withBorder p="md" data-test-subj="reminder-preview" data-state="loading">
        <Loader size="sm" />
      </Paper>
    )
  }
  if (preview.state === 'error') {
    return (
      <ErrorAlert
        title={t('notices.reminder_preview_failed')}
        error={preview.code && preview.code !== 'not_found' ? reasonText(preview.code) : preview.error}
        data-test-subj="reminder-preview"
        data-state="error"
        data-code={preview.code || undefined}
      />
    )
  }
  const data = preview.data || {}
  const payment = data.last_payment
  const warnings = Array.isArray(data.warnings) ? data.warnings : []
  return (
    <>
      <Paper withBorder p="md" data-test-subj="reminder-preview" data-state="ok" data-channel={data.channel}>
        <Stack gap="xs">
          <Title order={4} size="h6">{t('notices.reminder_preview')}</Title>
          {data.subject && <Text size="sm" fw={600} data-test-subj="reminder-preview-subject">{data.subject}</Text>}
          <Text size="sm" style={{ whiteSpace: 'pre-wrap' }} data-test-subj="reminder-preview-body">{data.body}</Text>
          <Text size="xs" c="dimmed" data-test-subj="reminder-last-payment">
            {payment
              ? t('notices.reminder_last_payment', { when: formatDateTime(data.last_payment_at), amount: formatEuro(payment.amount) })
              : t('notices.reminder_no_payment')}
          </Text>
        </Stack>
      </Paper>
      {warnings.length > 0 && (
        <Notice tone="warning" title={t('notices.reminder_warning_title')} data-test-subj="reminder-preview-warnings">
          <List size="sm">
            {warnings.map((warning) => (
              <List.Item key={warning.code} data-test-subj={`reminder-preview-warning-${warning.code}`}>
                {warning.code === 'sms_too_long' ? t('notices.reminder_sms_too_long', { length: warning.length }) : reasonText(warning.code)}
              </List.Item>
            ))}
          </List>
        </Notice>
      )}
    </>
  )
}
