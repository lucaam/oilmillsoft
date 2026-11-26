import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { useSearchParams } from 'react-router-dom'
import {
  EuiBadge,
  EuiButton,
  EuiButtonGroup,
  EuiCallOut,
  EuiFlexGroup,
  EuiFlexItem,
  EuiLink,
  EuiPageTemplate,
  EuiSpacer,
  EuiText,
} from '@elastic/eui'
import DataTable from '../components/DataTable'
import useDialog from '../hooks/useDialog'
import useLayoutMode, { TOUCH_TARGET } from '../hooks/useLayoutMode'
import { apiFetch, describeError } from '../lib/api'
import { formatDateTime, formatEuro, formatNumber, formatPricePerKg, formatTime } from '../lib/format'
import undoStore from '../lib/undoStore'
import { useNotificationContext } from '../notifications/NotificationProvider'
import { useConnectivity } from '../offline/ConnectivityProvider'
import { useOnlineOnly } from '../offline/OnlineOnly'
import { registerOutboxEditor } from '../offline/operations'
import { getOutbox } from '../offline/runtime'
import { recall } from '../offline/sessionCache'
import { useOfflineOperation } from '../offline/useOfflineOperation'
// Phase 2 slots (fase-2-funzioni-competitor.md §5.5, fase-2-pagamenti-e-limiti.md §2.8): filled
// by their packages without editing this page. Where each one is mounted is written at the
// mount.
import useReceiptActions from '../features/receipts/useReceiptActions'
import useProvenanceActions from '../features/provenance/useProvenanceActions'
import useCustomerDocumentActions from '../features/compliance/useCustomerDocumentActions'
import CreditBadge from '../features/credits/CreditBadge'
import ComplianceBadges from '../features/compliance/ComplianceBadges'
import AssignCustomerModal from './weighings/AssignCustomerModal'
import ManualWeighingFlyout, { formFromBody } from './weighings/ManualWeighingFlyout'
import { StatusBadge, SyncBadge } from './weighings/WeighingBadges'
import WeighingDetailFlyout from './weighings/WeighingDetailFlyout'
import WeighingAccountPanel from '../features/purchases/WeighingAccountPanel'
import useWeighingsData, { MAX_ROWS, useWeighingSettings } from './weighings/useWeighingsData'
import {
  DEFAULT_PERIOD,
  PERIODS,
  canAssign,
  canDelete,
  canEditPrice,
  canEnqueue,
  canInvalidate,
  canReissue,
  canUnqueue,
  canValidate,
  decorateWeighing,
  groupPendingOperations,
  normalizePeriod,
  permissionsFor,
  provisionalWeighing,
} from './weighings/weighingModel'

const kg = (value) => (value === null || value === undefined || value === '' ? '—' : formatNumber(value, { minimumFractionDigits: 3, maximumFractionDigits: 3 }))
const SOURCES = ['manual', 'scale', 'forklift', 'import']

// The customer of a row: number and name (masked when the data come from the device's cache),
// the weighing's number, and the Phase 2 badges of the customer.
function CustomerCell({ weighing, user, onOpen }) {
  const { t } = useTranslation()
  const label = weighing.customer
    ? weighing.customer_label
    : weighing.pending_customer
      ? t('weighings_lifecycle.pending_customer', { customer: weighing.pending_customer })
      : t('weighings.status_no_customer')
  return (
    <EuiFlexGroup direction="column" gutterSize="xs" responsive={false}>
      <EuiFlexItem grow={false}>
        <EuiText size="s" color={weighing.customer || weighing.pending_customer ? undefined : 'danger'}>
          <EuiLink onClick={() => onOpen(weighing)} data-test-subj="weighing-open-details" color={weighing.customer ? 'primary' : 'danger'}>
            <strong>{label}</strong>
          </EuiLink>
        </EuiText>
      </EuiFlexItem>
      {weighing.customer && !weighing.provisional && (
        <EuiFlexItem grow={false}>
          {/* Slot WP-PAG (features/credits/CreditBadge): { credit, user, context: 'weighing' },
              `customer_credit` of the row (STAFF only); an inline badge or null. */}
          <CreditBadge credit={weighing.customer_credit} user={user} context="weighing" />
          {/* Slot WP-LIM (features/compliance/ComplianceBadges): { compliance, user, context:
              'weighing' }, `compliance` of the row (STAFF only); inline badges or null. */}
          <ComplianceBadges compliance={weighing.compliance} user={user} context="weighing" />
        </EuiFlexItem>
      )}
      <EuiFlexItem grow={false}>
        <EuiText size="xs" color="subdued">
          {weighing.provisional ? t('weighings_lifecycle.provisional_number') : t('weighings.weighing_number', { id: weighing.id })}
          {/* WH-P: the mill's own olives (bought), never the customer's */}
          {weighing.account === 'own' && <> <EuiBadge color="accent" data-test-subj="weighing-own-badge">{t('purchases.account.own')}</EuiBadge></>}
        </EuiText>
      </EuiFlexItem>
    </EuiFlexGroup>
  )
}

function StatusCell({ weighing }) {
  const { t } = useTranslation()
  return (
    <EuiFlexGroup direction="column" gutterSize="xs" alignItems="flexStart" responsive={false}>
      <EuiFlexItem grow={false}><StatusBadge weighing={weighing} /></EuiFlexItem>
      {weighing.is_validated && weighing.validated_by_username && (
        <EuiFlexItem grow={false}><EuiText size="xs">{t('weighings.validated_by', { username: weighing.validated_by_username })}</EuiText></EuiFlexItem>
      )}
      {weighing.queue_ticket_id && (
        <EuiFlexItem grow={false}>
          <EuiText size="xs" color="subdued" data-test-subj="weighing-partita">
            {t('weighings_lifecycle.partita', {
              number: weighing.queue_ticket_number ?? weighing.queue_ticket_id,
              status: weighing.queue_ticket_status ? t(`offline.queue_status.${weighing.queue_ticket_status}`) : '—',
            })}
          </EuiText>
        </EuiFlexItem>
      )}
      {weighing.sync && <EuiFlexItem grow={false}><SyncBadge state={weighing.sync} /></EuiFlexItem>}
    </EuiFlexGroup>
  )
}

// Weighings (docs/specs/fase-2-ux-offline.md §2.3 "Pesate", §2.4, §3.1, §3.7):
// - one list: chips To validate · Without customer · Validated · Queued (with counts), the
//   period read on the server (Today / 7 days / All), the free text on the server, Source and
//   Movement as filters; one primary action per row by state (Assign customer → Validate →
//   Queue), the others in ⋯;
// - the customer is assigned in a modal, the price edited in the detail flyout (If-Match);
// - creating, assigning and validating go through submit() and work offline: the rows show
//   what is waiting on this device, a weighing created offline has a provisional row that can
//   be validated before it is sent. Deletions, prices, the QR link, invalidating and taking a
//   partita out of the queue are online only, with the reason written;
// - /weighings?new=1&customer_id=<id> opens the manual weighing for that customer (the tablet
//   view of the customers links here);
// - the undo of the header is registered only after the server accepted the action.
export default function WeighingsPage({ user }) {
  const { t } = useTranslation()
  const { confirm, dialog } = useDialog()
  const { addToast, focusTarget, clearFocusTarget } = useNotificationContext()
  const { touch } = useLayoutMode()
  const { items: outboxItems, resolveConflict, openOutbox } = useConnectivity()
  const { disabled: offline, reason: offlineReason } = useOnlineOnly()
  const rowOperation = useOfflineOperation()
  const bulkOperation = useOfflineOperation()
  const perms = useMemo(() => permissionsFor(user), [user])
  const [searchParams, setSearchParams] = useSearchParams()
  const period = normalizePeriod(searchParams.get('period'))
  const [search, setSearch] = useState('')
  const data = useWeighingsData({ period, search })
  const { reload } = data
  const settings = useWeighingSettings()
  const [manual, setManual] = useState(null) // { customerId, initialForm, replaceOpId }
  const [assignFor, setAssignFor] = useState(null)
  const [detailId, setDetailId] = useState(null)
  const [busyId, setBusyId] = useState(null)
  const [actionError, setActionError] = useState('')
  const [highlightedId, setHighlightedId] = useState(null)
  const touchCss = touch ? TOUCH_TARGET : undefined

  // --- the link of the tablet view: /weighings?new=1&customer_id=<id> ---
  const wantsNew = searchParams.get('new') === '1'
  const linkedCustomer = searchParams.get('customer_id') || ''
  useEffect(() => {
    if (wantsNew && perms.manage) setManual((current) => current ?? { customerId: linkedCustomer })
  }, [wantsNew, linkedCustomer, perms.manage])
  const closeManual = useCallback(() => {
    setManual(null)
    if (!wantsNew && !linkedCustomer) return
    setSearchParams((previous) => {
      const next = new URLSearchParams(previous)
      next.delete('new')
      next.delete('customer_id')
      return next
    }, { replace: true })
  }, [wantsNew, linkedCustomer, setSearchParams])

  const setPeriod = (next) => setSearchParams((previous) => {
    const params = new URLSearchParams(previous)
    if (next === DEFAULT_PERIOD) params.delete('period')
    else params.set('period', next)
    return params
  }, { replace: true })

  // "Edit" of a manual weighing the server refused (outbox panel): the form as it was sent
  useEffect(() => {
    if (!perms.manage) return undefined
    return registerOutboxEditor('weighing.create_manual', (item) => setManual({ initialForm: formFromBody(item.request?.body), replaceOpId: item.id }))
  }, [perms.manage])

  // a notification about a weighing: its row is highlighted and scrolled into view
  useEffect(() => {
    if (!focusTarget || focusTarget.type !== 'weighing') return undefined
    const id = focusTarget.id
    setHighlightedId(id)
    const scroll = window.setTimeout(() => {
      document.querySelector(`[data-weighing-id="${id}"]`)?.scrollIntoView?.({ behavior: 'smooth', block: 'center' })
    }, 100)
    const timer = window.setTimeout(() => {
      setHighlightedId(null)
      clearFocusTarget()
    }, 6000)
    return () => {
      window.clearTimeout(scroll)
      window.clearTimeout(timer)
    }
  }, [focusTarget, clearFocusTarget])

  // --- the rows: the server's weighings with what waits on this device ---
  const pending = useMemo(() => groupPendingOperations(outboxItems), [outboxItems])
  const rows = useMemo(() => {
    const known = new Set(data.weighings.map((weighing) => String(weighing.id)))
    const provisional = pending.creations
      // a creation answered meanwhile: the row of the server takes its place
      .filter((item) => !(item.result?.id != null && known.has(String(item.result.id))))
      .map((item) => provisionalWeighing(item, {
        t,
        items: pending.byCreation.get(item.id),
        customer: recall('customers', item.request?.body?.customer_id),
      }))
    const real = data.weighings.map((weighing) => decorateWeighing(weighing, { t, items: pending.byId.get(String(weighing.id)) }))
    return [...provisional, ...real]
  }, [data.weighings, pending, t])

  // what the outbox sent is on the server now: read it again
  const waiting = pending.creations.length + Array.from(pending.byId.values()).reduce((sum, list) => sum + list.length, 0)
    + Array.from(pending.byCreation.values()).reduce((sum, list) => sum + list.length, 0)
  const previousWaiting = useRef(waiting)
  useEffect(() => {
    if (waiting < previousWaiting.current) reload({ quiet: true })
    previousWaiting.current = waiting
  }, [waiting, reload])

  const detail = detailId === null ? null : rows.find((row) => String(row.id) === String(detailId)) ?? null
  const openDetail = useCallback((weighing) => setDetailId(weighing.id), [])

  // --- Phase 2 slots: their row actions, their modal or flyout, and the weighing just created ---
  // Slot WP-RIC (features/receipts/useReceiptActions), WP-PROV
  // (features/provenance/useProvenanceActions) and ADM-1 (features/compliance/
  // useCustomerDocumentActions, the customer's DDT): ({ user, onChanged }) -> { actions, element,
  // onWeighingCreated }. `actions` are appended to the row actions (⋯), `element` is rendered at
  // the end of the page, `onWeighingCreated(weighing)` runs after a manual weighing the server
  // accepted: provenance first, then the customer's document, then the receipt (which prints
  // the provenance).
  // Only for a creation answered while the operator is here: a manual weighing created OFFLINE
  // (queued in the outbox) never calls it, not even when the outbox sends it later. Its modal
  // would open by surprise, maybe on another page or for another operator's moment; the slot
  // offers the same through its row actions (provenance, receipt) once the weighing is listed.
  const receiptActions = useReceiptActions({ user, onChanged: reload })
  const provenanceActions = useProvenanceActions({ user, onChanged: reload })
  const customerDocumentActions = useCustomerDocumentActions({ user, onChanged: reload })
  const announceWeighingCreated = async (weighing) => {
    for (const feature of [provenanceActions, customerDocumentActions, receiptActions]) {
      try {
        await feature.onWeighingCreated(weighing)
      } catch (featureError) {
        console.error(featureError) // a feature that fails never makes the creation look failed
      }
    }
  }

  // --- actions ---
  // one row action at a time (a ref: two quick taps happen before the state updates)
  const busyRef = useRef(false)
  const runAction = async (weighing, fallbackKey, task) => {
    if (busyRef.current) return
    busyRef.current = true
    setBusyId(weighing.id)
    setActionError('')
    try {
      await task()
    } catch (error) {
      setActionError(describeError(error, t(fallbackKey)))
    } finally {
      busyRef.current = false
      setBusyId(null)
    }
  }

  // the answer of submit(): ok (the server answered), queued (waits on this device), conflict
  // (the ConflictModal opens by itself); null for a second press while the first was in flight
  const afterSubmit = async (result, onOk) => {
    if (!result) return
    if (result.ok) onOk?.(result)
    else if (result.queued) addToast({ title: t('weighings_lifecycle.queued_toast'), color: 'warning', iconType: 'clock' })
    await reload({ quiet: true })
  }

  const weighingRef = (weighing) => (weighing.provisional
    ? { weighingOpId: weighing.opId }
    : { weighingId: weighing.id, version: weighing.version ?? null })

  const validate = (weighing) => runAction(weighing, 'weighings.validate_failed', async () => {
    const result = await rowOperation.submit('weighing.validate', weighingRef(weighing))
    await afterSubmit(result, ({ alreadyApplied }) => {
      // the undo (invalidation) is the office's: the forklift would get a 403
      if (!alreadyApplied && perms.invalidate && !weighing.provisional) {
        undoStore.setLastAction({
          type: 'weighing_validate',
          page: 'weighings',
          weighingId: weighing.id,
          description: t('weighings_lifecycle.undo_validation', { id: weighing.id }),
          undo: { endpoint: `/weighings/${weighing.id}/invalidate/`, method: 'POST' },
        })
      }
    })
  })

  const enqueue = (weighing) => runAction(weighing, 'weighings.enqueue_failed', async () => {
    // a customer change still waiting: the partita would go to the server's customer
    if (weighing.pending_customer) return
    if (!perms.queue) {
      // the forklift: the weighing's own action, online only (the queue is not its)
      await apiFetch(`/weighings/${weighing.id}/enqueue/`, { method: 'POST' })
      addToast({ title: t('weighings_lifecycle.enqueued'), color: 'success' })
      await reload({ quiet: true })
      return
    }
    // after a validation still waiting on this device, never before it (§3.3)
    const dependsOn = (weighing.syncItems || []).filter((item) => item.type === 'weighing.validate').map((item) => item.id)
    const result = await rowOperation.submit('queue.enqueue_weighings', {
      customerId: weighing.customer.id,
      customerNumber: weighing.customer.customer_number ?? null,
      weighingIds: [weighing.id],
    }, { dependsOn })
    await afterSubmit(result, ({ data: answer }) => {
      addToast({ title: t('weighings_lifecycle.enqueued'), color: 'success' })
      if (answer?.event_id) {
        undoStore.setLastAction({
          type: 'weighing_enqueue',
          page: 'weighings',
          weighingId: weighing.id,
          description: t('weighings_lifecycle.undo_enqueue', { number: answer.queue_number ?? '—' }),
          undo: { endpoint: '/queue-tickets/undo/', method: 'POST', body: { event_id: answer.event_id } },
        })
      }
    })
  })

  const unqueue = async (weighing) => {
    const number = weighing.queue_ticket_number ?? weighing.queue_ticket_id
    const ok = await confirm(t('weighings_lifecycle.unqueue_confirm', { number }), {
      title: t('weighings_lifecycle.unqueue_title', { number }),
      confirmText: t('weighings.unqueue'),
      danger: true,
    })
    if (!ok) return
    await runAction(weighing, 'weighings_lifecycle.unqueue_error', async () => {
      const answer = await apiFetch(`/queue-tickets/${weighing.queue_ticket_id}/remove/`, { method: 'POST' })
      if (answer?.event_id) {
        undoStore.setLastAction({
          type: 'weighing_unqueue',
          page: 'weighings',
          description: t('weighings_lifecycle.undo_unqueue', { number }),
          undo: { endpoint: '/queue-tickets/undo/', method: 'POST', body: { event_id: answer.event_id } },
        })
      }
      await reload({ quiet: true })
    })
  }

  const invalidate = async (weighing) => {
    // it takes the weighing out of its partita (a partita left empty is removed)
    if (weighing.queue_ticket_id) {
      const ok = await confirm(t('weighings_lifecycle.invalidate_confirm', { number: weighing.queue_ticket_number ?? weighing.queue_ticket_id }), {
        title: t('weighings.invalidate'),
        confirmText: t('weighings.invalidate'),
        danger: true,
      })
      if (!ok) return
    }
    await runAction(weighing, 'weighings.invalidate_failed', async () => {
      await apiFetch(`/weighings/${weighing.id}/invalidate/`, { method: 'POST' })
      undoStore.setLastAction({
        type: 'weighing_invalidate',
        page: 'weighings',
        weighingId: weighing.id,
        description: t('weighings_lifecycle.undo_invalidation', { id: weighing.id }),
        undo: { endpoint: `/weighings/${weighing.id}/validate/`, method: 'POST' },
      })
      await reload({ quiet: true })
    })
  }

  // A customer's name unlock can be blocked by someone else's wrong guesses (the QR is on the
  // public TV): a new link clears it. The old QR stops working.
  const reissue = (weighing) => runAction(weighing, 'weighings_reissue.error', async () => {
    await apiFetch(`/weighings/${weighing.id}/reissue-public-link/`, { method: 'POST' })
    addToast({ title: t('weighings_reissue.done'), color: 'success' })
    await reload({ quiet: true })
  })

  const remove = async (weighing) => {
    const ok = await confirm(t('weighings.delete_confirm'), { title: t('weighings.delete_title'), confirmText: t('weighings.delete'), danger: true })
    if (!ok) return
    await runAction(weighing, 'weighings_lifecycle.delete_error', async () => {
      // no "recreate" undo: it made a new, different weighing (the deletion is audited, with a
      // snapshot of the deleted one, for the office)
      await apiFetch(`/weighings/${weighing.id}/`, { method: 'DELETE' })
      if (String(detailId) === String(weighing.id)) setDetailId(null)
      await reload({ quiet: true })
    })
  }

  const onCreated = async (result) => {
    const replaced = manual?.replaceOpId
    closeManual()
    if (replaced) getOutbox().discard(replaced).catch(() => undefined)
    if (result.ok && result.data?.id) {
      const id = result.data.id
      // the undo deletes it: the office's (the forklift never deletes, §1 roles)
      if (perms.price) {
        undoStore.setLastAction({
          type: 'weighing_create',
          page: 'weighings',
          weighingId: id,
          description: t('weighings.undo_create', { id }),
          undo: { endpoint: `/weighings/${id}/`, method: 'DELETE' },
        })
      }
      addToast({ title: t('weighings_lifecycle.created', { id }), color: 'success' })
      // not awaited: the list refreshes while a flyout or a modal of a feature stays open
      announceWeighingCreated(result.data)
    } else if (result.queued) {
      addToast({ title: t('weighings_lifecycle.queued_toast'), color: 'warning', iconType: 'clock' })
    }
    await reload({ quiet: true })
  }

  const onAssigned = async (result) => {
    setAssignFor(null)
    if (result?.ok) addToast({ title: t('weighings_lifecycle.assigned', { customer: result.customerNumber ?? result.data?.customer?.customer_number ?? '—' }), color: 'success' })
    else if (result?.queued) addToast({ title: t('weighings_lifecycle.queued_toast'), color: 'warning', iconType: 'clock' })
    await reload({ quiet: true })
  }

  // --- the one primary action of a row, by state (§2.3): Assign customer → Validate → Queue ---
  const busyRow = (weighing) => busyId !== null && String(busyId) === String(weighing.id)
  const primaryFor = (weighing) => {
    const conflict = (weighing.syncItems || []).find((item) => (item.displayState ?? item.state) === 'conflict')
    if (conflict) {
      return { id: 'resolve', name: t('weighings_lifecycle.resolve'), icon: 'warning', color: 'danger', onClick: () => resolveConflict(conflict.id), 'data-test-subj': 'weighing-resolve' }
    }
    if (weighing.sync === 'failed') {
      return { id: 'outbox', name: t('weighings_lifecycle.open_outbox'), icon: 'list', color: 'danger', onClick: () => openOutbox(), 'data-test-subj': 'weighing-open-outbox' }
    }
    if (!weighing.customer && !weighing.pending_customer && canAssign(perms, weighing)) {
      return { id: 'assign', name: t('weighings.assign_customer'), icon: 'user', onClick: () => setAssignFor(weighing), 'data-test-subj': 'weighing-assign' }
    }
    if (canValidate(perms, weighing)) {
      return { id: 'validate', name: t('weighings.validate'), icon: 'check', color: 'success', onClick: () => validate(weighing), 'data-test-subj': 'weighing-validate' }
    }
    // never while an assign_customer of this weighing waits (pending_customer): see canEnqueue
    if (canEnqueue(perms, weighing) || (perms.queue && weighing.pending_validation && !weighing.provisional && !weighing.queue_ticket_id && weighing.customer && !weighing.pending_customer)) {
      // the forklift's enqueue is the weighing's own endpoint, online only
      const onlineOnly = !perms.queue
      return {
        id: 'enqueue',
        name: onlineOnly && offline ? `${t('weighings.enqueue')} (${offlineReason})` : t('weighings.enqueue'),
        icon: 'sortRight',
        onClick: () => enqueue(weighing),
        onlineOnly,
        'data-test-subj': 'weighing-enqueue',
      }
    }
    return null
  }
  const tablePrimaryAction = (weighing) => {
    const action = primaryFor(weighing)
    if (!action) return null
    return {
      ...action,
      isLoading: busyRow(weighing),
      isDisabled: (busyId !== null && !busyRow(weighing)) || (action.onlineOnly && offline),
    }
  }

  // --- the other actions (⋯) ---
  // online only: disabled without the server, the reason in the label (no tooltip on touch)
  const onlineLabel = (label) => (offline ? `${label} (${offlineReason})` : label)
  const idle = (weighing) => !busyRow(weighing)
  const secondaryFor = (weighing) => [
    canAssign(perms, weighing) && (weighing.customer || weighing.pending_customer)
      && { id: 'change-customer', label: t('weighings.change_customer'), icon: 'user', onClick: () => setAssignFor(weighing) },
    canEditPrice(perms, weighing) && { id: 'edit-price', label: t('weighings_lifecycle.edit_price'), icon: 'money', onlineOnly: true, onClick: () => openDetail(weighing) },
    canUnqueue(perms, weighing) && { id: 'unqueue', label: t('weighings.unqueue'), icon: 'logOut', color: 'warning', onlineOnly: true, onClick: () => unqueue(weighing) },
    canInvalidate(perms, weighing) && { id: 'invalidate', label: t('weighings.invalidate'), icon: 'cross', color: 'warning', onlineOnly: true, onClick: () => invalidate(weighing) },
    canReissue(perms, weighing) && { id: 'reissue-public-link', label: t('weighings_reissue.action'), icon: 'refresh', onlineOnly: true, onClick: () => reissue(weighing) },
    canDelete(perms, weighing) && { id: 'delete', label: t('weighings.delete'), icon: 'trash', color: 'danger', onlineOnly: true, onClick: () => remove(weighing) },
  ].filter(Boolean)

  const secondaryIds = ['change-customer', 'edit-price', 'unqueue', 'invalidate', 'reissue-public-link', 'delete']
  // label and EUI icon of each action: names EUI knows (an unknown one, such as the old
  // `currency` or `exit`, is drawn as a broken <img> and fails the table's prop types)
  const ACTION_TEXT = {
    'change-customer': ['weighings.change_customer', 'user'],
    'edit-price': ['weighings_lifecycle.edit_price', 'money'],
    unqueue: ['weighings.unqueue', 'logOut'],
    invalidate: ['weighings.invalidate', 'cross'],
    'reissue-public-link': ['weighings_reissue.action', 'refresh'],
    delete: ['weighings.delete', 'trash'],
  }
  const ONLINE_ONLY = new Set(['edit-price', 'unqueue', 'invalidate', 'reissue-public-link', 'delete'])
  const COLORS = { unqueue: 'warning', invalidate: 'warning', delete: 'danger' }
  const find = (weighing, id) => secondaryFor(weighing).find((action) => action.id === id)
  const rowActions = [
    {
      name: t('weighings_lifecycle.details'),
      description: t('weighings_lifecycle.details_description'),
      type: 'button',
      icon: 'inspect',
      'data-test-subj': 'weighing-details',
      onClick: (weighing) => openDetail(weighing),
    },
    ...secondaryIds.map((id) => {
      const [labelKey, icon] = ACTION_TEXT[id]
      const label = t(labelKey)
      return {
        name: ONLINE_ONLY.has(id) ? onlineLabel(label) : label,
        description: id === 'reissue-public-link' ? t('weighings_reissue.description') : label,
        type: 'button',
        icon,
        color: COLORS[id],
        'data-test-subj': `weighing-${id}`,
        available: (weighing) => Boolean(find(weighing, id)),
        enabled: (weighing) => idle(weighing) && !(ONLINE_ONLY.has(id) && offline),
        onClick: (weighing) => find(weighing, id)?.onClick(),
      }
    }),
    // Slot actions (WP-RIC, WP-PROV, ADM-1): each decides its own availability
    ...receiptActions.actions,
    ...provenanceActions.actions,
    ...customerDocumentActions.actions,
  ]

  // The slot actions (WP-RIC receipt, WP-PROV provenance, ADM-1 customer's document) in the
  // detail flyout: the same EuiTableActions the row offers, as labelled buttons with their own
  // data-test-subj (`receipt-open`, `prov-open`, `custdoc-open`). Their modal or flyout replaces the detail (one flyout at a
  // time, no focus trap over another), like when they are opened from the row.
  const slotActions = [...receiptActions.actions, ...provenanceActions.actions, ...customerDocumentActions.actions]
  const ofRow = (field, weighing) => (typeof field === 'function' ? field(weighing) : field)
  const slotDetailActions = (weighing) => slotActions
    .filter((action) => !action.available || action.available(weighing))
    .map((action, index) => {
      const testSubj = ofRow(action['data-test-subj'], weighing)
      return {
        id: testSubj || `slot-${index}`,
        testSubj,
        label: ofRow(action.name, weighing),
        icon: ofRow(action.icon, weighing),
        color: ofRow(action.color, weighing),
        isDisabled: !idle(weighing) || (action.enabled ? !action.enabled(weighing) : false),
        onClick: () => {
          setDetailId(null)
          action.onClick?.(weighing)
        },
      }
    })

  // the detail flyout: the primary action and the others as labelled buttons
  const detailActions = detail ? [
    ...(() => {
      const primary = primaryFor(detail)
      return primary ? [{ id: primary.id, label: primary.name, icon: primary.icon, color: primary.color, primary: true, onClick: primary.onClick, onlineOnly: primary.onlineOnly, isLoading: busyRow(detail), isDisabled: !idle(detail) }] : []
    })(),
    ...secondaryFor(detail)
      .filter((action) => action.id !== 'edit-price') // the editor is in the flyout itself
      .map((action) => ({ ...action, isDisabled: !idle(detail) })),
    ...slotDetailActions(detail),
  ] : []

  // --- bulk actions ---
  const reportFailures = (failures, titleKey) => {
    if (failures.length === 0) return
    addToast({ title: t(titleKey, { count: failures.length }), text: describeError(failures[0], t('weighings.request_failed')), color: 'danger' })
  }

  const bulkValidate = async (selected, clearSelection) => {
    const targets = selected.filter((weighing) => canValidate(perms, weighing))
    if (targets.length === 0) {
      addToast({ title: t('weighings.bulk_validate_title'), text: t('weighings.bulk_validate_none'), color: 'warning' })
      return
    }
    // one after the other: the validations of a mill never raced each other on the server
    const failures = []
    let queued = 0
    for (const weighing of targets) {
      try {
        const result = await bulkOperation.submit('weighing.validate', weighingRef(weighing))
        if (result?.queued) queued += 1
      } catch (error) {
        failures.push(error)
      }
    }
    reportFailures(failures, 'weighings.bulk_validate_failed')
    if (queued > 0) addToast({ title: t('weighings_lifecycle.bulk_queued', { count: queued }), color: 'warning', iconType: 'clock' })
    clearSelection()
    await reload({ quiet: true })
  }

  const bulkDelete = async (selected, clearSelection) => {
    if (offline) {
      addToast({ title: t('weighings.bulk_delete'), text: offlineReason, color: 'warning' })
      return
    }
    const targets = selected.filter((weighing) => canDelete(perms, weighing))
    if (targets.length === 0) {
      addToast({ title: t('weighings.bulk_delete_title'), text: t('weighings_lifecycle.bulk_delete_none'), color: 'warning' })
      return
    }
    const ok = await confirm(t('weighings.bulk_delete_confirm', { count: targets.length }), { title: t('weighings.bulk_delete_title'), confirmText: t('weighings.delete'), danger: true })
    if (!ok) return
    const failures = []
    for (const weighing of targets) {
      try {
        await apiFetch(`/weighings/${weighing.id}/`, { method: 'DELETE' })
      } catch (error) {
        failures.push(error)
      }
    }
    reportFailures(failures, 'weighings.bulk_delete_failed')
    clearSelection()
    await reload({ quiet: true })
  }

  const bulkActions = perms.manage ? [
    { name: t('weighings.bulk_validate'), icon: 'check', color: 'success', 'data-test-subj': 'weighings-bulk-validate', onClick: bulkValidate },
    ...(perms.price ? [{ name: t('weighings.bulk_delete'), icon: 'trash', color: 'danger', 'data-test-subj': 'weighings-bulk-delete', onClick: bulkDelete, disabled: offline, disabledReason: offlineReason }] : []),
  ] : []

  // --- chips, filters, columns ---
  const counts = useMemo(() => {
    const result = { unvalidated: 0, no_customer: 0, validated: 0, queued: 0 }
    rows.forEach((row) => {
      result[row.status_key] += 1
      if (row.in_queue) result.queued += 1
    })
    return result
  }, [rows])
  const quickFilters = [
    { id: 'unvalidated', label: t('weighings.filter_unvalidated'), clause: 'status_key:unvalidated', count: counts.unvalidated },
    { id: 'no_customer', label: t('weighings.filter_no_customer'), clause: 'status_key:no_customer', count: counts.no_customer },
    { id: 'validated', label: t('weighings_lifecycle.filter_validated'), clause: 'status_key:validated', count: counts.validated },
    { id: 'queued', label: t('weighings_lifecycle.filter_queued'), clause: 'is:in_queue', count: counts.queued },
  ]
  const filters = [
    {
      type: 'field_value_selection',
      field: 'source_key',
      name: t('weighings.source'),
      multiSelect: false,
      options: SOURCES.map((value) => ({ value, name: t(`public_weighing.source_${value}`) })),
    },
    {
      type: 'field_value_selection',
      field: 'movement_key',
      name: t('weighings.movement_type'),
      multiSelect: false,
      options: [
        { value: 'entry', name: t('weighings.type_entry') },
        { value: 'exit', name: t('weighings.type_exit') },
      ],
    },
  ]

  const columns = [
    {
      field: 'customer_label',
      name: t('weighings.customer'),
      hideable: false,
      mobileOptions: { header: false, enlarge: true },
      render: (_value, weighing) => <CustomerCell weighing={weighing} user={user} onOpen={openDetail} />,
    },
    { field: 'occurred_at', name: t('weighings.occurred_at'), dataType: 'date', render: (value) => formatDateTime(value) },
    { field: 'net_kg', name: t('weighings.net_kg'), dataType: 'number', align: 'right', render: (value) => kg(value) },
    { field: 'tare_kg', name: t('weighings.tare_kg'), dataType: 'number', align: 'right', render: (value) => kg(value) },
    { field: 'gross_kg', name: t('weighings_lifecycle.gross_kg'), dataType: 'number', align: 'right', defaultHidden: true, render: (value) => kg(value) },
    { field: 'box_count', name: t('weighings.box_count'), dataType: 'number', align: 'right', defaultHidden: true, render: (value) => value ?? '—' },
    { field: 'source_key', name: t('weighings.source'), render: (value) => (value ? t(`public_weighing.source_${value}`) : '—') },
    { field: 'movement_key', name: t('weighings.movement_type'), defaultHidden: true, render: (value) => t(value === 'exit' ? 'weighings.type_exit' : 'weighings.type_entry') },
    // prices are the office's: the forklift never sees them (§1 roles)
    ...(perms.price ? [{
      field: 'price_value',
      name: t('weighings.price_column'),
      dataType: 'number',
      align: 'right',
      render: (_value, weighing) => {
        if (weighing.provisional) return '—'
        const text = (
          <>
            {formatPricePerKg(weighing.applied_price_per_kg)}
            {weighing.amount && <><br /><EuiText size="xs" color="subdued" component="span">{formatEuro(weighing.amount)}</EuiText></>}
          </>
        )
        return canEditPrice(perms, weighing)
          ? <EuiLink onClick={() => openDetail(weighing)} data-test-subj="weighing-price-open">{text}</EuiLink>
          : <span data-test-subj="weighing-price-text">{text}</span>
      },
    }] : []),
    { field: 'status_label', name: t('weighings.status'), hideable: false, render: (_value, weighing) => <StatusCell weighing={weighing} /> },
  ]

  // --- header and toolbar ---
  const periodToolbar = (
    <EuiFlexGroup gutterSize="s" alignItems="center" wrap responsive={false}>
      <EuiFlexItem grow={false}>
        <EuiButtonGroup
          legend={t('weighings_lifecycle.period')}
          buttonSize={touch ? 'm' : 's'}
          idSelected={period}
          onChange={setPeriod}
          options={PERIODS.map((id) => ({ id, label: t(`weighings_lifecycle.period_${id}`), 'data-test-subj': `weighings-period-${id}` }))}
          data-test-subj="weighings-period"
          css={touch ? { '.euiButtonGroupButton': TOUCH_TARGET } : undefined}
        />
      </EuiFlexItem>
      {data.truncated && (
        <EuiFlexItem grow={false}>
          <EuiText size="xs" color="subdued" data-test-subj="weighings-truncated">
            {t('weighings_lifecycle.truncated', { shown: MAX_ROWS, total: data.total })}
          </EuiText>
        </EuiFlexItem>
      )}
    </EuiFlexGroup>
  )

  const description = data.lastUpdated
    ? t('weighings_lifecycle.summary', { count: rows.length, time: formatTime(data.lastUpdated) })
    : t('weighings_lifecycle.summary_loading')

  return (
    <>
      {dialog}
      <EuiPageTemplate.Header
        pageTitle={t('nav.weighings')}
        description={description}
        rightSideItems={[
          ...(perms.manage ? [(
            <EuiButton
              key="manual"
              fill
              iconType="plus"
              size={touch ? 'm' : 's'}
              onClick={() => setManual({ customerId: '' })}
              data-test-subj="manual-weighing-open"
              css={touchCss}
            >
              {t('weighings.manual_open')}
            </EuiButton>
          )] : []),
          <EuiButton
            key="refresh"
            iconType="refresh"
            size={touch ? 'm' : 's'}
            onClick={() => reload()}
            isLoading={data.loading}
            data-test-subj="weighings-refresh"
            css={touchCss}
          >
            {t('weighings.refresh')}
          </EuiButton>,
        ]}
      />

      <EuiPageTemplate.Section>
        {actionError && (
          <>
            <EuiCallOut color="danger" iconType="error" title={actionError} onDismiss={() => setActionError('')} data-test-subj="weighings-error" />
            <EuiSpacer size="m" />
          </>
        )}
        <DataTable
          tableId="weighings"
          urlState
          searchMode="server"
          onQueryChange={({ text }) => setSearch(text.trim())}
          searchProps={{ placeholder: t('weighings.search'), 'aria-label': t('weighings.search') }}
          toolbar={periodToolbar}
          quickFilters={quickFilters}
          filters={filters}
          loading={data.loading}
          error={data.error ? describeError(data.error, t('weighings.load_failed')) : null}
          onRetry={() => reload()}
          stale={data.savedAt}
          items={rows}
          columns={columns}
          primaryAction={tablePrimaryAction}
          actions={rowActions}
          bulkActions={bulkActions}
          rowHeader="customer_label"
          caption={t('weighings.caption')}
          initialSort={{ field: 'occurred_at', direction: 'desc' }}
          noItemsMessage={t(period === 'all' ? 'weighings.none' : 'weighings_lifecycle.none_in_period')}
          rowProps={(weighing) => ({
            'data-weighing-id': weighing.id,
            'data-test-subj': weighing.provisional ? `weighing-row-pending-${weighing.opId}` : `weighing-row-${weighing.source_ref || weighing.id}`,
            isSelected: highlightedId !== null && String(highlightedId) === String(weighing.id),
          })}
        />
      </EuiPageTemplate.Section>

      {manual && perms.manage && (
        <ManualWeighingFlyout
          settings={settings}
          initialCustomerId={manual.customerId}
          initialForm={manual.initialForm}
          onClose={closeManual}
          onDone={onCreated}
        />
      )}
      {assignFor && (
        <AssignCustomerModal weighing={assignFor} onClose={() => setAssignFor(null)} onDone={onAssigned} />
      )}
      {detail && (
        <WeighingDetailFlyout
          weighing={detail}
          perms={perms}
          actions={detailActions}
          onClose={() => setDetailId(null)}
          onPriceSaved={() => reload({ quiet: true })}
        >
          {/* WH-P WeighingAccountPanel { weighing, user, onChanged }: own or third party, before the validation (purchases.write), or null */}
          <WeighingAccountPanel weighing={detail} user={user} onChanged={() => reload({ quiet: true })} />
        </WeighingDetailFlyout>
      )}
      {/* Slot elements (WP-RIC modal, WP-PROV flyout, ADM-1 modal): rendered at the end of the page */}
      {receiptActions.element}
      {provenanceActions.element}
      {customerDocumentActions.element}
    </>
  )
}
