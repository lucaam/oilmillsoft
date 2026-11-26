import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import {
  EuiBadge,
  EuiButton,
  EuiButtonEmpty,
  EuiCallOut,
  EuiFieldSearch,
  EuiFilterButton,
  EuiFilterGroup,
  EuiFlexGroup,
  EuiFlexItem,
  EuiHealth,
  EuiPageTemplate,
  EuiPanel,
  EuiSkeletonText,
  EuiSkeletonTitle,
  EuiSpacer,
  EuiText,
} from '@elastic/eui'
import { can } from '../capabilities'
import undoStore from '../lib/undoStore'
import { apiFetch, describeError, errorCodeMessage } from '../lib/api'
import { formatTime } from '../lib/format'
import useDialog from '../hooks/useDialog'
import useLayoutMode, { TOUCH_TARGET } from '../hooks/useLayoutMode'
import { useNotificationContext } from '../notifications/NotificationProvider'
import { useConnectivity } from '../offline/ConnectivityProvider'
import OnlineOnly from '../offline/OnlineOnly'
import { getOutbox } from '../offline/runtime'
import { recall } from '../offline/sessionCache'
import { useOfflineOperation } from '../offline/useOfflineOperation'
// Phase 2 slots of the page (fase-2-funzioni-competitor.md §5.5, fase-2-pagamenti-e-limiti.md
// §2.8 and R1); the card's own slots are mounted in pages/queue/TicketCard.jsx.
import QueueNoticeToolbar from '../features/notifications/QueueNoticeToolbar'
import usePickupGuard from '../features/credits/usePickupGuard'
import useMillingStartGuard from '../features/compliance/useMillingStartGuard'
import OilCorrectionFlyout from '../features/compliance/OilCorrectionFlyout'
import { codeText, warningText } from '../features/stock/stockFormat'
import AddToQueueFlyout from './queue/AddToQueueFlyout'
import AdvanceDialog from './queue/AdvanceDialog'
import CompleteDialog from './queue/CompleteDialog'
import PartitaWeighingsModal from './queue/PartitaWeighingsModal'
import QueueArchive from './queue/QueueArchive'
import QueueBoard from './queue/QueueBoard'
import useQueueData from './queue/useQueueData'
import { LANES, advancePreview, capacityOf, dueState, groupByLane, isDecimalText, matchesSearch, suggestionKey } from './queue/queueModel'

// Device keys of the old page: the per-device archive (decision UX-3, the server's archive
// stays) and the "large buttons" switch (the touch mode of the shell replaced it).
const LEGACY_KEYS = ['oilmill.archivedQueueTickets', 'oilmill-queue-large-buttons']
const TICK_MS = 30_000
// how long the card a notification points to stays highlighted (as the weighings' rows)
const FOCUS_MS = 6000
const SEARCH = { minWidth: '12rem' }
const TOUCH_SEARCH = { ...SEARCH, '.euiFormControlLayout, .euiFieldSearch': { height: 48 } }

// A feature's guard before a transition: { proceed, body }. A guard that fails never blocks.
async function askGuard(guard, ticket) {
  try {
    return { proceed: true, ...(await guard(ticket)) }
  } catch (guardError) {
    console.error(guardError)
    return { proceed: true }
  }
}

// The milling start guard after the server refused the start (409 fascicolo_required):
// { retry, body }, or null when the guard is missing or failed: then the refusal shows on the
// card, as any other.
async function askAfterRefusal(onRefused, ticket, response) {
  if (typeof onRefused !== 'function') return null
  try {
    const answer = await onRefused(ticket, response)
    return { retry: Boolean(answer?.retry), body: answer?.body ?? null }
  } catch (guardError) {
    console.error(guardError)
    return null
  }
}
// the guard's refusals a reason may overcome: the fascicolo, and the legal threshold not
// configured (domain review A6)
const START_REFUSALS = new Set(['fascicolo_required', 'threshold_missing'])
const isStartRefusal = (error) => error?.status === 409 && START_REFUSALS.has(error?.code)
const refusalCode = (ticket) => {
  const code = ticket.sync?.item?.lastError?.code
  return START_REFUSALS.has(code) ? code : 'fascicolo_required'
}
// a reason the server refused again asks again, a few times at most (each one is the operator's)
const MAX_START_RETRIES = 3
// how long a handled refusal may still be in the outbox list once the start is over
const REFUSAL_LINGER_MS = 2000

const oilParams = (oil) => (oil ? (oil.unit === 'kg' ? { oilKg: oil.value } : { oilLiters: oil.value }) : {})
const oilBody = (oil) => (oil ? (oil.unit === 'kg' ? { oil_kg: oil.value } : { oil_liters: oil.value }) : {})
// The milling destination of "Completa" (ADM-2 MillingDestinationField): only the fields the
// slot filled, so with no choice the request stays as before Phase 2.
const destinationBody = (destination) => Object.fromEntries(
  ['destination', 'tank_id'].filter((key) => destination?.[key] != null && destination[key] !== '').map((key) => [key, destination[key]]),
)
// refusals about the destination, shown on its field (§4.4: 400 tank_required; 409
// tank_retired, tank_capacity_exceeded, stock_negative, tank_multiple_owners, and
// tank_mixed_origin under the confirm policy: a completion has no confirmation)
// WH-P: an own partita's tank of the mill (400 tank_required, invalid_tank, invalid_destination)
const DESTINATION_ERRORS = new Set([
  'tank_required', 'tank_retired', 'tank_capacity_exceeded', 'stock_negative', 'tank_multiple_owners', 'tank_mixed_origin', 'invalid_tank',
  'invalid_destination',
])
// this device has an operation on the partita that the server has not applied (yet)
const hasOperation = (ticket) => Boolean(ticket.provisional || ticket.sync)

// The quantity a correction of the oil goes back to: as it was measured, or "no oil" (0).
function previousOil(batch) {
  if (batch?.oil_measured_unit === 'kg' && batch.oil_kg != null) return { oil_kg: String(batch.oil_kg) }
  if (batch?.oil_liters != null && Number(batch.oil_liters) > 0) return { oil_liters: String(batch.oil_liters) }
  return { oil_liters: '0' }
}

// The queue (docs/specs/fase-2-ux-offline.md §2.2): a board of four lanes with one primary
// action per card, "Aggiungi partita" in a flyout, the server's archive in its own tab. Every
// operation of §3.1 that works offline goes through submit() (offline/operations.js): an answer
// registers the single undo of the header, an operation waiting on this device shows on its
// card, a conflict opens the ConflictModal. Deletions and "Avanza…" are online only. Errors
// show on the card that caused them; the page's callout is only for a board that did not load.
export default function QueuePage({ user }) {
  const { t } = useTranslation()
  const { confirm, dialog } = useDialog()
  const { addToast, focusTarget, clearFocusTarget } = useNotificationContext()
  const { realtime, resolveConflict } = useConnectivity()
  const { submit } = useOfflineOperation()
  const { touch } = useLayoutMode()
  // asked before the transitions to "collected" and "milling" (they render their own warnings)
  // §2.8 usePickupGuard({ user }) -> { beforePickup(ticket), afterPickup(ticket, response), element }
  const pickupGuard = usePickupGuard({ user })
  // ADM-1 useMillingStartGuard({ user }) -> { beforeStart(ticket) -> { proceed, body },
  // onStartRefused(ticket, response) -> { retry, body }, element }: on a 409 fascicolo_required
  // the page asks it, and with `retry` sends the start again with `body` (the override reason)
  const millingStartGuard = useMillingStartGuard({ user })
  const data = useQueueData({ user })
  const canManage = can(user, 'queue.manage')
  const target = touch ? TOUCH_TARGET : undefined

  const [tab, setTab] = useState('board')
  const [search, setSearch] = useState('')
  const [chip, setChip] = useState(null)
  const [errors, setErrors] = useState({})
  const [busyId, setBusyId] = useState(null)
  const inFlight = useRef(false)
  const [oilDialog, setOilDialog] = useState(null) // { mode: 'complete' | 'edit', ticketId }
  const [oilDialogBusy, setOilDialogBusy] = useState(false)
  const [oilDialogError, setOilDialogError] = useState(null)
  // A4: the formal correction opened by an edit of a locked oil ({ ticketId, initial })
  const [correction, setCorrection] = useState(null)
  const [destinationError, setDestinationError] = useState(null)
  const [advance, setAdvance] = useState(null) // { preview }
  const [advanceBusy, setAdvanceBusy] = useState(false)
  const [advanceError, setAdvanceError] = useState(null)
  const [addOpen, setAddOpen] = useState(false)
  const [suggestionBusy, setSuggestionBusy] = useState(null)
  const [suggestionErrors, setSuggestionErrors] = useState({})
  const [dismissed, setDismissed] = useState(() => new Set())
  const [manualBusy, setManualBusy] = useState(false)
  const [manualError, setManualError] = useState(null)
  const [weighingsOf, setWeighingsOf] = useState(null)
  const [now, setNow] = useState(() => new Date())
  const [highlightedId, setHighlightedId] = useState(null)
  // the milling start whose 409 fascicolo_required the page handles ({ id, active }): the card
  // does not show the outbox's failed operation behind the guard's question (TicketCard
  // handledRefusal), until the outbox list no longer has it (submit removed it already)
  const [startRefusal, setStartRefusal] = useState(null)

  useEffect(() => {
    try {
      LEGACY_KEYS.forEach((key) => window.localStorage.removeItem(key))
    } catch {
      // storage unavailable: nothing to clean
    }
    const timer = window.setInterval(() => setNow(new Date()), TICK_MS)
    return () => window.clearInterval(timer)
  }, [])

  // a fresh list of suggestions already leaves out what was enqueued
  useEffect(() => setDismissed(new Set()), [data.suggestions])

  // the start is over: its refusal stays hidden while the outbox list (read asynchronously)
  // still shows the failed operation submit already removed, a moment at most
  const refusalLingers = Boolean(startRefusal) && !startRefusal.active && data.tickets.some((ticket) => (
    ticket.id === startRefusal.id && ticket.sync?.state === 'failed' && START_REFUSALS.has(ticket.sync.item?.lastError?.code)
  ))
  useEffect(() => {
    if (!startRefusal || startRefusal.active) return undefined
    if (!refusalLingers) {
      setStartRefusal(null)
      return undefined
    }
    const timer = window.setTimeout(() => setStartRefusal(null), REFUSAL_LINGER_MS)
    return () => window.clearTimeout(timer)
  }, [startRefusal, refusalLingers])

  // A staff notification about a partita (features/notifications/staffEvents.js, focus target
  // { type: 'queue', id }): the board shows it (filters reset, its lane open), highlights its
  // card and scrolls to it. A partita no longer on the board (archived, removed) is only cleared.
  const focusId = focusTarget?.type === 'queue' && Number.isInteger(focusTarget.id) ? focusTarget.id : null
  let focusState = null
  if (focusId !== null) {
    if (data.tickets.some((ticket) => ticket.id === focusId)) focusState = 'found'
    else focusState = data.loading ? 'loading' : 'missing'
  }
  useEffect(() => {
    if (focusState === null || focusState === 'loading') return undefined
    if (focusState === 'missing') {
      clearFocusTarget()
      return undefined
    }
    setTab('board')
    setSearch('')
    setChip(null)
    setHighlightedId(focusId)
    const scroll = window.setTimeout(() => {
      document.querySelector(`[data-test-subj="queue-ticket-card"][data-ticket-id="${focusId}"]`)?.scrollIntoView?.({ behavior: 'smooth', block: 'center' })
    }, 100)
    const timer = window.setTimeout(() => {
      setHighlightedId(null)
      clearFocusTarget()
    }, FOCUS_MS)
    return () => {
      window.clearTimeout(scroll)
      window.clearTimeout(timer)
    }
  }, [focusId, focusState, clearFocusTarget])

  // a refusal: the queue's stable codes, then the stock's (ADM-2: tank_capacity_exceeded,
  // stock_negative...), else the server's message
  const errorText = (err, fallbackKey) => errorCodeMessage(err?.code) ?? codeText(t, err?.code, ['stock.errors'], err?.data)
    ?? describeError(err, t(fallbackKey))
  // the stock warnings of a completion (set-status, advance-queue: tank_multiple_owners...),
  // "#9: …" for the advance, which names the partita of each
  const warningsText = (warnings, numberOf = null) => (warnings || []).map((warning) => {
    const text = warningText(t, warning)
    const number = numberOf?.(warning.ticket_id)
    return number != null ? `#${number}: ${text}` : text
  }).join(' · ')
  const warningsColor = (warnings) => ((warnings || []).some((warning) => warning?.severity !== 'info') ? 'warning' : 'primary')
  const setError = (ticketId, value) => setErrors((previous) => {
    const next = { ...previous }
    if (value) next[ticketId] = value
    else delete next[ticketId]
    return next
  })

  // The undo of the header, only after the server accepted (and applied) the operation.
  const registerUndo = (type, eventId, description) => {
    if (!eventId) return
    undoStore.setLastAction({ type, page: 'queue', description, undo: { endpoint: '/queue-tickets/undo/', method: 'POST', body: { event_id: Number(eventId) } } })
  }

  // One operation of a card at a time: a double tap never sends twice.
  const runOnCard = async (ticket, operation) => {
    if (inFlight.current) return null
    inFlight.current = true
    setBusyId(ticket.id)
    setError(ticket.id, null)
    try {
      return await operation()
    } finally {
      inFlight.current = false
      setBusyId(null)
    }
  }

  // set-status through the outbox (online and offline alike). `extra`: fields a guard adds to
  // the request (the override reason of useMillingStartGuard), carried in the same body.
  const transition = async (ticket, status, { oil = null, extra = null } = {}) => {
    const result = await submit('queue.set_status', {
      ticketId: ticket.id,
      status,
      expectStatus: ticket.status,
      queueNumber: ticket.queue_number,
      ...oilParams(oil),
      ...(extra && Object.keys(extra).length > 0 ? { extra } : {}),
    }, { user })
    // a completion whose oil the policy locks is not undoable (domain review A4): its oil changes
    // through the formal correction only
    if (result?.ok && !result.alreadyApplied && result.data?.undoable !== false) {
      registerUndo('status_change', result.data?.event_id, t('queue.undo_status', { number: ticket.queue_number, status: t(`queue.status.${ticket.status}`) }))
    }
    data.reload()
    return result
  }

  const move = (ticket, status) => runOnCard(ticket, async () => {
    try {
      if (status === 'milling') {
        // ADM-1: starting the milling of a customer without a fascicolo may need a reason. The
        // guard asks before, and again when the server refuses (409 fascicolo_required); the
        // partita stays in the queue when the operator gives up or the policy blocks.
        const { proceed, body } = await askGuard(millingStartGuard.beforeStart, ticket)
        if (!proceed) return null
        let extra = body
        // the page handles the refusals: the card does not show them as the outbox's
        setStartRefusal({ id: ticket.id, active: true })
        try {
          for (let attempt = 0; ; attempt += 1) {
            try {
              const started = await transition(ticket, status, { extra })
              // the start went ahead with warnings (A1: a molenda in the price list of a producer
              // without a fascicolo; the guard's warn policy...)
              const startWarnings = started?.ok ? started.data?.warnings || [] : []
              if (startWarnings.length > 0) {
                addToast({
                  title: t('queue.board.started_warnings', { number: ticket.queue_number }),
                  text: warningsText(startWarnings),
                  color: warningsColor(startWarnings),
                })
              }
              return started
            } catch (err) {
              if (!isStartRefusal(err) || attempt >= MAX_START_RETRIES) throw err
              const answer = await askAfterRefusal(millingStartGuard.onStartRefused, ticket, err.data)
              if (!answer) throw err
              if (!answer.retry) return null
              extra = { ...(body || {}), ...(answer.body || {}) }
            }
          }
        } finally {
          setStartRefusal({ id: ticket.id, active: false })
        }
      }
      if (status === 'collected') {
        // §2.8: the pickup with an open balance warns, and never blocks (decision P-3)
        const { proceed } = await askGuard(pickupGuard.beforePickup, ticket)
        if (!proceed) return null
        const result = await transition(ticket, status)
        if (result?.ok) {
          try {
            pickupGuard.afterPickup(ticket, result.data)
          } catch (featureError) {
            console.error(featureError) // the pickup happened: a feature's failure must not say otherwise
          }
        }
        return result
      }
      return await transition(ticket, status)
    } catch (err) {
      setError(ticket.id, { message: errorText(err, 'queue.status_failed'), retry: () => move(ticket, status) })
      return null
    }
  })

  const remove = async (ticket) => {
    if (!(await confirm(t('queue.remove_confirm'), { title: t('queue.remove_title'), confirmText: t('queue.remove'), danger: true }))) return
    await runOnCard(ticket, async () => {
      try {
        const answer = await apiFetch(`/queue-tickets/${ticket.id}/remove/`, { method: 'POST' })
        registerUndo('remove', answer?.event_id, t('queue.undo_remove', { number: ticket.queue_number }))
      } catch (err) {
        setError(ticket.id, { message: errorText(err, 'queue.remove_failed'), retry: () => remove(ticket) })
      } finally {
        data.reload()
      }
    })
  }

  const onCardAction = (kind, ticket, extra) => {
    if (kind === 'move') return move(ticket, extra)
    if (kind === 'complete' || kind === 'edit-oil') {
      setOilDialogError(null)
      setDestinationError(null)
      setOilDialog({ mode: kind === 'complete' ? 'complete' : 'edit', ticketId: ticket.id })
      return null
    }
    if (kind === 'remove') return remove(ticket)
    if (kind === 'weighings') return setWeighingsOf(ticket)
    if (kind === 'resolve') return resolveConflict(ticket.sync?.opId)
    if (kind === 'retry-op' && ticket.sync?.opId) return getOutbox().retry(ticket.sync.opId).then(() => getOutbox().flush({ resetBackoff: true }))
    if (kind === 'discard-op' && ticket.sync?.opId) return getOutbox().discard(ticket.sync.opId).then(() => data.reload())
    return null
  }

  // --- "Completa" and "Modifica litri": one request each ---
  const dialogTicket = oilDialog ? data.tickets.find((ticket) => ticket.id === oilDialog.ticketId) : null
  const submitOil = async (oil, destination = null) => {
    const ticket = dialogTicket
    if (!ticket || oilDialogBusy) return
    setOilDialogBusy(true)
    setOilDialogError(null)
    setDestinationError(null)
    try {
      if (oilDialog.mode === 'complete') {
        // the oil and the destination in ONE set-status (one operation, one undo)
        const result = await transition(ticket, 'completed', { oil, extra: destinationBody(destination) })
        const warnings = result?.ok ? result.data?.warnings || [] : []
        if (warnings.length > 0) {
          addToast({
            title: t('queue.board.completed_warnings', { number: ticket.queue_number }),
            text: warningsText(warnings),
            color: warningsColor(warnings),
          })
        }
        if (result) setOilDialog(null)
      } else {
        const before = previousOil(ticket.batch)
        const result = await submit('batch.record_oil', {
          ticketId: ticket.id,
          batchId: ticket.batch.id,
          version: ticket.batch.version ?? null,
          queueNumber: ticket.queue_number,
          ...oilParams(oil),
        }, { user })
        if (result?.ok) {
          undoStore.setLastAction({
            type: 'batch_patch',
            page: 'queue',
            description: t('queue.board.undo_oil', { number: ticket.queue_number }),
            // only if nobody corrected the oil since (If-Match: the version this save left)
            undo: { endpoint: `/milling-batches/${ticket.batch.id}/`, method: 'PATCH', body: before, ifMatch: result.data?.version ?? null },
          })
        }
        data.reload()
        if (result) setOilDialog(null)
      }
    } catch (err) {
      // A4: the oil locked after the completion changes only through the formal correction, which
      // opens with the value typed here (for who may correct it)
      if (oilDialog.mode === 'edit' && err?.code === 'oil_locked' && can(user, 'oil.correct')) {
        setOilDialog(null)
        setCorrection({ ticketId: ticket.id, initial: oil ? { unit: oil.unit === 'kg' ? 'kg' : 'l', value: String(oil.value) } : null })
        return
      }
      // the oil of a completed T0B milling moves its tank too (ADM-2): its refusals say so
      const message = (oilDialog.mode === 'edit' ? codeText(t, err?.code, ['queue.board.oil_refusals'], err?.data) : null)
        ?? errorText(err, oilDialog.mode === 'complete' ? 'queue.status_failed' : 'queue.liters_save_failed')
      if (oilDialog.mode === 'complete' && DESTINATION_ERRORS.has(err?.code)) setDestinationError(message)
      else setOilDialogError(message)
    } finally {
      setOilDialogBusy(false)
    }
  }

  // --- "Avanza…" (online only) ---
  // The preview is the server's state of every partita, never the optimistic one of this
  // device: the request always says which partita it expects to complete (`null`: none), and
  // the server answers 409 instead of completing one the dialog did not name.
  const capacity = capacityOf(data.tickets, data.insights?.queue_snapshot?.milling_capacity)
  const operationsWaiting = data.tickets.some(hasOperation)
  const openAdvance = () => {
    setAdvanceError(null)
    const serverCapacity = capacityOf(data.serverTickets, data.insights?.queue_snapshot?.milling_capacity)
    setAdvance({ preview: advancePreview(data.serverTickets, serverCapacity.total) })
  }
  const confirmAdvance = async (oil, destination = null) => {
    if (advanceBusy) return
    setAdvanceBusy(true)
    setAdvanceError(null)
    setAdvance((previous) => (previous ? { ...previous, destinationError: null } : previous))
    const { completed } = advance.preview
    try {
      const answer = await apiFetch('/queue-tickets/advance-queue/', {
        method: 'POST',
        // the destination (ADM-2) of the partita it completes, in the same body as its oil
        body: { expected_completed_id: completed ? completed.id : null, ...oilBody(oil), ...(completed ? destinationBody(destination) : {}) },
      })
      const numberOf = (ticketId) => data.tickets.find((item) => item.id === ticketId)?.queue_number
        ?? (ticketId === answer?.completed_id ? answer.completed_queue_number : null)
      if (answer?.skipped?.length > 0) {
        // partite the compliance guard left queued: the dialog stays open and says why
        setAdvance((previous) => (previous ? { ...previous, result: answer } : previous))
      } else {
        const started = answer?.started_queue_numbers || []
        let title = t('queue.advance_none')
        if (started.length > 0) title = t('queue.board.advance_started', { numbers: started.map((value) => `#${value}`).join(', ') })
        else if (answer?.completed_id) title = t('queue.advance_completed', { queue: answer.completed_queue_number })
        const warnings = answer?.warnings || []
        addToast({
          title,
          ...(warnings.length > 0 ? { text: warningsText(warnings, numberOf) } : {}),
          color: warnings.length > 0 ? warningsColor(warnings) : (started.length > 0 || answer?.completed_id ? 'success' : 'primary'),
        })
        setAdvance(null)
      }
    } catch (err) {
      const message = errorText(err, 'queue.advance_failed')
      // a refusal about the destination shows on its field (a mixed-origin load is refused at
      // the completion: no confirmation there)
      if (completed && DESTINATION_ERRORS.has(err?.code)) {
        setAdvance((previous) => (previous ? { ...previous, destinationError: message } : previous))
      } else {
        setAdvanceError(message)
      }
    } finally {
      setAdvanceBusy(false)
      data.reload()
    }
  }

  // --- "Aggiungi partita" ---
  const visibleSuggestions = useMemo(
    () => data.suggestions.filter((suggestion) => !dismissed.has(suggestionKey(suggestion)) && !data.enqueuing.has(Number(suggestion.customer_id))),
    [data.suggestions, data.enqueuing, dismissed],
  )
  const enqueueSuggestion = async (suggestion) => {
    const key = suggestionKey(suggestion)
    if (suggestionBusy) return
    setSuggestionBusy(key)
    setSuggestionErrors((previous) => ({ ...previous, [key]: null }))
    try {
      const result = await submit('queue.enqueue_weighings', {
        customerId: Number(suggestion.customer_id),
        weighingIds: suggestion.weighing_ids,
        group: suggestion.group,
        customerNumber: suggestion.customer_number,
      }, { user })
      if (!result) return
      if (result.ok && result.alreadyApplied && result.data?.queue_number) {
        addToast({ title: t('queue.board.already_enqueued', { number: result.data.queue_number }), color: 'primary' })
      } else if (result.ok) {
        registerUndo('enqueue', result.data?.event_id, t('queue.undo_enqueue', { number: result.data?.queue_number }))
      }
      setDismissed((previous) => new Set([...previous, key]))
      data.reload()
    } catch (err) {
      setSuggestionErrors((previous) => ({ ...previous, [key]: errorText(err, 'queue.enqueue_failed') }))
    } finally {
      setSuggestionBusy(null)
    }
  }
  const enqueueManual = async ({ customerId, kg }) => {
    if (manualBusy) return false
    // the flyout validated it: never 0 kg for an empty or unreadable quantity
    if (!isDecimalText(kg)) {
      setManualError(t('queue.board.kg_invalid'))
      return false
    }
    setManualBusy(true)
    setManualError(null)
    try {
      const result = await submit('queue.enqueue_manual', {
        customerId,
        olivesKg: kg,
        customerNumber: recall('customers', customerId)?.customer_number,
      }, { user })
      if (!result) return false
      if (result.ok) registerUndo('enqueue', result.data?.event_id, t('queue.undo_enqueue', { number: result.data?.queue_number }))
      data.reload()
      return true
    } catch (err) {
      setManualError(errorText(err, 'queue.enqueue_failed'))
      return false
    } finally {
      setManualBusy(false)
    }
  }

  // --- the board ---
  const overdueCount = data.tickets.filter((ticket) => dueState(ticket, now) === 'overdue').length
  const pendingCount = data.tickets.filter((ticket) => ticket.sync).length
  const shown = data.tickets.filter((ticket) => {
    if (chip === 'overdue' && dueState(ticket, now) !== 'overdue') return false
    if (chip === 'pending' && !ticket.sync) return false
    return matchesSearch(ticket, search, t('purchases.account.own'))
  })
  const lanes = groupByLane(shown)
  const predictions = useMemo(() => new Map((data.insights?.predictions || []).map((item) => [item.ticket_id, item])), [data.insights])
  const avgMillingMinutes = data.insights?.kpis?.avg_milling_minutes ?? null
  const dismissError = useCallback((ticket) => setError(ticket.id, null), [])
  const cardProps = (ticket) => ({
    user,
    capacity,
    prediction: predictions.get(ticket.id),
    avgMillingMinutes,
    now,
    busy: busyId === ticket.id,
    highlighted: highlightedId !== null && highlightedId === ticket.id,
    // the guard's refusal behind the start the page is handling (fascicolo_required, threshold_missing)
    handledRefusal: startRefusal?.id === ticket.id ? refusalCode(ticket) : null,
    error: errors[ticket.id] ?? null,
    onAction: onCardAction,
    onDismissError: dismissError,
    onChanged: data.reload,
  })

  // --- the header: capacity, next start (only when known and there is a queue), freshness ---
  const queuedCount = data.tickets.filter((ticket) => ticket.status === 'queued').length
  const nextStart = queuedCount > 0
    ? (data.insights?.predictions || []).map((item) => item.estimated_start_at).filter(Boolean).sort()[0] ?? null
    : null
  const description = (
    <EuiFlexGroup gutterSize="s" alignItems="center" wrap responsive={false} data-test-subj="queue-summary">
      {capacity.total !== null && (
        <EuiFlexItem grow={false}>
          <EuiBadge color={capacity.full ? 'warning' : 'hollow'} data-test-subj="queue-capacity">
            {t('queue.board.capacity', { used: capacity.used, total: capacity.total })}
          </EuiBadge>
        </EuiFlexItem>
      )}
      {nextStart && <EuiFlexItem grow={false}><EuiText size="s" data-test-subj="queue-next-start">{t('queue.board.next_start', { time: formatTime(nextStart) })}</EuiText></EuiFlexItem>}
      {data.insightsError && !data.insights && <EuiFlexItem grow={false}><EuiText size="s" color="subdued" data-test-subj="queue-insights-unavailable">{t('queue.board.insights_unavailable')}</EuiText></EuiFlexItem>}
      {data.fromCache && data.savedAt && <EuiFlexItem grow={false}><EuiBadge color="warning" data-test-subj="queue-stale">{t('queue.board.cached', { time: formatTime(data.savedAt) })}</EuiBadge></EuiFlexItem>}
      {!data.fromCache && data.loadedAt && <EuiFlexItem grow={false}><EuiText size="s" color="subdued" data-test-subj="queue-updated">{t('queue.board.updated', { time: formatTime(data.loadedAt) })}</EuiText></EuiFlexItem>}
      {data.refreshError && (
        <EuiFlexItem grow={false}>
          <EuiText size="s" color="danger" data-test-subj="queue-refresh-failed">{t('queue.board.refresh_failed')}</EuiText>
        </EuiFlexItem>
      )}
      <EuiFlexItem grow={false}>
        <EuiHealth color={realtime === 'live' ? 'success' : 'warning'} data-test-subj="queue-realtime">
          {realtime === 'live' ? t('queue.board.realtime_live') : t('queue.board.realtime_polling')}
        </EuiHealth>
      </EuiFlexItem>
    </EuiFlexGroup>
  )

  const rightSideItems = canManage ? [
    <EuiButton key="add" fill iconType="plusInCircle" size="m" data-test-subj="queue-add-open" onClick={() => setAddOpen(true)} css={target}>
      {t('queue.board.add_open', { count: visibleSuggestions.length })}
    </EuiButton>,
    // online only (§3.1): it depends on the global order and the capacity
    <OnlineOnly key="advance">
      <EuiButton iconType="play" size="m" data-test-subj="queue-advance" isLoading={advanceBusy} isDisabled={!data.loadedAt} onClick={openAdvance} css={target}>
        {t('queue.board.advance_open')}
      </EuiButton>
    </OnlineOnly>,
  ] : undefined

  let board
  if (data.loading && data.tickets.length === 0) {
    board = (
      <EuiFlexGroup gutterSize="s" responsive={false} data-test-subj="queue-loading">
        {LANES.map((lane) => (
          <EuiFlexItem key={lane}>
            <EuiPanel color="subdued" paddingSize="s" hasShadow={false}>
              <EuiSkeletonTitle size="xs" />
              <EuiSpacer size="s" />
              <EuiSkeletonText lines={4} size="s" />
            </EuiPanel>
          </EuiFlexItem>
        ))}
      </EuiFlexGroup>
    )
  } else if (data.error) {
    board = (
      <EuiCallOut color="danger" iconType="error" title={describeError(data.error, t('queue.load_failed'))} data-test-subj="queue-error">
        <EuiButton size="s" iconType="refresh" onClick={data.reload} data-test-subj="queue-retry" css={target}>{t('queue.board.retry')}</EuiButton>
      </EuiCallOut>
    )
  } else {
    board = (
      <>
        <EuiFlexGroup gutterSize="s" alignItems="center" wrap responsive={false}>
          <EuiFlexItem grow={false}>
            <EuiFilterGroup>
              <EuiFilterButton
                isToggle
                isSelected={chip === 'overdue'}
                hasActiveFilters={chip === 'overdue'}
                numFilters={overdueCount}
                onClick={() => setChip((current) => (current === 'overdue' ? null : 'overdue'))}
                data-test-subj="queue-filter-overdue"
                css={target}
              >
                {t('queue.board.filter_overdue')}
              </EuiFilterButton>
              <EuiFilterButton
                isToggle
                isSelected={chip === 'pending'}
                hasActiveFilters={chip === 'pending'}
                numFilters={pendingCount}
                onClick={() => setChip((current) => (current === 'pending' ? null : 'pending'))}
                data-test-subj="queue-filter-pending"
                css={target}
              >
                {t('queue.board.filter_pending')}
              </EuiFilterButton>
            </EuiFilterGroup>
          </EuiFlexItem>
          {/* EUI gives the box and its layout a fixed 40 px height: 48 px on touch */}
          <EuiFlexItem css={touch ? TOUCH_SEARCH : SEARCH}>
            <EuiFieldSearch
              fullWidth
              placeholder={t('queue.board.search_placeholder')}
              aria-label={t('queue.board.search_placeholder')}
              value={search}
              onChange={(event) => setSearch(event.target.value)}
              data-test-subj="queue-search"
            />
          </EuiFlexItem>
          {(search || chip) && (
            <EuiFlexItem grow={false}>
              <EuiButtonEmpty size="s" onClick={() => { setSearch(''); setChip(null) }} data-test-subj="queue-filter-reset" css={target}>
                {t('queue.board.filter_reset')}
              </EuiButtonEmpty>
            </EuiFlexItem>
          )}
        </EuiFlexGroup>
        {/* F8 QueueNoticeToolbar { user, onChanged }: "notify every ready partita", a block with its own spacing, or nothing */}
        <QueueNoticeToolbar user={user} onChanged={data.reload} />
        <EuiSpacer size="s" />
        <QueueBoard lanes={lanes} capacity={capacity} cardProps={cardProps} focusId={highlightedId} />
      </>
    )
  }

  return (
    <>
      {dialog}
      <EuiPageTemplate.Header
        pageTitle={t('queue.title')}
        description={description}
        rightSideItems={rightSideItems}
        tabs={[
          { label: t('queue.board.tab_board'), isSelected: tab === 'board', onClick: () => setTab('board'), 'data-test-subj': 'queue-tab-board', css: target },
          { label: t('queue.board.tab_archive'), isSelected: tab === 'archive', onClick: () => setTab('archive'), 'data-test-subj': 'queue-tab-archive', css: target },
        ]}
      />
      <EuiPageTemplate.Section paddingSize={touch ? 's' : 'm'}>
        {tab === 'board' ? board : <QueueArchive />}
      </EuiPageTemplate.Section>
      {addOpen && (
        <AddToQueueFlyout
          suggestions={visibleSuggestions}
          suggestionsError={data.suggestionsError}
          loading={data.loading}
          busyKey={suggestionBusy}
          suggestionErrors={suggestionErrors}
          manualBusy={manualBusy}
          manualError={manualError}
          onEnqueueSuggestion={enqueueSuggestion}
          onEnqueueManual={enqueueManual}
          onRetry={data.reload}
          onClose={() => setAddOpen(false)}
        />
      )}
      {oilDialog && dialogTicket && (
        <CompleteDialog
          key={`${oilDialog.mode}:${dialogTicket.id}`}
          mode={oilDialog.mode}
          ticket={dialogTicket}
          user={user}
          busy={oilDialogBusy}
          error={oilDialogError}
          destinationError={destinationError}
          onSubmit={submitOil}
          onClose={() => setOilDialog(null)}
        />
      )}
      {advance && (
        <AdvanceDialog
          preview={advance.preview}
          user={user}
          operationsWaiting={operationsWaiting}
          busy={advanceBusy}
          error={advanceError}
          destinationError={advance.destinationError ?? null}
          result={advance.result ?? null}
          onConfirm={confirmAdvance}
          onClose={() => setAdvance(null)}
        />
      )}
      {weighingsOf && <PartitaWeighingsModal ticket={weighingsOf} onClose={() => setWeighingsOf(null)} />}
      {correction && data.tickets.some((item) => item.id === correction.ticketId) && (
        <OilCorrectionFlyout
          ticket={data.tickets.find((item) => item.id === correction.ticketId)}
          user={user}
          initial={correction.initial}
          onClose={() => {
            setCorrection(null)
            data.reload()
          }}
        />
      )}
      {pickupGuard.element}
      {millingStartGuard.element}
    </>
  )
}
