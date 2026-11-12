import { useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'
import {
  EuiBadge,
  EuiButton,
  EuiButtonEmpty,
  EuiCallOut,
  EuiConfirmModal,
  EuiFlexGroup,
  EuiFlexItem,
  EuiFlyout,
  EuiFlyoutBody,
  EuiFlyoutFooter,
  EuiFlyoutHeader,
  EuiSpacer,
  EuiText,
  EuiTitle,
  useIsWithinBreakpoints,
} from '@elastic/eui'
import DataTable from '../components/DataTable'
import { apiFetch, describeError, errorCodeMessage } from '../lib/api'
import { formatTime } from '../lib/format'
import { useConnectivity } from './ConnectivityProvider'
import { operationObject, operationText } from './labels'
import { outboxEditorFor, undoFor } from './operations'
import { getOutbox } from './runtime'

const STATE_COLORS = {
  pending: 'warning',
  sending: 'primary',
  blocked: 'default',
  paused: 'warning',
  conflict: 'danger',
  failed: 'danger',
  expired: 'default',
  done: 'success',
}

// The operations of this user on this device (docs/specs/fase-2-ux-offline.md §3.7): what
// waits, what has to be resolved, what failed, and what was sent in the last 10 minutes.
// Objects are numbers and codes (#12, P-182, C0012), never names. Other users' operations
// are only counted.
export default function OutboxFlyout({ onClose, onResolve }) {
  const { t } = useTranslation()
  const { items, otherUsers, online } = useConnectivity()
  const phone = useIsWithinBreakpoints(['xs', 's'])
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
      <EuiBadge color={STATE_COLORS[state] || 'default'} data-test-subj={`outbox-state-${state}`}>
        {already ? t('offline.outbox.states.already') : t(`offline.outbox.states.${state}`)}
      </EuiBadge>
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
      buttons.push(<EuiButton key="resolve" size="s" color="danger" fill data-test-subj="outbox-resolve" onClick={() => onResolve(item.id)}>{t('offline.outbox.resolve')}</EuiButton>)
    }
    // expired: not with personal data (deleted) nor with the time of the fact (too old for the server)
    const resendable = state === 'expired' && !item.personal && item.request?.body && !('occurred_at' in item.request.body)
    if ((state === 'failed' && item.retriable) || resendable) {
      buttons.push(
        <EuiButton key="retry" size="s" data-test-subj="outbox-retry" isLoading={busy} onClick={() => (state === 'expired' ? setConfirming({ kind: 'resend', item }) : retry(item))}>
          {state === 'expired' ? t('offline.outbox.resend') : t('offline.outbox.retry')}
        </EuiButton>,
      )
    }
    if (state === 'failed' && editor && item.request?.body) {
      buttons.push(<EuiButton key="edit" size="s" data-test-subj="outbox-edit" onClick={() => { onClose(); editor(item) }}>{t('offline.outbox.edit')}</EuiButton>)
    }
    if (state === 'done' && undoFor(item)) {
      buttons.push(<EuiButton key="undo" size="s" iconType="undo" data-test-subj="outbox-undo" isLoading={busy} isDisabled={!online} onClick={() => undo(item)}>{t('offline.outbox.undo')}</EuiButton>)
    }
    if (state === 'done' && item.undone) {
      buttons.push(<EuiText key="undone" size="xs" color="subdued">{t('offline.outbox.undone')}</EuiText>)
    }
    if (state !== 'done' && state !== 'sending') {
      buttons.push(<EuiButtonEmpty key="discard" size="s" color="danger" data-test-subj="outbox-discard" onClick={() => setConfirming({ kind: 'discard', item })}>{t('offline.outbox.discard')}</EuiButtonEmpty>)
    }
    return <EuiFlexGroup gutterSize="s" responsive={false} wrap>{buttons.map((button) => <EuiFlexItem grow={false} key={button.key}>{button}</EuiFlexItem>)}</EuiFlexGroup>
  }

  const columns = [
    {
      id: 'operation',
      name: t('offline.outbox.columns.operation'),
      hideable: false,
      render: (item) => (
        <div>
          <EuiText size="s"><span>{operationText(t, item)}</span></EuiText>
          {reason(item) && <EuiText size="xs" color="danger"><span>{reason(item)}</span></EuiText>}
        </div>
      ),
    },
    { id: 'object', name: t('offline.outbox.columns.object'), render: (item) => operationObject(item) },
    { id: 'created', field: 'createdAt', name: t('offline.outbox.columns.created'), render: (value) => formatTime(value) },
    { id: 'state', name: t('offline.outbox.columns.state'), hideable: false, render: (item) => stateBadge(item) },
    { id: 'actions', name: t('offline.outbox.columns.actions'), hideable: false, render: (item) => actions(item) },
  ]

  const confirmItem = confirming?.item
  return (
    <EuiFlyout
      onClose={onClose}
      data-test-subj="outbox-flyout"
      size={phone ? 'fill' : 'm'}
      ownFocus
      aria-labelledby="outbox-flyout-title"
    >
      <EuiFlyoutHeader hasBorder>
        <EuiTitle size="m"><h2 id="outbox-flyout-title">{t('offline.outbox.title')}</h2></EuiTitle>
        <EuiSpacer size="s" />
        <EuiText size="s" color="subdued"><p>{t('offline.outbox.intro')}</p></EuiText>
      </EuiFlyoutHeader>
      <EuiFlyoutBody>
        {error && (
          <>
            <EuiCallOut color="danger" iconType="error" size="s" title={error} data-test-subj="outbox-error" />
            <EuiSpacer size="m" />
          </>
        )}
        {otherUsers > 0 && (
          <>
            <EuiCallOut color="primary" iconType="user" size="s" title={t('offline.indicator.other_users', { count: otherUsers })} data-test-subj="outbox-other-users" />
            <EuiSpacer size="m" />
          </>
        )}
        <DataTable
          tableId="outbox"
          items={rows}
          columns={columns}
          itemId="id"
          searchable={false}
          selectable={false}
          stickyHeader={false}
          caption={t('offline.outbox.title')}
          noItemsMessage={t('offline.outbox.empty')}
        />
      </EuiFlyoutBody>
      <EuiFlyoutFooter>
        <EuiFlexGroup justifyContent="flexEnd" responsive={false}>
          <EuiFlexItem grow={false}>
            <EuiButton data-test-subj="outbox-close" onClick={onClose}>{t('offline.outbox.close')}</EuiButton>
          </EuiFlexItem>
        </EuiFlexGroup>
      </EuiFlyoutFooter>
      {confirming && (
        <EuiConfirmModal
          data-test-subj={`outbox-${confirming.kind}-confirm`}
          title={t(`offline.outbox.${confirming.kind}_title`)}
          onCancel={() => setConfirming(null)}
          onConfirm={() => {
            const { kind } = confirming
            setConfirming(null)
            if (kind === 'discard') act(confirmItem.id, () => getOutbox().discard(confirmItem.id))
            else retry(confirmItem)
          }}
          cancelButtonText={t('offline.outbox.cancel')}
          confirmButtonText={t(`offline.outbox.${confirming.kind}`)}
          buttonColor={confirming.kind === 'discard' ? 'danger' : 'primary'}
          defaultFocusedButton="cancel"
        >
          <EuiText size="s">
            <p>{operationText(t, confirmItem)}</p>
            <p>{t(`offline.outbox.${confirming.kind}_text`)}</p>
          </EuiText>
        </EuiConfirmModal>
      )}
    </EuiFlyout>
  )
}
