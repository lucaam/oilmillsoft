import React, { useState, useEffect, useRef } from 'react'
import undoStore from '../lib/undoStore'
import { apiFetch, describeError, fetchAll, onDataChanged } from '../lib/api'
import { formatDateTime, formatKg, formatLiters, formatNumber, formatTime, toNumber } from '../lib/format'
import useDialog from '../hooks/useDialog'
import CustomerComboBox from '../components/CustomerComboBox'
import { useNotificationContext } from '../notifications/NotificationProvider'
import {
  EuiAccordion,
  EuiBadge,
  EuiBasicTable,
  EuiButton,
  EuiButtonIcon,
  EuiCallOut,
  EuiCard,
  EuiDescriptionList,
  EuiEmptyPrompt,
  EuiFieldNumber,
  EuiFieldSearch,
  EuiFlexGrid,
  EuiFlexGroup,
  EuiFlexItem,
  EuiForm,
  EuiFormRow,
  EuiIcon,
  EuiPageTemplate,
  EuiPanel,
  EuiSelect,
  EuiSkeletonRectangle,
  EuiSkeletonText,
  EuiSkeletonTitle,
  EuiSpacer,
  EuiSwitch,
  EuiText,
  EuiTitle,
  EuiToolTip,
} from '@elastic/eui'

import { useTranslation } from 'react-i18next'

// Kilos and liters go to the API as decimal strings, never floats.
const decimalText = (value) => String(value ?? '').trim().replace(',', '.')


export default function QueuePage({ user }) {
  const { t } = useTranslation()
  const { confirm, dialog } = useDialog()
  const { addToast } = useNotificationContext()
  const [queue, setQueue] = useState([])
  const [search, setSearch] = useState('')
  const [statusFilter, setStatusFilter] = useState('all')
  // tablet in the milling area: bigger buttons (a display preference, no personal data)
  const [largeButtons, setLargeButtons] = useState(() => localStorage.getItem('oilmill-queue-large-buttons') === '1')
  const toggleLargeButtons = (checked) => {
    setLargeButtons(checked)
    localStorage.setItem('oilmill-queue-large-buttons', checked ? '1' : '0')
  }
  const [archivedServerQueue, setArchivedServerQueue] = useState([])
  const [insights, setInsights] = useState(null)
  const [suggestions, setSuggestions] = useState([])
  const [enqueueCustomerId, setEnqueueCustomerId] = useState('')
  const [enqueueKg, setEnqueueKg] = useState('0')
  // One enqueue at a time: double clicks/taps used to create duplicate tickets.
  const [enqueueBusy, setEnqueueBusy] = useState(false)
  const enqueueInFlight = useRef(false)
  const runEnqueue = async (operation) => {
    if (enqueueInFlight.current) return
    enqueueInFlight.current = true
    setEnqueueBusy(true)
    try {
      await operation()
    } finally {
      enqueueInFlight.current = false
      setEnqueueBusy(false)
    }
  }
  const [actionError, setActionError] = useState('')
  const [loadError, setLoadError] = useState('')
  const [actionBusyId, setActionBusyId] = useState(null)
  const [undoBusyId, setUndoBusyId] = useState(null)
  const [dismissedSuggestions, setDismissedSuggestions] = useState([])
  // Mirrors the shared undo store (it was a local state nobody set: the button was always off).
  const [lastAction, setLastActionState] = useState(() => undoStore.getLastAction())
  useEffect(() => undoStore.subscribe(setLastActionState), [])
  const [batchSavingId, setBatchSavingId] = useState(null)
  // liters already recorded are shown locked; these are the ones unlocked for a change
  const [unlockedBatchIds, setUnlockedBatchIds] = useState([])
  // the partita just completed (or just unlocked): its liters field gets the cursor
  const [focusBatchId, setFocusBatchId] = useState(null)
  const [notifyBusyId, setNotifyBusyId] = useState(null)
  const [completedBatchInputs, setCompletedBatchInputs] = useState({})
  const [completedBatchErrors, setCompletedBatchErrors] = useState({})
  const [loading, setLoading] = useState(true)
  const [advancingQueue, setAdvancingQueue] = useState(false)
  const [archivedTicketIds, setArchivedTicketIds] = useState(() => {
    try {
      return JSON.parse(window.localStorage.getItem('oilmill.archivedQueueTickets') || '[]')
    } catch {
      return []
    }
  })
  const canManageQueue = ['superuser', 'admin', 'office', 'tablet'].includes(user?.role)
  // email/SMS to the customer: the office's (the backend refuses the tablet)
  const canNotify = ['superuser', 'admin', 'office'].includes(user?.role)

  // Live board (audit H6: it never refreshed): reload when tickets or weighings change,
  // plus a slow poll as a fallback for a lost realtime connection.
  const fetchRef = useRef(null)
  fetchRef.current = () => fetchQueueAndSupportData()
  useEffect(() => {
    fetchRef.current()
    let reloadTimer = null
    const scheduleReload = () => {
      window.clearTimeout(reloadTimer)
      reloadTimer = window.setTimeout(() => fetchRef.current(), 300)
    }
    const unsubscribe = onDataChanged(['queue.', 'weighing.'], scheduleReload)
    const intervalId = window.setInterval(() => {
      if (document.visibilityState === 'visible') fetchRef.current()
    }, 30000)
    return () => {
      unsubscribe()
      window.clearTimeout(reloadTimer)
      window.clearInterval(intervalId)
    }
  }, [canManageQueue])

  const fetchQueueAndSupportData = async () => {
    let normalizedQueue = []
    try {
      // every page: the board used to show only the first 25 active tickets
      const [activeTickets, archivedTickets, insightsData] = await Promise.all([
        fetchAll('/queue-tickets/?scope=active'),
        fetchAll('/queue-tickets/?scope=archived').catch(() => null),
        apiFetch('/operations/insights/').catch(() => null),
      ])
      normalizedQueue = activeTickets
      setQueue(activeTickets)
      if (archivedTickets) setArchivedServerQueue(archivedTickets)
      if (insightsData) setInsights(insightsData)
      if (canManageQueue) {
        const suggestionData = await apiFetch('/queue-tickets/suggestions/').catch(() => null)
        if (Array.isArray(suggestionData)) setSuggestions(suggestionData)
      }
      setLoadError('')
    } catch (err) {
      setLoadError(describeError(err, t('queue.load_failed')))
    } finally {
      setLoading(false)
    }
    // return the normalized queue for callers that need immediate access
    return normalizedQueue
  }

  const isArchived = (ticket) => archivedTicketIds.includes(ticket.id)
  const activeQueue = queue.filter((ticket) => !isArchived(ticket))
  const archivedQueue = [...queue.filter(isArchived), ...archivedServerQueue]

  const normalizedSearch = search.trim().toLowerCase()
  const filteredQueue = activeQueue.filter((ticket) => {
    if (statusFilter !== 'all' && ticket.status !== statusFilter) return false
    if (!normalizedSearch) return true
    const haystack = [`#${ticket.queue_number}`, String(ticket.queue_number), ticket.customer?.full_name, ticket.customer?.customer_number]
    return haystack.some((value) => String(value || '').toLowerCase().includes(normalizedSearch))
  })
  const filteredArchivedQueue = archivedQueue

  const archiveTicket = (ticketId) => {
    setArchivedTicketIds((previous) => {
      const next = previous.includes(ticketId) ? previous : [...previous, ticketId]
      window.localStorage.setItem('oilmill.archivedQueueTickets', JSON.stringify(next))
      return next
    })
  }

  const restoreTicket = (ticketId) => {
    setArchivedTicketIds((previous) => {
      const next = previous.filter((id) => id !== ticketId)
      window.localStorage.setItem('oilmill.archivedQueueTickets', JSON.stringify(next))
      return next
    })
  }


  const enqueueCustomer = (event) => {
    event.preventDefault()
    if (!enqueueCustomerId) {
      setActionError(t('queue.select_customer'))
      return
    }
    return runEnqueue(submitQuickEnqueue)
  }

  const submitQuickEnqueue = async () => {
    try {
      setActionError('')
      const data = await apiFetch('/queue-tickets/enqueue-customer/', {
        method: 'POST',
        body: { customer_id: Number(enqueueCustomerId), olives_kg: decimalText(enqueueKg) || '0' },
      })
      registerUndo('enqueue', data?.event_id, data?.id, t('queue.undo_enqueue', { number: data?.queue_number }))
      setEnqueueCustomerId('')
      setEnqueueKg('0')
      await fetchQueueAndSupportData()
    } catch (err) {
      setActionError(describeError(err, t('queue.enqueue_failed')))
    }
  }

  // A suggestion becomes ONE partita with every validated delivery of the customer (it used to
  // enqueue only the first weighing and leave the others suggested: audit M12).
  const enqueueSuggestion = (customerId) => runEnqueue(async () => {
    try {
      setActionError('')
      const data = await apiFetch('/queue-tickets/enqueue-weighings/', { method: 'POST', body: { customer_id: Number(customerId) } })
      registerUndo('enqueue', data?.event_id, data?.id, t('queue.undo_enqueue', { number: data?.queue_number }))
      setDismissedSuggestions((prev) => (prev.includes(customerId) ? prev : [...prev, customerId]))
      await fetchQueueAndSupportData()
    } catch (err) {
      setActionError(describeError(err, t('queue.enqueue_failed')))
    }
  })


  // The undo is registered only once the server accepted the operation, with the id of the
  // audit event it wrote: the server undoes exactly that (and refuses if the ticket changed).
  const registerUndo = (type, eventId, ticketId, description) => {
    if (!eventId) return
    undoStore.setLastAction({
      type, ticketId, page: 'queue', description,
      undo: { endpoint: '/queue-tickets/undo/', method: 'POST', body: { event_id: Number(eventId) } },
    })
  }

  const setTicketStatus = async (ticketId, nextStatus, body = {}) => {
    try {
      setActionBusyId(ticketId)
      setActionError('')
      const prev = queue.find((ticket) => ticket.id === ticketId)
      const result = await apiFetch(`/queue-tickets/${ticketId}/set-status/`, { method: 'POST', body: { status: nextStatus, ...body } })
      registerUndo('status_change', result?.event_id, ticketId, t('queue.undo_status', { number: prev?.queue_number ?? ticketId, status: prev ? t(`queue.status.${prev.status}`) : '' }))
      // fetch fresh queue and preserve entered liters when marking completed
      const newQueue = await fetchQueueAndSupportData()
      if (nextStatus === 'completed' && body && Object.prototype.hasOwnProperty.call(body, 'oil_liters')) {
        const updatedTicket = (newQueue || []).find((item) => item.id === ticketId)
        const batchId = updatedTicket?.batch?.id
        if (batchId != null) {
          setCompletedBatchInputs((prev) => ({ ...prev, [batchId]: String(body.oil_liters) }))
        }
      }
      return newQueue
    } catch (err) {
      setActionError(describeError(err, t('queue.status_failed')))
    } finally {
      setActionBusyId(null)
    }
  }

  const startCompletionEditing = async (ticket) => {
    // When user clicks 'Completa' we immediately mark completed and
    // show only the post-completion batch editor. Compute a default
    // liters string so the post-save form is prefilled for UX.
    const batch = ticket.batch
    let defaultLiters = ''
    if (batch && Number(batch.oil_liters) > 0) { // 0 = not recorded yet: show the placeholder
      defaultLiters = String(batch.oil_liters)
    } else if (batch && batch.oil_yield_l_per_kg != null) {
      defaultLiters = String(Number(ticket.olives_kg || 0) * Number(batch.oil_yield_l_per_kg))
    } else {
      const pred = predictionByTicket.get(ticket.id)
      defaultLiters = pred?.predicted_liters ? String(pred.predicted_liters) : ''
    }

    if (ticket.batch?.id != null) setFocusBatchId(ticket.batch.id)
    const newQueue = await setTicketStatus(ticket.id, 'completed')
    const updatedTicket = (newQueue || []).find((item) => item.id === ticket.id)
    const batchId = updatedTicket?.batch?.id
    if (batchId != null) {
      // never overwrite what the operator typed while the request was running
      setCompletedBatchInputs((prev) => (prev[batchId] ? prev : { ...prev, [batchId]: defaultLiters }))
    }
  }

  const saveBatchLiters = async (batchId, defaultValue = '') => {
    const inputValue = completedBatchInputs[batchId] ?? defaultValue
    if (inputValue === '' || inputValue === undefined) {
      setCompletedBatchErrors((prev) => ({ ...prev, [batchId]: t('queue.liters_required') }))
      return
    }

    const parsedValue = Number(inputValue)
    if (Number.isNaN(parsedValue)) {
      setCompletedBatchErrors((prev) => ({ ...prev, [batchId]: t('queue.liters_invalid') }))
      return
    }

    try {
      setBatchSavingId(batchId)
      setActionError('')
      // the batch as shown on the page (insights has no batch list: the undo was never set)
      const prevBatch = queue.map((ticket) => ticket.batch).find((batch) => batch?.id === batchId) || null
      await apiFetch(`/milling-batches/${batchId}/`, { method: 'PATCH', body: { oil_liters: decimalText(inputValue) } })
      // the undo exists only for a change the server accepted
      // undo = record the previous liters again (after the first entry: 0.00, i.e. no oil and no
      // yield — the backend clears the yield for an explicit 0)
      if (prevBatch && prevBatch.oil_liters !== null && prevBatch.oil_liters !== undefined) undoStore.setLastAction({
        type: 'batch_patch',
        batchId,
        prevLiters: prevBatch.oil_liters,
        page: 'queue',
        description: t('queue.undo_liters', { batch: batchId }),
        undo: { endpoint: `/milling-batches/${batchId}/`, method: 'PATCH', body: { oil_liters: prevBatch.oil_liters } },
      })
      // preserve the user-entered input exactly as string so the input doesn't jump
      setCompletedBatchInputs((prev) => ({ ...prev, [batchId]: String(parsedValue) }))
      setUnlockedBatchIds((ids) => ids.filter((id) => id !== batchId))
      // clear any batch-specific error on success
      setCompletedBatchErrors((prev) => {
        const copy = { ...prev }
        delete copy[batchId]
        return copy
      })
      await fetchQueueAndSupportData()
    } catch (err) {
      setCompletedBatchErrors((prev) => ({ ...prev, [batchId]: describeError(err, t('queue.liters_save_failed')) }))
    } finally {
      setBatchSavingId(null)
    }
  }

  const removeTicket = async (ticketId) => {
    if (!(await confirm(t('queue.remove_confirm'), { title: t('queue.remove_title'), confirmText: t('queue.remove'), danger: true }))) return
    try {
      setActionBusyId(ticketId)
      setActionError('')
      const prev = queue.find((ticket) => ticket.id === ticketId)
      const data = await apiFetch(`/queue-tickets/${ticketId}/remove/`, { method: 'POST' })
      registerUndo('remove', data?.event_id, ticketId, t('queue.undo_remove', { number: prev?.queue_number ?? ticketId }))
      await fetchQueueAndSupportData()
    } catch (err) {
      setActionError(describeError(err, t('queue.remove_failed')))
    } finally {
      setActionBusyId(null)
    }
  }

  const undoTicket = async (ticketId) => {
    if (!ticketId) return
    setUndoBusyId(ticketId)
    setActionError('')
    try {
      // the ticket's last undoable operation (the server refuses if it changed since)
      await apiFetch('/queue-tickets/undo/', { method: 'POST', body: { ticket_id: ticketId } })
      await fetchQueueAndSupportData()
    } catch (err) {
      setActionError(describeError(err, t('queue.undo_failed')))
    } finally {
      setUndoBusyId(null)
    }
  }

  // Every registration carries the request that reverses it (undo: { endpoint, method, body });
  // a refused undo (4xx: the ticket changed) is dropped and explained, like the shell's button.
  // only the queue's own actions: the last action may come from another page (a user created,
  // a weighing validated) and must not be undone from here behind a queue label
  const queueUndo = lastAction?.page === 'queue' && lastAction?.undo?.endpoint ? lastAction : null
  const performUndo = async () => {
    const action = queueUndo
    if (!action) return
    const undo = action.undo
    setActionError('')
    setUndoBusyId(action.ticketId || action.batchId || 'last')
    // clear only the action undone (another one registered meanwhile stays)
    const clearThis = () => { if (undoStore.getLastAction() === action) undoStore.clearLastAction() }
    try {
      await apiFetch(undo.endpoint, { method: undo.method || 'POST', body: undo.body })
      clearThis()
      await fetchQueueAndSupportData()
    } catch (err) {
      if (err?.status >= 400 && err.status < 500) clearThis()
      setActionError(describeError(err, t('queue.undo_failed')))
    } finally {
      setUndoBusyId(null)
    }
  }

  const advanceQueue = async () => {
    setAdvancingQueue(true)
    setActionError('')
    try {
      // the partita this click completes (the longest running): the server refuses with 409
      // if another tablet advanced meanwhile, instead of completing the next one
      const running = queue
        .filter((ticket) => ticket.status === 'milling')
        .sort((a, b) => (a.batch?.started_at || '9').localeCompare(b.batch?.started_at || '9') || a.position - b.position)
      const data = await apiFetch('/queue-tickets/advance-queue/', {
        method: 'POST',
        body: running[0] ? { expected_completed_id: running[0].id } : {},
      })
      const startedNumbers = data?.started_queue_numbers || []
      let title = data?.detail || t('queue.advance_none')
      if (startedNumbers.length > 0) {
        title = t('queue.advance_success', { queue: startedNumbers.join(', '), name: (data.started_customers || []).join(', ') })
      } else if (data?.completed_id) {
        title = t('queue.advance_completed', { queue: data.completed_queue_number })
      }
      addToast({ title, color: startedNumbers.length > 0 || data?.completed_id ? 'success' : 'primary' })
      await fetchQueueAndSupportData()
    } catch (err) {
      setActionError(describeError(err, t('queue.advance_failed')))
    } finally {
      setAdvancingQueue(false)
    }
  }

  const predictionByTicket = new Map((insights?.predictions || []).map((item) => [item.ticket_id, item]))

  const setBatchInput = (batchId, value) => {
    setCompletedBatchInputs((prev) => ({
      ...prev,
      [batchId]: value,
    }))
    // clear error while user edits
    setCompletedBatchErrors((prev) => {
      if (!prev || !prev[batchId]) return prev
      const copy = { ...prev }
      delete copy[batchId]
      return copy
    })
  }

  // Oil of a completed partita, always on the card. Liters already recorded are shown locked
  // (pencil to change them); the partita just completed opens with the cursor in the field,
  // so the operator types the liters straight away. The yield follows from the liters (shown
  // while typing): it is never asked.
  const renderCompletedBatchEditor = (ticket) => {
    const batch = ticket.batch
    if (!batch || !(ticket.status === 'completed' || ticket.status === 'collected')) {
      return null
    }

    const recorded = (toNumber(batch.oil_liters) ?? 0) > 0
    const editing = !recorded || unlockedBatchIds.includes(batch.id)
    const inputValue = completedBatchInputs[batch.id] ?? (recorded ? String(batch.oil_liters) : '')
    const error = completedBatchErrors[batch.id]
    const olives = toNumber(ticket.olives_kg) ?? 0
    const typed = toNumber(inputValue) ?? 0
    const yieldValue = typed > 0 && olives > 0 ? typed / olives : toNumber(batch.oil_yield_l_per_kg)
    const yieldText = yieldValue ? t('queue.yield', { value: formatNumber(yieldValue, { minimumFractionDigits: 3, maximumFractionDigits: 3 }) }) : undefined
    const lock = () => {
      setUnlockedBatchIds((ids) => ids.filter((id) => id !== batch.id))
      setBatchInput(batch.id, String(batch.oil_liters))
    }

    if (!editing) {
      return (
        <>
          <EuiSpacer size="s" />
          <EuiFlexGroup gutterSize="s" alignItems="center" responsive={false} data-test-subj="queue-batch-oil">
            <EuiFlexItem>
              <EuiText size="s"><strong>{formatLiters(batch.oil_liters)}</strong>{yieldText && <EuiText size="xs" color="subdued" component="span"> · {yieldText}</EuiText>}</EuiText>
            </EuiFlexItem>
            <EuiFlexItem grow={false}>
              <EuiToolTip content={t('queue.edit_liters')}>
                <EuiButtonIcon
                  iconType="pencil"
                  display="base"
                  size="s"
                  aria-label={t('queue.edit_liters')}
                  data-test-subj="queue-batch-unlock"
                  onClick={() => { setFocusBatchId(batch.id); setUnlockedBatchIds((ids) => [...ids, batch.id]) }}
                />
              </EuiToolTip>
            </EuiFlexItem>
          </EuiFlexGroup>
        </>
      )
    }

    return (
      <>
        <EuiSpacer size="s" />
        <EuiFormRow label={t('queue.oil_liters')} display="rowCompressed" isInvalid={Boolean(error)} error={error} helpText={yieldText} fullWidth>
          <EuiFieldNumber
            id={`completed-batch-liters-${batch.id}`}
            data-test-subj="queue-batch-liters"
            compressed
            fullWidth
            step={0.01}
            min={0}
            isInvalid={Boolean(error)}
            value={inputValue}
            onChange={(e) => setBatchInput(batch.id, e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault()
                saveBatchLiters(batch.id)
              } else if (e.key === 'Escape' && recorded) {
                lock()
              }
            }}
            placeholder={t('queue.liters_placeholder')}
            // only the partita just completed or unlocked (every card used to grab the focus)
            autoFocus={focusBatchId === batch.id}
            onFocus={() => { if (focusBatchId === batch.id) setFocusBatchId(null) }}
            append={[
              <span key="unit">L</span>,
              <EuiButtonIcon
                key="save"
                iconType="check"
                display="fill"
                size="xs"
                aria-label={t('queue.save')}
                data-test-subj="queue-batch-save"
                isLoading={batchSavingId === batch.id}
                onClick={() => saveBatchLiters(batch.id)}
              />,
              ...(recorded ? [<EuiButtonIcon key="cancel" iconType="cross" size="xs" aria-label={t('common.cancel')} data-test-subj="queue-batch-cancel" onClick={lock} />] : []),
            ]}
          />
        </EuiFormRow>
      </>
    )
  }

  // Manual only: someone presses the button (the backend reports a channel not configured).
  const notifyCustomer = async (ticket, channel) => {
    const name = ticket.customer?.full_name || ticket.customer?.customer_number || ''
    if (!(await confirm(t(`queue.notify_confirm_${channel}`, { name }), { title: t('queue.notify_title'), confirmText: t('queue.notify_send') }))) return
    setNotifyBusyId(ticket.id)
    try {
      const data = await apiFetch('/notifications/customer/', { method: 'POST', body: { ticket_id: ticket.id, channels: [channel] } })
      const outcome = data?.results?.[channel]
      if (outcome?.ok) addToast({ title: t(`queue.notify_sent_${channel}`, { name }), color: 'success' })
      else addToast({ title: t('queue.notify_failed'), text: outcome?.detail || '', color: 'danger' })
    } catch (err) {
      addToast({ title: describeError(err, t('queue.notify_failed')), color: 'danger' })
    } finally {
      setNotifyBusyId(null)
    }
  }

  const renderNotifyActions = (ticket) => {
    if (!canNotify || !['completed', 'collected'].includes(ticket.status)) return null
    const busy = notifyBusyId === ticket.id
    const hasEmail = Boolean(ticket.customer?.email)
    const hasMobile = Boolean(ticket.customer?.mobile)
    return (
      <EuiFlexGroup gutterSize="s" responsive={false}>
        <EuiFlexItem grow={false}>
          <EuiToolTip content={hasEmail ? t('queue.notify_email') : t('queue.notify_no_email')}>
            <EuiButtonIcon display="base" size="s" iconType="email" aria-label={t('queue.notify_email')} isDisabled={!hasEmail || busy} isLoading={busy} onClick={() => notifyCustomer(ticket, 'email')} data-test-subj="queue-notify-email" />
          </EuiToolTip>
        </EuiFlexItem>
        <EuiFlexItem grow={false}>
          <EuiToolTip content={hasMobile ? t('queue.notify_sms') : t('queue.notify_no_mobile')}>
            <EuiButtonIcon display="base" size="s" iconType="mobile" aria-label={t('queue.notify_sms')} isDisabled={!hasMobile || busy} isLoading={busy} onClick={() => notifyCustomer(ticket, 'sms')} data-test-subj="queue-notify-sms" />
          </EuiToolTip>
        </EuiFlexItem>
      </EuiFlexGroup>
    )
  }

  const statusColors = {
    registered: { badgeColor: 'default', label: t('queue.status.registered') },
    accepted: { badgeColor: 'primary', label: t('queue.status.accepted') },
    queued: { badgeColor: 'warning', label: t('queue.status.queued') },
    milling: { badgeColor: 'accent', label: t('queue.status.milling') },
    completed: { badgeColor: 'success', label: t('queue.status.completed') },
    collected: { badgeColor: 'hollow', label: t('queue.status.collected') },
  }

  const renderArchiveAction = (ticket) => {
    if (!canManageQueue || !['completed', 'collected'].includes(ticket.status)) return null
    if (isArchived(ticket)) {
      return <EuiButton size="s" fullWidth color="text" iconType="unarchive" data-test-subj="queue-restore" onClick={() => restoreTicket(ticket.id)}>{t('queue.restore_archive')}</EuiButton>
    }
    return <EuiButton size="s" fullWidth color="text" iconType="archive" data-test-subj="queue-archive" onClick={() => archiveTicket(ticket.id)}>{t('queue.archive')}</EuiButton>
  }

  // Buttons follow the server's allowed transitions (services.queue.TRANSITIONS): no more
  // buttons for moves the backend refuses.
  const transitionButton = (ticket, nextStatus, busy) => {
    const common = { size: largeButtons ? 'm' : 's', fullWidth: true, isLoading: busy, 'data-test-subj': `queue-action-${nextStatus}` }
    switch (nextStatus) {
      case 'milling':
        return ticket.status === 'completed'
          ? <EuiButton {...common} onClick={() => setTicketStatus(ticket.id, 'milling')}>{t('queue.reopen')}</EuiButton>
          : <EuiButton {...common} fill onClick={() => setTicketStatus(ticket.id, 'milling')}>{t('queue.start_milling')}</EuiButton>
      case 'queued':
        return <EuiButton {...common} onClick={() => setTicketStatus(ticket.id, 'queued')}>{t('queue.back_to_queue')}</EuiButton>
      case 'completed':
        return ticket.status === 'collected'
          ? <EuiButton {...common} onClick={() => setTicketStatus(ticket.id, 'completed')}>{t('queue.undo_collected')}</EuiButton>
          : <EuiButton {...common} color="success" onClick={() => startCompletionEditing(ticket)}>{t('queue.complete')}</EuiButton>
      case 'collected':
        return <EuiButton {...common} onClick={() => setTicketStatus(ticket.id, 'collected')}>{t('queue.collected')}</EuiButton>
      default:
        return <EuiButton {...common} onClick={() => setTicketStatus(ticket.id, nextStatus)}>{t(`queue.status.${nextStatus}`)}</EuiButton>
    }
  }

  const renderTicketActions = (ticket) => {
    const busy = actionBusyId === ticket.id
    return (
      <EuiFlexGrid columns={2} gutterSize="s">
        {(ticket.allowed_transitions || []).map((nextStatus) => (
          <EuiFlexItem key={nextStatus}>{transitionButton(ticket, nextStatus, busy)}</EuiFlexItem>
        ))}
        {['completed', 'collected'].includes(ticket.status) && <EuiFlexItem>{renderArchiveAction(ticket)}</EuiFlexItem>}
        <EuiFlexItem>
          <EuiFlexGroup gutterSize="s" responsive={false} justifyContent="flexEnd">
            <EuiFlexItem grow={false}>{renderNotifyActions(ticket)}</EuiFlexItem>
            <EuiFlexItem grow={false}>
              <EuiToolTip content={t('queue.undo')}>
                <EuiButtonIcon display="base" size="s" iconType="undo" color="warning" aria-label={t('queue.undo')} isDisabled={busy || undoBusyId === ticket.id} onClick={() => undoTicket(ticket.id)} data-test-subj="queue-ticket-undo" />
              </EuiToolTip>
            </EuiFlexItem>
            {/* only before milling: the server refuses afterwards (the milling is the oil's history) */}
            {['registered', 'accepted', 'queued'].includes(ticket.status) && (
              <EuiFlexItem grow={false}>
                <EuiToolTip content={t('queue.remove')}>
                  <EuiButtonIcon display="base" size="s" iconType="trash" color="danger" aria-label={t('queue.remove')} isDisabled={busy} onClick={() => removeTicket(ticket.id)} data-test-subj="queue-remove" />
                </EuiToolTip>
              </EuiFlexItem>
            )}
          </EuiFlexGroup>
        </EuiFlexItem>
      </EuiFlexGrid>
    )
  }

  const renderTicketCard = (ticket) => {
    const status = statusColors[ticket.status] || statusColors.registered
    const prediction = predictionByTicket.get(ticket.id)
    const details = [
      { title: t('queue.customer'), description: `${ticket.customer?.full_name || '-'}${ticket.customer?.customer_number ? ` (${ticket.customer.customer_number})` : ''}` },
      { title: t('queue.olives'), description: formatKg(ticket.olives_kg) },
    ]
    if (prediction) {
      details.push({ title: t('queue.eta_start'), description: formatTime(prediction.estimated_start_at) })
    }
    return (
      <EuiCard
        data-test-subj="queue-ticket-card"
        textAlign="left"
        hasBorder
        paddingSize="m"
        titleElement="h3"
        title={(
          <EuiFlexGroup gutterSize="s" alignItems="center" justifyContent="spaceBetween" responsive={false}>
            <EuiFlexItem grow={false}>#{ticket.queue_number}</EuiFlexItem>
            <EuiFlexItem grow={false}><EuiBadge color={status.badgeColor}>{status.label}</EuiBadge></EuiFlexItem>
          </EuiFlexGroup>
        )}
        description={<EuiDescriptionList type="column" compressed listItems={details} />}
        footer={canManageQueue ? renderTicketActions(ticket) : undefined}
      >
        {renderCompletedBatchEditor(ticket)}
      </EuiCard>
    )
  }

  const archiveColumns = [
    { field: 'queue_number', name: '#', width: '4rem', render: (value) => `#${value}` },
    { field: 'customer', name: t('queue.customer'), render: (customer) => customer?.full_name || '-' },
    { field: 'status', name: t('queue.status_column'), render: (value) => <EuiBadge color={(statusColors[value] || statusColors.registered).badgeColor}>{(statusColors[value] || statusColors.registered).label}</EuiBadge> },
    { field: 'olives_kg', name: t('queue.olives'), align: 'right', render: (value) => formatKg(value) },
    { name: t('common.actions'), width: '10rem', render: (ticket) => (archivedTicketIds.includes(ticket.id) ? renderArchiveAction(ticket) : null) },
  ]

  const visibleSuggestions = (suggestions || []).filter((s) => !dismissedSuggestions.includes(s.customer_id)).slice(0, 8)

  return (
    <>
      {dialog}
      <EuiPageTemplate.Header
        pageTitle={t('queue.title')}
        rightSideItems={canManageQueue ? [
          <EuiButton key="advance" fill iconType="play" onClick={advanceQueue} isLoading={advancingQueue} data-test-subj="queue-advance">
            {advancingQueue ? t('queue.advancing') : t('queue.advance')}
          </EuiButton>,
          <EuiButton key="undo" iconType="undo" isDisabled={!queueUndo || Boolean(undoBusyId)} isLoading={Boolean(undoBusyId)} onClick={performUndo} data-test-subj="queue-undo-last">
            {undoBusyId ? t('queue.undoing') : t('queue.undo_last_action')}
          </EuiButton>,
        ] : undefined}
      />
      <EuiPageTemplate.Section>
        {loading ? (
          <EuiFlexGrid columns={3} gutterSize="m">
            {[0, 1, 2, 3, 4, 5].map((index) => (
              <EuiFlexItem key={index}>
                <EuiPanel paddingSize="m" hasBorder>
                  <EuiSkeletonTitle size="s" />
                  <EuiSpacer size="m" />
                  <EuiSkeletonText lines={3} size="s" />
                  {canManageQueue && (
                    <>
                      <EuiSpacer size="m" />
                      <EuiSkeletonRectangle width="100%" height={32} borderRadius="m" />
                    </>
                  )}
                </EuiPanel>
              </EuiFlexItem>
            ))}
          </EuiFlexGrid>
        ) : (
          <>
            {canManageQueue && (
              <EuiPanel paddingSize="m" hasBorder>
                <EuiTitle size="xs"><h2>{t('queue.quick_insert')}</h2></EuiTitle>
                <EuiSpacer size="s" />
                <EuiForm component="form" onSubmit={enqueueCustomer}>
                  <EuiFlexGroup gutterSize="s" alignItems="flexEnd" wrap>
                    <EuiFlexItem grow={3}>
                      <EuiFormRow label={t('queue.customer')} helpText={t('queue.management_help')} fullWidth>
                        <CustomerComboBox value={enqueueCustomerId} onChange={setEnqueueCustomerId} data-test-subj="queue-quick-enqueue-customer" />
                      </EuiFormRow>
                    </EuiFlexItem>
                    <EuiFlexItem grow={1}>
                      <EuiFormRow label={t('queue.kg_placeholder')} fullWidth>
                        <EuiFieldNumber fullWidth append="kg" min={0} step={0.01} value={enqueueKg} onChange={(e) => setEnqueueKg(e.target.value)} data-test-subj="queue-quick-enqueue-kg" />
                      </EuiFormRow>
                    </EuiFlexItem>
                    <EuiFlexItem grow={false}>
                      <EuiFormRow hasEmptyLabelSpace>
                        <EuiButton type="submit" fill iconType="plus" isLoading={enqueueBusy} isDisabled={enqueueBusy} data-test-subj="queue-quick-enqueue-submit">{t('queue.insert')}</EuiButton>
                      </EuiFormRow>
                    </EuiFlexItem>
                  </EuiFlexGroup>
                </EuiForm>
              </EuiPanel>
            )}

            {canManageQueue && visibleSuggestions.length > 0 && (
              <>
                <EuiSpacer size="l" />
                <EuiTitle size="xs"><h2>{t('queue.suggestions')}</h2></EuiTitle>
                <EuiText size="s" color="subdued"><p>{t('queue.suggestions_hint')}</p></EuiText>
                <EuiSpacer size="s" />
                <EuiFlexGrid columns={4} gutterSize="s">
                  {visibleSuggestions.map((s) => (
                    <EuiFlexItem key={s.customer_id}>
                      <EuiCard
                        data-test-subj="queue-suggestion-card"
                        isDisabled={enqueueBusy}
                        layout="horizontal"
                        hasBorder
                        titleSize="xs"
                        icon={<EuiIcon type="plusCircle" color="primary" size="l" />}
                        title={`${s.customer_number} - ${s.full_name}`}
                        description={s.is_overdue
                          ? t('queue.suggestion_overdue', { kg: formatKg(s.total_kg), date: formatDateTime(s.due_date, { dateStyle: 'short' }) })
                          : t('queue.suggestion_kg', { kg: formatKg(s.total_kg) })}
                        onClick={() => enqueueSuggestion(s.customer_id)}
                      />
                    </EuiFlexItem>
                  ))}
                </EuiFlexGrid>
              </>
            )}

            <EuiSpacer size="l" />
            <EuiCallOut
              size="s"
              iconType="clock"
              title={t('queue.next_start', { minutes: formatNumber(toNumber(insights?.queue_snapshot?.predicted_next_start_in_minutes) ?? 0, { minimumFractionDigits: 1, maximumFractionDigits: 1 }) })}
            />

            {(actionError || loadError) && (
              <>
                <EuiSpacer size="m" />
                <EuiCallOut color="danger" iconType="error" title={actionError || loadError} data-test-subj="queue-error" />
              </>
            )}

            <EuiSpacer size="l" />
            <EuiFlexGroup gutterSize="m" alignItems="center" wrap>
              <EuiFlexItem grow={3}>
                <EuiFieldSearch
                  fullWidth
                  placeholder={t('queue.search_placeholder')}
                  value={search}
                  onChange={(event) => setSearch(event.target.value)}
                  data-test-subj="queue-search"
                  aria-label={t('queue.search_placeholder')}
                />
              </EuiFlexItem>
              <EuiFlexItem grow={1}>
                <EuiSelect
                  fullWidth
                  value={statusFilter}
                  onChange={(event) => setStatusFilter(event.target.value)}
                  data-test-subj="queue-status-filter"
                  aria-label={t('queue.status_filter')}
                  options={[
                    { value: 'all', text: t('queue.filter_all') },
                    ...['registered', 'accepted', 'queued', 'milling', 'completed', 'collected'].map((value) => ({ value, text: t(`queue.status.${value}`) })),
                  ]}
                />
              </EuiFlexItem>
              <EuiFlexItem grow={false}>
                <EuiSwitch
                  label={t('queue.large_buttons')}
                  checked={largeButtons}
                  onChange={(event) => toggleLargeButtons(event.target.checked)}
                  data-test-subj="queue-large-buttons"
                />
              </EuiFlexItem>
            </EuiFlexGroup>
            <EuiSpacer size="m" />
            {filteredQueue.length === 0 ? (
              <EuiEmptyPrompt iconType="queue" titleSize="xs" title={<h3>{t('queue.no_tickets')}</h3>} />
            ) : (
              <EuiFlexGrid columns={3} gutterSize="m">
                {filteredQueue.map((ticket) => (
                  <EuiFlexItem key={ticket.id}>{renderTicketCard(ticket)}</EuiFlexItem>
                ))}
              </EuiFlexGrid>
            )}

            {archivedQueue.length > 0 && (
              <>
                <EuiSpacer size="l" />
                <EuiAccordion
                  id="queue-archive"
                  buttonContent={`${t('queue.archive_section')} (${filteredArchivedQueue.length})`}
                  paddingSize="m"
                  initialIsOpen={false}
                >
                  <EuiText size="s" color="subdued"><p>{t('queue.archive_hint')}</p></EuiText>
                  <EuiSpacer size="s" />
                  <EuiBasicTable compressed items={filteredArchivedQueue} columns={archiveColumns} tableCaption={t('queue.archive_section')} />
                </EuiAccordion>
              </>
            )}
          </>
        )}
      </EuiPageTemplate.Section>
    </>
  )
}

