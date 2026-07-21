import React, { useState, useEffect } from 'react'
import { getApiConfig, getJsonHeaders } from '../config'
import undoStore from '../lib/undoStore'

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
  const canManageQueue = user?.role === 'admin' || user?.role === 'tablet'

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
      <div style={{
        marginTop: '0.85rem',
        padding: '0.9rem',
        borderRadius: '12px',
        border: '1px solid var(--border-soft)',
        backgroundColor: '#f8fafc',
      }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem', flexWrap: 'wrap' }}>
          <label htmlFor={`completed-batch-liters-${batch.id}`} style={{ fontWeight: 700, minWidth: '110px' }}>
            Litri olio
          </label>
          <input
            id={`completed-batch-liters-${batch.id}`}
            type='text'
            inputMode='decimal'
            value={inputValue}
            onChange={(e) => setBatchInput(batch.id, e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault()
                saveBatchLiters(batch.id)
              }
            }}
            style={{
              width: '120px',
              minWidth: '120px',
              flex: 'none',
              boxSizing: 'border-box',
              padding: '0.45rem 0.6rem',
              borderRadius: '8px',
              border: '1px solid var(--border-soft)',
              fontSize: '0.95rem',
              appearance: 'textfield',
              WebkitAppearance: 'none',
              MozAppearance: 'textfield',
              lineHeight: '1.2',
            }}
            placeholder='Inserisci litri'
            autoFocus
          />
          <button
            type='button'
            onClick={() => saveBatchLiters(batch.id)}
            disabled={saving}
            style={{
              padding: '0.65rem 1rem',
              borderRadius: '10px',
              border: 'none',
              backgroundColor: saving ? '#8c7760' : 'var(--color-verde-oliva)',
              color: '#fff',
              cursor: saving ? 'wait' : 'pointer',
              fontWeight: 700,
            }}
          >
            {saving ? 'Salvataggio...' : 'Salva'}
          </button>
        </div>
        {completedBatchErrors[batch.id] && (
          <div style={{ marginTop: '0.5rem', color: 'var(--color-terracotta)', fontWeight: 600 }}>
            {completedBatchErrors[batch.id]}
          </div>
        )}
        {batch.oil_yield_l_per_kg != null && (
          <div style={{ marginTop: '0.75rem', color: '#374151', fontSize: '0.9rem' }}>
            Resa calcolata: {Number(batch.oil_yield_l_per_kg).toFixed(3)} L/kg
          </div>
        )}
      </div>
    )
  }

  const statusColors = {
    registered: { bg: '#f3f4f6', text: '#1f2937', label: t('queue.status.registered') },
    accepted: { bg: '#dbeafe', text: '#1e40af', label: t('queue.status.accepted') },
    queued: { bg: '#fef3c7', text: '#92400e', label: t('queue.status.queued') },
    milling: { bg: '#fed7aa', text: '#92400e', label: t('queue.status.milling') },
    completed: { bg: '#dcfce7', text: '#15803d', label: t('queue.status.completed') },
    collected: { bg: '#e9d5ff', text: '#6b21a8', label: t('queue.status.collected') },
  }

  return (
    <div style={{ height: '100%', display: 'flex', flexDirection: 'column' }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '1.5rem', flexWrap: 'wrap', gap: '0.75rem' }}>
        <h1 style={{ fontSize: '1.875rem', fontWeight: 'bold' }}>{t('queue.title')}</h1>
        <div style={{ display: 'flex', gap: '0.5rem', alignItems: 'center' }}>
          <div style={{ display: 'flex', backgroundColor: 'var(--surface-panel)', borderRadius: '999px', padding: '0.25rem', border: '1px solid var(--border-soft)' }}>
            {[['table', t('queue.view_table')], ['tablet', t('queue.view_tablet')]].map(([key, label]) => (
              <button key={key} type='button' onClick={() => setViewMode(key)}
                style={{ padding: '0.35rem 0.85rem', borderRadius: '999px', border: 'none', cursor: 'pointer', fontSize: '0.84rem',
                  fontWeight: viewMode === key ? 700 : 400,
                  backgroundColor: viewMode === key ? 'var(--color-terracotta)' : 'transparent',
                  color: viewMode === key ? '#fff' : 'var(--text-secondary)' }}>
                {label}
              </button>
            ))}
          </div>
          {canManageQueue && (
          <button
            type='button'
            onClick={advanceQueue}
            disabled={advancingQueue}
            style={{
              display: 'flex', alignItems: 'center', gap: '0.5rem',
              backgroundColor: advancingQueue ? '#8c7760' : 'var(--color-verde-oliva)',
              color: '#fff', padding: '0.55rem 1.15rem',
              borderRadius: '8px', border: 'none',
              cursor: advancingQueue ? 'wait' : 'pointer',
              fontWeight: 700, fontSize: '0.95rem',
            }}
          >
            {advancingQueue ? t('queue.advancing') : t('queue.advance')}
          </button>
          )}
          {canManageQueue && (
            <button
              type='button'
              onClick={performUndo}
              disabled={!lastAction || undoBusyId}
              style={{
                marginLeft: '0.5rem',
                backgroundColor: undoBusyId ? '#8c7760' : 'var(--color-terracotta)',
                color: '#fff',
                padding: '0.45rem 0.9rem',
                borderRadius: '8px',
                border: 'none',
                cursor: undoBusyId ? 'wait' : 'pointer',
                fontWeight: 700,
              }}
            >
              {undoBusyId ? t('queue.undoing') : t('queue.undo_last_action')}
            </button>
          )}
        </div>
      </div>

      {advanceResult && (
        <div style={{
          backgroundColor: '#d4edda', border: '1px solid #c3e6cb',
          borderRadius: '8px', padding: '0.65rem 0.9rem', marginBottom: '1rem',
          color: '#155724', fontWeight: 600,
        }}>
          {advanceResult.started_id
            ? t('queue.advance_success', { queue: advanceResult.started_queue_number, name: advanceResult.customer_name })
            : advanceResult.detail || t('queue.advance_none')}
        </div>
      )}

      {loading ? (
        <div style={{ textAlign: 'center', paddingTop: '3rem' }}>{t('loading')}</div>
      ) : (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '1rem', flex: '1 1 auto', minHeight: 0, overflow: 'auto' }}>
          {canManageQueue && (
            <form
              onSubmit={enqueueCustomer}
              style={{
                backgroundColor: 'var(--surface-panel)',
                border: '1px solid var(--border-soft)',
                borderRadius: '10px',
                padding: '0.85rem 1rem',
                display: 'grid',
                gap: '0.75rem',
              }}
            >
              <strong>{t('queue.quick_insert')}</strong>
              <div style={{ display: 'grid', gridTemplateColumns: '2fr 1fr auto', gap: '0.75rem' }}>
                <select value={enqueueCustomerId} onChange={(e) => setEnqueueCustomerId(e.target.value)} required>
                  <option value=''>{t('common.select_customer')}</option>
                  {customers.map((customer) => (
                    <option key={customer.id} value={customer.id}>
                      {customer.customer_number} - {customer.full_name}
                    </option>
                  ))}
                </select>
                <input
                  type='number'
                  min='0'
                  step='0.01'
                  value={enqueueKg}
                  onChange={(e) => setEnqueueKg(e.target.value)}
                  placeholder={t('queue.kg_placeholder')}
                />
                <button
                  type='submit'
                  style={{
                    border: '1px solid var(--color-terracotta)',
                    borderRadius: '8px',
                    backgroundColor: 'var(--color-terracotta)',
                    color: '#fff',
                    cursor: 'pointer',
                    padding: '0.5rem 0.85rem',
                  }}
                >
                  {t('queue.insert')}
                </button>
              </div>
              <div style={{ fontSize: '0.85rem', color: 'var(--text-secondary)' }}>
                {t('queue.management_help')}
              </div>
            </form>
          )}

          {canManageQueue && suggestions && suggestions.length > 0 && (
            <section style={{
              backgroundColor: 'var(--surface-panel)',
              border: '1px solid var(--border-soft)',
              borderRadius: '10px',
              padding: '0.85rem 1rem',
              display: 'grid',
              gap: '0.75rem',
            }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '1rem', flexWrap: 'wrap' }}>
                <strong>{t('queue.suggestions')}</strong>
                <span style={{ fontSize: '0.85rem', color: 'var(--text-secondary)' }}>
                  {t('queue.suggestions_hint')}
                </span>
              </div>
              <div style={{ display: 'grid', gap: '0.5rem' }}>
                {suggestions.filter((s) => !dismissedSuggestions.includes(s.customer_id)).slice(0, 8).map((s) => (
                  <button type='button' key={s.customer_id}
                    onClick={() => s.weighing_id ? enqueueWeighing(s.weighing_id, s.customer_id) : enqueueCustomerDirect(s.customer_id, Math.round(s.total_kg * 100) / 100)}
                    style={{
                      width: '100%',
                      textAlign: 'left',
                      padding: '0.85rem 1rem',
                      borderRadius: '10px',
                      border: '1px solid var(--border-soft)',
                      backgroundColor: 'var(--surface-bg)',
                      cursor: 'pointer',
                      display: 'grid',
                      gridTemplateColumns: '1fr auto',
                      gap: '1rem',
                    }}
                  >
                    <div>
                      <div style={{ fontWeight: 700 }}>{s.customer_number} - {s.full_name}</div>
                      <div style={{ fontSize: '0.9rem', color: 'var(--text-secondary)' }}>{s.total_kg} kg da pesare</div>
                    </div>
                    <span style={{ fontSize: '0.9rem', color: 'var(--color-terracotta)', fontWeight: 700 }}>{t('queue.use')}</span>
                  </button>
                ))}
              </div>
            </section>
          )}

          <div style={{ backgroundColor: 'var(--surface-panel)', border: '1px solid var(--border-soft)', borderRadius: '10px', padding: '0.75rem 1rem', color: 'var(--text-primary)', fontWeight: 600 }}>
            {t('queue.next_start', { minutes: (insights?.queue_snapshot?.predicted_next_start_in_minutes || 0).toFixed(1) })}
          </div>



          {viewMode === 'table' && (
          <div style={{
            backgroundColor: 'var(--surface-panel)',
            border: '1px solid var(--border-soft)',
            borderRadius: '10px',
            padding: '0.75rem 1rem',
            display: 'grid',
            gridTemplateColumns: '2fr 1fr',
            gap: '0.75rem',
          }}>
            <input
              placeholder={t('queue.search_placeholder')}
              value={searchText}
              onChange={(e) => setSearchText(e.target.value)}
            />
            <select value={filterStatus} onChange={(e) => setFilterStatus(e.target.value)}>
              <option value='all'>{t('common.all_states')}</option>
              {Object.keys(statusColors).map((statusKey) => (
                <option key={statusKey} value={statusKey}>{statusColors[statusKey].label}</option>
              ))}
            </select>
          </div>
          )}



          {actionError && (
            <div style={{
              backgroundColor: '#f4d7b6',
              border: '1px solid var(--color-terracotta)',
              borderRadius: '8px',
              padding: '0.65rem 0.75rem',
              color: 'var(--color-marrone)',
              fontWeight: 600,
            }}>
              {actionError}
            </div>
          )}

          {viewMode === 'table' && filteredQueue.map((ticket) => {
            const status = statusColors[ticket.status] || statusColors.registered
            const prediction = predictionByQueue.get(ticket.queue_number)
            const busy = actionBusyId === ticket.id
            return (
              <div key={ticket.id} style={{
                backgroundColor: 'white',
                padding: '0.75rem 1rem',
                borderRadius: '8px',
                border: '1px solid #e5e7eb',
                display: 'flex',
                alignItems: 'center',
                gap: '1rem',
                flexWrap: 'wrap',
              }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem', minWidth: '220px', flex: '0 0 auto' }}>
                  <div style={{ fontWeight: 900, fontSize: '1.375rem', color: 'var(--color-marrone)', minWidth: '56px' }}>#{ticket.queue_number}</div>
                  <div>
                    <div style={{ fontWeight: 600 }}>{ticket.customer?.full_name}</div>
                    <div style={{ fontSize: '0.875rem', color: '#9ca3af' }}>{ticket.customer?.customer_number}</div>
                  </div>
                </div>

                <div style={{ display: 'flex', alignItems: 'center', gap: '1rem', flex: '1 1 auto', minWidth: 0 }}>
                  <div style={{ color: '#4b5563', fontWeight: 600 }}>{ticket.olives_kg} kg</div>
                  {prediction && (
                    <div style={{ fontSize: '0.85rem', color: '#5a4633' }}>
                      ETA {new Date(prediction.estimated_start_at).toLocaleTimeString('it-IT', { hour: '2-digit', minute: '2-digit' })}
                    </div>
                  )}
                  <span style={{
                    padding: '0.25rem 0.6rem',
                    borderRadius: '9999px',
                    fontSize: '0.875rem',
                    fontWeight: 600,
                    backgroundColor: status.bg,
                    color: status.text,
                    whiteSpace: 'nowrap',
                  }}>
                    {status.label}
                  </span>
                </div>

                {canManageQueue && (
                  <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', flex: '0 0 auto' }}>
                    {ticket.status === 'milling' ? (
                      <button type='button' onClick={() => setTicketStatus(ticket.id, 'queued')} disabled={busy}
                        style={{ border: '1px solid var(--border-soft)', borderRadius: '999px', padding: '0.35rem 0.6rem', background: '#fff8eb', cursor: busy ? 'wait' : 'pointer' }}>
                        {t('queue.back_to_queue')}
                      </button>
                    ) : (
                      <button type='button' onClick={() => setTicketStatus(ticket.id, 'milling')} disabled={busy}
                        style={{ border: '1px solid var(--border-soft)', borderRadius: '999px', padding: '0.35rem 0.6rem', background: '#fff8eb', cursor: busy ? 'wait' : 'pointer' }}>
                        {t('queue.start_milling')}
                      </button>
                    )}

                    {ticket.status !== 'completed' && (
                      <button type='button' onClick={() => startCompletionEditing(ticket)} disabled={busy}
                        style={{ border: '1px solid var(--border-soft)', borderRadius: '999px', padding: '0.35rem 0.6rem', background: '#fff8eb', cursor: busy ? 'wait' : 'pointer' }}>
                        {t('queue.complete')}
                      </button>
                    )}

                    {ticket.status !== 'collected' && (
                      <button type='button' onClick={() => setTicketStatus(ticket.id, 'collected')} disabled={busy}
                        style={{ border: '1px solid var(--border-soft)', borderRadius: '999px', padding: '0.35rem 0.6rem', background: '#fff8eb', cursor: busy ? 'wait' : 'pointer' }}>
                        {t('queue.collected')}
                      </button>
                    )}

                    <button type='button' onClick={() => removeTicket(ticket.id)} disabled={busy || undoBusyId === ticket.id}
                      style={{ border: '1px solid #c0572c', borderRadius: '999px', padding: '0.35rem 0.6rem', background: '#c0572c', color: '#fff', cursor: busy || undoBusyId === ticket.id ? 'wait' : 'pointer' }}>
                      {t('queue.remove')}
                    </button>
                    <button type='button' onClick={() => undoTicket(ticket.id)} disabled={busy || undoBusyId === ticket.id}
                      style={{ border: '1px solid #f59e0b', borderRadius: '999px', padding: '0.35rem 0.6rem', background: '#fef3c7', color: '#92400e', cursor: busy || undoBusyId === ticket.id ? 'wait' : 'pointer' }}>
                      {undoBusyId === ticket.id ? t('queue.undoing') : t('queue.undo')}
                    </button>
                  </div>
                )}

                <div style={{ flexBasis: '100%', height: 0 }} />
                <div style={{ flex: '1 1 320px' }}>
                  {renderCompletedBatchEditor(ticket)}
                </div>
              </div>
            )
          })}

          {viewMode === 'table' && filteredQueue.length === 0 && (
            <div style={{ textAlign: 'center', padding: '1rem', border: '1px solid var(--border-soft)', borderRadius: '10px', backgroundColor: 'var(--surface-panel)', color: 'var(--text-secondary)' }}>
              {t('queue.no_results')}
            </div>
          )}

          {viewMode === 'tablet' && (
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(260px, 1fr))', gap: '1rem' }}>
              {filteredQueue.map((ticket) => {
                const st = statusColors[ticket.status] || statusColors.registered
                const prediction = predictionByQueue.get(ticket.queue_number)
                const busy = actionBusyId === ticket.id
                return (
                  <div key={ticket.id} style={{
                    backgroundColor: st.bg, border: `2px solid ${st.text}22`,
                    borderRadius: '18px', padding: '1.25rem', display: 'flex', flexDirection: 'column', gap: '0.6rem',
                    opacity: busy ? 0.65 : 1,
                  }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                      <span style={{ fontSize: '2.5rem', fontWeight: 900, color: 'var(--color-marrone)', lineHeight: 1 }}>#{ticket.queue_number}</span>
                      <span style={{ backgroundColor: st.bg, color: st.text, border: `1px solid ${st.text}44`, borderRadius: '999px', padding: '0.25rem 0.75rem', fontWeight: 700, fontSize: '0.82rem' }}>
                        {st.label}
                      </span>
                    </div>
                    <div style={{ fontWeight: 700, fontSize: '1.1rem', color: 'var(--color-marrone)' }}>{ticket.customer?.full_name}</div>
                    <div style={{ fontSize: '0.9rem', color: 'var(--text-secondary)' }}>{ticket.customer?.customer_number} &bull; {ticket.olives_kg} kg</div>
                    {prediction && (
                      <div style={{ fontSize: '0.85rem', color: '#5a4633', fontWeight: 600 }}>
                        ETA inizio: {new Date(prediction.estimated_start_at).toLocaleTimeString('it-IT', { hour: '2-digit', minute: '2-digit' })}
                      </div>
                    )}
                    {canManageQueue && (
                      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '0.5rem', marginTop: '0.25rem' }}>
                        {ticket.status === 'milling' && (
                          <button type='button' disabled={busy} onClick={() => setTicketStatus(ticket.id, 'queued')}
                            style={{ padding: '0.65rem', borderRadius: '10px', border: '2px solid #a16207', backgroundColor: '#fde68a', color: '#92400e', fontWeight: 700, cursor: busy ? 'wait' : 'pointer', fontSize: '0.9rem' }}>
                            {t('queue.back_to_queue')}
                          </button>
                        )}
                        {ticket.status !== 'milling' && (
                          <button type='button' disabled={busy} onClick={() => setTicketStatus(ticket.id, 'milling')}
                            style={{ padding: '0.65rem', borderRadius: '10px', border: '2px solid var(--color-verde-oliva)', backgroundColor: 'var(--color-verde-oliva)', color: '#fff', fontWeight: 700, cursor: busy ? 'wait' : 'pointer', fontSize: '0.9rem' }}>
                            {t('queue.start_milling')}
                          </button>
                        )}
                        {ticket.status !== 'completed' && (
                          <button type='button' disabled={busy} onClick={() => startCompletionEditing(ticket)}
                            style={{ padding: '0.65rem', borderRadius: '10px', border: '2px solid var(--color-terracotta)', backgroundColor: 'var(--color-terracotta)', color: '#fff', fontWeight: 700, cursor: busy ? 'wait' : 'pointer', fontSize: '0.9rem' }}>
                            {t('queue.complete')}
                          </button>
                        )}
                        {ticket.status !== 'collected' && (
                          <button type='button' disabled={busy} onClick={() => setTicketStatus(ticket.id, 'collected')}
                            style={{ padding: '0.65rem', borderRadius: '10px', border: '2px solid var(--color-pesca)', backgroundColor: 'var(--color-pesca)', color: 'var(--color-marrone)', fontWeight: 700, cursor: busy ? 'wait' : 'pointer', fontSize: '0.9rem' }}>
                            {t('queue.collected')}
                          </button>
                        )}
                        <button type='button' disabled={busy} onClick={() => removeTicket(ticket.id)}
                          style={{ padding: '0.65rem', borderRadius: '10px', border: '2px solid #c0572c', backgroundColor: 'transparent', color: '#c0572c', fontWeight: 700, cursor: busy ? 'wait' : 'pointer', fontSize: '0.9rem' }}>
                          {t('queue.remove')}
                        </button>
                        <button type='button' disabled={busy || undoBusyId === ticket.id} onClick={() => undoTicket(ticket.id)}
                          style={{ padding: '0.65rem', borderRadius: '10px', border: '2px solid #f59e0b', backgroundColor: '#fef3c7', color: '#92400e', fontWeight: 700, cursor: busy || undoBusyId === ticket.id ? 'wait' : 'pointer', fontSize: '0.9rem' }}>
                          {undoBusyId === ticket.id ? t('queue.undoing') : t('queue.undo')}
                        </button>
                      </div>
                    )}
                    {renderCompletedBatchEditor(ticket)}
                  </div>
                )
              })}
              {filteredQueue.length === 0 && (
                <div style={{ gridColumn: '1 / -1', textAlign: 'center', padding: '1.5rem', color: 'var(--text-secondary)' }}>
                  {t('queue.no_tickets')}
                </div>
              )}
            </div>
          )}

        </div>
      )}
    </div>
  )
}
