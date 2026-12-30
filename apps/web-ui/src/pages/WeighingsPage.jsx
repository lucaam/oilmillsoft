import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { useSearchParams } from 'react-router-dom'
import { Anchor, Button, Group, Stack, Text } from '@mantine/core'
import {
  IconAlertTriangle,
  IconArrowRight,
  IconCheck,
  IconCurrencyEuro,
  IconEye,
  IconListDetails,
  IconLogout,
  IconPlus,
  IconRefresh,
  IconTrash,
  IconUser,
  IconX,
} from '@tabler/icons-react'
import { apiFetch, describeError } from '../lib/api'
import { formatDateTime, formatEuro, formatPricePerKg, formatTime, formatWeight } from '../lib/format'
import undoStore, { withUndo } from '../lib/undoStore'
import { useNotificationContext } from '../notifications/NotificationProvider'
import { useConnectivity } from '../offline/ConnectivityProvider'
import { useOnlineOnly } from '../offline/OnlineOnly'
import { enqueueTarget, registerOutboxEditor } from '../offline/operations'
import { getOutbox } from '../offline/runtime'
import { recall } from '../offline/sessionCache'
import { useOfflineOperation } from '../offline/useOfflineOperation'
import { ROUTES, canAccess } from '../routes'
import { ConfirmModal, DataTable, EmptyState, ErrorAlert, Page, StatusBadge, notify } from '../ui'
import useReceiptActions from '../features/receipts/useReceiptActions'
import useProvenanceActions from '../features/provenance/useProvenanceActions'
import useCustomerDocumentActions from '../features/compliance/useCustomerDocumentActions'
import CreditBadge from '../features/credits/CreditBadge'
import ComplianceBadges from '../features/compliance/ComplianceBadges'
import AssignCustomerModal from './weighings/AssignCustomerModal'
import EnqueueTargetModal from './weighings/EnqueueTargetModal'
import ManualWeighingFlyout, { formFromBody } from './weighings/ManualWeighingFlyout'
import { SyncBadge, WeighingStatusBadge } from './weighings/WeighingBadges'
import WeighingDetailFlyout from './weighings/WeighingDetailFlyout'
import WeighingAccountPanel from '../features/purchases/WeighingAccountPanel'
import { errorText as purchasesErrorText } from '../features/purchases/purchasesApi'
import useWeighingsData, { MAX_ROWS, usePartitaJoinMode, useWeighingSettings } from './weighings/useWeighingsData'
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
  keptPrices,
  linkReissued,
  normalizePeriod,
  permissionsFor,
  provisionalWeighing,
} from './weighings/weighingModel'

const kg = (value) => (value === null || value === undefined || value === '' ? '—' : formatWeight(value))
const SOURCES = ['manual', 'scale', 'forklift', 'import']
const AUDIT_ROUTE = ROUTES.find((route) => route.id === 'audit')
// the row a notification points at
const HIGHLIGHT = { background: 'var(--app-selection)' }

// The customer of a row: number and name (masked when the data come from the device's cache),
// the weighing's number, and the customer's credit and compliance badges.
function CustomerCell({ weighing, user, onOpen }) {
  const { t } = useTranslation()
  const label = weighing.customer
    ? weighing.customer_label
    : weighing.pending_customer
      ? t('weighings_lifecycle.pending_customer', { customer: weighing.pending_customer })
      : t('weighings.status_no_customer')
  return (
    <Stack gap={2} align="flex-start">
      <Anchor
        component="button"
        type="button"
        size="sm"
        fw={700}
        ta="left"
        c={weighing.customer || weighing.pending_customer ? undefined : 'red'}
        onClick={() => onOpen(weighing)}
        data-test-subj="weighing-open-details"
      >
        {label}
      </Anchor>
      {!weighing.customer && weighing.raw?.unmatched_customer_code && (
        <Text size="xs" c="red" data-test-subj="weighing-unmatched-code">
          {t('weighings_lifecycle.unmatched_code', { code: weighing.raw.unmatched_customer_code })}
        </Text>
      )}
      {weighing.customer && !weighing.provisional && (
        <Group gap={4} wrap="wrap">
          <CreditBadge credit={weighing.customer_credit} user={user} context="weighing" />
          {/* the warnings in the row; the informative codes (a profile to complete) in the detail */}
          <ComplianceBadges compliance={weighing.compliance?.filter((code) => code?.severity !== 'info')} user={user} context="weighing" />
        </Group>
      )}
      <Group gap={4} wrap="nowrap">
        <Text size="xs" c="dimmed">
          {weighing.provisional ? t('weighings_lifecycle.provisional_number') : t('weighings.weighing_number', { id: weighing.id })}
        </Text>
        {/* the mill's own olives (bought), never the customer's */}
        {weighing.account === 'own' && <StatusBadge tone="neutral" size="xs" data-test-subj="weighing-own-badge">{t('purchases.account.own')}</StatusBadge>}
      </Group>
    </Stack>
  )
}

function StatusCell({ weighing }) {
  const { t } = useTranslation()
  return (
    <Stack gap={2} align="flex-start">
      <WeighingStatusBadge weighing={weighing} />
      {weighing.is_validated && weighing.validated_by_username && (
        <Text size="xs">{t('weighings.validated_by', { username: weighing.validated_by_username })}</Text>
      )}
      {weighing.queue_ticket_id && (
        <Text size="xs" c="dimmed" data-test-subj="weighing-partita">
          {t('weighings_lifecycle.partita', {
            number: weighing.queue_ticket_number ?? weighing.queue_ticket_id,
            status: weighing.queue_ticket_status ? t(`offline.queue_status.${weighing.queue_ticket_status}`) : '—',
          })}
        </Text>
      )}
      {weighing.sync && <SyncBadge state={weighing.sync} />}
    </Stack>
  )
}

// The weighings: chips To validate · Without customer · Validated · Queued, the period read on
// the server (Today / 7 days / All), the free text on the server, Source and Movement as
// filters, one primary action per row by state (Assign customer → Validate → Queue), the others
// in ⋯. Creating, assigning and validating go through submit() and work offline: the rows show
// what waits on this device, and a weighing created offline has a provisional row that can be
// validated before it is sent. Deletions, prices, the QR link, invalidating and taking a
// partita out of the queue are online only.
// /weighings?new=1&customer_id=<id> opens the manual weighing for that customer (the tablet
// view of the customers links here). The undo is registered only after the server accepted.
export default function WeighingsPage({ user }) {
  const { t } = useTranslation()
  const { focusTarget, clearFocusTarget } = useNotificationContext()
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
  const [enqueueFor, setEnqueueFor] = useState(null)
  const joinMode = usePartitaJoinMode(perms.manage)
  const [detailId, setDetailId] = useState(null)
  const [busyId, setBusyId] = useState(null)
  const [actionError, setActionError] = useState('')
  const [highlightedId, setHighlightedId] = useState(null)
  // the confirmation on screen: confirm() resolves true or false when it closes
  const [dialog, setDialog] = useState(null)
  const answerDialog = useRef(null)
  const confirm = (message, { title, confirmText, danger = false }) => new Promise((resolve) => {
    answerDialog.current = resolve
    setDialog({ message, title, confirmText, danger })
  })
  const closeDialog = (ok) => {
    setDialog(null)
    answerDialog.current?.(ok)
    answerDialog.current = null
  }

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

  // A notification about a weighing (focus target { type: 'weighing', id }): its row is
  // highlighted and scrolled into view. One the list has not loaded (another day) is read by id,
  // then the list shows every period, searched for its reference or its customer's number.
  const focusId = focusTarget?.type === 'weighing' && focusTarget.id != null ? String(focusTarget.id) : null
  const focusListed = focusId !== null && data.weighings.some((weighing) => String(weighing.id) === focusId)
  const [focusSearch, setFocusSearch] = useState(null) // { id, text }
  const focusSearched = focusSearch !== null && focusSearch.id === focusId
  const searchedListLoaded = focusSearched && !data.loading && !data.error
    && data.params?.period === 'all' && data.params?.search === focusSearch.text
  const showAllPeriods = useRef(null)
  showAllPeriods.current = () => setPeriod('all')
  useEffect(() => {
    if (!focusListed) return undefined
    setHighlightedId(focusId)
    const scroll = window.setTimeout(() => {
      document.querySelector(`[data-weighing-id="${focusId}"]`)?.scrollIntoView?.({ behavior: 'smooth', block: 'center' })
    }, 100)
    const timer = window.setTimeout(() => {
      setHighlightedId(null)
      setFocusSearch(null)
      clearFocusTarget()
    }, 6000)
    return () => {
      window.clearTimeout(scroll)
      window.clearTimeout(timer)
    }
  }, [focusListed, focusId, clearFocusTarget])
  useEffect(() => {
    if (focusId === null || focusListed || focusSearched || data.loading) return undefined
    const controller = new AbortController()
    apiFetch(`/weighings/${focusId}/`, { signal: controller.signal })
      .then((weighing) => {
        setFocusSearch({ id: focusId, text: weighing?.source_ref || weighing?.customer?.customer_number || '' })
        showAllPeriods.current()
      })
      .catch((error) => {
        if (error?.name === 'AbortError') return
        clearFocusTarget()
        if (error?.status === 404) notify.warning(t('weighings_lifecycle.focus_not_found', { id: focusId }))
        else setActionError(describeError(error, t('weighings_lifecycle.focus_failed', { id: focusId })))
      })
    return () => controller.abort()
  }, [focusId, focusListed, focusSearched, data.loading, clearFocusTarget, t])
  // the list searched for it came back without it (deleted meanwhile, past the rows read)
  useEffect(() => {
    if (!searchedListLoaded || focusListed) return
    setFocusSearch(null)
    clearFocusTarget()
    notify.warning(t('weighings_lifecycle.focus_not_found', { id: focusId }))
  }, [searchedListLoaded, focusListed, focusId, clearFocusTarget, t])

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

  // --- the features of a weighing: receipt, provenance, the customer's document ---
  // ({ user, onChanged }) -> { actions, element, onWeighingCreated }: their actions go in the
  // row's ⋯ and in the detail, their element at the end of the page. onWeighingCreated runs
  // only for a manual weighing answered while the operator is here (provenance, then the
  // document, then the receipt that prints the provenance): one created offline would open a
  // modal by surprise later, so it gets the same from the row actions once it is listed.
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
  // the refusals of an own weighing's olive intake (approved, settled, paid...) as the purchases page words them
  const refusalText = (error, fallbackKey) => (String(error?.code ?? '').startsWith('intake_')
    ? purchasesErrorText(error, fallbackKey, { user })
    : describeError(error, t(fallbackKey)))
  // one row action at a time (a ref: two quick taps happen before the state updates)
  const busyRef = useRef(false)
  const runAction = async (weighing, fallbackKey, task) => {
    if (busyRef.current) return
    busyRef.current = true
    setBusyId(weighing.id)
    setActionError('')
    try {
      await withUndo(task)
    } catch (error) {
      setActionError(refusalText(error, fallbackKey))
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
    else if (result.queued) notify.warning(t('weighings_lifecycle.queued_toast'))
    await reload({ quiet: true })
  }

  const weighingRef = (weighing) => (weighing.provisional
    ? { weighingOpId: weighing.opId }
    : { weighingId: weighing.id, version: weighing.version ?? null })

  // what the operator can do about it: the list price from the detail, or an administrator's (a
  // validated weighing's price is theirs)
  const keptPriceFix = (weighing) => (canEditPrice(perms, { ...weighing, provisional: false })
    ? t('weighings_lifecycle.manual_price_kept_fix')
    : t('weighings_lifecycle.manual_price_kept_ask'))
  const warnKeptPrices = (data) => keptPrices(data).forEach((warning) => notify.warning(
    t('weighings_lifecycle.manual_price_kept_title'),
    `${t('weighings_lifecycle.manual_price_kept', { id: data.id, manual: formatPricePerKg(warning.manual), list: formatPricePerKg(warning.list) })} ${keptPriceFix(data)}`,
  ))

  const validate = (weighing) => runAction(weighing, 'weighings.validate_failed', async () => {
    const result = await rowOperation.submit('weighing.validate', weighingRef(weighing))
    await afterSubmit(result, ({ alreadyApplied, data: answer }) => {
      warnKeptPrices(answer)
      // the settings' automatic enqueue: the partita it joined or made, and the undo of that enqueue
      // (the queue's operators': the forklift would get a 403)
      const enqueued = answer?.queue
      if (enqueued) {
        const number = enqueued.queue_number ?? '—'
        notify.success(t(enqueued.attached ? 'weighings_lifecycle.validated_attached' : 'weighings_lifecycle.validated_enqueued', { id: weighing.id, number }))
        if (perms.queue && enqueued.event_id) {
          undoStore.setLastAction({
            type: 'weighing_enqueue',
            page: 'weighings',
            weighingId: weighing.id,
            description: enqueued.attached ? t('weighings_lifecycle.undo_attach', { number }) : t('weighings_lifecycle.undo_enqueue', { number }),
            undo: { endpoint: '/queue-tickets/undo/', method: 'POST', body: { event_id: enqueued.event_id } },
          })
        }
        return
      }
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

  // `attached`: the weighing joined a partita already in the queue, and the undo takes it out
  // of that partita only
  const announceEnqueued = (answer) => notify.success(answer?.attached
    ? t('weighings_lifecycle.attached', { number: answer.queue_number ?? '—' })
    : t('weighings_lifecycle.enqueued'))

  // `target`: 'new' or the id of a partita the operator chose; null leaves it to the server's rule
  const sendEnqueue = (weighing, target) => runAction(weighing, 'weighings.enqueue_failed', async () => {
    if (!perms.queue) {
      // the forklift: the weighing's own action, online only (the queue is not its)
      announceEnqueued(await apiFetch(`/weighings/${weighing.id}/enqueue/`, { method: 'POST', body: enqueueTarget(target) }))
      await reload({ quiet: true })
      return
    }
    // after a validation still waiting on this device, never before it
    const dependsOn = (weighing.syncItems || []).filter((item) => item.type === 'weighing.validate').map((item) => item.id)
    const result = await rowOperation.submit('queue.enqueue_weighings', {
      customerId: weighing.customer.id,
      customerNumber: weighing.customer.customer_number ?? null,
      weighingIds: [weighing.id],
      target,
    }, { dependsOn })
    await afterSubmit(result, ({ data: answer }) => {
      announceEnqueued(answer)
      if (answer?.event_id) {
        const number = answer.queue_number ?? '—'
        undoStore.setLastAction({
          type: 'weighing_enqueue',
          page: 'weighings',
          weighingId: weighing.id,
          description: answer.attached ? t('weighings_lifecycle.undo_attach', { number }) : t('weighings_lifecycle.undo_enqueue', { number }),
          undo: { endpoint: '/queue-tickets/undo/', method: 'POST', body: { event_id: answer.event_id } },
        })
      }
    })
  })

  const enqueue = (weighing) => {
    // a customer change still waiting: the partita would go to the server's customer
    if (weighing.pending_customer) return
    // rows from the device's snapshot have no partite: the server's rule decides, or a new one
    const offlineChoice = perms.queue && Boolean(data.savedAt)
    if (!offlineChoice && !weighing.joinable_partite?.length) {
      sendEnqueue(weighing, null)
      return
    }
    // the operator chooses (the modal replaces the detail)
    setDetailId(null)
    setEnqueueFor({ weighing, offline: offlineChoice })
  }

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
  // public TV): a new link clears it. The old QR stops working and the PIN is deleted.
  const reissue = async (weighing) => {
    const ok = await confirm(t('weighings_reissue.description'), {
      title: t('weighings_reissue.action'),
      confirmText: t('weighings_reissue.action'),
      danger: true,
    })
    if (!ok) return
    await runAction(weighing, 'weighings_reissue.error', async () => {
      await apiFetch(`/weighings/${weighing.id}/reissue-public-link/`, { method: 'POST' })
      notify.success(t('weighings_reissue.done'))
      await reload({ quiet: true })
    })
  }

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
      // the undo deletes it: the office's (the forklift never deletes)
      if (perms.price) {
        undoStore.setLastAction({
          type: 'weighing_create',
          page: 'weighings',
          weighingId: id,
          description: t('weighings.undo_create', { id }),
          undo: { endpoint: `/weighings/${id}/`, method: 'DELETE' },
        })
      }
      notify.success(t('weighings_lifecycle.created', { id }))
      // not awaited: the list refreshes while a flyout or a modal of a feature stays open
      announceWeighingCreated(result.data)
    } else if (result.queued) {
      notify.warning(t('weighings_lifecycle.queued_toast'))
    }
    await reload({ quiet: true })
  }

  const onAssigned = async (result) => {
    const before = assignFor
    setAssignFor(null)
    if (result?.ok) {
      notify.success(t('weighings_lifecycle.assigned', { customer: result.customerNumber ?? result.data?.customer?.customer_number ?? '—' }))
      warnKeptPrices(result.data)
      if (linkReissued(before, result.data)) receiptActions.onCustomerChanged(result.data)
    } else if (result?.queued) notify.warning(t('weighings_lifecycle.queued_toast'))
    await reload({ quiet: true })
  }

  // --- the one primary action of a row, by state: Assign customer → Validate → Queue ---
  const busyRow = (weighing) => busyId !== null && String(busyId) === String(weighing.id)
  const primaryFor = (weighing) => {
    const conflict = (weighing.syncItems || []).find((item) => (item.displayState ?? item.state) === 'conflict')
    if (conflict) {
      return { id: 'resolve', name: t('weighings_lifecycle.resolve'), icon: IconAlertTriangle, color: 'red', onClick: () => resolveConflict(conflict.id), 'data-test-subj': 'weighing-resolve' }
    }
    if (weighing.sync === 'failed') {
      return { id: 'outbox', name: t('weighings_lifecycle.open_outbox'), icon: IconListDetails, color: 'red', onClick: () => openOutbox(), 'data-test-subj': 'weighing-open-outbox' }
    }
    if (!weighing.customer && !weighing.pending_customer && canAssign(perms, weighing)) {
      return { id: 'assign', name: t('weighings.assign_customer'), icon: IconUser, onClick: () => setAssignFor(weighing), 'data-test-subj': 'weighing-assign' }
    }
    if (canValidate(perms, weighing)) {
      return { id: 'validate', name: t('weighings.validate'), icon: IconCheck, onClick: () => validate(weighing), 'data-test-subj': 'weighing-validate' }
    }
    // never while an assign_customer of this weighing waits (pending_customer): see canEnqueue
    if (canEnqueue(perms, weighing) || (perms.queue && weighing.pending_validation && !weighing.provisional && !weighing.queue_ticket_id && weighing.customer && !weighing.pending_customer)) {
      // the forklift's enqueue is the weighing's own endpoint, online only
      const onlineOnly = !perms.queue
      return {
        id: 'enqueue',
        name: onlineOnly && offline ? `${t('weighings.enqueue')} (${offlineReason})` : t('weighings.enqueue'),
        icon: IconArrowRight,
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
  // each action once: its label key, icon and colour, and whether it needs the server
  const SECONDARY = {
    'change-customer': { labelKey: 'weighings.change_customer', icon: IconUser },
    'edit-price': { labelKey: 'weighings_lifecycle.edit_price', icon: IconCurrencyEuro, onlineOnly: true },
    unqueue: { labelKey: 'weighings.unqueue', icon: IconLogout, color: 'yellow', onlineOnly: true },
    invalidate: { labelKey: 'weighings.invalidate', icon: IconX, color: 'yellow', onlineOnly: true },
    'reissue-public-link': { labelKey: 'weighings_reissue.action', icon: IconRefresh, onlineOnly: true },
    delete: { labelKey: 'weighings.delete', icon: IconTrash, color: 'red', onlineOnly: true },
  }
  const secondary = (id, onClick) => ({ id, label: t(SECONDARY[id].labelKey), icon: SECONDARY[id].icon, color: SECONDARY[id].color, onlineOnly: SECONDARY[id].onlineOnly, onClick })
  const secondaryFor = (weighing) => [
    canAssign(perms, weighing) && (weighing.customer || weighing.pending_customer) && secondary('change-customer', () => setAssignFor(weighing)),
    canEditPrice(perms, weighing) && secondary('edit-price', () => openDetail(weighing)),
    canUnqueue(perms, weighing) && secondary('unqueue', () => unqueue(weighing)),
    canInvalidate(perms, weighing) && secondary('invalidate', () => invalidate(weighing)),
    canReissue(perms, weighing) && secondary('reissue-public-link', () => reissue(weighing)),
    canDelete(perms, weighing) && secondary('delete', () => remove(weighing)),
  ].filter(Boolean)

  const find = (weighing, id) => secondaryFor(weighing).find((action) => action.id === id)
  const rowActions = [
    {
      name: t('weighings_lifecycle.details'),
      description: t('weighings_lifecycle.details_description'),
      type: 'button',
      icon: IconEye,
      'data-test-subj': 'weighing-details',
      onClick: (weighing) => openDetail(weighing),
    },
    ...Object.entries(SECONDARY).map(([id, { labelKey, icon, color, onlineOnly }]) => {
      const label = t(labelKey)
      return {
        name: onlineOnly ? onlineLabel(label) : label,
        description: id === 'reissue-public-link' ? t('weighings_reissue.description') : label,
        type: 'button',
        icon,
        color,
        'data-test-subj': `weighing-${id}`,
        available: (weighing) => Boolean(find(weighing, id)),
        enabled: (weighing) => idle(weighing) && !(onlineOnly && offline),
        onClick: (weighing) => find(weighing, id)?.onClick(),
      }
    }),
    // each feature decides its own availability
    ...receiptActions.actions,
    ...provenanceActions.actions,
    ...customerDocumentActions.actions,
  ]

  // The features' actions in the detail drawer, as labelled buttons with their own subjects
  // (`receipt-open`, `prov-open`, `custdoc-open`). Their modal or drawer replaces the detail:
  // one at a time, no focus trap over another.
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
        icon: action.icon, // a component: never called with the row
        color: ofRow(action.color, weighing),
        isDisabled: !idle(weighing) || (action.enabled ? !action.enabled(weighing) : false),
        onClick: () => {
          setDetailId(null)
          action.onClick?.(weighing)
        },
      }
    })

  // the detail drawer: the primary action and the others as labelled buttons
  const detailActions = detail ? [
    ...(() => {
      const primary = primaryFor(detail)
      return primary ? [{ id: primary.id, label: primary.name, icon: primary.icon, color: primary.color, primary: true, onClick: primary.onClick, onlineOnly: primary.onlineOnly, isLoading: busyRow(detail), isDisabled: !idle(detail) }] : []
    })(),
    ...secondaryFor(detail)
      .filter((action) => action.id !== 'edit-price') // the editor is in the drawer itself
      .map((action) => ({ ...action, isDisabled: !idle(detail) })),
    ...slotDetailActions(detail),
  ] : []

  // --- bulk actions ---
  const reportFailures = (failures, titleKey) => {
    if (failures.length === 0) return
    notify.error(t(titleKey, { count: failures.length }), null, { message: describeError(failures[0], t('weighings.request_failed')) })
  }

  const bulkValidate = async (selected, clearSelection) => {
    const targets = selected.filter((weighing) => canValidate(perms, weighing))
    if (targets.length === 0) {
      notify.warning(t('weighings.bulk_validate_title'), t('weighings.bulk_validate_none'))
      return
    }
    // one after the other: the validations of a mill never raced each other on the server
    const failures = []
    const kept = []
    // the partite the settings' automatic enqueue made or joined, by id
    const partite = new Map()
    let queued = 0
    for (const weighing of targets) {
      try {
        const result = await bulkOperation.submit('weighing.validate', weighingRef(weighing))
        if (result?.queued) queued += 1
        if (result?.ok && keptPrices(result.data).length > 0) kept.push(result.data)
        const enqueued = result?.ok ? result.data?.queue : null
        if (enqueued?.queue_ticket_id != null) partite.set(enqueued.queue_ticket_id, enqueued.queue_number ?? '—')
      } catch (error) {
        failures.push(error)
      }
    }
    reportFailures(failures, 'weighings.bulk_validate_failed')
    if (queued > 0) notify.warning(t('weighings_lifecycle.bulk_queued', { count: queued }))
    // no undo of its own: N enqueues are N events, each undone from the activity log
    if (partite.size > 0) {
      const numbers = [...partite.values()].map((number) => t('weighings_lifecycle.partita_number', { number })).join(', ')
      notify.success(
        t('weighings_lifecycle.bulk_enqueued', { count: partite.size, numbers }),
        perms.queue && canAccess(AUDIT_ROUTE, user?.role, user) ? t('weighings_lifecycle.bulk_enqueued_undo') : null,
      )
    }
    if (kept.length > 0) {
      notify.warning(t('weighings_lifecycle.manual_price_kept_title'),
        `${t('weighings_lifecycle.manual_price_kept_bulk', { count: kept.length, ids: kept.map((weighing) => weighing.id).join(', ') })} ${keptPriceFix(kept[0])}`)
    }
    clearSelection()
    await reload({ quiet: true })
  }

  const bulkDelete = async (selected, clearSelection) => {
    if (offline) {
      notify.warning(t('weighings.bulk_delete'), offlineReason)
      return
    }
    const targets = selected.filter((weighing) => canDelete(perms, weighing))
    if (targets.length === 0) {
      notify.warning(t('weighings.bulk_delete_title'), t('weighings_lifecycle.bulk_delete_none'))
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
    { name: t('weighings.bulk_validate'), icon: IconCheck, 'data-test-subj': 'weighings-bulk-validate', onClick: bulkValidate },
    ...(perms.price ? [{ name: t('weighings.bulk_delete'), icon: IconTrash, color: 'red', 'data-test-subj': 'weighings-bulk-delete', onClick: bulkDelete, disabled: offline, disabledReason: offlineReason }] : []),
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
    // the phone's card keeps customer, time, net, price and status: the rest is in the detail
    { field: 'tare_kg', name: t('weighings.tare_kg'), dataType: 'number', align: 'right', mobileOptions: { show: false }, render: (value) => kg(value) },
    { field: 'gross_kg', name: t('weighings_lifecycle.gross_kg'), dataType: 'number', align: 'right', defaultHidden: true, mobileOptions: { show: false }, render: (value) => kg(value) },
    { field: 'box_count', name: t('weighings.box_count'), dataType: 'number', align: 'right', defaultHidden: true, mobileOptions: { show: false }, render: (value) => value ?? '—' },
    { field: 'source_key', name: t('weighings.source'), mobileOptions: { show: false }, render: (value) => (value ? t(`public_weighing.source_${value}`) : '—') },
    { field: 'movement_key', name: t('weighings.movement_type'), defaultHidden: true, mobileOptions: { show: false }, render: (value) => t(value === 'exit' ? 'weighings.type_exit' : 'weighings.type_entry') },
    // prices are the office's: the forklift never sees them
    ...(perms.price ? [{
      field: 'price_value',
      name: t('weighings.price_column'),
      dataType: 'number',
      align: 'right',
      render: (_value, weighing) => {
        if (weighing.provisional) return '—'
        const editable = canEditPrice(perms, weighing)
        if (weighing.applied_price_per_kg == null) {
          return editable
            ? <Anchor component="button" type="button" size="sm" onClick={() => openDetail(weighing)} data-test-subj="weighing-price-open">{t('weighings.price_missing')}</Anchor>
            : <Text span c="dimmed" data-test-subj="weighing-price-text">—</Text>
        }
        const text = (
          <>
            {formatPricePerKg(weighing.applied_price_per_kg)}
            {weighing.amount && <Text span display="block" size="xs" c="dimmed">{formatEuro(weighing.amount)}</Text>}
          </>
        )
        return editable
          ? <Anchor component="button" type="button" size="sm" ta="right" onClick={() => openDetail(weighing)} data-test-subj="weighing-price-open">{text}</Anchor>
          : <Text span size="sm" data-test-subj="weighing-price-text">{text}</Text>
      },
    }] : []),
    { field: 'status_label', name: t('weighings.status'), hideable: false, mobileOptions: { header: false }, render: (_value, weighing) => <StatusCell weighing={weighing} /> },
  ]

  // --- header and toolbar ---
  const periodToolbar = (
    <Group gap="sm" wrap="wrap">
      <Button.Group role="group" aria-label={t('weighings_lifecycle.period')} data-test-subj="weighings-period">
        {PERIODS.map((id) => (
          <Button
            key={id}
            variant={period === id ? 'light' : 'default'}
            aria-pressed={period === id}
            onClick={() => setPeriod(id)}
            data-test-subj={`weighings-period-${id}`}
          >
            {t(`weighings_lifecycle.period_${id}`)}
          </Button>
        ))}
      </Button.Group>
      {data.truncated && (
        <Text size="xs" c="dimmed" data-test-subj="weighings-truncated">
          {t('weighings_lifecycle.truncated', { shown: MAX_ROWS, total: data.total })}
        </Text>
      )}
    </Group>
  )

  const description = data.lastUpdated
    ? t('weighings_lifecycle.summary', { count: rows.length, time: formatTime(data.lastUpdated) })
    : t('weighings_lifecycle.summary_loading')

  const actions = (
    <>
      <Button variant="default" leftSection={<IconRefresh size={16} />} onClick={() => reload()} loading={data.loading} data-test-subj="weighings-refresh">
        {t('weighings.refresh')}
      </Button>
      {perms.manage && (
        <Button variant="filled" leftSection={<IconPlus size={16} />} onClick={() => setManual({ customerId: '' })} data-test-subj="manual-weighing-open">
          {t('weighings.manual_open')}
        </Button>
      )}
    </>
  )

  return (
    <Page title={t('nav.weighings')} description={description} actions={actions} help="weighings">
      {dialog && (
        <ConfirmModal title={dialog.title} confirmLabel={dialog.confirmText} danger={dialog.danger} onConfirm={() => closeDialog(true)} onClose={() => closeDialog(false)}>
          {dialog.message}
        </ConfirmModal>
      )}
      {actionError && (
        <ErrorAlert error={actionError} withCloseButton onClose={() => setActionError('')} data-test-subj="weighings-error" />
      )}
      <DataTable
        tableId="weighings"
        urlState
        searchMode="server"
        onQueryChange={({ text }) => setSearch(text.trim())}
        searchQuery={focusSearch?.text}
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
        noItemsMessage={period === 'all' ? t('weighings.none') : (
          <EmptyState
            compact
            title={t('weighings_lifecycle.none_in_period')}
            action={<Button variant="light" onClick={() => setPeriod('all')} data-test-subj="weighings-empty-all">{t('weighings_lifecycle.show_all')}</Button>}
            data-test-subj="weighings-empty"
          />
        )}
        rowProps={(weighing) => {
          const highlighted = highlightedId !== null && String(highlightedId) === String(weighing.id)
          return {
            'data-weighing-id': weighing.id,
            'data-test-subj': weighing.provisional ? `weighing-row-pending-${weighing.opId}` : `weighing-row-${weighing.source_ref || weighing.id}`,
            'data-highlighted': highlighted || undefined,
            style: highlighted ? HIGHLIGHT : undefined,
          }
        }}
      />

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
      {enqueueFor && (
        <EnqueueTargetModal
          weighing={enqueueFor.weighing}
          offline={enqueueFor.offline}
          joinMode={joinMode}
          onClose={() => setEnqueueFor(null)}
          onConfirm={(target) => {
            setEnqueueFor(null)
            sendEnqueue(enqueueFor.weighing, target)
          }}
        />
      )}
      {detail && (
        <WeighingDetailFlyout
          weighing={detail}
          perms={perms}
          actions={detailActions}
          onClose={() => setDetailId(null)}
          onPriceSaved={() => reload({ quiet: true })}
          onWeightsSaved={() => reload({ quiet: true })}
        >
          {detail.customer && !detail.provisional && <ComplianceBadges compliance={detail.compliance} user={user} context="weighing" />}
          {/* own olives or third party's, before the validation (purchases.write), or nothing */}
          <WeighingAccountPanel weighing={detail} user={user} onChanged={() => reload({ quiet: true })} />
        </WeighingDetailFlyout>
      )}
      {receiptActions.element}
      {provenanceActions.element}
      {customerDocumentActions.element}
    </Page>
  )
}
