import React, { useState, useEffect } from 'react'
import { getApiConfig, getJsonHeaders } from '../config'
import undoStore from '../lib/undoStore'
import PageSectionHeader from '../components/PageSectionHeader'
import {
  EuiButton,
  EuiButtonEmpty,
  EuiButtonGroup,
  EuiPanel,
  EuiFlexGroup,
  EuiFlexItem,
  EuiFieldSearch,
  EuiFieldText,
  EuiFieldNumber,
  EuiSelect,
  EuiForm,
  EuiBadge,
  EuiCallOut,
  EuiText,
  EuiSpacer,
} from '@elastic/eui'

import { useTranslation } from 'react-i18next';


export default function QueuePage({ user }) {
  const { t } = useTranslation()
  const [queue, setQueue] = useState([])
  const [insights, setInsights] = useState(null)
  const [customers, setCustomers] = useState([])
  const [suggestions, setSuggestions] = useState([])
  const [filterStatus, setFilterStatus] = useState('all')
  const [searchText, setSearchText] = useState('')
  const [enqueueCustomerId, setEnqueueCustomerId] = useState('')
  const [enqueueKg, setEnqueueKg] = useState('0')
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
  const [advanceResult, setAdvanceResult] = useState(null)
  const [viewMode, setViewMode] = useState('table')
  const canManageQueue = ['superuser', 'admin', 'tablet'].includes(user?.role)

  useEffect(() => {
    fetchQueueAndSupportData()
  }, [canManageQueue])

  const fetchQueueAndSupportData = async () => {
    let normalizedQueue = []
    try {
      const config = getApiConfig()
      const [queueRes, insightsRes, customersRes] = await Promise.all([
        fetch(`${config.api.base}/queue-tickets/`, { credentials: 'include' }),
        fetch(`${config.api.base}/operations/insights/`, { credentials: 'include' }),
        fetch(`${config.api.base}/customers/`, { credentials: 'include' }),
      ])

      const queueData = await queueRes.json()
      normalizedQueue = Array.isArray(queueData) ? queueData : queueData.results || []
      setQueue(normalizedQueue)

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

  const filteredQueue = queue.filter((ticket) => {
    const matchesStatus = filterStatus === 'all' || ticket.status === filterStatus
    const txt = searchText.trim().toLowerCase()
    const composed = [
      ticket.queue_number,
      ticket.customer?.customer_number,
      ticket.customer?.full_name,
      ticket.status,
    ]
      .filter(Boolean)
      .join(' ')
      .toLowerCase()
    const matchesText = !txt || composed.includes(txt)
    return matchesStatus && matchesText
  })


  const enqueueCustomer = async (event) => {
    event.preventDefault()
    if (!enqueueCustomerId) {
      setActionError('Seleziona un cliente da inserire in coda.')
      return
    }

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
      await fetchQueueAndSupportData()
    } catch (err) {
      setActionError(err.message)
    }
  }

  const enqueueCustomerDirect = async (customerId, olivesKg = 0) => {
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
  }

  const enqueueWeighing = async (weighingId, customerId) => {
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
  }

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
    if (!confirm('Rimuovere questo ticket dalla coda/molitura?')) return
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
    setAdvanceResult(null)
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
      setAdvanceResult(data)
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
    const saving = batchSavingId === batch.id

    return (
      <EuiPanel color="subdued" paddingSize="s" css={{ marginTop: '0.85rem' }}>
        <EuiFlexGroup alignItems="center" gutterSize="m" wrap responsive={false}>
          <EuiFlexItem grow={false}>
            <EuiText size="s"><strong>Litri olio</strong></EuiText>
          </EuiFlexItem>
          <EuiFlexItem grow={false} css={{ width: 140 }}>
            <EuiFieldText
              id={`completed-batch-liters-${batch.id}`}
              value={inputValue}
              onChange={(e) => setBatchInput(batch.id, e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault()
                  saveBatchLiters(batch.id)
                }
              }}
              placeholder='Inserisci litri'
              autoFocus
            />
          </EuiFlexItem>
          <EuiFlexItem grow={false}>
            <EuiButton size="s" color="accent" fill onClick={() => saveBatchLiters(batch.id)} isLoading={saving}>
              Salva
            </EuiButton>
          </EuiFlexItem>
        </EuiFlexGroup>
        {completedBatchErrors[batch.id] && (
          <>
            <EuiSpacer size="xs" />
            <EuiText size="s" color="danger">{completedBatchErrors[batch.id]}</EuiText>
          </>
        )}
        {batch.oil_yield_l_per_kg != null && (
          <div style={{ marginTop: '0.75rem', color: '#374151', fontSize: '0.9rem' }}>
            Resa calcolata: {Number(batch.oil_yield_l_per_kg).toFixed(3)} L/kg
          </div>
        )}
      </EuiPanel>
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

  return (
    <div style={{ height: '100%', display: 'flex', flexDirection: 'column' }}>
      <PageSectionHeader
        title={t('queue.title')}
        actions={(
          <EuiFlexGroup gutterSize="s" alignItems="center" responsive={false}>
            <EuiFlexItem grow={false}>
              <EuiButtonGroup
                legend={t('queue.title')}
                options={[
                  { id: 'table', label: t('queue.view_table') },
                  { id: 'tablet', label: t('queue.view_tablet') },
                ]}
                idSelected={viewMode}
                onChange={(id) => setViewMode(id)}
              />
            </EuiFlexItem>
            {canManageQueue && (
              <EuiFlexItem grow={false}>
                <EuiButton size="s" color="accent" fill onClick={advanceQueue} isLoading={advancingQueue}>
                  {advancingQueue ? t('queue.advancing') : t('queue.advance')}
                </EuiButton>
              </EuiFlexItem>
            )}
            {canManageQueue && (
              <EuiFlexItem grow={false}>
                <EuiButton size="s" fill isDisabled={!lastAction || Boolean(undoBusyId)} isLoading={Boolean(undoBusyId)} onClick={performUndo}>
                  {undoBusyId ? t('queue.undoing') : t('queue.undo_last_action')}
                </EuiButton>
              </EuiFlexItem>
            )}
          </EuiFlexGroup>
        )}
      />

      <EuiSpacer size="s" />

      {advanceResult && (
        <>
          <EuiCallOut
            color="success"
            title={advanceResult.started_id
              ? t('queue.advance_success', { queue: advanceResult.started_queue_number, name: advanceResult.customer_name })
              : advanceResult.detail || t('queue.advance_none')}
          />
          <EuiSpacer size="m" />
        </>
      )}

      {loading ? (
        <EuiText textAlign="center"><p>{t('loading')}</p></EuiText>
      ) : (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '1rem', flex: '1 1 auto', minHeight: 0, overflow: 'auto' }}>
          {canManageQueue && (
            <EuiPanel color="subdued" paddingSize="m" hasBorder>
              <EuiForm component="form" onSubmit={enqueueCustomer}>
                <EuiText size="s"><strong>{t('queue.quick_insert')}</strong></EuiText>
                <EuiSpacer size="s" />
                <EuiFlexGroup gutterSize="s" wrap responsive={false}>
                  <EuiFlexItem css={{ minWidth: 260 }}>
                    <EuiSelect
                      value={enqueueCustomerId}
                      onChange={(e) => setEnqueueCustomerId(e.target.value)}
                      hasNoInitialSelection={!enqueueCustomerId}
                      options={customers.map((customer) => ({ value: customer.id, text: `${customer.customer_number} - ${customer.full_name}` }))}
                      required
                    />
                  </EuiFlexItem>
                  <EuiFlexItem css={{ minWidth: 140 }}>
                    <EuiFieldNumber min={0} step={0.01} value={enqueueKg} onChange={(e) => setEnqueueKg(e.target.value)} placeholder={t('queue.kg_placeholder')} />
                  </EuiFlexItem>
                  <EuiFlexItem grow={false}>
                    <EuiButton type="submit" fill>{t('queue.insert')}</EuiButton>
                  </EuiFlexItem>
                </EuiFlexGroup>
                <EuiSpacer size="xs" />
                <EuiText size="xs" color="subdued"><p>{t('queue.management_help')}</p></EuiText>
              </EuiForm>
            </EuiPanel>
          )}

          {canManageQueue && suggestions && suggestions.length > 0 && (
            <EuiPanel color="subdued" paddingSize="m" hasBorder>
              <EuiFlexGroup justifyContent="spaceBetween" alignItems="center" wrap>
                <EuiFlexItem grow={false}><EuiText size="s"><strong>{t('queue.suggestions')}</strong></EuiText></EuiFlexItem>
                <EuiFlexItem grow={false}><EuiText size="s" color="subdued">{t('queue.suggestions_hint')}</EuiText></EuiFlexItem>
              </EuiFlexGroup>
              <EuiSpacer size="s" />
              <EuiFlexGroup wrap gutterSize="s">
                {suggestions.filter((s) => !dismissedSuggestions.includes(s.customer_id)).slice(0, 8).map((s) => (
                  <EuiFlexItem key={s.customer_id} css={{ minWidth: 260 }}>
                    <EuiPanel
                      hasBorder
                      paddingSize="s"
                      onClick={() => s.weighing_id ? enqueueWeighing(s.weighing_id, s.customer_id) : enqueueCustomerDirect(s.customer_id, Math.round(s.total_kg * 100) / 100)}
                      css={{ cursor: 'pointer' }}
                    >
                      <EuiFlexGroup justifyContent="spaceBetween" alignItems="center">
                        <EuiFlexItem>
                          <EuiText size="s"><strong>{s.customer_number} - {s.full_name}</strong></EuiText>
                          <EuiText size="xs" color="subdued">{s.total_kg} kg da pesare</EuiText>
                        </EuiFlexItem>
                        <EuiFlexItem grow={false}>
                          <EuiText size="s" color="primary"><strong>{t('queue.use')}</strong></EuiText>
                        </EuiFlexItem>
                      </EuiFlexGroup>
                    </EuiPanel>
                  </EuiFlexItem>
                ))}
              </EuiFlexGroup>
            </EuiPanel>
          )}

          <EuiPanel color="subdued" paddingSize="s">
            <EuiText size="s"><strong>{t('queue.next_start', { minutes: (insights?.queue_snapshot?.predicted_next_start_in_minutes || 0).toFixed(1) })}</strong></EuiText>
          </EuiPanel>

          {viewMode === 'table' && (
            <EuiFlexGroup gutterSize="s">
              <EuiFlexItem grow={2}>
                <EuiFieldSearch placeholder={t('queue.search_placeholder')} value={searchText} onChange={(e) => setSearchText(e.target.value)} />
              </EuiFlexItem>
              <EuiFlexItem grow={1}>
                <EuiSelect
                  value={filterStatus}
                  onChange={(e) => setFilterStatus(e.target.value)}
                  options={[{ value: 'all', text: t('common.all_states') }, ...Object.keys(statusColors).map((statusKey) => ({ value: statusKey, text: statusColors[statusKey].label }))]}
                />
              </EuiFlexItem>
            </EuiFlexGroup>
          )}

          {actionError && (
            <EuiCallOut color="danger" title={actionError} />
          )}

          {viewMode === 'table' && (
          <EuiFlexGroup wrap gutterSize="s" alignItems="flexStart">
          {filteredQueue.map((ticket) => {
            const status = statusColors[ticket.status] || statusColors.registered
            const prediction = predictionByQueue.get(ticket.queue_number)
            const busy = actionBusyId === ticket.id
            return (
              <EuiFlexItem key={ticket.id} css={{ minWidth: 420 }}>
                <EuiPanel paddingSize="m" hasBorder>
                  <EuiFlexGroup alignItems="center" gutterSize="m" wrap responsive={false}>
                    <EuiFlexItem grow={false} css={{ minWidth: 220 }}>
                      <EuiFlexGroup alignItems="center" gutterSize="m" responsive={false}>
                        <EuiFlexItem grow={false}>
                          <EuiText css={{ fontWeight: 900, fontSize: '1.375rem' }}>#{ticket.queue_number}</EuiText>
                        </EuiFlexItem>
                        <EuiFlexItem grow={false}>
                          <EuiText size="s"><strong>{ticket.customer?.full_name}</strong></EuiText>
                          <EuiText size="xs" color="subdued">{ticket.customer?.customer_number}</EuiText>
                        </EuiFlexItem>
                      </EuiFlexGroup>
                    </EuiFlexItem>

                    <EuiFlexItem>
                      <EuiFlexGroup alignItems="center" gutterSize="m" wrap responsive={false}>
                        <EuiFlexItem grow={false}><EuiText size="s"><strong>{ticket.olives_kg} kg</strong></EuiText></EuiFlexItem>
                        {prediction && (
                          <EuiFlexItem grow={false}>
                            <EuiText size="xs" color="subdued">
                              ETA {new Date(prediction.estimated_start_at).toLocaleTimeString('it-IT', { hour: '2-digit', minute: '2-digit' })}
                            </EuiText>
                          </EuiFlexItem>
                        )}
                        <EuiFlexItem grow={false}>
                          <EuiBadge color={status.badgeColor}>{status.label}</EuiBadge>
                        </EuiFlexItem>
                      </EuiFlexGroup>
                    </EuiFlexItem>

                    {canManageQueue && (
                      <EuiFlexItem>
                        <EuiFlexGroup alignItems="center" gutterSize="xs" wrap responsive={false}>
                          {ticket.status === 'milling' ? (
                            <EuiFlexItem grow={false}>
                              <EuiButton size="s" isDisabled={busy} onClick={() => setTicketStatus(ticket.id, 'queued')}>{t('queue.back_to_queue')}</EuiButton>
                            </EuiFlexItem>
                          ) : (
                            <EuiFlexItem grow={false}>
                              <EuiButton size="s" isDisabled={busy || ticket.status === 'completed' || ticket.status === 'collected'} onClick={() => setTicketStatus(ticket.id, 'milling')}>{t('queue.start_milling')}</EuiButton>
                            </EuiFlexItem>
                          )}

                          {ticket.status !== 'completed' && (
                            <EuiFlexItem grow={false}>
                              <EuiButton size="s" color="accent" isDisabled={busy} onClick={() => startCompletionEditing(ticket)}>{t('queue.complete')}</EuiButton>
                            </EuiFlexItem>
                          )}

                          {ticket.status !== 'collected' && (
                            <EuiFlexItem grow={false}>
                              <EuiButton size="s" isDisabled={busy} onClick={() => setTicketStatus(ticket.id, 'collected')}>{t('queue.collected')}</EuiButton>
                            </EuiFlexItem>
                          )}

                          <EuiFlexItem grow={false}>
                            <EuiButton size="s" color="danger" fill isDisabled={busy || undoBusyId === ticket.id} onClick={() => removeTicket(ticket.id)}>{t('queue.remove')}</EuiButton>
                          </EuiFlexItem>
                          <EuiFlexItem grow={false}>
                            <EuiButton size="s" color="warning" isDisabled={busy || undoBusyId === ticket.id} isLoading={undoBusyId === ticket.id} onClick={() => undoTicket(ticket.id)}>{t('queue.undo')}</EuiButton>
                          </EuiFlexItem>
                        </EuiFlexGroup>
                      </EuiFlexItem>
                    )}
                  </EuiFlexGroup>

                  {renderCompletedBatchEditor(ticket)}
                </EuiPanel>
              </EuiFlexItem>
            )
          })}
          </EuiFlexGroup>
          )}

          {viewMode === 'table' && filteredQueue.length === 0 && (
            <EuiText textAlign="center" color="subdued"><p>{t('queue.no_results')}</p></EuiText>
          )}

          {viewMode === 'tablet' && (
            <EuiFlexGroup wrap gutterSize="m">
              {filteredQueue.map((ticket) => {
                const st = statusColors[ticket.status] || statusColors.registered
                const prediction = predictionByQueue.get(ticket.queue_number)
                const busy = actionBusyId === ticket.id
                return (
                  <EuiFlexItem key={ticket.id} css={{ minWidth: 260, opacity: busy ? 0.65 : 1 }}>
                    <EuiPanel paddingSize="m" hasBorder>
                      <EuiFlexGroup justifyContent="spaceBetween" alignItems="center">
                        <EuiFlexItem grow={false}><EuiText css={{ fontSize: '2.5rem', fontWeight: 900, lineHeight: 1 }}>#{ticket.queue_number}</EuiText></EuiFlexItem>
                        <EuiFlexItem grow={false}><EuiBadge color={st.badgeColor}>{st.label}</EuiBadge></EuiFlexItem>
                      </EuiFlexGroup>
                      <EuiSpacer size="s" />
                      <EuiText size="m"><strong>{ticket.customer?.full_name}</strong></EuiText>
                      <EuiText size="s" color="subdued">{ticket.customer?.customer_number} &bull; {ticket.olives_kg} kg</EuiText>
                      {prediction && (
                        <EuiText size="s" color="subdued">
                          ETA inizio: {new Date(prediction.estimated_start_at).toLocaleTimeString('it-IT', { hour: '2-digit', minute: '2-digit' })}
                        </EuiText>
                      )}
                      {canManageQueue && (
                        <>
                          <EuiSpacer size="s" />
                          <EuiFlexGroup wrap gutterSize="xs">
                            {ticket.status === 'milling' && (
                              <EuiFlexItem css={{ minWidth: '45%' }}>
                                <EuiButton size="s" fullWidth isDisabled={busy} onClick={() => setTicketStatus(ticket.id, 'queued')}>{t('queue.back_to_queue')}</EuiButton>
                              </EuiFlexItem>
                            )}
                            {ticket.status !== 'milling' && (
                              <EuiFlexItem css={{ minWidth: '45%' }}>
                                <EuiButton size="s" fullWidth fill isDisabled={busy || ticket.status === 'completed' || ticket.status === 'collected'} onClick={() => setTicketStatus(ticket.id, 'milling')}>{t('queue.start_milling')}</EuiButton>
                              </EuiFlexItem>
                            )}
                            {ticket.status !== 'completed' && (
                              <EuiFlexItem css={{ minWidth: '45%' }}>
                                <EuiButton size="s" fullWidth color="accent" fill isDisabled={busy} onClick={() => startCompletionEditing(ticket)}>{t('queue.complete')}</EuiButton>
                              </EuiFlexItem>
                            )}
                            {ticket.status !== 'collected' && (
                              <EuiFlexItem css={{ minWidth: '45%' }}>
                                <EuiButton size="s" fullWidth isDisabled={busy} onClick={() => setTicketStatus(ticket.id, 'collected')}>{t('queue.collected')}</EuiButton>
                              </EuiFlexItem>
                            )}
                            <EuiFlexItem css={{ minWidth: '45%' }}>
                              <EuiButton size="s" fullWidth color="danger" isDisabled={busy} onClick={() => removeTicket(ticket.id)}>{t('queue.remove')}</EuiButton>
                            </EuiFlexItem>
                            <EuiFlexItem css={{ minWidth: '45%' }}>
                              <EuiButton size="s" fullWidth color="warning" isDisabled={busy || undoBusyId === ticket.id} isLoading={undoBusyId === ticket.id} onClick={() => undoTicket(ticket.id)}>{t('queue.undo')}</EuiButton>
                            </EuiFlexItem>
                          </EuiFlexGroup>
                        </>
                      )}
                      {renderCompletedBatchEditor(ticket)}
                    </EuiPanel>
                  </EuiFlexItem>
                )
              })}
              {filteredQueue.length === 0 && (
                <EuiFlexItem>
                  <EuiText textAlign="center" color="subdued"><p>{t('queue.no_tickets')}</p></EuiText>
                </EuiFlexItem>
              )}
            </EuiFlexGroup>
          )}

        </div>
      )}
    </div>
  )
}
