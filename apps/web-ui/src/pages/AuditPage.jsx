import React, { useEffect, useState } from 'react'
import { getApiConfig, getJsonHeaders } from '../config'
import PageSectionHeader from '../components/PageSectionHeader'
import {
  EuiButton,
  EuiButtonEmpty,
  EuiSelect,
  EuiCallOut,
  EuiPanel,
  EuiFlexGroup,
  EuiFlexItem,
  EuiText,
  EuiSpacer,
} from '@elastic/eui'

import { useTranslation } from 'react-i18next';


const undoableEvents = ['queue.enqueued', 'queue.status_changed', 'queue.removed']

const renderAuditDescription = (event, t) => {
  const payload = event.payload || {}
  switch (event.event_type) {
    case 'customer.created':
      return t('audit.events.customer_created', { number: payload.customer_number || '', name: payload.full_name || '' })
    case 'customer.updated':
      return t('audit.events.customer_updated', { number: payload.customer_number || '', name: payload.full_name || '' })
    case 'customer.deleted':
      return t('audit.events.customer_deleted', { number: payload.customer_number || '', name: payload.full_name || '' })
    case 'weighing.created':
      return t('audit.events.weighing_created', { number: payload.customer_number || '', kg: payload.net_kg ?? '' })
    case 'weighing.updated':
      return t('audit.events.weighing_updated', { number: payload.customer_number || '' })
    case 'weighing.deleted':
      return t('audit.events.weighing_deleted', { number: payload.customer_number || '' })
    case 'weighing.validated':
      return t('audit.events.weighing_validated', { number: payload.customer_number || '', kg: payload.net_kg ?? '' })
    case 'queue.enqueued':
      return t('audit.events.queue_enqueued', { queue: payload.queue_number || payload.ticket_id, number: payload.customer_number || '' })
    case 'queue.status_changed':
      return t('audit.events.queue_status_changed', { from: payload.previous_status || '??', to: payload.current_status || '??' })
    case 'queue.removed':
      return t('audit.events.queue_removed', { queue: payload.queue_number || payload.ticket_id, number: payload.customer_number || '' })
    case 'queue.advance':
      return t('audit.events.queue_advance', { count: payload.started_ids?.length || 0 })
    case 'queue.undo.enqueued':
      return t('audit.events.queue_undo_enqueued', { ticket: payload.ticket_id })
    case 'queue.undo.status_changed':
      return t('audit.events.queue_undo_status_changed', { ticket: payload.ticket_id, status: payload.restored_status })
    case 'queue.undo.removed':
      return t('audit.events.queue_undo_removed', { ticket: payload.ticket_id })
    default:
      return event.event_type
  }
}

export default function AuditPage({ user }) {
  const { t } = useTranslation()
  const [events, setEvents] = useState([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [busyId, setBusyId] = useState(null)
  const [filterType, setFilterType] = useState('all')
  const [page, setPage] = useState(1)
  const [pageSize, setPageSize] = useState(25)

  useEffect(() => {
    fetchEvents()
  }, [filterType])

  const fetchEvents = async () => {
    setLoading(true)
    setError('')
    try {
      const config = getApiConfig()
      const url = new URL(`${config.api.base}/audit-events/`, window.location.origin)
      url.searchParams.set('limit', '120')
      if (filterType !== 'all') {
        url.searchParams.set('event_type', filterType)
      }
      const response = await fetch(url.toString(), { credentials: 'include' })
      if (!response.ok) {
        const errData = await response.json().catch(() => ({}))
        throw new Error(errData.detail || 'Impossibile caricare i movimenti.')
      }
      const data = await response.json()
      setEvents(Array.isArray(data) ? data : [])
      setPage(1)
    } catch (err) {
      console.error('Audit fetch failed:', err)
      setError(err.message || 'Errore durante il caricamento.')
    } finally {
      setLoading(false)
    }
  }

  const handleUndo = async (eventId) => {
    setBusyId(eventId)
    setError('')
    try {
      const config = getApiConfig()
      const response = await fetch(`${config.api.base}/queue-tickets/undo/`, {
        method: 'POST',
        credentials: 'include',
        headers: getJsonHeaders({ includeCsrf: true }),
        body: JSON.stringify({ event_id: eventId }),
      })
      const data = await response.json().catch(() => ({}))
      if (!response.ok) {
        throw new Error(data.detail || 'Impossibile annullare l evento.')
      }
      await fetchEvents()
    } catch (err) {
      console.error('Undo failed:', err)
      setError(err.message || 'Errore durante l annullamento.')
    } finally {
      setBusyId(null)
    }
  }

  const undoableQueueEvents = events.filter((event) => undoableEvents.includes(event.event_type))
  const types = Array.from(new Set(['all', ...events.map((e) => e.event_type)])).sort()
  const pageCount = Math.max(1, Math.ceil(events.length / pageSize))
  const displayedEvents = events.slice((page - 1) * pageSize, page * pageSize)

  return (
    <div style={{ height: '100%', display: 'flex', flexDirection: 'column' }}>
      <PageSectionHeader
        title={t('audit.title')}
        subtitle={t('audit.subtitle')}
        actions={<EuiButton size="s" onClick={fetchEvents} isLoading={loading}>{t('audit.refresh')}</EuiButton>}
      />

      <EuiSpacer size="m" />

      {error && (
        <>
          <EuiCallOut color="danger" title={error} />
          <EuiSpacer size="m" />
        </>
      )}

      <EuiFlexGroup justifyContent="spaceBetween" alignItems="flexEnd" css={{ marginBottom: '1rem' }}>
        <EuiFlexItem css={{ maxWidth: 320 }}>
          <EuiText size="s"><strong>{t('audit.filter_label')}</strong></EuiText>
          <EuiSpacer size="xs" />
          <EuiSelect
            value={filterType}
            onChange={(e) => setFilterType(e.target.value)}
            options={[{ value: 'all', text: t('audit.all_events') }, ...types.filter((type) => type !== 'all').map((eventType) => ({ value: eventType, text: eventType }))]}
          />
        </EuiFlexItem>
        <EuiFlexItem grow={false}>
          <EuiText size="s" color="subdued" textAlign="right">{t('audit.total_events', { count: events.length })}</EuiText>
          <EuiText size="s" color={undoableQueueEvents.length ? 'success' : 'subdued'} textAlign="right">
            <strong>{undoableQueueEvents.length > 0 ? t('audit.undoable_count', { count: undoableQueueEvents.length }) : t('audit.undoable_none')}</strong>
          </EuiText>
        </EuiFlexItem>
      </EuiFlexGroup>

      {events.length === 0 && !loading ? (
        <EuiText color="subdued"><p>{t('audit.none_found')}</p></EuiText>
      ) : (
        <>
        <EuiFlexGroup justifyContent="flexEnd" alignItems="center" gutterSize="s" css={{ marginBottom: '0.6rem' }}>
          <EuiFlexItem grow={false} css={{ width: 90 }}>
            <EuiSelect compressed value={pageSize} onChange={(e) => { setPageSize(Number(e.target.value)); setPage(1) }} options={[25, 50, 100, 150].map((size) => ({ value: size, text: String(size) }))} />
          </EuiFlexItem>
          <EuiFlexItem grow={false}>
            <EuiButtonEmpty size="s" onClick={() => setPage((value) => Math.max(1, value - 1))} isDisabled={page <= 1}>Prev</EuiButtonEmpty>
          </EuiFlexItem>
          <EuiFlexItem grow={false}><EuiText size="s">Pagina {page}/{pageCount}</EuiText></EuiFlexItem>
          <EuiFlexItem grow={false}>
            <EuiButtonEmpty size="s" onClick={() => setPage((value) => Math.min(pageCount, value + 1))} isDisabled={page >= pageCount}>Next</EuiButtonEmpty>
          </EuiFlexItem>
        </EuiFlexGroup>
        <EuiFlexGroup direction="column" gutterSize="s" css={{ flex: '1 1 auto', minHeight: 0, overflow: 'auto' }}>
          {displayedEvents.map((event) => (
            <EuiFlexItem key={event.id}>
              <EuiPanel paddingSize="m" hasBorder>
                <EuiFlexGroup justifyContent="spaceBetween" alignItems="center">
                  <EuiFlexItem>
                    <EuiText size="s"><strong>{renderAuditDescription(event, t)}</strong></EuiText>
                    <EuiText size="xs" color="subdued">
                      {event.payload.performed_by ? `${t('audit.operator')}: ${event.payload.performed_by} · ` : ''}
                      {new Date(event.created_at).toLocaleString('it-IT', { hour: '2-digit', minute: '2-digit', second: '2-digit', day: '2-digit', month: '2-digit', year: 'numeric' })}
                    </EuiText>
                  </EuiFlexItem>
                  {undoableEvents.includes(event.event_type) && (
                    <EuiFlexItem grow={false}>
                      <EuiButton size="s" fill isLoading={busyId === event.id} onClick={() => handleUndo(event.id)}>
                        {t('audit.undo')}
                      </EuiButton>
                    </EuiFlexItem>
                  )}
                </EuiFlexGroup>
              </EuiPanel>
            </EuiFlexItem>
          ))}
        </EuiFlexGroup>
        </>
      )}
    </div>
  )
}
