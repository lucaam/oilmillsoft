import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Button, Checkbox, Group, List, Stack, Text } from '@mantine/core'
import { IconBell } from '@tabler/icons-react'
import { apiFetch } from '../../lib/api'
import { can } from '../../capabilities'
import { ConfirmModal, Notice, notify } from '../../ui'
import { CHANNELS, NOTICES_CHANGED_EVENT, reasonKey, reasonsList } from './noticeText'

// "Notify every ready partita" on the queue page, above the search row. Contract: { user,
// onChanged }; it decides its own visibility (STAFF): the `notice-bulk` button, its confirmation
// (how many completed partite without a sent or queued notice, and the channels) and the summary
// of what was queued and skipped, with the reasons.
export default function QueueNoticeToolbar({ user, onChanged }) {
  if (!can(user, 'queue.notify_customer')) return null
  return <BulkNotice onChanged={onChanged} />
}

function BulkNotice({ onChanged }) {
  const { t, i18n } = useTranslation()
  const [modal, setModal] = useState(null) // { tickets } while confirming
  const [channels, setChannels] = useState({ email: true, sms: true })
  const [opening, setOpening] = useState(false)
  const [summary, setSummary] = useState(null)

  const open = async () => {
    setOpening(true)
    try {
      const data = await apiFetch('/notifications/oil-ready/candidates/')
      setModal({ tickets: data?.tickets ?? 0 })
    } catch (err) {
      notify.error(err, t('notices.bulk_failed'))
    } finally {
      setOpening(false)
    }
  }

  const selected = CHANNELS.filter((channel) => channels[channel])

  const run = async () => {
    // nothing to send: the modal says why and stays open
    if (selected.length === 0) throw t('notices.reminder_no_channel')
    if (modal.tickets === 0) throw t('notices.bulk_count', { count: 0 })
    try {
      const data = await apiFetch('/notifications/oil-ready/bulk/', { method: 'POST', body: { channels: selected } })
      setSummary(data)
      setModal(null)
      window.dispatchEvent(new CustomEvent(NOTICES_CHANGED_EVENT))
      onChanged?.()
    } catch (err) {
      notify.error(err, t('notices.bulk_failed'))
    }
  }

  const reasonText = (code) => t(reasonKey(code, (candidate) => i18n.exists(candidate)), { code })
  const reasons = reasonsList(summary?.by_reason)

  return (
    <Stack gap="xs" mt="xs">
      <Group gap="xs">
        <Button variant="default" leftSection={<IconBell size={16} />} onClick={open} loading={opening} data-test-subj="notice-bulk">
          {t('notices.bulk_button')}
        </Button>
      </Group>
      {summary && (
        <Notice
          tone={summary.queued > 0 ? 'success' : 'warning'}
          title={t('notices.bulk_summary', { tickets: summary.tickets, queued: summary.queued, skipped: summary.skipped })}
          withCloseButton
          onClose={() => setSummary(null)}
          closeButtonProps={{ 'aria-label': t('notices.bulk_dismiss'), 'data-test-subj': 'notice-bulk-dismiss' }}
          data-test-subj="notice-bulk-summary"
        >
          {reasons.length > 0 && (
            <List size="sm">
              {reasons.map(({ code, count }) => (
                <List.Item key={code} data-test-subj={`notice-bulk-reason-${code}`}>{reasonText(code)}: {count}</List.Item>
              ))}
            </List>
          )}
        </Notice>
      )}
      {modal && (
        <ConfirmModal
          title={t('notices.bulk_title')}
          confirmLabel={t('notices.bulk_confirm')}
          cancelLabel={t('notices.cancel')}
          onConfirm={run}
          onClose={() => setModal(null)}
          data-test-subj="notice-bulk-modal"
        >
          <Stack gap="xs">
            <Text size="sm" data-test-subj="notice-bulk-count">{t('notices.bulk_count', { count: modal.tickets })}</Text>
            {CHANNELS.map((channel) => (
              <Checkbox
                key={channel}
                label={t(`notices.channel.${channel}`)}
                checked={channels[channel]}
                onChange={(event) => {
                  const { checked } = event.currentTarget
                  setChannels((previous) => ({ ...previous, [channel]: checked }))
                }}
                wrapperProps={{ 'data-test-subj': `notice-bulk-channel-${channel}` }}
              />
            ))}
            <Text size="xs" c="dimmed">{t('notices.bulk_help')}</Text>
          </Stack>
        </ConfirmModal>
      )}
    </Stack>
  )
}
