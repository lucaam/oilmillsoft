import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import {
  EuiButton,
  EuiButtonIcon,
  EuiCallOut,
  EuiCheckbox,
  EuiConfirmModal,
  EuiFlexGroup,
  EuiFlexItem,
  EuiSpacer,
  EuiText,
} from '@elastic/eui'
import { apiFetch, describeError } from '../../lib/api'
import { useNotificationContext } from '../../notifications/NotificationProvider'
import { can } from '../../capabilities'
import { CHANNELS, NOTICES_CHANGED_EVENT, reasonKey, reasonsList } from './noticeText'

// "Notify every ready partita" on the queue page (docs/specs/fase-2-funzioni-competitor.md F8
// and §5.5), mounted above the search row. Owner: WP-AVV.
// Contract: { user, onChanged }; it decides its own visibility (STAFF) and renders a block with
// its own spacing: the `notice-bulk` button, its EuiConfirmModal (how many completed partite
// without a sent or queued notice, and the channels) and the summary of what was queued and
// skipped, with the reasons.
export default function QueueNoticeToolbar({ user, onChanged }) {
  if (!can(user, 'queue.notify_customer')) return null
  return <BulkNotice onChanged={onChanged} />
}

function BulkNotice({ onChanged }) {
  const { t, i18n } = useTranslation()
  const { addToast } = useNotificationContext()
  const [modal, setModal] = useState(null) // { tickets } while confirming
  const [channels, setChannels] = useState({ email: true, sms: true })
  const [busy, setBusy] = useState(false)
  const [summary, setSummary] = useState(null)

  const open = async () => {
    setBusy(true)
    try {
      const data = await apiFetch('/notifications/oil-ready/candidates/')
      setModal({ tickets: data?.tickets ?? 0 })
    } catch (err) {
      addToast({ title: describeError(err, t('notices.bulk_failed')), color: 'danger' })
    } finally {
      setBusy(false)
    }
  }

  const selected = CHANNELS.filter((channel) => channels[channel])

  const run = async () => {
    setBusy(true)
    try {
      const data = await apiFetch('/notifications/oil-ready/bulk/', { method: 'POST', body: { channels: selected } })
      setSummary(data)
      setModal(null)
      window.dispatchEvent(new CustomEvent(NOTICES_CHANGED_EVENT))
      onChanged?.()
    } catch (err) {
      addToast({ title: describeError(err, t('notices.bulk_failed')), color: 'danger' })
    } finally {
      setBusy(false)
    }
  }

  const reasonText = (code) => {
    const key = reasonKey(code, (candidate) => i18n.exists(candidate))
    return t(key, { code })
  }

  return (
    <>
      <EuiSpacer size="s" />
      <EuiFlexGroup gutterSize="s" alignItems="center" responsive={false} wrap>
        <EuiFlexItem grow={false}>
          <EuiButton size="s" iconType="bell" onClick={open} isLoading={busy && !modal} data-test-subj="notice-bulk">
            {t('notices.bulk_button')}
          </EuiButton>
        </EuiFlexItem>
      </EuiFlexGroup>
      {summary && (
        <>
          <EuiSpacer size="s" />
          <EuiCallOut
            size="s"
            color={summary.queued > 0 ? 'success' : 'warning'}
            iconType="bell"
            title={t('notices.bulk_summary', { tickets: summary.tickets, queued: summary.queued, skipped: summary.skipped })}
            data-test-subj="notice-bulk-summary"
          >
            <EuiFlexGroup gutterSize="s" alignItems="flexStart" responsive={false}>
              <EuiFlexItem>
                {reasonsList(summary.by_reason).length > 0 && (
                  <EuiText size="s">
                    <ul>
                      {reasonsList(summary.by_reason).map(({ code, count }) => (
                        <li key={code} data-test-subj={`notice-bulk-reason-${code}`}>{reasonText(code)}: {count}</li>
                      ))}
                    </ul>
                  </EuiText>
                )}
              </EuiFlexItem>
              <EuiFlexItem grow={false}>
                <EuiButtonIcon iconType="cross" aria-label={t('notices.bulk_dismiss')} onClick={() => setSummary(null)} data-test-subj="notice-bulk-dismiss" />
              </EuiFlexItem>
            </EuiFlexGroup>
          </EuiCallOut>
        </>
      )}
      {modal && (
        <EuiConfirmModal
          title={t('notices.bulk_title')}
          onCancel={() => setModal(null)}
          onConfirm={run}
          cancelButtonText={t('notices.cancel')}
          confirmButtonText={t('notices.bulk_confirm')}
          confirmButtonDisabled={selected.length === 0 || modal.tickets === 0}
          isLoading={busy}
          data-test-subj="notice-bulk-modal"
        >
          <EuiText size="s">
            <p data-test-subj="notice-bulk-count">{t('notices.bulk_count', { count: modal.tickets })}</p>
          </EuiText>
          <EuiSpacer size="s" />
          {CHANNELS.map((channel) => (
            <EuiCheckbox
              key={channel}
              id={`notice-bulk-${channel}`}
              label={t(`notices.channel.${channel}`)}
              checked={channels[channel]}
              onChange={(event) => setChannels((previous) => ({ ...previous, [channel]: event.target.checked }))}
              data-test-subj={`notice-bulk-channel-${channel}`}
            />
          ))}
          <EuiSpacer size="s" />
          <EuiText size="xs" color="subdued"><p>{t('notices.bulk_help')}</p></EuiText>
        </EuiConfirmModal>
      )}
    </>
  )
}
