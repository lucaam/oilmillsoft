import { useCallback, useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import {
  EuiButton,
  EuiButtonEmpty,
  EuiCallOut,
  EuiCheckboxGroup,
  EuiFormRow,
  EuiLoadingSpinner,
  EuiModal,
  EuiModalBody,
  EuiModalFooter,
  EuiModalHeader,
  EuiModalHeaderTitle,
  EuiPanel,
  EuiSelect,
  EuiSpacer,
  EuiText,
  EuiTitle,
} from '@elastic/eui'
import { ApiError, NetworkError, apiFetch, describeError } from '../../lib/api'
import { formatDateTime, formatEuro } from '../../lib/format'
import { uuidv4 } from '../../offline/ids'
import OnlineOnly from '../../offline/OnlineOnly'
import { can } from '../../capabilities'
import { CHANNELS, reasonKey, reasonsList } from './noticeText'

// the 409 of POST /credits/remind/: every credit refused for this same reason
const REFUSALS = Object.freeze(['no_open_credit', 'reminder_too_soon', 'recent_payment'])

// A reminder of open credits to the customer (docs/specs/amministrazione-sian-pacchetti.md §7.3,
// §7.5): `reminder-open` (one credit) or `reminder-bulk` (the selected ones), the EuiModal
// `reminder-modal` with the channels (`reminder-channels`), the preview with the last payment
// (`reminder-preview`, POST /credits/remind/preview/), `reminder-send` (POST /credits/remind/)
// and the outcomes by reason (`reminder-results`). Owner: WP-NOT.
// Contract: { credits, user, onSent, bulk? }
//   credits  the credits to remind: [{ id, customer_id, residual, ... }] of the credits API
//            (one for the row action, several for the bulk action)
//   onSent   after the server answered (202, or 409 when every credit was refused): the page
//            reloads the credits
//   bulk     optional: true for the toolbar of the selected credits (`reminder-bulk`, disabled
//            with no selection); without it, more than one credit means bulk
// Mounted by WP-PAG+ADM-5 in CreditsPage (row and bulk) and in CustomerAccountPanel, which
// import it and never modify it. A button (and its modal), or null: it decides its own
// visibility (can(user, 'credits.remind')). Online only (lib/api refuses the write offline); no
// undo: a message cannot be unsent. The server sends always and only by hand: one message per
// customer, about the most overdue credit, to the customer's own contact, with a neutral
// subject; it refuses a credit reminded in the last days or with a payment of the last 24 hours.
export default function PaymentReminderAction({ credits, user, onSent, bulk }) {
  if (!can(user, 'credits.remind')) return null
  const list = (Array.isArray(credits) ? credits : []).filter((credit) => Number.isInteger(credit?.id))
  const isBulk = typeof bulk === 'boolean' ? bulk : list.length > 1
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
          <EuiButton size="s" iconType="email" onClick={() => setOpen(true)} isDisabled={credits.length === 0} data-test-subj="reminder-bulk">
            {label}
          </EuiButton>
        </OnlineOnly>
      ) : (
        <OnlineOnly showReason={false}>
          <EuiButtonEmpty size="xs" iconType="email" onClick={() => setOpen(true)} data-test-subj="reminder-open">
            {label}
          </EuiButtonEmpty>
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
  const resultColor = { none: 'danger', partial: 'warning', sent: 'success' }[resultState]

  return (
    <EuiModal onClose={onClose} aria-labelledby="reminder-modal-title" data-test-subj="reminder-modal" style={{ width: 640 }}>
      <EuiModalHeader>
        <EuiModalHeaderTitle id="reminder-modal-title">
          {bulk ? t('notices.reminder_bulk_title', { count: credits.length }) : t('notices.reminder_title')}
        </EuiModalHeaderTitle>
      </EuiModalHeader>
      <EuiModalBody>
        <EuiText size="s" color="subdued">
          <p>{bulk ? t('notices.reminder_bulk_intro') : t('notices.reminder_intro')}</p>
        </EuiText>
        <EuiSpacer size="m" />
        <EuiFormRow label={t('notices.reminder_channels')} isInvalid={selected.length === 0} error={t('notices.reminder_no_channel')}>
          <EuiCheckboxGroup
            options={CHANNELS.map((channel) => ({
              id: `reminder-channel-${channel}`,
              label: t(`notices.channel.${channel}`),
              'data-test-subj': `reminder-channel-${channel}`,
            }))}
            idToSelectedMap={Object.fromEntries(CHANNELS.map((channel) => [`reminder-channel-${channel}`, Boolean(channels[channel])]))}
            onChange={(id) => {
              const channel = id.replace('reminder-channel-', '')
              setChannels((previous) => ({ ...previous, [channel]: !previous[channel] }))
            }}
            disabled={Boolean(summary) || sending}
            data-test-subj="reminder-channels"
          />
        </EuiFormRow>
        {selected.length > 1 && (
          <EuiFormRow label={t('notices.reminder_preview_channel')}>
            <EuiSelect
              compressed
              options={selected.map((channel) => ({ value: channel, text: t(`notices.channel.${channel}`) }))}
              value={shownChannel}
              onChange={(event) => setPreviewChannel(event.target.value)}
              data-test-subj="reminder-preview-channel"
            />
          </EuiFormRow>
        )}
        <EuiSpacer size="m" />
        <Preview preview={preview} channel={shownChannel} reasonText={reasonText} />
        {failure && (
          <>
            <EuiSpacer size="m" />
            <EuiCallOut color="danger" iconType="error" title={failure} data-test-subj="reminder-error" />
          </>
        )}
        {summary && (
          <>
            <EuiSpacer size="m" />
            <EuiCallOut
              color={resultColor}
              iconType={resultState === 'sent' ? 'checkInCircleFilled' : resultState === 'partial' ? 'warning' : 'error'}
              title={resultState === 'none'
                ? t('notices.reminder_results_none')
                : t('notices.reminder_results_sent', { queued, credits: summary.credits })}
              data-test-subj="reminder-results"
              data-state={resultState}
            >
              {reasonsList(summary.by_reason).length > 0 && (
                <EuiText size="s">
                  <ul>
                    {reasonsList(summary.by_reason).map(({ code, count }) => (
                      <li key={code} data-test-subj={`reminder-result-${code}`}>{reasonText(code)}: {count}</li>
                    ))}
                  </ul>
                </EuiText>
              )}
            </EuiCallOut>
          </>
        )}
      </EuiModalBody>
      <EuiModalFooter>
        <EuiButtonEmpty onClick={onClose} data-test-subj="reminder-cancel">
          {summary ? t('notices.reminder_close') : t('notices.reminder_cancel')}
        </EuiButtonEmpty>
        {!summary && (
          <OnlineOnly>
            <EuiButton
              fill
              iconType="email"
              onClick={send}
              isLoading={sending}
              isDisabled={selected.length === 0 || credits.length === 0}
              data-test-subj="reminder-send"
            >
              {t('notices.reminder_send')}
            </EuiButton>
          </OnlineOnly>
        )}
      </EuiModalFooter>
    </EuiModal>
  )
}

// The text that would leave now, the last payment recorded (exactness: payments are recorded by
// hand, often late) and what would stop or skip the send.
function Preview({ preview, channel, reasonText }) {
  const { t } = useTranslation()
  if (!channel || preview.state === 'idle') return null
  if (preview.state === 'loading') {
    return (
      <EuiPanel hasBorder paddingSize="m" data-test-subj="reminder-preview" data-state="loading">
        <EuiLoadingSpinner size="m" />
      </EuiPanel>
    )
  }
  if (preview.state === 'error') {
    return (
      <EuiCallOut color="danger" iconType="error" title={t('notices.reminder_preview_failed')} data-test-subj="reminder-preview" data-state="error" data-code={preview.code || undefined}>
        <p>{preview.code && preview.code !== 'not_found' ? reasonText(preview.code) : preview.error}</p>
      </EuiCallOut>
    )
  }
  const data = preview.data || {}
  const payment = data.last_payment
  const warnings = Array.isArray(data.warnings) ? data.warnings : []
  return (
    <>
      <EuiPanel hasBorder paddingSize="m" data-test-subj="reminder-preview" data-state="ok" data-channel={data.channel}>
        <EuiTitle size="xxs"><h4>{t('notices.reminder_preview')}</h4></EuiTitle>
        <EuiSpacer size="s" />
        {data.subject && (
          <EuiText size="s"><p data-test-subj="reminder-preview-subject"><strong>{data.subject}</strong></p></EuiText>
        )}
        <EuiText size="s"><p style={{ whiteSpace: 'pre-wrap' }} data-test-subj="reminder-preview-body">{data.body}</p></EuiText>
        <EuiSpacer size="s" />
        <EuiText size="xs" color="subdued">
          <p data-test-subj="reminder-last-payment">
            {payment
              ? t('notices.reminder_last_payment', { when: formatDateTime(data.last_payment_at), amount: formatEuro(payment.amount) })
              : t('notices.reminder_no_payment')}
          </p>
        </EuiText>
      </EuiPanel>
      {warnings.length > 0 && (
        <>
          <EuiSpacer size="s" />
          <EuiCallOut size="s" color="warning" iconType="warning" title={t('notices.reminder_warning_title')} data-test-subj="reminder-preview-warnings">
            <ul>
              {warnings.map((warning) => (
                <li key={warning.code} data-test-subj={`reminder-preview-warning-${warning.code}`}>
                  {warning.code === 'sms_too_long' ? t('notices.reminder_sms_too_long', { length: warning.length }) : reasonText(warning.code)}
                </li>
              ))}
            </ul>
          </EuiCallOut>
        </>
      )}
    </>
  )
}
