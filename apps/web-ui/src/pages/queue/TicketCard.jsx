import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import {
  EuiBadge,
  EuiButton,
  EuiButtonEmpty,
  EuiCallOut,
  EuiContextMenuItem,
  EuiContextMenuPanel,
  EuiFlexGroup,
  EuiFlexItem,
  EuiPanel,
  EuiPopover,
  EuiProgress,
  EuiSpacer,
  EuiText,
  EuiTitle,
} from '@elastic/eui'
import { can } from '../../capabilities'
import { formatDateTime, formatKg, formatTime, toNumber } from '../../lib/format'
import useLayoutMode, { TOUCH_TARGET } from '../../hooks/useLayoutMode'
import { useOnlineOnly } from '../../offline/OnlineOnly'
import { errorCodeMessage } from '../../lib/api'
// Phase 2 slots (fase-2-funzioni-competitor.md §5.5, fase-2-pagamenti-e-limiti.md §2.8 and R1):
// each one decides its own visibility from the user and the partita.
import OilSummary from '../../features/oil/OilSummary'
import { kilosText, litersText } from '../../features/oil/oilYield'
import ChargesButton from '../../features/pricing/ChargesButton'
import DeliveryButton from '../../features/molenda/DeliveryButton'
import QueueProvenanceBadges from '../../features/provenance/QueueProvenanceBadges'
import NotifyActions from '../../features/notifications/NotifyActions'
import CreditBadge from '../../features/credits/CreditBadge'
import RecordPaymentButton from '../../features/credits/RecordPaymentButton'
import ComplianceBadges from '../../features/compliance/ComplianceBadges'
// wave E (amministrazione-sian-pacchetti.md §2 E0): mounted on completed and collected cards only
import OilCorrectionAction from '../../features/compliance/OilCorrectionAction'
import DestinationBadge from '../../features/stock/DestinationBadge'
// WH-P (H0-1): the own partita (account `own`, no customer) has its badge and none of the customer's
// actions (delivery, charges, credits, notices, destination: 409 own_partita_not_supported)
import { isOwnPartita } from '../../features/purchases/purchasesModel'
import { dueState, isRemovable, menuMoves, millingMinutes, needsConfirmation, primaryMove } from './queueModel'

const PRIMARY_LABEL = { queued: 'queue.board.put_in_queue', milling: 'queue.board.start', completed: 'queue.board.complete', collected: 'queue.board.collect' }
const DUE_BADGE = { overdue: 'danger', today: 'warning', soon: 'warning', later: 'hollow' }

// The text of a move in the "⋯" menu, from the state it leaves.
function moveLabel(t, ticket, move) {
  const key = `queue.board.move.${ticket.status}_${move}`
  return t(key, { defaultValue: t('queue.board.move_to', { status: t(`queue.status.${move}`) }) })
}

// Why the server did not take this device's operation yet (shown on the card), or null: a 5xx,
// a timeout or a throttle is retried by itself; offline waiting is no error.
function syncProblem(t, sync) {
  const last = sync?.item?.lastError
  if (sync?.state === 'failed') {
    return { kind: 'failed', message: t('queue.board.sync_failed', { reason: errorCodeMessage(last?.code) ?? (last?.status ? `HTTP ${last.status}` : t('queue.board.sync_unknown')) }) }
  }
  if (sync?.state === 'pending' && last && (last.status >= 500 || last.status === 408 || last.status === 429)) {
    return { kind: 'retrying', message: t('queue.board.sync_retrying', { status: last.status }) }
  }
  return null
}

// One partita on the board (docs/specs/fase-2-ux-offline.md §2.2): number, customer, kilos and
// the times of its lane, ONE primary action (`queue-action-<move>`, from allowed_transitions),
// the other moves in the "⋯" menu (`queue-card-menu`, `queue-menu-<move>`), the errors of its
// own operations, and the state of this device's operations on it (`queue-card-pending`,
// `queue-card-conflict`, then "Risolvi"). `compact`: a row of the collected lane.
export default function TicketCard({
  ticket,
  user,
  capacity,
  prediction,
  avgMillingMinutes,
  now = new Date(),
  busy = false,
  highlighted = false,
  handledRefusal = null,
  error = null,
  compact = false,
  onAction,
  onDismissError,
  onChanged,
}) {
  const { t } = useTranslation()
  const { touch } = useLayoutMode()
  const offline = useOnlineOnly()
  const [menuOpen, setMenuOpen] = useState(false)
  const target = touch ? TOUCH_TARGET : undefined
  // `handledRefusal`: the code of a refusal the page is handling on this card (QueuePage: the
  // milling start guard asking for the reason after a 409 fascicolo_required). The outbox's
  // failed operation behind that question is not shown (no red box, no "failed" badge): the
  // page shows its own outcome when the guard is done.
  const handled = Boolean(handledRefusal) && ticket.sync?.state === 'failed' && ticket.sync.item?.lastError?.code === handledRefusal
  const sync = handled ? null : (ticket.sync ?? null)
  const provisional = Boolean(ticket.provisional)
  // a milling that produced its oil: the partite whose oil can be corrected and has a destination
  const milled = ['completed', 'collected'].includes(ticket.status)
  const canManage = can(user, 'queue.manage')
  const own = isOwnPartita(ticket)
  const customer = ticket.customer || {}
  const name = customer.full_name || customer.masked || ''
  // the mill's own partita: "Conto proprio" where a customer's number goes
  const ownBadge = own && <EuiBadge color="accent" data-test-subj="queue-card-own">{t('purchases.account.own')}</EuiBadge>
  const ownTank = own && milled && ticket.batch?.storage_tank
    ? <EuiFlexItem grow={false}><EuiBadge color="hollow" iconType="database" data-test-subj="queue-card-own-tank">{t('purchases.partite.tank_badge', { tank: ticket.batch.storage_tank.code })}</EuiBadge></EuiFlexItem>
    : null
  const number = ticket.queue_number != null ? `#${ticket.queue_number}` : '#—'

  const primary = provisional || !canManage ? null : primaryMove(ticket)
  const startBlocked = primary === 'milling' && capacity?.full
  const due = dueState(ticket, now)
  const elapsed = ticket.status === 'milling' ? millingMinutes(ticket, now) : null
  const avg = toNumber(avgMillingMinutes)
  const endAt = elapsed !== null && avg ? new Date(new Date(ticket.batch.started_at).getTime() + avg * 60000) : null
  const problem = syncProblem(t, sync)
  const act = (kind, extra) => {
    setMenuOpen(false)
    onAction?.(kind, ticket, extra)
  }

  // --- the "⋯" menu: the other moves of the server, then the page's own actions ---
  const menuItems = []
  if (canManage && !provisional) {
    for (const move of menuMoves(ticket)) {
      const blocked = move === 'milling' && capacity?.full
      menuItems.push(
        <EuiContextMenuItem
          key={move}
          icon={move === 'milling' ? 'play' : 'arrowLeft'}
          data-test-subj={`queue-menu-${move}`}
          disabled={busy || blocked}
          onClick={() => act('move', move)}
          css={target}
        >
          {moveLabel(t, ticket, move)}
          {blocked && <EuiText size="xs" color="subdued">{t('queue.board.capacity_full', { used: capacity.used, total: capacity.total })}</EuiText>}
        </EuiContextMenuItem>,
      )
    }
    if (['completed', 'collected'].includes(ticket.status) && ticket.batch?.id) {
      menuItems.push(
        <EuiContextMenuItem key="edit-oil" icon="pencil" data-test-subj="queue-menu-edit-oil" disabled={busy} onClick={() => act('edit-oil')} css={target}>
          {t('queue.board.edit_oil')}
        </EuiContextMenuItem>,
      )
    }
    if (isRemovable(ticket) && !sync) {
      menuItems.push(
        <EuiContextMenuItem key="remove" icon="trash" data-test-subj="queue-menu-remove" disabled={busy || offline.disabled} onClick={() => act('remove')} css={target}>
          {t('queue.board.remove')}
          {offline.disabled && <EuiText size="xs" color="subdued">{offline.reason}</EuiText>}
        </EuiContextMenuItem>,
      )
    }
    if (can(user, 'weighings.manage') && (ticket.weighings || []).length > 0) {
      menuItems.push(
        <EuiContextMenuItem key="weighings" icon="list" data-test-subj="queue-menu-weighings" disabled={offline.disabled} onClick={() => act('weighings')} css={target}>
          {t('queue.board.weighings', { count: ticket.weighings.length })}
          {offline.disabled && <EuiText size="xs" color="subdued">{offline.reason}</EuiText>}
        </EuiContextMenuItem>,
      )
    }
  }

  const menu = menuItems.length > 0 && (
    <EuiPopover
      isOpen={menuOpen}
      closePopover={() => setMenuOpen(false)}
      panelPaddingSize="none"
      anchorPosition="downRight"
      button={(
        <EuiButtonEmpty
          size={touch ? 'm' : 's'}
          iconType="boxesHorizontal"
          data-test-subj="queue-card-menu"
          aria-label={t('queue.board.more_for', { number })}
          onClick={() => setMenuOpen((open) => !open)}
          css={target}
        >
          {t('queue.board.more')}
        </EuiButtonEmpty>
      )}
    >
      <EuiContextMenuPanel size={touch ? 'm' : 's'} items={menuItems} data-test-subj="queue-card-menu-panel" />
    </EuiPopover>
  )

  // --- the Phase 2 slots of a partita known to the server ---
  const slots = !provisional && (
    <EuiFlexGroup gutterSize="s" alignItems="center" wrap responsive={false}>
      {/* the customer's actions: never on an own partita (WH-P, 409 own_partita_not_supported) */}
      {!own && (
        <>
          {/* F3 ChargesButton { ticket, user, onChanged }: an EuiFlexItem cell or null (STAFF, milling or later) */}
          <ChargesButton ticket={ticket} user={user} onChanged={onChanged} />
          {/* F6 DeliveryButton { ticket, user, onChanged }: an EuiFlexItem cell or null (STAFF, completed or collected) */}
          <DeliveryButton ticket={ticket} user={user} onChanged={onChanged} />
          {/* §2.8 RecordPaymentButton { ticket, user, onChanged }: an EuiFlexItem cell or null (payments.write, collected with a residual) */}
          <RecordPaymentButton ticket={ticket} user={user} onChanged={onChanged} />
          {/* F8 NotifyActions { ticket, user }: e-mail and SMS to the customer (STAFF, completed or collected), or null */}
          <EuiFlexItem grow={false}><NotifyActions ticket={ticket} user={user} /></EuiFlexItem>
        </>
      )}
      {/* ADM-1 OilCorrectionAction { ticket, user, onChanged }: an EuiFlexItem cell or null (oil.correct; completed or collected only) */}
      {milled && <OilCorrectionAction ticket={ticket} user={user} onChanged={onChanged} />}
    </EuiFlexGroup>
  )

  const badges = (
    <EuiFlexGroup gutterSize="xs" alignItems="center" wrap responsive={false} justifyContent="flexEnd">
      {/* F2 QueueProvenanceBadges { provenance }: organic and DOP/IGP badges, or null */}
      {!provisional && <QueueProvenanceBadges provenance={ticket.provenance} />}
      {/* ADM-2 DestinationBadge { ticket, user, onChanged }: "T0A" or "T0B · S1", an EuiFlexItem or null (completed or collected only) */}
      {!provisional && milled && !own && <DestinationBadge ticket={ticket} user={user} onChanged={onChanged} />}
      {/* WH-P: the tank of the mill the own milling went to (its destination is never changed here) */}
      {!provisional && ownTank}
      {needsConfirmation(ticket.status) && <EuiFlexItem grow={false}><EuiBadge color="primary" data-test-subj="queue-card-to-confirm">{t('queue.board.to_confirm')}</EuiBadge></EuiFlexItem>}
      {due && (
        <EuiFlexItem grow={false}>
          <EuiBadge color={DUE_BADGE[due]} data-test-subj="queue-card-due" data-due={due}>
            {due === 'later' || due === 'soon' ? t(`queue.board.due_${due}`, { date: formatDateTime(ticket.milling_due_date, { dateStyle: 'short' }) }) : t(`queue.board.due_${due}`)}
          </EuiBadge>
        </EuiFlexItem>
      )}
      {sync?.state === 'pending' && <EuiFlexItem grow={false}><EuiBadge color="warning" iconType="clock" data-test-subj="queue-card-pending">{t('queue.board.pending')}</EuiBadge></EuiFlexItem>}
      {sync?.state === 'conflict' && <EuiFlexItem grow={false}><EuiBadge color="danger" iconType="warning" data-test-subj="queue-card-conflict">{t('queue.board.conflict')}</EuiBadge></EuiFlexItem>}
      {sync?.state === 'failed' && <EuiFlexItem grow={false}><EuiBadge color="danger" iconType="error" data-test-subj="queue-card-failed">{t('queue.board.failed')}</EuiBadge></EuiFlexItem>}
    </EuiFlexGroup>
  )

  const customerLine = own ? (
    <EuiText size="s" css={{ overflowWrap: 'anywhere' }}>{ownBadge}</EuiText>
  ) : (
    <EuiText size="s" css={{ overflowWrap: 'anywhere' }}>
      <strong>{customer.customer_number || '—'}</strong>
      {name ? ` · ${name}` : ''}
      {/* §2.8 CreditBadge { credit, user, context }: open or overdue credit (credits.read), or null */}
      {!provisional && <CreditBadge credit={ticket.customer_credit} user={user} context="queue" />}
      {/* R1 ComplianceBadges { compliance, user, context }: regulatory warnings (STAFF), or null */}
      {!provisional && <ComplianceBadges compliance={ticket.compliance} user={user} context="queue" />}
    </EuiText>
  )

  const kilos = ticket.olives_kg != null ? formatKg(ticket.olives_kg) : null
  let details = null
  if (ticket.status === 'milling') {
    details = (
      <>
        <EuiText size="s" color="subdued" data-test-subj="queue-card-details">
          {[kilos, elapsed !== null ? t('queue.board.milling_for', { minutes: elapsed }) : null, endAt ? t('queue.board.end_at', { time: formatTime(endAt) }) : null].filter(Boolean).join(' · ')}
        </EuiText>
        {elapsed !== null && avg ? <EuiProgress size="s" color="accent" value={Math.min(elapsed, avg)} max={avg} aria-label={t('queue.board.milling_progress')} /> : null}
      </>
    )
  } else if (['completed', 'collected'].includes(ticket.status)) {
    const since = ticket.batch?.completed_at && ticket.status === 'completed' ? t('queue.board.ready_since', { time: formatTime(ticket.batch.completed_at) }) : null
    const collectedAt = ticket.status === 'collected' && ticket.updated_at ? t('queue.board.collected_at', { time: formatTime(ticket.updated_at) }) : null
    details = (
      <>
        <EuiText size="s" color="subdued" data-test-subj="queue-card-details">{[kilos, since, collectedAt].filter(Boolean).join(' · ')}</EuiText>
        <div data-test-subj="queue-batch-oil">
          <OilSummary ticket={ticket} batch={ticket.batch} />
        </div>
      </>
    )
  } else {
    details = (
      <EuiText size="s" color="subdued" data-test-subj="queue-card-details">
        {[kilos, prediction?.estimated_start_at ? t('queue.board.eta_start', { time: formatTime(prediction.estimated_start_at) }) : null].filter(Boolean).join(' · ')}
      </EuiText>
    )
  }
  if (ticket.pendingOil) {
    const value = ticket.pendingOil.unit === 'kg' ? kilosText(ticket.pendingOil.value) : litersText(ticket.pendingOil.value)
    details = (
      <>
        {details}
        <EuiText size="xs" color="warning" data-test-subj="queue-card-pending-oil">{t('queue.board.pending_oil', { value })}</EuiText>
      </>
    )
  }

  let action = null
  if (sync?.state === 'conflict') {
    action = (
      <EuiButton fill color="danger" size="m" fullWidth iconType="warning" data-test-subj="queue-card-resolve" onClick={() => act('resolve')} css={target}>
        {t('queue.board.resolve')}
      </EuiButton>
    )
  } else if (primary) {
    action = (
      <>
        <EuiButton
          fill
          size="m"
          fullWidth
          color={primary === 'completed' ? 'success' : 'primary'}
          iconType={primary === 'milling' ? 'play' : primary === 'collected' ? 'check' : undefined}
          isLoading={busy}
          isDisabled={busy || startBlocked}
          data-test-subj={`queue-action-${primary}`}
          onClick={() => act(primary === 'completed' ? 'complete' : 'move', primary)}
          css={target}
        >
          {t(PRIMARY_LABEL[primary])}
        </EuiButton>
        {startBlocked && (
          <EuiText size="xs" color="subdued" data-test-subj="queue-action-reason">
            {t('queue.board.capacity_full', { used: capacity.used, total: capacity.total })}
          </EuiText>
        )}
      </>
    )
  }

  const errorBox = (error || problem) && (
    <>
      <EuiSpacer size="s" />
      <EuiCallOut
        size="s"
        color="danger"
        iconType="error"
        title={error?.message ?? problem.message}
        data-test-subj="queue-card-error"
      >
        <EuiFlexGroup gutterSize="s" wrap responsive={false}>
          {error?.retry && (
            <EuiFlexItem grow={false}>
              <EuiButton size="s" data-test-subj="queue-card-retry" onClick={error.retry} css={target}>{t('queue.board.retry')}</EuiButton>
            </EuiFlexItem>
          )}
          {!error && problem?.kind === 'retrying' && (
            <EuiFlexItem grow={false}>
              <EuiButton size="s" data-test-subj="queue-card-retry" onClick={() => act('retry-op')} css={target}>{t('queue.board.retry_now')}</EuiButton>
            </EuiFlexItem>
          )}
          {!error && problem && (
            <EuiFlexItem grow={false}>
              <EuiButtonEmpty size="s" color="danger" data-test-subj="queue-card-discard" onClick={() => act('discard-op')} css={target}>{t('queue.board.discard')}</EuiButtonEmpty>
            </EuiFlexItem>
          )}
          {error && (
            <EuiFlexItem grow={false}>
              <EuiButtonEmpty size="s" data-test-subj="queue-card-error-dismiss" onClick={() => onDismissError?.(ticket)} css={target}>{t('queue.board.dismiss')}</EuiButtonEmpty>
            </EuiFlexItem>
          )}
        </EuiFlexGroup>
      </EuiCallOut>
    </>
  )

  const common = {
    'data-test-subj': 'queue-ticket-card',
    'data-ticket-id': provisional ? undefined : ticket.id,
    'data-status': ticket.status,
    // the partita a notification points to (QueuePage's focus target), for a few seconds
    'data-highlighted': highlighted ? 'true' : undefined,
    hasBorder: true,
    color: highlighted ? 'primary' : (sync?.state === 'pending' ? 'subdued' : 'plain'),
  }

  if (compact) {
    return (
      <EuiPanel {...common} paddingSize="s">
        <EuiFlexGroup gutterSize="s" alignItems="center" justifyContent="spaceBetween" responsive={false} wrap>
          <EuiFlexItem css={{ minWidth: 0 }}>
            <EuiText size="s" css={{ overflowWrap: 'anywhere' }}>
              <strong>{number}</strong>{own ? ' · ' : ` · ${customer.customer_number || '—'}`}{own && ownBadge}{name && !own ? ` · ${name}` : ''}
            </EuiText>
            {details}
          </EuiFlexItem>
          <EuiFlexItem grow={false}>{badges}</EuiFlexItem>
        </EuiFlexGroup>
        {errorBox}
        <EuiFlexGroup gutterSize="s" alignItems="center" justifyContent="spaceBetween" responsive={false} wrap>
          <EuiFlexItem grow={false}>{slots}</EuiFlexItem>
          <EuiFlexItem grow={false}>{menu}</EuiFlexItem>
        </EuiFlexGroup>
      </EuiPanel>
    )
  }

  return (
    <EuiPanel {...common} paddingSize="m">
      <EuiFlexGroup gutterSize="s" alignItems="center" justifyContent="spaceBetween" responsive={false} wrap>
        <EuiFlexItem grow={false}>
          <EuiTitle size="xs"><h3>{number}</h3></EuiTitle>
        </EuiFlexItem>
        <EuiFlexItem grow={false}>{badges}</EuiFlexItem>
      </EuiFlexGroup>
      {provisional && <EuiText size="xs" color="subdued">{t('queue.board.provisional')}</EuiText>}
      <EuiSpacer size="xs" />
      {customerLine}
      {details}
      {errorBox}
      {action && (
        <>
          <EuiSpacer size="s" />
          {action}
        </>
      )}
      {(slots || menu) && (
        <>
          <EuiSpacer size="s" />
          <EuiFlexGroup gutterSize="s" alignItems="center" justifyContent="spaceBetween" responsive={false} wrap>
            <EuiFlexItem grow={false}>{slots}</EuiFlexItem>
            <EuiFlexItem grow={false}>{menu}</EuiFlexItem>
          </EuiFlexGroup>
        </>
      )}
    </EuiPanel>
  )
}
