import { useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Button, Group, Paper, Stack, Text } from '@mantine/core'
import { IconArrowBackUp, IconUsers } from '@tabler/icons-react'
import { Notice } from '../ui'
import { apiFetch, describeError, errorCodeMessage } from '../lib/api'
import { formatTime } from '../lib/format'
import ConfirmModal from '../ui/ConfirmModal'
import EmptyState from '../ui/EmptyState'
import ErrorAlert from '../ui/ErrorAlert'
import FormDrawer from '../ui/FormDrawer'
import StatusBadge from '../ui/StatusBadge'
import { useConnectivity } from './ConnectivityProvider'
import { operationObject, operationText } from './labels'
import { outboxEditorFor, undoFor } from './operations'
import { getOutbox } from './runtime'

const STATE_TONES = {
  pending: 'warning',
  sending: 'info',
  blocked: 'neutral',
  paused: 'warning',
  conflict: 'danger',
  failed: 'danger',
  expired: 'neutral',
  done: 'success',
}

// The operations of this user on this device: what waits, what has to be resolved, what failed,
// and what was sent in the last 10 minutes. Objects are numbers and codes (#12, P-182, C0012),
// never names; other users' operations are only counted.
export default function OutboxFlyout({ onClose, onResolve }) {
  const { t } = useTranslation()
  const { items, otherUsers, online } = useConnectivity()
  const [confirming, setConfirming] = useState(null)
  const [busyId, setBusyId] = useState(null)
  const [error, setError] = useState(null)
  const rows = useMemo(() => [...(items || [])].reverse(), [items])

  const act = async (id, action) => {
    if (busyId) return
    setBusyId(id)
    setError(null)
    try {
      await action()
    } catch (actionError) {
      setError(describeError(actionError, t('offline.outbox.action_failed')))
    } finally {
      setBusyId(null)
    }
  }

  // The same key after network failures and for an expired operation: a lost answer may hide
  // an operation already applied, which the server replays. A new key only after
  // capacity_full, whose refusal the server keeps for that key.
  const retry = (item) => act(item.id, async () => {
    if (item.lastError?.code === 'capacity_full') await getOutbox().replace(item.id)
    else await getOutbox().retry(item.id)
    getOutbox().flush({ resetBackoff: true })
  })
  const undo = (item) => act(item.id, async () => {
    const request = undoFor(item)
    await apiFetch(request.endpoint, { method: request.method, body: request.body })
    await getOutbox().setItem(item.id, { undone: true })
    window.dispatchEvent(new CustomEvent('oilmill:refresh-current-page', { detail: { source: 'outbox-undo' } }))
  })

  const stateBadge = (item) => {
    const state = item.displayState || item.state
    const already = state === 'done' && item.result?.alreadyApplied
    return (
      <StatusBadge tone={STATE_TONES[state] || 'neutral'} data-test-subj={`outbox-state-${state}`}>
        {already ? t('offline.outbox.states.already') : t(`offline.outbox.states.${state}`)}
      </StatusBadge>
    )
  }

  const reason = (item) => {
    if (!item.lastError || item.state === 'done') return null
    return errorCodeMessage(item.lastError.code) || (item.lastError.status ? t('offline.outbox.http', { status: item.lastError.status }) : null)
  }

  const actions = (item) => {
    const state = item.displayState || item.state
    const busy = busyId === item.id
    const editor = outboxEditorFor(item.type)
    const buttons = []
    if (state === 'conflict') {
      buttons.push(<Button key="resolve" size="xs" color="red" data-test-subj="outbox-resolve" onClick={() => onResolve(item.id)}>{t('offline.outbox.resolve')}</Button>)
    }
    // expired: not with personal data (deleted) nor with the time of the fact (too old for the server)
    const resendable = state === 'expired' && !item.personal && item.request?.body && !('occurred_at' in item.request.body)
    if ((state === 'failed' && item.retriable) || resendable) {
      buttons.push(
        <Button key="retry" size="xs" variant="light" data-test-subj="outbox-retry" loading={busy} onClick={() => (state === 'expired' ? setConfirming({ kind: 'resend', item }) : retry(item))}>
          {state === 'expired' ? t('offline.outbox.resend') : t('offline.outbox.retry')}
        </Button>,
      )
    }
    if (state === 'failed' && editor && item.request?.body) {
      buttons.push(<Button key="edit" size="xs" variant="light" data-test-subj="outbox-edit" onClick={() => { onClose(); editor(item) }}>{t('offline.outbox.edit')}</Button>)
    }
    if (state === 'done' && undoFor(item)) {
      buttons.push(<Button key="undo" size="xs" variant="light" leftSection={<IconArrowBackUp size={14} />} data-test-subj="outbox-undo" loading={busy} disabled={!online} onClick={() => undo(item)}>{t('offline.outbox.undo')}</Button>)
    }
    if (state === 'done' && item.undone) {
      buttons.push(<Text key="undone" size="xs" c="dimmed">{t('offline.outbox.undone')}</Text>)
    }
    if (state !== 'done' && state !== 'sending') {
      buttons.push(<Button key="discard" size="xs" variant="subtle" color="red" data-test-subj="outbox-discard" onClick={() => setConfirming({ kind: 'discard', item })}>{t('offline.outbox.discard')}</Button>)
    }
    return buttons.length ? <Group gap="xs" mt="xs">{buttons}</Group> : null
  }

  const confirmItem = confirming?.item
  return (
    <FormDrawer
      title={<span id="outbox-flyout-title">{t('offline.outbox.title')}</span>}
      subtitle={t('offline.outbox.intro')}
      onClose={onClose}
      footer={<Group justify="flex-end"><Button variant="default" data-test-subj="outbox-close" onClick={onClose}>{t('offline.outbox.close')}</Button></Group>}
      data-test-subj="outbox-flyout"
    >
      <ErrorAlert error={error} data-test-subj="outbox-error" />
      {otherUsers > 0 && (
        <Notice tone="info" icon={<IconUsers size={18} />} title={t('offline.indicator.other_users', { count: otherUsers })} data-test-subj="outbox-other-users" />
      )}
      {rows.length === 0 ? (
        <EmptyState compact title={t('offline.outbox.empty')} />
      ) : (
        <Stack gap="xs" component="ul" aria-label={t('offline.outbox.title')} style={{ listStyle: 'none', padding: 0, margin: 0 }}>
          {rows.map((item) => (
            <Paper key={item.id} component="li" withBorder p="sm" data-test-subj="outbox-item" data-state={item.displayState || item.state}>
              <Group justify="space-between" align="flex-start" wrap="nowrap" gap="sm">
                <div style={{ minWidth: 0 }}>
                  <Text size="sm" fw={500}>{operationText(t, item)}</Text>
                  <Text size="xs" c="dimmed">{[operationObject(item), formatTime(item.createdAt)].filter(Boolean).join(' · ')}</Text>
                  {reason(item) && <Text size="xs" c="red">{reason(item)}</Text>}
                </div>
                {stateBadge(item)}
              </Group>
              {actions(item)}
            </Paper>
          ))}
        </Stack>
      )}
      {confirming && (
        <ConfirmModal
          data-test-subj={`outbox-${confirming.kind}-confirm`}
          title={t(`offline.outbox.${confirming.kind}_title`)}
          onClose={() => setConfirming(null)}
          onConfirm={() => {
            const { kind } = confirming
            setConfirming(null)
            if (kind === 'discard') act(confirmItem.id, () => getOutbox().discard(confirmItem.id))
            else retry(confirmItem)
          }}
          cancelLabel={t('offline.outbox.cancel')}
          confirmLabel={t(`offline.outbox.${confirming.kind}`)}
          danger={confirming.kind === 'discard'}
        >
          <Stack gap={4}>
            <Text size="sm">{operationText(t, confirmItem)}</Text>
            <Text size="sm">{t(`offline.outbox.${confirming.kind}_text`)}</Text>
          </Stack>
        </ConfirmModal>
      )}
    </FormDrawer>
  )
}
