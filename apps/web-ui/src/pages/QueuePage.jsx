import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Badge, Button, Group, Paper, SimpleGrid, Skeleton, Stack, Text, TextInput } from '@mantine/core'
import { IconCirclePlus, IconPlayerPlay, IconSearch } from '@tabler/icons-react'
import { can } from '../capabilities'
import undoStore, { withUndo } from '../lib/undoStore'
import { apiFetch, describeError, errorCodeMessage } from '../lib/api'
import { formatTime } from '../lib/format'
import { ConfirmModal, ErrorAlert, Page, StatusBadge, notify } from '../ui'
import { useNotificationContext } from '../notifications/NotificationProvider'
import { useConnectivity } from '../offline/ConnectivityProvider'
import OnlineOnly from '../offline/OnlineOnly'
import { getOutbox } from '../offline/runtime'
import { recall } from '../offline/sessionCache'
import { useOfflineOperation } from '../offline/useOfflineOperation'
import QueueNoticeToolbar from '../features/notifications/QueueNoticeToolbar'
import usePickupGuard from '../features/credits/usePickupGuard'
import useMillingStartGuard from '../features/compliance/useMillingStartGuard'
import OilCorrectionFlyout from '../features/compliance/OilCorrectionFlyout'
import { codeText, warningText } from '../features/stock/stockFormat'
import { yieldWarningText } from '../features/oil/oilYield'
import AddToQueueFlyout from './queue/AddToQueueFlyout'
import AdvanceDialog from './queue/AdvanceDialog'
import CompleteDialog from './queue/CompleteDialog'
import PartitaWeighingsModal from './queue/PartitaWeighingsModal'
import QueueArchive from './queue/QueueArchive'
import QueueBoard from './queue/QueueBoard'
import LineDialog from './queue/LineDialog'
import useQueueData, { useMillingLines } from './queue/useQueueData'
import EnqueueTargetModal from './weighings/EnqueueTargetModal'
import { usePartitaJoinMode } from './weighings/useWeighingsData'
import { LANES, advancePreview, capacityOf, dueState, groupByLane, isDecimalText, matchesSearch, suggestionKey } from './queue/queueModel'

// Device keys of the old page: the per-device archive (the server's archive replaced it) and the
// "large buttons" switch (the touch mode of the shell replaced it).
const LEGACY_KEYS = ['oilmill.archivedQueueTickets', 'oilmill-queue-large-buttons']
const TICK_MS = 30_000
// how long the card a notification points to stays highlighted (as the weighings' rows)
const FOCUS_MS = 6000
// a toast of the queue by the colour its outcome had
const TOASTS = { success: notify.success, warning: notify.warning, primary: notify.info }
const toast = ({ title, text, color }) => (TOASTS[color] ?? notify.info)(title, text)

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
// the guard's refusals a reason may overcome: the fascicolo, and the legal threshold not configured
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
// The milling destination of "Completa": only the fields chosen, none without a choice.
const destinationBody = (destination) => Object.fromEntries(
  ['destination', 'tank_id'].filter((key) => destination?.[key] != null && destination[key] !== '').map((key) => [key, destination[key]]),
)
// refusals about the destination (also an own partita's tank of the mill), shown on its field
// a refusal of the chosen milling line
const LINE_REFUSALS = new Set(['invalid_processing_line'])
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

// The queue: a board of four lanes with one primary action per card, "Aggiungi partita" in a
// side panel, the server's archive in its own tab. Every operation that works offline goes
// through submit() (offline/operations.js): an answer registers the single undo of the header,
// an operation waiting on this device shows on its card, a conflict opens the ConflictModal.
// Removals and "Avanza…" are online only. Errors show on the card that caused them; the page's
// error is only for a board that did not load.
export default function QueuePage({ user }) {
  const { t } = useTranslation()
  const { focusTarget, clearFocusTarget } = useNotificationContext()
  const { realtime, online, resolveConflict } = useConnectivity()
  const { submit } = useOfflineOperation()
  // asked before the transitions to "collected" and "milling" (they render their own warnings)
  const pickupGuard = usePickupGuard({ user })
  // before a start, and again on a 409 fascicolo_required: with `retry` the start goes again
  // with the guard's body (the override reason)
  const millingStartGuard = useMillingStartGuard({ user })
  const data = useQueueData({ user })
  const canManage = can(user, 'queue.manage')

  const [tab, setTab] = useState('board')
  const [removing, setRemoving] = useState(null)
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
  const [millingLines, reloadMillingLines] = useMillingLines(user)
  // the lines the server refused since they were read (deactivated meanwhile): the advance offers
  // them disabled
  const [refusedLines, setRefusedLines] = useState(() => new Set())
  const joinMode = usePartitaJoinMode(can(user, 'queue.manage'))
  const [targetFor, setTargetFor] = useState(null) // a suggestion whose partita the operator chooses
  const [lineChoice, setLineChoice] = useState(null) // { ticket, resolve }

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

  // A staff notification about a partita (focus target { type: 'queue', id }): the board shows
  // it (filters reset, its lane open), highlights its card and scrolls to it. A partita no longer
  // on the board (archived, removed) is only cleared.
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

  // a refusal: the queue's stable codes, then the stock's, else the server's message
  const errorText = (err, fallbackKey) => errorCodeMessage(err?.code) ?? codeText(t, err?.code, ['stock.errors'], err?.data)
    ?? describeError(err, t(fallbackKey))
  // the warnings of a completion or of its oil (stock, yield), "#9: …" for the advance, which
  // names the partita of each
  const warningsText = (warnings, numberOf = null) => (warnings || []).map((warning) => {
    const text = yieldWarningText(t, warning) ?? warningText(t, warning)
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

  // The undo of the header, only after the server accepted (and applied) the operation; each
  // operation runs withUndo, so "Annulla" never undoes the one before while it is on its way.
  const registerUndo = (type, eventId, description) => {
    if (!eventId) return
    undoStore.setLastAction({ type, page: 'queue', description, undo: { endpoint: '/queue-tickets/undo/', method: 'POST', body: { event_id: Number(eventId) } } })
  }

  // One operation of a card at a time: a double tap never sends twice. The card spins while its
  // requests run, not while `ask` waits for the operator's answer in a dialog.
  const runOnCard = async (ticket, operation) => {
    if (inFlight.current) return null
    inFlight.current = true
    setBusyId(ticket.id)
    setError(ticket.id, null)
    const ask = async (question) => {
      setBusyId(null)
      try {
        return await question()
      } finally {
        setBusyId(ticket.id)
      }
    }
    try {
      return await withUndo(() => operation(ask))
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
    // a completion whose oil the policy locks is not undoable: its oil changes through the formal
    // correction only
    if (result?.ok && !result.alreadyApplied && result.data?.undoable !== false) {
      registerUndo('status_change', result.data?.event_id, t('queue.undo_status', { number: ticket.queue_number, status: t(`queue.status.${ticket.status}`) }))
    }
    // answered: the card keeps its new lane until this reload is back
    if (result?.ok) data.settle(ticket.id, result.data?.status ?? status)
    data.reload()
    return result
  }

  // with more than one active line the start names its line (never required): null when the
  // operator gives up, else { line_id } or {} for the default
  const askLine = (ticket) => new Promise((resolve) => setLineChoice({ ticket, resolve }))
  const closeLineChoice = (answer) => {
    lineChoice?.resolve(answer)
    setLineChoice(null)
  }

  const move = (ticket, status) => runOnCard(ticket, async (ask) => {
    try {
      if (status === 'milling') {
        // the lines read again: one switched off since the page loaded is offered no more, and a
        // booking on it no longer passes for kept
        const lines = ticket.status === 'queued' ? await reloadMillingLines() : millingLines
        const line = ticket.status === 'queued' && lines.length > 1 ? await ask(() => askLine(ticket)) : {}
        if (!line) return null
        // a customer without a fascicolo may need a reason: the guard asks before, and again when
        // the server refuses; the partita stays queued when the operator gives up
        const { proceed, body } = await ask(() => askGuard(millingStartGuard.beforeStart, ticket))
        if (!proceed) return null
        let extra = { ...line, ...(body || {}) }
        // the page handles the refusals: the card does not show them as the outbox's
        setStartRefusal({ id: ticket.id, active: true })
        try {
          for (let attempt = 0; ; attempt += 1) {
            try {
              const started = await transition(ticket, status, { extra })
              // the start went ahead with warnings (a molenda of a producer without a fascicolo...)
              const startWarnings = started?.ok ? started.data?.warnings || [] : []
              if (startWarnings.length > 0) {
                toast({
                  title: t('queue.board.started_warnings', { number: ticket.queue_number }),
                  text: warningsText(startWarnings),
                  color: warningsColor(startWarnings),
                })
              }
              return started
            } catch (err) {
              if (!isStartRefusal(err) || attempt >= MAX_START_RETRIES) throw err
              const answer = await ask(() => askAfterRefusal(millingStartGuard.onStartRefused, ticket, err.data))
              if (!answer) throw err
              if (!answer.retry) return null
              extra = { ...line, ...(body || {}), ...(answer.body || {}) }
            }
          }
        } finally {
          setStartRefusal({ id: ticket.id, active: false })
        }
      }
      if (status === 'collected') {
        // the pickup with an open balance warns, and never blocks
        // not through `ask`: the guard first reads the balance from the server, and the card spins
        // meanwhile (its modal, when there is a balance, opens over the card)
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

  // after the confirmation: a refusal shows on the card, as any other
  const remove = (ticket) => runOnCard(ticket, async () => {
      try {
        const answer = await apiFetch(`/queue-tickets/${ticket.id}/remove/`, { method: 'POST' })
        registerUndo('remove', answer?.event_id, t('queue.undo_remove', { number: ticket.queue_number }))
      } catch (err) {
        setError(ticket.id, { message: errorText(err, 'queue.remove_failed'), retry: () => remove(ticket) })
      } finally {
        data.reload()
      }
    })

  const onCardAction = (kind, ticket, extra) => {
    if (kind === 'move') return move(ticket, extra)
    if (kind === 'complete' || kind === 'edit-oil') {
      setOilDialogError(null)
      setDestinationError(null)
      setOilDialog({ mode: kind === 'complete' ? 'complete' : 'edit', ticketId: ticket.id })
      return null
    }
    if (kind === 'remove') return setRemoving(ticket)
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
      await withUndo(async () => {
        if (oilDialog.mode === 'complete') {
          // the oil and the destination in ONE set-status (one operation, one undo)
          const result = await transition(ticket, 'completed', { oil, extra: destinationBody(destination) })
          const warnings = result?.ok ? result.data?.warnings || [] : []
          if (warnings.length > 0) {
            toast({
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
            const warnings = result.data?.warnings || []
            if (warnings.length > 0) {
              toast({ title: t('queue.board.oil_warnings', { number: ticket.queue_number }), text: warningsText(warnings), color: warningsColor(warnings) })
            }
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
      })
    } catch (err) {
      // the oil locked after the completion changes only through the formal correction, which
      // opens with the value typed here (for who may correct it)
      if (oilDialog.mode === 'edit' && err?.code === 'oil_locked' && can(user, 'oil.correct')) {
        setOilDialog(null)
        setCorrection({ ticketId: ticket.id, initial: oil ? { unit: oil.unit === 'kg' ? 'kg' : 'l', value: String(oil.value) } : null })
        return
      }
      // the oil of a completed T0B milling moves its tank too: its refusals say so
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
    reloadMillingLines() // the dialog follows the lines read again
    const serverCapacity = capacityOf(data.serverTickets, data.insights?.queue_snapshot?.milling_capacity)
    setAdvance({ preview: advancePreview(data.serverTickets, serverCapacity.total) })
  }
  const confirmAdvance = async (oil, destination = null, lineId = null) => {
    if (advanceBusy) return
    setAdvanceBusy(true)
    setAdvanceError(null)
    setAdvance((previous) => (previous ? { ...previous, destinationError: null, lineError: null } : previous))
    const { completed } = advance.preview
    try {
      const answer = await apiFetch('/queue-tickets/advance-queue/', {
        method: 'POST',
        // the destination of the partita it completes, in the same body as its oil
        body: {
          expected_completed_id: completed ? completed.id : null,
          ...oilBody(oil),
          ...(completed ? destinationBody(destination) : {}),
          ...(lineId ? { line_id: lineId } : {}),
        },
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
        toast({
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
      } else if (lineId && LINE_REFUSALS.has(err?.code)) {
        setRefusedLines((previous) => new Set(previous).add(lineId))
        setAdvance((previous) => (previous ? { ...previous, lineError: message } : previous))
      } else {
        setAdvanceError(message)
      }
    } finally {
      setAdvanceBusy(false)
      data.reload()
    }
  }

  // --- "Aggiungi partita" ---
  // the answer of an enqueue: a new partita, or `attached` to one already in the queue (its undo
  // takes out only the weighings added)
  const afterEnqueue = (data, count = 1) => {
    const number = data?.queue_number
    if (data?.attached) notify.success(t('queue.board.attached', { count, number }))
    registerUndo('enqueue', data?.event_id, t(data?.attached ? 'queue.undo_attach' : 'queue.undo_enqueue', { number }))
  }
  const visibleSuggestions = useMemo(
    () => data.suggestions.filter((suggestion) => !dismissed.has(suggestionKey(suggestion)) && !data.enqueuing.has(Number(suggestion.customer_id))),
    [data.suggestions, data.enqueuing, dismissed],
  )
  // `target`: 'new' or the id of a partita the operator chose; a suggestion its deliveries may add to
  // a partita in the queue (joinable_partite) asks first
  const enqueueSuggestion = async (suggestion, target) => {
    const key = suggestionKey(suggestion)
    if (suggestionBusy) return
    if (target === undefined && suggestion.joinable_partite?.length) {
      setTargetFor(suggestion)
      return
    }
    setSuggestionBusy(key)
    setSuggestionErrors((previous) => ({ ...previous, [key]: null }))
    try {
      await withUndo(async () => {
        const result = await submit('queue.enqueue_weighings', {
          customerId: Number(suggestion.customer_id),
          weighingIds: suggestion.weighing_ids,
          group: suggestion.group,
          customerNumber: suggestion.customer_number,
          ...(target ? { target } : {}),
        }, { user })
        if (!result) return
        if (result.ok && result.alreadyApplied && result.data?.queue_number) {
          notify.info(t('queue.board.already_enqueued', { number: result.data.queue_number }))
        } else if (result.ok) {
          afterEnqueue(result.data, suggestion.weighings_count)
        }
        setDismissed((previous) => new Set([...previous, key]))
        data.reload()
      })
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
      return await withUndo(async () => {
        const result = await submit('queue.enqueue_manual', {
          customerId,
          olivesKg: kg,
          customerNumber: recall('customers', customerId)?.customer_number,
        }, { user })
        if (!result) return false
        if (result.ok) afterEnqueue(result.data)
        data.reload()
        return true
      })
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
  // the predictions of the partite in milling carry their real start: the next start is a queued one's
  const queuedCount = data.tickets.filter((ticket) => ticket.status === 'queued').length
  // without a network nothing reaches the board, whatever the socket said last
  let updates = 'offline'
  if (online) updates = realtime === 'live' ? 'live' : 'polling'
  const nextStart = queuedCount > 0
    ? (data.insights?.predictions || []).filter((item) => item.status === 'queued').map((item) => item.estimated_start_at).filter(Boolean).sort()[0] ?? null
    : null
  const description = (
    <Group component="span" gap="xs" align="center" wrap="wrap" data-test-subj="queue-summary">
      {capacity.total !== null && (
        <StatusBadge component="span" tone={capacity.full ? 'warning' : 'neutral'} variant={capacity.full ? 'light' : 'outline'} data-test-subj="queue-capacity">
          {t('queue.board.capacity', { used: capacity.used, total: capacity.total })}
        </StatusBadge>
      )}
      {nextStart && <Text span size="sm" c="var(--mantine-color-text)" data-test-subj="queue-next-start">{t('queue.board.next_start', { time: formatTime(nextStart) })}</Text>}
      {data.insightsError && !data.insights && <Text span size="sm" c="dimmed" data-test-subj="queue-insights-unavailable">{t('queue.board.insights_unavailable')}</Text>}
      {data.fromCache && data.savedAt && <StatusBadge component="span" tone="warning" data-test-subj="queue-stale">{t('queue.board.cached', { time: formatTime(data.savedAt) })}</StatusBadge>}
      {!data.fromCache && data.loadedAt && <Text span size="sm" c="dimmed" data-test-subj="queue-updated">{t('queue.board.updated', { time: formatTime(data.loadedAt) })}</Text>}
      {data.refreshError && <Text span size="sm" c="red" data-test-subj="queue-refresh-failed">{t('queue.board.refresh_failed')}</Text>}
      <StatusBadge component="span" variant="dot" tone={updates === 'live' ? 'success' : 'warning'} data-test-subj="queue-realtime" data-updates={updates}>
        {t(`queue.board.realtime_${updates}`)}
      </StatusBadge>
    </Group>
  )

  const actions = canManage ? (
    <>
      {/* online only: it depends on the global order and the capacity */}
      <OnlineOnly>
        <Button variant="default" leftSection={<IconPlayerPlay size={18} />} data-test-subj="queue-advance" loading={advanceBusy} disabled={!data.loadedAt} onClick={openAdvance}>
          {t('queue.board.advance_open')}
        </Button>
      </OnlineOnly>
      <Button variant="filled" leftSection={<IconCirclePlus size={18} />} data-test-subj="queue-add-open" onClick={() => setAddOpen(true)}>
        {t('queue.board.add_open', { count: visibleSuggestions.length })}
      </Button>
    </>
  ) : null

  const filterChip = (id, label, count) => {
    const active = chip === id
    return (
      <Button
        radius="xl"
        variant={active ? 'light' : 'default'}
        aria-pressed={active}
        onClick={() => setChip((current) => (current === id ? null : id))}
        rightSection={<Badge component="span" size="sm" circle={count < 10} variant={active ? 'filled' : 'light'}>{count}</Badge>}
        data-test-subj={`queue-filter-${id}`}
      >
        {label}
      </Button>
    )
  }

  let board
  if (data.loading && data.tickets.length === 0) {
    board = (
      <SimpleGrid cols={4} spacing="xs" data-test-subj="queue-loading">
        {LANES.map((lane) => (
          <Paper key={lane} bg="var(--app-page)" p="xs">
            <Stack gap="xs">
              <Skeleton height={16} width="50%" />
              <Skeleton height={64} />
              <Skeleton height={64} />
            </Stack>
          </Paper>
        ))}
      </SimpleGrid>
    )
  } else if (data.error) {
    board = <ErrorAlert error={data.error} fallback={t('queue.load_failed')} onRetry={data.reload} retryTestSubj="queue-retry" data-test-subj="queue-error" />
  } else {
    board = (
      <Stack gap="sm">
        <Group gap="xs" align="center" wrap="wrap">
          <Group gap={6} role="group" aria-label={t('queue.board.filters')}>
            {filterChip('overdue', t('queue.board.filter_overdue'), overdueCount)}
            {filterChip('pending', t('queue.board.filter_pending'), pendingCount)}
          </Group>
          <TextInput
            flex="1 1 12rem"
            miw="12rem"
            leftSection={<IconSearch size={16} />}
            placeholder={t('queue.board.search_placeholder')}
            aria-label={t('queue.board.search_placeholder')}
            inputMode="search"
            autoComplete="off"
            value={search}
            onChange={(event) => setSearch(event.currentTarget.value)}
            data-test-subj="queue-search"
          />
          {(search || chip) && (
            <Button variant="subtle" onClick={() => { setSearch(''); setChip(null) }} data-test-subj="queue-filter-reset">
              {t('queue.board.filter_reset')}
            </Button>
          )}
        </Group>
        {/* "notify every ready partita": a block of its own, or nothing */}
        <QueueNoticeToolbar user={user} onChanged={data.reload} />
        <QueueBoard lanes={lanes} capacity={capacity} cardProps={cardProps} focusId={highlightedId} />
      </Stack>
    )
  }

  return (
    <Page
      title={t('nav.queue')}
      description={description}
      actions={actions}
      tabs={[
        { value: 'board', label: t('queue.board.tab_board'), 'data-test-subj': 'queue-tab-board' },
        { value: 'archive', label: t('queue.board.tab_archive'), 'data-test-subj': 'queue-tab-archive' },
      ]}
      tab={tab}
      onTabChange={setTab}
      help="queue"
    >
      {tab === 'board' ? board : <QueueArchive />}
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
      {targetFor && (
        <EnqueueTargetModal
          suggestion={targetFor}
          joinMode={joinMode}
          onClose={() => setTargetFor(null)}
          onConfirm={(target) => {
            setTargetFor(null)
            enqueueSuggestion(targetFor, target)
          }}
        />
      )}
      {removing && (
        <ConfirmModal
          title={t('queue.remove_title', { number: removing.queue_number ?? '—' })}
          confirmLabel={t('queue.remove')}
          danger
          onlineOnly
          onConfirm={() => {
            setRemoving(null)
            remove(removing)
          }}
          onClose={() => setRemoving(null)}
        >
          {/* the server frees its deliveries: they are proposed again among the ones to queue; a board
              read from the device's cache has no list of them */}
          {!Array.isArray(removing.weighings)
            ? t('queue.remove_confirm_unknown')
            : removing.weighings.length > 0
              ? t('queue.remove_confirm', { count: removing.weighings.length })
              : t('queue.remove_confirm_none')}
        </ConfirmModal>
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
          lines={millingLines}
          refusedLines={refusedLines}
          user={user}
          operationsWaiting={operationsWaiting}
          busy={advanceBusy}
          error={advanceError}
          destinationError={advance.destinationError ?? null}
          lineError={advance.lineError ?? null}
          onLineChange={() => setAdvance((previous) => (previous?.lineError ? { ...previous, lineError: null } : previous))}
          result={advance.result ?? null}
          onConfirm={confirmAdvance}
          onClose={() => setAdvance(null)}
        />
      )}
      {weighingsOf && <PartitaWeighingsModal ticket={weighingsOf} onClose={() => setWeighingsOf(null)} />}
      {lineChoice && (
        <LineDialog
          ticket={lineChoice.ticket}
          lines={millingLines}
          onConfirm={(lineId) => closeLineChoice(lineId ? { line_id: lineId } : {})}
          onClose={() => closeLineChoice(null)}
        />
      )}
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
    </Page>
  )
}
