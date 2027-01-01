import { useTranslation } from 'react-i18next'
import { ActionIcon, Box, Button, Divider, Group, Menu, Paper, Progress, Stack, Text, Title, Tooltip, VisuallyHidden } from '@mantine/core'
import { IconAlertTriangle, IconArrowLeft, IconCheck, IconClock, IconDatabase, IconDots, IconInfoCircle, IconList, IconPencil, IconPlayerPlay, IconTrash } from '@tabler/icons-react'
import { can } from '../../capabilities'
import { formatDate, formatKg, formatTime, toNumber } from '../../lib/format'
import { useOnlineOnly } from '../../offline/OnlineOnly'
import { errorCodeMessage } from '../../lib/api'
import { ErrorAlert, StatusBadge } from '../../ui'
import OilSummary from '../../features/oil/OilSummary'
import { kilosText, litersText } from '../../features/oil/oilYield'
import ChargesButton from '../../features/pricing/ChargesButton'
import DeliveryButton from '../../features/molenda/DeliveryButton'
import QueueProvenanceBadges from '../../features/provenance/QueueProvenanceBadges'
import NotifyActions from '../../features/notifications/NotifyActions'
import CreditBadge from '../../features/credits/CreditBadge'
import RecordPaymentButton from '../../features/credits/RecordPaymentButton'
import ComplianceBadges from '../../features/compliance/ComplianceBadges'
import { codeLabel } from '../../features/compliance/complianceModel'
import OilCorrectionAction from '../../features/compliance/OilCorrectionAction'
import DestinationBadge from '../../features/stock/DestinationBadge'
import { isOwnPartita } from '../../features/purchases/purchasesModel'
import { dueState, isRemovable, menuMoves, millingMinutes, needsConfirmation, primaryMove } from './queueModel'
import classes from './TicketCard.module.css'

const PRIMARY_LABEL = { queued: 'queue.board.put_in_queue', milling: 'queue.board.start', completed: 'queue.board.complete', collected: 'queue.board.collect' }
const DUE_TONE = { overdue: 'danger', today: 'warning', soon: 'warning', later: 'neutral' }

// The text of a move in the "⋯" menu, from the state it leaves.
function moveLabel(t, ticket, move) {
  const key = `queue.board.move.${ticket.status}_${move}`
  return t(key, { defaultValue: t('queue.board.move_to', { status: t(`queue.status.${move}`) }) })
}

// Why the server did not take this device's operation yet, or null: a 5xx, a timeout or a
// throttle is retried by itself; waiting offline is no error.
function syncProblem(t, sync) {
  const last = sync?.item?.lastError
  if (sync?.state === 'failed') {
    // the reason without its own full stop: the sentence ends with one
    const reason = (errorCodeMessage(last?.code) ?? (last?.status ? `HTTP ${last.status}` : t('queue.board.sync_unknown'))).replace(/\.\s*$/, '')
    return { kind: 'failed', message: t('queue.board.sync_failed', { reason }) }
  }
  if (sync?.state === 'pending' && last && (last.status >= 500 || last.status === 408 || last.status === 429)) {
    return { kind: 'retrying', message: t('queue.board.sync_retrying', { status: last.status }) }
  }
  return null
}

// One partita on the board: number, customer, kilos and the times of its lane, ONE primary action
// (from allowed_transitions), the other moves in the "⋯" menu, the errors of its own operations
// and the state of this device's operations on it. `compact`: a row of the collected lane.
// `handledRefusal`: a refusal the page is handling (the milling start guard asking for a reason):
// the outbox's failed operation behind it is not shown.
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
  const offline = useOnlineOnly()
  const handled = Boolean(handledRefusal) && ticket.sync?.state === 'failed' && ticket.sync.item?.lastError?.code === handledRefusal
  const sync = handled ? null : (ticket.sync ?? null)
  const provisional = Boolean(ticket.provisional)
  const milled = ['completed', 'collected'].includes(ticket.status)
  const canManage = can(user, 'queue.manage')
  // the mill's own partita: no customer, none of the customer's actions
  const own = isOwnPartita(ticket)
  const customer = ticket.customer || {}
  const name = customer.full_name || customer.masked || ''
  const ownBadge = own && <StatusBadge tone="neutral" component="span" data-test-subj="queue-card-own">{t('purchases.account.own')}</StatusBadge>
  const ownTank = own && milled && ticket.batch?.storage_tank
    ? <StatusBadge variant="outline" leftSection={<IconDatabase size={12} />} data-test-subj="queue-card-own-tank">{t('purchases.partite.tank_badge', { tank: ticket.batch.storage_tank.code })}</StatusBadge>
    : null
  const number = ticket.queue_number != null ? `#${ticket.queue_number}` : '#—'

  const primary = provisional || !canManage ? null : primaryMove(ticket)
  const startBlocked = primary === 'milling' && capacity?.full
  const due = dueState(ticket, now)
  const elapsed = ticket.status === 'milling' ? millingMinutes(ticket, now) : null
  const avg = toNumber(avgMillingMinutes)
  // the server's estimate of the state the card shows: none while a move waits on this device
  const estimate = prediction?.status === ticket.status ? prediction : null
  const endAt = ticket.status === 'milling' && estimate?.estimated_end_at ? new Date(estimate.estimated_end_at) : null
  // a milling longer than the estimate ends "a momenti", never at a time already past
  let endText = null
  if (endAt) endText = endAt > now ? t('queue.board.end_at', { time: formatTime(endAt) }) : t('queue.board.end_soon')
  const problem = syncProblem(t, sync)
  const act = (kind, extra) => onAction?.(kind, ticket, extra)

  // --- the "⋯" menu: the other moves of the server, then the page's own actions ---
  const reason = (text) => text && <Text size="xs" c="dimmed">{text}</Text>
  const menuItems = []
  if (canManage && !provisional) {
    for (const move of menuMoves(ticket)) {
      const blocked = move === 'milling' && capacity?.full
      menuItems.push(
        <Menu.Item
          key={move}
          leftSection={move === 'milling' ? <IconPlayerPlay size={16} /> : <IconArrowLeft size={16} />}
          data-test-subj={`queue-menu-${move}`}
          disabled={busy || blocked}
          onClick={() => act('move', move)}
        >
          {moveLabel(t, ticket, move)}
          {blocked && reason(t('queue.board.capacity_full', { used: capacity.used, total: capacity.total }))}
        </Menu.Item>,
      )
    }
    if (milled && ticket.batch?.id) {
      menuItems.push(
        <Menu.Item key="edit-oil" leftSection={<IconPencil size={16} />} data-test-subj="queue-menu-edit-oil" disabled={busy} onClick={() => act('edit-oil')}>
          {t('queue.board.edit_oil')}
        </Menu.Item>,
      )
    }
    if (isRemovable(ticket) && !sync) {
      menuItems.push(
        <Menu.Item key="remove" color="red" leftSection={<IconTrash size={16} />} data-test-subj="queue-menu-remove" disabled={busy || offline.disabled} onClick={() => act('remove')}>
          {t('queue.remove')}
          {offline.disabled && reason(offline.reason)}
        </Menu.Item>,
      )
    }
    if (can(user, 'weighings.manage') && (ticket.weighings || []).length > 0) {
      menuItems.push(
        <Menu.Item key="weighings" leftSection={<IconList size={16} />} data-test-subj="queue-menu-weighings" disabled={offline.disabled} onClick={() => act('weighings')}>
          {t('queue.board.weighings', { count: ticket.weighings.length })}
          {offline.disabled && reason(offline.reason)}
        </Menu.Item>,
      )
    }
  }

  const menu = menuItems.length > 0 && (
    // the dialog an item opens takes the focus: the menu must not give it back to its button
    <Menu position="bottom-end" withinPortal returnFocus={false}>
      <Menu.Target>
        <ActionIcon variant="default" aria-label={t('queue.board.more_for', { number })} data-test-subj="queue-card-menu">
          <IconDots size={18} />
        </ActionIcon>
      </Menu.Target>
      <Menu.Dropdown data-test-subj="queue-card-menu-panel">{menuItems}</Menu.Dropdown>
    </Menu>
  )

  // --- the actions of a partita known to the server (the customer's: never on an own partita) ---
  const slots = !provisional && (
    <Group gap="xs" align="center" wrap="wrap">
      {!own && (
        <>
          <ChargesButton ticket={ticket} user={user} onChanged={onChanged} />
          <DeliveryButton ticket={ticket} user={user} onChanged={onChanged} />
          <RecordPaymentButton ticket={ticket} user={user} onChanged={onChanged} />
          <NotifyActions ticket={ticket} user={user} />
        </>
      )}
      {milled && <OilCorrectionAction ticket={ticket} user={user} onChanged={onChanged} />}
    </Group>
  )

  const badges = (
    <Group gap={4} align="center" justify="flex-end" wrap="wrap">
      {!provisional && <QueueProvenanceBadges provenance={ticket.provenance} />}
      {!provisional && milled && !own && <DestinationBadge ticket={ticket} user={user} onChanged={onChanged} />}
      {!provisional && ownTank}
      {needsConfirmation(ticket.status) && <StatusBadge tone="info" data-test-subj="queue-card-to-confirm">{t('queue.board.to_confirm')}</StatusBadge>}
      {due && (
        <StatusBadge tone={DUE_TONE[due]} variant={due === 'later' ? 'outline' : 'light'} data-test-subj="queue-card-due" data-due={due}>
          {due === 'later' || due === 'soon' ? t(`queue.board.due_${due}`, { date: formatDate(ticket.milling_due_date) }) : t(`queue.board.due_${due}`)}
        </StatusBadge>
      )}
      {sync?.state === 'pending' && <StatusBadge tone="warning" leftSection={<IconClock size={12} />} data-test-subj="queue-card-pending">{t('queue.board.pending')}</StatusBadge>}
      {sync?.state === 'conflict' && <StatusBadge tone="danger" leftSection={<IconAlertTriangle size={12} />} data-test-subj="queue-card-conflict">{t('queue.board.conflict')}</StatusBadge>}
      {sync?.state === 'failed' && <StatusBadge tone="danger" leftSection={<IconAlertTriangle size={12} />} data-test-subj="queue-card-failed">{t('queue.board.failed')}</StatusBadge>}
    </Group>
  )

  // the regulatory warnings that matter now as badges; the informative ones (a profile to
  // complete) as one icon, or every card would carry the same badge
  const compliance = Array.isArray(ticket.compliance) ? ticket.compliance : []
  const complianceNow = compliance.filter((code) => code?.severity !== 'info')
  const complianceInfo = compliance.filter((code) => code?.code && code.severity === 'info')
  const infoText = complianceInfo.map((code) => codeLabel(t, code)).join(' · ')
  const customerLine = own ? (
    <Text size="sm" style={{ overflowWrap: 'anywhere' }}>{ownBadge}</Text>
  ) : (
    <Text size="md" component="div" style={{ overflowWrap: 'anywhere' }}>
      <strong>{customer.customer_number || '—'}</strong>
      {name ? ` · ${name}` : ''}
      {!provisional && <CreditBadge credit={ticket.customer_credit} user={user} context="queue" />}
      {!provisional && <ComplianceBadges compliance={complianceNow} user={user} context="queue" />}
      {!provisional && complianceInfo.length > 0 && can(user, 'compliance.read') && (
        <Tooltip label={infoText}>
          <Box component="span" tabIndex={0} aria-label={infoText} c="dimmed" ml={4} style={{ display: 'inline-flex', verticalAlign: 'middle' }} data-test-subj="queue-card-compliance-info">
            <IconInfoCircle size={18} />
          </Box>
        </Tooltip>
      )}
    </Text>
  )

  const kilos = ticket.olives_kg != null ? formatKg(ticket.olives_kg) : null
  const line = ticket.batch?.line ? t('queue.board.on_line', { line: ticket.batch.line.code }) : null
  const detailText = (parts) => <Text size="sm" data-test-subj="queue-card-details">{parts.filter(Boolean).join(' · ')}</Text>
  let details
  if (ticket.status === 'milling') {
    details = (
      <>
        {detailText([kilos, line, elapsed !== null ? t('queue.board.milling_for', { minutes: elapsed }) : null, endText])}
        {elapsed !== null && avg ? <Progress size="sm" color="var(--app-progress-secondary)" value={(Math.min(elapsed, avg) / avg) * 100} aria-label={t('queue.board.milling_progress')} /> : null}
      </>
    )
  } else if (milled) {
    const since = ticket.batch?.completed_at && ticket.status === 'completed' ? t('queue.board.ready_since', { time: formatTime(ticket.batch.completed_at) }) : null
    const collectedAt = ticket.status === 'collected' && ticket.updated_at ? t('queue.board.collected_at', { time: formatTime(ticket.updated_at) }) : null
    details = (
      <>
        {detailText([kilos, line, since, collectedAt])}
        <div data-test-subj="queue-batch-oil">
          <OilSummary ticket={ticket} batch={ticket.batch} />
        </div>
      </>
    )
  } else {
    details = detailText([kilos, estimate?.estimated_start_at ? t('queue.board.eta_start', { time: formatTime(estimate.estimated_start_at) }) : null])
  }
  if (ticket.pendingOil) {
    const value = ticket.pendingOil.unit === 'kg' ? kilosText(ticket.pendingOil.value) : litersText(ticket.pendingOil.value)
    details = (
      <>
        {details}
        <Text size="xs" c="var(--app-text-warning)" data-test-subj="queue-card-pending-oil">{t('queue.board.pending_oil', { value })}</Text>
      </>
    )
  }

  let action = null
  if (sync?.state === 'conflict') {
    action = (
      <Button variant="light" color="red" fullWidth leftSection={<IconAlertTriangle size={18} />} data-test-subj="queue-card-resolve" onClick={() => act('resolve')}>
        {t('queue.board.resolve')}
      </Button>
    )
  } else if (primary) {
    const reasonId = startBlocked ? `queue-action-reason-${ticket.id}` : undefined
    action = (
      <Stack gap={4}>
        <Button
          variant="light"
          fullWidth
          aria-describedby={reasonId}
          leftSection={primary === 'milling' ? <IconPlayerPlay size={18} /> : primary === 'collected' ? <IconCheck size={18} /> : undefined}
          loading={busy}
          disabled={busy || startBlocked}
          data-test-subj={`queue-action-${primary}`}
          onClick={() => act(primary === 'completed' ? 'complete' : 'move', primary)}
        >
          {t(PRIMARY_LABEL[primary])}
        </Button>
        {/* the lane says it once; here it is the button's description */}
        {startBlocked && (
          <VisuallyHidden id={reasonId} data-test-subj="queue-action-reason">
            {t('queue.board.capacity_full', { used: capacity.used, total: capacity.total })}
          </VisuallyHidden>
        )}
      </Stack>
    )
  }

  const errorBox = (error || problem) && (
    <ErrorAlert error={error?.message ?? problem.message} onRetry={error?.retry} retryTestSubj="queue-card-retry" data-test-subj="queue-card-error">
      <Group gap="xs" mt="xs" wrap="wrap">
        {!error && problem?.kind === 'retrying' && <Button variant="default" data-test-subj="queue-card-retry" onClick={() => act('retry-op')}>{t('queue.board.retry_now')}</Button>}
        {!error && problem && <Button variant="subtle" color="red" data-test-subj="queue-card-discard" onClick={() => act('discard-op')}>{t('queue.board.discard')}</Button>}
        {error && <Button variant="subtle" data-test-subj="queue-card-error-dismiss" onClick={() => onDismissError?.(ticket)}>{t('queue.board.dismiss')}</Button>}
      </Group>
    </ErrorAlert>
  )

  const common = {
    className: classes.card,
    'data-test-subj': 'queue-ticket-card',
    'data-ticket-id': provisional ? undefined : ticket.id,
    'data-status': ticket.status,
    // the partita a notification points to, for a few seconds
    'data-highlighted': highlighted ? 'true' : undefined,
    withBorder: true,
    bg: highlighted ? 'var(--app-selection)' : (sync?.state === 'pending' ? 'var(--mantine-color-default-hover)' : undefined),
  }
  // the actions and the menu wrap together across the card's width: none is squeezed to an ellipsis
  const footer = (slots || menu) && (
    <>
      <Divider />
      <Group gap="xs" align="center" wrap="wrap">
        {slots}
        {menu && <Box ml="auto">{menu}</Box>}
      </Group>
    </>
  )

  if (compact) {
    return (
      <Paper {...common} p="xs">
        <Stack gap={6}>
          <Group gap="xs" align="center" justify="space-between" wrap="wrap">
            <Box miw={0} flex={1}>
              <Text size="sm" style={{ overflowWrap: 'anywhere' }}>
                <strong>{number}</strong>{own ? ' · ' : ` · ${customer.customer_number || '—'}`}{own && ownBadge}{name && !own ? ` · ${name}` : ''}
              </Text>
              {details}
            </Box>
            {badges}
          </Group>
          {errorBox}
          {footer}
        </Stack>
      </Paper>
    )
  }

  return (
    <Paper {...common} p="sm">
      <Stack gap={6}>
        <Group gap="xs" align="center" justify="space-between" wrap="wrap">
          <Title order={3} size="h2" lh={1}>{number}</Title>
          {badges}
        </Group>
        {provisional && <Text size="xs" c="dimmed">{t('queue.board.provisional')}</Text>}
        {customerLine}
        {details}
        {errorBox}
        {action}
        {footer}
      </Stack>
    </Paper>
  )
}
