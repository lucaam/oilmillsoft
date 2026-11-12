import React, { useState, useEffect, useRef } from 'react'
import { getApiConfig, getJsonHeaders } from '../config'
import undoStore from '../lib/undoStore'
import { onDataChanged } from '../lib/api'
import useDialog from '../hooks/useDialog'
import { useNotificationContext } from '../notifications/NotificationProvider'
import {
  EuiAccordion,
  EuiBadge,
  EuiBasicTable,
  EuiButton,
  EuiButtonIcon,
  EuiCallOut,
  EuiCard,
  EuiComboBox,
  EuiDescriptionList,
  EuiEmptyPrompt,
  EuiFieldNumber,
  EuiFlexGrid,
  EuiFlexGroup,
  EuiFlexItem,
  EuiForm,
  EuiFormRow,
  EuiIcon,
  EuiPageTemplate,
  EuiPanel,
  EuiSkeletonRectangle,
  EuiSkeletonText,
  EuiSkeletonTitle,
  EuiSpacer,
  EuiText,
  EuiTitle,
  EuiToolTip,
} from '@elastic/eui'

import { useTranslation } from 'react-i18next';


export default function QueuePage({ user }) {
  const { t } = useTranslation()
  const { confirm, dialog } = useDialog()
  const { addToast } = useNotificationContext()
  const [queue, setQueue] = useState([])
  const [archivedServerQueue, setArchivedServerQueue] = useState([])
  const [insights, setInsights] = useState(null)
  const [customers, setCustomers] = useState([])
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
  const [actionBusyId, setActionBusyId] = useState(null)
  const [undoBusyId, setUndoBusyId] = useState(null)
  const [dismissedSuggestions, setDismissedSuggestions] = useState([])
  const [lastAction, setLastAction] = useState(null)
  const [batchSavingId, setBatchSavingId] = useState(null)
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
      const config = getApiConfig()
      const [queueRes, archivedRes, insightsRes, customersRes] = await Promise.all([
        fetch(`${config.api.base}/queue-tickets/?scope=active`, { credentials: 'include' }),
        fetch(`${config.api.base}/queue-tickets/?scope=archived`, { credentials: 'include' }),
        fetch(`${config.api.base}/operations/insights/`, { credentials: 'include' }),
        fetch(`${config.api.base}/customers/?page_size=150`, { credentials: 'include' }),
      ])

      const queueData = await queueRes.json()
      normalizedQueue = Array.isArray(queueData) ? queueData : queueData.results || []
      setQueue(normalizedQueue)

      if (archivedRes.ok) {
        const archivedData = await archivedRes.json()
        setArchivedServerQueue(Array.isArray(archivedData) ? archivedData : archivedData.results || [])
      }

      if (insightsRes.ok) {
        const insightsData = await insightsRes.json()
        setInsights(insightsData)
      }

      if (customersRes.ok) {
        const customersData = await customersRes.json()
        const normalized = Array.isArray(customersData) ? customersData : customersData.results || []
        setCustomers(normalized)
      }

      try {
        const sugRes = await fetch(`${config.api.base}/queue-tickets/suggestions/`, { credentials: 'include' })
        if (sugRes.ok) {
          const sugData = await sugRes.json()
          setSuggestions(Array.isArray(sugData) ? sugData : [])
        }
      } catch (e) { console.error(e) }
    } catch (err) {
      console.error('Failed to load queue:', err)
    } finally {
      setLoading(false)
    }
    // return the normalized queue for callers that need immediate access
    return normalizedQueue
  }

  const isArchived = (ticket) => archivedTicketIds.includes(ticket.id)
  const activeQueue = queue.filter((ticket) => !isArchived(ticket))
  const archivedQueue = [...queue.filter(isArchived), ...archivedServerQueue]

  const filteredQueue = activeQueue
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
      setActionError('Seleziona un cliente da inserire in coda.')
      return
    }
    return runEnqueue(submitQuickEnqueue)
  }

  const submitQuickEnqueue = async () => {
    try {
      setActionError('')
      const config = getApiConfig()
      const response = await fetch(`${config.api.base}/queue-tickets/enqueue-customer/`, {
        method: 'POST',
        credentials: 'include',
        headers: getJsonHeaders({ includeCsrf: true }),
        body: JSON.stringify({
          customer_id: Number(enqueueCustomerId),
          olives_kg: Number(enqueueKg || 0),
        }),
      })
      if (!response.ok) {
        const data = await response.json().catch(() => ({}))
        setActionError(data?.detail || 'Inserimento in coda non riuscito.')
        return
      }
      setEnqueueCustomerId('')
      setEnqueueKg('0')
      await fetchQueueAndSupportData()
    } catch (err) {
      setActionError(err.message)
    }
  }

  const enqueueCustomerDirect = (customerId, olivesKg = 0) => runEnqueue(async () => {
    try {
      setActionError('')
      const config = getApiConfig()
      const response = await fetch(`${config.api.base}/queue-tickets/enqueue-customer/`, {
        method: 'POST',
        credentials: 'include',
        headers: getJsonHeaders({ includeCsrf: true }),
        body: JSON.stringify({
          customer_id: Number(customerId),
          olives_kg: Number(olivesKg || 0),
        }),
      })
      if (!response.ok) {
        const data = await response.json().catch(() => ({}))
        setActionError(data?.detail || 'Inserimento in coda non riuscito.')
        return
      }
      // read created ticket to allow undo
      const data = await response.json().catch(() => null)
      if (data?.id) {
        undoStore.setLastAction({
          type: 'enqueue',
          ticketId: data.id,
          page: 'queue',
          description: `Inserito ticket ${data.id}`,
          undo: { endpoint: '/queue-tickets/undo/', method: 'POST', body: { ticket_id: data.id } },
        })
      }
      // hide suggestion locally immediately
      setDismissedSuggestions((prev) => (prev.includes(customerId) ? prev : [...prev, customerId]))
      await fetchQueueAndSupportData()
    } catch (err) {
      setActionError(err.message)
    }
  })

  const enqueueWeighing = (weighingId, customerId) => runEnqueue(async () => {
    try {
      setActionError('')
      const config = getApiConfig()
      const response = await fetch(`${config.api.base}/weighings/${weighingId}/enqueue/`, {
        method: 'POST',
        credentials: 'include',
        headers: getJsonHeaders({ includeCsrf: true }),
      })
      const data = await response.json().catch(() => null)
      if (!response.ok) {
        setActionError(data?.detail || 'Inserimento pesata in coda non riuscito.')
        return
      }
      // If weighing already enqueued, backend returns 200 with detail/queue_ticket_id
      if (response.status === 200 && data?.queue_ticket_id) {
        setActionError('Pesata già in coda (ticket ' + data.queue_ticket_id + ')')
        // still dismiss suggestion to avoid duplicate enqueue attempts
        setDismissedSuggestions((prev) => (prev.includes(customerId) ? prev : [...prev, customerId]))
        return
      }
      // created
      if (response.status === 201 || data?.queue_ticket_id) {
        undoStore.setLastAction({
          type: 'enqueue',
          ticketId: data?.queue_ticket_id,
          page: 'queue',
          description: `Inserito ticket ${data?.queue_ticket_id}`,
          undo: { endpoint: '/queue-tickets/undo/', method: 'POST', body: { ticket_id: data?.queue_ticket_id } },
        })
        setDismissedSuggestions((prev) => (prev.includes(customerId) ? prev : [...prev, customerId]))
        await fetchQueueAndSupportData()
      }
    } catch (err) {
      setActionError(err.message)
    }
  })

  const setTicketStatus = async (ticketId, nextStatus, body = {}) => {
    try {
      setActionBusyId(ticketId)
      setActionError('')
      // capture previous status for undo
      const prev = queue.find((t) => t.id === ticketId)
      if (prev) undoStore.setLastAction({
        type: 'status_change',
        ticketId,
        prevStatus: prev.status,
        page: 'queue',
        description: `Ripristina stato ticket ${ticketId} a ${prev.status}`,
        undo: { endpoint: '/queue-tickets/undo/', method: 'POST', body: { ticket_id: ticketId } },
      })
      const config = getApiConfig()
      const response = await fetch(`${config.api.base}/queue-tickets/${ticketId}/set-status/`, {
        method: 'POST',
        credentials: 'include',
        headers: getJsonHeaders({ includeCsrf: true }),
        body: JSON.stringify({ status: nextStatus, ...body }),
      })
      if (!response.ok) {
        const data = await response.json().catch(() => ({}))
        setActionError(data?.detail || 'Aggiornamento stato non riuscito.')
        return
      }
      // fetch fresh queue and preserve entered liters when marking completed
      const newQueue = await fetchQueueAndSupportData()
      if (nextStatus === 'completed' && body && Object.prototype.hasOwnProperty.call(body, 'oil_liters')) {
        const updatedTicket = (newQueue || []).find((t) => t.id === ticketId)
        const batchId = updatedTicket?.batch?.id
        if (batchId != null) {
          setCompletedBatchInputs((prev) => ({ ...prev, [batchId]: String(body.oil_liters) }))
        }
      }
      return newQueue
    } catch (err) {
      setActionError(err.message)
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
    if (batch && batch.oil_liters != null) {
      defaultLiters = String(batch.oil_liters)
    } else if (batch && batch.oil_yield_l_per_kg != null) {
      defaultLiters = String(Number(ticket.olives_kg || 0) * Number(batch.oil_yield_l_per_kg))
    } else {
      const pred = predictionByQueue.get(ticket.queue_number)
      defaultLiters = pred?.predicted_liters ? String(pred.predicted_liters) : ''
    }

    const newQueue = await setTicketStatus(ticket.id, 'completed')
    const updatedTicket = (newQueue || []).find((t) => t.id === ticket.id)
    const batchId = updatedTicket?.batch?.id
    if (batchId != null) {
      setCompletedBatchInputs((prev) => ({ ...prev, [batchId]: defaultLiters }))
    }
  }

  const saveBatchLiters = async (batchId, defaultValue = '') => {
    const inputValue = completedBatchInputs[batchId] ?? defaultValue
    if (inputValue === '' || inputValue === undefined) {
      setCompletedBatchErrors((prev) => ({ ...prev, [batchId]: 'Inserisci i litri da salvare.' }))
      return
    }

    const parsedValue = Number(inputValue)
    if (Number.isNaN(parsedValue)) {
      setCompletedBatchErrors((prev) => ({ ...prev, [batchId]: 'Valore litri non valido.' }))
      return
    }

    try {
      setBatchSavingId(batchId)
      setActionError('')
      // capture previous liters for undo
      const prevBatch = insights?.milling_batches?.find((b) => b.id === batchId) || null
      if (prevBatch) undoStore.setLastAction({
        type: 'batch_patch',
        batchId,
        prevLiters: prevBatch.oil_liters ?? null,
        page: 'queue',
        description: `Ripristina litri batch ${batchId}`,
      })
      const config = getApiConfig()
      const response = await fetch(`${config.api.base}/milling-batches/${batchId}/`, {
        method: 'PATCH',
        credentials: 'include',
        headers: getJsonHeaders({ includeCsrf: true }),
        body: JSON.stringify({ oil_liters: parsedValue }),
      })
      if (!response.ok) {
        const data = await response.json().catch(() => ({}))
        setCompletedBatchErrors((prev) => ({ ...prev, [batchId]: (data?.detail || 'Salvataggio litri non riuscito.') }))
        return
      }
      // preserve the user-entered input exactly as string so the input doesn't jump
      setCompletedBatchInputs((prev) => ({ ...prev, [batchId]: String(parsedValue) }))
      // clear any batch-specific error on success
      setCompletedBatchErrors((prev) => {
        const copy = { ...prev }
        delete copy[batchId]
        return copy
      })
      await fetchQueueAndSupportData()
    } catch (err) {
      setCompletedBatchErrors((prev) => ({ ...prev, [batchId]: err.message }))
    } finally {
      setBatchSavingId(null)
    }
  }

  const removeTicket = async (ticketId) => {
    if (!(await confirm('Rimuovere questo ticket dalla coda/molitura?', { title: 'Rimuovi ticket', confirmText: 'Rimuovi', danger: true }))) return
    try {
      setActionBusyId(ticketId)
      setActionError('')
      // capture ticket for undo
      const prev = queue.find((t) => t.id === ticketId)
      if (prev) undoStore.setLastAction({
        type: 'remove',
        ticketId,
        ticketData: prev,
        page: 'queue',
        description: `Ripristina ticket rimosso ${ticketId}`,
        undo: { endpoint: '/queue-tickets/undo/', method: 'POST', body: { ticket_id: ticketId } },
      })
      const config = getApiConfig()
      const response = await fetch(`${config.api.base}/queue-tickets/${ticketId}/remove/`, {
        method: 'POST',
        credentials: 'include',
        headers: getJsonHeaders({ includeCsrf: true }),
      })
      if (!response.ok) {
        const data = await response.json().catch(() => ({}))
        setActionError(data?.detail || 'Rimozione ticket non riuscita.')
        return
      }
      await fetchQueueAndSupportData()
    } catch (err) {
      setActionError(err.message)
    } finally {
      setActionBusyId(null)
    }
  }

  const undoTicket = async (ticketId) => {
    if (!ticketId) return
    setUndoBusyId(ticketId)
    setActionError('')
    try {
      const config = getApiConfig()
      const response = await fetch(`${config.api.base}/queue-tickets/undo/`, {
        method: 'POST',
        credentials: 'include',
        headers: getJsonHeaders({ includeCsrf: true }),
        body: JSON.stringify({ ticket_id: ticketId }),
      })
      const data = await response.json().catch(() => ({}))
      if (!response.ok) {
        setActionError(data?.detail || 'Errore annullamento ticket.')
        return
      }
      await fetchQueueAndSupportData()
    } catch (err) {
      setActionError(err.message)
    } finally {
      setUndoBusyId(null)
    }
  }

  const performUndo = async () => {
    if (!lastAction) return
    setActionError('')
    try {
      if (lastAction.type === 'batch_patch') {
        const config = getApiConfig()
        setUndoBusyId(lastAction.batchId)
        const response = await fetch(`${config.api.base}/milling-batches/${lastAction.batchId}/`, {
          method: 'PATCH',
          credentials: 'include',
          headers: getJsonHeaders({ includeCsrf: true }),
          body: JSON.stringify({ oil_liters: lastAction.prevLiters }),
        })
        if (!response.ok) {
          const data = await response.json().catch(() => ({}))
          setActionError(data?.detail || 'Errore annullamento modifica batch.')
          return
        }
        setLastAction(null)
        await fetchQueueAndSupportData()
      } else if (lastAction.ticketId) {
        // reuse existing undoTicket for ticket-related undo
        await undoTicket(lastAction.ticketId)
        setLastAction(null)
      }
    } catch (err) {
      setActionError(err.message)
    } finally {
      setUndoBusyId(null)
    }
  }

  const advanceQueue = async () => {
    setAdvancingQueue(true)
    setActionError('')
    try {
      const config = getApiConfig()
      const response = await fetch(`${config.api.base}/queue-tickets/advance-queue/`, {
        method: 'POST',
        credentials: 'include',
        headers: getJsonHeaders({ includeCsrf: true }),
      })
      const data = await response.json().catch(() => ({}))
      if (!response.ok) {
        setActionError(data?.detail || 'Avanzamento coda non riuscito.')
        return
      }
      const startedNumbers = data.started_queue_numbers || []
      let title = data.detail || t('queue.advance_none')
      if (startedNumbers.length > 0) {
        title = t('queue.advance_success', { queue: startedNumbers.join(', '), name: (data.started_customers || []).join(', ') })
      } else if (data.completed_id) {
        title = t('queue.advance_completed', { queue: data.completed_queue_number })
      }
      addToast({ title, color: startedNumbers.length > 0 || data.completed_id ? 'success' : 'primary' })
      await fetchQueueAndSupportData()
    } catch (err) {
      setActionError(err.message)
    } finally {
      setAdvancingQueue(false)
    }
  }

  const predictionByQueue = new Map((insights?.predictions || []).map((item) => [item.queue_number, item]))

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

  const renderCompletedBatchEditor = (ticket) => {
    const batch = ticket.batch
    if (!batch || !(ticket.status === 'completed' || ticket.status === 'collected')) {
      return null
    }

    const inputValue = completedBatchInputs[batch.id] ?? (batch.oil_liters != null ? String(batch.oil_liters) : '')
    const error = completedBatchErrors[batch.id]

    return (
      <>
        <EuiSpacer size="m" />
        <EuiFlexGroup gutterSize="s" alignItems="flexEnd" responsive={false}>
          <EuiFlexItem>
            <EuiFormRow
              label="Litri olio"
              isInvalid={Boolean(error)}
              error={error}
              helpText={batch.oil_yield_l_per_kg != null ? `Resa calcolata: ${Number(batch.oil_yield_l_per_kg).toFixed(3)} L/kg` : undefined}
              fullWidth
            >
              <EuiFieldNumber
                id={`completed-batch-liters-${batch.id}`}
                fullWidth
                append="L"
                step={0.01}
                min={0}
                isInvalid={Boolean(error)}
                value={inputValue}
                onChange={(e) => setBatchInput(batch.id, e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault()
                    saveBatchLiters(batch.id)
                  }
                }}
                placeholder="Inserisci litri"
                autoFocus
              />
            </EuiFormRow>
          </EuiFlexItem>
          <EuiFlexItem grow={false}>
            <EuiFormRow hasEmptyLabelSpace>
              <EuiButton fill onClick={() => saveBatchLiters(batch.id)} isLoading={batchSavingId === batch.id}>Salva</EuiButton>
            </EuiFormRow>
          </EuiFlexItem>
        </EuiFlexGroup>
      </>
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
      return <EuiButton size="s" fullWidth color="text" iconType="unarchive" onClick={() => restoreTicket(ticket.id)}>{t('queue.restore_archive')}</EuiButton>
    }
    return <EuiButton size="s" fullWidth color="text" iconType="archive" onClick={() => archiveTicket(ticket.id)}>{t('queue.archive')}</EuiButton>
  }

  const renderTicketActions = (ticket) => {
    const busy = actionBusyId === ticket.id
    return (
      <EuiFlexGrid columns={2} gutterSize="s">
        <EuiFlexItem>
          {ticket.status === 'milling' ? (
            <EuiButton size="s" fullWidth isLoading={busy} onClick={() => setTicketStatus(ticket.id, 'queued')}>{t('queue.back_to_queue')}</EuiButton>
          ) : (
            <EuiButton size="s" fullWidth fill isLoading={busy} isDisabled={ticket.status === 'completed' || ticket.status === 'collected'} onClick={() => setTicketStatus(ticket.id, 'milling')}>{t('queue.start_milling')}</EuiButton>
          )}
        </EuiFlexItem>
        {ticket.status !== 'completed' && (
          <EuiFlexItem>
            <EuiButton size="s" fullWidth color="success" isDisabled={busy} onClick={() => startCompletionEditing(ticket)}>{t('queue.complete')}</EuiButton>
          </EuiFlexItem>
        )}
        {ticket.status !== 'collected' && (
          <EuiFlexItem>
            <EuiButton size="s" fullWidth isDisabled={busy} onClick={() => setTicketStatus(ticket.id, 'collected')}>{t('queue.collected')}</EuiButton>
          </EuiFlexItem>
        )}
        {['completed', 'collected'].includes(ticket.status) && <EuiFlexItem>{renderArchiveAction(ticket)}</EuiFlexItem>}
        <EuiFlexItem>
          <EuiFlexGroup gutterSize="s" responsive={false} justifyContent="flexEnd">
            <EuiFlexItem grow={false}>
              <EuiToolTip content={t('queue.undo')}>
                <EuiButtonIcon display="base" size="s" iconType="undo" color="warning" aria-label={t('queue.undo')} isDisabled={busy || undoBusyId === ticket.id} onClick={() => undoTicket(ticket.id)} />
              </EuiToolTip>
            </EuiFlexItem>
            <EuiFlexItem grow={false}>
              <EuiToolTip content={t('queue.remove')}>
                <EuiButtonIcon display="base" size="s" iconType="trash" color="danger" aria-label={t('queue.remove')} isDisabled={busy} onClick={() => removeTicket(ticket.id)} />
              </EuiToolTip>
            </EuiFlexItem>
          </EuiFlexGroup>
        </EuiFlexItem>
      </EuiFlexGrid>
    )
  }

  const renderTicketCard = (ticket) => {
    const status = statusColors[ticket.status] || statusColors.registered
    const prediction = predictionByQueue.get(ticket.queue_number)
    const details = [
      { title: 'Cliente', description: `${ticket.customer?.full_name || '-'}${ticket.customer?.customer_number ? ` (${ticket.customer.customer_number})` : ''}` },
      { title: 'Olive', description: `${ticket.olives_kg} kg` },
    ]
    if (prediction) {
      details.push({ title: 'ETA inizio', description: new Date(prediction.estimated_start_at).toLocaleTimeString('it-IT', { hour: '2-digit', minute: '2-digit' }) })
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
    { field: 'customer', name: 'Cliente', render: (customer) => customer?.full_name || '-' },
    { field: 'status', name: 'Stato', render: (value) => <EuiBadge color={(statusColors[value] || statusColors.registered).badgeColor}>{(statusColors[value] || statusColors.registered).label}</EuiBadge> },
    { field: 'olives_kg', name: 'Olive', align: 'right', render: (value) => `${value} kg` },
    { name: 'Azioni', width: '10rem', render: (ticket) => (archivedTicketIds.includes(ticket.id) ? renderArchiveAction(ticket) : null) },
  ]

  const visibleSuggestions = (suggestions || []).filter((s) => !dismissedSuggestions.includes(s.customer_id)).slice(0, 8)
  const customerOptions = customers.map((customer) => ({ value: customer.id, label: `${customer.customer_number} - ${customer.full_name}` }))

  return (
    <>
      {dialog}
      <EuiPageTemplate.Header
        pageTitle={t('queue.title')}
        rightSideItems={canManageQueue ? [
          <EuiButton key="advance" fill iconType="play" onClick={advanceQueue} isLoading={advancingQueue}>
            {advancingQueue ? t('queue.advancing') : t('queue.advance')}
          </EuiButton>,
          <EuiButton key="undo" iconType="undo" isDisabled={!lastAction || Boolean(undoBusyId)} isLoading={Boolean(undoBusyId)} onClick={performUndo}>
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
                      <EuiFormRow label="Cliente" helpText={t('queue.management_help')} fullWidth>
                        <EuiComboBox
                          fullWidth
                          singleSelection={{ asPlainText: true }}
                          options={customerOptions}
                          selectedOptions={customerOptions.filter((option) => String(option.value) === String(enqueueCustomerId))}
                          onChange={(selected) => setEnqueueCustomerId(selected[0]?.value ?? '')}
                        />
                      </EuiFormRow>
                    </EuiFlexItem>
                    <EuiFlexItem grow={1}>
                      <EuiFormRow label={t('queue.kg_placeholder')} fullWidth>
                        <EuiFieldNumber fullWidth append="kg" min={0} step={0.01} value={enqueueKg} onChange={(e) => setEnqueueKg(e.target.value)} />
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
                        description={`${s.total_kg} kg da pesare`}
                        onClick={() => (s.weighing_id ? enqueueWeighing(s.weighing_id, s.customer_id) : enqueueCustomerDirect(s.customer_id, Math.round(s.total_kg * 100) / 100))}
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
              title={t('queue.next_start', { minutes: (insights?.queue_snapshot?.predicted_next_start_in_minutes || 0).toFixed(1) })}
            />

            {actionError && (
              <>
                <EuiSpacer size="m" />
                <EuiCallOut color="danger" iconType="error" title={actionError} />
              </>
            )}

            <EuiSpacer size="l" />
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

